import { Transaction as DbTransaction } from "dexie"

import { TMetadataDef } from "../../domains/substrate/types"

/**
 * For DB version 12.
 *
 * Before metadata provenance was tracked, `pub(metadata.provide)` stored the object a website
 * sent as is, so an existing row may carry a forged `source: "wallet"` along with forged runtime
 * metadata (`metadataRpc`). No row stored before this version can be trusted: strip both.
 *
 * The other fields are kept: rows of chains the wallet doesn't know are still needed to sign.
 * Chains the wallet knows refetch their metadata from the chain on next use (see getMetadataDef).
 */
export const upgradeResetMetadataProvenance = async (tx: DbTransaction) => {
  await tx
    .table<TMetadataDef, string>("metadata")
    .toCollection()
    .modify((metadataDef) => {
      delete metadataDef.source
      delete metadataDef.metadataRpc
    })
}
