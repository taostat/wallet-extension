import { normalizeAddress } from "@taostats-wallet/crypto"
import { MlDsaProfile } from "@taostats-wallet/sapi"
import { getAccountMlDsaProfile } from "extension-core"
import { firstValueFrom } from "rxjs"

import { accountsMap$ } from "@ui/state"

/**
 * For sapi connectors: the ML-DSA profile of a wallet account that signs with a quantum-resistant
 * key, else null. Fees depend on it, as these accounts put a 5 KB proof in each transaction.
 */
export const getMlDsaProfile = async (address: string): Promise<MlDsaProfile | null> => {
  const accounts = await firstValueFrom(accountsMap$)
  return getAccountMlDsaProfile(accounts[normalizeAddress(address)])
}
