import { yupResolver } from "@hookform/resolvers/yup"
import { isAccountBittensorQuantum } from "@taostats-wallet/keyring"
import { FC, useCallback, useEffect, useMemo } from "react"
import { useForm } from "react-hook-form"
import { Trans, useTranslation } from "react-i18next"
import {
  Button,
  FormFieldContainer,
  FormFieldInputText,
  Modal,
  ModalDialog,
  useOpenClose,
} from "taostats-ui"
import * as yup from "yup"

import { CapsLockWarningMessage } from "@taostats/components/CapsLockWarningMessage"
import { PasswordStrength } from "@taostats/components/PasswordStrength"
import downloadJson from "@taostats/util/downloadJson"
import { api } from "@ui/api"
import { useAccounts } from "@ui/state"

import { PasswordUnlock, usePasswordUnlock } from "./PasswordUnlock"

export const ExportAllAccountsModal: FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose,
}) => {
  const { t } = useTranslation()

  return (
    <Modal containerId="main" isOpen={isOpen} onDismiss={onClose}>
      <ModalDialog
        title={t("Export all accounts as JSON")}
        className="w-[503px] max-w-full overflow-hidden"
        onClose={onClose}
      >
        <PasswordUnlock
          title={
            <div className="text-fg-secondary mb-4">
              {t("Please confirm your password to export your accounts.")}
            </div>
          }
        >
          <ExportAllAccountsForm onSuccess={onClose} />
        </PasswordUnlock>
      </ModalDialog>
    </Modal>
  )
}

type FormData = {
  newPw: string
  newPwConfirm: string
}

const ExportAllAccountsForm = ({ onSuccess }: { onSuccess?: () => void }) => {
  const { t } = useTranslation()
  const { password } = usePasswordUnlock()
  const accounts = useAccounts()
  const hasQuantumAccounts = useMemo(() => accounts.some(isAccountBittensorQuantum), [accounts])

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
        const { exportedJson } = await api.accountExportAll(password, newPw)
        downloadJson(exportedJson, "taostats-accounts")
        onSuccess && onSuccess()
      } catch (err) {
        setError("newPwConfirm", {
          message: (err as Error)?.message ?? "",
        })
      }
    },
    [setError, onSuccess, password],
  )

  useEffect(() => {
    return () => {
      setValue("newPw", "")
      setValue("newPwConfirm", "")
    }
  }, [setValue])

  if (!password) return null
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
        <p className="text-fg-secondary text-sm">
          {t(
            "Please note that only polkadot.js compatible accounts with stored private keys can be exported. Hardware, QR-based, and watch-only accounts will not be exported.",
          )}
        </p>
        {hasQuantumAccounts && (
          <p className="text-fg-secondary mt-4 text-sm">
            {t(
              "Quantum-resistant accounts are included, but only Taostats can restore them from this file. Other wallets will import your other accounts and skip these.",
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

export const useExportAllAccountsModal = () => {
  const accounts = useAccounts()
  const { isOpen: isOpenExportAll, open: openExportAll, close: closeExportAll } = useOpenClose()

  const exportableAccounts = useMemo(
    () =>
      accounts.filter(
        (account) =>
          // export only keypair accounts, others have metadata that are specific to each wallet
          account.type === "keypair" &&
          // only export pjs compatible accounts to be compatible with pjs json format
          ["sr25519", "ed25519", "ecdsa", "ethereum"].includes(account.curve),
      ),
    [accounts],
  )
  // quantum-resistant accounts go in a section of the file only Taostats reads
  const hasQuantumAccounts = useMemo(() => accounts.some(isAccountBittensorQuantum), [accounts])

  return {
    isOpenExportAll,
    openExportAll,
    closeExportAll,
    canExportAll: !!exportableAccounts.length || hasQuantumAccounts,
  }
}
