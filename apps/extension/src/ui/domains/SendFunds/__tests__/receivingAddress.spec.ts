import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { u8aToHex } from "@polkadot/util"
import {
  addressFromPublicKey,
  encodeMlDsaReceivingAddress,
  FALCON512_ROTATING_PROFILE,
  FALCON1024_ROTATING_PROFILE,
  getRotatingQuantumDescriptor,
  hex,
  MLDSA_ROTATING_PROFILE,
} from "@taostats-wallet/crypto"
import { parseMetadataRpc } from "@taostats-wallet/scale"
import { describe, expect, it } from "vitest"

import {
  getReceivingTransferBatch,
  getRegistrationDescriptor,
  isSameDescriptor,
  parseReceivingAddress,
} from "../receivingAddress"

// subtensor v498 sdk/bittensor-core/src/keys/receiving.rs
const HASHED_RECEIVING_ADDRESS = "tao_AQEHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHB2_GKIFP7N0l"
const HASHED_ACCOUNT_ID = hex.decode(
  "f62033bc328d3b69d96c86c70c5f8bde9ca1d14d83787c5fb3fb7276b7121ea3",
)
const COMMITMENT = `0x${"07".repeat(32)}`
const FIXTURES = path.join(__dirname, "../../../../../../../packages/extension-core/tests/fixtures")

describe("parseReceivingAddress", () => {
  it("resolves a classical receiving address to its account", () => {
    const recipient = parseReceivingAddress(HASHED_RECEIVING_ADDRESS)
    expect(recipient?.kind).toBe("hashed")
    expect(recipient?.address).toBe(addressFromPublicKey(HASHED_ACCOUNT_ID, "ss58"))
  })

  it("rejects a receiving address with a broken checksum", () => {
    expect(parseReceivingAddress(`${HASHED_RECEIVING_ADDRESS.slice(0, -1)}m`)).toBeNull()
  })

  it("rejects a bare receiving address prefix", () => {
    expect(parseReceivingAddress("tao_")).toBeNull()
  })

  it("ignores ordinary addresses", () => {
    expect(parseReceivingAddress("5G24oH9LoJkBDuR4Hm7EUWiy2rPrsUSCTzY7fRcmxQNu6R1C")).toBeNull()
  })
})

describe("registration descriptor", () => {
  const recipient = parseReceivingAddress(HASHED_RECEIVING_ADDRESS)
  if (!recipient) throw new Error("reference vector must parse")

  it("encodes a classical descriptor the way the chain stores it", () => {
    const { type, value } = getRegistrationDescriptor(recipient)
    expect(type).toBe("Classical")
    expect(value).toMatchObject({ version: 1, scheme: { type: "Sr25519" } })
    expect(value.initial_commitment.asHex()).toBe(COMMITMENT)
  })

  it("matches the stored record of the same account only", () => {
    const stored = { version: 1, scheme: { type: "Sr25519" }, initial_commitment: COMMITMENT }
    expect(isSameDescriptor(stored, recipient)).toBe(true)
    expect(
      isSameDescriptor({ ...stored, initial_commitment: { asHex: () => COMMITMENT } }, recipient),
    ).toBe(true)
    expect(isSameDescriptor({ ...stored, scheme: { type: "Ed25519" } }, recipient)).toBe(false)
    expect(
      isSameDescriptor({ ...stored, initial_commitment: `0x${"08".repeat(32)}` }, recipient),
    ).toBe(false)
  })
})

describe("transfer to a receiving address", () => {
  const { builder } = parseMetadataRpc(
    u8aToHex(
      gunzipSync(readFileSync(path.join(FIXTURES, "bittensor-testnet-metadata-v15.scale.gz"))),
    ),
  )
  const batchAll = builder.buildCall("Utility", "batch_all")
  const recipient = encodeMlDsaReceivingAddress(
    getRotatingQuantumDescriptor(new Uint8Array(32).fill(7), MLDSA_ROTATING_PROFILE),
  )
  const mldsa = parseReceivingAddress(recipient)
  if (!mldsa) throw new Error("must parse")
  const transfer = {
    pallet: "Balances",
    method: "transfer_keep_alive",
    args: { dest: { type: "Id", value: mldsa.address }, value: 10n ** 9n },
  }

  const encodeAndDecode = (args: unknown) =>
    batchAll.codec.dec(batchAll.codec.enc(args)) as {
      calls: { type: string; value: { type: string; value: Record<string, unknown> } }[]
    }

  it("registers an unregistered account first, with no more than the deposit shown", () => {
    const { calls } = encodeAndDecode(
      getReceivingTransferBatch(
        mldsa,
        { status: "unregistered", deposit: 2n * 10n ** 8n },
        transfer,
      ),
    )

    expect(calls.map((c) => `${c.type}.${c.value.type}`)).toEqual([
      "HashedAccounts.check_registration_deposit",
      "HashedAccounts.register",
      "Balances.transfer_keep_alive",
    ])
    expect(calls[0].value.value).toEqual({ max_deposit: 2n * 10n ** 8n })
    expect(calls[1].value.value).toMatchObject({
      descriptor: { type: "MlDsa65", value: { version: 2, algorithm: 4 } },
    })
    expect(calls[2].value.value).toMatchObject({ value: 10n ** 9n })
  })

  it.each([
    ["Falcon-512", FALCON512_ROTATING_PROFILE],
    ["Falcon-1024", FALCON1024_ROTATING_PROFILE],
  ])("registers a rotating %s account with the Falcon descriptor", (_, profile) => {
    const falcon = parseReceivingAddress(
      encodeMlDsaReceivingAddress(
        getRotatingQuantumDescriptor(new Uint8Array(32).fill(7), profile),
      ),
    )
    if (!falcon) throw new Error("must parse")

    const { calls } = encodeAndDecode(
      getReceivingTransferBatch(falcon, { status: "unregistered", deposit: 1n }, transfer),
    )

    expect(calls[1].value.value).toMatchObject({
      descriptor: { type: "Falcon", value: { version: 2, algorithm: profile } },
    })
  })

  it("checks a registered account is the one behind the address", () => {
    const { calls } = encodeAndDecode(
      getReceivingTransferBatch(mldsa, { status: "registered" }, transfer),
    )

    expect(calls.map((c) => `${c.type}.${c.value.type}`)).toEqual([
      "HashedAccounts.check_registered",
      "Balances.transfer_keep_alive",
    ])
  })

  it("encodes a classical account's descriptor", () => {
    const hashed = parseReceivingAddress(HASHED_RECEIVING_ADDRESS)
    if (!hashed) throw new Error("must parse")

    const { calls } = encodeAndDecode(
      getReceivingTransferBatch(hashed, { status: "registered" }, transfer),
    )

    expect(calls[0].value.value).toMatchObject({
      descriptor: { type: "Classical", value: { version: 1, scheme: { type: "Sr25519" } } },
    })
  })
})
