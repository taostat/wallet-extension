import { DEFAULT_QUOTER_URL } from "@tao.com/intents-sdk"
import { describe, expect, it, vi } from "vitest"

import {
  CROSS_CHAIN_CONFIG_TIMEOUT_MS,
  defaultCrossChainConfig,
  defaultQuoterUrl,
  fetchCrossChainConfig,
  parseCrossChainConfig,
  TAO_COM_QUOTER_URL,
} from "../config"

const API = "https://taostats.io/api/wallet-extension"
const CONFIG_URL = `${API}/cross-chain/config`
const QUOTES_URL = `${API}/cross-chain/quotes`
const DEFAULTS = defaultCrossChainConfig(API)

/** Differs from the defaults in every field, so a server answer is told apart from a fallback. */
const BODY = {
  enabled: false,
  evmRpcUrls: { ethereum: "https://eth.rpc.example", bittensor: "https://bittensor.rpc.example" },
  orderPollIntervalMs: 15_000,
}

type FetchMock = Mock<Promise<Response>, Parameters<typeof fetch>>

const mockFetch = (impl: (...args: Parameters<typeof fetch>) => Promise<Response>): FetchMock =>
  vi.fn(impl)

const answering = (body: unknown, status = 200) =>
  mockFetch(
    async () =>
      new Response(typeof body === "string" ? body : JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
  )

/** Never answers, and ignores the abort signal. */
const hanging = () => mockFetch(() => new Promise<Response>(() => {}))

/** `BODY` as the config it gives: quotes through our API at `API`. */
const CONFIG = { ...BODY, quoterUrl: QUOTES_URL }

const withUrls = (urls: Record<string, unknown>) => ({
  ...BODY,
  evmRpcUrls: { ...BODY.evmRpcUrls, ...urls },
})

const fallback = (problem: RegExp, config = DEFAULTS) => ({
  config,
  source: "default",
  problem: expect.stringMatching(problem),
})

describe("defaultCrossChainConfig", () => {
  it("reads keyless Blockmachine, is enabled, polls orders every 10 s and quotes through our API", () => {
    expect(DEFAULTS).toEqual({
      enabled: true,
      evmRpcUrls: {
        ethereum: "https://rpc-eth.blockmachine.io",
        bittensor: "https://rpc.blockmachine.io",
      },
      orderPollIntervalMs: 10_000,
      quoterUrl: "https://taostats.io/api/wallet-extension/cross-chain/quotes",
    })
    expect(parseCrossChainConfig(DEFAULTS, API)).toEqual({ ok: true, config: DEFAULTS })
  })

  it("can't be changed by whoever is handed it", () => {
    expect(Object.isFrozen(DEFAULTS)).toBe(true)
    expect(Object.isFrozen(DEFAULTS.evmRpcUrls)).toBe(true)
  })

  it.each([
    [`${API}/`, QUOTES_URL],
    [`${API}///`, QUOTES_URL],
    [
      "http://localhost:3001/api/wallet-extension",
      "http://localhost:3001/api/wallet-extension/cross-chain/quotes",
    ],
    [
      "http://127.0.0.1:3001/api/wallet-extension/",
      "http://127.0.0.1:3001/api/wallet-extension/cross-chain/quotes",
    ],
    [
      "https://beta.taostats.io/api/wallet-extension",
      "https://beta.taostats.io/api/wallet-extension/cross-chain/quotes",
    ],
  ])("sends quotes for the API %s to %s", (apiBaseUrl, quoterUrl) => {
    expect(defaultQuoterUrl(apiBaseUrl)).toBe(quoterUrl)
    expect(defaultCrossChainConfig(apiBaseUrl).quoterUrl).toBe(quoterUrl)
  })

  it.each(["", "undefined", "/api/wallet-extension", "http://taostats.io/api/wallet-extension"])(
    "sends quotes straight to TAO.com's Quoter for the unusable API base URL %j",
    (apiBaseUrl) => {
      expect(defaultCrossChainConfig(apiBaseUrl)).toEqual({
        ...DEFAULTS,
        quoterUrl: TAO_COM_QUOTER_URL,
      })
    },
  )

  it("knows TAO.com's Quoter as the SDK does", () => {
    expect(TAO_COM_QUOTER_URL).toBe(DEFAULT_QUOTER_URL)
  })
})

describe("parseCrossChainConfig", () => {
  it("accepts a valid body, with quotes through our API", () => {
    expect(parseCrossChainConfig(BODY, API)).toEqual({ ok: true, config: CONFIG })
  })

  it("drops unknown fields, at the top and inside evmRpcUrls", () => {
    const body = {
      ...BODY,
      evmRpcUrls: { ...BODY.evmRpcUrls, base: "https://base.rpc.example" },
      maintenanceMessage: "soon",
    }
    expect(parseCrossChainConfig(body, API)).toEqual({ ok: true, config: CONFIG })
  })

  it.each([
    "https://quoter.example/v1/quotes",
    "https://www.tao.com/api/v1/intents/quotes",
    "http://localhost:3001/api/wallet-extension/cross-chain/quotes",
  ])("takes the server's quoterUrl %s over our API's route", (quoterUrl) => {
    expect(parseCrossChainConfig({ ...BODY, quoterUrl }, API)).toEqual({
      ok: true,
      config: { ...BODY, quoterUrl },
    })
  })

  it("derives the quotes URL from the API base URL it was fetched from", () => {
    expect(parseCrossChainConfig(BODY, "http://localhost:3001/api/wallet-extension/")).toEqual({
      ok: true,
      config: {
        ...BODY,
        quoterUrl: "http://localhost:3001/api/wallet-extension/cross-chain/quotes",
      },
    })
  })

  it.each([
    "http://localhost:8545",
    "http://127.0.0.1:9944",
    "http://LOCALHOST/rpc",
    "https://rpc.example:8443/path",
  ])("accepts %s as an RPC URL", (url) => {
    expect(parseCrossChainConfig(withUrls({ ethereum: url }), API)).toMatchObject({ ok: true })
  })

  it.each([5_000, 60_000])("accepts an order poll interval of %d ms", (interval) => {
    expect(parseCrossChainConfig({ ...BODY, orderPollIntervalMs: interval }, API)).toMatchObject({
      ok: true,
    })
  })

  it.each<[string, unknown, RegExp]>([
    [
      "http: to a public host",
      withUrls({ ethereum: "http://rpc-eth.blockmachine.io" }),
      /^evmRpcUrls\.ethereum: http: is only allowed to localhost or 127\.0\.0\.1/,
    ],
    [
      "http: to a host that only starts with localhost",
      withUrls({ bittensor: "http://localhost.example.com" }),
      /^evmRpcUrls\.bittensor: http: is only allowed/,
    ],
    ["a non-http scheme", withUrls({ ethereum: "wss://rpc.example" }), /must be https:, got wss:/],
    ["a relative URL", withUrls({ ethereum: "/evm-rpc/ethereum" }), /ethereum: not a URL/],
    ["an empty URL", withUrls({ bittensor: "" }), /bittensor: not a URL/],
    [
      "credentials in the URL",
      withUrls({ ethereum: "https://user:secret@rpc.example" }),
      /must not carry credentials/,
    ],
    ["a URL that isn't a string", withUrls({ ethereum: 1 }), /^evmRpcUrls\.ethereum: /],
    [
      "a missing chain",
      { ...BODY, evmRpcUrls: { ethereum: BODY.evmRpcUrls.ethereum } },
      /^evmRpcUrls\.bittensor: /,
    ],
    ["no RPC URLs", { enabled: true, orderPollIntervalMs: 10_000 }, /^evmRpcUrls: /],
    ["a poll interval below 5 s", { ...BODY, orderPollIntervalMs: 4_999 }, /^orderPollIntervalMs/],
    [
      "a poll interval above 60 s",
      { ...BODY, orderPollIntervalMs: 60_001 },
      /^orderPollIntervalMs/,
    ],
    [
      "a fractional poll interval",
      { ...BODY, orderPollIntervalMs: 10_000.5 },
      /^orderPollInterval/,
    ],
    ["a poll interval as text", { ...BODY, orderPollIntervalMs: "10000" }, /^orderPollIntervalMs/],
    ["a missing poll interval", { enabled: true, evmRpcUrls: BODY.evmRpcUrls }, /^orderPoll/],
    ["enabled as text", { ...BODY, enabled: "false" }, /^enabled: /],
    [
      "a quoterUrl over http: to a public host",
      { ...BODY, quoterUrl: "http://taostats.io/api/wallet-extension/cross-chain/quotes" },
      /^quoterUrl: http: is only allowed to localhost or 127\.0\.0\.1/,
    ],
    [
      "a relative quoterUrl",
      { ...BODY, quoterUrl: "/cross-chain/quotes" },
      /^quoterUrl: not a URL/,
    ],
    [
      "a quoterUrl with credentials",
      { ...BODY, quoterUrl: "https://key:secret@quoter.example" },
      /^quoterUrl: must not carry credentials/,
    ],
    ["a quoterUrl that isn't a string", { ...BODY, quoterUrl: 1 }, /^quoterUrl: /],
    ["a null quoterUrl", { ...BODY, quoterUrl: null }, /^quoterUrl: /],
    ["a missing enabled", { evmRpcUrls: BODY.evmRpcUrls, orderPollIntervalMs: 10_000 }, /^enabled/],
    ["null", null, /expected object/],
    ["an array", [BODY], /expected object/],
  ])("refuses %s", (_name, body, problem) => {
    expect(parseCrossChainConfig(body, API)).toEqual({
      ok: false,
      problem: expect.stringMatching(problem),
    })
  })
})

describe("fetchCrossChainConfig", () => {
  it("returns our API's config, with quotes through our API", async () => {
    const fetch = answering(BODY)
    await expect(fetchCrossChainConfig(API, { fetch })).resolves.toEqual({
      config: CONFIG,
      source: "server",
    })
  })

  it("follows the server's quoterUrl", async () => {
    const quoterUrl = "https://quotes.taostats.io/v1/quotes"
    const fetch = answering({ ...BODY, quoterUrl })
    await expect(fetchCrossChainConfig(API, { fetch })).resolves.toEqual({
      config: { ...BODY, quoterUrl },
      source: "server",
    })
  })

  it("sends quotes through the API it was given, local or not", async () => {
    const local = "http://localhost:3001/api/wallet-extension"
    await expect(fetchCrossChainConfig(`${local}/`, { fetch: answering(BODY) })).resolves.toEqual({
      config: { ...BODY, quoterUrl: `${local}/cross-chain/quotes` },
      source: "server",
    })
  })

  it("asks with a simple GET: no headers, no body, no cookies", async () => {
    const fetch = answering(BODY)
    await fetchCrossChainConfig(API, { fetch })

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(CONFIG_URL)
    expect(init).toEqual({ method: "GET", credentials: "omit", signal: expect.any(AbortSignal) })
    expect(Object.keys(init ?? {}).sort()).toEqual(["credentials", "method", "signal"])
  })

  it("builds the URL the same with or without a trailing slash, and allows localhost over http:", async () => {
    const fetch = answering(BODY)
    await fetchCrossChainConfig(`${API}/`, { fetch })
    await fetchCrossChainConfig("http://localhost:3001/api/wallet-extension", { fetch })
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      CONFIG_URL,
      "http://localhost:3001/api/wallet-extension/cross-chain/config",
    ])
  })

  it("ignores fields it doesn't know", async () => {
    const fetch = answering({
      ...BODY,
      maintenanceMessage: "soon",
      evmRpcUrls: withUrls({ x: 1 }).evmRpcUrls,
    })
    await expect(fetchCrossChainConfig(API, { fetch })).resolves.toEqual({
      config: CONFIG,
      source: "server",
    })
  })

  it("uses the global fetch by default", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(answering(BODY))
    try {
      await expect(fetchCrossChainConfig(API)).resolves.toMatchObject({ source: "server" })
      expect(spy).toHaveBeenCalledWith(CONFIG_URL, expect.objectContaining({ method: "GET" }))
    } finally {
      spy.mockRestore()
    }
  })

  it.each<[string, () => FetchMock, RegExp]>([
    [
      "http: to a public host",
      () =>
        answering({ ...withUrls({ ethereum: "http://rpc-eth.blockmachine.io" }), enabled: true }),
      /^the config is invalid: evmRpcUrls\.ethereum: http: is only allowed/,
    ],
    [
      "a missing chain",
      () =>
        answering({ ...BODY, enabled: true, evmRpcUrls: { ethereum: BODY.evmRpcUrls.ethereum } }),
      /^the config is invalid: evmRpcUrls\.bittensor: /,
    ],
    [
      "an out-of-range poll interval",
      () => answering({ ...BODY, enabled: true, orderPollIntervalMs: 1_000 }),
      /^the config is invalid: orderPollIntervalMs/,
    ],
    [
      "an unusable quoterUrl",
      () => answering({ ...BODY, enabled: true, quoterUrl: "http://quoter.example" }),
      /^the config is invalid: quoterUrl: http: is only allowed/,
    ],
    ["a body that isn't JSON", () => answering("<html>Bad gateway</html>"), /not JSON/],
    ["an empty body", () => answering(""), /not JSON/],
    ["a 500", () => answering(BODY, 500), /HTTP 500/],
    ["a 404", () => answering({ error: "not found" }, 404), /HTTP 404/],
    [
      "a network error",
      () => mockFetch(async () => Promise.reject(new TypeError("Failed to fetch"))),
      /^the request failed: Failed to fetch/,
    ],
    [
      "a fetch that throws synchronously",
      () =>
        mockFetch(() => {
          throw new Error("boom")
        }),
      /^the request failed: boom/,
    ],
  ])("falls back to the defaults, enabled, on %s", async (_name, makeFetch, problem) => {
    const result = await fetchCrossChainConfig(API, { fetch: makeFetch() })
    expect(result).toEqual(fallback(problem))
    expect(result.config.enabled).toBe(true)
  })

  it.each<[string, Record<string, unknown>]>([
    ["a bad URL", withUrls({ ethereum: "http://rpc-eth.blockmachine.io" })],
    ["a missing chain", { ...BODY, evmRpcUrls: { ethereum: BODY.evmRpcUrls.ethereum } }],
    ["an out-of-range poll interval", { ...BODY, orderPollIntervalMs: 1_000 }],
    ["an unusable quoterUrl", { ...BODY, quoterUrl: "ftp://quoter.example" }],
    ["no other field", { enabled: false }],
  ])("obeys enabled: false in a body with %s: the defaults, switched off", async (_name, body) => {
    const result = await fetchCrossChainConfig(API, { fetch: answering(body) })
    expect(result).toEqual({
      config: { ...DEFAULTS, enabled: false },
      source: "default",
      problem: expect.stringMatching(/^the config is invalid: /),
    })
  })

  it("falls back to the defaults when the API doesn't answer in time, and aborts the request", async () => {
    const fetch = hanging()
    await expect(fetchCrossChainConfig(API, { fetch, timeoutMs: 20 })).resolves.toEqual(
      fallback(/^no answer within 20 ms/),
    )
    expect(fetch.mock.calls[0][1]?.signal?.aborted).toBe(true)
  })

  it("times out a body that never finishes too", async () => {
    const stalled = { ok: true, status: 200, json: () => new Promise(() => {}) } as Response
    const fetch = mockFetch(async () => stalled)
    await expect(fetchCrossChainConfig(API, { fetch, timeoutMs: 20 })).resolves.toEqual(
      fallback(/no answer within 20 ms/),
    )
  })

  it("waits 5 s by default", async () => {
    expect(CROSS_CHAIN_CONFIG_TIMEOUT_MS).toBe(5_000)
    vi.useFakeTimers()
    try {
      let settled = false
      const result = fetchCrossChainConfig(API, { fetch: hanging() }).finally(() => {
        settled = true
      })
      await vi.advanceTimersByTimeAsync(4_999)
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(1)
      await expect(result).resolves.toEqual(fallback(/no answer within 5000 ms/))
    } finally {
      vi.useRealTimers()
    }
  })

  it("falls back to defaults that quote through the API it was given", async () => {
    const local = "http://localhost:3001/api/wallet-extension"
    await expect(fetchCrossChainConfig(local, { fetch: answering(BODY, 500) })).resolves.toEqual(
      fallback(/HTTP 500/, defaultCrossChainConfig(local)),
    )
    expect(defaultCrossChainConfig(local).quoterUrl).toBe(`${local}/cross-chain/quotes`)
  })

  it.each(["", "undefined", "/api/wallet-extension", "http://taostats.io/api/wallet-extension"])(
    "falls back to the defaults, quoting straight from TAO.com, without a request for the API base URL %j",
    async (apiBaseUrl) => {
      const fetch = answering(BODY)
      await expect(fetchCrossChainConfig(apiBaseUrl, { fetch })).resolves.toEqual(
        fallback(/^the API base URL is unusable: .+; quotes go straight to TAO\.com's Quoter$/, {
          ...DEFAULTS,
          quoterUrl: TAO_COM_QUOTER_URL,
        }),
      )
      expect(fetch).not.toHaveBeenCalled()
    },
  )
})
