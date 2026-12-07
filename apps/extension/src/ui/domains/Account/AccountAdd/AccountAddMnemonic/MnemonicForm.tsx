import { yupResolver } from "@hookform/resolvers/yup"
import {
  AccountPlatform,
  isAddressEqual,
  isQuantumCurve,
  KeypairCurve,
} from "@taostats-wallet/crypto"
import { classNames, isTruthy } from "@taostats-wallet/util"
import {
  getDefaultCurveForAccountPlatform,
  getDerivationPathForCurve,
  SUPPORTED_ACCOUNT_PLATFORMS,
} from "extension-core"
import { DEBUG } from "extension-shared"
import { FC, useCallback, useEffect, useMemo, useState } from "react"
import { useForm, UseFormSetValue } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useNavigate } from "react-router-dom"
import {
  Button,
  Checkbox,
  FormFieldContainer,
  FormFieldInputText,
  FormFieldTextarea,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "taostats-ui"
import * as yup from "yup"

import { HeaderBlock } from "@taostats/components/HeaderBlock"
import { notify, notifyUpdate } from "@taostats/components/Notifications"
import { Spacer } from "@taostats/components/Spacer"
import { api } from "@ui/api"
import { AccountIcon } from "@ui/domains/Account/AccountIcon"
import {
  DEFAULT_QUANTUM_RESISTANT_CURVE,
  QuantumResistantCurve,
  QuantumResistantKeyTypeSelector,
} from "@ui/domains/Account/QuantumResistantKeyTypeSelector"
import { useAcceptedQuantumProfiles } from "@ui/domains/Account/useAcceptedQuantumProfiles"
import { useAccounts } from "@ui/state"

import { BackToAddAccountButton } from "../BackToAddAccountButton"
import { AccountAddDerivationMode, useAccountAddMnemonic } from "./context"
import { DerivationModeDropdown } from "./DerivationModeDropdown"

const cleanupMnemonic = (input = "") =>
  input
    .trim()
    .toLowerCase()
    .split(/[\s\r\n]+/g) //split on whitespace or carriage return
    .filter(isTruthy) //remove empty strings
    .join(" ")

const countWords = (mnemonic = "") => cleanupMnemonic(mnemonic).split(" ").filter(isTruthy).length

// Bittensor quantum-resistant account (ML-DSA or Falcon): one per 24-word phrase and type, no
// derivation path. Otherwise sr25519, or ed25519 for accounts other wallets made with it.
const getCurve = (
  platform: AccountPlatform,
  quantumResistant: boolean | undefined,
  quantumResistantCurve: QuantumResistantCurve | undefined,
  ed25519?: boolean,
): KeypairCurve =>
  quantumResistant
    ? (quantumResistantCurve ?? DEFAULT_QUANTUM_RESISTANT_CURVE)
    : ed25519 && platform === "polkadot"
      ? "ed25519"
      : getDefaultCurveForAccountPlatform(platform)

type FormData = {
  name: string
  platform: AccountPlatform
  quantumResistant: boolean
  quantumResistantCurve: QuantumResistantCurve
  ed25519: boolean
  mnemonic: string
  mode: AccountAddDerivationMode
  derivationPath: string
}

export const AccountAddMnemonicForm = () => {
  const { t } = useTranslation()
  const acceptedQuantumProfiles = useAcceptedQuantumProfiles()

  const { data, updateData, onSuccess } = useAccountAddMnemonic()
  const navigate = useNavigate()

  const allAccounts = useAccounts()
  const accountAddresses = useMemo(() => allAccounts.map((a) => a.address), [allAccounts])

  const schema = useMemo(
    () =>
      yup
        .object({
          name: yup.string().trim().required(" "),
          platform: yup.mixed<AccountPlatform>().oneOf(SUPPORTED_ACCOUNT_PLATFORMS).defined(),
          quantumResistant: yup.boolean().defined(),
          quantumResistantCurve: yup
            .mixed<QuantumResistantCurve>()
            .test((curve) => !!curve && isQuantumCurve(curve))
            .defined(),
          ed25519: yup.boolean().defined(),
          mode: yup
            .mixed<AccountAddDerivationMode>((v): v is AccountAddDerivationMode =>
              ["first", "custom", "multi"].includes(v),
            )
            .defined(),
          derivationPath: yup.string().defined().trim(),
          mnemonic: yup
            .string()
            .trim()
            .required(" ")
            .transform(cleanupMnemonic)
            .test("is-valid-mnemonic", t("Invalid recovery phrase"), async (val) =>
              api.validateMnemonic(val as string),
            ),
        })
        .required()
        .test("account-exists", t("Account exists"), async (val, ctx) => {
          const {
            mnemonic,
            platform,
            quantumResistant,
            quantumResistantCurve,
            ed25519,
            derivationPath,
            mode,
          } = val as FormData
          if (!platform || !mnemonic) return false
          if (mode === "multi") return true

          if (quantumResistant && countWords(mnemonic) !== 24)
            return ctx.createError({
              path: "mnemonic",
              message: t("Quantum-resistant accounts need a 24-word recovery phrase"),
            })

          const curve = getCurve(platform, quantumResistant, quantumResistantCurve, ed25519)
          if (!curve) return false

          let address: string
          try {
            address = await api.addressLookup({ type: "mnemonic", mnemonic, curve, derivationPath })
          } catch (err) {
            return ctx.createError({
              path: "derivationPath",
              message: t("Invalid derivation path"),
            })
          }

          if (accountAddresses.some((a) => isAddressEqual(a, address))) {
            return ctx.createError({
              path: mode === "custom" ? "derivationPath" : "mnemonic",
              message: t("Account already exists"),
            })
          }

          return true
        }),
    [accountAddresses, t],
  )

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isValid, isSubmitting },
  } = useForm<FormData>({
    defaultValues: {
      quantumResistant: false,
      quantumResistantCurve: DEFAULT_QUANTUM_RESISTANT_CURVE,
      ed25519: data.curve === "ed25519",
      ...data,
    } as FormData,
    mode: "onChange",
    resolver: yupResolver(schema),
  })

  const {
    platform,
    quantumResistant,
    quantumResistantCurve,
    ed25519,
    mnemonic,
    mode,
    derivationPath,
  } = watch()
  const curve = useMemo(
    () => (platform ? getCurve(platform, quantumResistant, quantumResistantCurve, ed25519) : null),
    [platform, quantumResistant, quantumResistantCurve, ed25519],
  )

  const words = useMemo(() => countWords(mnemonic), [mnemonic])

  const [targetAddress, setTargetAddress] = useState<string>()

  useEffect(() => {
    const refreshTargetAddress = async () => {
      try {
        if (!curve) return setTargetAddress(undefined)

        setTargetAddress(
          await api.addressLookup({
            type: "mnemonic",
            mnemonic: cleanupMnemonic(mnemonic),
            derivationPath,
            curve,
          }),
        )
      } catch (err) {
        setTargetAddress(undefined)
      }
    }

    refreshTargetAddress()
  }, [derivationPath, isValid, mnemonic, curve])

  const submit = useCallback(
    async ({
      platform,
      quantumResistant,
      quantumResistantCurve,
      ed25519,
      name,
      mnemonic,
      mode,
      derivationPath,
    }: FormData) => {
      const curve = getCurve(platform, quantumResistant, quantumResistantCurve, ed25519)
      if (!curve) return

      updateData({ name, mnemonic, mode, derivationPath, curve })

      if (mode === "multi") navigate("multiple")
      else {
        const notificationId = notify(
          {
            type: "processing",
            title: t("Importing account"),
            subtitle: t("Please wait"),
          },
          { autoClose: false },
        )
        try {
          const [address] = await api.accountAddDerive([
            {
              type: "new-mnemonic",
              mnemonic,
              mnemonicName: `${name} Recovery Phrase`,
              confirmed: true,
              curve,
              derivationPath,
              name,
            },
          ])

          onSuccess(address)
          notifyUpdate(notificationId, {
            type: "success",
            title: t("Account imported"),
            subtitle: name,
          })
        } catch (err) {
          notifyUpdate(notificationId, {
            type: "error",
            title: t("Error importing account"),
            subtitle: (err as Error)?.message ?? "",
          })
        }
      }
    },
    [updateData, navigate, t, onSuccess],
  )

  const handleModeChange = useCallback(
    (mode: AccountAddDerivationMode) => {
      setValue("mode", mode, { shouldValidate: true })
      if (mode === "first")
        setValue(
          "derivationPath",
          getDerivationPathForCurve(getDefaultCurveForAccountPlatform(platform)),
          {
            shouldValidate: true,
          },
        )
    },
    [setValue, platform],
  )

  const handleQuantumResistantChange = useCallback(
    (checked: boolean) => {
      setValue("quantumResistant", checked, { shouldValidate: true })
      // one account per phrase, at no derivation path
      setValue("mode", "first", { shouldValidate: true })
      setValue(
        "derivationPath",
        getDerivationPathForCurve(getCurve(platform, checked, undefined)),
        {
          shouldValidate: true,
        },
      )
    },
    [setValue, platform],
  )

  useEffect(() => {
    return () => {
      setValue("mnemonic", "")
    }
  }, [setValue])

  return (
    <div className="flex w-full flex-col gap-4">
      <HeaderBlock
        title={t("Import via Recovery Phrase")}
        text={t("Import your Bittensor account")}
      />

      {/* <AccountPlatformSelector defaultValue={"polkadot"} onChange={handleTypeChange} /> */}

      <form onSubmit={handleSubmit(submit)}>
        <div className={classNames(!platform && "invisible")}>
          <FormFieldContainer error={errors.name?.message}>
            <FormFieldInputText
              {...register("name")}
              placeholder={t("Choose a name")}
              spellCheck={false}
              autoComplete="off"
              data-lpignore
              after={
                targetAddress ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div className="size-8">
                        <AccountIcon address={targetAddress} className="text-xl" />
                      </div>
                    </TooltipTrigger>
                    <TooltipContent>{targetAddress}</TooltipContent>
                  </Tooltip>
                ) : null
              }
            />
          </FormFieldContainer>
          <FormFieldTextarea
            {...register("mnemonic")}
            placeholder={
              quantumResistant
                ? t("Enter your 24 word recovery phrase")
                : t("Enter your 12 or 24 word recovery phrase")
            }
            rows={5}
            data-lpignore
            spellCheck={false}
          />
          <div className="mt-1 flex w-full items-center justify-between gap-2 overflow-hidden text-xs">
            <div className="text-fg-disabled shrink-0">{t("Word count: {{words}}", { words })}</div>
            <DevMnemonicButton setValue={setValue} />
            <div className="text-fg-orange grow truncate text-right">
              {errors.mnemonic?.message}
            </div>
          </div>
          <Spacer small />
          <Checkbox
            checked={!!quantumResistant}
            onChange={(e) => handleQuantumResistantChange(e.target.checked)}
            className="text-fg-secondary hover:text-fg-secondary text-sm"
          >
            {t("Quantum-resistant account")}
          </Checkbox>
          {quantumResistant && (
            <>
              <p className="text-fg-secondary mt-1 text-xs">
                {t(
                  "Signs with ML-DSA or Falcon and works on Bittensor only, with higher fees. It can't sign messages, and some dapps don't support it.",
                )}
              </p>
              <QuantumResistantKeyTypeSelector
                className="mt-3"
                value={quantumResistantCurve}
                onChange={(curve) =>
                  setValue("quantumResistantCurve", curve, { shouldValidate: true })
                }
                accepted={acceptedQuantumProfiles}
              />
              <p className="text-fg-secondary mt-2 text-xs">
                {t(
                  'Choose the key type you originally used (btcli calls rotating accounts "hashed"). The same recovery phrase gives a different address for each key type, and for a standard account.',
                )}
              </p>
            </>
          )}
          {!quantumResistant && platform === "polkadot" && (
            <>
              <Checkbox
                checked={!!ed25519}
                onChange={(e) => setValue("ed25519", e.target.checked, { shouldValidate: true })}
                className="text-fg-secondary hover:text-fg-secondary mt-3 text-sm"
              >
                {t("ed25519 account")}
              </Checkbox>
              {ed25519 && (
                <p className="text-fg-secondary mt-1 text-xs">
                  {t(
                    "For accounts another wallet, such as tao.app, created with ed25519 keys. The same recovery phrase gives a different address for each key type.",
                  )}
                </p>
              )}
            </>
          )}
          <Spacer small />
          {!quantumResistant && (
            <>
              <DerivationModeDropdown value={mode} onChange={handleModeChange} />
              <FormFieldContainer
                className={classNames("mt-1", mode !== "custom" && "invisible")}
                error={errors.derivationPath?.message}
              >
                <FormFieldInputText
                  {...register("derivationPath")}
                  placeholder={platform === "ethereum" ? "m/44'/60'/0'/0/0" : "//0"}
                  spellCheck={false}
                  autoComplete="off"
                  className="font-mono"
                  data-lpignore
                />
              </FormFieldContainer>
              <Spacer small />
            </>
          )}
        </div>
        <div className="mt-0.5 flex w-full justify-between">
          <BackToAddAccountButton methodType="new" />
          <Button
            className="w-[240px]"
            type="submit"
            primary
            disabled={!isValid || (quantumResistant && acceptedQuantumProfiles?.length === 0)}
            processing={isSubmitting}
            data-testid="account-add-mnemonic-import-button"
          >
            {t("Import")}
          </Button>
        </div>
      </form>
    </div>
  )
}

const DevMnemonicButton: FC<{ setValue: UseFormSetValue<FormData> }> = ({ setValue }) => {
  if (!DEBUG) return null

  return (
    <button
      type="button"
      onClick={() => {
        setValue("mnemonic", "test test test test test test test test test test test junk", {
          shouldValidate: true,
        })
      }}
    >
      Set dev mnemonic
    </button>
  )
}
