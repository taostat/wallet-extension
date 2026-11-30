import type { IChaindataNetworkProvider } from "@taostats-wallet/chaindata-provider"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ChainConnectorDot } from "./ChainConnectorDot"

type Message = { id: number; method: string; params: unknown[] }

const sockets = vi.hoisted(() => [] as unknown[])

/** Fake RPC node: confirms subscriptions and, unless `mute`, answers everything else. */
const FakeSocket = vi.hoisted(
  () =>
    class FakeSocket {
      static refuseSubscriptions = false
      static dropOnSubscribe = 0
      onopen?: () => void
      onclose?: (event: unknown) => void
      onmessage?: (event: unknown) => void
      mute = false
      open = false
      subscriptionId: string | null = null
      sent: Message[] = []

      constructor() {
        sockets.push(this)
        setTimeout(() => {
          this.open = true
          this.onopen?.()
        }, 10)
      }

      send(body: string) {
        const message: Message = JSON.parse(body)
        this.sent.push(message)
        const isSubscribe = message.method.includes("_subscribe")
        if (isSubscribe && FakeSocket.dropOnSubscribe > 0) {
          FakeSocket.dropOnSubscribe--
          setTimeout(() => this.close(1006), 1)
          return
        }
        if (this.mute && !isSubscribe) return
        setTimeout(() => {
          if (isSubscribe && FakeSocket.refuseSubscriptions)
            return this.emit({ id: message.id, error: { code: -32000, message: "refused" } })
          if (isSubscribe) this.subscriptionId = `sub-${sockets.length}`
          this.emit({ id: message.id, result: isSubscribe ? this.subscriptionId : true })
        }, 1)
      }

      push(result: unknown) {
        if (!this.open || !this.subscriptionId) return
        this.emit({
          method: "state_storage",
          params: { subscription: this.subscriptionId, result },
        })
      }

      emit(data: object) {
        this.onmessage?.({ data: JSON.stringify({ jsonrpc: "2.0", ...data }) })
      }

      close(code = 1000) {
        this.open = false
        this.onclose?.({ code, reason: "" })
      }
    },
)
vi.mock("@polkadot/x-ws", () => ({ WebSocket: FakeSocket }))
vi.mock("../log", () => ({
  default: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}))

const socket = (index: number) => sockets[index] as InstanceType<typeof FakeSocket>

const subscribe = async (responseMethod = "state_storage") => {
  const connector = new ChainConnectorDot({
    getNetworkIds: async () => ["bittensor"],
    getNetworkById: async () => ({ id: "bittensor", rpcs: ["wss://a", "wss://b"] }),
  } as unknown as IChaindataNetworkProvider)
  const callback = vi.fn()
  const unsubscribe = await connector.subscribe(
    "bittensor",
    responseMethod.replace("_", "_subscribe"),
    responseMethod,
    [["0x01"]],
    callback,
    false,
  )
  await vi.advanceTimersByTimeAsync(100)
  return { connector, callback, unsubscribe }
}

describe("ChainConnectorDot subscriptions", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    sockets.length = 0
    FakeSocket.refuseSubscriptions = false
    FakeSocket.dropOnSubscribe = 0
  })
  afterEach(() => void vi.useRealTimers())

  it("survive a socket reset caused by a request timeout", async () => {
    const { connector, callback } = await subscribe()
    socket(0).push("before")
    expect(callback).toHaveBeenLastCalledWith(null, "before")

    socket(0).mute = true
    const request = connector.send("bittensor", "state_call", []).catch((err) => err)
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await request).toBeInstanceOf(Error)

    expect(sockets.length).toBe(2)
    socket(1).push("after")
    expect(callback).toHaveBeenLastCalledWith(null, "after")
    // no error on the way
    expect(callback).toHaveBeenCalledTimes(2)
  })

  it("release the new socket when unsubscribing after a reset", async () => {
    const { connector, unsubscribe } = await subscribe()
    await connector.reset("bittensor")
    await vi.advanceTimersByTimeAsync(100)
    expect(socket(1).open).toBe(true)

    unsubscribe("state_unsubscribeStorage")
    await vi.advanceTimersByTimeAsync(100)
    expect(socket(1).sent.map((m) => m.method)).toContain("state_unsubscribeStorage")
    expect(socket(1).open).toBe(false)
  })

  it("do not restart if unsubscribed before a reset", async () => {
    const { connector, unsubscribe } = await subscribe()
    unsubscribe("state_unsubscribeStorage")
    await vi.advanceTimersByTimeAsync(100)
    await connector.reset("bittensor")
    await vi.advanceTimersByTimeAsync(100)
    expect(sockets.length).toBe(1)
  })

  it("do not re-submit transactions after a reset", async () => {
    const { connector, callback } = await subscribe("author_extrinsicUpdate")
    await connector.reset("bittensor")
    await vi.advanceTimersByTimeAsync(100)
    expect(sockets.length).toBe(1)
    expect(callback).toHaveBeenCalledWith(expect.any(Error), null)
  })

  it("notify the caller if the RPC refuses the subscription", async () => {
    FakeSocket.refuseSubscriptions = true
    const { callback } = await subscribe()
    expect(callback).toHaveBeenCalledWith(expect.any(Error), null)
  })

  it("are restored when the socket drops again while they are being restored", async () => {
    const { callback } = await subscribe()
    FakeSocket.dropOnSubscribe = 1
    socket(0).close(1006)
    await vi.advanceTimersByTimeAsync(5_000)

    expect(sockets.length).toBe(3)
    socket(2).push("after")
    expect(callback).toHaveBeenLastCalledWith(null, "after")
  })

  it("notify the caller if the RPC refuses to restore the subscription", async () => {
    const { callback } = await subscribe()
    FakeSocket.refuseSubscriptions = true
    socket(0).close(1006)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(callback).toHaveBeenLastCalledWith(expect.any(Error), undefined)
  })
})
