import { useTranslation } from "react-i18next"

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
        title={t("Import a quantum-resistant account")}
        text={t(
          "From the 32-byte seed its keys come from, or a recovery export: what tao.app's Export seed, or Export recovery here, gives. An account imported from a seed has no recovery phrase: back up the seed.",
        )}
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
