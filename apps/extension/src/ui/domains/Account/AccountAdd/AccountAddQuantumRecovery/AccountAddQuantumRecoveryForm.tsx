import { useQuery } from "@tanstack/react-query"
import { getQuantumCurveProfile, isAddressEqual } from "@taostats-wallet/crypto"
import { ArrowRight } from "@untitledui/icons/ArrowRight"
import { ParsedQuantumRecovery, parseQuantumRecovery } from "extension-core"
import { FC, FormEvent, useCallback, useMemo, useState } from "react"
import { Trans, useTranslation } from "react-i18next"
import { Link } from "react-router-dom"
import { Button, FormFieldContainer, FormFieldInputText, FormFieldTextarea } from "taostats-ui"

import { notify, notifyUpdate } from "@taostats/components/Notifications"
import { api } from "@ui/api"
import {
  DEFAULT_QUANTUM_RESISTANT_CURVE,
  QuantumResistantCurve,
  QuantumResistantKeyTypeSelector,
} from "@ui/domains/Account/QuantumResistantKeyTypeSelector"
import { useAcceptedQuantumProfiles } from "@ui/domains/Account/useAcceptedQuantumProfiles"
import { useAccounts } from "@ui/state"

import { BackToAddAccountButton } from "../BackToAddAccountButton"
import { AccountAddPageProps } from "../types"

const parse = (input: string): ParsedQuantumRecovery | Error | null => {
  if (!input.trim()) return null
  try {
    return parseQuantumRecovery(input)
  } catch (err) {
    return err as Error
  }
}

/**
 * Imports a quantum-resistant account from the 32-byte seed subtensor derives its keys from, or
 * from a recovery export (tao.app's Export seed, or ours), which also names the account type.
 */
export const AccountAddQuantumRecoveryForm: FC<AccountAddPageProps> = ({ onSuccess }) => {
  const { t } = useTranslation()
  const accounts = useAccounts()
  const accepted = useAcceptedQuantumProfiles()

  const [name, setName] = useState("")
  const [input, setInput] = useState("")
  const [chosenCurve, setChosenCurve] = useState<QuantumResistantCurve>(
    DEFAULT_QUANTUM_RESISTANT_CURVE,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)

  const parsed = useMemo(() => parse(input), [input])
  const recovery = parsed instanceof Error ? null : parsed
  // a recovery export names its account type
  const curve = recovery?.curve ?? chosenCurve
  const isCurveAccepted = !accepted || accepted.includes(getQuantumCurveProfile(curve)!)

  const { data: address, error: lookupError } = useQuery({
    queryKey: ["quantumRecoveryAddress", recovery?.recovery, curve],
    queryFn: () =>
      api.addressLookup({ type: "quantumRecovery", recovery: recovery!.recovery, curve }),
    enabled: !!recovery,
    gcTime: 0,
    retry: false,
  })

  const exists = !!address && accounts.some((account) => isAddressEqual(account.address, address))
  const error =
    parsed instanceof Error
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
      if (!recovery || !canSubmit) return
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
      <p className="text-fg-secondary -mb-4 text-sm">
        <Trans t={t}>
          Moving several accounts from tao.app?{" "}
          <Link to="/accounts/add/tao-app" className="text-fg-brand hover:underline">
            Import its backup file
          </Link>{" "}
          to bring them all at once.
        </Trans>
      </p>
      <FormFieldContainer
        label={t("Recovery phrase, seed or recovery export")}
        error={input.trim() ? error : null}
      >
        <FormFieldTextarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={t(
            "A 24-word recovery phrase, a 32-byte hex seed (0x…), or a recovery export from tao.app",
          )}
          rows={5}
          spellCheck={false}
          autoComplete="off"
          className="font-mono"
          data-lpignore
        />
      </FormFieldContainer>

      {recovery?.curve ? (
        <p className="text-fg-secondary text-sm">
          {t("The recovery export sets the account type.")}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <QuantumResistantKeyTypeSelector
            value={chosenCurve}
            onChange={setChosenCurve}
            accepted={accepted}
          />
          <p className="text-fg-secondary text-xs">
            {t(
              "Choose the type the account was created with: the same seed gives a different address for each type.",
            )}
          </p>
        </div>
      )}
      {recovery?.curve && !isCurveAccepted && (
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
