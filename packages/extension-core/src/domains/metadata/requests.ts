import type { HexString } from "@polkadot/util/types"
import { isHex } from "@polkadot/util"

import type { Port } from "../../types/base"
import { requestStore } from "../../libs/requests/store"
import { chaindataProvider } from "../../rpcs/chaindata"
import { METADATA_PREFIX, MetadataDef } from "./types"

export const requestInjectMetadata = async (url: string, request: MetadataDef, port: Port) => {
  return await requestStore.createRequest(
    {
      type: METADATA_PREFIX,
      url,
      request,
    },
    port,
  )
}

/** Throws unless `request` has the minimal shape of a `MetadataDef` */
export const assertValidMetadataDef: (request: unknown) => asserts request is MetadataDef = (
  request,
) => {
  if (!request || typeof request !== "object" || Array.isArray(request))
    throw new Error("Invalid metadata")

  const { genesisHash, specVersion } = request as Partial<MetadataDef>

  // a genesis hash is 32 bytes
  if (typeof genesisHash !== "string" || !isHex(genesisHash, 256))
    throw new Error("Invalid metadata: genesisHash")

  if (typeof specVersion !== "number" || !Number.isSafeInteger(specVersion) || specVersion < 0)
    throw new Error("Invalid metadata: specVersion")
}

/** Whether the wallet manages the metadata of this chain itself (it is in chaindata) */
export const isMetadataManagedByWallet = async (genesisHash: HexString) =>
  !!(await chaindataProvider.getNetworkByGenesisHash(genesisHash.toLowerCase() as HexString))

/**
 * Handles `pub(metadata.provide)`: a website offering metadata for a chain.
 *
 * The wallet fetches the metadata of the chains it knows (in chaindata) from the chain itself,
 * so those are refused without prompting the user. Only chains it doesn't know get the prompt.
 */
export const provideMetadata = async (
  url: string,
  request: unknown,
  port: Port,
): Promise<boolean> => {
  assertValidMetadataDef(request)

  if (await isMetadataManagedByWallet(request.genesisHash)) return false

  return requestInjectMetadata(url, request, port)
}
