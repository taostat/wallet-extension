import { yupResolver } from "@hookform/resolvers/yup"
import { bind } from "@react-rxjs/core"
import { isAddressEqual } from "@taostats-wallet/crypto"
import { classNames } from "@taostats-wallet/util"
import { Account, isAccountBittensorQuantum, isAccountOfType } from "extension-core"
import { FC, useCallback, useEffect, useMemo, useState } from "react"
import { useForm } from "react-hook-form"
import { Trans, useTranslation } from "react-i18next"
import { BehaviorSubject } from "rxjs"
import {
  Button,
  Checkbox,
  FormFieldContainer,
  FormFieldInputText,
  Modal,
  ModalDialog,
} from "taostats-ui"
import * as yup from "yup"

import { CapsLockWarningMessage } from "@taostats/components/CapsLockWarningMessage"
import { PasswordStrength } from "@taostats/components/PasswordStrength"
import { useGlobalOpenClose } from "@taostats/hooks/useGlobalOpenClose"
import downloadJson from "@taostats/util/downloadJson"
import { shortenAddress } from "@taostats/util/shortenAddress"
import { api } from "@ui/api"
import { useAccounts } from "@ui/state"

import { AccountIcon } from "./AccountIcon"
import { AccountTypeIcon } from "./AccountTypeIcon"
import { PasswordUnlock, usePasswordUnlock } from "./PasswordUnlock"

/** The accounts an export file can hold: keys stored in Taostats, in a format the file supports */
export const isAccountExportable = (account: Account | null | undefined): account is Account =>
  isAccountOfType(account, "keypair") &&
  (["sr25519", "ed25519", "ecdsa", "ethereum"].includes(account.curve) ||
    isAccountBittensorQuantum(account))

// the accounts ticked when the modal opens; null ticks every exportable account
const preselected$ = new BehaviorSubject<string[] | null>(null)
const [usePreselected] = bind(preselected$)

/**
 * One export for every case: all accounts (open with no addresses), one account (from its menu)
 * or any selection the user makes in the modal. Every file uses the "export all" format.
 */
export const useExportAccountsModal = () => {
  const { isOpen, open: innerOpen, close } = useGlobalOpenClose("exportAccountsModal")
  const accounts = useAccounts()
  const exportableAccounts = useMemo(() => accounts.filter(isAccountExportable), [accounts])

  const open = useCallback(
    (addresses?: string[]) => {
      preselected$.next(addresses ?? null)
      innerOpen()
    },
    [innerOpen],
  )

  return { isOpen, open, close, exportableAccounts, canExport: !!exportableAccounts.length }
}

export const ExportAccountsModal = () => {
  const { t } = useTranslation()
  const { isOpen, close } = useExportAccountsModal()

  return (
    <Modal containerId="main" isOpen={isOpen} onDismiss={close}>
      <ModalDialog
        title={t("Export accounts as JSON")}
        className="w-[503px] max-w-full overflow-hidden"
        onClose={close}
      >
        <PasswordUnlock
          title={
            <div className="text-fg-secondary mb-4">
              {t("Please confirm your password to export your accounts.")}
            </div>
          }
        >
          <ExportAccountsForm onSuccess={close} />
        </PasswordUnlock>
      </ModalDialog>
    </Modal>
  )
}

const ExportAccountRow: FC<{
  account: Account
  selected: boolean
  onToggle: () => void
}> = ({ account, selected, onToggle }) => (
  <button
    type="button"
    className="bg-app-bg text-fg-primary hover:bg-secondary flex h-14 w-full shrink-0 items-center gap-4 rounded-sm px-4 text-left"
    onClick={onToggle}
  >
    <AccountIcon className="shrink-0 text-xl" address={account.address} />
    <div className="flex grow flex-col gap-0.5 overflow-hidden">
      <div className="flex w-full items-center gap-0.5 overflow-hidden text-sm">
        <div className="truncate">{account.name}</div>
        <AccountTypeIcon account={account} className="text-fg-brand shrink-0" />
      </div>
      <div className="text-fg-secondary text-xs">{shortenAddress(account.address)}</div>
    </div>
    <Checkbox readOnly checked={selected} tabIndex={-1} className="[&>input]:!border-primary" />
  </button>
)

type FormData = {
  newPw: string
  newPwConfirm: string
}

const ExportAccountsForm = ({ onSuccess }: { onSuccess?: () => void }) => {
  const { t } = useTranslation()
  const { password } = usePasswordUnlock()
  const { exportableAccounts } = useExportAccountsModal()
  const preselected = usePreselected()

  const [selected, setSelected] = useState<string[]>(() =>
    exportableAccounts
      .filter(
        (account) =>
          !preselected || preselected.some((address) => isAddressEqual(address, account.address)),
      )
      .map((account) => account.address),
  )

  const toggle = useCallback(
    (address: string) =>
      setSelected((prev) =>
        prev.includes(address) ? prev.filter((a) => a !== address) : [...prev, address],
      ),
    [],
  )
  const selectAll = useCallback(
    () => setSelected(exportableAccounts.map((account) => account.address)),
    [exportableAccounts],
  )
  const selectNone = useCallback(() => setSelected([]), [])

  const selectedAccounts = useMemo(
    () => exportableAccounts.filter((account) => selected.includes(account.address)),
    [exportableAccounts, selected],
  )
  const hasQuantum = useMemo(
    () => selectedAccounts.some(isAccountBittensorQuantum),
    [selectedAccounts],
  )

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
      if (!password || !selectedAccounts.length) return
      try {
        const { exportedJson } = await api.accountExportAll(
          password,
          newPw,
          selectedAccounts.map((account) => account.address),
        )
        downloadJson(
          exportedJson,
          selectedAccounts.length === 1
            ? selectedAccounts[0].name || "taostats"
            : "taostats-accounts",
        )
        onSuccess?.()
      } catch (err) {
        setError("newPwConfirm", { message: (err as Error)?.message ?? "" })
      }
    },
    [password, selectedAccounts, onSuccess, setError],
  )

  useEffect(() => {
    return () => {
      setValue("newPw", "")
      setValue("newPwConfirm", "")
    }
  }, [setValue])

  if (!password) return null

  return (
    <form onSubmit={handleSubmit(submit)}>
      <div
        className={classNames(
          "mt-2 flex items-center px-4 text-sm",
          exportableAccounts.length > 4 && "pr-6",
        )}
      >
        <div className="grow">
          <Trans
            t={t}
            values={{
              selectedCount: selectedAccounts.length.toString(),
              totalCount: exportableAccounts.length.toString(),
            }}
            defaults="Selected accounts <Selected>{{selectedCount}}</Selected><Total>/{{totalCount}}</Total>"
            components={{
              Selected: <span className="text-fg-brand ml-1" />,
              Total: <span className="text-fg-disabled text-xs" />,
            }}
          />
        </div>
        {exportableAccounts.length > 1 && (
          <div className="text-fg-disabled flex items-center gap-2 text-xs">
            <button type="button" className="hover:text-fg-tertiary" onClick={selectNone}>
              {t("Clear")}
            </button>
            <div className="bg-disabled h-3 w-px"></div>
            <button type="button" className="hover:text-fg-tertiary" onClick={selectAll}>
              {t("Select all")}
            </button>
          </div>
        )}
      </div>
      <div
        className={classNames(
          "scrollable scrollable-800 mt-3 flex max-h-[232px] flex-col gap-2 overflow-y-auto",
          exportableAccounts.length > 4 && "pr-2",
        )}
      >
        {exportableAccounts.map((account) => (
          <ExportAccountRow
            key={account.address}
            account={account}
            selected={selected.includes(account.address)}
            onToggle={() => toggle(account.address)}
          />
        ))}
      </div>

      <p className="text-fg-secondary mt-6 text-sm">
        <Trans t={t}>
          Set a password for your JSON export. We strongly suggest using a{" "}
          <span className="text-white">different password</span> from your Taostats wallet password.
          This avoids exposing your Taostats password to other wallets or applications.
        </Trans>
      </p>
      <p className="text-fg-secondary mt-4 text-sm">
        {t(
          "Only accounts whose private keys are stored in Taostats can be exported. Hardware, QR-based, and watch-only accounts are not listed.",
        )}
      </p>
      {hasQuantum && (
        <p className="text-fg-secondary mt-4 text-sm">
          {t(
            "Quantum-resistant accounts are included, but only Taostats can restore them from this file. Other wallets can't import them.",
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
        disabled={!isValid || !selectedAccounts.length}
        processing={isSubmitting}
      >
        {selectedAccounts.length === 1
          ? t("Export 1 account")
          : t("Export {{count}} accounts", { count: selectedAccounts.length })}
      </Button>
    </form>
  )
}
