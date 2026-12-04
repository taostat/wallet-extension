import { normalizeAddress } from "@taostats-wallet/crypto"
import { QuantumProfile } from "@taostats-wallet/sapi"
import { getAccountQuantumProfile } from "extension-core"
import { firstValueFrom } from "rxjs"

import { accountsMap$ } from "@ui/state"

/**
 * For sapi connectors: the profile of a wallet account that signs with a quantum-resistant key,
 * else null. Fees depend on it, as these accounts put a proof of up to 5.4 KB in each transaction.
 */
export const getQuantumProfile = async (address: string): Promise<QuantumProfile | null> => {
  const accounts = await firstValueFrom(accountsMap$)
  return getAccountQuantumProfile(accounts[normalizeAddress(address)])
}
