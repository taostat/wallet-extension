import { useTranslation } from "react-i18next"

import { HeaderBlock } from "@taostats/components/HeaderBlock"
import { Spacer } from "@taostats/components/Spacer"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { AccountAddTaoAppBackupForm } from "@ui/domains/Account/AccountAdd/AccountAddTaoAppBackup/AccountAddTaoAppBackupForm"
import { useSelectAccountAndNavigate } from "@ui/hooks/useSelectAccountAndNavigate"

const Content = () => {
  const { t } = useTranslation()
  const { setAddress } = useSelectAccountAndNavigate("/portfolio")

  return (
    <>
      <HeaderBlock
        title={t("Import from tao.app")}
        text={t(
          "Moving from tao.app? In tao.app, open Settings > Backup & Restore > Backup Wallet to download a backup file (.tawb), then add it here to bring your accounts over, quantum-resistant ones included.",
        )}
      />
      <Spacer small />
      <AccountAddTaoAppBackupForm onSuccess={setAddress} />
    </>
  )
}

export const AccountAddTaoAppBackupPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
