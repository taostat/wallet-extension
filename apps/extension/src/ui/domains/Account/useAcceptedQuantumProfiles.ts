import type { QuantumProfile } from "@taostats-wallet/crypto"
import type { ScaleApi } from "@taostats-wallet/sapi"
import { isQuantumProfile } from "@taostats-wallet/crypto"
import { useMemo } from "react"

import { useScaleApi } from "@ui/hooks/sapi/useScaleApi"

/** The network whose runtime decides which quantum-resistant accounts the wallet offers */
const BITTENSOR_NETWORK_ID = "bittensor"

const PROFILE_CONSTANTS = ["MldsaAccountProfiles", "FalconAccountProfiles"]

const toBytes = (value: unknown): number[] => {
  if (value instanceof Uint8Array) return Array.from(value)
  if (Array.isArray(value)) return value.filter((byte): byte is number => typeof byte === "number")
  if (value && typeof value === "object" && "asBytes" in value)
    return Array.from((value as { asBytes: () => Uint8Array }).asBytes())
  return []
}

/**
 * The quantum-resistant profiles a runtime accepts, from `HashedAccounts.MldsaAccountProfiles` and
 * `FalconAccountProfiles`. A runtime without one of them accepts none of its scheme's profiles.
 */
export const readAcceptedQuantumProfiles = (
  getConstant: ScaleApi["getConstant"],
): QuantumProfile[] =>
  PROFILE_CONSTANTS.flatMap((constant) => {
    try {
      return toBytes(getConstant("HashedAccounts", constant)).filter(isQuantumProfile)
    } catch {
      return []
    }
  })

/**
 * The quantum-resistant profiles Bittensor accepts now, so the wallet offers only accounts that can
 * transact. Null while the runtime's metadata loads, or if it can't be read: signing checks the
 * runtime again, so an unknown answer hides nothing.
 */
export const useAcceptedQuantumProfiles = (): QuantumProfile[] | null => {
  const { data: sapi } = useScaleApi(BITTENSOR_NETWORK_ID)
  return useMemo(() => (sapi ? readAcceptedQuantumProfiles(sapi.getConstant) : null), [sapi])
}
