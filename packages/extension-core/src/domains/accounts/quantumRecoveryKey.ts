// Background only: turns a quantum-resistant recovery into the account's key
import type { QuantumCurve } from "@taostats-wallet/crypto"
import { entropyToSeed, hex, mnemonicToEntropy } from "@taostats-wallet/crypto"

import type { QuantumRecovery } from "./quantumRecovery"

const MASTER_LENGTH = 32

/**
 * The 32-byte master the keyring stores as the account's secret key: the seed itself, or the first
 * half of the phrase's BIP39 seed (passphrase included). The caller must wipe it.
 */
export const getQuantumRecoveryMaster = async (
  recovery: QuantumRecovery,
  curve: QuantumCurve,
): Promise<Uint8Array> => {
  if (recovery.kind === "seed") return hex.decode(recovery.seedHex.slice(2))

  const entropy = mnemonicToEntropy(recovery.phrase)
  const seed = await entropyToSeed(entropy, curve, recovery.passphrase)
  try {
    return Uint8Array.from(seed.subarray(0, MASTER_LENGTH))
  } finally {
    seed.fill(0)
    entropy.fill(0)
  }
}
