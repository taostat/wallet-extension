import { xchacha20poly1305 } from "@noble/ciphers/chacha.js"
import { hex } from "@scure/base"
import { MlKem768 } from "mlkem"
import { describe, expect, it } from "vitest"

import { addressFromMnemonic } from "./derivation"
import { encryptKemAeadV1, encryptKemAeadV2 } from "./encryption"
import { blake2b256, blake2b512, blake3, getSafeHash } from "./hashing"

// Outputs pinned from the implementation on @noble/curves 1.9.2 and @noble/hashes 1.8.0.
// Accounts already in users' wallets depend on these: a dependency upgrade must not change them.

const MNEMONIC = "bottom drive obey lake curtain smoke basket hold race lonely fit walk"

const ADDRESSES: [curve: "sr25519" | "ed25519" | "ecdsa", path: string, address: string][] = [
  ["sr25519", "", "5DfhGyQdFobKM8NsWvEeAKk5EQQgYe9AydgJ7rMB6E1EqRzV"],
  ["sr25519", "//0", "5D34dL5prEUaGNQtPPZ3yN5Y6BnkfXunKXXz6fo7ZJbLwRRH"],
  ["sr25519", "/soft", "5F4g82upwXKNJWdotdSwkALpdNRNnuNBLQeZ6YUYBoSK3rcj"],
  ["sr25519", "//hard/soft//1", "5DNnRvf7cNoxMM2QAdkKwMksYp7MxToiJSUVzNuGmzB2y1oj"],
  ["ed25519", "", "5DFJF7tY4bpbpcKPJcBTQaKuCDEPCpiz8TRjpmLeTtweqmXL"],
  ["ed25519", "//0", "5HrCphkqYygSXWt9rHebqaqbfEYekhzjyjQNjZiPxpb3XsKY"],
  ["ed25519", "//hard//1", "5CJz7cEVFLFUrT7sacXEzDXDj4o6EVJPrYGxcbiJZ9os374A"],
  ["ecdsa", "", "5GKyBtzbxKU1qjhZrKpMiwtJj7o6jJcXbKQVtYq74DCPerXN"],
  ["ecdsa", "//0", "5EYLKPDaH7gGuon5vesr5QX8S9c22wYvgWwdRoGj3FykwoE8"],
  ["ecdsa", "//hard//1", "5CEy5XVp4Uf5wiVp2nUDXMX93d4aKmmsDPB8m9K1ckPf1ANx"],
]

describe("derived addresses stay the same", () => {
  it.each(ADDRESSES)("%s %s", async (curve, path, address) => {
    expect(await addressFromMnemonic(MNEMONIC, path, curve)).toBe(address)
  })
})

describe("hashes stay the same", () => {
  const message = new TextEncoder().encode("taostats")

  it("blake2b", () => {
    expect(hex.encode(blake2b256(message))).toBe(
      "059dda77709456b13b022d4470b68642c14026a0c4407838b5b53fdba97097ca",
    )
    expect(hex.encode(blake2b512(message))).toBe(
      "60bdb064a6698f279b1a604e02e4372aa83d1ab7b871f7d1359da88821893825df3c6ea88596ebfee8982e4b608276e6b35b1adf8161dbd4fbfc301a46ab55f1",
    )
  })

  it("blake3", () => {
    expect(hex.encode(blake3(message))).toBe(
      "acc673d930c6fd08229e1f48f9089d96acb1b6d89ac5ca725235596061d8f728",
    )
    expect(getSafeHash(message)).toBe("CdSduzGtNd4VY53jpDEYnAxt2BAZ9RZjbvdnGh7icVks")
  })
})

describe("MEV Shield encryption decrypts", () => {
  const plaintext = new TextEncoder().encode("signed inner extrinsic")

  const decrypt = async (secretKey: Uint8Array, wire: Uint8Array) => {
    const kemLength = new DataView(wire.buffer, wire.byteOffset).getUint16(0, true)
    const kemCt = wire.subarray(2, 2 + kemLength)
    const nonce = wire.subarray(2 + kemLength, 2 + kemLength + 24)
    const aeadCt = wire.subarray(2 + kemLength + 24)
    const sharedSecret = await new MlKem768().decap(kemCt, secretKey)
    return xchacha20poly1305(sharedSecret, nonce).decrypt(aeadCt)
  }

  it("v1", async () => {
    const [publicKey, secretKey] = await new MlKem768().generateKeyPair()
    const wire = await encryptKemAeadV1(publicKey, plaintext)
    expect(await decrypt(secretKey, wire)).toEqual(plaintext)
  })

  it("v2: key hash prefix, then the v1 format", async () => {
    const [publicKey, secretKey] = await new MlKem768().generateKeyPair()
    const wire = await encryptKemAeadV2(publicKey, plaintext)
    expect(await decrypt(secretKey, wire.subarray(16))).toEqual(plaintext)
  })
})
