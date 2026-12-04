// Reads a tao.app wallet backup (.tawb), so people can move their accounts here before tao.app
// goes away. The file is a JSON envelope around the tao.app vault, encrypted with AES-GCM under a
// PBKDF2-SHA256 key from the backup password. The vault lists the accounts with their secrets.
import type { QuantumCurve } from "@taostats-wallet/crypto"
import {
  addressFromMnemonic,
  addressFromPublicKey,
  base64,
  deriveKeypair,
  getPublicKeyFromSecret,
  hex,
  isAddressEqual,
  isValidMnemonic,
} from "@taostats-wallet/crypto"

import type { QuantumRecovery } from "./quantumRecovery"
import { parseQuantumRecoveryExport, QUANTUM_RECOVERY_HASHED_ERROR } from "./quantumRecovery"
import { getQuantumRecoveryMaster } from "./quantumRecoveryKey"

export const TAO_APP_BACKUP_INVALID_ERROR = "This isn't a tao.app backup file"
export const TAO_APP_BACKUP_PASSWORD_ERROR = "Incorrect backup password"

const BACKUP_FORMAT = "taoapp-wallet-backup"
// tao.app's own bounds: fewer iterations would be weak, more would hang the wallet
const MIN_ITERATIONS = 10_000
const MAX_ITERATIONS = 1_000_000

/** Why an account in a backup can't be imported */
export type TaoAppSkipReason =
  | "ledger"
  | "multisig"
  | "proxy"
  | "qr-signer"
  | "dev"
  | "hashed"
  | "unsupported"
  | "mismatch"

/** An account in a backup, as the UI sees it: never its secret */
export type TaoAppBackupAccount = {
  id: string
  name: string
  address: string
  /** tao.app's account type, e.g. sr25519 or mldsa65-fixed */
  type: string
  skipReason: TaoAppSkipReason | null
}

export type TaoAppAccountSecret =
  /** a recovery phrase, imported as one so the wallet keeps it for backup */
  | { kind: "phrase"; curve: "sr25519" | "ed25519"; mnemonic: string }
  /** a key tao.app imported without a phrase */
  | { kind: "key"; curve: "sr25519" | "ed25519"; secretKey: Uint8Array }
  | { kind: "quantum"; curve: QuantumCurve; recovery: QuantumRecovery }
  | { kind: "watched" }

export type TaoAppAccount = TaoAppBackupAccount & { secret: TaoAppAccountSecret | null }

type EncryptedVault = {
  salt: Uint8Array
  iterations: number
  iv: Uint8Array
  ciphertext: Uint8Array
}

const invalid = () => new Error(TAO_APP_BACKUP_INVALID_ERROR)

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value)

const decodeBase64 = (value: unknown) => {
  if (typeof value !== "string") throw invalid()
  try {
    return base64.decode(value)
  } catch {
    throw invalid()
  }
}

/** Checks the envelope before asking for a password: the vault is the only part that matters */
export const parseTaoAppBackup = (text: string): EncryptedVault => {
  let envelope: unknown
  try {
    envelope = JSON.parse(text)
  } catch {
    throw invalid()
  }
  if (!isObject(envelope) || envelope.format !== BACKUP_FORMAT) throw invalid()
  if (envelope.version !== 1 && envelope.version !== 2) throw invalid()

  const { vault } = envelope
  if (!isObject(vault) || vault.version !== 1) throw invalid()
  const { kdf, cipher } = vault
  if (!isObject(kdf) || kdf.algorithm !== "PBKDF2" || kdf.hash !== "SHA-256") throw invalid()
  if (!isObject(cipher) || cipher.algorithm !== "AES-GCM") throw invalid()
  const { iterations } = kdf
  if (
    typeof iterations !== "number" ||
    !Number.isInteger(iterations) ||
    iterations < MIN_ITERATIONS ||
    iterations > MAX_ITERATIONS
  )
    throw invalid()

  return {
    salt: decodeBase64(kdf.salt),
    iterations,
    iv: decodeBase64(cipher.iv),
    ciphertext: decodeBase64(vault.ciphertext),
  }
}

const decryptVault = async (vault: EncryptedVault, password: string): Promise<unknown[]> => {
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  )
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: vault.salt, iterations: vault.iterations, hash: "SHA-256" },
    passwordKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  )

  let plaintext: Uint8Array
  try {
    plaintext = new Uint8Array(
      await crypto.subtle.decrypt({ name: "AES-GCM", iv: vault.iv }, key, vault.ciphertext),
    )
  } catch {
    // AES-GCM fails its authentication check on a wrong password
    throw new Error(TAO_APP_BACKUP_PASSWORD_ERROR)
  }

  try {
    const parsed: unknown = JSON.parse(new TextDecoder().decode(plaintext))
    if (!isObject(parsed) || (parsed.version !== 1 && parsed.version !== 2)) throw invalid()
    if (!Array.isArray(parsed.accounts)) throw invalid()
    return parsed.accounts
  } catch {
    throw invalid()
  } finally {
    plaintext.fill(0)
  }
}

const SKIPPED_SIGNERS: Record<string, TaoAppSkipReason> = {
  ledger: "ledger",
  multisig: "multisig",
  pure_proxy: "proxy",
  proxy: "proxy",
  qr_signer: "qr-signer",
  dev: "dev",
}

const LEGACY_CURVES = ["sr25519", "ed25519"] as const
type LegacyCurve = (typeof LEGACY_CURVES)[number]

const isLegacyCurve = (value: unknown): value is LegacyCurve =>
  LEGACY_CURVES.includes(value as LegacyCurve)

/**
 * A tao.app software account without a recovery export holds, as tao.app derives them (no
 * derivation path): a recovery phrase, a 32-byte mini-secret, or an expanded sr25519 secret key.
 */
const readLegacySecret = async (
  secret: string,
  curve: LegacyCurve,
  address: string,
): Promise<TaoAppAccountSecret | TaoAppSkipReason> => {
  if (/^0x[0-9a-fA-F]{64}$/.test(secret)) {
    const seed = hex.decode(secret.slice(2).toLowerCase())
    const pair = deriveKeypair(seed, "", curve)
    // an ed25519 key with no derivation path is the seed itself, the same bytes
    const secretKey = Uint8Array.from(pair.secretKey)
    seed.fill(0)
    pair.secretKey.fill(0)
    if (!isAddressEqual(pair.address, address)) {
      secretKey.fill(0)
      return "mismatch"
    }
    return { kind: "key", curve, secretKey }
  }

  if (/^0x[0-9a-fA-F]{128}$/.test(secret)) {
    // tao.app only takes these for sr25519
    if (curve !== "sr25519") return "unsupported"
    const secretKey = hex.decode(secret.slice(2).toLowerCase())
    const derived = addressFromPublicKey(getPublicKeyFromSecret(secretKey, curve), "ss58")
    if (!isAddressEqual(derived, address)) {
      secretKey.fill(0)
      return "mismatch"
    }
    return { kind: "key", curve, secretKey }
  }

  const mnemonic = secret.trim().split(/\s+/).join(" ")
  if (!isValidMnemonic(mnemonic)) return "unsupported"
  const derived = await addressFromMnemonic(mnemonic, "", curve)
  if (!isAddressEqual(derived, address)) return "mismatch"
  return { kind: "phrase", curve, mnemonic }
}

const readQuantumSecret = async (
  cryptoType: string,
  recovery: unknown,
  address: string,
): Promise<TaoAppAccountSecret | TaoAppSkipReason> => {
  let parsed
  try {
    parsed = parseQuantumRecoveryExport({ cryptoType, recovery })
  } catch (err) {
    return (err as Error).message === QUANTUM_RECOVERY_HASHED_ERROR ? "hashed" : "unsupported"
  }
  const master = await getQuantumRecoveryMaster(parsed.recovery, parsed.curve)
  try {
    const derived = addressFromPublicKey(getPublicKeyFromSecret(master, parsed.curve), "ss58")
    if (!isAddressEqual(derived, address)) return "mismatch"
  } finally {
    master.fill(0)
  }
  return { kind: "quantum", curve: parsed.curve, recovery: parsed.recovery }
}

const readSecret = async (
  cryptoType: string,
  signer: Record<string, unknown>,
  address: string,
): Promise<TaoAppAccountSecret | TaoAppSkipReason> => {
  const skipped = typeof signer.kind === "string" ? SKIPPED_SIGNERS[signer.kind] : undefined
  if (skipped) return skipped
  if (signer.kind === "watch_only") return { kind: "watched" }
  if (signer.kind !== "software") return "unsupported"

  if (isLegacyCurve(cryptoType))
    return typeof signer.mnemonic === "string"
      ? readLegacySecret(signer.mnemonic, cryptoType, address)
      : "unsupported"

  return readQuantumSecret(cryptoType, signer.recovery, address)
}

const readAccount = async (value: unknown, index: number): Promise<TaoAppAccount> => {
  if (!isObject(value) || typeof value.address !== "string" || !isObject(value.signer))
    throw invalid()
  const address = value.address
  // accounts from before tao.app had other types are sr25519
  const type = typeof value.cryptoType === "string" ? value.cryptoType : "sr25519"
  const name =
    typeof value.label === "string" && value.label.trim()
      ? value.label.trim()
      : `tao.app ${index + 1}`

  let secret: TaoAppAccountSecret | TaoAppSkipReason
  try {
    secret = await readSecret(type, value.signer, address)
  } catch {
    secret = "unsupported"
  }

  return {
    id: typeof value.id === "string" ? value.id : String(index),
    name,
    address,
    type,
    ...(typeof secret === "string"
      ? { skipReason: secret, secret: null }
      : { skipReason: null, secret }),
  }
}

/**
 * Decrypts a backup and reads every account in it. An account whose secret doesn't give its
 * address, or that the wallet can't hold, is listed with the reason rather than dropped.
 */
export const readTaoAppBackup = async (text: string, password: string) => {
  const vault = parseTaoAppBackup(text)
  const accounts = await decryptVault(vault, password)
  const read: TaoAppAccount[] = []
  for (const [index, account] of accounts.entries()) read.push(await readAccount(account, index))
  return read
}

/** Strips the secrets, for the UI */
export const toTaoAppBackupAccount = ({
  secret: _,
  ...account
}: TaoAppAccount): TaoAppBackupAccount => account

/** Wipes the keys read from a backup once they're imported or no longer needed */
export const clearTaoAppAccounts = (accounts: TaoAppAccount[]) => {
  for (const { secret } of accounts) if (secret?.kind === "key") secret.secretKey.fill(0)
}
