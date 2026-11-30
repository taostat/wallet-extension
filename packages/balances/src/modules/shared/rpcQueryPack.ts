import { IChainConnectorDot } from "@taostats-wallet/chain-connectors"
import { DotNetworkId } from "@taostats-wallet/chaindata-provider"
import { isNotNil } from "@taostats-wallet/util"
import { toPairs } from "lodash-es"
import { Observable, of } from "rxjs"

import log from "../../log"
import { QueryStorageChange, QueryStorageResult } from "./types"

// 1 block
const POLL_INTERVAL = 12_000
const MIN_POLL_DELAY_AFTER_PUSH = 6_000

export type MaybeStateKey = `0x${string}` | null

export type RpcQueryPack<T> = {
  stateKeys: MaybeStateKey[]
  decodeResult: (changes: MaybeStateKey[]) => T
}

type QueryStorageResultContent = QueryStorageResult[0]

export const fetchRpcQueryPack = async <T>(
  connector: IChainConnectorDot,
  networkId: DotNetworkId,
  queries: RpcQueryPack<T>[],
) => {
  const allStateKeys = queries.flatMap(({ stateKeys }) => stateKeys).filter(isNotNil)

  // doing a query without keys would throw an error => return early
  if (!allStateKeys.length)
    return queries.map(({ stateKeys, decodeResult }) => decodeResult(stateKeys.map(() => null)))

  const [result] = await connector.send<QueryStorageResult>(networkId, "state_queryStorageAt", [
    allStateKeys,
  ])

  return decodeRpcQueryPack(queries, result)
}

export const getRpcQueryPack$ = <T>(
  connector: IChainConnectorDot,
  networkId: DotNetworkId,
  queries: RpcQueryPack<T>[],
  timeout: number | false = false,
): Observable<T[]> => {
  const allStateKeys = queries.flatMap(({ stateKeys }) => stateKeys).filter(isNotNil)

  // doing a query without keys would throw an error => return early
  if (!allStateKeys.length)
    return of(queries.map(({ stateKeys, decodeResult }) => decodeResult(stateKeys.map(() => null))))

  return new Observable<T[]>((subscriber) => {
    // first subscription callback includes results for all state keys, but further callbacks will only include the ones that changed
    // => we need to keep all results in memory and update them after each callback, so we can emit the full result set each time
    const changesCache: Record<`0x${string}`, MaybeStateKey> = {}
    let hasEmitted = false
    let lastPushAt = 0

    const applyChanges = ({ block, changes }: NonNullable<QueryStorageResultContent>) => {
      for (const [stateKey, encodedResult] of changes) changesCache[stateKey] = encodedResult

      hasEmitted = true

      // regenerate the full changes array, decode and emit results for all queries
      subscriber.next(
        decodeRpcQueryPack(queries, {
          block,
          changes: toPairs(changesCache) as QueryStorageChange[],
        }),
      )
    }

    // A storage subscription only emits when a value changes, so a dead one (dropped by the RPC, lost on a
    // reconnect...) can't be told apart from a quiet one. Poll to make sure we don't get stuck on an old value.
    const poll = async () => {
      // just received an update, and the node answering the poll could be slightly behind
      if (Date.now() - lastPushAt < MIN_POLL_DELAY_AFTER_PUSH) return

      const pollStartedAt = Date.now()
      try {
        const [result] = await connector.send<QueryStorageResult>(
          networkId,
          "state_queryStorageAt",
          [allStateKeys],
        )

        if (subscriber.closed || !result) return
        // an update was pushed while polling, it is more recent
        if (lastPushAt >= pollStartedAt) return

        const hasChanges = result.changes.some(
          ([stateKey, value]) => (changesCache[stateKey] ?? null) !== (value ?? null),
        )
        if (!hasEmitted || hasChanges) applyChanges(result)
      } catch (cause) {
        log.warn(`Failed to poll storage on ${networkId}`, { cause })
      }
    }

    let pollTimeout: ReturnType<typeof setTimeout>
    const schedulePoll = () => {
      pollTimeout = setTimeout(async () => {
        await poll()
        if (!subscriber.closed) schedulePoll()
      }, POLL_INTERVAL)
    }
    schedulePoll()

    const promUnsub = connector.subscribe(
      networkId,
      "state_subscribeStorage",
      "state_storage",
      [allStateKeys],
      (error, result: QueryStorageResultContent) => {
        if (error) subscriber.error(error)
        else if (result) {
          lastPushAt = Date.now()
          applyChanges(result)
        }
      },
      timeout,
    )

    // rejects if the chain has no RPC available
    promUnsub.catch((error) => subscriber.error(error))

    return () => {
      clearTimeout(pollTimeout)
      promUnsub.then(
        (unsub) => unsub("state_unsubscribeStorage"),
        () => {}, // never subscribed
      )
    }
  })
}

const decodeRpcQueryPack = <T>(
  queries: RpcQueryPack<T>[],
  result: QueryStorageResultContent,
): T[] => {
  return queries.reduce((acc, { stateKeys, decodeResult }) => {
    const changes = stateKeys.map((stateKey) => {
      if (!stateKey || !result) return null

      const change = result.changes.find(([key]) => key === stateKey)
      if (!change) return null

      return change[1]
    })

    acc.push(decodeResult(changes))

    return acc
  }, [] as T[])
}
