// Bittensor account keys from subtensor's own Rust core (bittensor-core), compiled to WASM.
// src/generated is built by scripts/build.sh; see the README.
import init, { initSync } from "./generated/bittensor_core"

export {
  AccountKey,
  AccountType,
  generateMnemonic,
  subtensorVersion,
} from "./generated/bittensor_core"

/** Where the extension serves the module from (see the webpack config) */
export const BITTENSOR_CORE_WASM_FILE = "bittensor_core.wasm"

let ready: Promise<void> | null = null
let isLoaded = false

/**
 * Loads the WASM module once, from a URL or bytes. Call it before using `AccountKey`; later calls
 * return the same promise. The package doesn't locate the .wasm file itself: bundles move it, so
 * the caller passes where it's served (`chrome.runtime.getURL(BITTENSOR_CORE_WASM_FILE)`).
 */
export const loadBittensorCore = (source: URL | string | BufferSource) => {
  if (!ready)
    ready = init({ module_or_path: source })
      .then(() => {
        isLoaded = true
      })
      .catch((err) => {
        ready = null
        throw err
      })
  return ready
}

/** Loads the module from bytes already in memory, synchronously (tests, Node) */
export const loadBittensorCoreSync = (wasm: BufferSource) => {
  if (isLoaded) return
  initSync({ module: wasm })
  isLoaded = true
  ready = Promise.resolve()
}

export const isBittensorCoreLoaded = () => isLoaded
