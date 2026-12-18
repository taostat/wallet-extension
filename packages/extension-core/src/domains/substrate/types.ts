import type { MetadataDef as PjsMetadataDef } from "@polkadot/extension-inject/types"
import type { HexString } from "@polkadot/util/types"
import type { DotNetworkId } from "@taostats-wallet/chaindata-provider"
import { SignerPayloadJSON } from "@substrate/txwrapper-core"

import { WalletTransactionInfo } from "../transactions"
import { SubstrateExtrinsicOutcome } from "./extrinsicEvents"

/**
 * Where a `db.metadata` row came from.
 * - `wallet`: fetched by the wallet from the chain's own RPC
 * - `dapp`: provided by a website through `pub(metadata.provide)`, approved by the user
 *
 * Only `wallet` rows are trusted. Before this was tracked, a website's object was stored as is,
 * so a row from then may carry a forged `source`: the db upgrade to version 12 strips `source` and
 * `metadataRpc` from every existing row (see `upgradeResetMetadataProvenance`).
 */
export type TMetadataDefSource = "wallet" | "dapp"

export interface TMetadataDef extends PjsMetadataDef {
  metadataRpc?: `0x${string}`
  source?: TMetadataDefSource
}

type SubstrateRequestSend = {
  chainId: DotNetworkId
  method: string
  params: unknown[]
  isCacheable?: boolean
}

type SubstrateRequestChainMetadata = {
  genesisHash: HexString
  specVersion?: number
}

type SubstrateRequestSubmit = {
  payload: SignerPayloadJSON
  signature?: HexString
  txInfo?: WalletTransactionInfo
}

type SubstrateResponseSubmit = {
  hash: HexString
}

/** Sign a payload with a local keypair account, without broadcasting it. */
type SubstrateRequestSign = {
  payload: SignerPayloadJSON
}

export type SubstrateResponseSign = {
  signature: HexString
  /** Hash of the signed extrinsic, known before it is broadcast. */
  extrinsicHash: HexString
}

/** Broadcast a payload signed with `pri(substrate.rpc.sign)`, and wait until it is in a block. */
type SubstrateRequestSubmitAndWatch = {
  payload: SignerPayloadJSON
  signature: HexString
  txInfo?: WalletTransactionInfo
}

/** The block that included the extrinsic (best or finalized), and what the extrinsic did there. */
export type SubstrateResponseSubmitAndWatch = SubstrateExtrinsicOutcome & {
  blockHash: HexString
}

type SubstrateRequestSubmitBittensorMevShield = {
  payload: SignerPayloadJSON
  // doesnt support hardware wallet, enforce it by not having signature here
  txInfo?: WalletTransactionInfo
}

type SubstrateRequestSubmitTaostatsShield = {
  payload: SignerPayloadJSON
  txInfo?: WalletTransactionInfo
  signedInnerTxHex?: `0x${string}`
}

export type SubstrateMessages = {
  "pri(substrate.rpc.send)": [SubstrateRequestSend, unknown]
  "pri(substrate.rpc.submit)": [SubstrateRequestSubmit, SubstrateResponseSubmit]
  "pri(substrate.rpc.sign)": [SubstrateRequestSign, SubstrateResponseSign]
  "pri(substrate.rpc.submitAndWatch)": [
    SubstrateRequestSubmitAndWatch,
    SubstrateResponseSubmitAndWatch,
  ]
  "pri(substrate.rpc.submit.withBittensorMevShield)": [
    SubstrateRequestSubmitBittensorMevShield,
    SubstrateResponseSubmit,
  ]
  "pri(substrate.rpc.submit.withTaostatsShield)": [
    SubstrateRequestSubmitTaostatsShield,
    SubstrateResponseSubmit,
  ]
  "pri(substrate.metadata.get)": [SubstrateRequestChainMetadata, TMetadataDef | undefined]
}
