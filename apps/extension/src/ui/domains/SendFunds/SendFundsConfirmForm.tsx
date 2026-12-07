import { BalanceFormatter } from "@taostats-wallet/balances"
import { classNames } from "@taostats-wallet/util"
import { AlertCircle } from "@untitledui/icons/AlertCircle"
import { Loading01 } from "@untitledui/icons/Loading01"
import { FC, Suspense, useCallback, useEffect, useMemo, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { Checkbox } from "taostats-ui"

import { ScrollContainer } from "@taostats/components/ScrollContainer"
import { SuspenseTracker } from "@taostats/components/SuspenseTracker"
import { WithTooltip } from "@taostats/components/Tooltip"
import { useSelectedCurrency } from "@ui/state"

import { Fiat } from "../Asset/Fiat"
import { TokenLogo } from "../Asset/TokenLogo"
import { TokensAndFiat } from "../Asset/TokensAndFiat"
import { NetworkLogo } from "../Networks/NetworkLogo"
import { BittensorValidatorName } from "../Portfolio/AssetDetails/DashboardTokenBalances/BittensorValidatorName"
import { TxSubmitButton } from "../Sign/TxSubmitButton/TxSignButton"
import { TxSubmitButtonTransaction } from "../Sign/TxSubmitButton/types"
import { AddressDisplay } from "./AddressDisplay"
import {
  ReceivingAddressDisplay,
  RegistrationDepositAmount,
  RegistrationDepositLabel,
  RegistrationNotice,
} from "./RegistrationDeposit"
import { SendFundsFeeTooltip } from "./SendFundsFeeTooltip"
import {
  ExternalAddressWarningProvider,
  useExternalAddressWarning,
} from "./useExternalAddressWarning"
import { useSendFunds } from "./useSendFunds"

const AmountDisplay = () => {
  const { sendMax, maxAmount, transfer, token } = useSendFunds()
  const amount = sendMax ? maxAmount : transfer

  if (!amount || !token) return <div className="bg-tertiary h-6 w-32 animate-pulse rounded-sm" />

  return (
    <div className="flex w-full items-center justify-end gap-2 text-right">
      <TokenLogo tokenId={token.id} className="text-lg" />
      <TokensAndFiat
        tokensClassName="text-sm"
        fiatClassName="text-sm"
        tokenId={token.id}
        planck={amount?.planck}
        noCountUp
        noFiat={
          (token.type === "substrate-dtao" && token.netuid === 0) ||
          token.type === "substrate-native"
        }
      />
    </div>
  )
}

const NetworkDisplay = () => {
  const { network } = useSendFunds()

  if (!network) return null

  return (
    <div className="text-fg-primary flex items-center gap-2">
      <NetworkLogo networkId={network.id} className="text-md" />
      {network.name}
    </div>
  )
}

const TotalAmountRow = () => {
  const { t } = useTranslation()
  const {
    sendMax,
    maxAmount,
    transfer,
    tokenRates,
    estimatedFee,
    tip,
    feeTokenRates,
    tipTokenRates,
    registrationDeposit,
    token,
  } = useSendFunds()
  const amount = sendMax ? maxAmount : transfer

  const currency = useSelectedCurrency()

  const totalValue = useMemo(() => {
    // Not all tokens have a fiat rate. if one of the 3 tokens doesn't have a rate, don't show the row
    if (
      !amount ||
      !tokenRates ||
      !estimatedFee ||
      !feeTokenRates ||
      (tip && tip.planck > 0n && !tipTokenRates)
    )
      return null

    const fiatAmount = amount.fiat(currency) ?? 0
    const fiatFee = estimatedFee.fiat(currency) ?? 0
    const fiatTip = tip?.fiat(currency) ?? 0
    const fiatDeposit =
      registrationDeposit !== null && token
        ? (new BalanceFormatter(registrationDeposit, token.decimals, tokenRates).fiat(currency) ??
          0)
        : 0

    return fiatAmount + fiatFee + fiatTip + fiatDeposit
  }, [
    amount,
    currency,
    estimatedFee,
    feeTokenRates,
    tip,
    tipTokenRates,
    tokenRates,
    registrationDeposit,
    token,
  ])

  if (!totalValue) return null

  return (
    <div className="mt-2 flex h-[17px] justify-between text-xs">
      <div className="text-fg-secondary">{t("Total Amount")}</div>
      <div className="text-fg-primary">
        {totalValue ? (
          <Fiat amount={totalValue} currencyDisplay={currency === "tao" ? "code" : undefined} />
        ) : (
          <Loading01 className="animate-spin-slow mr-1 inline align-text-top" />
        )}
      </div>
    </div>
  )
}

export const ExternalRecipientWarning = () => {
  const { t } = useTranslation()
  const {
    warningType,
    isWarningAcknowledged,
    setIsWarningAcknowledged,
    dontRemindAgain,
    setDontRemindAgain,
  } = useExternalAddressWarning()
  const { network, token } = useSendFunds()

  const handleCheckChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setIsWarningAcknowledged(e.target.checked)
    },
    [setIsWarningAcknowledged],
  )

  const handleDontRemindChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      setDontRemindAgain(e.target.checked)
    },
    [setDontRemindAgain],
  )

  if (warningType === "none") return null

  return (
    <div className="text-fg-orange bg-orange-secondary/10 flex w-full items-center gap-2 rounded-sm p-2 text-xs">
      <AlertCircle className="shrink-0 text-[20px]" />
      {warningType === "network" && network && token && (
        <div>
          <div>
            <Trans
              t={t}
              components={{
                Network: <span className="font-bold text-white">{network?.name}</span>,
              }}
              i18nKey="Warning: If sending to a centralized exchange, make sure it expects to receive funds on <Network /> network. Sending to the wrong network will result in loss of funds."
            />
          </div>
          <div className="text-fg-primary mt-2 space-y-1">
            <Checkbox checked={isWarningAcknowledged} onChange={handleCheckChange}>
              {t("Recipient supports {{token}} on {{network}}", {
                token: token.name,
                network: network.name,
              })}
            </Checkbox>
            {isWarningAcknowledged && (
              <Checkbox checked={dontRemindAgain} onChange={handleDontRemindChange}>
                {t("Don't remind me again for this address")}
              </Checkbox>
            )}
          </div>
        </div>
      )}
      {warningType === "alpha" && (
        <div>
          <div>
            {t(
              "Warning: Alpha tokens (including root staked tokens) are not supported by most centralized exchanges. Sending to a centralized exchange will result in loss of funds.",
            )}
          </div>
          <div className="text-fg-primary mt-1 space-y-1">
            <Checkbox checked={isWarningAcknowledged} onChange={handleCheckChange}>
              {t("Recipient is not a centralized exchange")}
            </Checkbox>
            {isWarningAcknowledged && (
              <Checkbox checked={dontRemindAgain} onChange={handleDontRemindChange}>
                {t("Don't remind me again for this address")}
              </Checkbox>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

const SendButton = () => {
  const { t } = useTranslation()
  const { network, onSubmitted, transaction, txInfo, registrationDeposit } = useSendFunds()
  const { canConfirm, saveConfirmation } = useExternalAddressWarning()

  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    // enable the sign button after 1 second
    const timeout = setTimeout(() => {
      setIsReady(true)
    }, 1_000)

    return () => {
      clearTimeout(timeout)
    }
  }, [])

  const handleSubmit = useCallback(
    (txId: string) => {
      if (!network) return

      saveConfirmation()
      onSubmitted({
        networkId: network.id,
        txId,
      })
    },
    [network, onSubmitted, saveConfirmation],
  )

  const tx = useMemo<TxSubmitButtonTransaction | null>(() => {
    if (!network || !txInfo || !transaction) return null

    switch (transaction.platform) {
      case "polkadot":
        return transaction.payload
          ? {
              platform: "polkadot",
              payload: transaction.payload,
              txMetadata: transaction.shortMetadata,
              txInfo,
            }
          : null
      default:
        throw new Error(`Unsupported transaction platform`)
    }
  }, [transaction, network, txInfo])

  return (
    <Suspense fallback={<SuspenseTracker name="SendButton" />}>
      <div className="flex w-full flex-col gap-3" data-testid="send-funds-confirm-button">
        <ExternalRecipientWarning />
        <RegistrationNotice />
        <TxSubmitButton
          label={registrationDeposit === null ? t("Confirm") : t("Register and send")}
          onSubmit={handleSubmit}
          tx={tx}
          disabled={!isReady || !canConfirm}
          containerId="main"
        />
      </div>
    </Suspense>
  )
}

const DefaultFeeSummary = () => {
  const { t } = useTranslation()
  const { transaction, feeToken, tip, tipToken } = useSendFunds()
  const selectedCurrency = useSelectedCurrency()

  if (!transaction) return null

  const { isRefetching, isLoading, estimatedFee, error } = transaction

  return (
    <>
      {!!tip && !!tipToken && tip.planck > 0n && (
        <div className="mt-2 flex h-[17px] items-center justify-between gap-4 text-xs">
          <div className="text-fg-secondary">{t("Tip")}</div>
          <div className="text-fg-primary">
            <div className={classNames("inline-flex h-[17px] items-center")}>
              <TokensAndFiat planck={tip.planck} tokenId={tipToken.id} />
            </div>
          </div>
        </div>
      )}
      <div className="mt-2 flex h-[17px] items-center justify-between gap-4 text-xs">
        <div className="text-fg-secondary">
          {t("Estimated Fee")} <SendFundsFeeTooltip />
        </div>
        <div className="text-fg-primary">
          <div
            className={classNames(
              "inline-flex h-[17px] items-center",
              isRefetching && "animate-pulse",
            )}
          >
            <>
              {isLoading && <Loading01 className="animate-spin-slow mr-1 inline align-text-top" />}
              {estimatedFee && feeToken && (
                <TokensAndFiat
                  planck={estimatedFee}
                  tokenId={feeToken.id}
                  noFiat={selectedCurrency === "tao"}
                />
              )}
              {error && (
                <WithTooltip tooltip={(error as Error).message}>
                  <span className="text-fg-orange">{t("Failed to estimate fee")}</span>
                </WithTooltip>
              )}
            </>
          </div>
        </div>
      </div>
    </>
  )
}

const FeeSummary = () => {
  return <DefaultFeeSummary />
}

const RegistrationDepositSummary = () => {
  const { registrationDeposit } = useSendFunds()
  if (registrationDeposit === null) return null
  return (
    <div className="mt-2 flex h-[17px] items-center justify-between gap-4 text-xs">
      <div className="text-fg-secondary">
        <RegistrationDepositLabel />
      </div>
      <div className="text-fg-primary">
        <RegistrationDepositAmount />
      </div>
    </div>
  )
}

export const SendFundsConfirmForm = () => {
  const { t } = useTranslation()
  const { from, to, receivingRecipient, network } = useSendFunds()

  return (
    <ExternalAddressWarningProvider>
      <div className="flex h-full w-full flex-col items-center gap-3 px-2 pb-4">
        <ScrollContainer
          className="w-full grow"
          innerClassName="flex flex-col w-full items-center space-between min-h-full"
        >
          <div className="w-full grow">
            <div className="bg-app-bg text-fg-secondary flex flex-col rounded px-2 py-4 leading-[140%]">
              <div className="text-fg-primary flex h-8 items-center justify-between gap-4">
                <div className="text-fg-secondary whitespace-nowrap text-sm">{t("Amount")}</div>
                <AmountDisplay />
              </div>
              <div className="flex h-8 items-center justify-between gap-4">
                <div className="text-fg-secondary whitespace-nowrap text-sm">{t("From")}</div>
                <AddressDisplay className="h-8 text-sm" address={from} networkId={network?.id} />
              </div>
              <div className="flex h-8 items-center justify-between gap-4">
                <div className="text-fg-secondary whitespace-nowrap text-sm">{t("To")}</div>
                {receivingRecipient ? (
                  <ReceivingAddressDisplay address={receivingRecipient.receivingAddress} />
                ) : (
                  <AddressDisplay className="h-8 text-sm" address={to} networkId={network?.id} />
                )}
              </div>
              <div className="py-4">
                <hr className="text-fg-disabled" />
              </div>
              <BittensorAlphaTokenRow />
              <div className="mt-2 flex items-center justify-between gap-4 text-xs">
                <div className="text-fg-secondary">{t("Network")}</div>
                <NetworkDisplay />
              </div>
              <RegistrationDepositSummary />
              <FeeSummary />
              <TotalAmountRow />
            </div>
          </div>
        </ScrollContainer>

        <SendButton />
      </div>
    </ExternalAddressWarningProvider>
  )
}

const BittensorAlphaTokenRow: FC = () => {
  const { t } = useTranslation()
  const { token } = useSendFunds()

  // Only show this row for dTAO (substrate-dtao) tokens; ensures netuid access is safe.
  if (!token || token.type !== "substrate-dtao") return null

  return (
    <div className="mt-2 flex w-full items-center justify-between gap-4 overflow-hidden text-xs">
      <div className="text-fg-secondary">{t("Token")}</div>
      <div
        className={classNames(
          "truncate",
          token.netuid === 0 ? "text-fg-orange" : "text-fg-primary",
        )}
      >
        {token.name}
        <BittensorValidatorName hotkey={token.hotkey} prefix=" | " />
      </div>
    </div>
  )
}
