import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"

import { beforeAll, describe, expect, it } from "vitest"

import { AccountKey, AccountType, generateMnemonic, loadBittensorCoreSync } from "../index"

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex")

// BIP39 phrase of 32 zero bytes of entropy, used by subtensor's own recovery vectors
const PHRASE = `${"abandon ".repeat(23)}art`

beforeAll(() => {
  loadBittensorCoreSync(readFileSync(path.join(__dirname, "../generated/bittensor_core_bg.wasm")))
})

describe("Falcon accounts", () => {
  // subtensor v497, sdk/bittensor-core/src/keys/falcon.rs `falcon_recovery_vectors`: an immutable
  // recovery contract, so these are the addresses btcli restores from this phrase.
  const VECTORS = [
    {
      type: AccountType.Falcon512,
      generation: 0n,
      descriptor:
        "0207f6aa11c692344eef51a0aa4b3db0c1f1eec8e8d1693a39572ff1a155deb380fc2002ebf57dcb5b1ca239413440a73214e85027efa38fcef4597b5743da793a21",
      address: "5E4K2QqtgunUxVAq6H5aXPeVw3TSmRECei3voYM5zVNbpSYS",
      current:
        "f6aa11c692344eef51a0aa4b3db0c1f1eec8e8d1693a39572ff1a155deb380fc2002ebf57dcb5b1ca239413440a73214e85027efa38fcef4597b5743da793a21",
      next: "f6aa11c692344eef51a0aa4b3db0c1f1eec8e8d1693a39572ff1a155deb380fc2002ebf57dcb5b1ca239413440a73214e85027efa38fcef4597b5743da793a21",
    },
    {
      type: AccountType.Falcon512Rotating,
      generation: 7n,
      descriptor:
        "02065c7137cd27990fee7911e060de0483e2bbb8932cc0213f4cbb51f1dfd4be07b06fa137850c079f83b1dcfbb0d6652395da0dd1f1243bff58f571a4f0c445fec7",
      address: "5DvQ46TL3ozmzCALgWEeZASZMqBs7YD53dRHBB4a5bbzjRSJ",
      current:
        "990e37be1e3dbec2d835758e5f2bb275e35a8c1a38bbb5a3aa612579dd5abe1f85a7393d3f29d94b0d17e5e996490eaf3b54c14070ea056b0533284cb75a1cf0",
      next: "9500a972b5e8fc4f32d81ba606034d26a57d147cbf1642808f478aeb179e5e043f1dd07be3ff1b53014c7da9ac840f9a464a76540224abe7c635f2685fa3213c",
    },
    {
      type: AccountType.Falcon1024,
      generation: 0n,
      descriptor:
        "0209193b47f776273b8a416ee35ff87560011ccd612653de9eb66c536bb36f961502ffb92256cf74422768dd08fd919fd1ac1202fb9ccbb79095d15e569620b5cdf7",
      address: "5GtkHzJ1aq8hrAzq3baviawc8tr8fPhwCrbdMiyLUo4R8kkG",
      current:
        "193b47f776273b8a416ee35ff87560011ccd612653de9eb66c536bb36f961502ffb92256cf74422768dd08fd919fd1ac1202fb9ccbb79095d15e569620b5cdf7",
      next: "193b47f776273b8a416ee35ff87560011ccd612653de9eb66c536bb36f961502ffb92256cf74422768dd08fd919fd1ac1202fb9ccbb79095d15e569620b5cdf7",
    },
    {
      type: AccountType.Falcon1024Rotating,
      generation: 7n,
      descriptor:
        "0208175720b8870ecd47bbe45a266b0b46d9d51cc39bbcf966f87b19d3bc6c1d62caae2e78352d74b466a48d36660fda4dd44f83fe86377ce3ebc8d6ad58fb04e8b9",
      address: "5DG14D3g6n5gbhBvaUysEASNGzHKRhZc4748BzsvQRbbxcSy",
      current:
        "a451e7283265e526714c8c115de3e86ee51a8bc94819ed3e03726a5f03e48aa0e15d075deab38e06b3e58b64aaba36dd5a973b675f5bbf25a16bcab6a41d5c51",
      next: "9e8c3e68c420d8d70f361bbcf9a268657d7d02ffb036e0799d51afbe61443ca66a477011ef81be6ce2608a779e0567bf9dafca04bbbfdba42d0b3d6aa93e272b",
    },
  ]

  it.each(VECTORS)("restores btcli's account for type $type", (vector) => {
    const key = AccountKey.fromMnemonic(PHRASE, vector.type)
    const active = key.atGeneration(vector.generation)

    expect(hex(key.descriptor)).toBe(vector.descriptor)
    expect(key.ss58Address()).toBe(vector.address)
    expect(hex(active.commitment(vector.generation))).toBe(vector.current)
    expect(hex(active.commitment(vector.generation + 1n))).toBe(vector.next)

    active.free()
    key.free()
  })

  it("signs proofs of the size the chain expects", () => {
    // signer proof sizes from the extension issue: Falcon-512 1,669 B and Falcon-1024 3,179 B
    for (const [type, length] of [
      [AccountType.Falcon512, 1669],
      [AccountType.Falcon1024, 3179],
    ] as const) {
      const key = AccountKey.fromMnemonic(PHRASE, type)
      const proof = key.signTransaction(new TextEncoder().encode("call/nonce/era/genesis"))
      expect(proof.length).toBe(length)
      expect(proof.subarray(0, 32)).toEqual(key.accountId)
      key.free()
    }
  })
})

describe("signatures the chain accepts", () => {
  // Bittensor accepts Falcon signatures in fn-dsa 0.3.0's format only: the 0.4 series is an
  // incompatible pre-standard format. These proofs were made by subtensor v497's own code, natively
  // with fn-dsa 0.3.0 (`Keypair::sign_mldsa_with_randomness`), and the chain's verifier
  // (`subtensor_hashed::falcon::SignerAddress::verify`) accepted each Falcon proof for PAYLOAD and
  // rejected it for any other payload. Signing is deterministic given the randomness, so a module
  // built against any other Falcon (or ML-DSA) code makes different bytes.
  const PAYLOAD = new Uint8Array(300).fill(1)
  const RANDOMNESS = new Uint8Array(32).fill(9)
  const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")

  it.each([
    [
      AccountType.Falcon512,
      0n,
      1669,
      "4abec4292403525d95c8cadd791ea9326ada098e7ccc0d6936b55cd391b39110",
    ],
    [
      AccountType.Falcon512Rotating,
      3n,
      1669,
      "dea78411d727b2f778001f8911e00bcea4cfd4f1046d6d96bd1c7dc3451aeb4d",
    ],
    [
      AccountType.Falcon1024,
      0n,
      3179,
      "a13c1ad45b0f42ea2b195d5ea5936b8386b21b6de4edfb8337aafac66c6b360e",
    ],
    [
      AccountType.Falcon1024Rotating,
      3n,
      3179,
      "8f7af6e905bf3a2b20626dbaac2309e9990b2f865d500ba055a13291c5678456",
    ],
    [
      AccountType.MlDsa65,
      0n,
      5367,
      "d228686bc7745a9edf54a100621364a64e583204402d945bfbbef6647612aa35",
    ],
    [
      AccountType.MlDsa65Rotating,
      3n,
      5367,
      "c1f56f95928263f56a34b85eaddb0590730f39b5483de15768884764a0faf007",
    ],
  ] as const)(
    "type %s at generation %s signs exactly as subtensor does",
    (type, generation, length, digest) => {
      const key = AccountKey.fromMnemonic(PHRASE, type)
      const active = generation ? key.atGeneration(generation) : key
      const proof = active.signTransactionWithRandomness(PAYLOAD, RANDOMNESS)

      expect(proof.length).toBe(length)
      expect(sha256(proof)).toBe(digest)

      if (active !== key) active.free()
      key.free()
    },
  )
})

describe("generateMnemonic", () => {
  it("makes 24-word phrases", () => {
    expect(generateMnemonic().split(" ")).toHaveLength(24)
  })
})
