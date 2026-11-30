import { firstValueFrom, ReplaySubject, Subscription } from "rxjs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ChaindataStorage } from "../provider/ChaindataProvider"
import initChaindata from "./initChaindata.json"

const fetchChaindata = vi.hoisted(() => vi.fn())
vi.mock("./fetchChainDataFromTaostats", () => ({ fetchChaindataFromTaostats: fetchChaindata }))
vi.mock("../log", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const getChaindata = (netuids: number[]) => {
  const token = initChaindata.tokens.find(
    (t) => t.type === "substrate-dtao" && t.networkId === "bittensor",
  )
  return {
    networks: initChaindata.networks,
    tokens: [
      // each network must have its native token
      ...initChaindata.tokens.filter((t) => t.type === "substrate-native"),
      ...netuids.map((netuid) => ({
        ...token,
        id: `bittensor:substrate-dtao:${netuid}`,
        netuid,
      })),
    ],
    miniMetadatas: [],
  } as unknown as ChaindataStorage
}

const getNetuids = ({ tokens }: ChaindataStorage) =>
  tokens.flatMap((t) => (t.type === "substrate-dtao" ? [t.netuid] : []))

const MINUTE = 60_000

describe("getDefaultChaindata$", () => {
  let sub: Subscription | undefined

  const setup = async (stored: ChaindataStorage) => {
    const storage$ = new ReplaySubject<ChaindataStorage>(1)
    storage$.next(stored)
    const next = vi.fn()
    const error = vi.fn()
    // refresh times are kept at module level
    vi.resetModules()
    const { getDefaultChaindata$ } = await import("./defaultChaindata")
    sub = getDefaultChaindata$(storage$).subscribe({ next, error })
    const stored$ = () => firstValueFrom(storage$)
    return { error, stored$ }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    fetchChaindata.mockReset()
  })
  afterEach(() => {
    sub?.unsubscribe()
    vi.useRealTimers()
  })

  it("keeps refreshing after a failure", async () => {
    fetchChaindata.mockRejectedValueOnce(new Error("offline"))
    fetchChaindata.mockResolvedValue(getChaindata([128, 129, 130]))

    const { stored$, error } = await setup(getChaindata([128]))
    await vi.advanceTimersByTimeAsync(2 * MINUTE)

    expect(getNetuids(await stored$())).toEqual([128, 129, 130])
    expect(error).not.toHaveBeenCalled()
  })

  it("keeps refreshing after a failure of a later refresh", async () => {
    fetchChaindata.mockResolvedValueOnce(getChaindata([128, 129]))
    const { stored$ } = await setup(getChaindata([128]))
    await vi.advanceTimersByTimeAsync(2 * MINUTE)
    expect(getNetuids(await stored$())).toEqual([128, 129])

    fetchChaindata.mockRejectedValueOnce(new Error("offline"))
    fetchChaindata.mockResolvedValue(getChaindata([128, 129, 130]))
    await vi.advanceTimersByTimeAsync(10 * MINUTE)

    expect(getNetuids(await stored$())).toEqual([128, 129, 130])
  })

  it("keeps refreshing after invalid data, without storing it", async () => {
    fetchChaindata.mockResolvedValueOnce({ tokens: "invalid" })
    fetchChaindata.mockResolvedValue(getChaindata([128, 129]))

    const { stored$ } = await setup(getChaindata([128]))
    await vi.advanceTimersByTimeAsync(1_000)
    expect(getNetuids(await stored$())).toEqual([128])

    await vi.advanceTimersByTimeAsync(3 * MINUTE)
    expect(getNetuids(await stored$())).toEqual([128, 129])
  })

  it("does not replace stored data with the bundled file on failure", async () => {
    fetchChaindata.mockRejectedValue(new Error("offline"))
    const { stored$ } = await setup(getChaindata([128]))
    await vi.advanceTimersByTimeAsync(10 * MINUTE)
    expect(getNetuids(await stored$())).toEqual([128])
  })

  it("uses the bundled file if there is no stored data, then refreshes it", async () => {
    fetchChaindata.mockRejectedValueOnce(new Error("offline"))
    fetchChaindata.mockResolvedValue(getChaindata([128, 129]))

    const { stored$ } = await setup({ networks: [], tokens: [], miniMetadatas: [] })
    await vi.advanceTimersByTimeAsync(1_000)
    expect((await stored$()).tokens).toHaveLength(initChaindata.tokens.length)

    await vi.advanceTimersByTimeAsync(3 * MINUTE)
    expect(getNetuids(await stored$())).toEqual([128, 129])
  })

  it("backs off while failing, and stops when unsubscribed", async () => {
    fetchChaindata.mockRejectedValue(new Error("offline"))
    await setup(getChaindata([128]))
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    const calls = fetchChaindata.mock.calls.length
    expect(calls).toBeGreaterThan(10)
    expect(calls).toBeLessThan(20)

    sub?.unsubscribe()
    await vi.advanceTimersByTimeAsync(60 * MINUTE)
    expect(fetchChaindata.mock.calls.length).toBe(calls)
  })
})
