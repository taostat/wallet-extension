// Adapted from Talisman Wallet (GPL-3.0)
import { TypeRegistry } from "@polkadot/types"
import { SignerPayloadJSON } from "@polkadot/types/types"
import { DotNetworkId } from "@taostats-wallet/chaindata-provider"
import {
  getRotatingQuantumCommitment,
  hex,
  isRotatingQuantumProfile,
  whenBittensorCoreLoaded,
} from "@taostats-wallet/crypto"
import {
  getAccountQuantumProfile,
  isAccountBittensorQuantumRotating,
} from "@taostats-wallet/keyring"
import { parseMetadataRpc } from "@taostats-wallet/scale"

import { chainConnector } from "../../rpcs/chain-connector"
import { keyringStore } from "../keyring/store"
import { withSecretKey } from "../keyring/withSecretKey"
import {
  HASHED_ACCOUNTS_ENABLED_KEY,
  MLDSA_DISABLED_ERROR,
  SCALE_TRUE,
  signMlDsaExtrinsic,
} from "./signMlDsaExtrinsic"

export const MLDSA_UNREGISTERED_ERROR = "Register this account on Bittensor first"
export const MLDSA_PENDING_ERROR = "Wait until this account's previous transaction is confirmed"
export const MLDSA_RUNTIME_CHANGED_ERROR =
  "The network's runtime changed since this transaction was prepared. Review it again."
export const MLDSA_DESCRIPTOR_MISMATCH_ERROR =
  "The account registered on Bittensor at this address is not this wallet's account"
export const MLDSA_COMMITMENT_MISMATCH_ERROR =
  "This account's key doesn't match the one Bittensor expects next"
export const MLDSA_TERMS_CHANGED_ERROR =
  "This account changed on Bittensor while signing. Review the transaction again."

type HexString = `0x${string}`

export type SignWithMlDsaAccountOptions = {
  /** a MEV Shield inner transaction runs right after its carrier, which takes the generation before it */
  isShieldedInner?: boolean
}

type Bytes = Uint8Array | { asBytes: () => Uint8Array }
const toHex = (bytes: Bytes): HexString =>
  `0x${hex.encode(bytes instanceof Uint8Array ? bytes : bytes.asBytes())}`

/** A rotating account's record in `HashedAccounts.MlDsaAccounts` */
export type QuantumRegistration = {
  /** version ‖ profile ‖ initial commitment, as the keyring stores it */
  descriptor: HexString
  generation: bigint
  /** the commitment to the key of `generation`, the only key the chain accepts next */
  commitment: HexString
}

/** What signing depends on, read at one finalized block */
export type QuantumAuthority = {
  blockHash: HexString
  enabled: boolean
  specVersion: number
  transactionVersion: number
  /** the account's nonce at that block, and the next one counting the transaction pool */
  nonce: number
  nextIndex: number
  /** null for a fixed-key account, or a rotating account that is not registered */
  registration: QuantumRegistration | null
}

/**
 * Reads the chain state a quantum-resistant account signs against at the finalized block, so a
 * reorganisation can't change the generation or registration it signs with.
 */
export const readQuantumAuthority = async (
  chainId: DotNetworkId,
  metadataRpc: HexString | undefined,
  address: string,
  rotating: boolean,
): Promise<QuantumAuthority> => {
  if (!metadataRpc) throw new Error("Metadata not found")
  const { builder } = parseMetadataRpc(metadataRpc)
  const registrations = builder.buildStorage("HashedAccounts", "MlDsaAccounts")
  const systemAccounts = builder.buildStorage("System", "Account")
  const send = <T>(method: string, params: unknown[]) =>
    chainConnector.send<T>(chainId, method, params, false)

  const at = await send<HexString>("chain_getFinalizedHead", [])
  const [enabled, version, registration, systemAccount, nextIndex] = await Promise.all([
    send<HexString | null>("state_getStorage", [HASHED_ACCOUNTS_ENABLED_KEY, at]),
    send<{ specVersion: number; transactionVersion: number }>("state_getRuntimeVersion", [at]),
    rotating
      ? send<HexString | null>("state_getStorage", [registrations.keys.enc(address), at])
      : null,
    send<HexString | null>("state_getStorage", [systemAccounts.keys.enc(address), at]),
    send<number>("system_accountNextIndex", [address]),
  ])

  const { nonce } = systemAccount
    ? (systemAccounts.value.dec(systemAccount) as { nonce: number })
    : { nonce: 0 }
  const record = registration
    ? (registrations.value.dec(registration) as {
        descriptor: { version: number; algorithm: number; initial_commitment: Bytes }
        generation: bigint
        commitment: Bytes
      })
    : null

  return {
    blockHash: at,
    enabled: enabled === SCALE_TRUE,
    specVersion: Number(version.specVersion),
    transactionVersion: Number(version.transactionVersion),
    nonce: Number(nonce),
    nextIndex: Number(nextIndex),
    registration: record && {
      descriptor: `0x${hex.encode(
        Uint8Array.from([
          record.descriptor.version,
          record.descriptor.algorithm,
          ...hex.decode(toHex(record.descriptor.initial_commitment).slice(2)),
        ]),
      )}`,
      generation: BigInt(record.generation),
      commitment: toHex(record.commitment),
    },
  }
}

/**
 * Each included transaction of a rotating account consumes one nonce and one key generation, and
 * the chain accepts only the stored generation, so the account can have one pending transaction.
 */
export const getRotatingMlDsaGeneration = (
  authority: QuantumAuthority,
  payload: Pick<SignerPayloadJSON, "nonce">,
  isShieldedInner = false,
) => {
  if (!authority.registration) throw new Error(MLDSA_UNREGISTERED_ERROR)
  const { nonce, nextIndex } = authority

  // a transaction of this account waits in the pool, or isn't finalized yet
  if (BigInt(nextIndex) !== BigInt(nonce)) throw new Error(MLDSA_PENDING_ERROR)

  const pendingBefore = BigInt(payload.nonce) - BigInt(nonce)
  if (pendingBefore < 0n) throw new Error("This transaction's nonce was already used")
  if (pendingBefore !== (isShieldedInner ? 1n : 0n)) throw new Error(MLDSA_PENDING_ERROR)

  return authority.registration.generation + pendingBefore
}

/** Whether the chain state a signature depends on is still the same */
const isSameAuthority = (before: QuantumAuthority, after: QuantumAuthority, rotating: boolean) =>
  after.enabled &&
  after.specVersion === before.specVersion &&
  after.transactionVersion === before.transactionVersion &&
  (!rotating ||
    (after.nonce === before.nonce &&
      after.registration?.generation === before.registration?.generation &&
      after.registration?.commitment === before.registration?.commitment &&
      after.registration?.descriptor === before.registration?.descriptor))

/**
 * Signs `payload` with the quantum-resistant account at its address, if the network has these
 * accounts switched on. Returns the whole signed extrinsic: it can't be rebuilt from a signature,
 * so callers must broadcast (or hand back) `signedTransaction` and watch `hash`.
 *
 * Before signing, the finalized chain must run the payload's runtime, and a rotating account's
 * registration must be this wallet's account, expecting the key it is about to sign with. After
 * signing, that state is read again: if it changed, the signature is dropped.
 */
export const signWithMlDsaAccount = async (
  chainId: DotNetworkId,
  registry: TypeRegistry,
  metadataRpc: HexString | undefined,
  payload: SignerPayloadJSON,
  options: SignWithMlDsaAccountOptions = {},
) => {
  const account = await keyringStore.getAccount(payload.address)
  const profile = getAccountQuantumProfile(account)
  if (profile === null) throw new Error("Not a quantum-resistant account")
  const rotating = isRotatingQuantumProfile(profile)

  const authority = await readQuantumAuthority(chainId, metadataRpc, payload.address, rotating)
  if (!authority.enabled) throw new Error(MLDSA_DISABLED_ERROR)
  if (
    Number(payload.specVersion) !== authority.specVersion ||
    Number(payload.transactionVersion) !== authority.transactionVersion
  )
    throw new Error(MLDSA_RUNTIME_CHANGED_ERROR)

  const generation = rotating
    ? getRotatingMlDsaGeneration(authority, payload, options.isShieldedInner)
    : undefined
  const registration = authority.registration
  if (
    rotating &&
    (!isAccountBittensorQuantumRotating(account) ||
      account.mlDsaDescriptor.toLowerCase() !== registration?.descriptor)
  )
    throw new Error(MLDSA_DESCRIPTOR_MISMATCH_ERROR)

  // keys come from the WASM module, which the background script loads at startup
  await whenBittensorCoreLoaded()

  const result = await withSecretKey(payload.address, (master) => {
    // the stored commitment is to the key of the stored generation (a MEV Shield inner
    // transaction signs with the next one, which its carrier's proof commits to)
    if (
      registration &&
      toHex(getRotatingQuantumCommitment(master, profile, registration.generation)) !==
        registration.commitment
    )
      throw new Error(MLDSA_COMMITMENT_MISMATCH_ERROR)

    return signMlDsaExtrinsic(registry, payload, master, profile, generation)
  })
  if (!result.ok) return result

  const after = await readQuantumAuthority(chainId, metadataRpc, payload.address, rotating)
  if (!isSameAuthority(authority, after, rotating)) throw new Error(MLDSA_TERMS_CHANGED_ERROR)

  return result
}
