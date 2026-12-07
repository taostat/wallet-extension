import { Trans, useTranslation } from "react-i18next"
import { Link } from "react-router-dom"

import { HeaderBlock } from "@taostats/components/HeaderBlock"
import { Spacer } from "@taostats/components/Spacer"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { AccountAddQuantumRecoveryForm } from "@ui/domains/Account/AccountAdd/AccountAddQuantumRecovery/AccountAddQuantumRecoveryForm"
import { useSelectAccountAndNavigate } from "@ui/hooks/useSelectAccountAndNavigate"

const Content = () => {
  const { t } = useTranslation()
  const { setAddress } = useSelectAccountAndNavigate("/portfolio")

  return (
    <>
      <HeaderBlock
        title={t("Import a quantum-resistant account from text")}
        text={
          <Trans t={t}>
            For secrets another wallet or tool gave you as plain text: a 24-word recovery phrase
            (from btcli, for example), a 32-byte hex seed, or a recovery export from tao.app.
            Exported the account from Taostats? Use{" "}
            <Link to="/accounts/add/json" className="text-fg-brand hover:underline">
              Import via JSON
            </Link>{" "}
            instead.
          </Trans>
        }
      />
      <Spacer small />
      <AccountAddQuantumRecoveryForm onSuccess={setAddress} />
    </>
  )
}

export const AccountAddQuantumRecoveryPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
