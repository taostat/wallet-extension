import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { Metadata, TypeRegistry } from "@polkadot/types"
import { SignerPayloadJSON } from "@polkadot/types/types"
import { hexToU8a, u8aToHex } from "@polkadot/util"
import {
  encodeAddressSs58,
  getQuantumAccountId,
  MLDSA_FIXED_PROFILE,
  MLDSA_ROTATING_PROFILE,
} from "@taostats-wallet/crypto"
import { verifyMlDsaTransaction } from "@taostats-wallet/crypto/src/mldsa/__tests__/verifyMlDsaTransaction"
import {
  getSigningPayloadBytes,
  MLDSA_PROOF_LENGTH,
  MLDSA_SIGNATURE_PLACEHOLDER,
} from "@taostats-wallet/sapi"
import { describe, expect, it } from "vitest"

import { acceptsMlDsaProfile, signMlDsaExtrinsic } from "../signMlDsaExtrinsic"

// A transfer from a fixed ML-DSA-65 account, accepted on Bittensor testnet (spec 498), and that
// runtime's metadata. Both from Talisman Wallet.
const fixturesDir = path.join(__dirname, "../../../../tests/fixtures")
const fixture = JSON.parse(
  readFileSync(path.join(fixturesDir, "bittensor-mldsa-transaction.json"), "utf8"),
) as { payload: SignerPayloadJSON; proof: `0x${string}`; signedTransaction: `0x${string}` }
const metadataHex = u8aToHex(
  gunzipSync(readFileSync(path.join(fixturesDir, "bittensor-testnet-metadata-v15.scale.gz"))),
)

const createRegistry = (hex: `0x${string}`, signedExtensions: string[]) => {
  const registry = new TypeRegistry()
  registry.setMetadata(new Metadata(registry, hex), signedExtensions)
  return registry
}

// account derived from a master of 32 bytes of 7s (Bittensor's reference vector)
const MASTER = new Uint8Array(32).fill(7)
const MASTER_ACCOUNT_ID = hexToU8a(
  "0xaa4018475de4922453c911cc9b469f6c5b0c85135e77a3db98d8f6fe325064ef",
)
// the fixture's transfer, but from the accounts of that master
const masterTransfer = { ...fixture.payload, address: encodeAddressSs58(MASTER_ACCOUNT_ID, 42) }
const rotatingTransfer = {
  ...fixture.payload,
  address: encodeAddressSs58(getQuantumAccountId(MASTER, MLDSA_ROTATING_PROFILE), 42),
}
// length prefix (3) ‖ 0x84 ‖ MultiAddress::Raw ‖ compact proof length (2)
const PROOF_START = 6
const PROOF_END = PROOF_START + MLDSA_PROOF_LENGTH

describe("signMlDsaExtrinsic", () => {
  const registry = createRegistry(metadataHex, fixture.payload.signedExtensions)

  it("builds the exact signing payload the chain verified", () => {
    // the accepted proof verifies over our payload bytes, so they match what the runtime checked
    expect(
      verifyMlDsaTransaction(
        hexToU8a(fixture.proof),
        getSigningPayloadBytes(registry, fixture.payload),
      ),
    ).toBe(true)
  })

  it("reads that the runtime accepts fixed and rotating accounts", () => {
    expect(acceptsMlDsaProfile(registry, MLDSA_FIXED_PROFILE)).toBe(true)
    expect(acceptsMlDsaProfile(registry, MLDSA_ROTATING_PROFILE)).toBe(true)
  })

  it("assembles an extrinsic shaped like the accepted one, with a proof of the signer", () => {
    const signed = signMlDsaExtrinsic(registry, masterTransfer, MASTER)

    const bytes = hexToU8a(signed.signedTransaction)
    const reference = hexToU8a(fixture.signedTransaction)
    const proof = bytes.subarray(PROOF_START, PROOF_END)

    expect(bytes.length).toBe(reference.length)
    expect(bytes.subarray(0, PROOF_START)).toEqual(reference.subarray(0, PROOF_START))
    // placeholder signature, signed extensions and call are identical
    expect(bytes.subarray(PROOF_END)).toEqual(reference.subarray(PROOF_END))
    expect(proof.subarray(0, 32)).toEqual(MASTER_ACCOUNT_ID)
    expect(verifyMlDsaTransaction(proof, getSigningPayloadBytes(registry, fixture.payload))).toBe(
      true,
    )
    expect(signed.signature).toBe(u8aToHex(MLDSA_SIGNATURE_PLACEHOLDER))
  })

  it("does not change the master it was given", () => {
    const master = MASTER.slice()
    signMlDsaExtrinsic(registry, masterTransfer, master)
    expect(master).toEqual(MASTER)
  })

  it("refuses to sign a payload for another account", () => {
    expect(() => signMlDsaExtrinsic(registry, fixture.payload, MASTER)).toThrow(
      "The key does not belong to the signing account",
    )
    expect(() =>
      signMlDsaExtrinsic(registry, masterTransfer, MASTER, MLDSA_ROTATING_PROFILE, 3n),
    ).toThrow("The key does not belong to the signing account")
  })

  it("signs with a rotating account's key of the given generation", () => {
    const signed = signMlDsaExtrinsic(
      registry,
      rotatingTransfer,
      MASTER,
      MLDSA_ROTATING_PROFILE,
      3n,
    )
    const proof = hexToU8a(signed.signedTransaction).subarray(PROOF_START, PROOF_END)

    // header: account id (32) ‖ version ‖ profile ‖ generation (u64 LE)
    expect(proof.subarray(0, 32)).toEqual(getQuantumAccountId(MASTER, MLDSA_ROTATING_PROFILE))
    expect(proof[33]).toBe(MLDSA_ROTATING_PROFILE)
    expect(new DataView(proof.buffer, proof.byteOffset + 34, 8).getBigUint64(0, true)).toBe(3n)
  })

  it("refuses to sign for a rotating account without its generation", () => {
    expect(() =>
      signMlDsaExtrinsic(registry, rotatingTransfer, MASTER, MLDSA_ROTATING_PROFILE),
    ).toThrow("key generation")
  })
})
