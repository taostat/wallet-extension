import type { QuantumCurve, QuantumProfile, QuantumScheme } from "@taostats-wallet/crypto"
import {
  getQuantumCurve,
  getQuantumCurveProfile,
  getQuantumCurveScheme,
  isRotatingQuantumCurve,
  QUANTUM_SCHEMES,
} from "@taostats-wallet/crypto"
import { classNames } from "@taostats-wallet/util"
import { FC, useEffect, useId } from "react"
import { useTranslation } from "react-i18next"

export type QuantumResistantCurve = QuantumCurve

export const DEFAULT_QUANTUM_RESISTANT_CURVE: QuantumResistantCurve = "bittensor-mldsa65"

const isAccepted = (curve: QuantumCurve, accepted: QuantumProfile[] | null | undefined) =>
  !accepted || accepted.includes(getQuantumCurveProfile(curve)!)

/**
 * The curve to offer instead of `curve` when the network doesn't accept it: the same scheme's
 * other key type first, then the schemes in their usual order. Null if the network accepts none.
 */
export const getAcceptedQuantumCurve = (
  curve: QuantumCurve,
  accepted: QuantumProfile[] | null | undefined,
): QuantumCurve | null => {
  if (isAccepted(curve, accepted)) return curve
  const scheme = getQuantumCurveScheme(curve) ?? "mldsa65"
  const candidates = [
    getQuantumCurve(scheme, !isRotatingQuantumCurve(curve)),
    ...QUANTUM_SCHEMES.flatMap((other) => [
      getQuantumCurve(other, false),
      getQuantumCurve(other, true),
    ]),
  ]
  return candidates.find((candidate) => isAccepted(candidate, accepted)) ?? null
}

const Option: FC<{
  name: string
  title: string
  description: string
  selected: boolean
  onSelect: () => void
}> = ({ name, title, description, selected, onSelect }) => {
  const id = useId()
  return (
    <label
      htmlFor={id}
      aria-label={title}
      className={classNames(
        "bg-secondary hover:bg-tertiary flex w-full cursor-pointer items-start gap-3 rounded-sm border p-3 text-left",
        selected ? "border-brand" : "border-primary",
      )}
    >
      <input
        id={id}
        type="radio"
        name={name}
        checked={selected}
        onChange={onSelect}
        className="mt-1"
      />
      <span className="flex flex-col gap-1">
        <span className="text-fg-primary text-sm">{title}</span>
        <span className="text-fg-secondary text-xs">{description}</span>
      </span>
    </label>
  )
}

const OptionGroup = <T extends string | boolean>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string
  options: { value: T; title: string; description: string }[]
  value: T
  onChange: (value: T) => void
}) => {
  const name = useId()
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-fg-secondary mb-2 text-sm">{legend}</legend>
      {options.map((option) => (
        <Option
          key={String(option.value)}
          name={name}
          title={option.title}
          description={option.description}
          selected={value === option.value}
          onSelect={() => onChange(option.value)}
        />
      ))}
    </fieldset>
  )
}

/**
 * The signature scheme (ML-DSA-65, Falcon-512 or Falcon-1024, the ones btcli offers) and the key
 * type: standard (a fixed key) or rotating (a new key after every transaction, registered on chain).
 * Offers only the profiles in `accepted`, those the network accepts, when it is known.
 */
export const QuantumResistantKeyTypeSelector: FC<{
  value: QuantumResistantCurve
  onChange: (curve: QuantumResistantCurve) => void
  accepted?: QuantumProfile[] | null
  className?: string
}> = ({ value, onChange, accepted, className }) => {
  const { t } = useTranslation()
  const scheme = getQuantumCurveScheme(value) ?? "mldsa65"
  const rotating = isRotatingQuantumCurve(value)

  // move off a profile the network stopped accepting
  const replacement = getAcceptedQuantumCurve(value, accepted)
  useEffect(() => {
    if (replacement && replacement !== value) onChange(replacement)
  }, [replacement, value, onChange])

  const allSchemes: { value: QuantumScheme; title: string; description: string }[] = [
    {
      value: "mldsa65",
      title: "ML-DSA-65",
      description: t(
        "Recommended. A finalised NIST standard, at security level 3. Its transactions are the largest, so fees are slightly higher.",
      ),
    },
    {
      value: "falcon512",
      title: "Falcon-512",
      description: t(
        "The smallest transactions and lowest fees. NIST security level 1, and its standard is still a draft.",
      ),
    },
    {
      value: "falcon1024",
      title: "Falcon-1024",
      description: t(
        "NIST security level 5, the highest, with mid-sized transactions. Its standard is still a draft.",
      ),
    },
  ]

  const allKeyTypes: { value: boolean; title: string; description: string }[] = [
    { value: false, title: t("Standard"), description: t("One key, no setup.") },
    {
      value: true,
      title: t("Rotating"),
      description: t(
        "A new key after every transaction. Before it can receive funds, another of your accounts pays a one-time registration deposit, locked for good.",
      ),
    },
  ]

  const acceptedSchemes = allSchemes.filter(
    (option) =>
      isAccepted(getQuantumCurve(option.value, false), accepted) ||
      isAccepted(getQuantumCurve(option.value, true), accepted),
  )
  const keyTypes = allKeyTypes.filter((option) =>
    isAccepted(getQuantumCurve(scheme, option.value), accepted),
  )

  if (!replacement)
    return (
      <p className={classNames("text-fg-orange text-sm", className)}>
        {t("Bittensor is not accepting new quantum-resistant accounts right now.")}
      </p>
    )

  return (
    <div className={classNames("flex flex-col gap-6", className)}>
      <OptionGroup
        legend={t("Signature scheme")}
        options={acceptedSchemes}
        value={scheme}
        onChange={(next) => onChange(getQuantumCurve(next, rotating))}
      />
      <OptionGroup
        legend={t("Key type")}
        options={keyTypes}
        value={rotating}
        onChange={(next) => onChange(getQuantumCurve(scheme, next))}
      />
    </div>
  )
}
