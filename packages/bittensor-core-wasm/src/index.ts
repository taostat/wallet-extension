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

export const BITTENSOR_CORE_NOT_LOADED_ERROR = "Bittensor account keys are not loaded"

let ready: Promise<void> | null = null
let isLoaded = false

let markLoaded: () => void
const loaded = new Promise<void>((resolve) => {
  markLoaded = resolve
})
const setLoaded = () => {
  isLoaded = true
  markLoaded()
}

/**
 * Loads the WASM module once, from a URL or bytes. Later calls return the same promise. The
 * package doesn't locate the .wasm file itself: bundles move it, so the caller passes where it's
 * served (`chrome.runtime.getURL(BITTENSOR_CORE_WASM_FILE)`).
 */
export const loadBittensorCore = (source: URL | string | BufferSource) => {
  if (isLoaded) return Promise.resolve()
  if (!ready)
    ready = init({ module_or_path: source })
      .then(setLoaded)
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
  setLoaded()
}

export const isBittensorCoreLoaded = () => isLoaded

/**
 * Resolves once the module is loaded, by whoever loads it (the background script, at startup).
 * Code that needs it waits on this, then uses `AccountKey` synchronously.
 */
export const whenBittensorCoreLoaded = (timeoutMs = 10_000) => {
  if (isLoaded) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(BITTENSOR_CORE_NOT_LOADED_ERROR)), timeoutMs)
    loaded.then(() => {
      clearTimeout(timeout)
      resolve()
    })
  })
}
