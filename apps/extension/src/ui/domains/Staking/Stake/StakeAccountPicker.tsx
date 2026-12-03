import { Token } from "@taostats-wallet/chaindata-provider"
import { cn } from "@taostats-wallet/util"
import { ChevronLeft } from "@untitledui/icons/ChevronLeft"
import { X } from "@untitledui/icons/X"
import { Account, Address, getAccountGenesisHash } from "extension-core"
import { useCallback, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { IconButton, Modal } from "taostats-ui"

import { ScrollContainer } from "@taostats/components/ScrollContainer"
import { SearchInput } from "@taostats/components/SearchInput"
import { useAccounts, useNetworkById } from "@ui/state"

import { StakeAccountsList } from "./StakeAccountsList"

type StakeAccountPickerProps = {
  account: Account | null
  token: Token | null
  isOpen: boolean
  onBackClick?: () => void
  onCloseClick?: () => void
  onAddressSelected: (address: Address) => void
  containerId: string
  /** only offer the accounts it accepts */
  filter?: (account: Account) => boolean
}

export const StakeAccountPicker = ({
  account,
  token,
  isOpen,
  containerId,
  onAddressSelected,
  onBackClick,
  onCloseClick,
  filter,
}: StakeAccountPickerProps) => {
  const { t } = useTranslation()
  const [search, setSearch] = useState("")

  const chain = useNetworkById(token?.networkId, "polkadot")

  const allAccounts = useAccounts("owned")

  const accounts = useMemo(
    () =>
      allAccounts
        .filter((account) => !search || account.name?.toLowerCase().includes(search))
        .filter(() => {
          if (!token) return false

          return chain && chain?.account !== "secp256k1"
        })
        .filter((account) => {
          const genesisHash = getAccountGenesisHash(account)
          return !genesisHash || genesisHash === chain?.genesisHash
        })
        .filter((account) => !filter || filter(account)),
    [allAccounts, chain, search, token, filter],
  )

  const handleSelect = useCallback(
    (address: string) => {
      onAddressSelected(address)
      onBackClick?.()
    },
    [onBackClick, onAddressSelected],
  )

  return (
    <Modal
      containerId={containerId}
      isOpen={isOpen}
      onDismiss={onBackClick}
      className="relative z-50 size-full"
    >
      <div className="flex size-full flex-grow flex-col bg-black">
        <header className="flex items-center justify-between p-5">
          <IconButton onClick={onBackClick} className={cn(!onBackClick && "invisible")}>
            <ChevronLeft />
          </IconButton>
          <div>{t("Select account")}</div>
          <IconButton onClick={onCloseClick} className={cn(!onCloseClick && "invisible")}>
            <X />
          </IconButton>
        </header>
        <div className="flex grow flex-col">
          <div className="flex min-h-fit w-full items-center gap-4 px-6 pb-4">
            <div className="mx-0.5 grow overflow-hidden px-0.5">
              <SearchInput onChange={setSearch} placeholder={t("Search by name")} />
            </div>
          </div>
          <ScrollContainer className="bg-secondary border-primary scrollable h-full w-full grow overflow-x-hidden border-t">
            <StakeAccountsList
              accounts={accounts}
              genesisHash={chain?.genesisHash}
              selected={account?.address}
              onSelect={handleSelect}
              showBalances
              tokenId={token?.id}
              showIfEmpty
            />
          </ScrollContainer>
        </div>
      </div>
    </Modal>
  )
}
