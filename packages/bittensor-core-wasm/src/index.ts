import type { InitOutput } from "./generated/bittensor_core"
import init, { initSync, stackBounds } from "./generated/bittensor_core"

// Bittensor account keys from subtensor's own Rust core (bittensor-core), compiled to WASM.
// src/generated is built by scripts/build.sh; see the README.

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
let instance: InitOutput | null = null
let hasCrashed = false
/** The module's stack, `[low, high)` in its memory */
let stack: [number, number] = [0, 0]
/** How many `withBittensorCore` calls are running (they can nest) */
let depth = 0

let markLoaded: () => void
const loaded = new Promise<void>((resolve) => {
  markLoaded = resolve
})
const setLoaded = (output: InitOutput) => {
  instance = output
  const [low, high] = stackBounds()
  stack = [low, high]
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
  setLoaded(initSync({ module: wasm }))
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

export const BITTENSOR_CORE_CRASHED_ERROR =
  "The wallet restarted after an internal error. Unlock it and try again."

/** A trap: the module aborted (its panics abort), mid-call */
export const isBittensorCoreTrap = (err: unknown) => err instanceof WebAssembly.RuntimeError

let onCrash: (() => void) | null = null

/**
 * What to do once the module has crashed. It can't be loaded again in the same page, so the
 * background script restarts the extension, which loads it afresh.
 */
export const onBittensorCoreCrash = (callback: () => void) => {
  onCrash = callback
}

/**
 * Runs `use`, which calls into the module. If the module traps, the call it was in never finished:
 * whatever it held (seeds, keys) is left in its memory, unwiped, and its state can't be trusted. So
 * its whole memory is wiped, it is refused from then on, and `onBittensorCoreCrash`'s callback runs.
 */
export const withBittensorCore = <T>(use: () => T): T => {
  if (hasCrashed) throw new Error(BITTENSOR_CORE_CRASHED_ERROR)
  if (!isLoaded) throw new Error(BITTENSOR_CORE_NOT_LOADED_ERROR)
  depth++
  try {
    const result = use()
    wipeStackIfIdle()
    return result
  } catch (err) {
    wipeStackIfIdle()
    if (!isBittensorCoreTrap(err)) throw err
    hasCrashed = true
    if (instance) new Uint8Array(instance.memory.buffer).fill(0)
    try {
      onCrash?.()
    } catch {
      // the error below matters more than the callback's
    }
    throw new Error(BITTENSOR_CORE_CRASHED_ERROR, { cause: err })
  } finally {
    depth--
  }
}

/**
 * Secrets moved through the module's stack stay there once a call returns (bittensor-core only
 * wipes the ones it holds). Between calls nothing on the stack is live, so zero all of it, once
 * the outermost `withBittensorCore` call is done. Heap copies are zeroed as they're freed.
 */
const wipeStackIfIdle = () => {
  if (depth !== 1 || !instance) return
  const [low, high] = stack
  new Uint8Array(instance.memory.buffer, low, high - low).fill(0)
}
