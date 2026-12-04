// Bittensor quantum-resistant (ML-DSA-65) accounts, with a fixed key or a key that rotates after
// every transaction.
//
// Keys, account ids and transaction proofs come from subtensor's own Rust core
// (@taostats-wallet/bittensor-core-wasm), so they match the chain and btcli exactly. Only the
// address formats, which the UI needs without the WASM module, are implemented here.
//
// Spec: RaoFoundation/subtensor docs/design/ml-dsa-accounts-spec.md
import { blake2b } from "@noble/hashes/blake2.js"
import {
  AccountKey,
  AccountType,
  BITTENSOR_CORE_NOT_LOADED_ERROR,
  isBittensorCoreLoaded,
} from "@taostats-wallet/bittensor-core-wasm"

import type { Keypair } from "../types"
import type { MlDsaProfile } from "./curves"
import { addressFromPublicKey } from "../address"
import { isValidMnemonic } from "../mnemonic"
import { MLDSA_FIXED_PROFILE, MLDSA_ROTATING_PROFILE } from "./curves"
import {
  decodeHashedReceivingAddress,
  decodeMlDsaReceivingAddress,
  getHashedAccountId,
} from "./receiving"

export * from "./curves"
export * from "./receiving"
/** Resolves once the WASM module behind quantum-resistant keys is loaded */
export { whenBittensorCoreLoaded } from "@taostats-wallet/bittensor-core-wasm"

export const MLDSA_PUBLIC_KEY_LENGTH = 1952
export const MLDSA_SIGNATURE_LENGTH = 3309
export const MLDSA_COMMITMENT_LENGTH = 64
export const MLDSA_HEADER_LENGTH = 2058
export const MLDSA_SIGNER_ADDRESS_LENGTH = MLDSA_HEADER_LENGTH + MLDSA_SIGNATURE_LENGTH

const MNEMONIC_WORD_COUNT = 24
const MLDSA_MASTER_LENGTH = 32

const ACCOUNT_TYPES: Record<MlDsaProfile, AccountType> = {
  [MLDSA_FIXED_PROFILE]: AccountType.MlDsa65,
  [MLDSA_ROTATING_PROFILE]: AccountType.MlDsa65Rotating,
}

export const isMlDsaMnemonic = (mnemonic: string) =>
  isValidMnemonic(mnemonic) && mnemonic.trim().split(/\s+/).length === MNEMONIC_WORD_COUNT

/** Runs `use` with the account's key, then wipes the key */
const withMlDsaKey = <T>(
  master: Uint8Array,
  profile: MlDsaProfile,
  use: (key: AccountKey) => T,
): T => {
  if (master.length !== MLDSA_MASTER_LENGTH)
    throw new Error(`A quantum-resistant master seed is ${MLDSA_MASTER_LENGTH} bytes`)
  if (!isBittensorCoreLoaded()) throw new Error(BITTENSOR_CORE_NOT_LOADED_ERROR)

  const key = AccountKey.fromSeed(master, ACCOUNT_TYPES[profile])
  try {
    return use(key)
  } finally {
    key.free()
  }
}

/** The account id a descriptor commits to */
export const getMlDsaAccountId = (descriptor: Uint8Array) =>
  blake2b(new Uint8Array([...new TextEncoder().encode("bittensor/ms/v2/account"), ...descriptor]), {
    dkLen: 32,
  })

export const getFixedMlDsaAccountId = (master: Uint8Array) =>
  withMlDsaKey(master, MLDSA_FIXED_PROFILE, (key) => key.accountId)

export const getRotatingMlDsaAccountId = (master: Uint8Array) =>
  withMlDsaKey(master, MLDSA_ROTATING_PROFILE, (key) => key.accountId)

/** A rotating account's descriptor commits to its first key, so its address never changes */
export const getRotatingMlDsaDescriptor = (master: Uint8Array) =>
  withMlDsaKey(master, MLDSA_ROTATING_PROFILE, (key) => key.descriptor)

export const MLDSA_MISSING_GENERATION_ERROR = "Missing the key generation of a rotating account"

/**
 * Signs an extrinsic payload (call ‖ extensions ‖ implicit data, never hashed) and returns the
 * 5,367-byte proof that goes in the signer field as `MultiAddress::Raw`. It starts with the
 * account id. A rotating account signs with the key `generation`, the one the chain stores.
 */
export const signMlDsaTransaction = (
  master: Uint8Array,
  profile: MlDsaProfile,
  generation: bigint | undefined,
  payload: Uint8Array,
) =>
  withMlDsaKey(master, profile, (key) => {
    if (profile === MLDSA_FIXED_PROFILE) return key.signTransaction(payload)
    if (generation === undefined) throw new Error(MLDSA_MISSING_GENERATION_ERROR)

    const active = key.atGeneration(generation)
    try {
      return active.signTransaction(payload)
    } finally {
      active.free()
    }
  })

const HASHED_RECEIVING_ADDRESS_LENGTH = 60

export type ReceivingAddress = {
  kind: "hashed" | "mldsa"
  descriptor: Uint8Array
  accountId: Uint8Array
}

/** The account behind a `tao_` receiving address, of either kind; throws if it isn't one */
export const decodeReceivingAddress = (address: string): ReceivingAddress => {
  if (address.length === HASHED_RECEIVING_ADDRESS_LENGTH) {
    const descriptor = decodeHashedReceivingAddress(address)
    return { kind: "hashed", descriptor, accountId: getHashedAccountId(descriptor) }
  }
  const descriptor = decodeMlDsaReceivingAddress(address)
  return { kind: "mldsa", descriptor, accountId: getMlDsaAccountId(descriptor) }
}

/**
 * The keyring stores the 32-byte ML-DSA master (the first half of the BIP39 seed) as the account's
 * secret key, and the account id as its public key.
 */
const deriveMlDsaKeypair = (
  seed: Uint8Array,
  derivationPath: string,
  profile: MlDsaProfile,
): Keypair => {
  if (derivationPath) throw new Error("Quantum-resistant accounts have no derivation path")
  const master = Uint8Array.from(seed.subarray(0, MLDSA_MASTER_LENGTH))
  const publicKey = withMlDsaKey(master, profile, (key) => key.accountId)
  return {
    type: profile === MLDSA_FIXED_PROFILE ? "bittensor-mldsa65" : "bittensor-mldsa65-rotating",
    secretKey: master,
    publicKey,
    address: addressFromPublicKey(publicKey, "ss58"),
  }
}

export const deriveFixedMlDsaKeypair = (seed: Uint8Array, derivationPath: string) =>
  deriveMlDsaKeypair(seed, derivationPath, MLDSA_FIXED_PROFILE)

export const deriveRotatingMlDsaKeypair = (seed: Uint8Array, derivationPath: string) =>
  deriveMlDsaKeypair(seed, derivationPath, MLDSA_ROTATING_PROFILE)
