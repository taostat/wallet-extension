// Adapted from Talisman Wallet (GPL-3.0)
import { TypeRegistry } from "@polkadot/types"
import { SignerPayloadJSON } from "@polkadot/types/types"
import { DotNetworkId } from "@taostats-wallet/chaindata-provider"
import { MLDSA_ROTATING_PROFILE, whenBittensorCoreLoaded } from "@taostats-wallet/crypto"
import { getAccountMlDsaProfile } from "@taostats-wallet/keyring"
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

type HexString = `0x${string}`

export type SignWithMlDsaAccountOptions = {
  /** a MEV Shield inner transaction runs right after its carrier, which takes the generation before it */
  isShieldedInner?: boolean
}

/**
 * Signs `payload` with the quantum-resistant (ML-DSA-65) account at its address, if the network has
 * these accounts switched on. Returns the whole signed extrinsic: it can't be rebuilt from a
 * signature, so callers must broadcast (or hand back) `signedTransaction` and watch `hash`.
 */
export const signWithMlDsaAccount = async (
  chainId: DotNetworkId,
  registry: TypeRegistry,
  metadataRpc: HexString | undefined,
  payload: SignerPayloadJSON,
  options: SignWithMlDsaAccountOptions = {},
) => {
  const profile = getAccountMlDsaProfile(await keyringStore.getAccount(payload.address))
  if (profile === null) throw new Error("Not a quantum-resistant account")

  const enabled = await chainConnector.send<string | null>(
    chainId,
    "state_getStorage",
    [HASHED_ACCOUNTS_ENABLED_KEY],
    false,
  )
  if (enabled !== SCALE_TRUE) throw new Error(MLDSA_DISABLED_ERROR)

  const generation =
    profile === MLDSA_ROTATING_PROFILE
      ? await getRotatingMlDsaGeneration(chainId, metadataRpc, payload, options.isShieldedInner)
      : undefined

  // keys come from the WASM module, which the background script loads at startup
  await whenBittensorCoreLoaded()

  return withSecretKey(payload.address, (master) =>
    signMlDsaExtrinsic(registry, payload, master, profile, generation),
  )
}

/**
 * Each included transaction of a rotating account consumes one nonce and one key generation, and
 * the chain accepts only the stored generation, so the account can have one pending transaction.
 */
export const getRotatingMlDsaGeneration = async (
  chainId: DotNetworkId,
  metadataRpc: HexString | undefined,
  payload: Pick<SignerPayloadJSON, "address" | "nonce">,
  isShieldedInner = false,
) => {
  if (!metadataRpc) throw new Error("Metadata not found")
  const { builder } = parseMetadataRpc(metadataRpc)
  const registrations = builder.buildStorage("HashedAccounts", "MlDsaAccounts")
  const systemAccounts = builder.buildStorage("System", "Account")

  const at = await chainConnector.send<HexString>(chainId, "chain_getBlockHash", [], false)
  const [registration, systemAccount, nextIndex] = await Promise.all([
    chainConnector.send<HexString | null>(
      chainId,
      "state_getStorage",
      [registrations.keys.enc(payload.address), at],
      false,
    ),
    chainConnector.send<HexString | null>(
      chainId,
      "state_getStorage",
      [systemAccounts.keys.enc(payload.address), at],
      false,
    ),
    chainConnector.send<number>(chainId, "system_accountNextIndex", [payload.address], false),
  ])
  if (!registration) throw new Error(MLDSA_UNREGISTERED_ERROR)

  const { generation } = registrations.value.dec(registration) as { generation: bigint }
  const { nonce } = systemAccount
    ? (systemAccounts.value.dec(systemAccount) as { nonce: number })
    : { nonce: 0 }

  // a transaction of this account waits in the pool
  if (BigInt(nextIndex) !== BigInt(nonce)) throw new Error(MLDSA_PENDING_ERROR)

  const pendingBefore = BigInt(payload.nonce) - BigInt(nonce)
  if (pendingBefore < 0n) throw new Error("This transaction's nonce was already used")
  if (pendingBefore !== (isShieldedInner ? 1n : 0n)) throw new Error(MLDSA_PENDING_ERROR)

  return BigInt(generation) + pendingBefore
}
