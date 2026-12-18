import { hexToU8a, u8aToHex } from "@polkadot/util"
import { base64Decode, base64Encode } from "@polkadot/util-crypto"

import type { MetadataDef } from "./types"
import { TMetadataDef } from "../substrate/types"

// these are stored as base64 for lower storage size
export const decodeMetaCalls = (encoded: string) => base64Decode(encoded)

// these are stored as base64 for lower storage size
export const decodeMetadataRpc = (encoded: string) => u8aToHex(base64Decode(encoded))

// these are stored as base64 for lower storage size
export const encodeMetadataRpc = (metadataRpc: `0x${string}`) => base64Encode(hexToU8a(metadataRpc))

/**
 *
 * @param metadata
 * @returns a value that can be used to initialize a TypeRegistry
 */
export const getMetadataFromDef = (metadata: TMetadataDef) => {
  try {
    if (metadata.metadataRpc) return decodeMetadataRpc(metadata.metadataRpc)
    if (metadata.metaCalls) return decodeMetaCalls(metadata.metaCalls)
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn("Could not decode metadata from store", { metadata })
  }
  return undefined
}

/**
 * Builds the row stored for metadata a website provided through `pub(metadata.provide)`.
 *
 * Only the polkadot-js `MetadataDef` fields are copied: never `metadataRpc` or `rawMetadata`
 * (full runtime metadata, used to decode calls in the signing popup), nor `source` or anything
 * else the website sent.
 */
export const sanitizeDappMetadataDef = (request: MetadataDef): TMetadataDef => ({
  chain: request.chain,
  genesisHash: request.genesisHash,
  icon: request.icon,
  ss58Format: request.ss58Format,
  chainType: request.chainType,
  color: request.color,
  specVersion: request.specVersion,
  tokenDecimals: request.tokenDecimals,
  tokenSymbol: request.tokenSymbol,
  types: request.types,
  metaCalls: request.metaCalls,
  userExtensions: request.userExtensions,
  source: "dapp",
})

export const getMetadataRpcFromDef = (metadataDef?: TMetadataDef) => {
  if (metadataDef?.metadataRpc) return decodeMetadataRpc(metadataDef.metadataRpc)
  return undefined
}
