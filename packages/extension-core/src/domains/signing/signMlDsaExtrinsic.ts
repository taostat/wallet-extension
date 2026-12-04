// Signing with Bittensor quantum-resistant (ML-DSA-65) accounts.
// Adapted from Talisman Wallet (GPL-3.0)
import { TypeRegistry } from "@polkadot/types"
import { Codec, SignerPayloadJSON } from "@polkadot/types/types"
import { u8aEq, u8aToHex } from "@polkadot/util"
import { xxhashAsU8a } from "@polkadot/util-crypto"
import {
  blake2b256,
  decodeSs58Address,
  getFixedMlDsaAccountId,
  getRotatingMlDsaAccountId,
  MLDSA_FIXED_PROFILE,
  MlDsaProfile,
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

/** Whether the runtime's metadata says it accepts ML-DSA-65 accounts of `profile` */
export const acceptsMlDsaProfile = (registry: TypeRegistry, profile: MlDsaProfile) => {
  const pallet = registry.metadata.pallets.find(({ name }) => name.eq("HashedAccounts"))
  const constant = pallet?.constants.find(({ name }) => name.eq("MldsaAccountProfiles"))
  if (!constant) return false

  // `[u8; N]` today, maybe `Vec<u8>` later: both decode to the profile ids, with no length prefix
  const profiles = registry.createTypeUnsafe<Codec & Uint8Array>(
    registry.createLookupType(constant.type),
    [constant.value],
  )
  return Array.from(profiles).includes(profile)
}

/** Storage key of `AdminUtils.HashedAccountsEnabled`, the switch governance can turn off */
export const HASHED_ACCOUNTS_ENABLED_KEY = u8aToHex(
  new Uint8Array([...xxhashAsU8a("AdminUtils", 128), ...xxhashAsU8a("HashedAccountsEnabled", 128)]),
)
export const SCALE_TRUE = "0x01"

export const MLDSA_SIGNER_MISMATCH_ERROR = "The key does not belong to the signing account"

/**
 * ML-DSA signs the whole payload, never its hash, and the extrinsic carries the proof in its signer
 * field (`MultiAddress::Raw`). The signature field holds a fixed placeholder.
 */
export const signMlDsaExtrinsic = (
  registry: TypeRegistry,
  payload: SignerPayloadJSON,
  master: Uint8Array,
  profile: MlDsaProfile = MLDSA_FIXED_PROFILE,
  generation?: bigint,
): SignedExtrinsic => {
  if (!acceptsMlDsaProfile(registry, profile)) throw new Error(MLDSA_UNSUPPORTED_RUNTIME_ERROR)

  const accountId =
    profile === MLDSA_FIXED_PROFILE
      ? getFixedMlDsaAccountId(master)
      : getRotatingMlDsaAccountId(master)
  const [signer] = decodeSs58Address(payload.address)
  if (!u8aEq(accountId, signer)) throw new Error(MLDSA_SIGNER_MISMATCH_ERROR)

  const proof = signMlDsaTransaction(
    master,
    profile,
    generation,
    getSigningPayloadBytes(registry, payload),
  )

  const signedTransaction = createMlDsaTx(proof, getExtrinsicExtraAndCall(registry, payload))
  return {
    signature: u8aToHex(MLDSA_SIGNATURE_PLACEHOLDER),
    signedTransaction: u8aToHex(signedTransaction),
    hash: u8aToHex(blake2b256(signedTransaction)),
  }
}
