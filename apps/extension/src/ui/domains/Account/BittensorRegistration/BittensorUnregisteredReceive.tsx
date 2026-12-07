// Adapted from Talisman Wallet (GPL-3.0)
import { encodeMlDsaReceivingAddress, hex } from "@taostats-wallet/crypto"
import { Copy01 } from "@untitledui/icons/Copy01"
import { Account, isAccountBittensorQuantumRotating } from "extension-core"
import { FC, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Button, useOpenClose } from "taostats-ui"

import { useNetworkById } from "@ui/state"
import { copyAddress } from "@ui/util/copyAddress"

import type { BittensorRegistration } from "./useBittensorRegistration"
import { useBittensorRegisterModal } from "./useBittensorRegisterModal"

const ReceivingAddress: FC<{ descriptor: `0x${string}` }> = ({ descriptor }) => {
  const { t } = useTranslation()
  const receivingAddress = useMemo(
    () => encodeMlDsaReceivingAddress(hex.decode(descriptor.slice(2))),
    [descriptor],
  )

  return (
    <div className="bg-tertiary text-fg-secondary flex w-full flex-col gap-2 rounded p-3 text-xs">
      <p>
        {t(
          "Share it only with the person who will register this account. Their wallet must support quantum-resistant accounts, and it pays the deposit when it sends the first funds.",
        )}
      </p>
      <div className="text-fg-primary break-all font-mono">{receivingAddress}</div>
      <Button small icon={Copy01} onClick={() => copyAddress(receivingAddress)}>
        {t("Copy receiving address")}
      </Button>
    </div>
  )
}

/** In place of Receive while a rotating account isn't registered: nobody gets an address that can't receive yet */
export const BittensorUnregisteredReceive: FC<{
  account: Account
  networkId: string
  registration: BittensorRegistration
  onRegister: () => void
}> = ({ account, networkId, registration, onRegister }) => {
  const { t } = useTranslation()
  const network = useNetworkById(networkId)
  const { open } = useBittensorRegisterModal()
  const receivingAddress = useOpenClose()

  if (!isAccountBittensorQuantumRotating(account)) return null

  if (registration === "unknown")
    return (
      <div className="text-fg-secondary flex w-full grow items-center justify-center">
        {t("Checking registration…")}
      </div>
    )

  return (
    <div className="text-fg-secondary flex w-full grow flex-col items-center justify-center gap-4 text-center text-sm">
      <p className="text-fg-primary">
        {t("Register this account on {{network}} before it can receive funds.", {
          network: network?.name ?? "Bittensor",
        })}
      </p>
      <p>
        {t(
          "Another of your accounts pays a one-time deposit. No TAO yet? Receive TAO on another Bittensor account and pay from it.",
        )}
      </p>
      <Button
        fullWidth
        primary
        onClick={() => {
          onRegister()
          open({ address: account.address, networkId })
        }}
      >
        {t("Register")}
      </Button>
      {receivingAddress.isOpen ? (
        <ReceivingAddress descriptor={account.mlDsaDescriptor} />
      ) : (
        <button
          type="button"
          className="text-fg-secondary hover:text-fg-primary text-xs underline"
          onClick={receivingAddress.open}
        >
          {t("Ask someone else to register this account")}
        </button>
      )}
    </div>
  )
}
