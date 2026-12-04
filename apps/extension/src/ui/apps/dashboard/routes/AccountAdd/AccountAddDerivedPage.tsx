import { isQuantumCurve, KeypairCurve } from "@taostats-wallet/crypto"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"

import { HeaderBlock } from "@taostats/components/HeaderBlock"
import { Spacer } from "@taostats/components/Spacer"
import { DashboardLayout } from "@ui/apps/dashboard/layout"
import { AccountAddDerivedForm } from "@ui/domains/Account/AccountAdd/AccountAddDerived/AccountAddDerivedForm"
import { useSelectAccountAndNavigate } from "@ui/hooks/useSelectAccountAndNavigate"

const Content = () => {
  const { t } = useTranslation()
  const { setAddress } = useSelectAccountAndNavigate("/portfolio")
  const [params] = useSearchParams()
  const curve = params.get("curve") as KeypairCurve | null
  const isQuantumResistant = !!curve && isQuantumCurve(curve)

  return (
    <>
      <HeaderBlock
        title={
          isQuantumResistant
            ? t("Create a new quantum-resistant account")
            : t(`Create a new Bittensor account`)
        }
        text={
          isQuantumResistant
            ? t(
                "It signs with ML-DSA or Falcon, quantum-resistant algorithms, and works on Bittensor only. It needs a 24-word recovery phrase, and its fees are higher. It can't sign messages, and some dapps don't support it.",
              )
            : undefined
        }
      />
      <Spacer small />
      <AccountAddDerivedForm onSuccess={setAddress} />
    </>
  )
}

export const AccountAddDerivedPage = () => (
  <DashboardLayout sidebar="settings">
    <Content />
  </DashboardLayout>
)
