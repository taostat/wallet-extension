import { SignerPayloadJSON } from "@polkadot/types/types"
import { Binary } from "polkadot-api"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { getFeeEstimate, getFeeEstimateTx } from "../getFeeEstimate"
import { getMevShieldInclusionFee } from "../getInclusionFee"
import { MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2, MEV_SHIELD_TOO_LARGE_ERROR } from "../mevShield"
import { Chain, ChainInfo } from "../types"

vi.mock("../getFeeEstimate", () => ({ getFeeEstimate: vi.fn(), getFeeEstimateTx: vi.fn() }))
vi.mock("../getPayloadWithMetadataHash", () => ({
  getPayloadWithMetadataHash: (_chain: unknown, _info: unknown, payload: SignerPayloadJSON) => ({
    payload,
  }),
}))

const STAKE = "0x0101"
const CARRIER = "0x0202"
const INNER_FEE = 1_000n
const CARRIER_FEE = 300n

/** The ciphertext of each `submit_encrypted` call built */
let ciphertexts: Uint8Array[]

const chain = {
  builder: {
    buildCall: (pallet: string, method: string) => {
      const isCarrier = pallet === "MevShield" && method === "submit_encrypted"
      return {
        location: isCarrier ? [2, 2] : [1, 1],
        codec: {
          enc: (args: { ciphertext?: Binary }) => {
            if (isCarrier && args.ciphertext) ciphertexts.push(args.ciphertext.asBytes())
            return new Uint8Array()
          },
        },
      }
    },
  },
  metadata: { extrinsic: { signedExtensions: [] } },
} as unknown as Chain
const chainInfo = { specVersion: 400, transactionVersion: 1 } as ChainInfo

const price = () =>
  getMevShieldInclusionFee(
    chain,
    chainInfo,
    "SubtensorModule",
    "add_stake_limit",
    {},
    "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY",
    `0x${"00".repeat(32)}`,
  )

/** The signed stake transaction is `length` bytes, without its length prefix */
const innerTxOf = (length: number) =>
  vi.mocked(getFeeEstimateTx).mockResolvedValue({
    bytes: new Uint8Array(length),
    extrinsic: undefined,
  })

beforeEach(() => {
  ciphertexts = []
  vi.mocked(getFeeEstimate).mockImplementation(async (_chain, payload) =>
    payload.method === CARRIER ? CARRIER_FEE : payload.method === STAKE ? INNER_FEE : -1n,
  )
})

describe("getMevShieldInclusionFee", () => {
  it("adds the carrier's fee, priced with a ciphertext as large as the encrypted transaction", async () => {
    innerTxOf(5_500) // about a quantum-resistant (ML-DSA) stake
    expect(await price()).toBe(INNER_FEE + CARRIER_FEE)
    // 2-byte length prefix, then the transaction, then what encryption adds
    expect(ciphertexts.map((c) => c.length)).toEqual([
      2 + 5_500 + MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2,
    ])
  })

  it("refuses a transaction too large for the carrier, without pricing it", async () => {
    innerTxOf(32_000)
    await expect(price()).rejects.toThrow(MEV_SHIELD_TOO_LARGE_ERROR)
    expect(getFeeEstimate).not.toHaveBeenCalled()
  })
})
