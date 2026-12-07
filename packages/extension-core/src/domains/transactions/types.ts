import { Address } from "@taostats-wallet/balances"
import { DotNetworkId, TokenId } from "@taostats-wallet/chaindata-provider"

import type { ExtrinsicEventRecord } from "../substrate/extrinsicEvents"
import { SignerPayloadJSON } from "../signing/types"

// unknown for substrate txs from dapps
export type TransactionStatus = "unknown" | "pending" | "success" | "error" | "replaced"

export type WatchTransactionOptions = {
  siteUrl?: string
  /**
   * The signed extrinsic's hash, when it can't be rebuilt from the payload and signature
   * (Bittensor ML-DSA accounts, whose proof is in the signer field)
   */
  extrinsicHash?: `0x${string}`
  notifications?: boolean
  /**
   * Used to store extra information about this tx.
   * For populating the transaction history.
   * In the future we should migrate transferInfo into this.
   */
  txInfo?: WalletTransactionInfo
  /**
   * Called once: with the first block found to include the extrinsic (best or finalized), or with
   * `null` when the watch stops (after 90 s) without having found one.
   */
  onInBlock?: (inBlock: ExtrinsicInBlock | null) => void
}

/** A block that includes the watched extrinsic. */
export type ExtrinsicInBlock = {
  blockHash: `0x${string}`
  blockNumber: number
  /** The extrinsic's index in the block. */
  extrinsicIndex: number
  /** `error` when the extrinsic failed on chain (`System.ExtrinsicFailed`). */
  result: "success" | "error"
  /** The block's `System.Events`, decoded: every extrinsic's, not only this one's. */
  events: ExtrinsicEventRecord[]
}

/** @deprecated */
export type WalletTransactionTransferInfo = {
  /** @deprecated */
  tokenId?: TokenId
  /** @deprecated */
  value?: string
  /** @deprecated */
  to?: Address
}

export type WalletTransactionInfo =
  | { type: "transfer"; tokenId: TokenId; value: string; to: Address }
  | { type: "approve-erc20"; tokenId: TokenId; contractAddress: string; amount: string }
  | {
      type: "swap-simpleswap"
      exchangeId: string
      fromTokenId: TokenId
      toTokenId: TokenId
      fromAmount: string
      toAmount: string
      to: Address
    }
  | {
      type: "swap-stealthex"
      exchangeId: string
      fromTokenId: TokenId
      toTokenId: TokenId
      fromAmount: string
      toAmount: string
      to: Address
    }
  | {
      type: "swap-lifi"
      protocolName: string
      fromTokenId: TokenId
      toTokenId: TokenId
      fromAmount: string
      toAmount: string
      to: Address
    }

/** @deprecated */
export type LegacyWalletTransactionBase = WalletTransactionTransferInfo & {
  account: Address
  siteUrl?: string
  timestamp: number
  hash: string
  status: TransactionStatus
  isReplacement?: boolean
  label?: string
  nonce?: number
  blockNumber?: string
  confirmed?: boolean
  txInfo?: WalletTransactionInfo
}

/** @deprecated */
export type LegacyWalletTransactionDot = LegacyWalletTransactionBase & {
  networkType: "substrate"
  genesisHash: `0x${string}`
  unsigned: SignerPayloadJSON
}

// Named Wallet* this to avoid conflicts with types from various Dexie, Polkadot and Ethers libraries
/** @deprecated */
export type LegacyWalletTransaction = LegacyWalletTransactionDot

export type WalletTransactionDot = {
  id: string
  platform: "polkadot"
  networkId: DotNetworkId
  account: Address
  hash: `0x${string}`
  payload: SignerPayloadJSON
  status: TransactionStatus
  confirmed: boolean
  siteUrl?: string
  label?: string
  nonce: number
  timestamp: number
  txInfo?: WalletTransactionInfo
  blockNumber?: string
  extrinsicIndex?: number
  /**
   * Taostats Shield: hide the explorer link until the submit API returns the indexed hash.
   * The local `hash` is the inner extrinsic and is not what Taostats lists.
   */
  hideExplorerLink?: boolean
  /** Hash returned by the Taostats Shield API, used for the explorer link. */
  explorerId?: string
}

export type WalletTransaction = WalletTransactionDot
