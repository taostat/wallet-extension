import { useTranslation } from "react-i18next"

import { HeaderBlock } from "@taostats/components/HeaderBlock"
import { Spacer } from "@taostats/components/Spacer"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { AccountAddJson } from "@ui/domains/Account/AccountAdd/AccountAddJson"
import { useSelectAccountAndNavigate } from "@ui/hooks/useSelectAccountAndNavigate"

const Content = () => {
  const { t } = useTranslation()
  const { setAddress } = useSelectAccountAndNavigate("/portfolio")

  return (
    <>
      <HeaderBlock
        title={t("Import via JSON")}
        text={t(
          "Choose a file exported from Taostats, of one account or all of them. You'll need the password it was exported with.",
        )}
      />
      <Spacer />
      <AccountAddJson onSuccess={setAddress} />
    </>
  )
}

export const AccountAddJsonPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
