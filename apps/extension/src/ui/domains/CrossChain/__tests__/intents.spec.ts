import { defaultCrossChainConfig } from "@taostats-wallet/cross-chain"
import { describe, expect, it } from "vitest"

import { getBittensorEvmClient, getTaoIntents } from "../sell/intents"

const CONFIG = defaultCrossChainConfig("https://taostats.io/api/wallet-extension")

describe("getTaoIntents", () => {
  it("keeps one client while the RPC URLs and quotes URL stay the same", () => {
    const intents = getTaoIntents(CONFIG)
    expect(getTaoIntents({ ...CONFIG })).toBe(intents)
    // Settings the client doesn't use don't make a new one.
    expect(getTaoIntents({ ...CONFIG, orderPollIntervalMs: 20_000, enabled: false })).toBe(intents)
  })

  it("makes a new client when the quotes URL changes", () => {
    const intents = getTaoIntents(CONFIG)
    const repointed = getTaoIntents({ ...CONFIG, quoterUrl: "https://quotes.example/v1/quotes" })
    expect(repointed).not.toBe(intents)
    expect(getTaoIntents(CONFIG)).not.toBe(repointed)
  })

  it("makes a new client when an RPC URL changes", () => {
    const intents = getTaoIntents(CONFIG)
    const evmRpcUrls = { ...CONFIG.evmRpcUrls, ethereum: "https://eth.rpc.example" }
    expect(getTaoIntents({ ...CONFIG, evmRpcUrls })).not.toBe(intents)
  })
})

describe("getBittensorEvmClient", () => {
  it("doesn't depend on the quotes URL", () => {
    const client = getBittensorEvmClient(CONFIG)
    expect(
      getBittensorEvmClient({ ...CONFIG, quoterUrl: "https://quotes.example/v1/quotes" }),
    ).toBe(client)
  })
})
