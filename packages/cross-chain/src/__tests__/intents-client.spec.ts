import {
  DEFAULT_CHAINS,
  DEFAULT_QUOTER_URL,
  ETHEREUM,
  KNOWN_SETTLERS,
  SUBTENSOR_EVM,
  TYPEHASH_16AE,
  TYPEHASH_V2,
} from "@tao.com/intents-sdk"
import { mainnet } from "viem/chains"
import { describe, expect, it, vi } from "vitest"

import type { CrossChainConfig } from "../config"
import { defaultCrossChainConfig } from "../config"
import {
  createEvmPublicClients,
  createTaoIntents,
  EVM_RPC_TIMEOUT_MS,
  FILL_WINDOW_SECONDS,
  orderWatchOptions,
  QUOTER_TIMEOUT_MS,
} from "../intents-client"
import { mockJsonRpcFetch } from "./rpc-mock"

/** Not the built-in defaults, so the tests show the config's URLs are the ones used. */
const ETHEREUM_RPC = "https://eth.rpc.example"
const BITTENSOR_RPC = "https://bittensor.rpc.example"
const QUOTER_URL = "https://api.example/api/wallet-extension/cross-chain/quotes"
const CONFIG: CrossChainConfig = {
  enabled: true,
  evmRpcUrls: { ethereum: ETHEREUM_RPC, bittensor: BITTENSOR_RPC },
  orderPollIntervalMs: 12_000,
  quoterUrl: QUOTER_URL,
}
const DEFAULTS = defaultCrossChainConfig("https://taostats.io/api/wallet-extension")

/**
 * The public endpoints the SDK and viem would otherwise use, our old proxy's path, and TAO.com's
 * Quoter (quotes go through our API, which holds the API key).
 */
const DEFAULT_RPC_HOSTS = [
  new URL(DEFAULT_CHAINS[SUBTENSOR_EVM].rpcUrl!).host, // lite.chain.opentensor.ai
  ...mainnet.rpcUrls.default.http.map((url) => new URL(url).host), // eth.merkle.io
]
const FORBIDDEN = [...DEFAULT_RPC_HOSTS, "/evm-rpc", new URL(DEFAULT_QUOTER_URL).host]

const containsForbidden = (value: unknown) => {
  const text = JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v))
  return FORBIDDEN.filter((needle) => text.includes(needle))
}

describe("createEvmPublicClients", () => {
  it("uses exactly the config's URLs, in the transports and in the chains", () => {
    const clients = createEvmPublicClients(CONFIG.evmRpcUrls)

    expect(clients[ETHEREUM].chain?.id).toBe(1)
    expect(clients[SUBTENSOR_EVM].chain?.id).toBe(964)
    expect(clients[ETHEREUM].transport.url).toBe(ETHEREUM_RPC)
    expect(clients[SUBTENSOR_EVM].transport.url).toBe(BITTENSOR_RPC)
    expect(clients[ETHEREUM].chain?.rpcUrls).toEqual({ default: { http: [ETHEREUM_RPC] } })
    expect(clients[SUBTENSOR_EVM].chain?.rpcUrls).toEqual({ default: { http: [BITTENSOR_RPC] } })
    expect(containsForbidden(clients[ETHEREUM].chain)).toEqual([])
    expect(containsForbidden(clients[SUBTENSOR_EVM].chain)).toEqual([])
  })

  it("uses viem's normal 10 s timeout and no batching", () => {
    expect(EVM_RPC_TIMEOUT_MS).toBe(10_000)
    const clients = createEvmPublicClients(CONFIG.evmRpcUrls)
    for (const client of [clients[ETHEREUM], clients[SUBTENSOR_EVM]]) {
      expect(client.transport.timeout).toBe(EVM_RPC_TIMEOUT_MS)
      expect(client.batch?.multicall).toBeFalsy()
    }
  })

  it("reads the keyless Blockmachine endpoints by default", () => {
    const clients = createEvmPublicClients(DEFAULTS.evmRpcUrls)
    expect(clients[ETHEREUM].transport.url).toBe("https://rpc-eth.blockmachine.io")
    expect(clients[SUBTENSOR_EVM].transport.url).toBe("https://rpc.blockmachine.io")
  })

  it("refuses a hand-built config whose URLs the config check would refuse", () => {
    const urls = (ethereum: string, bittensor = BITTENSOR_RPC) => ({ ethereum, bittensor })
    expect(() => createEvmPublicClients(urls("http://eth.rpc.example"))).toThrow(
      /chain 1 is unusable: http: is only allowed to localhost/,
    )
    expect(() => createEvmPublicClients(urls(ETHEREUM_RPC, ""))).toThrow(
      /chain 964 is unusable: not a URL/,
    )
    expect(() => createEvmPublicClients(urls("wss://eth.rpc.example"))).toThrow(/must be https/)
    expect(() =>
      createEvmPublicClients({ ethereum: ETHEREUM_RPC } as CrossChainConfig["evmRpcUrls"]),
    ).toThrow(/chain 964 is unusable: missing/)
    expect(() => createEvmPublicClients(urls("http://localhost:8545"))).not.toThrow()
  })
})

describe("createTaoIntents", () => {
  it("leaves no public default RPC, or the old proxy, in the SDK's chain configs", () => {
    expect(DEFAULT_RPC_HOSTS).toEqual(["lite.chain.opentensor.ai", "eth.merkle.io"])
    const chains = createTaoIntents({ config: CONFIG }).getChains()

    expect(chains.map((c) => [c.id, c.rpcUrl])).toEqual([
      [ETHEREUM, ETHEREUM_RPC],
      [SUBTENSOR_EVM, BITTENSOR_RPC],
    ])
    expect(containsForbidden(chains)).toEqual([])
  })

  it("defaults the fill window to the website's 300 s and validates an override", () => {
    expect(FILL_WINDOW_SECONDS).toBe(300)
    expect(() => createTaoIntents({ config: CONFIG, fillWindowSeconds: 30 })).toThrow(
      /fillWindowSeconds/,
    )
    expect(() => createTaoIntents({ config: CONFIG, fillWindowSeconds: 600 })).not.toThrow()
  })

  it("refuses a hand-built config whose quotes URL the config check would refuse", () => {
    const withQuoter = (quoterUrl: string) => ({ config: { ...CONFIG, quoterUrl } })
    expect(() => createTaoIntents(withQuoter("http://api.example/quotes"))).toThrow(
      /quotes URL is unusable: http: is only allowed to localhost/,
    )
    expect(() => createTaoIntents(withQuoter("https://key:secret@api.example/quotes"))).toThrow(
      /quotes URL is unusable: must not carry credentials/,
    )
    expect(() => createTaoIntents(withQuoter(""))).toThrow(/quotes URL is unusable: not a URL/)
    expect(() =>
      createTaoIntents({
        config: { ...CONFIG, quoterUrl: undefined } as unknown as CrossChainConfig,
      }),
    ).toThrow(/quotes URL is unusable: missing/)
    expect(() => createTaoIntents(withQuoter("http://localhost:3001/quotes"))).not.toThrow()
  })

  it("sends the SDK's own reads, on both chains, to the config's URLs only", async () => {
    const filled = `0x${"00".repeat(31)}01`
    // The contract Bittensor runs, as the Quoter names it (`approvalSpender`): the 16AE one, not the
    // SDK's built-in default, so the reads below show the lookup is followed.
    const [live] = KNOWN_SETTLERS[TYPEHASH_16AE][SUBTENSOR_EVM] ?? []
    const lookups: string[] = []
    const readContracts: string[] = []
    const rpc = mockJsonRpcFetch(
      (method, params) => {
        if (method !== "eth_call") return undefined
        readContracts.push((params[0] as { to: string }).to.toLowerCase())
        return filled
      },
      {
        urls: [ETHEREUM_RPC, BITTENSOR_RPC],
        // The SDK's settler lookup: an indicative quote out of the chain, whose spender is its contract.
        quoter: {
          url: QUOTER_URL,
          answer: ({ originChainId }) => {
            lookups.push(String(originChainId))
            return {
              quote: { validUntil: 4_000_000_000, preview: { outputs: [{ amount: "100000000" }] } },
              approvalSpender: live,
            }
          },
        },
      },
    )
    try {
      const intents = createTaoIntents({ config: CONFIG })
      // An order whose contracts aren't known (saved by an older version).
      const order = intents.getOrder({
        orderId: `0x${"0d".repeat(32)}`,
        originChainId: SUBTENSOR_EVM,
        destinationChainId: ETHEREUM,
        fillDeadline: 4_000_000_000,
      })

      await expect(order.getStatus()).resolves.toMatchObject({ state: "filled" })

      const chainReads = rpc.requests.filter((r) => r.method !== "quote")
      // On Bittensor one read finds the contract that knows the order, and one reads its state.
      expect(chainReads.map((r) => r.url).sort()).toEqual([
        BITTENSOR_RPC,
        BITTENSOR_RPC,
        ETHEREUM_RPC,
      ])
      // The settler lookup stays on: one Quoter call, for the origin chain. The order is read on the
      // contract it named, which knows the order, and on Ethereum's contract of the same format.
      expect(lookups).toEqual([String(SUBTENSOR_EVM)])
      // Through the config's quotes URL (our API), never TAO.com's Quoter, with no cookies and
      // nothing but the JSON content type: no key or token leaves the extension.
      const quotes = rpc.requests.filter((r) => r.method === "quote")
      expect(quotes.map((r) => r.url)).toEqual([QUOTER_URL])
      for (const { init } of quotes) {
        expect(init).toMatchObject({ method: "POST", credentials: "omit" })
        expect(init?.headers).toEqual({ "Content-Type": "application/json" })
      }
      expect(readContracts.sort()).toEqual(
        [live, live, KNOWN_SETTLERS[TYPEHASH_16AE][ETHEREUM]?.[0]]
          .map((address) => address?.toLowerCase())
          .sort(),
      )
      expect(containsForbidden(rpc.requests)).toEqual([])
    } finally {
      rpc.restore()
    }
  })

  it("reads an order that names its contracts on those, with two reads and no lookup", async () => {
    const [originSettler] = KNOWN_SETTLERS[TYPEHASH_V2][SUBTENSOR_EVM] ?? []
    const [destinationSettler] = KNOWN_SETTLERS[TYPEHASH_V2][ETHEREUM] ?? []
    const reads: string[] = []
    const rpc = mockJsonRpcFetch(
      (_method, params, url) => {
        reads.push(`${url} ${(params[0] as { to: string }).to.toLowerCase()}`)
        return `0x${"00".repeat(31)}01`
      },
      { urls: [ETHEREUM_RPC, BITTENSOR_RPC] },
    )
    try {
      const order = createTaoIntents({ config: CONFIG }).getOrder({
        orderId: `0x${"0d".repeat(32)}`,
        originChainId: SUBTENSOR_EVM,
        destinationChainId: ETHEREUM,
        fillDeadline: 4_000_000_000,
        originSettler,
        destinationSettler,
      })
      await expect(order.getStatus()).resolves.toMatchObject({ state: "filled" })
      expect(reads.sort()).toEqual([
        `${BITTENSOR_RPC} ${originSettler?.toLowerCase()}`,
        `${ETHEREUM_RPC} ${destinationSettler?.toLowerCase()}`,
      ])
    } finally {
      rpc.restore()
    }
  })
})

describe("quote timeout", () => {
  it("waits 20 s for a quote, longer than our API waits for TAO.com's Quoter (15 s)", async () => {
    expect(QUOTER_TIMEOUT_MS).toBe(20_000)
    vi.useFakeTimers()
    const aborts: number[] = []
    const started = Date.now()
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(
      (input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const url = typeof input === "string" ? input : String(input)
          if (url !== QUOTER_URL) return reject(new Error(`unexpected request to ${url}`))
          init?.signal?.addEventListener("abort", () => {
            aborts.push(Date.now() - started)
            reject(new DOMException("aborted", "AbortError"))
          })
        }),
    )
    try {
      // The settler lookup is a quote request: the first thing reading an order sends.
      const status = createTaoIntents({ config: CONFIG })
        .getOrder({
          orderId: `0x${"0d".repeat(32)}`,
          originChainId: SUBTENSOR_EVM,
          destinationChainId: ETHEREUM,
          fillDeadline: 4_000_000_000,
        })
        .getStatus()
        .catch(() => undefined)
      await vi.advanceTimersByTimeAsync(QUOTER_TIMEOUT_MS - 1)
      expect(aborts).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      // Each lookup is given up on at 20 s.
      expect(aborts.length).toBeGreaterThan(0)
      expect(aborts.every((at) => at === QUOTER_TIMEOUT_MS)).toBe(true)
      await vi.runAllTimersAsync()
      await status
    } finally {
      spy.mockRestore()
      vi.useRealTimers()
    }
  })
})

describe("orderWatchOptions", () => {
  it("polls orders at the config's interval", () => {
    expect(orderWatchOptions(CONFIG)).toEqual({ pollIntervalMs: 12_000 })
    expect(orderWatchOptions(DEFAULTS)).toEqual({ pollIntervalMs: 10_000 })
  })
})
