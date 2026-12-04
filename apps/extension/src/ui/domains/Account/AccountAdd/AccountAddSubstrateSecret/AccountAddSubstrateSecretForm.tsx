import { useQuery } from "@tanstack/react-query"
import { isAddressEqual } from "@taostats-wallet/crypto"
import { ArrowRight } from "@untitledui/icons/ArrowRight"
import { SubstrateSecretCurve } from "extension-core"
import { FC, FormEvent, useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"
import { Button, Checkbox, FormFieldContainer, FormFieldInputText } from "taostats-ui"

import { notify, notifyUpdate } from "@taostats/components/Notifications"
import { api } from "@ui/api"
import { useAccounts } from "@ui/state"

import { BackToAddAccountButton } from "../BackToAddAccountButton"
import { AccountAddPageProps } from "../types"

const isHexSecret = (input: string) => /^0x([0-9a-f]{64}|[0-9a-f]{128})$/i.test(input.trim())

/**
 * Imports an sr25519 or ed25519 account from its raw key: a 32-byte hex seed, as tao.app's
 * "Export seed" gives for an account imported without a phrase, or a 64-byte sr25519 secret key.
 */
export const AccountAddSubstrateSecretForm: FC<AccountAddPageProps> = ({ onSuccess }) => {
  const { t } = useTranslation()
  const accounts = useAccounts()

  const [name, setName] = useState("")
  const [secret, setSecret] = useState("")
  const [ed25519, setEd25519] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // don't keep the key on screen once the user leaves
  useEffect(() => () => setSecret(""), [])

  const curve: SubstrateSecretCurve = ed25519 ? "ed25519" : "sr25519"
  const trimmed = secret.trim()
  const isHex = isHexSecret(trimmed)

  const { data: address, error: lookupError } = useQuery({
    queryKey: ["substrateSecretAddress", trimmed, curve],
    queryFn: () => api.addressLookup({ type: "substrateSecret", secret: trimmed, curve }),
    enabled: isHex,
    gcTime: 0,
    retry: false,
  })

  const exists = !!address && accounts.some((account) => isAddressEqual(account.address, address))
  const error = !trimmed
    ? null
    : !isHex
      ? t("Enter a 32-byte hex seed (0x…), or a 64-byte sr25519 secret key")
      : lookupError
        ? (lookupError as Error).message
        : exists
          ? t("Account already exists")
          : null
  const canSubmit = !!name.trim() && !!address && !error && !isSubmitting

  const submit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault()
      if (!canSubmit) return
      setIsSubmitting(true)
      const notificationId = notify(
        { type: "processing", title: t("Importing account"), subtitle: t("Please wait") },
        { autoClose: false },
      )
      try {
        const imported = await api.accountAddSubstrateSecret({
          name: name.trim(),
          secret: trimmed,
          curve,
        })
        setSecret("")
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
    [canSubmit, name, trimmed, curve, onSuccess, t],
  )

  return (
    <form className="flex flex-col gap-8" onSubmit={submit}>
      <FormFieldContainer label={t("Private key")} error={error}>
        <FormFieldInputText
          type="password"
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          placeholder={t("0x…")}
          spellCheck={false}
          autoComplete="off"
          className="font-mono"
          data-lpignore
        />
      </FormFieldContainer>

      <div className="flex flex-col gap-1">
        <Checkbox
          checked={ed25519}
          onChange={(event) => setEd25519(event.target.checked)}
          className="text-fg-secondary hover:text-fg-secondary text-sm"
        >
          {t("ed25519 account")}
        </Checkbox>
        <p className="text-fg-secondary text-xs">
          {t(
            "Most Bittensor accounts are sr25519. The same seed gives a different address for each key type: check the address below.",
          )}
        </p>
      </div>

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
          disabled={!canSubmit}
          processing={isSubmitting}
        >
          {t("Import")}
        </Button>
      </div>
    </form>
  )
}
