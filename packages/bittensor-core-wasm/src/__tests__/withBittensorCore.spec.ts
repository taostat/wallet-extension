import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it, vi } from "vitest"

import { initSync } from "../generated/bittensor_core"
import {
  AccountKey,
  AccountType,
  BITTENSOR_CORE_CRASHED_ERROR,
  loadBittensorCoreSync,
  onBittensorCoreCrash,
  withBittensorCore,
} from "../index"

// Its own file: a trap disables the module for the rest of the file's tests.
const wasm = readFileSync(path.join(__dirname, "../generated/bittensor_core_bg.wasm"))
loadBittensorCoreSync(wasm)
/** The loaded module's exports (initSync returns them once loaded) */
const exports = initSync({ module: wasm })

const onCrash = vi.fn()
onBittensorCoreCrash(onCrash)

const SEED = new Uint8Array(32).fill(7)
const sign = () =>
  withBittensorCore(() => {
    const key = AccountKey.fromSeed(SEED, AccountType.Falcon512)
    try {
      return key.signTransaction(new Uint8Array(10))
    } finally {
      key.free()
    }
  })

describe("withBittensorCore", () => {
  it("refuses to sign when the platform has no randomness, and keeps working", () => {
    const getRandomValues = vi
      .spyOn(globalThis.crypto, "getRandomValues")
      .mockImplementation(() => {
        throw new Error("no randomness")
      })
    expect(sign).toThrow("post-quantum signing randomness unavailable")
    expect(getRandomValues).toHaveBeenCalled()
    getRandomValues.mockRestore()

    expect(sign().length).toBe(1669)
  })

  it("passes ordinary errors through", () => {
    expect(() =>
      withBittensorCore(() => {
        throw new Error("refused")
      }),
    ).toThrow("refused")
    expect(sign().length).toBe(1669)
    expect(onCrash).not.toHaveBeenCalled()
  })

  it("wipes the module's memory when it traps, refuses it from then on, and reports the crash", () => {
    expect(new Uint8Array(exports.memory.buffer).some((byte) => byte !== 0)).toBe(true)

    let error: unknown
    try {
      // an out-of-bounds pointer: the module traps, as an aborting panic does
      withBittensorCore(() => exports.__wbg_accountkey_free(0xfffffff0, 0))
    } catch (err) {
      error = err
    }

    expect(error).toEqual(new Error(BITTENSOR_CORE_CRASHED_ERROR))
    expect((error as Error).cause).toBeInstanceOf(WebAssembly.RuntimeError)
    expect(new Uint8Array(exports.memory.buffer).every((byte) => byte === 0)).toBe(true)
    expect(sign).toThrow(BITTENSOR_CORE_CRASHED_ERROR)
    expect(onCrash).toHaveBeenCalledOnce()
  })
})
