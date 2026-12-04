import { getPublicKeyFromSecret, hex, QuantumCurve } from "@taostats-wallet/crypto"
import { describe, expect, it } from "vitest"

import {
  parseQuantumRecovery,
  QUANTUM_RECOVERY_HASHED_ERROR,
  QUANTUM_RECOVERY_INVALID_ERROR,
} from "../quantumRecovery"
import { getQuantumRecoveryMaster } from "../quantumRecoveryKey"

const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")
const ABANDON_ABOUT = [...Array(11).fill("abandon"), "about"].join(" ")
const SEED = `0x${"29".repeat(32)}` as const

// Account ids subtensor's bittensor-core gives seed 0x2929…29 and ABANDON_ART, from TAOApp Wallet's
// native fixtures (latent-to/wallet-tao-app src/platform/subtensor-crypto/__fixtures__)
const VECTORS: [QuantumCurve, string, string, string][] = [
  [
    "bittensor-mldsa65-rotating",
    "mldsa65-rotating",
    "f943ae10412be0a260125e059fc791faf4e83adcdf94d9730655e31ddb735fed",
    "6a5d7aeb69015e323b30f0af8c6f42ba2c048163c856a6cf4eb0f7ef31627633",
  ],
  [
    "bittensor-mldsa65",
    "mldsa65-fixed",
    "6c8d252bcd9eab684fd80682b6b94002702280fb99fb6df5b5f0354be93e1ab6",
    "288c0263d18a509aeec96c0f03e83703a8ff4c08fb509c7110530f1f463c038b",
  ],
  [
    "bittensor-falcon512",
    "falcon512-fixed",
    "954c8150a18a1bd1542a7633d05a65ca19607d5677aa1299e2f495184ff85190",
    "582b9b84aec4e0c0fdc2e5ea69e3fba7bc7206209d7f52053d0674dc0c2f961b",
  ],
  [
    "bittensor-falcon512-rotating",
    "falcon512-rotating",
    "cf38174113a6dbe95524dc66f27e78fe24ba7168e122664ba98ae4c6e99a2007",
    "522292ccbca1b28bc4fd9be7fe3891be67d03bcf6422e9bac20fbc4adff1cdff",
  ],
  [
    "bittensor-falcon1024",
    "falcon1024-fixed",
    "e55fc3af7845bc442a68184b50c8badf22576387a33f7db22e225fa7df657d68",
    "d594ea564007571e5431cb6cf551f95cd75b05dfd33ea2a495137c19d206ce3c",
  ],
  [
    "bittensor-falcon1024-rotating",
    "falcon1024-rotating",
    "28f1d66c047cd44dd45ceac929ce82e6b36dd9be3103be37855eb5f1fdf32fb0",
    "34d9d46b86fc0b2717d34034c813807201ea8d20ed293dcfaecdf561506d91ad",
  ],
]

const accountIdOf = async (input: string, curve: QuantumCurve) => {
  const { recovery } = parseQuantumRecovery(input)
  const master = await getQuantumRecoveryMaster(recovery, curve)
  return hex.encode(getPublicKeyFromSecret(master, curve))
}

describe("quantum-resistant recovery", () => {
  it.each(VECTORS)(
    "gives %s the account subtensor derives from a seed",
    async (curve, _, seedId) => {
      expect(await accountIdOf(SEED, curve)).toBe(seedId)
    },
  )

  it.each(VECTORS)(
    "gives %s the account subtensor derives from a phrase",
    async (curve, _, __, phraseId) => {
      expect(await accountIdOf(ABANDON_ART, curve)).toBe(phraseId)
    },
  )

  it.each(VECTORS)(
    "reads a %s recovery export, its type included",
    async (curve, cryptoType, seedId) => {
      const exported = JSON.stringify({ cryptoType, recovery: { kind: "seed", seedHex: SEED } })

      const parsed = parseQuantumRecovery(exported)

      expect(parsed.curve).toBe(curve)
      expect(await accountIdOf(exported, curve)).toBe(seedId)
    },
  )

  it("derives a phrase's account with its passphrase, as subtensor's from_mnemonic does", async () => {
    const exported = JSON.stringify({
      cryptoType: "mldsa65-fixed",
      recovery: { kind: "mnemonic", phrase: ABANDON_ART, passphrase: "TREZOR" },
    })

    const { recovery, curve } = parseQuantumRecovery(exported)
    const master = await getQuantumRecoveryMaster(recovery, curve!)

    // the first half of the BIP39 seed, as in packages/crypto's ML-DSA vectors
    expect(hex.encode(master)).toBe(
      "bda85446c68413707090a52022edd26a1c9462295029f2e60cd7c4f2bbd30971",
    )
  })

  it("accepts a seed in either case, and a phrase with untidy spacing", () => {
    expect(parseQuantumRecovery(SEED.toUpperCase().replace("0X", "0x")).recovery).toEqual({
      kind: "seed",
      seedHex: SEED,
    })
    expect(parseQuantumRecovery(`  ${ABANDON_ART.replace(/ /g, "  \n")} `).recovery).toEqual({
      kind: "mnemonic",
      phrase: ABANDON_ART,
    })
  })

  it.each([
    ["a short seed", `0x${"29".repeat(31)}`],
    ["a seed that isn't hex", `0x${"zz".repeat(32)}`],
    ["a 12-word phrase", ABANDON_ABOUT],
    ["a phrase with a bad checksum", [...Array(24).fill("abandon")].join(" ")],
    ["malformed JSON", "{ cryptoType: "],
    ["an export of an unknown type", JSON.stringify({ cryptoType: "rsa", recovery: {} })],
    [
      "an export with extra fields",
      JSON.stringify({
        cryptoType: "mldsa65-fixed",
        recovery: { kind: "seed", seedHex: SEED },
        note: "",
      }),
    ],
    [
      "an export whose recovery has extra fields",
      JSON.stringify({
        cryptoType: "mldsa65-fixed",
        recovery: { kind: "seed", seedHex: SEED, phrase: ABANDON_ART },
      }),
    ],
  ])("refuses %s", (_, input) => {
    expect(() => parseQuantumRecovery(input)).toThrow(QUANTUM_RECOVERY_INVALID_ERROR)
  })

  it("says hashed sr25519 and ed25519 exports aren't supported yet", () => {
    const exported = JSON.stringify({
      cryptoType: "sr25519-hashed",
      recovery: { kind: "seed", seedHex: SEED },
    })

    expect(() => parseQuantumRecovery(exported)).toThrow(QUANTUM_RECOVERY_HASHED_ERROR)
  })
})
