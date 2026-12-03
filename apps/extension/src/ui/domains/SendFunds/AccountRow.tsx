import { Balance } from "@taostats-wallet/balances"
import { Token } from "@taostats-wallet/chaindata-provider"
import { classNames } from "@taostats-wallet/util"
import { CheckCircle } from "@untitledui/icons/CheckCircle"
import { X } from "@untitledui/icons/X"
import { AccountType } from "extension-core"
import { useMemo } from "react"

import { useFormattedAddress } from "@ui/hooks/useFormattedAddress"
import { useAccountByAddress, useSelectedCurrency } from "@ui/state"

import { AccountIcon } from "../Account/AccountIcon"
import { AccountTypeIcon } from "../Account/AccountTypeIcon"
import { Address } from "../Account/Address"
import { Fiat } from "../Asset/Fiat"
import { Tokens } from "../Asset/Tokens"

type AccountRowAccount = {
  address: string
  type?: AccountType
  name?: string
  genesisHash?: `0x${string}` | null
  balance?: Balance | undefined
  total?: number
  /** shown in place of the address of an account that can't be picked */
  disabledReason?: string
  /** shown in place of the address */
  subtitle?: string
}

type AccountRowProps = {
  account: AccountRowAccount
  genesisHash?: `0x${string}` | null
  selected: boolean
  showBalances?: boolean
  showTotalBalance?: boolean
  token?: Token | null
  onClick?: () => void
  disabled?: boolean
  noFormat?: boolean
  className?: string
  onClear?: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void
}

export const AccountRow = ({
  account,
  genesisHash,
  noFormat,
  selected,
  onClick,
  showBalances,
  showTotalBalance,
  token,
  disabled,
  className,
  onClear,
}: AccountRowProps) => {
  const walletAccount = useAccountByAddress(account.address)
  const formattedAddress = useFormattedAddress(account?.address, genesisHash ?? account.genesisHash)

  const displayAddress = useMemo(
    () => (noFormat ? account?.address : formattedAddress),
    [noFormat, account?.address, formattedAddress],
  )

  return (
    <button
      type="button"
      onClick={onClick}
      tabIndex={0}
      className={classNames(
        "hover:bg-tertiary focus:bg-tertiary flex h-[58px] w-full items-center gap-2 px-6 text-left",
        selected && "bg-secondary text-fg-secondary",
        "disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      disabled={disabled}
    >
      <AccountIcon
        address={account.address}
        genesisHash={account.genesisHash}
        className="!text-xl"
      />
      <div className="flex grow items-center justify-between overflow-hidden">
        <div className="flex flex-col space-y-1">
          <div className="flex items-center gap-1">
            <div className="truncate">
              {account.name ?? (
                <Address address={displayAddress} startCharCount={6} endCharCount={6} noTooltip />
              )}
            </div>
            <AccountTypeIcon account={walletAccount} className="text-fg-brand" />
          </div>
          {account.disabledReason || account.subtitle ? (
            <div className="text-fg-secondary text-xs">
              {account.disabledReason ?? account.subtitle}
            </div>
          ) : (
            <Address className="text-fg-secondary text-xs" address={displayAddress} />
          )}
        </div>
        {selected && <CheckCircle className="ml-1.5 inline shrink-0" />}
        {onClear && (
          <div onClick={onClear} role="button" tabIndex={0} onKeyDown={() => null}>
            <X className="shrink-0 text-[1.2em]" />
          </div>
        )}
      </div>
      {(showBalances || showTotalBalance) && (
        <AccountTokenBalance
          token={token}
          balance={account.balance}
          total={account.total}
          showTotalBalance={showTotalBalance}
          showBalances={showBalances}
        />
      )}
    </button>
  )
}

const AccountTokenBalance = ({
  token,
  balance,
  total,
  showTotalBalance,
  showBalances,
}: {
  token?: Token | null
  balance?: Balance | undefined
  total?: number
  showTotalBalance?: boolean
  showBalances?: boolean
}) => {
  const currency = useSelectedCurrency()

  if (showTotalBalance && total) {
    return <Fiat amount={total} isBalance noCountUp className="text-sm" />
  }

  if (!showBalances || !balance || !token) return null

  return (
    <div
      className={classNames(
        "space-y-1 whitespace-nowrap text-right text-sm",
        balance.status === "cache" && "animate-pulse",
      )}
    >
      <div>
        <Tokens
          amount={balance.transferable.tokens}
          decimals={token.decimals}
          symbol={token.symbol}
          isBalance
          noCountUp
        />
      </div>
      <div className="text-fg-secondary text-xs">
        <Fiat amount={balance.transferable.fiat(currency)} isBalance noCountUp />
      </div>
    </div>
  )
}
