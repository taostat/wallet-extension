import { Suspense, useEffect, useState } from "react"

import { SuspenseTracker } from "@taostats/components/SuspenseTracker"
import { AccountRemoveModal } from "@ui/domains/Account/AccountRemoveModal"
import { AccountRenameModal } from "@ui/domains/Account/AccountRenameModal"
import { BittensorRegisterModal } from "@ui/domains/Account/BittensorRegistration/BittensorRegisterModal"
import { ExportAccountsModal } from "@ui/domains/Account/ExportAccountsModal"
import { CopyAddressModal } from "@ui/domains/CopyAddress"
import { CrossChainOrderTrackers } from "@ui/domains/CrossChain/CrossChainOrderTrackers"
import { CrossChainSellModal } from "@ui/domains/CrossChain/CrossChainSellModal"
import { GetStartedModals } from "@ui/domains/Portfolio/GetStarted/GetStartedModals"
import { MigratePasswordModal } from "@ui/domains/Settings/MigratePassword/MigratePasswordModal"
import { BittensorClaimSettingsModal } from "@ui/domains/Staking/Bittensor/BittensorClaimSettingsModal"
import { BittensorStakeModal } from "@ui/domains/Staking/Bittensor/BittensorStakeModal"
import { NomPoolWithdrawModal } from "@ui/domains/Staking/NomPoolWithdraw/NomPoolWithdrawModal"
import { StakeModal } from "@ui/domains/Staking/Stake/StakeModal"
import { UnstakeModal } from "@ui/domains/Staking/Unstake/UnstakeModal"
import { ExplorerNetworkPickerModal } from "@ui/domains/ViewOnExplorer"

import DashboardNotifications from "."
import { OnboardingToast } from "./OnboardingToast"

export const DashboardNotificationsAndModals = () => {
  const [shouldRender, setShouldRender] = useState(false)

  useEffect(() => {
    // delay the display of modals to prevent slowing down the initial render
    const timeout = setTimeout(() => {
      setShouldRender(true)
    }, 100)

    return () => {
      clearTimeout(timeout)
    }
  }, [])

  if (!shouldRender) return null

  return (
    <Suspense fallback={<SuspenseTracker name="DashboardNotificationsAndModals" />}>
      {/* this actually needs renders in place at the bottom of the page */}
      <DashboardNotifications />
      {/* below components can be rendered from anywhere */}
      <ExportAccountsModal />
      <AccountRemoveModal />
      <AccountRenameModal />
      <StakeModal />
      <BittensorStakeModal />
      <BittensorClaimSettingsModal />
      <BittensorRegisterModal />
      <CopyAddressModal />
      <CrossChainSellModal />
      <CrossChainOrderTrackers />
      <ExplorerNetworkPickerModal />
      <GetStartedModals />
      <MigratePasswordModal />
      <NomPoolWithdrawModal />
      <OnboardingToast />
      <UnstakeModal />
    </Suspense>
  )
}
