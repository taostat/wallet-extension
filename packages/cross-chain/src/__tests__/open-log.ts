import { intentsAbi } from "@tao.com/intents-sdk"
import { encodeAbiParameters, encodeEventTopics, getAbiItem, pad } from "viem"

import type { SellEvmLog } from "../extrinsic-lookup"

type Hex = `0x${string}`

/**
 * TAO.com's Intents contracts, by order format: 9737 (since 2026-11-12) and V2 (deployed, but not
 * in use yet on 2026-12-23). A sell opens on the Bittensor one and is filled on the Ethereum one.
 */
export const BITTENSOR_9737 = "0x2D3f088b124364C0002748dB5D0A30e82512efea"
export const ETHEREUM_9737 = "0x1252456515616DE1cFF3bc0a15CCF3b85Bf9294B"
export const BITTENSOR_V2 = "0x511451c78B26C23DB3DeaD3922c6EEc831082A9A"
export const ETHEREUM_V2 = "0x4D91988fedC92bf506d319f1A7b9B4Bc1a11E77D"

export const ORDER_ID: Hex = `0x${"abc".padStart(64, "0")}`
export const FILL_DEADLINE = 1_793_000_300

type OpenLogOrder = {
  orderId?: Hex
  fillDeadline?: number
  user?: Hex
  destinationSettler?: Hex
  originData?: Hex
}

/** An `Open` log as an Intents contract emits it (the event is the same on every contract). */
export const openLog = (
  address: string = BITTENSOR_9737,
  destinationChainId = 1n,
  {
    orderId = ORDER_ID,
    fillDeadline = FILL_DEADLINE,
    user = "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045",
    destinationSettler = pad(ETHEREUM_9737.toLowerCase() as Hex),
    originData = "0x",
  }: OpenLogOrder = {},
): SellEvmLog => {
  const event = getAbiItem({ abi: intentsAbi, name: "Open" })
  const topics = encodeEventTopics({
    abi: intentsAbi,
    eventName: "Open",
    args: { orderId },
  })
  const data = encodeAbiParameters(
    [event.inputs[1]],
    [
      {
        user,
        originChainId: 964n,
        openDeadline: 0,
        fillDeadline,
        orderId,
        maxSpent: [],
        minReceived: [],
        fillInstructions: [{ destinationChainId, destinationSettler, originData }],
      },
    ],
  )
  return { address: address as Hex, topics: topics as Hex[], data }
}
