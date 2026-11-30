import { Token } from "@taostats-wallet/chaindata-provider"
import { afterEach, describe, expect, it, vi } from "vitest"

import { fetchTokenRates } from "./TokenRates"

const getTokens = (netuids: number[]) =>
  Object.fromEntries(
    netuids.map((netuid) => {
      const id = `bittensor:substrate-dtao:${netuid}`
      return [id, { id, type: "substrate-dtao", networkId: "bittensor", netuid } as Token]
    }),
  )

const entry = (netuid: number, price: number, change24h = 0) => [
  [price, 1000, change24h, { id: String(netuid) }],
]

// same order as the API
const API_RATES = [
  entry(0, 184),
  entry(128, 0.5),
  entry(129, 1.6),
  entry(13, 0.7),
  entry(130, 1.3),
  entry(74, 0.61, 3.23),
  entry(75, 3.2, -1.14),
]

const mockApi = (rates: unknown, ok = true) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok, json: async () => structuredClone(rates) })),
  )

const SN75 = "bittensor:substrate-dtao:75"

describe("fetchTokenRates", () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ["the wallet has the same subnets as the API", [0, 13, 74, 75, 128, 129, 130]],
    ["the API has subnets unknown to the wallet", [0, 13, 74, 75, 128]],
    ["a subnet is disabled in the wallet", [0, 13, 74, 75, 128, 130]],
    ["the wallet has subnets unknown to the API", [0, 13, 74, 75, 127, 128, 129, 130]],
    ["root is disabled in the wallet", [13, 74, 75, 128]],
  ])("prices each subnet using its netuid when %s", async (_, netuids) => {
    mockApi(API_RATES)

    const rates = await fetchTokenRates(getTokens(netuids), ["usd", "tao"])

    expect(rates[SN75].usd).toEqual({ price: 3.2, marketCap: 1000, change24h: -1.14 })
    expect(rates[SN75].tao?.price).toBeCloseTo(3.2 / 184)
    expect(rates["bittensor:substrate-dtao:74"].usd?.price).toBe(0.61)
  })

  it("supports any currency order, and adds tao", async () => {
    mockApi(API_RATES)
    const a = await fetchTokenRates(getTokens([0, 75]), ["tao", "usd"])
    const b = await fetchTokenRates(getTokens([0, 75]), ["usd"])
    expect(a).toEqual(b)
  })

  it("prices native TAO as root", async () => {
    mockApi(API_RATES)
    const rates = await fetchTokenRates(getTokens([0]), ["usd", "tao"])
    expect(rates["bittensor:substrate-native"].usd?.price).toBe(184)
    expect(rates["bittensor:substrate-native"].tao?.price).toBe(1)
  })

  it("prices all the staking positions of a subnet", async () => {
    mockApi(API_RATES)
    const id = `${SN75}:hotkey`
    const rates = await fetchTokenRates(
      { ...getTokens([0, 75]), [id]: { ...getTokens([75])[SN75], id } as Token },
      ["usd"],
    )
    expect(rates[id].usd?.price).toBe(3.2)
  })

  it("has no price for a subnet which is missing or unidentified in the API response", async () => {
    mockApi([entry(0, 184), [[9, 1000, 0]], null])
    const rates = await fetchTokenRates(getTokens([0, 75]), ["usd"])
    expect(rates[SN75]).toBeNull()
  })

  it("throws if the request fails, so previous rates are kept", async () => {
    mockApi([], false)
    await expect(fetchTokenRates(getTokens([0, 75]))).rejects.toThrow()
  })
})
