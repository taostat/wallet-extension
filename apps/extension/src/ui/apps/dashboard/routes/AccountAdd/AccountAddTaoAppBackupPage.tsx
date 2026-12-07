import { useState } from "react"
import { useTranslation } from "react-i18next"

import { HeaderBlock } from "@taostats/components/HeaderBlock"
import { Spacer } from "@taostats/components/Spacer"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { AccountAddTaoAppBackupForm } from "@ui/domains/Account/AccountAdd/AccountAddTaoAppBackup/AccountAddTaoAppBackupForm"
import { AccountAddTaoAppRecoveryExportForm } from "@ui/domains/Account/AccountAdd/AccountAddTaoAppBackup/AccountAddTaoAppRecoveryExportForm"
import { useSelectAccountAndNavigate } from "@ui/hooks/useSelectAccountAndNavigate"

const Content = () => {
  const { t } = useTranslation()
  const { setAddress } = useSelectAccountAndNavigate("/portfolio")
  // a whole backup file, or one quantum-resistant account's recovery export
  const [mode, setMode] = useState<"backup" | "export">("backup")

  return (
    <>
      <HeaderBlock
        title={t("Import from tao.app")}
        text={
          mode === "backup"
            ? t(
                "Moving from tao.app? In tao.app, open Settings > Backup & Restore > Backup Wallet to download a backup file (.tawb), then add it here to bring your accounts over, quantum-resistant ones included.",
              )
            : t(
                "Paste the recovery export tao.app's Export seed gives for a quantum-resistant account. It names the account type, so there's nothing else to choose. A plain hex key goes in Import via Private Key.",
              )
        }
      />
      <button
        type="button"
        className="text-fg-brand mt-4 text-sm hover:underline"
        onClick={() => setMode(mode === "backup" ? "export" : "backup")}
      >
        {mode === "backup"
          ? t("Have one account's recovery export instead? Paste it")
          : t("Import a backup file instead")}
      </button>
      <Spacer small />
      {mode === "backup" ? (
        <AccountAddTaoAppBackupForm onSuccess={setAddress} />
      ) : (
        <AccountAddTaoAppRecoveryExportForm onSuccess={setAddress} />
      )}
    </>
  )
}

export const AccountAddTaoAppBackupPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
