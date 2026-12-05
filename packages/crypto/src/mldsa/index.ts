// Bittensor quantum-resistant accounts (ML-DSA-65, Falcon-512 or Falcon-1024), with a fixed key or a
// key that rotates after every transaction.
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
  isBittensorCoreTrap,
  withBittensorCore,
} from "@taostats-wallet/bittensor-core-wasm"

import type { Keypair } from "../types"
import type { QuantumCurve, QuantumProfile } from "./curves"
import { addressFromPublicKey } from "../address"
import { isValidMnemonic } from "../mnemonic"
import {
  FALCON512_FIXED_PROFILE,
  FALCON512_ROTATING_PROFILE,
  FALCON1024_FIXED_PROFILE,
  FALCON1024_ROTATING_PROFILE,
  getQuantumCurveProfile,
  getQuantumProfileCurve,
  getQuantumProfileScheme,
  isRotatingQuantumProfile,
  MLDSA_FIXED_PROFILE,
  MLDSA_ROTATING_PROFILE,
} from "./curves"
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

const ACCOUNT_TYPES: Record<QuantumProfile, AccountType> = {
  [MLDSA_FIXED_PROFILE]: AccountType.MlDsa65,
  [MLDSA_ROTATING_PROFILE]: AccountType.MlDsa65Rotating,
  [FALCON512_FIXED_PROFILE]: AccountType.Falcon512,
  [FALCON512_ROTATING_PROFILE]: AccountType.Falcon512Rotating,
  [FALCON1024_FIXED_PROFILE]: AccountType.Falcon1024,
  [FALCON1024_ROTATING_PROFILE]: AccountType.Falcon1024Rotating,
}

export const isMlDsaMnemonic = (mnemonic: string) =>
  isValidMnemonic(mnemonic) && mnemonic.trim().split(/\s+/).length === MNEMONIC_WORD_COUNT

/** Runs `use` with the account's key, then wipes the key */
const withMlDsaKey = <T>(
  master: Uint8Array,
  profile: QuantumProfile,
  use: (key: AccountKey) => T,
): T => {
  if (master.length !== MLDSA_MASTER_LENGTH)
    throw new Error(`A quantum-resistant master seed is ${MLDSA_MASTER_LENGTH} bytes`)

  return withBittensorCore(() => {
    const key = AccountKey.fromSeed(master, ACCOUNT_TYPES[profile])
    let result: T
    try {
      result = use(key)
    } catch (err) {
      // after a trap the module's memory is wiped, the key with it: freeing would trap again
      if (!isBittensorCoreTrap(err)) key.free()
      throw err
    }
    key.free()
    return result
  })
}

const ACCOUNT_DOMAINS = {
  mldsa65: new TextEncoder().encode("bittensor/ms/v2/account"),
  falcon512: new TextEncoder().encode("bittensor/falcon/v1/account"),
  falcon1024: new TextEncoder().encode("bittensor/falcon/v1/account"),
}

/** The account id a descriptor (version ‖ profile ‖ commitment) commits to */
export const getMlDsaAccountId = (descriptor: Uint8Array) => {
  const domain = ACCOUNT_DOMAINS[getQuantumProfileScheme(descriptor[1] as QuantumProfile)]
  return blake2b(new Uint8Array([...domain, ...descriptor]), { dkLen: 32 })
}

/** The id of the account a master seed gives with this profile */
export const getQuantumAccountId = (master: Uint8Array, profile: QuantumProfile) =>
  withMlDsaKey(master, profile, (key) => key.accountId)

/** A rotating account's descriptor commits to its first key, so its address never changes */
export const getRotatingQuantumDescriptor = (master: Uint8Array, profile: QuantumProfile) => {
  if (!isRotatingQuantumProfile(profile)) throw new Error("Not a rotating account profile")
  return withMlDsaKey(master, profile, (key) => key.descriptor)
}

/**
 * The commitment to a rotating account's key of `generation`. The chain stores the commitment to
 * the key of the current generation, the only key it accepts next.
 */
export const getRotatingQuantumCommitment = (
  master: Uint8Array,
  profile: QuantumProfile,
  generation: bigint,
) => {
  if (!isRotatingQuantumProfile(profile)) throw new Error("Not a rotating account profile")
  return withMlDsaKey(master, profile, (key) => key.commitment(generation))
}

export const MLDSA_MISSING_GENERATION_ERROR = "Missing the key generation of a rotating account"

/**
 * Signs an extrinsic payload (call ‖ extensions ‖ implicit data, never hashed) and returns the
 * proof that goes in the signer field as `MultiAddress::Raw`: 5,367 bytes for ML-DSA-65, 1,669 for
 * Falcon-512 and 3,179 for Falcon-1024. It starts with the account id. A rotating account signs
 * with the key `generation`, the one the chain stores.
 */
export const signMlDsaTransaction = (
  master: Uint8Array,
  profile: QuantumProfile,
  generation: bigint | undefined,
  payload: Uint8Array,
) =>
  withMlDsaKey(master, profile, (key) => {
    if (!isRotatingQuantumProfile(profile)) return key.signTransaction(payload)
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
 * The keyring stores the 32-byte master (the first half of the BIP39 seed) as the account's secret
 * key, and the account id as its public key.
 */
export const deriveQuantumKeypair = (
  seed: Uint8Array,
  derivationPath: string,
  curve: QuantumCurve,
): Keypair => {
  if (derivationPath) throw new Error("Quantum-resistant accounts have no derivation path")
  const profile = getQuantumCurveProfile(curve)!
  const master = Uint8Array.from(seed.subarray(0, MLDSA_MASTER_LENGTH))
  const publicKey = getQuantumAccountId(master, profile)
  return {
    type: getQuantumProfileCurve(profile),
    secretKey: master,
    publicKey,
    address: addressFromPublicKey(publicKey, "ss58"),
  }
}
