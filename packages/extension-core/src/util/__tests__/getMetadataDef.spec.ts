import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import type { HexString } from "@polkadot/util/types"
import { u8aToHex } from "@polkadot/util"
import { getConstantValueFromMetadata, getMetadataVersion } from "@taostats-wallet/scale"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { TMetadataDef } from "../../domains/substrate/types"
import { GENESIS_HASH } from "../../../tests/bittensor"

// ---------------------------------------------------------------------------------------------
// getMetadataDef over an in-memory `db.metadata`, with chaindata and chain RPC mocked.
// The module keeps in-memory caches, so it is re-imported (with fresh mocks) for every test.
// ---------------------------------------------------------------------------------------------

vi.mock("../../db", () => {
  const rows = new Map<string, TMetadataDef>()
  return {
    db: {
      metadata: {
        rows,
        get: vi.fn(async (genesisHash: string) => rows.get(genesisHash)),
        put: vi.fn(async (row: TMetadataDef) => {
          rows.set(row.genesisHash, row)
          return row.genesisHash
        }),
      },
    },
  }
})
vi.mock("../../rpcs/chain-connector", () => ({ chainConnector: { send: vi.fn() } }))
vi.mock("../../rpcs/chaindata", () => ({
  chaindataProvider: { getNetworkByGenesisHash: vi.fn(), getNetworkById: vi.fn() },
}))
vi.mock("../../config/sentry", () => ({ sentry: { captureException: vi.fn() } }))
vi.mock("@taostats-wallet/sapi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@taostats-wallet/sapi")>()),
  fetchBestMetadata: vi.fn(),
}))

// v15: the `.papi` Bittensor metadata is v16, which getMetadataDef discards from the store anyway
const metadataHex = u8aToHex(
  gunzipSync(
    readFileSync(
      path.join(__dirname, "../../../tests/fixtures/bittensor-testnet-metadata-v15.scale.gz"),
    ),
  ),
)

const UNKNOWN_GENESIS_HASH = `0x${"ab".repeat(32)}` as HexString

const SPEC_VERSION = getConstantValueFromMetadata<{ spec_version: number }>(
  metadataHex,
  "System",
  "Version",
).spec_version

const network = {
  id: "bittensor",
  name: "Bittensor",
  genesisHash: GENESIS_HASH,
  platform: "polkadot",
}

const load = async () => {
  vi.resetModules()
  const { getMetadataDef } = await import("../getMetadataDef")
  const { encodeMetadataRpc } = await import("../../domains/metadata/helpers")
  const { db } = await import("../../db")
  const { chainConnector } = await import("../../rpcs/chain-connector")
  const { chaindataProvider } = await import("../../rpcs/chaindata")
  const { fetchBestMetadata } = await import("@taostats-wallet/sapi")

  const rows = (db.metadata as unknown as { rows: Map<string, TMetadataDef> }).rows
  rows.clear()

  vi.mocked(chaindataProvider.getNetworkByGenesisHash).mockImplementation(async (hash) =>
    (hash === GENESIS_HASH ? network : null) as never,
  )
  vi.mocked(chaindataProvider.getNetworkById).mockImplementation(async (id) =>
    (id === network.id ? network : null) as never,
  )

  const rpc = { failMetadata: false }
  vi.mocked(chainConnector.send).mockImplementation((async (_chainId: string, method: string) => {
    if (method === "state_getRuntimeVersion") return { specVersion: SPEC_VERSION }
    if (method === "system_properties")
      return { ss58Format: 42, tokenDecimals: [9], tokenSymbol: ["TAO"] }
    throw new Error(`unexpected rpc ${method}`)
  }) as never)
  vi.mocked(fetchBestMetadata).mockImplementation(async () => {
    if (rpc.failMetadata) throw new Error("RPC down")
    return metadataHex
  })

  // a row a website could have written through `pub(metadata.provide)`: well-formed metadata,
  // matching specVersion, but not fetched by the wallet
  const forgedRow = (extra: Partial<TMetadataDef> = {}): TMetadataDef =>
    ({
      genesisHash: GENESIS_HASH,
      chain: "Forged",
      icon: "",
      ss58Format: 42,
      specVersion: SPEC_VERSION,
      tokenDecimals: 9,
      tokenSymbol: "TAO",
      types: {},
      metadataRpc: encodeMetadataRpc(metadataHex),
      ...extra,
    }) as TMetadataDef

  return { getMetadataDef, db, rows, rpc, fetchBestMetadata, forgedRow }
}

describe("getMetadataDef", () => {
  it("uses a metadata fixture the store accepts", () => {
    expect(getMetadataVersion(metadataHex)).toBe(15)
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe("known chain", () => {
    it("does not return a stored row without provenance on the specVersion fast path", async () => {
      const { getMetadataDef, rows, forgedRow } = await load()
      rows.set(GENESIS_HASH, forgedRow())

      const result = await getMetadataDef(GENESIS_HASH, SPEC_VERSION)

      expect(result?.chain).not.toBe("Forged")
      expect(result?.source).toBe("wallet")
    })

    it.each([
      ["without provenance", {}],
      ["provided by a dapp", { source: "dapp" as const }],
    ])(
      "replaces a stored row %s with the chain-fetched metadata",
      async (_label, extra: Partial<TMetadataDef>) => {
        const { getMetadataDef, rows, forgedRow, fetchBestMetadata } = await load()
        rows.set(GENESIS_HASH, forgedRow(extra))

        const result = await getMetadataDef(GENESIS_HASH, SPEC_VERSION)

        expect(fetchBestMetadata).toHaveBeenCalledTimes(1)
        expect(result).toMatchObject({
          genesisHash: GENESIS_HASH,
          chain: "Bittensor",
          specVersion: SPEC_VERSION,
          source: "wallet",
        })
        expect(rows.get(GENESIS_HASH)).toEqual(result)
      },
    )

    it("does not return an untrusted row when no specVersion is requested", async () => {
      const { getMetadataDef, rows, forgedRow } = await load()
      rows.set(GENESIS_HASH, forgedRow())

      const result = await getMetadataDef(GENESIS_HASH)

      expect(result).toMatchObject({ chain: "Bittensor", source: "wallet" })
    })

    it("returns undefined rather than an untrusted row when the chain fetch fails", async () => {
      const { getMetadataDef, rows, rpc, forgedRow } = await load()
      rows.set(GENESIS_HASH, forgedRow({ source: "dapp" }))
      rpc.failMetadata = true

      const result = await getMetadataDef(GENESIS_HASH, SPEC_VERSION)

      expect(result).toBeUndefined()
      // the untrusted row is left alone, but never served
      expect(rows.get(GENESIS_HASH)?.chain).toBe("Forged")
    })

    it("does not serve an untrusted row from the in-memory cache after a failed fetch", async () => {
      const { getMetadataDef, rows, rpc, forgedRow } = await load()
      rows.set(GENESIS_HASH, forgedRow())
      rpc.failMetadata = true

      expect(await getMetadataDef(GENESIS_HASH, SPEC_VERSION)).toBeUndefined()
      expect(await getMetadataDef(GENESIS_HASH)).toBeUndefined()
    })

    it("replaces an untrusted row with a higher specVersion than the chain's", async () => {
      const { getMetadataDef, rows, forgedRow } = await load()
      rows.set(GENESIS_HASH, forgedRow({ specVersion: SPEC_VERSION + 1000 }))

      const result = await getMetadataDef(GENESIS_HASH)

      expect(result).toMatchObject({ chain: "Bittensor", specVersion: SPEC_VERSION })
      expect(rows.get(GENESIS_HASH)).toEqual(result)
    })

    it("refetches when an untrusted row holds undecodable metadata", async () => {
      const { getMetadataDef, rows, forgedRow } = await load()
      rows.set(GENESIS_HASH, forgedRow({ metadataRpc: "not metadata" as `0x${string}` }))

      const result = await getMetadataDef(GENESIS_HASH, SPEC_VERSION)

      expect(result).toMatchObject({ chain: "Bittensor", source: "wallet" })
    })

    it("returns a wallet row on the fast path without fetching metadata", async () => {
      const { getMetadataDef, rows, forgedRow, fetchBestMetadata } = await load()
      const walletRow = forgedRow({ chain: "Bittensor", source: "wallet" })
      rows.set(GENESIS_HASH, walletRow)

      const result = await getMetadataDef(GENESIS_HASH, SPEC_VERSION)

      expect(result).toEqual(walletRow)
      expect(fetchBestMetadata).not.toHaveBeenCalled()
    })

    it("returns a wallet row when the runtime version matches it", async () => {
      const { getMetadataDef, rows, forgedRow, fetchBestMetadata } = await load()
      const walletRow = forgedRow({ chain: "Bittensor", source: "wallet" })
      rows.set(GENESIS_HASH, walletRow)

      const result = await getMetadataDef(GENESIS_HASH)

      expect(result).toEqual(walletRow)
      expect(fetchBestMetadata).not.toHaveBeenCalled()
    })

    it("stores chain-fetched metadata with wallet provenance", async () => {
      const { getMetadataDef, db } = await load()

      const result = await getMetadataDef(GENESIS_HASH, SPEC_VERSION)

      expect(result?.source).toBe("wallet")
      expect(db.metadata.put).toHaveBeenCalledWith(expect.objectContaining({ source: "wallet" }))
    })
  })

  describe("unknown chain", () => {
    it("returns a dapp row without its metadataRpc", async () => {
      const { getMetadataDef, rows, forgedRow, fetchBestMetadata } = await load()
      const dappRow = forgedRow({
        genesisHash: UNKNOWN_GENESIS_HASH,
        chain: "Some chain",
        types: { Foo: "u32" },
        source: "dapp",
      })
      rows.set(UNKNOWN_GENESIS_HASH, dappRow)

      const result = await getMetadataDef(UNKNOWN_GENESIS_HASH, SPEC_VERSION)

      expect(result).toBeDefined()
      expect(result).not.toHaveProperty("metadataRpc")
      expect(result).toMatchObject({ chain: "Some chain", types: { Foo: "u32" } })
      expect(fetchBestMetadata).not.toHaveBeenCalled()
      // the stored row itself is untouched
      expect(rows.get(UNKNOWN_GENESIS_HASH)?.metadataRpc).toBe(dappRow.metadataRpc)
    })

    it("returns a dapp row holding undecodable metadata without it", async () => {
      const { getMetadataDef, rows, forgedRow } = await load()
      rows.set(
        UNKNOWN_GENESIS_HASH,
        forgedRow({
          genesisHash: UNKNOWN_GENESIS_HASH,
          metadataRpc: "not metadata" as `0x${string}`,
          source: "dapp",
        }),
      )

      const result = await getMetadataDef(UNKNOWN_GENESIS_HASH, SPEC_VERSION)

      expect(result).toMatchObject({ genesisHash: UNKNOWN_GENESIS_HASH, source: "dapp" })
      expect(result).not.toHaveProperty("metadataRpc")
    })

    it("returns a row without provenance without its metadataRpc", async () => {
      const { getMetadataDef, rows, forgedRow } = await load()
      rows.set(UNKNOWN_GENESIS_HASH, forgedRow({ genesisHash: UNKNOWN_GENESIS_HASH }))

      const result = await getMetadataDef(UNKNOWN_GENESIS_HASH)

      expect(result).toBeDefined()
      expect(result).not.toHaveProperty("metadataRpc")
    })
  })
})
