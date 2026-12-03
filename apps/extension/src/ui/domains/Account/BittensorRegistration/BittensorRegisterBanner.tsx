// Adapted from Talisman Wallet (GPL-3.0)
import { classNames } from "@taostats-wallet/util"
import { Atom01 } from "@untitledui/icons/Atom01"
import { Account } from "extension-core"
import { FC } from "react"
import { useTranslation } from "react-i18next"
import { Button } from "taostats-ui"

import { useBittensorRegisterModal } from "./useBittensorRegisterModal"
import { shouldOfferRegistration, useActiveNetworkRegistrations } from "./useBittensorRegistration"

/** Until a rotating account is registered somewhere, it can't receive funds: offer to register it */
export const BittensorRegisterBanner: FC<{
  account: Account | null | undefined
  className?: string
}> = ({ account, className }) => {
  const { t } = useTranslation()
  const { open } = useBittensorRegisterModal()
  const registrations = useActiveNetworkRegistrations(account)

  if (!account || !shouldOfferRegistration(registrations.map((r) => r.registration))) return null

  return (
    <div
      className={classNames(
        "bg-tertiary text-fg-secondary flex items-center gap-3 rounded p-3 text-sm",
        className,
      )}
    >
      <Atom01 className="text-fg-brand shrink-0 text-lg" />
      <div className="flex grow flex-col gap-1">
        <div className="text-fg-primary">
          {t("Register this account on Bittensor before it can receive funds.")}
        </div>
        <div className="text-xs">
          {t(
            "Another of your accounts pays a one-time deposit. No TAO yet? Receive TAO on another Bittensor account and pay from it.",
          )}
        </div>
      </div>
      <Button small primary className="shrink-0" onClick={() => open({ address: account.address })}>
        {t("Register")}
      </Button>
    </div>
  )
}
