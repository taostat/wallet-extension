import { hex } from "@scure/base"
import { describe, expect, it } from "vitest"

import {
  decodeMlDsaReceivingAddress,
  decodeReceivingAddress,
  encodeMlDsaReceivingAddress,
  FALCON512_FIXED_PROFILE,
  FALCON512_ROTATING_PROFILE,
  FALCON1024_FIXED_PROFILE,
  FALCON1024_ROTATING_PROFILE,
  getMlDsaAccountId,
  getQuantumAccountId,
  getQuantumCurve,
  getQuantumCurveProfile,
  getRotatingQuantumDescriptor,
  isMlDsaMnemonic,
  MLDSA_FIXED_PROFILE,
  MLDSA_ROTATING_PROFILE,
  MLDSA_SIGNER_ADDRESS_LENGTH,
  signMlDsaTransaction,
} from "."
import { encodeAddressSs58 } from "../address/encoding/ss58"
import { addressFromMnemonic, deriveKeypair, getPublicKeyFromSecret } from "../derivation"
import { entropyToSeed, mnemonicToEntropy } from "../mnemonic"
import {
  getMlDsaCommitment,
  parseMlDsaProof,
  verifyMlDsaSignature,
  verifyMlDsaTransaction,
} from "./__tests__/verifyMlDsaTransaction"

// Vectors from Bittensor's reference implementation (subtensor v497, which the WASM module is built from):
// sdk/bittensor-core/src/keys/mldsa.rs and docs/design/ml-dsa-accounts-spec.md
const REFERENCE_MASTER = new Uint8Array(32).fill(7)
const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")
const CURVE = "bittensor-mldsa65"
const ROTATING_CURVE = "bittensor-mldsa65-rotating"
const ABANDON_ABOUT = [...Array(11).fill("abandon"), "about"].join(" ")
const PAYLOAD = new Uint8Array(300).fill(1)

const sign = (
  profile: typeof MLDSA_FIXED_PROFILE | typeof MLDSA_ROTATING_PROFILE,
  generation?: bigint,
) => signMlDsaTransaction(REFERENCE_MASTER, profile, generation, PAYLOAD)

it.each([CURVE, ROTATING_CURVE] as const)(
  "%s keeps its secret key when the caller wipes a Buffer seed",
  async (curve) => {
    const seed = Buffer.from(await entropyToSeed(mnemonicToEntropy(ABANDON_ART), curve))
    const { secretKey } = deriveKeypair(seed, "", curve)
    const copy = Uint8Array.from(secretKey)

    seed.fill(0)

    expect(secretKey).toEqual(copy)
  },
)

describe("fixed ML-DSA-65 accounts", () => {
  it("derives the reference account, whose key search skips account ids that are curve points", () => {
    const accountId = getQuantumAccountId(REFERENCE_MASTER, MLDSA_FIXED_PROFILE)

    // the reference master's first three keys give account ids that are curve points
    expect(hex.encode(accountId)).toBe(
      "aa4018475de4922453c911cc9b469f6c5b0c85135e77a3db98d8f6fe325064ef",
    )
    expect(encodeAddressSs58(accountId)).toBe("5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d")
  })

  it("takes the master from the first half of the BIP39 seed, passphrase included", async () => {
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), CURVE, "TREZOR")
    const { secretKey } = deriveKeypair(seed, "", CURVE)

    expect(hex.encode(secretKey)).toBe(
      "bda85446c68413707090a52022edd26a1c9462295029f2e60cd7c4f2bbd30971",
    )
  })

  it("derives one account per phrase, with no derivation path", async () => {
    const address = await addressFromMnemonic(ABANDON_ART, "", CURVE)
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), CURVE)

    expect(deriveKeypair(seed, "", CURVE).address).toBe(address)
    expect(() => deriveKeypair(seed, "//0", CURVE)).toThrow("derivation path")
  })

  it("returns the account id as the public key of the stored master", async () => {
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), CURVE)
    const { secretKey, publicKey } = deriveKeypair(seed, "", CURVE)

    expect(getPublicKeyFromSecret(secretKey, CURVE)).toEqual(publicKey)
  })

  it("rejects a master seed that is not 32 bytes", () => {
    for (const length of [0, 16, 64])
      expect(() => getQuantumAccountId(new Uint8Array(length), MLDSA_FIXED_PROFILE)).toThrow(
        "32 bytes",
      )
  })

  it("accepts 24-word phrases only", async () => {
    expect(isMlDsaMnemonic(ABANDON_ART)).toBe(true)
    expect(isMlDsaMnemonic(ABANDON_ABOUT)).toBe(false)
    await expect(addressFromMnemonic(ABANDON_ABOUT, "", CURVE)).rejects.toThrow("24-word")
  })

  it("signs a payload into a proof that verifies only for that payload", () => {
    const proof = sign(MLDSA_FIXED_PROFILE)

    expect(proof.length).toBe(MLDSA_SIGNER_ADDRESS_LENGTH)
    expect(proof.subarray(0, 32)).toEqual(
      getQuantumAccountId(REFERENCE_MASTER, MLDSA_FIXED_PROFILE),
    )
    expect(verifyMlDsaTransaction(proof, PAYLOAD)).toBe(true)
    expect(verifyMlDsaTransaction(proof, new Uint8Array(300))).toBe(false)
  })

  it.each([
    ["another account id", 0],
    ["a later generation", 34],
  ])("makes proofs that fail once their header claims %s", (_, offset) => {
    const proof = sign(MLDSA_FIXED_PROFILE)
    proof[offset] ^= 1

    expect(verifyMlDsaTransaction(proof, PAYLOAD)).toBe(false)
  })
})

describe("rotating ML-DSA-65 accounts", () => {
  it("keeps one account across generations, each key committing to the next", () => {
    const first = parseMlDsaProof(sign(MLDSA_ROTATING_PROFILE, 0n))
    const second = parseMlDsaProof(sign(MLDSA_ROTATING_PROFILE, 1n))

    expect(second.accountId).toEqual(first.accountId)
    expect(first.accountId).toEqual(getQuantumAccountId(REFERENCE_MASTER, MLDSA_ROTATING_PROFILE))
    expect(second.publicKey).not.toEqual(first.publicKey)
    expect(first.nextCommitment).toEqual(getMlDsaCommitment(second.publicKey))
    // the descriptor commits to the first key, and the account id to the descriptor
    const descriptor = getRotatingQuantumDescriptor(REFERENCE_MASTER, MLDSA_ROTATING_PROFILE)
    expect(descriptor).toEqual(
      Uint8Array.from([2, MLDSA_ROTATING_PROFILE, ...getMlDsaCommitment(first.publicKey)]),
    )
    expect(getMlDsaAccountId(descriptor)).toEqual(first.accountId)
  })

  it("gives the same phrase a different address than its standard account", async () => {
    expect(await addressFromMnemonic(ABANDON_ART, "", ROTATING_CURVE)).not.toBe(
      await addressFromMnemonic(ABANDON_ART, "", CURVE),
    )
  })

  it("derives one account per phrase, its account id the public key of the stored master", async () => {
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), ROTATING_CURVE)
    const { secretKey, publicKey } = deriveKeypair(seed, "", ROTATING_CURVE)

    expect(getPublicKeyFromSecret(secretKey, ROTATING_CURVE)).toEqual(publicKey)
    expect(() => deriveKeypair(seed, "//0", ROTATING_CURVE)).toThrow("derivation path")
    await expect(addressFromMnemonic(ABANDON_ABOUT, "", ROTATING_CURVE)).rejects.toThrow("24-word")
  })

  it("signs with the key the previous generation committed to, committing to the next", () => {
    const proof = sign(MLDSA_ROTATING_PROFILE, 41n)
    const { generation, publicKey, nextCommitment } = parseMlDsaProof(proof)

    expect(generation).toBe(41n)
    expect(getMlDsaCommitment(publicKey)).toEqual(
      parseMlDsaProof(sign(MLDSA_ROTATING_PROFILE, 40n)).nextCommitment,
    )
    expect(nextCommitment).toEqual(
      getMlDsaCommitment(parseMlDsaProof(sign(MLDSA_ROTATING_PROFILE, 42n)).publicKey),
    )
    expect(verifyMlDsaSignature(proof, PAYLOAD)).toBe(true)
    expect(verifyMlDsaSignature(proof, new Uint8Array(300))).toBe(false)
  })

  it("is refused by the fixed-key check, which only standard accounts pass", () => {
    expect(verifyMlDsaTransaction(sign(MLDSA_ROTATING_PROFILE, 41n), PAYLOAD)).toBe(false)
  })

  it("refuses to sign without the generation", () => {
    expect(() => sign(MLDSA_ROTATING_PROFILE)).toThrow("key generation")
  })

  it("round-trips its receiving address, and rejects a damaged one", () => {
    const descriptor = getRotatingQuantumDescriptor(REFERENCE_MASTER, MLDSA_ROTATING_PROFILE)
    const address = encodeMlDsaReceivingAddress(descriptor)

    // checked against Python's hashlib.blake2b and base64.urlsafe_b64encode
    expect(address).toBe(
      "tao_AgSeNH6Y7IkHzkYGHXi0UPxzOp04v6qqEWkevEj0_ErpBpOdYqTiKb9wNNCaY4eBvXK8fkJ9ZsU-pHRMvQ7uOp4PyrkSfv1Nor8",
    )
    expect(decodeMlDsaReceivingAddress(address)).toEqual(descriptor)
    const damaged = `${address.slice(0, 50)}${address[50] === "A" ? "B" : "A"}${address.slice(51)}`
    expect(() => decodeMlDsaReceivingAddress(damaged)).toThrow()
    expect(() =>
      encodeMlDsaReceivingAddress(
        Uint8Array.from([2, MLDSA_FIXED_PROFILE, ...descriptor.subarray(2)]),
      ),
    ).toThrow()
  })
})

describe.each([
  // subtensor v497 sdk/bittensor-core/src/keys/falcon.rs, recovery vectors for ABANDON_ART
  {
    scheme: "falcon512",
    fixed: [FALCON512_FIXED_PROFILE, "5E4K2QqtgunUxVAq6H5aXPeVw3TSmRECei3voYM5zVNbpSYS"],
    rotating: [FALCON512_ROTATING_PROFILE, "5DvQ46TL3ozmzCALgWEeZASZMqBs7YD53dRHBB4a5bbzjRSJ"],
    proofLength: 1669,
  },
  {
    scheme: "falcon1024",
    fixed: [FALCON1024_FIXED_PROFILE, "5GtkHzJ1aq8hrAzq3baviawc8tr8fPhwCrbdMiyLUo4R8kkG"],
    rotating: [FALCON1024_ROTATING_PROFILE, "5DG14D3g6n5gbhBvaUysEASNGzHKRhZc4748BzsvQRbbxcSy"],
    proofLength: 3179,
  },
] as const)("$scheme accounts", ({ scheme, fixed, rotating, proofLength }) => {
  it.each([
    ["standard", false, fixed],
    ["rotating", true, rotating],
  ] as const)("derive the reference %s account from a phrase", async (_, isRotating, vector) => {
    const curve = getQuantumCurve(scheme, isRotating)
    const seed = await entropyToSeed(mnemonicToEntropy(ABANDON_ART), curve)
    const { secretKey, publicKey, address } = deriveKeypair(seed, "", curve)

    expect(getQuantumCurveProfile(curve)).toBe(vector[0])
    expect(address).toBe(vector[1])
    expect(getPublicKeyFromSecret(secretKey, curve)).toEqual(publicKey)
    await expect(addressFromMnemonic(ABANDON_ABOUT, "", curve)).rejects.toThrow("24-word")
  })

  it("gives one phrase a different account per scheme and mode", async () => {
    const addresses = await Promise.all(
      [CURVE, ROTATING_CURVE, getQuantumCurve(scheme, false), getQuantumCurve(scheme, true)].map(
        (curve) => addressFromMnemonic(ABANDON_ART, "", curve),
      ),
    )

    expect(new Set(addresses).size).toBe(4)
  })

  it.each([
    ["standard", fixed[0], undefined],
    ["rotating", rotating[0], 3n],
  ] as const)(
    "signs %s transactions into proofs of the scheme's size",
    (_, profile, generation) => {
      const proof = signMlDsaTransaction(REFERENCE_MASTER, profile, generation, PAYLOAD)

      expect(proof.length).toBe(proofLength)
      expect(proof.subarray(0, 32)).toEqual(getQuantumAccountId(REFERENCE_MASTER, profile))
      expect(proof[32]).toBe(2)
      expect(proof[33]).toBe(profile)
      expect(new DataView(proof.buffer, proof.byteOffset + 34, 8).getBigUint64(0, true)).toBe(
        generation ?? 0n,
      )
    },
  )

  it("refuses to sign as a rotating account without the generation", () => {
    expect(() => signMlDsaTransaction(REFERENCE_MASTER, rotating[0], undefined, PAYLOAD)).toThrow(
      "key generation",
    )
  })

  it("round-trips its rotating account's receiving address to its account", () => {
    const descriptor = getRotatingQuantumDescriptor(REFERENCE_MASTER, rotating[0])
    const address = encodeMlDsaReceivingAddress(descriptor)

    expect(descriptor.subarray(0, 2)).toEqual(Uint8Array.of(2, rotating[0]))
    // Falcon account ids hash the descriptor under their own domain
    const { kind, accountId } = decodeReceivingAddress(address)
    expect(kind).toBe("mldsa")
    expect(accountId).toEqual(getQuantumAccountId(REFERENCE_MASTER, rotating[0]))
    expect(getMlDsaAccountId(descriptor)).toEqual(accountId)
    expect(() => getRotatingQuantumDescriptor(REFERENCE_MASTER, fixed[0])).toThrow("rotating")
  })
})

describe("receiving addresses", () => {
  // subtensor v497 sdk/bittensor-core/src/keys/receiving.rs, fixed_vector_matches_independent_blake2b_and_base64_implementation
  const HASHED_ADDRESS = "tao_AQEHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHB2_GKIFP7N0l"

  it("decodes a hashed account's address to its descriptor and account", () => {
    const { kind, descriptor, accountId } = decodeReceivingAddress(HASHED_ADDRESS)

    expect(kind).toBe("hashed")
    expect(descriptor).toEqual(Uint8Array.from([1, 1, ...new Array(32).fill(7)]))
    // checked against Python's hashlib.blake2b
    expect(hex.encode(accountId)).toBe(
      "f62033bc328d3b69d96c86c70c5f8bde9ca1d14d83787c5fb3fb7276b7121ea3",
    )
  })

  it("decodes a rotating quantum-resistant account's address to its account", () => {
    const address = encodeMlDsaReceivingAddress(
      getRotatingQuantumDescriptor(REFERENCE_MASTER, MLDSA_ROTATING_PROFILE),
    )

    const { kind, accountId } = decodeReceivingAddress(address)

    expect(kind).toBe("mldsa")
    expect(accountId).toEqual(getQuantumAccountId(REFERENCE_MASTER, MLDSA_ROTATING_PROFILE))
  })

  it("rejects a damaged hashed address", () => {
    const damaged = `${HASHED_ADDRESS.slice(0, 30)}${HASHED_ADDRESS[30] === "A" ? "B" : "A"}${HASHED_ADDRESS.slice(31)}`

    expect(() => decodeReceivingAddress(damaged)).toThrow()
    expect(() => decodeReceivingAddress("tao_short")).toThrow()
  })
})
