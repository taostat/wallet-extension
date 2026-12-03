import { useQuery } from "@tanstack/react-query"
import { BALANCE_MODULES, BalanceTransferType } from "@taostats-wallet/balances"
import { ChainConnectorDot } from "@taostats-wallet/chain-connectors"
import { DotNetwork, isTokenDot, Token } from "@taostats-wallet/chaindata-provider"
import { ScaleApi } from "@taostats-wallet/sapi"
import { SignerPayloadJSON } from "extension-core"
import { log } from "extension-shared"
import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { api } from "@ui/api"
import { useScaleApi } from "@ui/hooks/sapi/useScaleApi"
import { useSubstrateDryRun } from "@ui/hooks/useSubstrateDryRun"
import { useTip } from "@ui/hooks/useTip"
import { useBalance, useNetworkById, useToken } from "@ui/state"

import { getReceivingTransferBatch, ReceivingRecipient } from "./receivingAddress"
import { SendFundsTransactionProps } from "./types"
import { useFeeToken } from "./useFeeToken"
import { RecipientRegistration, useRecipientRegistration } from "./useRecipientRegistration"

export const useSendFundsTransactionDot = ({
  tokenId,
  from,
  to,
  receivingRecipient,
  value,
  sendMax,
  allowReap,
}: SendFundsTransactionProps) => {
  const [isLocked, setIsLocked] = useState(false)
  const token = useToken(tokenId)
  const network = useNetworkById(token?.networkId, "polkadot")
  const balance = useBalance(from as string, tokenId as string)
  const feeToken = useFeeToken(tokenId)
  const tipToken = useToken(network?.nativeTokenId)

  const qTip = useTip(token?.networkId, !isLocked)

  const qSapi = useScaleApi(token?.networkId)

  // sending to an unregistered receiving address registers it, in the same transaction
  const qRegistration = useRecipientRegistration(qSapi?.data, receivingRecipient)
  const registrationDeposit =
    qRegistration.data?.status === "unregistered" ? qRegistration.data.deposit : null
  const isRegistering = registrationDeposit !== null

  const tipPlanck = tipToken?.id === token?.id ? BigInt(qTip.data ?? "0") : 0n
  const getMaxAmount = (fee: string | undefined) => {
    if (!balance || !isTokenDot(token) || qTip.isLoading) return null
    if (token.type !== "substrate-native") return balance.transferable.planck?.toString() ?? "0"
    if (!fee) return null

    // registering leaves the deposit reserved, and the sender's account alive
    const registrationReserve = isRegistering
      ? registrationDeposit + BigInt(token.existentialDeposit ?? "0")
      : 0n
    const val = balance.transferable.planck - BigInt(fee) - tipPlanck - registrationReserve
    return String(val > 0n ? val : 0n)
  }

  const payloadInputs = {
    token: token as Token,
    network: network as DotNetwork,
    from: from as string,
    to: to as string,
    tip: qTip.data ?? "0",
    receivingRecipient,
    registration: qRegistration.error ? null : qRegistration.data,
    isLocked,
  }

  // Max must leave room for the fee of the whole batch: estimate it with the largest transfer
  const qRegistrationFeePayload = usePayload({
    ...payloadInputs,
    sapi: isRegistering ? qSapi?.data : null,
    value: isRegistering ? balance?.transferable.planck.toString() : undefined,
    method: "keep-alive",
  })
  const qRegistrationFee = useEstimateFee({
    sapi: qSapi?.data,
    payload: qRegistrationFeePayload.data?.payload,
    isLocked,
  })

  // a registering transfer always carries an amount, so it can't be a transfer_all
  const qPayload = usePayload({
    ...payloadInputs,
    sapi: qSapi?.data,
    requireNonZero: isRegistering,
    value:
      isRegistering && sendMax
        ? (getMaxAmount(qRegistrationFee.data?.partialFee) ?? undefined)
        : value,
    method: isRegistering
      ? "keep-alive"
      : sendMax
        ? "all"
        : allowReap
          ? "allow-death"
          : "keep-alive",
  })

  const qTransferFee = useEstimateFee({
    sapi: qSapi?.data,
    payload: isRegistering ? undefined : qPayload.data?.payload,
    isLocked,
  })
  const qEstimateFee = isRegistering ? qRegistrationFee : qTransferFee

  const qDryRun = useSubstrateDryRun(qPayload.data?.payload)

  useEffect(() => {
    if (qDryRun.data) log.debug("Dry run result", qDryRun.data)
    if (qDryRun.error) log.error("Dry run error", qDryRun.error)
  }, [qDryRun.data, qDryRun.error])

  const maxAmount = getMaxAmount(qEstimateFee.data?.partialFee)

  const estimatedFee = useMemo(
    () => (qEstimateFee.data ? qEstimateFee.data.partialFee.toString() : null),
    [qEstimateFee.data],
  )

  const [isLoading, isRefetching, error] = useMemo(() => {
    const queries = [
      qSapi,
      qTip,
      qRegistration,
      qRegistrationFeePayload,
      qPayload,
      qEstimateFee,
      qDryRun,
    ]

    const isLoading = queries.some((q) => q.isLoading)
    const isRefetching = queries.some((q) => q.isRefetching)
    const error = queries.map((q) => q.error).find((err) => !!err)

    return [isLoading, isRefetching, error]
  }, [qTip, qSapi, qRegistration, qRegistrationFeePayload, qPayload, qEstimateFee, qDryRun])

  if (!isTokenDot(token)) return null

  return {
    platform: "polkadot" as const,
    isLoading,
    isRefetching,
    error,

    payload: qPayload.data?.payload,
    shortMetadata: qPayload.data?.shortMetadata,
    dryRun: qDryRun.data,

    maxAmount,
    estimatedFee,
    feeTokenId: feeToken?.id,
    registrationDeposit,

    tip: qTip.data ?? "0",

    isLoadingTip: qTip.isLoading,
    isLoadingMetadata: qSapi.isLoading,
    isLoadingFee: qEstimateFee.isLoading,
    isLoadingDryRun: qDryRun.isLoading,

    setIsLocked,
  }
}

export type SendFundsTransactionDot = ReturnType<typeof useSendFundsTransactionDot>

const usePayload = ({
  sapi,
  token,
  network,
  from,
  to,
  value = "0", // default to "0" to force fee estimation
  method,
  tip,
  receivingRecipient,
  registration,
  requireNonZero = false,
  isLocked,
}: {
  sapi: ScaleApi | null | undefined
  token: Token | null | undefined
  network: DotNetwork | null | undefined
  from: string | undefined
  to: string | undefined
  value: string | undefined
  method: BalanceTransferType
  tip: string | undefined
  receivingRecipient: ReceivingRecipient | null | undefined
  registration: RecipientRegistration | null | undefined
  requireNonZero?: boolean
  isLocked: boolean
}) => {
  const { t } = useTranslation()

  return useQuery({
    queryKey: [
      "callData",
      token?.id,
      network?.id,
      from,
      to,
      value,
      sapi?.id,
      method,
      tip,
      receivingRecipient?.receivingAddress,
      registration?.status,
      registration?.status === "unregistered" ? String(registration.deposit) : null,
      requireNonZero,
    ],
    queryFn: async () => {
      if (!token?.networkId || network?.platform !== "polkadot" || !from || !to || !sapi || !method)
        return null
      if (receivingRecipient && token.type !== "substrate-native")
        throw new Error(
          t("Only {{symbol}} can be sent to a receiving address", {
            symbol: network.nativeCurrency?.symbol ?? "TAO",
          }),
        )
      if (receivingRecipient && !registration) return null
      if (requireNonZero && !BigInt(value)) return null

      const mod = BALANCE_MODULES.find((mod) => mod.type === token.type)
      if (mod?.platform !== "polkadot") throw new Error(`Unsupported module type: ${mod?.type}`)

      const callData = await mod.getTransferCallData({
        from,
        to,
        value,
        token,
        metadataRpc: sapi.chain.metadataRpc,
        // ChainConnector is not available on front end.
        // getTransferCallData only uses the send method so we can mimic it safely
        connector: { send: api.subSend } as unknown as ChainConnectorDot,
        type: method,
        config: network.balancesConfig?.[mod.type],
      })

      const decodedCall = sapi.getDecodedCallFromPayload(callData)
      const config = { address: from, tip: tip?.length ? BigInt(tip) : 0n }

      if (!receivingRecipient || !registration)
        return sapi.getExtrinsicPayload(
          decodedCall.pallet,
          decodedCall.method,
          decodedCall.args,
          config,
        )

      // the transfer and the recipient's registration (or its check): all happen or none
      return sapi.getExtrinsicPayload(
        "Utility",
        "batch_all",
        getReceivingTransferBatch(receivingRecipient, registration, decodedCall),
        config,
      )
    },
    refetchInterval: false,
    enabled: !isLocked,
  })
}

const useEstimateFee = ({
  sapi,
  payload,
  isLocked,
}: {
  sapi: ScaleApi | null | undefined
  payload: SignerPayloadJSON | undefined
  isLocked: boolean
}) => {
  return useQuery({
    queryKey: ["estimateFee", sapi?.id, payload],
    queryFn: async () => {
      if (!sapi || !payload) return null

      const fee = await sapi.getFeeEstimate(payload)

      return { partialFee: fee.toString(), unsigned: payload }
    },
    refetchInterval: false,
    enabled: !isLocked,
  })
}
