import {
  DotNetwork,
  getNetworkGenesisHash,
  isNetworkDot,
} from "@taostats-wallet/chaindata-provider"
import {
  decodeSs58Address,
  isAddressEqual,
  isAddressValid,
  isSs58Address,
} from "@taostats-wallet/crypto"
import { AlertOctagon } from "@untitledui/icons/AlertOctagon"
import { Eye } from "@untitledui/icons/Eye"
import { Home01 } from "@untitledui/icons/Home01"
import { User01 } from "@untitledui/icons/User01"
import {
  isAccountBittensorQuantum,
  isAccountCompatibleWithNetwork,
  isAccountOwned,
  isAddressCompatibleWithNetwork,
  isBittensorNetworkId,
} from "extension-core"
import { useCallback, useMemo, useState } from "react"
import { Trans, useTranslation } from "react-i18next"

import { ScrollContainer } from "@taostats/components/ScrollContainer"
import { SearchInput } from "@taostats/components/SearchInput"
import { shortenAddress } from "@taostats/util/shortenAddress"
import { useSendFundsWizard } from "@ui/apps/popup/pages/SendFunds/context"
import { useAccounts, useNetworkById, useToken } from "@ui/state"

import { useUnregisteredRotatingAddresses } from "../Account/BittensorRegistration/useBittensorRegistration"
import { NetworkLogo } from "../Networks/NetworkLogo"
import { parseReceivingAddress } from "./receivingAddress"
import { SendFundsAccountsList } from "./SendFundsAccountsList"
import { useSendFunds } from "./useSendFunds"

const AddressFormatError = ({ chain }: { chain?: DotNetwork }) => {
  const { t } = useTranslation()
  return (
    <div className="h-min-h-full align-center flex w-full flex-col items-center gap-2 px-6 py-3.5">
      <AlertOctagon className="text-brand-orange text-lg" />
      <span className="text-fg-primary">{t("Address Format Mismatch")}</span>
      <p className="text-fg-secondary mt-2 text-center">
        <Trans
          t={t}
          defaults="The address you've entered is not compatible with the <Chain><ChainLogo />{{chainName}}</Chain> chain. Please enter a compatible address or select a different chain to send on."
          components={{
            Chain: <div className="text-fg-primary inline-flex items-baseline gap-0.5" />,
            ChainLogo: <NetworkLogo className="self-center" networkId={chain?.id} />,
          }}
          values={{ chainName: chain?.name ?? t("Unknown") }}
        />
      </p>
    </div>
  )
}

export const SendFundsRecipientPicker = () => {
  const { t } = useTranslation()
  const { from, to, set, tokenId } = useSendFundsWizard()
  const { setRecipientWarning } = useSendFunds()
  const [search, setSearch] = useState("")
  const token = useToken(tokenId)
  const network = useNetworkById(token?.networkId)

  // includes contacts
  const allAccounts = useAccounts("all")

  // consider only accounts that are compatible with the token's network
  const compatibleRecipients = useMemo(() => {
    if (!network) return []
    return allAccounts.filter(
      (account) =>
        isAccountCompatibleWithNetwork(network, account) &&
        !isAddressEqual(account.address, from ?? ""),
    )
  }, [allAccounts, from, network])

  // resolve search
  const matchingAccounts = useMemo(() => {
    const lowerSearch = search.trim().toLowerCase()
    if (!lowerSearch) return compatibleRecipients

    return compatibleRecipients.filter(
      (account) =>
        account.name?.toLowerCase().includes(lowerSearch) ||
        account.address.toLowerCase().includes(lowerSearch),
    )
  }, [compatibleRecipients, search])

  // an own rotating quantum-resistant account can't receive until it is registered
  const tokenNetworkIds = useMemo(() => (network ? [network.id] : []), [network])
  const unregisteredAddresses = useUnregisteredRotatingAddresses(
    compatibleRecipients,
    tokenNetworkIds,
  )

  // group results by category
  const [ownedAccounts, watchedAccounts, contacts] = useMemo(() => {
    return [
      matchingAccounts
        .filter(isAccountOwned)
        .map((account) =>
          unregisteredAddresses.has(account.address)
            ? { ...account, disabledReason: t("Register on Bittensor first") }
            : account,
        ),
      matchingAccounts.filter((a) => a.type === "watch-only"),
      matchingAccounts.filter((a) => a.type === "contact"),
    ]
  }, [matchingAccounts, unregisteredAddresses, t])

  const newAddress = useMemo<{
    address: string
    name?: string
    ss58FormatError?: boolean
  } | null>(() => {
    if (!search || !network) return null

    // if we have a result in wallet accounts, then address is the one of our accounts
    // => no need to add an entry
    if (matchingAccounts.length) return null

    // an address of our own quantum-resistant account can't receive off Bittensor
    const canReceiveOnNetwork = (address: string) =>
      isAddressValid(address) &&
      isAddressCompatibleWithNetwork(network, address) &&
      !allAccounts.some(
        (account) =>
          isAccountBittensorQuantum(account) &&
          isAddressEqual(account.address, address) &&
          !isAccountCompatibleWithNetwork(network, account),
      )

    if (canReceiveOnNetwork(search)) {
      if (network.platform === "polkadot" && isSs58Address(search)) {
        const [, ss58Format] = decodeSs58Address(search)
        return {
          address: search,
          ss58FormatError: ![42, network.prefix, network.oldPrefix].includes(ss58Format),
        }
      }
      return { address: search }
    }

    return null
  }, [allAccounts, matchingAccounts.length, network, search])

  const handleSelect = useCallback(
    (address: string) => {
      set("to", address, true)
      setRecipientWarning(undefined)
    },
    [set, setRecipientWarning],
  )

  // a `tao_` receiving address: TAO only, on Bittensor
  const receivingRecipient = useMemo(() => {
    if (token?.type !== "substrate-native" || !network || !isBittensorNetworkId(network.id))
      return null
    const recipient = parseReceivingAddress(search.trim())
    if (!recipient) return null
    const known = allAccounts.find((account) => isAddressEqual(account.address, recipient.address))
    return {
      receivingAddress: recipient.receivingAddress,
      account: {
        address: recipient.address,
        name: known?.name ?? shortenAddress(recipient.receivingAddress, 8, 8),
        subtitle: t("Receiving address for {{address}}", {
          address: shortenAddress(recipient.address),
        }),
      },
    }
  }, [token?.type, network, search, allAccounts, t])

  const handleSelectReceivingAddress = useCallback(() => {
    if (receivingRecipient) handleSelect(receivingRecipient.receivingAddress)
  }, [handleSelect, receivingRecipient])

  const handleSubmitSearch = useCallback(() => {
    if (receivingRecipient) return handleSelectReceivingAddress()
    if (newAddress && !newAddress.ss58FormatError) set("to", newAddress.address, true)
  }, [handleSelectReceivingAddress, newAddress, receivingRecipient, set])

  return (
    <div className="flex h-full min-h-full w-full flex-col overflow-hidden">
      <div className="flex min-h-fit w-full items-center gap-4 px-6 pb-4">
        <div className="font-bold">{t("To")}</div>
        <div className="mx-0.5 grow overflow-hidden px-0.5">
          <SearchInput
            onSubmit={handleSubmitSearch}
            // eslint-disable-next-line jsx-a11y/no-autofocus
            autoFocus
            onChange={setSearch}
            placeholder={t("Enter address")}
          />
        </div>
      </div>
      <ScrollContainer className="bg-secondary border-primary scrollable h-full w-full grow overflow-x-hidden border-t">
        {isNetworkDot(network) && newAddress?.ss58FormatError ? (
          <AddressFormatError chain={network ?? undefined} />
        ) : (
          <>
            {receivingRecipient && (
              <SendFundsAccountsList
                allowZeroBalance
                accounts={[receivingRecipient.account]}
                genesisHash={getNetworkGenesisHash(network)}
                selected={to}
                onSelect={handleSelectReceivingAddress}
              />
            )}
            {newAddress && (
              <SendFundsAccountsList
                allowZeroBalance
                accounts={[newAddress]}
                noFormat // preserve user input chain format
                selected={to}
                onSelect={handleSelect}
              />
            )}
            <SendFundsAccountsList
              allowZeroBalance
              accounts={contacts}
              genesisHash={getNetworkGenesisHash(network)}
              selected={to}
              onSelect={handleSelect}
              header={
                <>
                  <User01 className="mr-1 inline align-text-top" />
                  <span>{t("Contacts")}</span>
                </>
              }
            />
            <SendFundsAccountsList
              allowZeroBalance
              accounts={ownedAccounts}
              genesisHash={getNetworkGenesisHash(network)}
              selected={to}
              onSelect={handleSelect}
              header={
                <>
                  <Home01 className="mr-1 inline-block align-text-top" />
                  {t("My Accounts")}
                </>
              }
              showBalances
              tokenId={tokenId}
            />
            <SendFundsAccountsList
              allowZeroBalance
              accounts={watchedAccounts}
              genesisHash={getNetworkGenesisHash(network)}
              selected={to}
              onSelect={handleSelect}
              header={
                <>
                  <Eye className="mr-1 inline-block align-text-top" />
                  {t("Followed only")}
                </>
              }
              showBalances
              tokenId={tokenId}
            />
          </>
        )}
      </ScrollContainer>
    </div>
  )
}
