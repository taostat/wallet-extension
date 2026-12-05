import { Balance, BalanceFormatter, Balances, getBalanceId } from "@taostats-wallet/balances"
import {
  DotNetworkId,
  subDTaoTokenId,
  subNativeTokenId,
  TokenId,
} from "@taostats-wallet/chaindata-provider"
import { Address, isAccountOfType } from "extension-core"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { BehaviorSubject } from "rxjs"
import { useOpenClose } from "taostats-ui"
import { Hex } from "viem"

import { provideContext } from "@taostats/util/provideContext"
import { useFeeToken } from "@ui/domains/SendFunds/useFeeToken"
import { useScaleApi } from "@ui/hooks/sapi/useScaleApi"
import { useAnalytics } from "@ui/hooks/useAnalytics"
import { useAccountByAddress, usePortfolioBalances, useToken, useTokenRates } from "@ui/state"

import { useExistentialDeposit } from "../../../../hooks/useExistentialDeposit"
import { ROOT_NETUID } from "../utils/constants"
import {
  BittensorStakingPosition,
  useBittensorStakingPositions,
} from "./useBittensorStakingPositions"
import { useGetBittensorStakeInfo } from "./useGetBittensorStakeInfo"

export type WizardStep =
  | "form"
  | "review"
  | "follow-up"
  | "select-delegate"
  | "select-subnet"
  | "select-position"
export type StakeType = "root" | "subnet"
export type StakeDirection = "stake" | "unstake"
/**
 * Which positions the unstake position picker lists:
 * - "all": every owned account's positions (used to switch account)
 * - "account": the selected account's positions, on any subnet
 * - "account-subnet": the selected account's positions on the selected subnet
 * A missing account (or subnet) widens the scope accordingly.
 */
export type PositionSelectScope = "all" | "account" | "account-subnet"

type WizardState = {
  step: WizardStep
  networkId: DotNetworkId
  address: Address | null
  hotkey: string | null
  netuid: number | null
  amountIn: bigint | null
  displayMode: "token" | "fiat"
  hash: Hex | null
  stakeType: StakeType | null
  stakeDirection: StakeDirection
  positionSelectScope: PositionSelectScope
}

export type BittensorStakingWizardOpenOptions = {
  stakeDirection: StakeDirection
  networkId: DotNetworkId
  netuid?: number
  address?: Address
  hotkey?: string
}

const DEFAULT_STATE: WizardState = {
  step: "form",
  address: null,
  networkId: "bittensor",
  hotkey: null,
  netuid: null,
  amountIn: null,
  displayMode: "token",
  hash: null,
  stakeType: null,
  stakeDirection: "stake",
  positionSelectScope: "all",
}

const wizardOpenState$ = new BehaviorSubject(DEFAULT_STATE)

export const useResetBittensorStakeWizard = () => {
  const reset = useCallback((init: BittensorStakingWizardOpenOptions) => {
    const stakeType =
      typeof init.netuid === "number" ? (init.netuid === 0 ? "root" : "subnet") : null
    wizardOpenState$.next(Object.assign({}, DEFAULT_STATE, init, { stakeType }))
  }, [])

  return reset
}

const useBalance = (
  allBalances: Balances,
  address: Address | null | undefined,
  tokenId: TokenId | null | undefined,
): Balance | null => {
  return useMemo(() => {
    if (!address || !tokenId) return null
    return allBalances.get(getBalanceId({ tokenId, address })) ?? null
  }, [allBalances, address, tokenId])
}

const useDtaoToken = (networkId: string, netuid: number, hotkey?: string) => {
  // use the dynamic token if user already has a balance
  const tokenWithHotkey = useToken(
    useMemo(() => subDTaoTokenId(networkId, netuid, hotkey), [networkId, netuid, hotkey]),
    "substrate-dtao",
  )
  // otherwise the template token (without hotkey)
  const tokenWithoutHotkey = useToken(
    useMemo(() => subDTaoTokenId(networkId, netuid), [networkId, netuid]),
    "substrate-dtao",
  )

  return tokenWithHotkey || tokenWithoutHotkey
}

const useBittensorStakeWizardProvider = () => {
  const { t } = useTranslation()
  const { genericEvent } = useAnalytics()
  const { allBalances } = usePortfolioBalances()

  const [
    {
      networkId,
      address,
      netuid,
      hotkey,
      step,
      stakeType,
      displayMode,
      hash,
      amountIn,
      stakeDirection,
      positionSelectScope,
    },
    setWizardState,
  ] = useState(() => wizardOpenState$.getValue())
  const nativeTokenId = useMemo(() => (networkId ? subNativeTokenId(networkId) : null), [networkId])
  const dtaoToken = useDtaoToken(networkId ?? "", netuid ?? 0, hotkey ?? undefined)
  const [mevShieldOption, setMevShieldOption] = useState<"off" | "on-chain" | "taostats">(
    "taostats",
  )
  const [isSubmittingStakeTx, setIsSubmittingStakeTx] = useState(false)

  const dtaoBalance = useBalance(allBalances, address, dtaoToken?.id)
  const nativeBalance = useBalance(allBalances, address, nativeTokenId)
  const account = useAccountByAddress(address)
  const nativeToken = useToken(nativeTokenId, "substrate-native")
  const feeToken = useFeeToken(nativeToken?.id)
  const tokenRates = useTokenRates(nativeTokenId)
  const existentialDeposit = useExistentialDeposit(nativeToken?.id)
  const accountPicker = useOpenClose()
  const stakeTypeDrawer = useOpenClose()
  const slippageDrawer = useOpenClose()
  const warningDrawer = useOpenClose()

  const { data: sapi } = useScaleApi(nativeToken?.networkId)

  const isHardwareWallet = useMemo(() => isAccountOfType(account, "ledger-polkadot"), [account])

  const isMevShieldDisabled = useMemo(() => {
    // Root staking is not subject to the same MEV attacks as subnet swaps.
    return netuid === null || netuid === ROOT_NETUID
  }, [netuid])

  useEffect(() => {
    if (isHardwareWallet && mevShieldOption === "on-chain") {
      setMevShieldOption("taostats")
    }
  }, [isHardwareWallet, mevShieldOption])

  const withMevShield = useMemo(
    () => !isMevShieldDisabled && mevShieldOption !== "off",
    [isMevShieldDisabled, mevShieldOption],
  )

  // The entry form only quotes the swap. The fee is priced once, when confirm opens.
  const estimateFee = step === "review"

  const {
    alphaPrice,
    swapPrice,
    feeEstimate,
    errorFeeEstimate,
    isLoadingFeeEstimate,
    currentHotkey,
    minJoinTaoStake,
    minAlphaStake,
    minTaoStake,
    minAlphaUnstake,
    priceImpact,
    spotPrice,
    worstCasePrice,
    minimumAmountOut,
    poolPriceAfter,
    chainPriceLimit,
    taostatsFee,
    amountOut,
    slippage,
    isQuoteReady,
    quoteError,
    prepareSignerPayload,
  } = useGetBittensorStakeInfo({
    sapi,
    address,
    hotkey,
    netuid,
    amountIn,
    networkId: nativeToken?.networkId,
    stakeDirection,
    forTaostatsShield: !isMevShieldDisabled && mevShieldOption === "taostats",
    forOnChainShield: !isMevShieldDisabled && mevShieldOption === "on-chain",
    estimateFee,
  })

  const isSubnetUnstake = useMemo(
    () => stakeDirection === "unstake" && netuid !== ROOT_NETUID,
    [netuid, stakeDirection],
  )

  const amountTao = useMemo(
    () =>
      typeof amountIn === "bigint"
        ? new BalanceFormatter(
            isSubnetUnstake ? amountOut : amountIn,
            nativeToken?.decimals,
            tokenRates,
          )
        : null,
    [amountIn, isSubnetUnstake, amountOut, nativeToken?.decimals, tokenRates],
  )

  const amountAlpha = useMemo(
    () =>
      typeof amountIn === "bigint"
        ? new BalanceFormatter(
            isSubnetUnstake ? amountIn : amountOut,
            nativeToken?.decimals,
            tokenRates,
          )
        : null,
    [amountIn, amountOut, isSubnetUnstake, nativeToken?.decimals, tokenRates],
  )

  const setAddress = useCallback(
    (address: Address) => setWizardState((prev) => ({ ...prev, address })),
    [],
  )

  const setHotkey = useCallback(
    (hotkey: string) => setWizardState((prev) => ({ ...prev, hotkey })),
    [],
  )
  const setNetuid = useCallback(
    (netuid: number) =>
      setWizardState((prev) => ({ ...prev, netuid, stakeType: netuid ? "subnet" : "root" })),
    [],
  )

  const setPlancks = useCallback(
    (plancks: bigint | null) => setWizardState((prev) => ({ ...prev, amountIn: plancks })),
    [],
  )

  const setStakeType = useCallback(
    (stakeType: StakeType) => {
      setWizardState((prev) => ({
        ...prev,
        stakeType,
        netuid: stakeType === "root" ? 0 : prev.netuid || null,
      }))
      stakeTypeDrawer.close()
    },
    [stakeTypeDrawer],
  )

  const toggleDisplayMode = useCallback(() => {
    setWizardState((prev) => ({
      ...prev,
      displayMode: prev.displayMode === "token" ? "fiat" : "token",
    }))
  }, [])

  const isStakeFormValid = useMemo(
    () =>
      !!account &&
      !!nativeToken &&
      !!hotkey &&
      (stakeType === "root" ? true : !!netuid) &&
      !!amountTao &&
      typeof minJoinTaoStake === "bigint" &&
      amountIn &&
      amountIn > 0n,
    [account, amountTao, minJoinTaoStake, netuid, amountIn, hotkey, stakeType, nativeToken],
  )

  const isUnstakeFormValid = useMemo(() => amountIn && amountIn > 0n, [amountIn])

  const isFormValid = useMemo(
    () => (stakeDirection === "stake" ? isStakeFormValid : isUnstakeFormValid),
    [isStakeFormValid, isUnstakeFormValid, stakeDirection],
  )

  useEffect(() => {
    if (!!currentHotkey && !hotkey && currentHotkey !== hotkey && stakeDirection === "stake") {
      setWizardState((prev) => ({ ...prev, hotkey: currentHotkey }))
    }
  }, [currentHotkey, hotkey, stakeDirection, step])

  const setStep = useCallback(
    (step: WizardStep) => {
      setWizardState((prev) => {
        if (prev.step === "form" && step === "review" && !isFormValid) return prev

        return { ...prev, step }
      })
    },
    [isFormValid],
  )

  const openPositionSelect = useCallback((scope: PositionSelectScope = "all") => {
    setWizardState((prev) => ({ ...prev, step: "select-position", positionSelectScope: scope }))
  }, [])

  const setPosition = useCallback((position: BittensorStakingPosition) => {
    if (!position.token.hotkey) return
    setWizardState((prev) => {
      return {
        ...prev,
        step: "form",
        networkId: position.token.networkId,
        hotkey: position.token.hotkey!,
        netuid: position.token.netuid,
        address: position.balance.address,
        stakeType: position.token.netuid === 0 ? "root" : "subnet",
      }
    })
  }, [])

  const onSubmitted = useCallback(
    (hash: Hex) => {
      genericEvent("Bittensor Stake", { tokenId: nativeTokenId })
      setIsSubmittingStakeTx(false)
      if (hash) setWizardState((prev) => ({ ...prev, step: "follow-up", hash }))
    },
    [genericEvent, nativeTokenId],
  )

  const totalStakedPlancks = useMemo(
    () => dtaoBalance?.free.planck ?? 0n,
    [dtaoBalance?.free.planck],
  )

  const maxPlancks = useMemo(() => {
    if (stakeDirection === "unstake") {
      return totalStakedPlancks
    }
    if (!nativeBalance || !existentialDeposit) return null
    const max = nativeBalance.transferable.planck - existentialDeposit.planck
    if (max <= 0n) return null
    return max
  }, [stakeDirection, nativeBalance, existentialDeposit, totalStakedPlancks])

  const newStakeTotal = useMemo(() => {
    if (stakeDirection === "unstake") {
      return totalStakedPlancks - (amountIn || 0n)
    }
    if (stakeType === "subnet") {
      return totalStakedPlancks + amountOut
    }
    return totalStakedPlancks + (amountIn || 0n)
  }, [amountOut, amountIn, stakeDirection, stakeType, totalStakedPlancks])

  const stakeInputErrorMessage = useMemo(() => {
    if (!amountTao || typeof minJoinTaoStake !== "bigint") return null

    if (
      !!nativeBalance &&
      !!amountTao.planck &&
      amountTao.planck > nativeBalance.transferable.planck
    )
      return t("Insufficient balance")

    // if not staking yet, need minTaoStake or more
    if (!dtaoBalance?.free.planck && amountTao.planck < minJoinTaoStake)
      return t("Minimum stake is {{amount}} {{symbol}}", {
        amount: new BalanceFormatter(minJoinTaoStake, nativeToken?.decimals).tokens,
        symbol: nativeToken?.symbol,
      })

    // no staking operation can be less than minTaoStake
    if (amountTao.planck < minTaoStake)
      return t("Minimum stake is {{amount}} {{symbol}}", {
        amount: new BalanceFormatter(minTaoStake, nativeToken?.decimals).tokens,
        symbol: nativeToken?.symbol,
      })

    return null
  }, [
    amountTao,
    minJoinTaoStake,
    nativeBalance,
    t,
    dtaoBalance?.free.planck,
    nativeToken?.decimals,
    nativeToken?.symbol,
    minTaoStake,
  ])

  const unstakeInputErrorMessage = useMemo(() => {
    if ((amountIn || 0n) > totalStakedPlancks) {
      return t("Insufficient balance")
    }
    if (
      newStakeTotal < (minAlphaStake || 0n) &&
      newStakeTotal !== 0n &&
      !isSubnetUnstake &&
      (amountIn || 0n) > 0n
    ) {
      return t("You must keep 0.1 TAO to continue staking")
    }

    // no staking operation can be less than minTaoStake
    if (amountAlpha?.planck && minAlphaUnstake && amountAlpha.planck < minAlphaUnstake)
      return t("Minimum unstake is {{amount}} {{symbol}}", {
        amount: new BalanceFormatter(minAlphaUnstake, dtaoToken?.decimals).tokens,
        symbol: dtaoToken?.symbol,
      })

    return null
  }, [
    amountIn,
    totalStakedPlancks,
    newStakeTotal,
    minAlphaStake,
    isSubnetUnstake,
    amountAlpha?.planck,
    minAlphaUnstake,
    t,
    dtaoToken?.decimals,
    dtaoToken?.symbol,
  ])

  const inputErrorMessage = useMemo(
    () => (stakeDirection === "stake" ? stakeInputErrorMessage : unstakeInputErrorMessage),
    [stakeDirection, stakeInputErrorMessage, unstakeInputErrorMessage],
  )

  const confirmFeeError = useMemo(() => {
    if (step !== "review" || typeof feeEstimate !== "bigint") return null

    if (stakeDirection === "stake") {
      if (
        !!nativeBalance &&
        !!amountTao?.planck &&
        amountTao.planck + feeEstimate > nativeBalance.transferable.planck
      )
        return t("Insufficient balance to cover fee")

      if (
        !!nativeBalance &&
        !!existentialDeposit?.planck &&
        !!amountTao?.planck &&
        existentialDeposit.planck + amountTao.planck + feeEstimate >
          nativeBalance.transferable.planck
      )
        return t("Insufficient balance to cover fee and keep account alive")

      if (
        !!nativeBalance &&
        !!existentialDeposit?.planck &&
        !!amountTao?.planck &&
        existentialDeposit.planck + amountTao.planck + feeEstimate * 10n >
          nativeBalance.transferable.planck
      )
        return t(
          "Insufficient balance to cover staking, the existential deposit, and the future unstakeing and withdrawal fees",
        )

      return null
    }

    if (
      !!nativeBalance &&
      !!existentialDeposit?.planck &&
      existentialDeposit.planck + feeEstimate > nativeBalance.transferable.planck
    )
      return t("Insufficient balance to cover fee and keep account alive")

    return null
  }, [
    amountTao?.planck,
    existentialDeposit?.planck,
    feeEstimate,
    nativeBalance,
    stakeDirection,
    step,
    t,
  ])

  const startSubmittingStakeTx = useCallback(() => {
    setIsSubmittingStakeTx(true)
  }, [])

  const endSubmittingStakeTx = useCallback(() => setIsSubmittingStakeTx(false), [])

  // positions are used only when unstaking
  const positions = useBittensorStakingPositions(networkId)
  const position = useMemo(() => {
    return positions.find(
      (p) =>
        p.token.netuid === netuid &&
        p.token.hotkey === hotkey &&
        p.token.networkId === networkId &&
        p.balance.address === address,
    )
  }, [positions, netuid, hotkey, networkId, address])

  useEffect(() => {
    // if unstaking and no position selected, open position select step
    if (stakeDirection === "unstake" && step === "form" && !position) openPositionSelect("all")
  }, [stakeDirection, position, openPositionSelect, step])

  useEffect(() => {
    // on mount, if stake type is not set, display the stake type select drawer
    if (!stakeType && stakeDirection === "stake") stakeTypeDrawer.open()
  }, [stakeType, stakeDirection, stakeTypeDrawer])

  return {
    account,
    nativeToken,
    dtaoToken,
    tokenRates,
    networkId,
    hotkey,
    netuid,
    amountIn,
    amountTao,
    amountAlpha,
    displayMode,
    accountPicker,
    stakeTypeDrawer,
    slippageDrawer,
    warningDrawer,
    isFormValid,
    isQuoteReady,
    quoteError,
    prepareSignerPayload,
    confirmFeeError,
    step,
    hash,
    feeToken,
    maxPlancks,
    inputErrorMessage,
    stakeDirection,
    dtaoBalance,
    newStakeTotal,
    isSubnetUnstake,
    position,
    positionSelectScope,
    openPositionSelect,
    slippage,
    feeEstimate,
    isLoadingFeeEstimate,
    errorFeeEstimate,
    stakeType,
    alphaPrice,
    swapPrice,
    taostatsFee,
    amountOut,
    priceImpact,
    spotPrice,
    worstCasePrice,
    minimumAmountOut,
    poolPriceAfter,
    chainPriceLimit,
    withMevShield,
    isMevShieldDisabled,
    isHardwareWallet,
    mevShieldOption,
    setMevShieldOption,
    setAddress,
    setNetuid,
    setHotkey,
    setPlancks,
    setStep,
    setStakeType,
    setPosition,
    toggleDisplayMode,
    onSubmitted,
    isSubmittingStakeTx,
    startSubmittingStakeTx,
    endSubmittingStakeTx,
  }
}

export const [BittensorStakeWizardProvider, useBittensorStakeWizard] = provideContext(
  useBittensorStakeWizardProvider,
)
