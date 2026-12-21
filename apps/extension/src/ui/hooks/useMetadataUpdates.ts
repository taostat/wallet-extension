import { HexString } from "@polkadot/util/types"
import { useLiveQuery } from "dexie-react-hooks"
import { db } from "extension-core"
import { useEffect, useMemo, useState } from "react"

import { api } from "@ui/api"
import { useNetworkByGenesisHash } from "@ui/state"

const useMetadata = (genesisHash?: HexString, isKnownChain?: boolean) => {
  const metadata = useLiveQuery(async () => {
    if (!genesisHash) return null
    const row = await db.metadata.get(genesisHash)
    // for networks it knows, the wallet only uses the metadata it fetched from the chain itself
    if (isKnownChain && row?.source !== "wallet") return null
    return row ?? null
  }, [genesisHash, isKnownChain])

  return { isLoaded: metadata !== undefined, metadata: metadata ?? null }
}

export const useMetadataUpdates = (genesisHash?: HexString, specVersion?: number) => {
  const chain = useNetworkByGenesisHash(genesisHash)

  const [isMetadataUpdating, setIsMetadataUpdating] = useState(false)
  const [hasMetadataUpdated, setHasMetadataUpdated] = useState(false)

  const { isLoaded, metadata } = useMetadata(genesisHash, !!chain)

  // listen for metadata updates from backend
  useEffect(() => {
    if (!genesisHash) return

    return api.metadataUpdatesSubscribe(genesisHash, ({ isUpdating }) => {
      setIsMetadataUpdating((prev) => {
        if (prev && !isUpdating) setHasMetadataUpdated(true)
        if (!prev && isUpdating) setHasMetadataUpdated(false)
        return isUpdating
      })
    })
  }, [genesisHash])

  return useMemo(() => {
    const isKnownChain = !!chain

    const isMetadataUpToDate =
      specVersion === undefined ? !!metadata : metadata?.specVersion === specVersion
    const hasMetadataUpdateFailed = hasMetadataUpdated && !isMetadataUpToDate

    const requiresUpdate = isLoaded && !isMetadataUpToDate

    return {
      isKnownChain,
      isMetadataUpdating,
      hasMetadataUpdateFailed,
      requiresUpdate,
    }
  }, [chain, hasMetadataUpdated, isLoaded, isMetadataUpdating, metadata, specVersion])
}
