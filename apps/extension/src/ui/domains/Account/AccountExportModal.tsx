import { yupResolver } from "@hookform/resolvers/yup"
import { bind } from "@react-rxjs/core"
import { Copy01 } from "@untitledui/icons/Copy01"
import {
  Account,
  isAccountBittensorQuantum,
  isAccountOfType,
  isAccountPlatformPolkadot,
} from "extension-core"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { Trans, useTranslation } from "react-i18next"
import { BehaviorSubject } from "rxjs"
import { Button, FormFieldContainer, FormFieldInputText, Modal, ModalDialog } from "taostats-ui"
import * as yup from "yup"

import { CapsLockWarningMessage } from "@taostats/components/CapsLockWarningMessage"
import { notify } from "@taostats/components/Notifications"
import { PasswordStrength } from "@taostats/components/PasswordStrength"
import { useGlobalOpenClose } from "@taostats/hooks/useGlobalOpenClose"
import downloadJson from "@taostats/util/downloadJson"
import { api } from "@ui/api"

import { usePortfolioNavigation } from "../Portfolio/usePortfolioNavigation"
import { PasswordUnlock, usePasswordUnlock } from "./PasswordUnlock"

const localAccount$ = new BehaviorSubject<Account | null>(null)

const setLocalAccount = (account: Account | null) => {
  localAccount$.next(account)
}

const [useLocalAccount] = bind(localAccount$)

export const useAccountExportModal = () => {
  const { isOpen, open: innerOpen, close } = useGlobalOpenClose("accountExportModal")

  const { selectedAccount } = usePortfolioNavigation()
  const account = useLocalAccount() ?? selectedAccount

  const open = useCallback(
    (account?: Account) => {
      setLocalAccount(account ?? null)
      innerOpen()
    },
    [innerOpen],
  )

  const canExportAccountFunc = (account?: Account | null) =>
    isAccountOfType(account, "keypair") && isAccountPlatformPolkadot(account)

  const canExportAccount = useMemo(() => canExportAccountFunc(account), [account])

  const exportAccount = useCallback(
    async (password: string, newPw: string) => {
      if (!account) return
      // quantum-resistant keys don't fit a pjs account file: export the "export all" format instead
      if (isAccountBittensorQuantum(account)) {
        const { exportedJson } = await api.accountExportQuantumJson(
          account.address,
          password,
          newPw,
        )
        downloadJson(exportedJson, account.name || "taostats")
        return
      }
      const { exportedJson } = await api.accountExport(account.address, password, newPw)
      downloadJson(exportedJson, `${exportedJson.meta?.name || "taostats"}`)
    },
    [account],
  )

  return { account, canExportAccountFunc, canExportAccount, exportAccount, isOpen, open, close }
}

type FormData = {
  newPw: string
  newPwConfirm: string
}

const ExportAccountForm = ({ onSuccess }: { onSuccess?: () => void }) => {
  const { t } = useTranslation()
  const { account, canExportAccount, exportAccount } = useAccountExportModal()
  const isQuantum = isAccountBittensorQuantum(account)
  const { password } = usePasswordUnlock()

  const schema = useMemo(
    () =>
      yup
        .object({
          newPw: yup
            .string()
            .required(" ")
            .min(6, t("Password must be at least 6 characters long")),
          newPwConfirm: yup
            .string()
            .required(" ")
            .oneOf([yup.ref("newPw")], t("Passwords must match!")),
        })
        .required(),
    [t],
  )

  const {
    register,
    handleSubmit,
    formState: { errors, isValid, isSubmitting },
    watch,
    setError,
    setValue,
  } = useForm<FormData>({
    mode: "onChange",
    resolver: yupResolver(schema),
  })

  const newPwWatch = watch("newPw")

  const submit = useCallback(
    async ({ newPw }: FormData) => {
      if (!password) return
      try {
        await exportAccount(password, newPw)
        onSuccess && onSuccess()
      } catch (err) {
        setError("newPwConfirm", {
          message: (err as Error)?.message ?? "",
        })
      }
    },
    [exportAccount, setError, onSuccess, password],
  )

  useEffect(() => {
    return () => {
      setValue("newPw", "")
      setValue("newPwConfirm", "")
    }
  }, [setValue])

  if (!canExportAccount || !password) return null
  return (
    <div>
      <form onSubmit={handleSubmit(submit)}>
        <p className="text-fg-secondary my-4 text-sm">
          <Trans t={t}>
            Set a password for your JSON export. We strongly suggest using a{" "}
            <span className="text-white">different password</span> from your Taostats wallet
            password. This avoids exposing your Taostats password to other wallets or applications.
          </Trans>
        </p>
        {isQuantum && (
          <p className="text-fg-secondary text-sm">
            {t(
              "Restore it with Import via JSON in Taostats, which brings back the account's name too. Other wallets can't read this file.",
            )}
          </p>
        )}

        <div className="mt-6">
          <div className="mb-3 flex h-[1.2em] items-center justify-between text-sm">
            <div className="text-fg-disabled">
              {t("Password strength:")} <PasswordStrength password={newPwWatch} />
            </div>
            <div>
              <CapsLockWarningMessage />
            </div>
          </div>
          <FormFieldContainer error={errors.newPw?.message}>
            <FormFieldInputText
              {...register("newPw")}
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
              placeholder={t("Enter New Password")}
              spellCheck={false}
              autoComplete="new-password"
              data-lpignore
              type="password"
              tabIndex={0}
            />
          </FormFieldContainer>
          <FormFieldContainer error={errors.newPwConfirm?.message}>
            <FormFieldInputText
              {...register("newPwConfirm")}
              placeholder={t("Confirm New Password")}
              spellCheck={false}
              autoComplete="off"
              data-lpignore
              type="password"
              tabIndex={0}
            />
          </FormFieldContainer>
        </div>
        <Button
          className="mt-6"
          type="submit"
          primary
          fullWidth
          disabled={!isValid}
          processing={isSubmitting}
        >
          {t("Export")}
        </Button>
      </form>
    </div>
  )
}

/**
 * The plain-text alternative to a quantum-resistant account's JSON file: its recovery export (the
 * account type with its recovery phrase or seed), which tao.app also reads.
 */
const ExportQuantumRecovery = ({ account }: { account: Account }) => {
  const { t } = useTranslation()
  const { password } = usePasswordUnlock()
  const [exported, setExported] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!password) return
    let cancelled = false
    api
      .accountExportQuantumRecovery(account.address, password)
      .then(({ exported }) => !cancelled && setExported(exported))
      .catch((err) => !cancelled && setError((err as Error)?.message ?? ""))
    return () => {
      cancelled = true
      // don't keep the secret in memory once the modal closes
      setExported(null)
    }
  }, [account.address, password])

  const copy = useCallback(async () => {
    if (!exported) return
    try {
      await navigator.clipboard.writeText(exported)
      // the secret stays out of the notification
      notify({ type: "success", title: t("Copied to clipboard") })
    } catch {
      notify({ type: "error", title: t("Copy failed") })
    }
  }, [exported, t])

  if (error) return <p className="text-fg-error text-sm">{error}</p>
  if (!exported) return null

  return (
    <div className="flex flex-col gap-6">
      <p className="text-fg-secondary text-sm">
        {t(
          "This is not encrypted: anyone who sees it controls the account. Only use it to move the account to a wallet that can't read Taostats files, such as tao.app, and keep it offline. In Taostats, paste it into Import Quantum-Resistant Account from Text.",
        )}
      </p>
      <pre className="bg-secondary text-fg-primary max-h-80 select-all overflow-auto whitespace-pre-wrap break-all rounded p-4 font-mono text-xs">
        {exported}
      </pre>
      <Button primary fullWidth iconLeft={Copy01} onClick={copy}>
        {t("Copy to clipboard")}
      </Button>
    </div>
  )
}

export const AccountExportModal = () => {
  const { t } = useTranslation()
  const { account, isOpen, close } = useAccountExportModal()
  const isQuantum = isAccountBittensorQuantum(account)
  const [showPlainText, setShowPlainText] = useState(false)

  // always start from the encrypted file
  useEffect(() => {
    if (!isOpen) setShowPlainText(false)
  }, [isOpen])

  return (
    <Modal containerId="main" isOpen={isOpen} onDismiss={close}>
      <ModalDialog
        title={
          isQuantum && showPlainText ? t("Plain-text recovery export") : t("Export account JSON")
        }
        className="w-[503px]"
        onClose={close}
      >
        <PasswordUnlock
          title={
            <div className="text-fg-secondary mb-4">
              {t("Please confirm your password to export your account.")}
            </div>
          }
        >
          {isQuantum && account ? (
            showPlainText ? (
              <ExportQuantumRecovery account={account} />
            ) : (
              <>
                <ExportAccountForm onSuccess={close} />
                <button
                  type="button"
                  className="text-fg-tertiary hover:text-fg-secondary mt-6 w-full text-center text-xs"
                  onClick={() => setShowPlainText(true)}
                >
                  {t("Moving to tao.app or another wallet? Show a plain-text recovery export")}
                </button>
              </>
            )
          ) : (
            <ExportAccountForm onSuccess={close} />
          )}
        </PasswordUnlock>
      </ModalDialog>
    </Modal>
  )
}
