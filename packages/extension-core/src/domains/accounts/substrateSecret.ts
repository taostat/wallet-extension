// A Bittensor sr25519 or ed25519 account's raw key, as tao.app, btcli and polkadot-js give them
// out: a 32-byte mini-secret (the seed a recovery phrase gives, with no derivation path), or an
// expanded 64-byte sr25519 secret key.
import {
  addressFromPublicKey,
  deriveKeypair,
  getPublicKeyFromSecret,
  hex,
} from "@taostats-wallet/crypto"

export type SubstrateSecretCurve = "sr25519" | "ed25519"

export const SUBSTRATE_SECRET_INVALID_ERROR =
  "Enter a 32-byte hex seed (0x…), or a 64-byte sr25519 secret key"
export const SUBSTRATE_SECRET_ED25519_ERROR = "A 64-byte secret key is for sr25519 accounts only"

export const isSubstrateSecretCurve = (curve: unknown): curve is SubstrateSecretCurve =>
  curve === "sr25519" || curve === "ed25519"

/** Reads a raw key into the secret key the wallet keeps. The caller wipes it after use. */
export const getSubstrateSecretKey = (secret: string, curve: SubstrateSecretCurve): Uint8Array => {
  const text = secret.trim()

  if (/^0x[0-9a-f]{64}$/i.test(text)) {
    const seed = hex.decode(text.slice(2).toLowerCase())
    const pair = deriveKeypair(seed, "", curve)
    // an ed25519 key with no derivation path is the seed itself, the same bytes
    const secretKey = Uint8Array.from(pair.secretKey)
    seed.fill(0)
    pair.secretKey.fill(0)
    return secretKey
  }

  if (/^0x[0-9a-f]{128}$/i.test(text)) {
    if (curve !== "sr25519") throw new Error(SUBSTRATE_SECRET_ED25519_ERROR)
    return hex.decode(text.slice(2).toLowerCase())
  }

  throw new Error(SUBSTRATE_SECRET_INVALID_ERROR)
}

export const getSubstrateSecretAddress = (secretKey: Uint8Array, curve: SubstrateSecretCurve) =>
  addressFromPublicKey(getPublicKeyFromSecret(secretKey, curve), "ss58")
