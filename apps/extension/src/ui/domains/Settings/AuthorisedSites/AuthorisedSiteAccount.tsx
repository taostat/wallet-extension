import { getAccountGenesisHash } from "extension-core"
import { ChangeEventHandler, FC, useCallback } from "react"
import { Toggle } from "taostats-ui"

import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import { AccountTypeIcon } from "@ui/domains/Account/AccountTypeIcon"
import { Address } from "@ui/domains/Account/Address"
import { useAccountByAddress } from "@ui/state"

export const AuthorisedSiteAccount: FC<{
  address: string
  isConnected: boolean
  /** why the account can't be connected yet */
  disabledReason?: string
  onChange: (val: boolean) => void
}> = ({ address, isConnected, disabledReason, onChange }) => {
  const account = useAccountByAddress(address)

  const handleChange: ChangeEventHandler<HTMLInputElement> = useCallback(
    (e) => {
      onChange(e.target.checked)
    },
    [onChange],
  )

  if (!account) return null

  return (
    <div className="flex h-10 w-full items-center gap-2">
      <div className="flex h-10 grow items-center gap-2 overflow-x-hidden">
        <AccountIcon
          className="text-lg"
          address={account.address}
          genesisHash={getAccountGenesisHash(account)}
        />
        <div className="text-fg-secondary truncate text-base">
          {account.name ?? <Address address={account.address} />}
        </div>
        <AccountTypeIcon account={account} className="text-fg-brand text-md" />
      </div>
      {disabledReason && (
        <span className="text-fg-secondary shrink-0 text-xs">{disabledReason}</span>
      )}
      <Toggle checked={isConnected} disabled={!!disabledReason} onChange={handleChange} />
    </div>
  )
}
