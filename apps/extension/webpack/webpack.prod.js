/* eslint-env es2021 */

const { merge } = require("webpack-merge")
const path = require("path")
const CopyPlugin = require("copy-webpack-plugin")
const ZipPlugin = require("./plugins/ZipPlugin")
const TerserPlugin = require("terser-webpack-plugin")
const CircularDependencyPlugin = require("circular-dependency-plugin")
const BundleAnalyzerPlugin = require("webpack-bundle-analyzer").BundleAnalyzerPlugin

const common = require("./webpack.common.js")
const {
  browser,
  getDistDir,
  updateManifestDetails,
  getArchiveFileName,
  manifestDir,
  getSentryPlugin,
} = require("./utils")
const { BadgeIconsPlugin } = require("./badgeIcons")
const { SourceMapDevToolPlugin } = require("webpack")

/** @type { import('webpack').Configuration } */
const config = (env) => {
  if (env.build === "production") {
    // if (!process.env.POSTHOG_AUTH_TOKEN) {
    //   console.warn("Missing POSTHOG_AUTH_TOKEN env variable")
    //   throw new Error("Missing POSTHOG_AUTH_TOKEN env variable")
    // }
  }

  const distDir = getDistDir(env)

  return merge(common(env), {
    devtool: false,
    mode: "production",
    plugins: [
      new SourceMapDevToolPlugin({
        filename: "[file].map[query]",
        exclude: ["content_script.js", "page.js"],
      }),
      // Ensure plugins in this array will not change source in any way that will affect source maps
      getSentryPlugin(env),
      new CopyPlugin({
        patterns: [
          {
            from: "common.json",
            to: path.join(distDir, "manifest.json"),
            context: manifestDir,
            transform: async (content) => {
              const manifest = await updateManifestDetails(env, JSON.parse(content.toString()))
              return JSON.stringify(manifest, null, 2)
            },
          },
          {
            from: ".",
            to: distDir,
            context: "public",
            // do not copy the manifest, it's handled separately
            globOptions: {
              ignore: [manifestDir].concat(
                // service worker should be excluded for firefox
                browser === "firefox" ? ["service_worker.js"] : [],
              ),
            },
          },
          {
            // Bittensor account keys (WASM), loaded by URL from the background script
            from: require.resolve(
              "@taostats-wallet/bittensor-core-wasm/src/generated/bittensor_core_bg.wasm",
            ),
            to: path.join(distDir, "bittensor_core.wasm"),
          },
        ],
      }),
      new BadgeIconsPlugin({ build: env.build, outputPath: distDir }),
      new CircularDependencyPlugin({
        // exclude detection of files based on a RegExp
        exclude: /node_modules/,
        // add errors to webpack instead of warnings
        failOnError: false,
        // allow import cycles that include an asyncronous import,
        // e.g. via import(/* webpackMode: "weak" */ './file.js')
        allowAsyncCycles: false,
        // set the current working directory for displaying module paths
        cwd: process.cwd(),
      }),
      // Do not include source maps in the zip file
      new ZipPlugin({ folder: distDir, filename: getArchiveFileName(env) }),
      new BundleAnalyzerPlugin({
        // analyzerMode defaults to server, spawning a http server which can hang the process
        // static will instead output a static html file to the dist folder, and not hang the terminal
        analyzerMode: env.build === "ci" ? "disabled" : "static",
      }),
    ].filter(Boolean),
    optimization: {
      minimize: true,
      minimizer: [
        new TerserPlugin({
          parallel: 1,
          terserOptions: {
            compress: {
              defaults: true,
            },
          },
        }),
      ],
      splitChunks: {
        chunks: (chunk) =>
          !["background", "vendor-background", "content_script", "page"].includes(chunk.name),
        minSize: 0,
        maxSize: 4 * 1024 * 1024,
        maxInitialRequests: Infinity,
        cacheGroups: {
          // The cross-chain swap SDK, and the parts of viem only it uses, load with the sell modal
          // (React.lazy) and never with a page. Without this group `vendor` takes them, and
          // `vendor` is in every page's first load. Async chunks only, and unnamed, so they stay
          // out of other lazy routes' chunks too.
          "vendor-cross-chain": {
            test: /[\\/]node_modules[\\/](@tao\.com[\\/]intents-sdk|viem|ox|abitype|@noble|@scure|@adraffy)[\\/]/,
            chunks: "async",
            idHint: "vendor-cross-chain",
            priority: 0,
            reuseExistingChunk: true,
          },
          "vendor-react": {
            test: /[\\/]node_modules[\\/](react|react-dom|lottie-react|lottie-web)[\\/]/,
            name: "vendor-react",
            priority: -1,
            reuseExistingChunk: true,
          },
          "vendor-substrate": {
            test: /[\\/]node_modules[\\/](@substrate)[\\/]/,
            name: "vendor-substrate",
            priority: -1,
            reuseExistingChunk: true,
          },
          "vendor": {
            test: /[\\/]node_modules[\\/]/,
            name: "vendor",
            priority: -2,
            reuseExistingChunk: true,
          },
          "defaultVendors": false,
          "default": false,
        },
      },
    },
  })
}

module.exports = config
