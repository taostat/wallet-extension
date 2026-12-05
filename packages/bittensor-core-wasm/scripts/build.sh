#!/usr/bin/env bash
# Builds the WASM module from subtensor's own bittensor-core, at a pinned release.
#
# Our bindings (rust/src) replace the sources of subtensor's sdk/bittensor-core-wasm crate, so the
# build uses subtensor's workspace, Cargo.lock and toolchain exactly as their CI does. The output
# (src/generated) is committed, so building the extension needs no Rust toolchain.
#
# Needs: rustup, and wasm-bindgen-cli at the version in subtensor's Cargo.lock.
set -euo pipefail

SUBTENSOR_REPO="https://github.com/RaoFoundation/subtensor.git"
SUBTENSOR_TAG="v497"
SUBTENSOR_COMMIT="24e1fc7b12ea7ce9d390925dac602ba961997824"
WASM_BINDGEN_VERSION="0.2.104"

PACKAGE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
WORK_DIR="${SUBTENSOR_DIR:-${TMPDIR:-/tmp}/taostats-subtensor-$SUBTENSOR_TAG}"
OUT_DIR="$PACKAGE_DIR/src/generated"

if ! wasm-bindgen --version | grep -q "$WASM_BINDGEN_VERSION"; then
  echo "wasm-bindgen-cli $WASM_BINDGEN_VERSION is required:" >&2
  echo "  cargo install wasm-bindgen-cli --version $WASM_BINDGEN_VERSION --locked" >&2
  exit 1
fi

if [ ! -d "$WORK_DIR/.git" ]; then
  git clone --depth 1 --branch "$SUBTENSOR_TAG" "$SUBTENSOR_REPO" "$WORK_DIR"
fi
if [ "$(git -C "$WORK_DIR" rev-parse HEAD)" != "$SUBTENSOR_COMMIT" ]; then
  echo "$WORK_DIR is not at subtensor $SUBTENSOR_TAG ($SUBTENSOR_COMMIT)" >&2
  exit 1
fi

# Bittensor accepts Falcon signatures in fn-dsa 0.3.0's format only (0.4 is incompatible). The build
# is --locked to subtensor's Cargo.lock, so check what that lock holds before trusting it.
# src/__tests__/accountKey.spec.ts checks the built module signs exactly as 0.3.0 does.
FN_DSA_VERSIONS="$(grep -A1 '^name = "fn-dsa' "$WORK_DIR/Cargo.lock" | grep '^version' | sort -u)"
if [ "$FN_DSA_VERSIONS" != 'version = "0.3.0"' ]; then
  echo "subtensor $SUBTENSOR_TAG's Cargo.lock has fn-dsa other than 0.3.0:" >&2
  echo "$FN_DSA_VERSIONS" >&2
  exit 1
fi

CRATE_DIR="$WORK_DIR/sdk/bittensor-core-wasm"
git -C "$WORK_DIR" checkout -- sdk/bittensor-core-wasm
rm -rf "$CRATE_DIR/src"
cp -R "$PACKAGE_DIR/rust/src" "$CRATE_DIR/src"

(
  cd "$WORK_DIR"
  SUBTENSOR_VERSION="$SUBTENSOR_TAG" \
    CARGO_PROFILE_RELEASE_LTO=true \
    CARGO_PROFILE_RELEASE_OPT_LEVEL=s \
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 \
    CARGO_PROFILE_RELEASE_PANIC=abort \
    cargo build --locked -p bittensor-core-wasm --target wasm32-unknown-unknown --release
)

rm -rf "$OUT_DIR"
wasm-bindgen \
  --target web \
  --out-dir "$OUT_DIR" \
  --out-name bittensor_core \
  "$WORK_DIR/target/wasm32-unknown-unknown/release/bittensor_core_wasm.wasm"

# The generated loader falls back to a .wasm file next to itself, which bundlers can't resolve once
# packages are built. Callers always pass the module's location, so make the fallback an error.
GENERATED_JS="$OUT_DIR/bittensor_core.js"
FALLBACK="module_or_path = new URL('bittensor_core_bg.wasm', import.meta.url);"
grep -qF "$FALLBACK" "$GENERATED_JS" || { echo "wasm-bindgen output changed: update build.sh" >&2; exit 1; }
sed -i.bak "s|$FALLBACK|throw new Error('Pass the location of bittensor_core.wasm');|" "$GENERATED_JS"
rm "$GENERATED_JS.bak"

if command -v wasm-opt >/dev/null; then
  wasm-opt -Os --enable-bulk-memory --enable-nontrapping-float-to-int \
    "$OUT_DIR/bittensor_core_bg.wasm" -o "$OUT_DIR/bittensor_core_bg.wasm"
fi

git -C "$WORK_DIR" checkout -- sdk/bittensor-core-wasm
ls -l "$OUT_DIR"
