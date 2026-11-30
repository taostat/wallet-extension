import type { IChainConnectorDot } from "@taostats-wallet/chain-connectors"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { getRpcQueryPack$ } from "./rpcQueryPack"

const KEY = "0x01"
const QUERIES = [{ stateKeys: [KEY as `0x${string}`], decodeResult: ([v]: unknown[]) => v }]

const setup = () => {
  let push!: (error: Error | null, result: unknown) => void
  const unsubscribe = vi.fn()
  const connector = {
    send: vi.fn(),
    subscribe: vi.fn(async (...args: unknown[]) => {
      push = args[4] as typeof push
      return unsubscribe
    }),
  }
  const values: unknown[] = []
  const errors: unknown[] = []
  const sub = getRpcQueryPack$(
    connector as unknown as IChainConnectorDot,
    "bittensor",
    QUERIES,
  ).subscribe({ next: ([v]) => values.push(v), error: (err) => errors.push(err) })

  return {
    sub,
    values,
    errors,
    unsubscribe,
    connector,
    push: (value: string) => push(null, { block: "0x", changes: [[KEY, value]] }),
    chainValue: (value: string | null) =>
      connector.send.mockResolvedValue([{ block: "0x", changes: [[KEY, value]] }]),
  }
}

describe("getRpcQueryPack$", () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it("picks up changes when the subscription goes silent", async () => {
    const { values, push, chainValue } = setup()
    push("0xaa")
    chainValue("0xbb")
    await vi.advanceTimersByTimeAsync(12_000)
    expect(values).toEqual(["0xaa", "0xbb"])
  })

  it("emits even if the subscription never does", async () => {
    const { values, chainValue } = setup()
    chainValue(null)
    await vi.advanceTimersByTimeAsync(24_000)
    expect(values).toEqual([null])
  })

  it("does not emit if polling finds no change", async () => {
    const { values, push, chainValue, connector } = setup()
    push("0xaa")
    chainValue("0xaa")
    await vi.advanceTimersByTimeAsync(24_000)
    expect(connector.send).toHaveBeenCalledTimes(2)
    expect(values).toEqual(["0xaa"])
  })

  it("ignores a poll result if an update was pushed while polling", async () => {
    const { values, push, connector } = setup()
    push("0xaa")
    let resolve!: (value: unknown) => void
    connector.send.mockReturnValue(new Promise((r) => (resolve = r)))
    await vi.advanceTimersByTimeAsync(13_000)
    push("0xbb")
    resolve([{ block: "0x", changes: [[KEY, "0xaa"]] }])
    await vi.advanceTimersByTimeAsync(1)
    expect(values).toEqual(["0xaa", "0xbb"])
  })

  it("keeps polling after a failed poll", async () => {
    const { values, errors, push, chainValue, connector } = setup()
    push("0xaa")
    connector.send.mockRejectedValueOnce(new Error("Timeout"))
    await vi.advanceTimersByTimeAsync(12_000)
    chainValue("0xbb")
    await vi.advanceTimersByTimeAsync(12_000)
    expect(errors).toEqual([])
    expect(values).toEqual(["0xaa", "0xbb"])
  })

  it("stops polling and unsubscribes on teardown", async () => {
    const { sub, unsubscribe, connector } = setup()
    sub.unsubscribe()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(connector.send).not.toHaveBeenCalled()
    expect(unsubscribe).toHaveBeenCalledWith("state_unsubscribeStorage")
  })
})
