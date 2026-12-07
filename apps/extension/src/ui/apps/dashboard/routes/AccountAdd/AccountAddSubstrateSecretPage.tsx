import { useTranslation } from "react-i18next"

import { HeaderBlock } from "@taostats/components/HeaderBlock"
import { Spacer } from "@taostats/components/Spacer"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { AccountAddSubstrateSecretForm } from "@ui/domains/Account/AccountAdd/AccountAddSubstrateSecret/AccountAddSubstrateSecretForm"
import { useSelectAccountAndNavigate } from "@ui/hooks/useSelectAccountAndNavigate"

const Content = () => {
  const { t } = useTranslation()
  const { setAddress } = useSelectAccountAndNavigate("/portfolio")

  return (
    <>
      <HeaderBlock
        title={t("Import via Private Key")}
        text={t(
          "For an account with no recovery phrase, such as one tao.app's Export seed gives as a hex key. An account imported from a key has no recovery phrase: back up the key.",
        )}
      />
      <Spacer small />
      <AccountAddSubstrateSecretForm onSuccess={setAddress} />
    </>
  )
}

export const AccountAddSubstrateSecretPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
