import type { HexString } from "@polkadot/util/types"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Port } from "../../../types/base"
import type { TMetadataDef } from "../../substrate/types"
import type { MetadataDef, RequestMetadataId } from "../types"
import { db } from "../../../db"
import { requestStore } from "../../../libs/requests/store"
import { windowManager } from "../../../libs/WindowManager"
import { chaindataProvider } from "../../../rpcs/chaindata"
import MetadataHandler from "../handler"
import { sanitizeDappMetadataDef } from "../helpers"
import { provideMetadata } from "../requests"

vi.mock("../../../libs/Handler", () => ({
  ExtensionHandler: class {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    constructor(_stores: unknown) {}
  },
}))
vi.mock("../../../libs/WindowManager", () => ({
  windowManager: { popupOpen: vi.fn(async () => 1), popupClose: vi.fn() },
}))
vi.mock("../../../rpcs/chaindata", () => ({
  chaindataProvider: { getNetworkByGenesisHash: vi.fn() },
}))
vi.mock("../../../db", () => {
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

const KNOWN_GENESIS_HASH = `0x${"1f".repeat(32)}` as HexString
const UNKNOWN_GENESIS_HASH = `0x${"ab".repeat(32)}` as HexString
const URL = "https://dapp.example"

const rows = (db.metadata as unknown as { rows: Map<string, TMetadataDef> }).rows

const port = { onDisconnect: { addListener: vi.fn() } } as unknown as Port

const metadataDef = (extra: Record<string, unknown> = {}): MetadataDef =>
  ({
    chain: "Some chain",
    genesisHash: UNKNOWN_GENESIS_HASH,
    icon: "substrate",
    ss58Format: 42,
    chainType: "substrate",
    color: "#000000",
    specVersion: 100,
    tokenDecimals: 12,
    tokenSymbol: "UNIT",
    types: { Foo: "u32" },
    metaCalls: "bWV0YQ==",
    userExtensions: { CheckFoo: { extrinsic: {}, payload: {} } },
    ...extra,
  }) as MetadataDef

const pendingMetadataRequests = () => requestStore.allRequests("metadata")

const handler = new MetadataHandler({} as never)
const approve = (id: RequestMetadataId) =>
  handler.handle("1", "pri(metadata.approve)", { id }, port as never)

/** creates a metadata request for an unknown chain, as the user would see it */
const createRequest = async (request: MetadataDef) => {
  const result = provideMetadata(URL, request, port)
  await vi.waitFor(() => expect(pendingMetadataRequests()).toHaveLength(1))
  return { result, id: pendingMetadataRequests()[0].id as RequestMetadataId }
}

describe("metadata provided by websites", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    rows.clear()
    requestStore.clearRequests()
    vi.mocked(chaindataProvider.getNetworkByGenesisHash).mockImplementation(async (hash) =>
      (hash === KNOWN_GENESIS_HASH ? { id: "known" } : null) as never,
    )
  })

  describe("sanitizeDappMetadataDef", () => {
    it("keeps only MetadataDef fields and marks the row as provided by a dapp", () => {
      const request = metadataDef({
        metadataRpc: "forged",
        rawMetadata: "0x1234",
        source: "wallet",
        somethingElse: true,
      })

      const sanitized = sanitizeDappMetadataDef(request)

      expect(sanitized).toEqual({
        chain: "Some chain",
        genesisHash: UNKNOWN_GENESIS_HASH,
        icon: "substrate",
        ss58Format: 42,
        chainType: "substrate",
        color: "#000000",
        specVersion: 100,
        tokenDecimals: 12,
        tokenSymbol: "UNIT",
        types: { Foo: "u32" },
        metaCalls: "bWV0YQ==",
        userExtensions: { CheckFoo: { extrinsic: {}, payload: {} } },
        source: "dapp",
      })
      expect(sanitized).not.toHaveProperty("metadataRpc")
      expect(sanitized).not.toHaveProperty("rawMetadata")
      expect(sanitized).not.toHaveProperty("somethingElse")
    })

    it("keeps the genesis hash as sent, which is how signing payloads look it up", () => {
      const genesisHash = UNKNOWN_GENESIS_HASH.toUpperCase().replace("0X", "0x")
      const sanitized = sanitizeDappMetadataDef(metadataDef({ genesisHash }))
      expect(sanitized.genesisHash).toBe(genesisHash)
    })
  })

  describe("provideMetadata", () => {
    it.each([
      ["lowercase", KNOWN_GENESIS_HASH],
      ["uppercase", KNOWN_GENESIS_HASH.toUpperCase().replace("0X", "0x")],
    ])(
      "refuses a chain the wallet knows (%s genesis hash) without prompting",
      async (_label, genesisHash) => {
        const result = await provideMetadata(URL, metadataDef({ genesisHash }), port)

        expect(result).toBe(false)
        expect(pendingMetadataRequests()).toHaveLength(0)
        expect(windowManager.popupOpen).not.toHaveBeenCalled()
        expect(db.metadata.put).not.toHaveBeenCalled()
      },
    )

    it.each([
      ["null", null],
      ["a string", "metadata"],
      ["an array", [metadataDef()]],
      ["no genesisHash", metadataDef({ genesisHash: undefined })],
      ["a non-hex genesisHash", metadataDef({ genesisHash: "polkadot" })],
      ["a short genesisHash", metadataDef({ genesisHash: "0x1234" })],
      ["no specVersion", metadataDef({ specVersion: undefined })],
      ["a string specVersion", metadataDef({ specVersion: "100" })],
      ["a negative specVersion", metadataDef({ specVersion: -1 })],
      ["a fractional specVersion", metadataDef({ specVersion: 1.5 })],
    ])("rejects a request with %s", async (_label, request) => {
      await expect(provideMetadata(URL, request, port)).rejects.toThrow("Invalid metadata")

      expect(pendingMetadataRequests()).toHaveLength(0)
      expect(windowManager.popupOpen).not.toHaveBeenCalled()
    })

    it("asks the user for a chain the wallet doesn't know", async () => {
      void provideMetadata(URL, metadataDef(), port)

      await vi.waitFor(() => expect(pendingMetadataRequests()).toHaveLength(1))
      expect(pendingMetadataRequests()[0]).toMatchObject({ url: URL })
      expect(windowManager.popupOpen).toHaveBeenCalledTimes(1)
    })
  })

  describe("metadataApprove", () => {
    it("stores the sanitised metadata of a chain the wallet doesn't know", async () => {
      const { result, id } = await createRequest(
        metadataDef({ metadataRpc: "forged", rawMetadata: "0x1234" }),
      )

      expect(await approve(id)).toBe(true)
      expect(await result).toBe(true)

      expect(db.metadata.put).toHaveBeenCalledTimes(1)
      const stored = rows.get(UNKNOWN_GENESIS_HASH)
      expect(stored).toEqual(sanitizeDappMetadataDef(metadataDef()))
      expect(stored).not.toHaveProperty("metadataRpc")
      expect(stored).not.toHaveProperty("rawMetadata")
      expect(stored?.source).toBe("dapp")
    })

    it("replaces a previous dapp row of a chain the wallet doesn't know", async () => {
      rows.set(UNKNOWN_GENESIS_HASH, { ...sanitizeDappMetadataDef(metadataDef()), specVersion: 1 })
      const { result, id } = await createRequest(metadataDef())

      expect(await approve(id)).toBe(true)
      expect(await result).toBe(true)
      expect(rows.get(UNKNOWN_GENESIS_HASH)?.specVersion).toBe(100)
    })

    it("writes nothing if the chain became known to the wallet", async () => {
      const { result, id } = await createRequest(metadataDef())
      vi.mocked(chaindataProvider.getNetworkByGenesisHash).mockResolvedValue({
        id: "added",
      } as never)

      expect(await approve(id)).toBe(false)
      expect(await result).toBe(false)
      expect(db.metadata.put).not.toHaveBeenCalled()
      expect(pendingMetadataRequests()).toHaveLength(0)
    })

    it("replaces the row the wallet fetched for a network it no longer knows", async () => {
      // e.g. a custom network that was removed: its wallet row stays in the db
      rows.set(UNKNOWN_GENESIS_HASH, {
        ...sanitizeDappMetadataDef(metadataDef()),
        specVersion: 1,
        metadataRpc: "real" as `0x${string}`,
        source: "wallet",
      })
      const { result, id } = await createRequest(metadataDef())

      expect(await approve(id)).toBe(true)
      expect(await result).toBe(true)

      const stored = rows.get(UNKNOWN_GENESIS_HASH)
      expect(stored).toEqual(sanitizeDappMetadataDef(metadataDef()))
      expect(stored).not.toHaveProperty("metadataRpc")
      expect(stored?.source).toBe("dapp")
    })
  })
})
