import { classNames } from "@taostats-wallet/util"
import { Account, getAccountGenesisHash } from "extension-core"
import { FC } from "react"
import { Tooltip, TooltipContent, TooltipTrigger } from "taostats-ui"

import { AccountIcon } from "../Account/AccountIcon"
import { AccountTypeIcon } from "../Account/AccountTypeIcon"
import { Address } from "../Account/Address"

export const ConnectAccountToggleButtonRow: FC<{
  account: Account
  showAddress?: boolean
  checked?: boolean
  /** why the account can't be connected yet */
  disabledReason?: string
  onClick?: () => void
}> = ({ account, checked: isConnected, disabledReason, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={!!disabledReason}
    className={classNames(
      "hover:bg-secondary flex h-12 w-full shrink-0 items-center gap-3 px-3",
      !isConnected && "text-fg-secondary",
      disabledReason && "cursor-not-allowed opacity-50 hover:bg-transparent",
    )}
  >
    <AccountIcon
      className="shrink-0 text-lg"
      address={account.address}
      genesisHash={getAccountGenesisHash(account)}
    />
    <div className="truncate text-left text-sm">
      <Tooltip placement="bottom-start">
        <TooltipTrigger asChild>
          <span>
            {account?.name ?? (
              <Address address={account.address} startCharCount={8} endCharCount={8} noTooltip />
            )}
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <Address
            address={account.address}
            startCharCount={8}
            endCharCount={8}
            noTooltip
            noShorten
          />
        </TooltipContent>
      </Tooltip>
    </div>
    <AccountTypeIcon account={account} className="text-fg-brand" />
    <div className="grow"></div>
    {disabledReason && <span className="text-fg-secondary shrink-0 text-xs">{disabledReason}</span>}
    <div
      className={classNames(
        "mx-1 h-2 w-2 shrink-0 rounded-full",
        isConnected ? "bg-fg-brand" : "bg-tertiary",
      )}
    ></div>
  </button>
)
