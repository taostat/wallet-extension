import {
  AUTH_PREFIX,
  ENCRYPT_DECRYPT_PREFIX,
  ENCRYPT_ENCRYPT_PREFIX,
  METADATA_PREFIX,
  SIGNING_TYPES,
} from "extension-core"
import { Suspense, useEffect } from "react"
import { Navigate, Route, Routes } from "react-router-dom"

import { FadeIn } from "@taostats/components/FadeIn"
import { SuspenseTracker } from "@taostats/components/SuspenseTracker"
import { api } from "@ui/api"
import { AccountRemoveModal } from "@ui/domains/Account/AccountRemoveModal"
import { AccountRenameModal } from "@ui/domains/Account/AccountRenameModal"
import { BittensorRegisterModal } from "@ui/domains/Account/BittensorRegistration/BittensorRegisterModal"
import { ExportAccountsModal } from "@ui/domains/Account/ExportAccountsModal"
import { CopyAddressModal } from "@ui/domains/CopyAddress"
import { CrossChainOrderTrackers } from "@ui/domains/CrossChain/CrossChainOrderTrackers"
import { CrossChainSellModal } from "@ui/domains/CrossChain/CrossChainSellModal"
import { DatabaseErrorAlert } from "@ui/domains/Settings/DatabaseErrorAlert"
import { BittensorClaimSettingsModal } from "@ui/domains/Staking/Bittensor/BittensorClaimSettingsModal"
import { BittensorStakeModal } from "@ui/domains/Staking/Bittensor/BittensorStakeModal"
import { NomPoolWithdrawModal } from "@ui/domains/Staking/NomPoolWithdraw/NomPoolWithdrawModal"
import { StakeModal } from "@ui/domains/Staking/Stake/StakeModal"
import { UnstakeModal } from "@ui/domains/Staking/Unstake/UnstakeModal"
import { MigrationProgress } from "@ui/domains/System/MigrationProgress"
import { ExplorerNetworkPickerModal } from "@ui/domains/ViewOnExplorer"
import { useLoginCheck } from "@ui/hooks/useLoginCheck"
import { closeWalletSurface } from "@ui/util/closeWalletSurface"

import { LedgerPolkadotUpgradeAlertDrawer } from "./components/LedgerPolkadotUpgradeDrawer"
import { SidePanelNavigationListener } from "./components/SidePanelNavigationListener"
import { Connect } from "./pages/Connect"
import { Encrypt } from "./pages/Encrypt"
import { LoginViewManager } from "./pages/Login"
import { ManageAccountsPage } from "./pages/ManageAccounts"
import { Metadata } from "./pages/Metadata"
import { Portfolio } from "./pages/Portfolio"
import { SendFundsPage } from "./pages/SendFunds"
import { SettingsPage } from "./pages/Settings"
import { SubstrateSignRequest } from "./pages/Sign/substrate"
import { TryPage } from "./pages/TryPage"
import { TxHistoryPage } from "./pages/TxHistory"

const Popup = () => {
  const { isLoggedIn, isOnboarded, isMigrating } = useLoginCheck()

  // force onboarding if not onboarded
  useEffect(() => {
    if (!isOnboarded) {
      // give focus to the onboarding tab
      api.onboardOpen()
      // most browsers automatically close the extension popup when giving focus to the onboarding tab
      // but on firefox, we need to close the window explicitely
      void closeWalletSurface()
    }
  }, [isOnboarded])

  if (!isLoggedIn) return <LoginViewManager />

  if (isMigrating) return <MigrationProgress />

  return (
    <FadeIn className="h-full w-full">
      <SidePanelNavigationListener />
      <Suspense fallback={<SuspenseTracker name="Routes" />}>
        <Routes>
          <Route path="portfolio/*" element={<Portfolio />} />
          <Route path={`${AUTH_PREFIX}/:id`} element={<Connect />} />
          <Route path={`${SIGNING_TYPES.SUBSTRATE_SIGN}/:id`} element={<SubstrateSignRequest />} />
          <Route path={`${METADATA_PREFIX}/:id`} element={<Metadata />} />
          <Route path={`${ENCRYPT_ENCRYPT_PREFIX}/:id`} element={<Encrypt />} />
          <Route path={`${ENCRYPT_DECRYPT_PREFIX}/:id`} element={<Encrypt />} />
          <Route path="try-page" element={<TryPage />} />
          <Route path="manage-accounts" element={<ManageAccountsPage />} />
          <Route path="tx-history" element={<TxHistoryPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="send/*" element={<SendFundsPage />} />
          <Route path="*" element={<Navigate to="/portfolio" replace />} />
        </Routes>
      </Suspense>
      <Suspense fallback={<SuspenseTracker name="Modals & alerts" />}>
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
        <LedgerPolkadotUpgradeAlertDrawer />
        <NomPoolWithdrawModal />
        <UnstakeModal />
      </Suspense>
      {/* Render outside of suspense or it will never show in case of migration error */}
      <DatabaseErrorAlert container="popup" />
    </FadeIn>
  )
}

export default Popup
