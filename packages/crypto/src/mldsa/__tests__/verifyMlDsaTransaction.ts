// For tests only: checks ML-DSA-65 transaction proofs independently of the WASM module that makes
// them, from the spec (RaoFoundation/subtensor docs/design/ml-dsa-accounts-spec.md).
import { ed25519, ristretto255 } from "@noble/curves/ed25519.js"
import { equalBytes } from "@noble/curves/utils.js"
import { blake2b } from "@noble/hashes/blake2.js"
import { shake256 } from "@noble/hashes/sha3.js"
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js"

import {
  MLDSA_COMMITMENT_LENGTH,
  MLDSA_FIXED_PROFILE,
  MLDSA_HEADER_LENGTH,
  MLDSA_PUBLIC_KEY_LENGTH,
  MLDSA_SIGNER_ADDRESS_LENGTH,
} from ".."

const VERSION = 2
const MLDSA65_ALGORITHM = 4
const ascii = (text: string) => new TextEncoder().encode(text)
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]))

/** The commitment to an ML-DSA-65 public key */
export const getMlDsaCommitment = (publicKey: Uint8Array) =>
  shake256(
    concat(ascii("bittensor/ms/v2/key"), Uint8Array.of(VERSION, MLDSA65_ALGORITHM), publicKey),
    {
      dkLen: MLDSA_COMMITMENT_LENGTH,
    },
  )

const getAccountId = (descriptor: Uint8Array) =>
  blake2b(concat(ascii("bittensor/ms/v2/account"), descriptor), { dkLen: 32 })

const decodesAsPoint = (decode: () => unknown) => {
  try {
    decode()
    return true
  } catch {
    return false
  }
}

// The chain refuses an account id that is also an Ed25519 or Sr25519 public key
const isLegacyPublicKey = (accountId: Uint8Array) =>
  decodesAsPoint(() => ed25519.Point.fromBytes(accountId, true)) ||
  decodesAsPoint(() => ristretto255.Point.fromBytes(accountId))

/** The parts of a proof: header (account, version, profile, generation, key, next commitment) ‖ signature */
export const parseMlDsaProof = (proof: Uint8Array) => {
  const header = proof.subarray(0, MLDSA_HEADER_LENGTH)
  return {
    header,
    accountId: header.subarray(0, 32),
    version: header[32],
    profile: header[33],
    generation: new DataView(header.buffer, header.byteOffset + 34, 8).getBigUint64(0, true),
    publicKey: header.subarray(42, 42 + MLDSA_PUBLIC_KEY_LENGTH),
    nextCommitment: header.subarray(-MLDSA_COMMITMENT_LENGTH),
    signature: proof.subarray(MLDSA_HEADER_LENGTH),
  }
}

/** Whether the proof's signature covers its header and `payload`, under its header's key */
export const verifyMlDsaSignature = (proof: Uint8Array, payload: Uint8Array) => {
  if (proof.length !== MLDSA_SIGNER_ADDRESS_LENGTH) return false
  const { header, publicKey, signature } = parseMlDsaProof(proof)
  return ml_dsa65.verify(
    signature,
    concat(ascii("bittensor/ms/v2/transaction"), header, payload),
    publicKey,
    {
      context: ascii("bittensor/ms/v2/tx"),
    },
  )
}

/**
 * Checks a fixed-key account's proof completely, as the chain does: its header must describe the
 * account its key commits to, an account id that isn't a curve point, and its signature must verify.
 */
export const verifyMlDsaTransaction = (proof: Uint8Array, payload: Uint8Array) => {
  if (proof.length !== MLDSA_SIGNER_ADDRESS_LENGTH) return false
  const { accountId, version, profile, generation, publicKey, nextCommitment } =
    parseMlDsaProof(proof)
  const commitment = getMlDsaCommitment(publicKey)
  const descriptor = concat(Uint8Array.of(VERSION, MLDSA_FIXED_PROFILE), commitment)

  return (
    version === VERSION &&
    profile === MLDSA_FIXED_PROFILE &&
    generation === 0n &&
    equalBytes(nextCommitment, commitment) &&
    equalBytes(accountId, getAccountId(descriptor)) &&
    !isLegacyPublicKey(accountId) &&
    verifyMlDsaSignature(proof, payload)
  )
}
