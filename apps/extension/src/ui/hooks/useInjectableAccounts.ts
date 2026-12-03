import {
  Account,
  isAccountBittensorMlDsa,
  isAccountInTypes,
  isAccountNotContact,
  isAccountPlatformPolkadot,
  ProviderType,
} from "extension-core"
import { isInternalUrl } from "extension-shared"
import { useMemo } from "react"

import { useAccounts, useSettingValue } from "@ui/state"

export const useInjectableAccounts = (siteUrl: string, provider: ProviderType) => {
  const isInternalSite = isInternalUrl(siteUrl)
  const isDevMode = useSettingValue("developerMode")
  const accounts = useAccounts()

  const providerCompatibleAccounts = useMemo<Account[]>(() => {
    switch (provider) {
      case "polkadot":
        // dapps can't sign with quantum-resistant accounts yet
        return accounts.filter(
          (account) => isAccountPlatformPolkadot(account) && !isAccountBittensorMlDsa(account),
        )
    }
  }, [accounts, provider])

  return useMemo(() => {
    if (isDevMode) return providerCompatibleAccounts
    if (isInternalSite) return providerCompatibleAccounts.filter(isAccountNotContact)
    return providerCompatibleAccounts.filter(
      (account) => !isAccountInTypes(account, ["contact", "watch-only"]),
    )
  }, [isDevMode, isInternalSite, providerCompatibleAccounts])
}
