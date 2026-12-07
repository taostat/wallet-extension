import { useQuery } from "@tanstack/react-query"
import { getQuantumCurveProfile, isAddressEqual, QuantumCurve } from "@taostats-wallet/crypto"
import { ArrowRight } from "@untitledui/icons/ArrowRight"
import { parseQuantumRecovery, QuantumRecovery } from "extension-core"
import { FC, FormEvent, useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button, FormFieldContainer, FormFieldInputText, FormFieldTextarea } from "taostats-ui"

import { notify, notifyUpdate } from "@taostats/components/Notifications"
import { api } from "@ui/api"
import { useAcceptedQuantumProfiles } from "@ui/domains/Account/useAcceptedQuantumProfiles"
import { useAccounts } from "@ui/state"

import { BackToAddAccountButton } from "../BackToAddAccountButton"
import { AccountAddPageProps } from "../types"

type ParseResult =
  | { kind: "export"; recovery: QuantumRecovery; curve: QuantumCurve }
  | { kind: "error"; message: string }

/** Only a recovery export: phrases and plain keys have their own import pages */
const parse = (input: string, t: (key: string) => string): ParseResult | null => {
  const text = input.trim()
  if (!text) return null
  if (text.startsWith("0x"))
    return { kind: "error", message: t("That's a hex key: use Import via Private Key instead.") }
  if (!text.startsWith("{"))
    return {
      kind: "error",
      message: t("That looks like a recovery phrase: use Import via Recovery Phrase instead."),
    }
  try {
    const { recovery, curve } = parseQuantumRecovery(text)
    if (!curve) throw new Error()
    return { kind: "export", recovery, curve }
  } catch (err) {
    return { kind: "error", message: (err as Error)?.message || t("Not a recovery export") }
  }
}

/**
 * Imports one quantum-resistant account from a recovery export, the JSON text tao.app's Export
 * seed gives: the account type with its 24-word phrase (and passphrase, if any) or its seed.
 */
export const AccountAddTaoAppRecoveryExportForm: FC<AccountAddPageProps> = ({ onSuccess }) => {
  const { t } = useTranslation()
  const accounts = useAccounts()
  const accepted = useAcceptedQuantumProfiles()

  const [name, setName] = useState("")
  const [input, setInput] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  // don't keep the secret on screen once the user leaves
  useEffect(() => () => setInput(""), [])

  const parsed = useMemo(() => parse(input, t), [input, t])
  const recovery = parsed?.kind === "export" ? parsed : null
  const curve = recovery?.curve
  const isCurveAccepted = !curve || !accepted || accepted.includes(getQuantumCurveProfile(curve)!)

  const { data: address, error: lookupError } = useQuery({
    queryKey: ["quantumRecoveryAddress", recovery?.recovery, curve],
    queryFn: () =>
      api.addressLookup({ type: "quantumRecovery", recovery: recovery!.recovery, curve: curve! }),
    enabled: !!recovery,
    gcTime: 0,
    retry: false,
  })

  const exists = !!address && accounts.some((account) => isAddressEqual(account.address, address))
  const error =
    parsed?.kind === "error"
      ? parsed.message
      : lookupError
        ? (lookupError as Error).message
        : exists
          ? t("Account already exists")
          : null
  const canSubmit = !!name.trim() && !!address && !error && !isSubmitting

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault()
      if (!recovery || !curve || !canSubmit) return
      setIsSubmitting(true)
      const notificationId = notify(
        { type: "processing", title: t("Importing account"), subtitle: t("Please wait") },
        { autoClose: false },
      )
      try {
        const imported = await api.accountAddQuantumRecovery({
          name: name.trim(),
          recovery: recovery.recovery,
          curve,
        })
        // don't keep the secret on screen
        setInput("")
        notifyUpdate(notificationId, {
          type: "success",
          title: t("Account imported"),
          subtitle: name.trim(),
        })
        onSuccess(imported)
      } catch (err) {
        notifyUpdate(notificationId, {
          type: "error",
          title: t("Error importing account"),
          subtitle: (err as Error)?.message ?? "",
        })
      } finally {
        setIsSubmitting(false)
      }
    },
    [recovery, canSubmit, name, curve, onSuccess, t],
  )

  return (
    <form className="flex flex-col gap-8" onSubmit={submit}>
      <FormFieldContainer label={t("Recovery export")} error={input.trim() ? error : null}>
        <FormFieldTextarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={t('Paste the whole export, starting with {"cryptoType": …')}
          rows={5}
          spellCheck={false}
          autoComplete="off"
          className="font-mono"
          data-lpignore
        />
      </FormFieldContainer>

      {curve && !isCurveAccepted && (
        <p className="text-fg-orange text-sm">
          {t("Bittensor is not accepting accounts of this type right now.")}
        </p>
      )}

      <FormFieldContainer label={t("Account name")}>
        <FormFieldInputText
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder={t("Choose a name")}
          autoComplete="off"
          data-lpignore
        />
      </FormFieldContainer>

      {address && !error && (
        <p className="text-fg-secondary break-all font-mono text-xs">{address}</p>
      )}

      <div className="flex w-full items-center justify-between">
        <BackToAddAccountButton />
        <Button
          icon={ArrowRight}
          type="submit"
          primary
          disabled={!canSubmit || !isCurveAccepted}
          processing={isSubmitting}
        >
          {t("Import")}
        </Button>
      </div>
    </form>
  )
}
