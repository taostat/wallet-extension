// Adapted from Talisman Wallet (GPL-3.0)
import { classNames } from "@taostats-wallet/util"
import { FC, ReactNode, Suspense, useCallback } from "react"
import { useTranslation } from "react-i18next"
import { Button, Modal, useOpenClose } from "taostats-ui"

import { SuspenseTracker } from "@taostats/components/SuspenseTracker"
import { TokensAndFiat } from "@ui/domains/Asset/TokensAndFiat"
import { BittensorStakingModalHeader } from "@ui/domains/Staking/Bittensor/components/BittensorModalHeader"
import { BittensorModalLayout } from "@ui/domains/Staking/Bittensor/components/BittensorModalLayout"
import { StakingFeeEstimate } from "@ui/domains/Staking/shared/StakingFeeEstimate"
import { StakeAccountPicker } from "@ui/domains/Staking/Stake/StakeAccountPicker"
import { StakeAccountPillButton } from "@ui/domains/Staking/Stake/StakeAccountPillButton"
import { TxProgress } from "@ui/domains/Transactions"
import { SapiSendButton } from "@ui/domains/Transactions/SapiSendButton"
import { useNetworkById } from "@ui/state"
import { IS_POPUP } from "@ui/util/constants"

import { useBittensorRegisterModal } from "./useBittensorRegisterModal"
import {
  BittensorRegisterWizardProvider,
  useBittensorRegisterWizard,
} from "./useBittensorRegisterWizard"

const CONTAINER_ID = "BittensorRegisterModalContainer"

const Row: FC<{ label: ReactNode; children: ReactNode }> = ({ label, children }) => (
  <div className="flex min-h-8 items-center justify-between gap-2">
    <div className="whitespace-nowrap">{label}</div>
    <div className="text-fg-primary overflow-hidden">{children}</div>
  </div>
)

const NetworkName: FC<{ networkId: string }> = ({ networkId }) => {
  const network = useNetworkById(networkId)
  return <>{network?.name ?? networkId}</>
}

const RegisterForm = () => {
  const { t } = useTranslation()
  const { close } = useBittensorRegisterModal()
  const {
    account,
    networkId,
    networkIds,
    nativeToken,
    payers,
    payer,
    isPayer,
    deposit,
    payload,
    txMetadata,
    isLoadingPayload,
    feeEstimate,
    isLoadingFeeEstimate,
    errorFeeEstimate,
    hasEnoughFunds,
    isAlreadyRegistered,
    changeNetwork,
    setPayer,
    onSubmitted,
  } = useBittensorRegisterWizard()
  const network = useNetworkById(networkId)
  const payerPicker = useOpenClose()

  const handleSelectPayer = useCallback(
    (address: string) => {
      setPayer(address)
      payerPicker.close()
    },
    [payerPicker, setPayer],
  )

  return (
    <BittensorModalLayout
      header={
        <BittensorStakingModalHeader
          title={t("Register on Bittensor")}
          withClose
          onCloseModal={close}
        />
      }
      contentClassName="text-fg-secondary flex size-full flex-col gap-4 p-6 pt-0 text-sm"
    >
      <p>
        {t(
          "Before {{name}} can receive funds, it must be registered on the network. Another of your accounts pays a one-time deposit, which stays locked in the paying account for good.",
          { name: account?.name ?? t("this account") },
        )}
      </p>

      <div className="bg-tertiary flex flex-col gap-2 rounded p-3">
        <Row label={t("Network")}>
          {networkIds.length > 1 ? (
            <div className="flex gap-1">
              {networkIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => changeNetwork(id)}
                  className={classNames(
                    "rounded-sm border px-2 py-1 text-xs",
                    id === networkId ? "border-brand text-fg-primary" : "border-primary",
                  )}
                >
                  <NetworkName networkId={id} />
                </button>
              ))}
            </div>
          ) : (
            (network?.name ?? "Bittensor")
          )}
        </Row>
        <Row label={t("Paid by")}>
          {payers.length ? (
            <StakeAccountPillButton address={payer?.address} onClick={payerPicker.open} />
          ) : (
            <span className="text-fg-orange">{t("Fund another Bittensor account first")}</span>
          )}
        </Row>
      </div>

      <div className="grow" />

      <div className="bg-tertiary flex flex-col gap-2 rounded p-3">
        <Row label={t("Deposit, locked for good")}>
          {typeof deposit === "bigint" && nativeToken ? (
            <TokensAndFiat planck={deposit} tokenId={nativeToken.id} noFiat />
          ) : (
            <div className="bg-secondary rounded-xs h-4 w-24 animate-pulse" />
          )}
        </Row>
        <Row label={t("Estimated fee")}>
          <StakingFeeEstimate
            plancks={feeEstimate}
            tokenId={nativeToken?.id}
            isLoading={isLoadingFeeEstimate}
            error={errorFeeEstimate}
          />
        </Row>
      </div>

      {isAlreadyRegistered && (
        <p className="text-fg-orange">
          {t("This account is already registered on {{network}}.", {
            network: network?.name ?? "Bittensor",
          })}
        </p>
      )}

      {hasEnoughFunds === false && (
        <p className="text-fg-orange">
          {t("The paying account doesn't have enough {{symbol}} for the deposit and the fee.", {
            symbol: nativeToken?.symbol ?? "TAO",
          })}
        </p>
      )}

      <div className="grid w-full grid-cols-2 gap-4">
        <Button onClick={close}>{t("Cancel")}</Button>
        {isLoadingPayload || !payload ? (
          <Button primary disabled>
            {t("Register")}
          </Button>
        ) : (
          <SapiSendButton
            containerId={CONTAINER_ID}
            label={t("Register")}
            payload={payload}
            txMetadata={txMetadata}
            onSubmitted={onSubmitted}
            disabled={!hasEnoughFunds || isAlreadyRegistered}
          />
        )}
      </div>

      <StakeAccountPicker
        containerId={CONTAINER_ID}
        isOpen={payerPicker.isOpen}
        account={payer}
        token={nativeToken}
        filter={isPayer}
        onBackClick={payerPicker.close}
        onCloseClick={close}
        onAddressSelected={handleSelectPayer}
      />
    </BittensorModalLayout>
  )
}

const RegisterFollowUp = () => {
  const { close } = useBittensorRegisterModal()
  const { hash, networkId } = useBittensorRegisterWizard()

  if (!hash || !networkId) return null

  return (
    <div className="size-full p-6">
      <TxProgress hash={hash} networkIdOrHash={networkId} onClose={close} />
    </div>
  )
}

const RegisterRouter = () => {
  const { step } = useBittensorRegisterWizard()
  return step === "form" ? <RegisterForm /> : <RegisterFollowUp />
}

/** Registers a rotating quantum-resistant account, which it needs before it can receive funds */
export const BittensorRegisterModal = () => {
  const { isOpen, args, openKey, close } = useBittensorRegisterModal()

  return (
    <Modal containerId="main" isOpen={isOpen} onDismiss={close}>
      <div
        id={CONTAINER_ID}
        className={classNames(
          "relative flex h-[600px] max-h-[100dvh] w-[400px] max-w-[100dvw] flex-col overflow-hidden bg-black",
          !IS_POPUP && "border-primary rounded border",
        )}
      >
        {args && (
          <BittensorRegisterWizardProvider key={openKey}>
            <Suspense fallback={<SuspenseTracker name="BittensorRegisterModal" />}>
              <RegisterRouter />
            </Suspense>
          </BittensorRegisterWizardProvider>
        )}
      </div>
    </Modal>
  )
}
