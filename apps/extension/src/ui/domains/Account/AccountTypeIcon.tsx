import { isRotatingQuantumCurve } from "@taostats-wallet/crypto"
import { PolkadotVaultIcon, SignetIcon, UsbIcon } from "@taostats-wallet/icons"
import { classNames } from "@taostats-wallet/util"
import { Atom01 } from "@untitledui/icons/Atom01"
import { Eye } from "@untitledui/icons/Eye"
import { Link01 } from "@untitledui/icons/Link01"
import { Users01 } from "@untitledui/icons/Users01"
import { Account, getAccountSignetUrl, isAccountBittensorQuantum } from "extension-core"
import { FC, useMemo } from "react"
import { useTranslation } from "react-i18next"
import { Tooltip, TooltipContent, TooltipTrigger } from "taostats-ui"

type AccountTypeIconProps = {
  account?: Account | null
  showLinked?: boolean
  className?: string
}

export const AccountTypeIcon: FC<AccountTypeIconProps> = ({ account, showLinked, className }) => {
  const { t } = useTranslation()

  const [Icon, tooltip] = useMemo(() => {
    if (!account) return [undefined, undefined]
    const { type } = account

    if (isAccountBittensorQuantum(account))
      return [
        Atom01,
        isRotatingQuantumCurve(account.curve)
          ? t("Quantum-resistant account, rotating keys (Bittensor only)")
          : t("Quantum-resistant account (Bittensor only)"),
      ]

    if (!!showLinked && type === "keypair") return [Link01, t("Local account")]
    if (["ledger-ethereum", "ledger-polkadot", "ledger-solana"].includes(type))
      return [UsbIcon, t("Ledger account")]
    if (type === "polkadot-vault") return [PolkadotVaultIcon, t("Polkadot Vault account")]
    if (type === "watch-only") return [Eye, t("Watched account")]
    if (type === "contact") return [Users01, t("Contact")]
    if (type === "signet") {
      const signetUrl = getAccountSignetUrl(account)
      return [SignetIcon, t(`Signet Vault${signetUrl !== undefined ? `: ${signetUrl}` : ""}`)]
    }

    return [undefined, undefined]
  }, [account, showLinked, t])

  if (!origin || !Icon) return null

  // wrap icon with a span as tooltip trigger needs a ref to it's children
  return (
    <Tooltip>
      <TooltipTrigger asChild className="flex flex-col justify-center">
        <span>
          <Icon className={classNames(className)} />
        </span>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  )
}
