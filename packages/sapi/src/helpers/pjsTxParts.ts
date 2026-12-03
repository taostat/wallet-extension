import { TypeRegistry } from "@polkadot/types"
import { SignerPayloadJSON } from "@polkadot/types/types"

// `MultiSignature::Ed25519`: only its length matters here, but polkadot-js treats an all-zero
// signature as no signature and leaves the extrinsic unsigned
const STAND_IN_SIGNATURE = new Uint8Array(65).fill(1, 1)

/**
 * The bytes a signer signs: call ‖ signed extensions' extra ‖ implicit (additional signed) data.
 * Classical schemes hash it when it is over 256 bytes; Bittensor ML-DSA signs it whole.
 */
export const getSigningPayloadBytes = (registry: TypeRegistry, payload: SignerPayloadJSON) =>
  registry
    .createType("ExtrinsicPayload", payload, { version: payload.version })
    .toU8a({ method: true })

/**
 * What follows the signature in a signed v4 extrinsic: the signed extensions' extra, then the call.
 */
export const getExtrinsicExtraAndCall = (registry: TypeRegistry, payload: SignerPayloadJSON) => {
  const tx = registry.createType(
    "Extrinsic",
    { method: payload.method },
    { version: payload.version },
  )
  tx.addSignature(payload.address, STAND_IN_SIGNATURE, payload)

  if (!tx.isSigned) throw new Error("Unable to encode the signed extensions of this payload")

  // bare extrinsic: version byte ‖ signer ‖ signature ‖ extra ‖ call
  const bare = tx.toU8a(true)
  const signatureStart = 1 + tx.signer.encodedLength
  const signature = bare.subarray(signatureStart, signatureStart + STAND_IN_SIGNATURE.length)
  if (!signature.every((byte, i) => byte === STAND_IN_SIGNATURE[i]))
    throw new Error("Unexpected extrinsic signature encoding")

  return bare.subarray(signatureStart + STAND_IN_SIGNATURE.length)
}
