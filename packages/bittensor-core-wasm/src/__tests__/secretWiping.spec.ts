import { readFileSync } from "node:fs"
import path from "node:path"

import { describe, expect, it } from "vitest"

import { initSync, stackBounds } from "../generated/bittensor_core"
import { AccountKey, AccountType, loadBittensorCoreSync, withBittensorCore } from "../index"

const wasm = readFileSync(path.join(__dirname, "../generated/bittensor_core_bg.wasm"))
loadBittensorCoreSync(wasm)
/** The loaded module's exports (initSync returns them once loaded) */
const { memory } = initSync({ module: wasm })

/** Whether `secret` appears anywhere in the module's memory */
const isInMemory = (secret: Uint8Array) => {
  const bytes = new Uint8Array(memory.buffer)
  for (let i = bytes.indexOf(secret[0]); i !== -1; i = bytes.indexOf(secret[0], i + 1)) {
    if (secret.every((byte, j) => bytes[i + j] === byte)) return true
  }
  return false
}

const ROTATING_TYPES = new Set([
  AccountType.MlDsa65Rotating,
  AccountType.Falcon512Rotating,
  AccountType.Falcon1024Rotating,
])
const QUANTUM_TYPES = [
  AccountType.MlDsa65,
  AccountType.MlDsa65Rotating,
  AccountType.Falcon512,
  AccountType.Falcon512Rotating,
  AccountType.Falcon1024,
  AccountType.Falcon1024Rotating,
]

/** Signs with a fresh key, as the wallet does: inside withBittensorCore, freeing every key */
const signWith = (open: () => AccountKey, type: AccountType) =>
  withBittensorCore(() => {
    const key = open()
    const active = ROTATING_TYPES.has(type) ? key.atGeneration(2n) : key
    active.signTransaction(new Uint8Array(100))
    if (active !== key) active.free()
    key.free()
  })

// bittensor-core wipes the secrets it holds, but wasm-bindgen's copies of arguments, temporary
// buffers and values moved through the stack used to stay in the module's memory after use
describe("secrets in the module's memory", () => {
  it("knows where the module's stack is", () => {
    const [low, high] = stackBounds()
    expect(low).toBeLessThan(high)
    expect(high).toBeLessThanOrEqual(memory.buffer.byteLength)
  })

  it.each(QUANTUM_TYPES)("a master seed is gone once its key (type %s) has signed", (type) => {
    const seed = crypto.getRandomValues(new Uint8Array(32))
    signWith(() => AccountKey.fromSeed(seed, type), type)

    expect(isInMemory(seed)).toBe(false)
  })

  it("a recovery phrase and passphrase are gone once the key has signed", () => {
    const phrase = `${"abandon ".repeat(23)}art`
    const passphrase = `pass-${crypto.randomUUID()}`
    signWith(
      () => AccountKey.fromMnemonic(phrase, AccountType.MlDsa65, passphrase),
      AccountType.MlDsa65,
    )

    const encode = (text: string) => new TextEncoder().encode(text)
    expect(isInMemory(encode(phrase))).toBe(false)
    expect(isInMemory(encode(passphrase))).toBe(false)
  })
})
