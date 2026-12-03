// Bittensor quantum-resistant (ML-DSA-65) transactions.
// Ported from Talisman Wallet (GPL-3.0)
import { compact } from "@polkadot-api/substrate-bindings"
import { mergeUint8 } from "@polkadot-api/utils"

/** Bittensor ML-DSA-65 account profiles: rotating keys (4) or a fixed key (5) */
export type MlDsaProfile = 4 | 5

export const MLDSA_PROOF_LENGTH = 5367

const EXTRINSIC_V4_SIGNED = 0x84
const MULTI_ADDRESS_RAW = 0x02
const DESCRIPTOR_VERSION = 2

/** The signature field of an ML-DSA transaction: `MultiSignature::Ed25519` holding 64 bytes of 0x4d */
export const MLDSA_SIGNATURE_PLACEHOLDER = mergeUint8([
  Uint8Array.of(0),
  new Uint8Array(64).fill(0x4d),
])

/**
 * A signed v4 extrinsic whose signer field is `MultiAddress::Raw(proof)`.
 * `extraAndCall` is everything that follows the signature: the signed extensions' extra, then the call.
 */
export const createMlDsaTx = (proof: Uint8Array, extraAndCall: Uint8Array) => {
  if (proof.length !== MLDSA_PROOF_LENGTH) throw new Error("Invalid ML-DSA proof length")

  const body = mergeUint8([
    Uint8Array.of(EXTRINSIC_V4_SIGNED, MULTI_ADDRESS_RAW),
    compact.enc(proof.length),
    proof,
    MLDSA_SIGNATURE_PLACEHOLDER,
    extraAndCall,
  ])
  return mergeUint8([compact.enc(body.length), body])
}

/** A proof of the real size, for fee estimates: fees depend on the encoded length, not its content */
export const getMlDsaFeeEstimateProof = (accountId: Uint8Array, profile: MlDsaProfile) => {
  const proof = new Uint8Array(MLDSA_PROOF_LENGTH)
  proof.set(accountId)
  proof[32] = DESCRIPTOR_VERSION
  proof[33] = profile
  return proof
}
