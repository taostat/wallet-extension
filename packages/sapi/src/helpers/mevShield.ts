// Bittensor MEV Shield: a signed transaction is encrypted and sent inside a `MevShield.submit_encrypted`
// carrier, which the sender signs and pays for too.

/** ML-KEM-768 ciphertext length */
const MLKEM768_CIPHERTEXT_LENGTH = 1088

/** What encryption adds to the signed transaction: kem_len (2) ‖ kem_ct ‖ nonce (24) ‖ … ‖ tag (16) */
export const MEV_SHIELD_CIPHERTEXT_OVERHEAD_V1 = 2 + MLKEM768_CIPHERTEXT_LENGTH + 24 + 16
/** v2 starts with a 16-byte hash of the key */
export const MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2 = 16 + MEV_SHIELD_CIPHERTEXT_OVERHEAD_V1

/**
 * The largest ciphertext `submit_encrypted` accepts (`MaxEncryptedCarrier` in subtensor's shield
 * pallet). Quantum-resistant accounts' transactions are 1.7 to 5.4 KB larger than classical ones.
 */
export const MEV_SHIELD_MAX_CIPHERTEXT_LENGTH = 32768

export const MEV_SHIELD_TOO_LARGE_ERROR = "This transaction is too large to send with MEV Shield"

/** Throws if a ciphertext of `length` bytes is more than `submit_encrypted` accepts */
export const assertMevShieldCiphertextLength = (length: number) => {
  if (length > MEV_SHIELD_MAX_CIPHERTEXT_LENGTH) throw new Error(MEV_SHIELD_TOO_LARGE_ERROR)
}
