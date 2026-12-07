// Ways to import a Bittensor quantum-resistant account besides a recovery phrase: the 32-byte seed
// that subtensor's `Keypair.from_seed` takes, or a recovery export, a JSON object
// holding the account type and its seed or recovery phrase (with an optional passphrase).
import type { QuantumCurve } from "@taostats-wallet/crypto"
import { isMlDsaMnemonic } from "@taostats-wallet/crypto"

export type QuantumRecovery =
  | { kind: "seed"; seedHex: `0x${string}` }
  | { kind: "mnemonic"; phrase: string; passphrase?: string }

export type ParsedQuantumRecovery = {
  recovery: QuantumRecovery
  /** the account type a recovery export names; a seed or phrase alone doesn't say */
  curve: QuantumCurve | null
}

export const QUANTUM_RECOVERY_INVALID_ERROR =
  "Enter a 24-word recovery phrase, a 32-byte hex seed (0x…) or a complete recovery export"
export const QUANTUM_RECOVERY_HASHED_ERROR =
  "Rotating sr25519 and ed25519 accounts can't be imported yet"

/** the account type names a recovery export uses */
const EXPORT_CURVES: Record<string, QuantumCurve> = {
  "mldsa65-fixed": "bittensor-mldsa65",
  "mldsa65-rotating": "bittensor-mldsa65-rotating",
  "falcon512-fixed": "bittensor-falcon512",
  "falcon512-rotating": "bittensor-falcon512-rotating",
  "falcon1024-fixed": "bittensor-falcon1024",
  "falcon1024-rotating": "bittensor-falcon1024-rotating",
}
const EXPORT_TYPES = Object.fromEntries(
  Object.entries(EXPORT_CURVES).map(([type, curve]) => [curve, type]),
) as Record<QuantumCurve, string>

export type QuantumRecoveryExport = { cryptoType: string; recovery: QuantumRecovery }

/** A recovery export as an object, before it is written out as JSON */
export const toQuantumRecoveryExport = (
  curve: QuantumCurve,
  recovery: QuantumRecovery,
): QuantumRecoveryExport => {
  const cryptoType = EXPORT_TYPES[curve]
  if (!cryptoType) throw new Error("Not a quantum-resistant account type")
  return { cryptoType, recovery }
}

/** A recovery export, as tao.app reads and writes them: the account type with its seed or phrase */
export const formatQuantumRecoveryExport = (curve: QuantumCurve, recovery: QuantumRecovery) =>
  JSON.stringify(toQuantumRecoveryExport(curve, recovery), null, 2)

const HASHED_EXPORT_TYPES = ["sr25519-hashed", "ed25519-hashed"]

const invalid = () => new Error(QUANTUM_RECOVERY_INVALID_ERROR)

const hasOnlyKeys = (value: object, keys: string[]) =>
  Object.keys(value).every((key) => keys.includes(key))

const parseSeed = (seedHex: unknown): QuantumRecovery => {
  if (typeof seedHex !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(seedHex)) throw invalid()
  return { kind: "seed", seedHex: seedHex.toLowerCase() as `0x${string}` }
}

const parsePhrase = (phrase: unknown, passphrase?: unknown): QuantumRecovery => {
  if (typeof phrase !== "string" || (passphrase !== undefined && typeof passphrase !== "string"))
    throw invalid()
  const normalized = phrase.trim().toLowerCase().split(/\s+/).join(" ")
  if (!isMlDsaMnemonic(normalized)) throw invalid()
  return passphrase
    ? { kind: "mnemonic", phrase: normalized, passphrase: passphrase as string }
    : { kind: "mnemonic", phrase: normalized }
}

const parseExport = (text: string): ParsedQuantumRecovery => {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw invalid()
  }
  return parseQuantumRecoveryExport(parsed)
}

/**
 * Reads a recovery export already parsed from JSON, as tao.app also keeps them in its backups.
 * Refuses anything it doesn't fully understand, rather than dropping part of a secret.
 */
export const parseQuantumRecoveryExport = (
  parsed: unknown,
): ParsedQuantumRecovery & {
  curve: QuantumCurve
} => {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw invalid()
  const { cryptoType, recovery } = parsed as Record<string, unknown>
  if (!hasOnlyKeys(parsed, ["cryptoType", "recovery"])) throw invalid()
  if (typeof cryptoType === "string" && HASHED_EXPORT_TYPES.includes(cryptoType))
    throw new Error(QUANTUM_RECOVERY_HASHED_ERROR)
  const curve = typeof cryptoType === "string" ? EXPORT_CURVES[cryptoType] : undefined
  if (!curve || !recovery || typeof recovery !== "object" || Array.isArray(recovery))
    throw invalid()

  const fields = recovery as Record<string, unknown>
  if (fields.kind === "seed" && hasOnlyKeys(fields, ["kind", "seedHex"]))
    return { recovery: parseSeed(fields.seedHex), curve }
  if (fields.kind === "mnemonic" && hasOnlyKeys(fields, ["kind", "phrase", "passphrase"]))
    return { recovery: parsePhrase(fields.phrase, fields.passphrase), curve }
  throw invalid()
}

/** Reads what the user pasted: a recovery export, a hex seed or a 24-word phrase. Throws if none. */
export const parseQuantumRecovery = (input: string): ParsedQuantumRecovery => {
  const text = input.trim()
  if (text.startsWith("{")) return parseExport(text)
  if (text.startsWith("0x")) return { recovery: parseSeed(text), curve: null }
  return { recovery: parsePhrase(text), curve: null }
}
