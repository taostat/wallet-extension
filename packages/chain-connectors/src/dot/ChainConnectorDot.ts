import type { ProviderInterface, ProviderInterfaceCallback } from "@polkadot/rpc-provider/types"
import { DotNetworkId, IChaindataNetworkProvider } from "@taostats-wallet/chaindata-provider"
import { TaostatsExtensionConnectionMetaDatabase } from "@taostats-wallet/connection-meta"
import { Deferred, isTruthy, sleep, throwAfter } from "@taostats-wallet/util"

import log from "../log"
import { IChainConnectorDot } from "./IChainConnectorDot"
import { Websocket } from "./Websocket"

// errors that require an rpc fallback
// https://docs.blastapi.io/blast-documentation/things-you-need-to-know/error-reference
const BAD_RPC_ERRORS: Record<string, string> = {
  "-32097": "Rate limit exceeded",
  "-32098": "Capacity exceeded",
}

// Idle sockets get closed by public RPCs. Ping only when nothing else has used the socket recently.
const SOCKET_KEEPALIVE_MS = 45_000

export class ChainConnectionError extends Error {
  type: "CHAIN_CONNECTION_ERROR"
  chainId: string

  constructor(chainId: string, options?: ErrorOptions) {
    super(`Unable to connect to chain ${chainId}`, options)

    this.type = "CHAIN_CONNECTION_ERROR"
    this.chainId = chainId
  }
}

export class StaleRpcError extends Error {
  type: "STALE_RPC_ERROR"
  chainId: string

  constructor(chainId: string, options?: ErrorOptions) {
    super(`RPCs are stale/unavailable for chain ${chainId}`, options)

    this.type = "STALE_RPC_ERROR"
    this.chainId = chainId
  }
}
export class WebsocketAllocationExhaustedError extends Error {
  type: "WEBSOCKET_ALLOCATION_EXHAUSTED_ERROR"
  chainId: string

  constructor(chainId: string, options?: ErrorOptions) {
    super(
      `No websockets are available from the browser pool to connect to chain ${chainId}`,
      options,
    )

    this.type = "WEBSOCKET_ALLOCATION_EXHAUSTED_ERROR"
    this.chainId = chainId
  }
}
class CallerUnsubscribedError extends Error {
  type: "CALLER_UNSUBSCRIBED_ERROR"
  chainId: string
  unsubscribeMethod: string

  constructor(chainId: string, unsubscribeMethod: string, options?: ErrorOptions) {
    super(`Caller unsubscribed from ${chainId}`, options)

    this.type = "CALLER_UNSUBSCRIBED_ERROR"
    this.chainId = chainId
    this.unsubscribeMethod = unsubscribeMethod
  }
}

class SocketResetError extends Error {
  type: "SOCKET_RESET_ERROR"
  chainId: string

  constructor(chainId: string, options?: ErrorOptions) {
    super(`Socket was reset for chain ${chainId}`, options)

    this.type = "SOCKET_RESET_ERROR"
    this.chainId = chainId
  }
}

type SocketUserId = number

/**
 * ChainConnector provides an interface similar to WsProvider, but with three points of difference:
 *
 * 1. ChainConnector methods all accept a `chainId` instead of an array of RPCs. RPCs are then fetched internally from chaindata.
 * 2. ChainConnector creates only one `WsProvider` per chain and ensures that all downstream requests to a chain share the one socket connection.
 * 3. Subscriptions return a callable `unsubscribe` method instead of an id.
 *
 * Additionally, when run on the clientside of a dapp where `window.walletSub` is available, instead of spinning up new websocket
 * connections this class will forward all requests through to the wallet backend - where another instance of this class will
 * handle the websocket connections.
 */
export class ChainConnectorDot implements IChainConnectorDot {
  #chaindataChainProvider: IChaindataNetworkProvider
  #connectionMetaDb?: TaostatsExtensionConnectionMetaDatabase

  #socketConnections: Record<DotNetworkId, Websocket> = {}
  #socketKeepAliveIntervals: Record<DotNetworkId, ReturnType<typeof setInterval>> = {}
  #socketUsers: Record<DotNetworkId, SocketUserId[]> = {}
  /** Active subscriptions, to be notified if their socket is reset */
  #resetListeners = new WeakMap<Websocket, Set<() => void>>()
  /** Last real RPC on this chain. The system_health ping does not update it. */
  #lastRpcAt: Record<DotNetworkId, number> = {}

  constructor(
    chaindataChainProvider: IChaindataNetworkProvider,
    connectionMetaDb?: TaostatsExtensionConnectionMetaDatabase,
  ) {
    this.#chaindataChainProvider = chaindataChainProvider
    this.#connectionMetaDb = connectionMetaDb

    if (this.#connectionMetaDb) {
      this.#chaindataChainProvider.getNetworkIds("polkadot").then((chainIds) => {
        // tidy up connectionMeta for chains which no longer exist
        this.#connectionMetaDb?.chainPriorityRpcs.where("id").noneOf(chainIds).delete()
        this.#connectionMetaDb?.chainBackoffInterval.where("id").noneOf(chainIds).delete()
      })
    }
  }

  /**
   * Creates a facade over this ChainConnector which conforms to the PJS ProviderInterface
   * @example // Using a chainConnector as a Provider for an ApiPromise
   *   const provider = chainConnector.asProvider('polkadot')
   *   const api = new ApiPromise({ provider })
   */
  asProvider(chainId: DotNetworkId): ProviderInterface {
    const unsubHandler = new Map<string, (unsubscribeMethod: string) => void>()

    const providerFacade: ProviderInterface = {
      hasSubscriptions: true,
      isClonable: false,
      isConnected: true,
      clone: () => providerFacade,
      connect: () => Promise.resolve(),
      disconnect: () => Promise.resolve(),
      on: () => () => {},

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      send: async <T = any>(method: string, params: unknown[], isCacheable?: boolean): Promise<T> =>
        await this.send(chainId, method, params, isCacheable),

      subscribe: async (
        type: string,
        method: string,
        params: unknown[],
        cb: ProviderInterfaceCallback,
      ): Promise<string> => {
        const unsubscribe = await this.subscribe(chainId, method, type, params, cb)

        const subscriptionId = this.getExclusiveRandomId(
          [...unsubHandler.keys()].map(Number),
        ).toString()
        unsubHandler.set(subscriptionId, unsubscribe)

        return subscriptionId
      },

      unsubscribe: async (_type: string, unsubscribeMethod: string, subscriptionId: string) => {
        unsubHandler.get(subscriptionId)?.(unsubscribeMethod)
        unsubHandler.delete(subscriptionId)

        return true
      },
    }

    return providerFacade
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async send<T = any>(
    chainId: DotNetworkId,
    method: string,
    params: unknown[],
    isCacheable?: boolean | undefined,
    extraOptions?: {
      /**
       * Set to `true` if this query is speculative, i.e. if on some chains it's expected that it will raise a wasm unreachable error of the form:
       *
       *     4003: Client error: Execution failed: Execution aborted due to trap: wasm trap: wasm `unreachable` instruction executed
       *
       * By setting expectErrors to true, this method won't pollute the logs with errors we intend to have happen.
       * An example use case of this is when you plan to catch the wasm unreachable error on chains that don't support the query, and then fall back
       * to another query or perhaps an empty result.
       */
      expectErrors?: boolean
    },
  ): Promise<T> {
    const walletSub = this.getWalletSub()
    if (walletSub !== undefined) {
      try {
        const chain = await this.#chaindataChainProvider.getNetworkById(chainId, "polkadot")
        if (!chain) throw new Error(`Chain ${chainId} not found in store`)

        const { genesisHash } = chain
        if (typeof genesisHash !== "string")
          throw new Error(`Chain ${chainId} has no genesisHash in store`)

        return await walletSub.send(genesisHash, method, params)
      } catch (error) {
        log.warn(
          `Failed to make wallet-proxied send request for chain ${chainId}. Falling back to plain websocket`,
          error,
        )
      }
    }

    try {
      // eslint-disable-next-line no-var
      var [socketUserId, ws] = await this.connectChainSocket(chainId)
    } catch (error) {
      throw new StaleRpcError(chainId, { cause: error })
    }

    try {
      // wait for ws to be ready, but don't wait forever
      const timeout = 15_000 // 15 seconds in milliseconds
      await this.waitForWs(ws, timeout)
    } catch (error) {
      await this.disconnectChainSocket(chainId, socketUserId)
      throw new ChainConnectionError(chainId, { cause: error })
    }

    try {
      const timeout = 30_000 // throw after 30 seconds if no response
      this.noteRpcActivity(chainId)
      // eslint-disable-next-line no-var
      var response = await Promise.race([
        ws.send(method, params, isCacheable),
        throwAfter(timeout, "TIMEOUT"),
      ])
    } catch (err) {
      const error = err as (Error & { code?: number; data?: unknown }) | null

      if (error?.message === "TIMEOUT") {
        log.error(`ChainConnector timeout`, { chainId, endpoint: ws.endpoint, error })
        await this.updateRpcPriority(chainId, ws.endpoint, "last")
        await this.reset(chainId)
        throw new Error("Timeout")
      }

      const badRpcError = BAD_RPC_ERRORS[error?.code?.toString() ?? ""]
      if (badRpcError) {
        log.error(`ChainConnector ${badRpcError}`, { error, chainId, endpoint: ws.endpoint })
        await this.updateRpcPriority(chainId, ws.endpoint, "last")
        await this.reset(chainId)
        throw new Error(badRpcError)
      }

      if (!extraOptions?.expectErrors)
        log.error(
          `Failed to send ${method} on chain ${chainId}\nparams: ${JSON.stringify(params)}`,
          {
            error,
            endpoint: ws.endpoint,
          },
        )

      await this.disconnectChainSocket(chainId, socketUserId)
      throw error
    }

    await this.disconnectChainSocket(chainId, socketUserId)

    return response
  }

  async subscribe(
    chainId: DotNetworkId,
    subscribeMethod: string,
    responseMethod: string,
    params: unknown[],
    callback: ProviderInterfaceCallback,
    timeout: number | false = 30_000, // 30 seconds in milliseconds
  ): Promise<(unsubscribeMethod: string) => void> {
    const walletSub = this.getWalletSub()
    if (walletSub !== undefined) {
      try {
        const chain = await this.#chaindataChainProvider.getNetworkById(chainId, "polkadot")
        if (!chain) throw new Error(`Chain ${chainId} not found in store`)

        const { genesisHash } = chain
        if (typeof genesisHash !== "string")
          throw new Error(`Chain ${chainId} has no genesisHash in store`)

        const subscriptionId = await walletSub.subscribe(
          genesisHash,
          subscribeMethod,
          responseMethod,
          params,
          callback,
          timeout,
        )

        return (unsubscribeMethod: string) =>
          walletSub.unsubscribe(subscriptionId, unsubscribeMethod)
      } catch (error) {
        log.warn(
          `Failed to create wallet-proxied subscription for chain ${chainId}. Falling back to plain websocket`,
          error,
        )
      }
    }

    try {
      // eslint-disable-next-line no-var
      var [socketUserId, ws] = await this.connectChainSocket(chainId)
    } catch (error) {
      throw new StaleRpcError(chainId, { cause: error })
    }

    // by using this `Deferred` promise
    // (a promise which can be resolved or rejected by code outside of the scope of the promise's constructor)
    // we can queue up our async cleanup on the promise and then immediately return an unsubscribe method to the caller
    const unsubDeferred = Deferred()
    // we return this to the caller so that they can let us know when they're no longer interested in this subscription
    const unsubscribe = (unsubscribeMethod: string) =>
      unsubDeferred.reject(new CallerUnsubscribedError(chainId, unsubscribeMethod))
    // we queue up our work to clean up our subscription when this promise rejects
    const callerUnsubscribed = unsubDeferred.promise

    // create subscription asynchronously so that the caller can unsubscribe without waiting for
    // the subscription to be created (which can take some time if e.g. the connection can't be established)
    ;(async () => {
      let outcome = await this.runSubscription(
        { chainId, subscribeMethod, responseMethod, params, callback, timeout, callerUnsubscribed },
        socketUserId,
        ws,
      )

      // the socket has been replaced: restore the subscription on the new one
      while (outcome === "reset") {
        // submitted transactions must not be re-broadcast
        if (responseMethod.startsWith("author_"))
          return callback(new ChainConnectionError(chainId), null)

        try {
          const [newSocketUserId, newWs] = await this.connectChainSocket(chainId)
          outcome = await this.runSubscription(
            {
              chainId,
              subscribeMethod,
              responseMethod,
              params,
              callback,
              timeout,
              callerUnsubscribed,
            },
            newSocketUserId,
            newWs,
          )
        } catch (error) {
          return callback(new StaleRpcError(chainId, { cause: error }), null)
        }
      }
    })().catch((error) => log.warn(error))

    return unsubscribe
  }

  /**
   * Creates a subscription on a socket, and keeps it open until either:
   * - the caller unsubscribes (`done`)
   * - the subscription can't be created, in which case the callback is notified of the error (`done`)
   * - the socket is reset, in which case the subscription needs to be restored on another socket (`reset`)
   */
  private async runSubscription(
    {
      chainId,
      subscribeMethod,
      responseMethod,
      params,
      callback,
      timeout,
      callerUnsubscribed,
    }: {
      chainId: DotNetworkId
      subscribeMethod: string
      responseMethod: string
      params: unknown[]
      callback: ProviderInterfaceCallback
      timeout: number | false
      callerUnsubscribed: Promise<unknown>
    },
    socketUserId: SocketUserId,
    ws: Websocket,
  ): Promise<"done" | "reset"> {
    const resetDeferred = Deferred()
    let isReset = false
    const onReset = () => {
      isReset = true
      resetDeferred.reject(new SocketResetError(chainId))
    }
    const resetListeners = this.#resetListeners.get(ws) ?? new Set()
    this.#resetListeners.set(ws, resetListeners.add(onReset))

    // never resolves, rejects if the caller unsubscribes or if the socket is reset
    const interrupted = Promise.race([callerUnsubscribed, resetDeferred.promise])
    interrupted.catch(() => {}) // prevents unhandled rejections

    const unsubStale = ws.on(
      "stale-rpcs",
      ({ nextBackoffInterval }: { nextBackoffInterval?: number } = {}) => {
        callback(new StaleRpcError(chainId), null)

        if (this.#connectionMetaDb && nextBackoffInterval) {
          const id = chainId
          this.#connectionMetaDb.chainBackoffInterval.put({ id, interval: nextBackoffInterval }, id)
        }
      },
    )
    const unsubConnected = ws.on("connected", () => {
      if (this.#connectionMetaDb) this.#connectionMetaDb.chainBackoffInterval.delete(chainId)
    })

    // used to detect when there are no more websockets available from the browser websocket pool
    // in this scenario, we'll be waiting for ws.isReady until some existing sockets are closed
    //
    // while we're waiting, we'll send an error back to the caller so that they can show some useful
    // info to the user
    const noMoreSocketsTimeout = setTimeout(
      () => callback(new WebsocketAllocationExhaustedError(chainId), null),
      30_000, // 30 seconds in ms
    )

    // the caller can unsubscribe, or the socket be reset, before the subscription id is known
    let subscriptionId: string | number | null = null
    let interruption: unknown = null

    const unsubscribeFromWs = async (id: string | number) => {
      if (interruption instanceof CallerUnsubscribedError && interruption.unsubscribeMethod)
        await ws.unsubscribe(responseMethod, interruption.unsubscribeMethod, id)
    }

    try {
      // wait for ws to be ready, but don't wait forever
      // if timeout is number, cancel when timeout is reached (or caller unsubscribes)
      // if timeout is false, only cancel when the caller unsubscribes
      await Promise.race([timeout ? this.waitForWs(ws, timeout) : ws.isReady, interrupted])
      clearTimeout(noMoreSocketsTimeout)

      this.noteRpcActivity(chainId)
      const subscribed = ws
        .subscribe(responseMethod, subscribeMethod, params, callback)
        .then((id) => {
          subscriptionId = id
          if (interruption) unsubscribeFromWs(id).catch((error) => log.warn(error))
        })
      subscribed.catch(() => {}) // prevents unhandled rejections if interrupted first
      await Promise.race([subscribed, interrupted])

      // subscription is active
      await interrupted
      return "done"
    } catch (error) {
      interruption = error

      if (error instanceof CallerUnsubscribedError) {
        if (subscriptionId !== null)
          await unsubscribeFromWs(subscriptionId).catch((error) => log.warn(error))
      } else if (isReset) {
        return "reset"
      } else {
        // without this the caller would wait forever for updates which will never come
        callback(error as Error, null)
      }

      return "done"
    } finally {
      clearTimeout(noMoreSocketsTimeout)
      unsubStale()
      unsubConnected()
      resetListeners.delete(onReset)
      await this.disconnectChainSocket(chainId, socketUserId)
    }
  }

  /**
   * Kills current websocket if any
   * Useful after changing rpc order to make sure it's applied for futher requests
   */
  async reset(chainId: DotNetworkId) {
    log.info("ChainConnector reset", chainId)
    const ws = this.#socketConnections[chainId]
    if (!ws) return

    try {
      clearTimeout(this.#socketKeepAliveIntervals[chainId])
      delete this.#socketConnections[chainId]
      delete this.#socketUsers[chainId]
      delete this.#lastRpcAt[chainId]
      // subscriptions which were using this socket need to move to a new one
      const resetListeners = this.#resetListeners.get(ws)
      this.#resetListeners.delete(ws)
      resetListeners?.forEach((onReset) => onReset())

      await ws.disconnect()
    } catch (error) {
      log.warn(`Error occurred reseting socket ${chainId}`, error)
    }
  }

  /**
   * Wait for websocket to be ready, but don't wait forever
   */
  private async waitForWs(
    ws: Websocket,
    timeout: number | false = 30_000, // 30 seconds in milliseconds
  ): Promise<void> {
    const timer = timeout
      ? sleep(timeout).then(() => {
          throw new Error(`RPC connect timeout reached: ${ws.endpoint}`)
        })
      : false

    await Promise.race([ws.isReady, timer].filter(isTruthy))
  }

  /**
   * Connect to an RPC via chainId
   *
   * The caller must call disconnectChainSocket with the returned SocketUserId once they are finished with it
   */
  private async connectChainSocket(chainId: DotNetworkId): Promise<[SocketUserId, Websocket]> {
    const rpcs = await this.getEndpoints(chainId)
    const socketUserId = this.addSocketUser(chainId)

    // retrieve next rpc backoff interval from connection meta db (if one exists)
    let nextBackoffInterval: number | undefined = undefined
    if (this.#connectionMetaDb)
      nextBackoffInterval = (await this.#connectionMetaDb.chainBackoffInterval.get(chainId))
        ?.interval

    // NOTE: Make sure there are no calls to `await` between this check and the
    // next step where we assign a `new Websocket` to `this.#socketConnections[chainId]`
    //
    // If there is an `await` between these two steps then there will be a race condition introduced.
    // The result of this race condition will be the unnecessary creation of multiple instances of
    // `Websocket` per chain, rather than the intended behaviour where every call to send/subscribe
    // shares a single `Websocket` per chain.
    if (this.#socketConnections[chainId]) return [socketUserId, this.#socketConnections[chainId]]

    if (rpcs.length)
      this.#socketConnections[chainId] = new Websocket(
        rpcs,
        undefined,
        undefined,
        nextBackoffInterval,
      )
    else {
      throw new Error(`No healthy RPCs available for chain ${chainId}`)
    }

    // on ws connected event, store current rpc as most recently connected rpc
    if (this.#connectionMetaDb) {
      this.#socketConnections[chainId].on("connected", () => {
        if (!this.#connectionMetaDb) return

        const id = chainId
        const url = this.#socketConnections[chainId]?.endpoint
        if (!url) return

        this.updateRpcPriority(id, url, "first").catch((err) =>
          log.warn(`updateRpcPriority failed`, err),
        )
      })
    }

    // set up healthcheck (keeps ws open when idle), don't wait for setup to complete
    ;(async () => {
      if (!this.#socketConnections[chainId])
        return log.warn(`ignoring ${chainId} rpc ws healthcheck initialization: ws is not defined`)
      await this.#socketConnections[chainId].isReady

      if (this.#socketKeepAliveIntervals[chainId])
        clearInterval(this.#socketKeepAliveIntervals[chainId])

      this.#socketKeepAliveIntervals[chainId] = setInterval(() => {
        if (!this.#socketConnections[chainId])
          return log.warn(`skipping ${chainId} rpc ws healthcheck: ws is not defined`)

        if (!this.#socketConnections[chainId].isConnected)
          return log.warn(`skipping ${chainId} rpc ws healthcheck: ws is not connected`)

        // Unstake (and any other screen already polling) keeps the socket busy. Skip the ping.
        const lastRpcAt = this.#lastRpcAt[chainId] ?? 0
        if (Date.now() - lastRpcAt < SOCKET_KEEPALIVE_MS) return

        this.#socketConnections[chainId]
          .send("system_health", [])
          .catch((error) => log.warn(`Failed keep-alive for socket ${chainId}`, error))
      }, SOCKET_KEEPALIVE_MS)
    })()

    return [socketUserId, this.#socketConnections[chainId]]
  }

  private async disconnectChainSocket(
    chainId: DotNetworkId,
    socketUserId: SocketUserId,
  ): Promise<void> {
    // when a socket is reset its users are cleared, they must not affect the one which replaced it
    if (!this.#socketUsers[chainId]?.includes(socketUserId)) return

    this.removeSocketUser(chainId, socketUserId)

    if (this.#socketUsers[chainId].length > 0) return

    if (!this.#socketConnections[chainId])
      return log.warn(`Failed to disconnect socket: socket ${chainId} not found`)

    try {
      this.#socketConnections[chainId].disconnect()
    } catch (error) {
      log.warn(`Error occurred disconnecting socket ${chainId}`, error)
    }
    delete this.#socketConnections[chainId]
    clearInterval(this.#socketKeepAliveIntervals[chainId])
    delete this.#socketKeepAliveIntervals[chainId]
    delete this.#lastRpcAt[chainId]
  }

  private noteRpcActivity(chainId: DotNetworkId) {
    this.#lastRpcAt[chainId] = Date.now()
  }

  private addSocketUser(chainId: DotNetworkId): SocketUserId {
    if (!Array.isArray(this.#socketUsers[chainId])) this.#socketUsers[chainId] = []
    const socketUserId: SocketUserId = this.getExclusiveRandomId(this.#socketUsers[chainId])
    this.#socketUsers[chainId].push(socketUserId)
    return socketUserId
  }
  private removeSocketUser(chainId: DotNetworkId, socketUserId: SocketUserId) {
    const userIndex = this.#socketUsers[chainId].indexOf(socketUserId)
    if (userIndex === -1)
      throw new Error(
        `Can't remove user ${socketUserId} from socket ${chainId}: user not in list ${this.#socketUsers[
          chainId
        ].join(", ")}`,
      )
    this.#socketUsers[chainId].splice(userIndex, 1)
  }

  /** continues to generate a random number until it finds one which is not present in the exclude list */
  private getExclusiveRandomId(exclude: number[] = []): number {
    let id = this.getRandomId()
    while (exclude.includes(id)) {
      id = this.getRandomId()
    }
    return id
  }
  /** generates a random number */
  private getRandomId(): number {
    return Math.trunc(Math.random() * Math.pow(10, 8))
  }

  private getWalletSub() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const walletSub = typeof window !== "undefined" && (window as any).walletSub

    /* eslint-disable @typescript-eslint/no-unsafe-function-type */
    const rpcByGenesisHashSend: Function | undefined = walletSub?.rpcByGenesisHashSend
    const rpcByGenesisHashSubscribe: Function | undefined = walletSub?.rpcByGenesisHashSubscribe
    const rpcByGenesisHashUnsubscribe: Function | undefined = walletSub?.rpcByGenesisHashUnsubscribe

    if (typeof rpcByGenesisHashSend !== "function") return
    if (typeof rpcByGenesisHashSubscribe !== "function") return
    if (typeof rpcByGenesisHashUnsubscribe !== "function") return

    return {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      send: <T = any>(genesisHash: string, method: string, params: unknown[]): Promise<T> =>
        rpcByGenesisHashSend(genesisHash, method, params),

      subscribe: (
        genesisHash: string,
        subscribeMethod: string,
        responseMethod: string,
        params: unknown[],
        callback: ProviderInterfaceCallback,
        timeout: number | false,
      ): Promise<string> =>
        rpcByGenesisHashSubscribe(
          genesisHash,
          subscribeMethod,
          responseMethod,
          params,
          callback,
          timeout,
        ),

      unsubscribe: (subscriptionId: string, unsubscribeMethod: string): Promise<void> =>
        rpcByGenesisHashUnsubscribe(subscriptionId, unsubscribeMethod),
    }
  }

  private async updateRpcPriority(chainId: DotNetworkId, rpc: string, priority: "first" | "last") {
    if (!this.#connectionMetaDb) return

    const rpcs = await this.getEndpoints(chainId)
    if (!rpcs.includes(rpc)) throw new Error(`Unknown rpc for chain ${chainId} : ${rpc}`)

    const urls = rpcs.filter((r) => r !== rpc)

    if (priority === "first") urls.unshift(rpc)
    if (priority === "last") urls.push(rpc)

    if (!isEqual(urls, rpcs)) {
      // order may not change, especially if there is only one
      await this.#connectionMetaDb.chainPriorityRpcs.put({ id: chainId, urls }, chainId)
    }
  }

  private async getEndpoints(chainId: DotNetworkId): Promise<string[]> {
    const chain = await this.#chaindataChainProvider.getNetworkById(chainId, "polkadot")
    if (!chain) throw new Error(`Chain ${chainId} not found in store`)

    let rpcs = chain.rpcs.concat() // clone to avoid mutating the original array
    const priorityRpcs = this.#connectionMetaDb
      ? await this.#connectionMetaDb.chainPriorityRpcs.get(chainId)
      : undefined

    if (priorityRpcs) {
      // use existing priority list of rpcs that still exist, and include missing ones
      rpcs = [
        ...priorityRpcs.urls.filter((rpc) => rpcs.includes(rpc)),
        ...rpcs.filter((rpc) => !priorityRpcs.urls.includes(rpc)),
      ]
    }

    return rpcs
  }
}

const isEqual = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i])
