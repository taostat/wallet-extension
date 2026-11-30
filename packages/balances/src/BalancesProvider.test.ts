import type { ChaindataProvider } from "@taostats-wallet/chaindata-provider"
import { of, Subject } from "rxjs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { ChainConnectors } from "."
import { BalancesProvider, BalancesResult } from "./BalancesProvider"
import { IBalance } from "./types"

const TOKEN_ID = "bittensor:substrate-native"
const ADDRESS = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"

const subscribeBalances = vi.hoisted(() => vi.fn())

vi.mock(import("./modules"), async (importOriginal) => {
  const original = await importOriginal()
  return {
    ...original,
    BALANCE_MODULES: [
      { type: "substrate-native", platform: "polkadot", subscribeBalances },
    ] as unknown as typeof original.BALANCE_MODULES,
  }
})
vi.mock(import("./getMiniMetadatas"), async (importOriginal) => ({
  ...(await importOriginal()),
  getSpecVersion: async () => 1,
  getMiniMetadatas: async () => [],
}))

const success = (amount: string) => ({
  success: [
    {
      address: ADDRESS,
      networkId: "bittensor",
      tokenId: TOKEN_ID,
      source: "substrate-native",
      status: "live",
      values: [{ type: "free", label: "free", amount }],
    } as IBalance,
  ],
  errors: [],
})

describe("BalancesProvider", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it("resubscribes after a subscription failure, instead of freezing balances", async () => {
    const network = { id: "bittensor", platform: "polkadot", account: "*25519" }
    const token = { id: TOKEN_ID, type: "substrate-native", networkId: "bittensor" }
    const chaindata = {
      getNetworkById$: () => of(network),
      getTokensMapById$: () => of({ [TOKEN_ID]: token }),
      getNetworksMapById$: () => of({ bittensor: network }),
      miniMetadatasMapById$: of({}),
    } as unknown as ChaindataProvider

    const attempts: Subject<unknown>[] = []
    subscribeBalances.mockImplementation(() => {
      const attempt = new Subject()
      attempts.push(attempt)
      return attempt
    })

    const provider = new BalancesProvider(chaindata, { substrate: {} } as ChainConnectors)
    const results: BalancesResult[] = []
    const sub = provider
      .getBalances$({ [TOKEN_ID]: [ADDRESS] })
      .subscribe((result) => results.push(result))
    const lastAmount = () => results.at(-1)?.balances[0]?.values?.[0].amount

    await vi.advanceTimersByTimeAsync(100)
    attempts[0].next(success("12"))
    expect(lastAmount()).toBe("12")

    attempts[0].error(new Error("RPCs are stale"))
    expect(lastAmount()).toBe("12")
    await vi.advanceTimersByTimeAsync(1_000)

    expect(attempts.length).toBe(2)
    attempts[1].next(success("29"))
    expect(lastAmount()).toBe("29")

    sub.unsubscribe()
  })
})
