import { isAddressEqual } from "@taostats-wallet/crypto"
import { HexString } from "@taostats-wallet/util"
import { UserPlus01 } from "@untitledui/icons/UserPlus01"
import { useMemo } from "react"
import { useTranslation } from "react-i18next"
import { PillButton, useOpenClose } from "taostats-ui"

import { useAccountByAddress, useContacts } from "@ui/state"

import { AddToAddressBookDrawer } from "../Drawers/AddToAddressBookDrawer"
import { useSendFunds } from "../useSendFunds"

export const AddContact = ({ tokenGenesisHash }: { tokenGenesisHash?: HexString }) => {
  const { t } = useTranslation()
  const { to, receivingRecipient } = useSendFunds()
  const account = useAccountByAddress(to)
  const contacts = useContacts()
  const addressBookContactDrawer = useOpenClose()

  const canAdd = useMemo(() => {
    // a contact would keep only the account behind a receiving address, and lose its check
    if (account || !to || receivingRecipient) return false
    return !contacts?.find((c) => isAddressEqual(c.address, to))
  }, [account, contacts, to, receivingRecipient])

  if (!canAdd || !to) return null

  return (
    <>
      <PillButton
        onClick={addressBookContactDrawer.open}
        size={"base"}
        className="h-8 !rounded !px-2"
        icon={UserPlus01}
      >
        {t("Add")}
      </PillButton>
      <AddToAddressBookDrawer
        isOpen={addressBookContactDrawer.isOpen}
        close={addressBookContactDrawer.close}
        address={to}
        tokenGenesisHash={tokenGenesisHash}
        asChild={false}
        containerId="main"
      />
    </>
  )
}
