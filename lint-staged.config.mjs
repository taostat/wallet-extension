// Compiled output is committed as built, so it's neither formatted nor linted.
const GENERATED = ["/packages/bittensor-core-wasm/src/generated/"]

const run = (command) => (files) => {
  const sources = files.filter((file) => !GENERATED.some((dir) => file.includes(dir)))
  return sources.length ? [`${command} ${sources.map((file) => JSON.stringify(file)).join(" ")}`] : []
}

export default {
  "*.{ts,tsx,js,jsx,css,scss,html,md,json}": run("prettier --write"),
  "*.{js,ts,jsx,tsx}": run("eslint --fix --max-warnings 0"),
}
