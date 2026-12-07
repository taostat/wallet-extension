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
          "Have a private key instead of a recovery phrase? Paste it here as a 32-byte hex seed (0x…), as other wallets' key exports give, or a 64-byte sr25519 secret key. Taostats can't show a recovery phrase for an account imported this way, so keep the key backed up.",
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
