// Quantum-resistant accounts in an "export all accounts" JSON file. That file is a polkadot.js
// batch backup, which can't hold these keys, so they go in an extra `quantumAccounts` section:
// their recovery exports, encrypted with the file's password the same way as the batch.
// Other wallets ignore the section; only Taostats restores these accounts from the file.
import type { EncryptedJson } from "@polkadot/util-crypto/types"
import type { QuantumCurve } from "@taostats-wallet/crypto"
import { stringToU8a, u8aToString } from "@polkadot/util"
import { jsonDecrypt, jsonEncrypt } from "@polkadot/util-crypto"

import type { QuantumRecovery } from "./quantumRecovery"
import { parseQuantumRecoveryExport, toQuantumRecoveryExport } from "./quantumRecovery"

export const QUANTUM_ACCOUNTS_JSON_CONTENT = "taostats-quantum-recovery"

export const QUANTUM_ACCOUNTS_JSON_INVALID_ERROR =
  "The quantum-resistant accounts in this file can't be read"

/** The file's `quantumAccounts` section: encrypted recovery exports, then a plain listing */
export type QuantumAccountsJson = EncryptedJson & {
  accounts: { address: string; name: string }[]
}

export type QuantumAccountsJsonEntry = {
  address: string
  name: string
  curve: QuantumCurve
  recovery: QuantumRecovery
}

export const encryptQuantumAccountsJson = (
  entries: QuantumAccountsJsonEntry[],
  password: string,
): QuantumAccountsJson => {
  const plaintext = entries.map(({ address, name, curve, recovery }) => ({
    address,
    name,
    ...toQuantumRecoveryExport(curve, recovery),
  }))

  return {
    ...jsonEncrypt(
      stringToU8a(JSON.stringify(plaintext)),
      [QUANTUM_ACCOUNTS_JSON_CONTENT],
      password,
    ),
    accounts: entries.map(({ address, name }) => ({ address, name })),
  }
}

/** The file's quantum-resistant section, if it has one */
export const getQuantumAccountsJson = (file: unknown): QuantumAccountsJson | undefined => {
  if (!file || typeof file !== "object") return undefined
  const section = (file as { quantumAccounts?: unknown }).quantumAccounts
  if (section === undefined) return undefined
  if (
    !section ||
    typeof section !== "object" ||
    typeof (section as EncryptedJson).encoded !== "string" ||
    !(section as EncryptedJson).encoding ||
    !Array.isArray((section as EncryptedJson).encoding.content) ||
    !(section as EncryptedJson).encoding.content.includes(QUANTUM_ACCOUNTS_JSON_CONTENT)
  )
    throw new Error(QUANTUM_ACCOUNTS_JSON_INVALID_ERROR)
  return section as QuantumAccountsJson
}

/**
 * Decrypts the section with the file's password. Throws on a wrong password, and refuses any
 * entry it doesn't fully understand rather than importing part of a secret.
 */
export const decryptQuantumAccountsJson = (
  section: QuantumAccountsJson,
  password: string,
): QuantumAccountsJsonEntry[] => {
  const data = jsonDecrypt(section, password)
  let parsed: unknown
  try {
    parsed = JSON.parse(u8aToString(data))
  } catch {
    throw new Error(QUANTUM_ACCOUNTS_JSON_INVALID_ERROR)
  } finally {
    data.fill(0)
  }
  if (!Array.isArray(parsed)) throw new Error(QUANTUM_ACCOUNTS_JSON_INVALID_ERROR)

  return parsed.map((item: unknown) => {
    if (!item || typeof item !== "object") throw new Error(QUANTUM_ACCOUNTS_JSON_INVALID_ERROR)
    const { address, name, ...recoveryExport } = item as Record<string, unknown>
    if (typeof address !== "string" || typeof name !== "string")
      throw new Error(QUANTUM_ACCOUNTS_JSON_INVALID_ERROR)
    const { curve, recovery } = parseQuantumRecoveryExport(recoveryExport)
    return { address, name, curve, recovery }
  })
}
