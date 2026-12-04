import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import type { SignerPayloadJSON } from "@polkadot/types/types"
import { TypeRegistry } from "@polkadot/types"
import { u8aToHex } from "@polkadot/util"
import {
  encodeAddressSs58,
  getQuantumAccountId,
  getRotatingQuantumCommitment,
  getRotatingQuantumDescriptor,
  hex,
  MLDSA_FIXED_PROFILE,
  MLDSA_ROTATING_PROFILE,
} from "@taostats-wallet/crypto"
import { Account } from "@taostats-wallet/keyring"
import { FixedSizeBinary, parseMetadataRpc } from "@taostats-wallet/scale"
import { Ok } from "ts-results"
import { beforeEach, describe, expect, test, vi } from "vitest"

import { chainConnector } from "../../../rpcs/chain-connector"
import { keyringStore } from "../../keyring/store"
import { withSecretKey } from "../../keyring/withSecretKey"
import { HASHED_ACCOUNTS_ENABLED_KEY, SCALE_TRUE, signMlDsaExtrinsic } from "../signMlDsaExtrinsic"
import {
  getRotatingMlDsaGeneration,
  MLDSA_COMMITMENT_MISMATCH_ERROR,
  MLDSA_DESCRIPTOR_MISMATCH_ERROR,
  MLDSA_RUNTIME_CHANGED_ERROR,
  MLDSA_TERMS_CHANGED_ERROR,
  readQuantumAuthority,
  signWithMlDsaAccount,
} from "../signWithMlDsaAccount"

vi.mock("../../../rpcs/chain-connector", () => ({ chainConnector: { send: vi.fn() } }))
vi.mock("../../keyring/store", () => ({ keyringStore: { getAccount: vi.fn() } }))
vi.mock("../../keyring/withSecretKey", () => ({ withSecretKey: vi.fn() }))
vi.mock("../signMlDsaExtrinsic", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../signMlDsaExtrinsic")>()),
  signMlDsaExtrinsic: vi.fn(),
}))

const fixturesDir = path.join(__dirname, "../../../../tests/fixtures")
const METADATA_RPC = u8aToHex(
  gunzipSync(readFileSync(path.join(fixturesDir, "bittensor-testnet-metadata-v15.scale.gz"))),
)
const CHAIN_ID = "bittensor-testnet"
const FINALIZED = "0xf1"
const SPEC_VERSION = 498
const TRANSACTION_VERSION = 1

const MASTER = new Uint8Array(32).fill(7)
const ROTATING_ADDRESS = encodeAddressSs58(getQuantumAccountId(MASTER, MLDSA_ROTATING_PROFILE))
const FIXED_ADDRESS = encodeAddressSs58(getQuantumAccountId(MASTER, MLDSA_FIXED_PROFILE))
const DESCRIPTOR = getRotatingQuantumDescriptor(MASTER, MLDSA_ROTATING_PROFILE)

const rotatingAccount = {
  type: "keypair",
  curve: "bittensor-mldsa65-rotating",
  address: ROTATING_ADDRESS,
  name: "Rotating",
  createdAt: 0,
  mlDsaDescriptor: `0x${hex.encode(DESCRIPTOR)}`,
} as Account
const fixedAccount = {
  type: "keypair",
  curve: "bittensor-mldsa65",
  address: FIXED_ADDRESS,
  name: "Standard",
  createdAt: 0,
} as Account

const { builder } = parseMetadataRpc(METADATA_RPC)
const registrations = builder.buildStorage("HashedAccounts", "MlDsaAccounts")
const systemAccounts = builder.buildStorage("System", "Account")

const commitmentOf = (generation: bigint) =>
  getRotatingQuantumCommitment(MASTER, MLDSA_ROTATING_PROFILE, generation)

type ChainState = {
  /** the stored generation, null if unregistered */
  generation: bigint | null
  nonce: number
  transactionsInPool?: number
  commitment?: Uint8Array
  initialCommitment?: Uint8Array
  enabled?: boolean
  specVersion?: number
}

const encodeRegistration = (state: ChainState) =>
  u8aToHex(
    registrations.value.enc({
      descriptor: {
        version: 2,
        algorithm: MLDSA_ROTATING_PROFILE,
        initial_commitment: FixedSizeBinary.fromBytes(
          state.initialCommitment ?? DESCRIPTOR.subarray(2),
        ),
      },
      generation: state.generation,
      commitment: FixedSizeBinary.fromBytes(state.commitment ?? commitmentOf(state.generation!)),
    }),
  )

const encodeSystemAccount = (nonce: number) =>
  u8aToHex(
    systemAccounts.value.enc({
      nonce,
      consumers: 0,
      providers: 1,
      sufficients: 0,
      data: { free: 10n ** 9n, reserved: 0n, frozen: 0n, flags: 0n },
    }),
  )

/** Serves `states` in turn, one per read of the chain (the last one stays) */
const mockChainStates = (address: string, ...states: ChainState[]) => {
  let reads = 0
  const registrationKey = registrations.keys.enc(address)
  const systemAccountKey = systemAccounts.keys.enc(address)
  vi.mocked(chainConnector.send).mockImplementation(async (_chainId, method, params) => {
    if (method === "chain_getFinalizedHead") {
      reads += 1
      return FINALIZED
    }
    const state = states[Math.min(reads - 1, states.length - 1)]!
    if (method === "chain_getBlockHash") throw new Error("must read at the finalized block")
    if (method === "system_accountNextIndex") return state.nonce + (state.transactionsInPool ?? 0)
    if (method === "state_getRuntimeVersion")
      return { specVersion: state.specVersion ?? SPEC_VERSION, transactionVersion: 1 }
    const [key, at] = params as [string, string]
    if (at !== FINALIZED) throw new Error("must read at the finalized block")
    if (key === HASHED_ACCOUNTS_ENABLED_KEY) return state.enabled === false ? "0x00" : SCALE_TRUE
    if (key === registrationKey) return state.generation === null ? null : encodeRegistration(state)
    if (key === systemAccountKey) return encodeSystemAccount(state.nonce)
    return null
  })
}

const nonceHex = (nonce: number) => `0x${nonce.toString(16).padStart(8, "0")}`

const payloadFor = (address: string, nonce: number, specVersion = SPEC_VERSION) =>
  ({
    address,
    nonce: nonceHex(nonce),
    specVersion: nonceHex(specVersion),
    transactionVersion: nonceHex(TRANSACTION_VERSION),
  }) as SignerPayloadJSON

const SIGNED = { signature: "0x00", signedTransaction: "0x1234", hash: "0xabcd" } as const

const sign = (account: Account, nonce: number, options = {}) => {
  vi.mocked(keyringStore.getAccount).mockResolvedValue(account)
  return signWithMlDsaAccount(
    CHAIN_ID,
    new TypeRegistry(),
    METADATA_RPC,
    payloadFor(account.address, nonce),
    options,
  )
}

beforeEach(() => {
  vi.mocked(chainConnector.send).mockReset()
  vi.mocked(signMlDsaExtrinsic).mockReset().mockReturnValue(SIGNED)
  vi.mocked(withSecretKey).mockImplementation(async (_address, cb) => {
    try {
      return Ok(await cb(Uint8Array.from(MASTER), "bittensor-mldsa65-rotating"))
    } catch (err) {
      return new (await import("ts-results")).Err(err as Error)
    }
  })
})

describe("rotating quantum-resistant accounts sign with", () => {
  const generationAt = async (state: ChainState, nonce: number, isShieldedInner = false) => {
    mockChainStates(ROTATING_ADDRESS, state)
    const authority = await readQuantumAuthority(CHAIN_ID, METADATA_RPC, ROTATING_ADDRESS, true)
    return getRotatingMlDsaGeneration(authority, { nonce: nonceHex(nonce) }, isShieldedInner)
  }

  test("the generation the chain stores at the finalized block", async () => {
    expect(await generationAt({ generation: 3n, nonce: 7 }, 7)).toBe(3n)
  })

  test("the generation after its carrier's, for a MEV Shield inner transaction", async () => {
    expect(await generationAt({ generation: 3n, nonce: 7 }, 8, true)).toBe(4n)
  })

  test("nothing while the account is not registered", async () => {
    await expect(generationAt({ generation: null, nonce: 0 }, 0)).rejects.toThrow(
      "Register this account on Bittensor first",
    )
  })

  test("nothing for a second transaction while one is pending", async () => {
    await expect(generationAt({ generation: 3n, nonce: 7 }, 8)).rejects.toThrow(
      "previous transaction is confirmed",
    )
  })

  test("nothing while another transaction waits in the pool or isn't finalized", async () => {
    await expect(
      generationAt({ generation: 3n, nonce: 7, transactionsInPool: 1 }, 7),
    ).rejects.toThrow("previous transaction is confirmed")
  })

  test("nothing for a nonce that was already used", async () => {
    await expect(generationAt({ generation: 3n, nonce: 7 }, 6)).rejects.toThrow("already used")
  })
})

describe("signing with a quantum-resistant account", () => {
  test("signs a rotating account with the stored generation once its registration checks out", async () => {
    mockChainStates(ROTATING_ADDRESS, { generation: 3n, nonce: 7 })

    const result = await sign(rotatingAccount, 7)

    expect(result.unwrap()).toEqual(SIGNED)
    expect(vi.mocked(signMlDsaExtrinsic).mock.calls[0]?.slice(3)).toEqual([
      MLDSA_ROTATING_PROFILE,
      3n,
    ])
  })

  test("checks the carrier's commitment for a MEV Shield inner transaction", async () => {
    mockChainStates(ROTATING_ADDRESS, { generation: 3n, nonce: 7 })

    await sign(rotatingAccount, 8, { isShieldedInner: true })

    expect(vi.mocked(signMlDsaExtrinsic).mock.calls[0]?.[4]).toBe(4n)
  })

  test("refuses a payload built for another runtime", async () => {
    mockChainStates(ROTATING_ADDRESS, { generation: 3n, nonce: 7, specVersion: SPEC_VERSION + 1 })

    await expect(sign(rotatingAccount, 7)).rejects.toThrow(MLDSA_RUNTIME_CHANGED_ERROR)
    expect(signMlDsaExtrinsic).not.toHaveBeenCalled()
  })

  test("refuses when another account is registered at the address", async () => {
    mockChainStates(ROTATING_ADDRESS, {
      generation: 3n,
      nonce: 7,
      initialCommitment: new Uint8Array(64).fill(9),
    })

    await expect(sign(rotatingAccount, 7)).rejects.toThrow(MLDSA_DESCRIPTOR_MISMATCH_ERROR)
    expect(signMlDsaExtrinsic).not.toHaveBeenCalled()
  })

  test("refuses when the chain expects another key than the stored generation's", async () => {
    mockChainStates(ROTATING_ADDRESS, { generation: 3n, nonce: 7, commitment: commitmentOf(4n) })

    const result = await sign(rotatingAccount, 7)

    expect(result.err && (result.val as Error).message).toBe(MLDSA_COMMITMENT_MISMATCH_ERROR)
    expect(signMlDsaExtrinsic).not.toHaveBeenCalled()
  })

  test("drops the signature when the account changes on chain while it signs", async () => {
    mockChainStates(ROTATING_ADDRESS, { generation: 3n, nonce: 7 }, { generation: 4n, nonce: 8 })

    await expect(sign(rotatingAccount, 7)).rejects.toThrow(MLDSA_TERMS_CHANGED_ERROR)
  })

  test("refuses while the network has these accounts switched off", async () => {
    mockChainStates(ROTATING_ADDRESS, { generation: 3n, nonce: 7, enabled: false })

    await expect(sign(rotatingAccount, 7)).rejects.toThrow("switched off")
  })

  test("signs a standard account without a registration, after the same runtime check", async () => {
    mockChainStates(FIXED_ADDRESS, { generation: null, nonce: 2 }, { generation: null, nonce: 3 })

    const result = await sign(fixedAccount, 2)

    // a standard account's other transactions may land meanwhile: its nonce isn't rechecked
    expect(result.unwrap()).toEqual(SIGNED)
    expect(vi.mocked(signMlDsaExtrinsic).mock.calls[0]?.slice(3)).toEqual([
      MLDSA_FIXED_PROFILE,
      undefined,
    ])
  })
})
