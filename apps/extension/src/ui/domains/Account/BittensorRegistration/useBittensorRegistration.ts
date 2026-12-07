// Adapted from Talisman Wallet (GPL-3.0)
import { queryOptions, useQueries, useQuery } from "@tanstack/react-query"
import { Account, BITTENSOR_NETWORK_IDS, isAccountBittensorQuantumRotating } from "extension-core"
import { useMemo } from "react"

import { api } from "@ui/api"
import { useNetworks } from "@ui/state"

import { getMlDsaRegistrationStorageKey } from "./registrationStorageKey"

export type BittensorRegistration = "not-needed" | "registered" | "unregistered" | "unknown"

type HexString = `0x${string}`

const isRegisteredQueryOptions = (networkId: string | null | undefined, address: string | null) =>
  queryOptions({
    queryKey: ["isRegisteredOnBittensor", networkId, address],
    queryFn: async () => {
      if (!networkId || !address) return null
      // finalized, so a registration can't disappear in a reorg after we let funds in
      const finalizedHead = await api.subSend<HexString>(networkId, "chain_getFinalizedHead", [])
      const registration = await api.subSend<HexString | null>(networkId, "state_getStorage", [
        getMlDsaRegistrationStorageKey(address),
        finalizedHead,
      ])
      return !!registration
    },
    enabled: !!networkId && !!address,
    refetchInterval: (query) => (query.state.data ? false : 6_000),
  })

const toRegistration = (
  isRotating: boolean,
  isRegistered: boolean | null | undefined,
): BittensorRegistration => {
  if (!isRotating) return "not-needed"
  if (typeof isRegistered !== "boolean") return "unknown"
  return isRegistered ? "registered" : "unregistered"
}

/** Active Bittensor networks, mainnet first */
export const useQuantumNetworkIds = () => {
  const networks = useNetworks({ platform: "polkadot", activeOnly: true })
  return useMemo(
    () => BITTENSOR_NETWORK_IDS.filter((id) => networks.some((network) => network.id === id)),
    [networks],
  )
}

/** Whether a rotating account is registered on `networkId` (other accounts need no registration) */
export const useBittensorRegistration = (
  account: Account | null | undefined,
  networkId: string | null | undefined,
): BittensorRegistration => {
  const isRotating = isAccountBittensorQuantumRotating(account)
  const isBittensor = !!networkId && BITTENSOR_NETWORK_IDS.includes(networkId)
  const { data } = useQuery(
    isRegisteredQueryOptions(
      isBittensor ? networkId : null,
      isRotating && isBittensor ? account.address : null,
    ),
  )
  return toRegistration(isRotating && isBittensor, data)
}

/** Offer to register when the account is registered nowhere and unregistered somewhere */
export const shouldOfferRegistration = (registrations: BittensorRegistration[]) =>
  !registrations.includes("registered") && registrations.includes("unregistered")

/** Addresses of rotating accounts registered on none of `networkIds` (or not checked yet) */
export const useUnregisteredRotatingAddresses = (
  accounts: Account[],
  networkIds: readonly string[] = BITTENSOR_NETWORK_IDS,
) => {
  const rotatingAddresses = useMemo(
    () => accounts.filter(isAccountBittensorQuantumRotating).map((account) => account.address),
    [accounts],
  )
  const results = useQueries({
    queries: rotatingAddresses.flatMap((address) =>
      networkIds.map((networkId) => isRegisteredQueryOptions(networkId, address)),
    ),
  })

  return useMemo(
    () =>
      new Set(
        rotatingAddresses.filter(
          (_, i) =>
            !results
              .slice(i * networkIds.length, (i + 1) * networkIds.length)
              .some((result) => result.data === true),
        ),
      ),
    [rotatingAddresses, results, networkIds.length],
  )
}

/** The account's registration on each active Bittensor network */
export const useActiveNetworkRegistrations = (account: Account | null | undefined) => {
  const isRotating = isAccountBittensorQuantumRotating(account)
  const networkIds = useQuantumNetworkIds()
  const results = useQueries({
    queries: networkIds.map((networkId) =>
      isRegisteredQueryOptions(networkId, isRotating ? account.address : null),
    ),
  })

  return useMemo(
    () =>
      networkIds.map((networkId, i) => ({
        networkId,
        registration: toRegistration(isRotating, results[i]?.data),
      })),
    [networkIds, results, isRotating],
  )
}
