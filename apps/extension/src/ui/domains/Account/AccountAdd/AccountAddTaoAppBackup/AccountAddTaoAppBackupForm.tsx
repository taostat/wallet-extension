import { FileCheckIcon } from "@taostats-wallet/icons"
import { classNames } from "@taostats-wallet/util"
import { ArrowRight } from "@untitledui/icons/ArrowRight"
import { FilePlus01 } from "@untitledui/icons/FilePlus01"
import { TaoAppBackupAccount, TaoAppSkipReason } from "extension-core"
import { FC, FormEvent, useCallback, useEffect, useMemo, useState } from "react"
import { useDropzone } from "react-dropzone"
import { Trans, useTranslation } from "react-i18next"
import { Button, Checkbox, FormFieldContainer, FormFieldInputText } from "taostats-ui"

import { notify, notifyUpdate } from "@taostats/components/Notifications"
import { shortenAddress } from "@taostats/util/shortenAddress"
import { api } from "@ui/api"

import { BackToAddAccountButton } from "../BackToAddAccountButton"
import { AccountAddPageProps } from "../types"

type BackupAccount = TaoAppBackupAccount & { exists: boolean }

const useSkipReasonLabel = () => {
  const { t } = useTranslation()
  return useCallback(
    (reason: TaoAppSkipReason) =>
      ({
        "ledger": t("Ledger account: connect your Ledger here instead"),
        "multisig": t("Multisig accounts can't be imported yet"),
        "proxy": t("Proxy accounts can't be imported yet"),
        "qr-signer": t("Polkadot Vault account: connect it here instead"),
        "dev": t("Developer account"),
        "hashed": t("Rotating sr25519 and ed25519 accounts can't be imported yet"),
        "unsupported": t("This account's key isn't supported"),
        "mismatch": t("Its key doesn't match its address"),
      })[reason],
    [t],
  )
}

const BackupFileDrop: FC<{ file: File | null; onChange: (file: File | null) => void }> = ({
  file,
  onChange,
}) => {
  const { t } = useTranslation()
  const { getRootProps, getInputProps, isDragAccept } = useDropzone({
    // tao.app names backups .tawb; they hold JSON
    accept: { "application/octet-stream": [".tawb"], "application/json": [".tawb", ".json"] },
    maxFiles: 1,
    onDrop: ([dropped]) => onChange(dropped ?? null),
  })

  return (
    <div
      {...getRootProps()}
      className={classNames(
        "border-primary hover:bg-app-bg flex h-[140px] cursor-pointer flex-col items-center justify-center gap-3 rounded border border-dashed p-4 text-sm",
        isDragAccept && "bg-fg-brand/10",
      )}
    >
      <input {...getInputProps()} />
      {file ? (
        <>
          <FileCheckIcon className="text-fg-brand text-lg" />
          <div className="max-w-full truncate">{file.name}</div>
          <div className="text-fg-disabled text-xs">{t("Replace File")}</div>
        </>
      ) : (
        <>
          <FilePlus01 className="text-lg" />
          <div>
            <Trans t={t}>
              Drop your tao.app backup (.tawb) or{" "}
              <span className="text-fg-brand font-bold">Browse</span>
            </Trans>
          </div>
        </>
      )}
    </div>
  )
}

/**
 * Moves accounts from a tao.app wallet backup: the user picks the file, enters its password and
 * chooses the accounts. Secrets stay in the background; the UI only sees names and addresses.
 */
export const AccountAddTaoAppBackupForm: FC<AccountAddPageProps> = ({ onSuccess }) => {
  const { t } = useTranslation()
  const skipReasonLabel = useSkipReasonLabel()

  const [file, setFile] = useState<File | null>(null)
  const [password, setPassword] = useState("")
  const [backup, setBackup] = useState<string | null>(null)
  const [accounts, setAccounts] = useState<BackupAccount[] | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  // don't keep the backup's password or content once the user leaves
  useEffect(
    () => () => {
      setPassword("")
      setBackup(null)
    },
    [],
  )

  const changeFile = useCallback((next: File | null) => {
    setFile(next)
    setAccounts(null)
    setBackup(null)
    setError(null)
    setHint(null)
    // tao.app can store a password hint in the clear, next to the encrypted vault
    next
      ?.text()
      .then((content) => {
        const { hint } = JSON.parse(content) as { hint?: unknown }
        setHint(typeof hint === "string" && hint.trim() ? hint.trim() : null)
      })
      .catch(() => setHint(null))
  }, [])

  const read = useCallback(
    async (event: FormEvent) => {
      event.preventDefault()
      if (!file || !password) return
      setIsBusy(true)
      setError(null)
      try {
        const content = await file.text()
        const { accounts } = await api.taoAppBackupRead(content, password)
        setBackup(content)
        setAccounts(accounts)
        setSelected(
          new Set(accounts.filter((a) => !a.skipReason && !a.exists).map((account) => account.id)),
        )
      } catch (err) {
        setError((err as Error)?.message ?? "")
      } finally {
        setIsBusy(false)
      }
    },
    [file, password],
  )

  const toggle = useCallback((id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const importAccounts = useCallback(async () => {
    if (!backup || !selected.size) return
    setIsBusy(true)
    const notificationId = notify(
      { type: "processing", title: t("Importing accounts"), subtitle: t("Please wait") },
      { autoClose: false },
    )
    try {
      const imported = await api.taoAppBackupImport(backup, password, [...selected])
      setPassword("")
      setBackup(null)
      notifyUpdate(notificationId, {
        type: "success",
        title: t("Accounts imported"),
        subtitle: t("{{count}} accounts imported from tao.app", { count: imported.length }),
      })
      if (imported[0]) onSuccess(imported[0])
    } catch (err) {
      notifyUpdate(notificationId, {
        type: "error",
        title: t("Error importing accounts"),
        subtitle: (err as Error)?.message ?? "",
      })
    } finally {
      setIsBusy(false)
    }
  }, [backup, password, selected, onSuccess, t])

  const importableCount = useMemo(
    () => accounts?.filter((a) => !a.skipReason && !a.exists).length ?? 0,
    [accounts],
  )

  if (accounts)
    return (
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          {accounts.map((account) => {
            const canImport = !account.skipReason && !account.exists
            return (
              <div
                key={account.id}
                className="bg-secondary flex items-center gap-4 rounded px-4 py-3 text-sm"
              >
                <Checkbox
                  checked={selected.has(account.id)}
                  disabled={!canImport}
                  onChange={() => toggle(account.id)}
                />
                <div className="flex min-w-0 grow flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-fg-primary truncate">{account.name}</span>
                    <span className="text-fg-tertiary text-xs">{account.type}</span>
                  </div>
                  <div className="text-fg-secondary font-mono text-xs">
                    {shortenAddress(account.address, 8, 8)}
                  </div>
                  {account.exists ? (
                    <div className="text-fg-tertiary text-xs">{t("Already in your wallet")}</div>
                  ) : account.skipReason ? (
                    <div className="text-fg-orange text-xs">
                      {skipReasonLabel(account.skipReason)}
                    </div>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
        {!importableCount && (
          <p className="text-fg-secondary text-sm">
            {t("There's nothing in this backup to import.")}
          </p>
        )}
        <p className="text-fg-secondary text-sm">
          {t(
            "Accounts with a recovery phrase keep it here: back it up from Settings once they're imported.",
          )}
        </p>
        <div className="flex w-full items-center justify-between">
          <Button type="button" onClick={() => changeFile(null)}>
            {t("Back")}
          </Button>
          <Button
            icon={ArrowRight}
            type="button"
            primary
            disabled={!selected.size}
            processing={isBusy}
            onClick={importAccounts}
          >
            {t("Import {{count}} accounts", { count: selected.size })}
          </Button>
        </div>
      </div>
    )

  return (
    <form className="flex flex-col gap-8" onSubmit={read}>
      <BackupFileDrop file={file} onChange={changeFile} />
      <FormFieldContainer label={t("Backup password")} error={error}>
        <FormFieldInputText
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={t("Your tao.app password, or the backup password you chose")}
          autoComplete="off"
          data-lpignore
        />
      </FormFieldContainer>
      {hint && (
        <p className="text-fg-secondary -mt-4 text-sm">{t("Password hint: {{hint}}", { hint })}</p>
      )}
      <div className="flex w-full items-center justify-between">
        <BackToAddAccountButton />
        <Button
          icon={ArrowRight}
          type="submit"
          primary
          disabled={!file || !password}
          processing={isBusy}
        >
          {t("Continue")}
        </Button>
      </div>
    </form>
  )
}
