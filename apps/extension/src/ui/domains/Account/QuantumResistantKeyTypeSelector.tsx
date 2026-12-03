import { classNames } from "@taostats-wallet/util"
import { FC, useId } from "react"
import { useTranslation } from "react-i18next"

export type QuantumResistantCurve = "bittensor-mldsa65" | "bittensor-mldsa65-rotating"

const KeyTypeOption: FC<{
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

/** Standard (fixed key) or rotating (a new key after every transaction, registered on chain) */
export const QuantumResistantKeyTypeSelector: FC<{
  value: QuantumResistantCurve
  onChange: (curve: QuantumResistantCurve) => void
  className?: string
}> = ({ value, onChange, className }) => {
  const { t } = useTranslation()
  const name = useId()

  const options: { curve: QuantumResistantCurve; title: string; description: string }[] = [
    { curve: "bittensor-mldsa65", title: t("Standard"), description: t("One key, no setup.") },
    {
      curve: "bittensor-mldsa65-rotating",
      title: t("Rotating"),
      description: t(
        "A new key after every transaction. Before it can receive funds, another of your accounts pays a one-time registration deposit, locked for good.",
      ),
    },
  ]

  return (
    <fieldset className={classNames("flex flex-col gap-2", className)}>
      <legend className="text-fg-secondary mb-2 text-sm">{t("Key type")}</legend>
      {options.map((option) => (
        <KeyTypeOption
          key={option.curve}
          name={name}
          title={option.title}
          description={option.description}
          selected={value === option.curve}
          onSelect={() => onChange(option.curve)}
        />
      ))}
    </fieldset>
  )
}
