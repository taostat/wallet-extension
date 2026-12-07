// Bittensor quantum-resistant (ML-DSA-65, Falcon-512 and Falcon-1024) transactions.
// Ported from Talisman Wallet (GPL-3.0)
import { compact } from "@polkadot-api/substrate-bindings"
import { mergeUint8 } from "@polkadot-api/utils"

/**
 * Bittensor quantum-resistant account profiles, rotating keys (even) or a fixed key (odd):
 * ML-DSA-65 (4, 5), Falcon-512 (6, 7) and Falcon-1024 (8, 9)
 */
export type QuantumProfile = 4 | 5 | 6 | 7 | 8 | 9

export const MLDSA_PROOF_LENGTH = 5367
export const FALCON512_PROOF_LENGTH = 1669
export const FALCON1024_PROOF_LENGTH = 3179

/** The length of a profile's transaction proof: header (account, version, profile, generation, key, next commitment) ‖ signature */
export const getQuantumProofLength = (profile: QuantumProfile) =>
  profile <= 5
    ? MLDSA_PROOF_LENGTH
    : profile <= 7
      ? FALCON512_PROOF_LENGTH
      : FALCON1024_PROOF_LENGTH

const EXTRINSIC_V4_SIGNED = 0x84
const MULTI_ADDRESS_RAW = 0x02
const DESCRIPTOR_VERSION = 2

/** The signature field of a quantum-resistant transaction: `MultiSignature::Ed25519` holding 64 bytes of 0x4d */
export const MLDSA_SIGNATURE_PLACEHOLDER = mergeUint8([
  Uint8Array.of(0),
  new Uint8Array(64).fill(0x4d),
])

/**
 * A signed v4 extrinsic whose signer field is `MultiAddress::Raw(proof)`.
 * `extraAndCall` is everything that follows the signature: the signed extensions' extra, then the call.
 */
export const createMlDsaTx = (proof: Uint8Array, extraAndCall: Uint8Array) => {
  const profile = proof[33] as QuantumProfile
  if (profile < 4 || profile > 9 || proof.length !== getQuantumProofLength(profile))
    throw new Error("Invalid quantum-resistant proof length")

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
export const getMlDsaFeeEstimateProof = (accountId: Uint8Array, profile: QuantumProfile) => {
  const proof = new Uint8Array(getQuantumProofLength(profile))
  proof.set(accountId)
  proof[32] = DESCRIPTOR_VERSION
  proof[33] = profile
  return proof
}
