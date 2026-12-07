import { SignerPayloadJSON } from "@polkadot/types/types"

import type { QuantumProfile } from "./helpers/mlDsa"

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DecodedCall<Args = any> = { pallet: string; method: string; args: Args }

export type PayloadSignerConfig = {
  address: string
  tip?: bigint
}

export type JsonRpcRequestSend = (
  method: string,
  params: unknown[],
  isCacheable?: boolean,
) => Promise<unknown>

export type SapiConnectorProps = {
  chainId: string // indicational only, used for logs
  send: JsonRpcRequestSend
  /** The ML-DSA profile of a wallet account that signs with a quantum-resistant key, else null */
  getQuantumProfile?: (address: string) => QuantumProfile | null | Promise<QuantumProfile | null>
  submit?: (
    payload: SignerPayloadJSON,
    signature?: `0x${string}`,
    txInfo?: any, // eslint-disable-line @typescript-eslint/no-explicit-any
  ) => Promise<{ hash: `0x${string}` }>
  submitWithBittensorMevShield?: (
    payload: SignerPayloadJSON,
    txInfo?: any, // eslint-disable-line @typescript-eslint/no-explicit-any
  ) => Promise<{ hash: `0x${string}` }>
  submitWithTaostatsShield?: (
    payload: SignerPayloadJSON,
    txInfo?: any, // eslint-disable-line @typescript-eslint/no-explicit-any
    signedInnerTxHex?: `0x${string}`,
  ) => Promise<{ hash: `0x${string}` }>
}
