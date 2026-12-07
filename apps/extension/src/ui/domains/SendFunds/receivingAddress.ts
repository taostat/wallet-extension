import type { ReceivingAddress } from "@taostats-wallet/crypto"
import {
  addressFromPublicKey,
  decodeReceivingAddress,
  hex,
  MLDSA_ROTATING_PROFILE,
} from "@taostats-wallet/crypto"
import { FixedSizeBinary } from "@taostats-wallet/scale"

// Adapted from Talisman Wallet (GPL-3.0)

/** A `tao_` receiving address, and the account (`5…`) behind it */
export type ReceivingRecipient = {
  receivingAddress: string
  address: string
  kind: ReceivingAddress["kind"]
  descriptor: Uint8Array
}

export const parseReceivingAddress = (
  value: string | null | undefined,
): ReceivingRecipient | null => {
  // decoding checks the prefix, length and checksum
  if (!value) return null
  try {
    const { kind, descriptor, accountId } = decodeReceivingAddress(value)
    return {
      receivingAddress: value,
      address: addressFromPublicKey(accountId, "ss58"),
      kind,
      descriptor,
    }
  } catch {
    return null
  }
}

const HASHED_SCHEMES: Record<number, string> = { 1: "Sr25519", 3: "Ed25519" }

/**
 * A rotating quantum-resistant account's descriptor (version ‖ profile ‖ commitment), as
 * `HashedAccounts.register` takes it: ML-DSA-65 (profile 4) and Falcon (6 and 8) accounts have a
 * variant each, of the same shape.
 */
export const getQuantumRegistrationDescriptor = (descriptor: Uint8Array) => ({
  type: descriptor[1] === MLDSA_ROTATING_PROFILE ? ("MlDsa65" as const) : ("Falcon" as const),
  value: {
    version: descriptor[0],
    algorithm: descriptor[1],
    initial_commitment: FixedSizeBinary.fromBytes(descriptor.slice(2)),
  },
})

/** The account's descriptor, as `HashedAccounts.register` and `check_registered` take it */
export const getRegistrationDescriptor = ({ kind, descriptor }: ReceivingRecipient) => {
  const initial_commitment = FixedSizeBinary.fromBytes(descriptor.slice(2))
  return kind === "hashed"
    ? {
        type: "Classical" as const,
        value: {
          version: descriptor[0],
          scheme: { type: HASHED_SCHEMES[descriptor[1] ?? 0] },
          initial_commitment,
        },
      }
    : getQuantumRegistrationDescriptor(descriptor)
}

type Bytes = string | { asHex: () => string }
const toHex = (bytes: Bytes | undefined) =>
  (typeof bytes === "string" ? bytes : bytes?.asHex())?.toLowerCase()

export type StoredDescriptor = {
  version?: number
  algorithm?: number
  scheme?: { type?: string }
  initial_commitment?: Bytes
}

/** Whether the account registered on chain is the one behind the receiving address */
export const isSameDescriptor = (stored: StoredDescriptor, recipient: ReceivingRecipient) => {
  const { value } = getRegistrationDescriptor(recipient)
  return (
    stored.version === value.version &&
    toHex(stored.initial_commitment) === `0x${hex.encode(recipient.descriptor.slice(2))}` &&
    ("algorithm" in value
      ? stored.algorithm === value.algorithm
      : stored.scheme?.type === value.scheme.type)
  )
}

export type RecipientRegistration =
  | { status: "registered" }
  | { status: "unregistered"; deposit: bigint }

type DecodedCall = { pallet: string; method: string; args: unknown }
const call = (pallet: string, method: string, args: unknown) => ({
  type: pallet,
  value: { type: method, value: args },
})

/**
 * `Utility.batch_all` arguments that send to a receiving address: the chain first checks that the
 * account registered at it is the one behind the address, or registers it with no more than the
 * deposit shown. All happen or none.
 */
export const getReceivingTransferBatch = (
  recipient: ReceivingRecipient,
  registration: RecipientRegistration,
  transfer: DecodedCall,
) => {
  const descriptor = getRegistrationDescriptor(recipient)
  const guards =
    registration.status === "registered"
      ? [call("HashedAccounts", "check_registered", { descriptor })]
      : [
          call("HashedAccounts", "check_registration_deposit", {
            max_deposit: registration.deposit,
          }),
          call("HashedAccounts", "register", { descriptor }),
        ]
  return { calls: [...guards, call(transfer.pallet, transfer.method, transfer.args)] }
}
