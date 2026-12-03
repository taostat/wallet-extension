// Signing with Bittensor quantum-resistant (ML-DSA-65) accounts.
// Adapted from Talisman Wallet (GPL-3.0)
import { TypeRegistry } from "@polkadot/types"
import { SignerPayloadJSON } from "@polkadot/types/types"
import { compactFromU8a, u8aToHex } from "@polkadot/util"
import { xxhashAsU8a } from "@polkadot/util-crypto"
import {
  blake2b256,
  findFixedMlDsaKeyIndex,
  getFixedMlDsaKey,
  MLDSA_FIXED_PROFILE,
  signMlDsaTransaction,
} from "@taostats-wallet/crypto"
import {
  createMlDsaTx,
  getExtrinsicExtraAndCall,
  getSigningPayloadBytes,
  MLDSA_SIGNATURE_PLACEHOLDER,
} from "@taostats-wallet/sapi"
import { HexString } from "@taostats-wallet/util"

export type SignedExtrinsic = {
  /** For ML-DSA, a fixed placeholder: the transaction cannot be rebuilt from it */
  signature: HexString
  signedTransaction: HexString
  hash: HexString
}

export const MLDSA_UNSUPPORTED_RUNTIME_ERROR =
  "This network does not accept quantum-resistant accounts"
export const MLDSA_DISABLED_ERROR = "Quantum-resistant accounts are switched off on this network"

/** Whether the runtime's metadata says it accepts fixed-key ML-DSA-65 accounts */
export const acceptsFixedMlDsaAccounts = (registry: TypeRegistry) => {
  const pallet = registry.metadata.pallets.find(({ name }) => name.eq("HashedAccounts"))
  const constant = pallet?.constants.find(({ name }) => name.eq("MldsaAccountProfiles"))
  if (!constant) return false

  // a SCALE Vec<u8>: compact length, then the profile ids
  const encoded = constant.value.toU8a(true)
  const [offset, length] = compactFromU8a(encoded)
  return encoded.subarray(offset, offset + length.toNumber()).includes(MLDSA_FIXED_PROFILE)
}

/** Storage key of `AdminUtils.HashedAccountsEnabled`, the switch governance can turn off */
export const HASHED_ACCOUNTS_ENABLED_KEY = u8aToHex(
  new Uint8Array([...xxhashAsU8a("AdminUtils", 128), ...xxhashAsU8a("HashedAccountsEnabled", 128)]),
)
export const SCALE_TRUE = "0x01"

/**
 * ML-DSA signs the whole payload, never its hash, and the extrinsic carries the proof in its signer
 * field (`MultiAddress::Raw`). The signature field holds a fixed placeholder.
 */
export const signMlDsaExtrinsic = (
  registry: TypeRegistry,
  payload: SignerPayloadJSON,
  master: Uint8Array,
): SignedExtrinsic => {
  if (!acceptsFixedMlDsaAccounts(registry)) throw new Error(MLDSA_UNSUPPORTED_RUNTIME_ERROR)

  const key = getFixedMlDsaKey(master, findFixedMlDsaKeyIndex(master))
  try {
    const proof = signMlDsaTransaction(key, getSigningPayloadBytes(registry, payload))
    const signedTransaction = createMlDsaTx(proof, getExtrinsicExtraAndCall(registry, payload))
    return {
      signature: u8aToHex(MLDSA_SIGNATURE_PLACEHOLDER),
      signedTransaction: u8aToHex(signedTransaction),
      hash: u8aToHex(blake2b256(signedTransaction)),
    }
  } finally {
    key.keySeed.fill(0)
  }
}
