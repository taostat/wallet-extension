// Adapted from Talisman Wallet (GPL-3.0)
import { InfoCircle } from "@untitledui/icons/InfoCircle"
import { useTranslation } from "react-i18next"

import { WithTooltip } from "@taostats/components/Tooltip"
import { shortenAddress } from "@taostats/util/shortenAddress"
import { useSelectedCurrency } from "@ui/state"

import { TokensAndFiat } from "../Asset/TokensAndFiat"
import { useSendFunds } from "./useSendFunds"

export const RegistrationDepositLabel = () => {
  const { t } = useTranslation()
  return (
    <>
      {t("Registration deposit")}
      <WithTooltip
        className="ml-0.5"
        tooltip={t(
          "Rotating quantum-resistant and hashed accounts must be registered before they receive funds. The deposit is set by the network.",
        )}
      >
        <InfoCircle className="inline align-text-top" />
      </WithTooltip>
    </>
  )
}

export const RegistrationDepositAmount = () => {
  const { registrationDeposit, token } = useSendFunds()
  const selectedCurrency = useSelectedCurrency()
  if (registrationDeposit === null || !token) return null
  return (
    <TokensAndFiat
      planck={registrationDeposit}
      tokenId={token.id}
      noFiat={selectedCurrency === "tao"}
    />
  )
}

export const RegistrationDepositRow = () => {
  const { registrationDeposit } = useSendFunds()
  if (registrationDeposit === null) return null

  return (
    <div className="flex w-full items-center justify-between gap-2">
      <div className="whitespace-nowrap">
        <RegistrationDepositLabel />
      </div>
      <RegistrationDepositAmount />
    </div>
  )
}

export const RegistrationNotice = () => {
  const { t } = useTranslation()
  const { registrationDeposit, token, network } = useSendFunds()

  if (registrationDeposit === null || !token) return null

  return (
    <p className="text-fg-secondary text-center text-xs">
      {t(
        "This address isn't registered on {{network}} yet. Sending registers it: you pay a one-time deposit, which stays locked in your account for good.",
        { network: network?.name ?? "Bittensor" },
      )}
    </p>
  )
}

export const ReceivingAddressDisplay = ({ address }: { address: string }) => (
  <WithTooltip tooltip={<span className="break-all font-mono">{address}</span>}>
    <span className="text-fg-primary font-mono">{shortenAddress(address, 8, 8)}</span>
  </WithTooltip>
)
