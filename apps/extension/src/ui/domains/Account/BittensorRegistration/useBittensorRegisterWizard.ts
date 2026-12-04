// Adapted from Talisman Wallet (GPL-3.0)
import { useQuery } from "@tanstack/react-query"
import { subNativeTokenId } from "@taostats-wallet/chaindata-provider"
import { isAddressEqual } from "@taostats-wallet/crypto"
import {
  Account,
  isAccountBittensorQuantumRotating,
  isAccountPlatformPolkadot,
} from "extension-core"
import { useCallback, useMemo, useState } from "react"
import { Hex } from "viem"

import { provideContext } from "@taostats/util/provideContext"
import { useGetFeeEstimate } from "@ui/domains/Staking/shared/useGetFeeEstimate"
import { useScaleApi } from "@ui/hooks/sapi/useScaleApi"
import { useAccountByAddress, useAccounts, useBalance, useBalances, useToken } from "@ui/state"

import { getRegisterPayload, getRegistrationDeposit } from "./registerTx"
import { useBittensorRegisterModal } from "./useBittensorRegisterModal"
import { useBittensorRegistration, useQuantumNetworkIds } from "./useBittensorRegistration"

type Step = "form" | "follow-up"

const useBittensorRegisterWizardProvider = () => {
  const { args } = useBittensorRegisterModal()
  const account = useAccountByAddress(args?.address)
  const descriptor = isAccountBittensorQuantumRotating(account) ? account.mlDsaDescriptor : null

  const networkIds = useQuantumNetworkIds()
  const [step, setStep] = useState<Step>("form")
  const [hash, setHash] = useState<Hex | null>(null)
  const [selectedNetworkId, setNetworkId] = useState(args?.networkId ?? null)
  const networkId = selectedNetworkId ?? networkIds[0] ?? null
  const nativeToken = useToken(networkId ? subNativeTokenId(networkId) : null, "substrate-native")
  const isAlreadyRegistered = useBittensorRegistration(account, networkId) === "registered"

  // rotating accounts aren't offered: one that isn't registered on this network can't sign
  const isPayer = useCallback(
    (candidate: Account) =>
      isAccountPlatformPolkadot(candidate) &&
      !isAccountBittensorQuantumRotating(candidate) &&
      !!account &&
      !isAddressEqual(candidate.address, account.address),
    [account],
  )
  const ownedAccounts = useAccounts("owned")
  const payers = useMemo(() => ownedAccounts.filter(isPayer), [ownedAccounts, isPayer])

  const ownedBalances = useBalances("owned")
  const richestPayer = useMemo(() => {
    const transferable = (candidate: Account) =>
      ownedBalances.find({ address: candidate.address, tokenId: nativeToken?.id }).each[0]
        ?.transferable.planck ?? 0n
    return payers.reduce<Account | null>(
      (best, candidate) =>
        !best || transferable(candidate) > transferable(best) ? candidate : best,
      null,
    )
  }, [payers, ownedBalances, nativeToken?.id])

  const [selectedPayer, setPayer] = useState<string | null>(null)
  const payerAddress = selectedPayer ?? richestPayer?.address ?? null
  const payer = useAccountByAddress(payerAddress)
  const payerBalance = useBalance(payerAddress, nativeToken?.id)

  const { data: sapi } = useScaleApi(networkId)
  const { data: deposit } = useQuery({
    queryKey: ["bittensorRegistrationDeposit", sapi?.id],
    queryFn: () => (sapi ? getRegistrationDeposit(sapi) : null),
    enabled: !!sapi,
  })

  const { data: payloadData, isLoading: isLoadingPayload } = useQuery({
    queryKey: ["bittensorRegisterPayload", sapi?.id, payerAddress, descriptor, String(deposit)],
    queryFn: () => {
      if (!sapi || !payerAddress || !descriptor || typeof deposit !== "bigint") return null
      return getRegisterPayload({ sapi, payer: payerAddress, descriptor, deposit })
    },
    enabled: !!sapi && !!payerAddress && !!descriptor && typeof deposit === "bigint",
  })
  const payload = payloadData?.payload

  const {
    data: feeEstimate,
    isLoading: isLoadingFeeEstimate,
    error: errorFeeEstimate,
  } = useGetFeeEstimate({ sapi, payload })

  const hasEnoughFunds =
    typeof deposit !== "bigint" || typeof feeEstimate !== "bigint" || !payerBalance
      ? null
      : payerBalance.transferable.planck >= deposit + feeEstimate

  const changeNetwork = useCallback((newNetworkId: string) => {
    setNetworkId(newNetworkId)
    setPayer(null)
  }, [])

  const onSubmitted = useCallback((txHash?: Hex) => {
    if (!txHash) return
    setHash(txHash)
    setStep("follow-up")
  }, [])

  return {
    step,
    hash,
    account,
    networkId,
    networkIds,
    nativeToken,
    payers,
    payer,
    isPayer,
    deposit,
    payload,
    txMetadata: payloadData?.txMetadata,
    isLoadingPayload,
    feeEstimate,
    isLoadingFeeEstimate,
    errorFeeEstimate,
    hasEnoughFunds,
    isAlreadyRegistered,
    changeNetwork,
    setPayer,
    onSubmitted,
  }
}

export const [BittensorRegisterWizardProvider, useBittensorRegisterWizard] = provideContext(
  useBittensorRegisterWizardProvider,
)
