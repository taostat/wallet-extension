import { classNames } from "@taostats-wallet/util"
import { Loading01 } from "@untitledui/icons/Loading01"
import { useTranslation } from "react-i18next"

import { useSelectedCurrency } from "@ui/state"

import { TokensAndFiat } from "../../Asset/TokensAndFiat"
import { NetworkLogo } from "../../Networks/NetworkLogo"
import { RegistrationDepositRow } from "../RegistrationDeposit"
import { SendFundsFeeTooltip } from "../SendFundsFeeTooltip"
import { useSendFunds } from "../useSendFunds"
import { Container } from "./Container"

const NetworkRow = () => {
  const [t] = useTranslation()

  const { network } = useSendFunds()

  return (
    <div className="flex w-full items-center justify-between">
      <div>{t("Network")}</div>
      <div className="flex items-center gap-1">
        <NetworkLogo networkId={network?.id} className="inline-block text-base" />
        <div>{network?.name}</div>
      </div>
    </div>
  )
}

export const FeesSummary = () => {
  const { t } = useTranslation()
  const { feeToken, estimatedFee, isLoading } = useSendFunds()
  const selectedCurrency = useSelectedCurrency()

  return (
    <Container
      className={classNames("space-y-2 px-2 py-2", isLoading && !estimatedFee && "animate-pulse")}
    >
      <NetworkRow />
      <RegistrationDepositRow />
      <div className="flex w-full items-center justify-between gap-2">
        <div className="whitespace-nowrap">
          {t("Estimated Fee")} <SendFundsFeeTooltip />
        </div>
        <div
          className={classNames(
            "flex grow items-center justify-end gap-1 truncate",
            isLoading && estimatedFee && "animate-pulse",
          )}
        >
          {isLoading && !estimatedFee && (
            <div className="text-fg-disabled flex items-center gap-1">
              <span>{t("Validating Transaction")}</span>
              <Loading01 className="animate-spin-slow" />
            </div>
          )}
          {estimatedFee && feeToken && (
            <TokensAndFiat
              planck={estimatedFee.planck}
              tokenId={feeToken.id}
              noFiat={selectedCurrency === "tao"}
            />
          )}
        </div>
      </div>
    </Container>
  )
}
