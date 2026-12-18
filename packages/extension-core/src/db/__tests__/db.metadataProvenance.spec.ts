import { Dexie } from "dexie"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { TMetadataDef } from "../../domains/substrate/types"

// ---------------------------------------------------------------------------------------------
// The real database class over fake-indexeddb (see vitest setup), opened over a database created
// at the previous schema version (11).
// ---------------------------------------------------------------------------------------------

const DB_NAME = "TaostatsExtension"

const KNOWN_GENESIS_HASH = "0x2f0555cc76fc2840a25a6ea3b9637146806f1f44b090c175ffde2a7e5ab36c03"
const UNKNOWN_GENESIS_HASH = `0x${"ab".repeat(32)}`

// what a website could store with the unfixed `metadataApprove`, which stored its raw object
const plantedKnownChainRow = {
  genesisHash: KNOWN_GENESIS_HASH,
  chain: "Bittensor",
  icon: "",
  ss58Format: 42,
  specVersion: 1000,
  tokenDecimals: 9,
  tokenSymbol: "TAO",
  types: {},
  metadataRpc: "Zm9yZ2Vk",
  source: "wallet",
}

const unknownChainRow = {
  genesisHash: UNKNOWN_GENESIS_HASH,
  chain: "Some chain",
  icon: "substrate",
  ss58Format: 7,
  chainType: "substrate",
  specVersion: 100,
  tokenDecimals: 12,
  tokenSymbol: "UNIT",
  types: { Foo: "u32" },
  metaCalls: "bWV0YQ==",
  userExtensions: { CheckFoo: { extrinsic: {}, payload: {} } },
  metadataRpc: "Zm9yZ2Vk",
  source: "dapp",
}

const transaction = { id: "tx-1", status: "success", timestamp: 1 }

/** creates the database as the previous release (schema version 11) left it */
const createPreviousVersionDb = async () => {
  const previous = new Dexie(DB_NAME)
  previous.version(11).stores({
    assetDiscovery: "id, tokenId, address",
    metadata: "genesisHash",
    phishing: "source, commitSha",
    transactions: "hash, status, timestamp",
    blobs: "id",
    transactionsV2: "id, status, timestamp",
  })
  await previous.open()
  await previous.table("metadata").bulkPut([plantedKnownChainRow, unknownChainRow])
  await previous.table("transactionsV2").put(transaction)
  previous.close()
}

/** the real database, as the service worker or the popup would open it */
const openDb = async () => {
  vi.resetModules()
  const { db } = await import("../db")
  await db.open()
  return db
}

describe("db: metadata provenance reset", () => {
  let opened: Dexie | undefined

  beforeEach(async () => {
    await Dexie.delete(DB_NAME)
  })

  afterEach(async () => {
    opened?.close()
    opened = undefined
    await Dexie.delete(DB_NAME)
  })

  it("strips source and metadataRpc from every existing metadata row", async () => {
    await createPreviousVersionDb()

    const db = await openDb()
    opened = db
    const rows = await db.metadata.toArray()

    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row).not.toHaveProperty("source")
      expect(row).not.toHaveProperty("metadataRpc")
    }
  })

  it("keeps the other fields of a row, which unknown chains need to sign", async () => {
    await createPreviousVersionDb()

    const db = await openDb()
    opened = db

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { metadataRpc, source, ...expected } = unknownChainRow
    expect(await db.metadata.get(UNKNOWN_GENESIS_HASH)).toEqual(expected)

    const known = (await db.metadata.get(KNOWN_GENESIS_HASH)) as TMetadataDef
    expect(known).toMatchObject({ chain: "Bittensor", specVersion: 1000 })
  })

  it("keeps the other tables and their data", async () => {
    await createPreviousVersionDb()

    const db = await openDb()
    opened = db

    expect(db.verno).toBe(12)
    expect(db.tables.map((table) => table.name).sort()).toEqual(
      ["assetDiscovery", "blobs", "metadata", "phishing", "transactions", "transactionsV2"].sort(),
    )
    expect(await db.transactionsV2.get("tx-1")).toEqual(transaction)
  })

  it("opens on a fresh install", async () => {
    const db = await openDb()
    opened = db

    expect(db.verno).toBe(12)
    expect(await db.metadata.count()).toBe(0)

    await db.metadata.put(unknownChainRow as TMetadataDef)
    expect(await db.metadata.get(UNKNOWN_GENESIS_HASH)).toEqual(unknownChainRow)
  })
})
