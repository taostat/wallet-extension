import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { u8aToHex } from "@polkadot/util"
import { FixedSizeBinary, parseMetadataRpc } from "@taostats-wallet/scale"
import { beforeEach, describe, expect, test, vi } from "vitest"

import { chainConnector } from "../../../rpcs/chain-connector"
import { getRotatingMlDsaGeneration } from "../signWithMlDsaAccount"

vi.mock("../../../rpcs/chain-connector", () => ({ chainConnector: { send: vi.fn() } }))

const fixturesDir = path.join(__dirname, "../../../../tests/fixtures")
const METADATA_RPC = u8aToHex(
  gunzipSync(readFileSync(path.join(fixturesDir, "bittensor-testnet-metadata-v15.scale.gz"))),
)
const ADDRESS = "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d"
const CHAIN_ID = "bittensor-testnet"

const { builder } = parseMetadataRpc(METADATA_RPC)
const registrations = builder.buildStorage("HashedAccounts", "MlDsaAccounts")
const systemAccounts = builder.buildStorage("System", "Account")

const encodeRegistration = (generation: bigint) =>
  u8aToHex(
    registrations.value.enc({
      descriptor: {
        version: 2,
        algorithm: 4,
        initial_commitment: FixedSizeBinary.fromBytes(new Uint8Array(64).fill(1)),
      },
      generation,
      commitment: FixedSizeBinary.fromBytes(new Uint8Array(64).fill(2)),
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

/** chain state: the stored generation (null if unregistered), the included nonce, and the pool */
const useChainState = (generation: bigint | null, nonce: number, transactionsInPool = 0) => {
  const registrationKey = registrations.keys.enc(ADDRESS)
  const systemAccountKey = systemAccounts.keys.enc(ADDRESS)
  vi.mocked(chainConnector.send).mockImplementation(async (_chainId, method, params) => {
    if (method === "chain_getBlockHash") return "0x01"
    if (method === "system_accountNextIndex") return nonce + transactionsInPool
    const [key] = params as [string]
    if (key === registrationKey) return generation === null ? null : encodeRegistration(generation)
    if (key === systemAccountKey) return encodeSystemAccount(nonce)
    return null
  })
}

const nonceHex = (nonce: number) => `0x${nonce.toString(16).padStart(8, "0")}`

describe("rotating quantum-resistant accounts sign with", () => {
  beforeEach(() => {
    vi.mocked(chainConnector.send).mockReset()
  })

  test("the generation the chain stores", async () => {
    useChainState(3n, 7)

    expect(
      await getRotatingMlDsaGeneration(CHAIN_ID, METADATA_RPC, {
        address: ADDRESS,
        nonce: nonceHex(7),
      }),
    ).toBe(3n)
  })

  test("the generation after its carrier's, for a MEV Shield inner transaction", async () => {
    useChainState(3n, 7)

    expect(
      await getRotatingMlDsaGeneration(
        CHAIN_ID,
        METADATA_RPC,
        { address: ADDRESS, nonce: nonceHex(8) },
        true,
      ),
    ).toBe(4n)
  })

  test("nothing while the account is not registered", async () => {
    useChainState(null, 0)

    await expect(
      getRotatingMlDsaGeneration(CHAIN_ID, METADATA_RPC, { address: ADDRESS, nonce: nonceHex(0) }),
    ).rejects.toThrow("Register this account on Bittensor first")
  })

  test("nothing for a second transaction while one is pending", async () => {
    useChainState(3n, 7)

    await expect(
      getRotatingMlDsaGeneration(CHAIN_ID, METADATA_RPC, { address: ADDRESS, nonce: nonceHex(8) }),
    ).rejects.toThrow("previous transaction is confirmed")
  })

  test("nothing while another transaction waits in the pool", async () => {
    useChainState(3n, 7, 1)

    await expect(
      getRotatingMlDsaGeneration(CHAIN_ID, METADATA_RPC, { address: ADDRESS, nonce: nonceHex(7) }),
    ).rejects.toThrow("previous transaction is confirmed")
  })

  test("nothing for a nonce that was already used", async () => {
    useChainState(3n, 7)

    await expect(
      getRotatingMlDsaGeneration(CHAIN_ID, METADATA_RPC, { address: ADDRESS, nonce: nonceHex(6) }),
    ).rejects.toThrow("already used")
  })
})
