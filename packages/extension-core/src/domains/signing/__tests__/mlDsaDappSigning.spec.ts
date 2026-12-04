import type { SignerPayloadJSON } from "@polkadot/types/types"
import RequestBytesSign from "@polkadot/extension-base/background/RequestBytesSign"
import RequestExtrinsicSign from "@polkadot/extension-base/background/RequestExtrinsicSign"
import { TypeRegistry } from "@polkadot/types"
import { DotNetwork } from "@taostats-wallet/chaindata-provider"
import { Account } from "@taostats-wallet/keyring"
import { waitFor } from "@testing-library/dom"
import { Ok } from "ts-results"
import { beforeEach, describe, expect, test, vi } from "vitest"

import type { ExtensionStore } from "../../../handlers/stores"
import { requestStore } from "../../../libs/requests/store"
import { windowManager } from "../../../libs/WindowManager"
import { chaindataProvider } from "../../../rpcs/chaindata"
import { watchSubstrateTransaction } from "../../transactions"
import SigningHandler from "../handler"
import { signSubstrate } from "../requests"
import { signWithMlDsaAccount } from "../signWithMlDsaAccount"

vi.mock("../../../libs/WindowManager", () => ({
  windowManager: { popupOpen: vi.fn().mockResolvedValue(1), popupClose: vi.fn() },
}))
vi.mock("../../../rpcs/chaindata", () => ({
  chaindataProvider: {
    getNetworkByGenesisHash: vi.fn(),
    getNetworkIds: vi.fn().mockResolvedValue([]),
  },
}))
vi.mock("../../../util/getTypeRegistry", () => ({
  getTypeRegistry: vi.fn().mockResolvedValue({ registry: new TypeRegistry() }),
}))
vi.mock("../../transactions", () => ({ watchSubstrateTransaction: vi.fn() }))
vi.mock("../signWithMlDsaAccount", () => ({ signWithMlDsaAccount: vi.fn() }))

const PORT = {} as chrome.runtime.Port
const DAPP_URL = "https://dapp.example"
const BITTENSOR_GENESIS_HASH = "0x8f9cf856bf558a14440e75569c9e58594757048d7b3a84b5d25f6bd978263105"

const quantumResistant: Account = {
  type: "keypair",
  curve: "bittensor-mldsa65",
  address: "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d",
  name: "Quantum-resistant",
  createdAt: 0,
}

const payload = {
  address: quantumResistant.address,
  blockHash: "0xe1b1dda72998846487e4d858909d4f9a6bbd6e338e4588e5d809de16b1317b80",
  blockNumber: "0x00000393",
  era: "0x3601",
  genesisHash: BITTENSOR_GENESIS_HASH,
  method: "0x0503",
  nonce: "0x00000000",
  signedExtensions: ["CheckGenesis", "CheckNonce"],
  specVersion: "0x000001f2",
  tip: "0x00000000000000000000000000000000",
  transactionVersion: "0x00000001",
  version: 4,
  withSignedTransaction: true,
} as SignerPayloadJSON

const network = (id: string) => ({ id, genesisHash: BITTENSOR_GENESIS_HASH }) as DotNetwork

const signedExtrinsic = {
  signature: "0x00" as const,
  signedTransaction: "0x1234" as const,
  hash: "0xabcd" as const,
}

describe("dapp signing with quantum-resistant accounts", () => {
  beforeEach(() => {
    vi.mocked(windowManager.popupOpen).mockClear()
    vi.mocked(chaindataProvider.getNetworkByGenesisHash).mockResolvedValue(
      network("bittensor-testnet"),
    )
    vi.mocked(signWithMlDsaAccount).mockResolvedValue(Ok(signedExtrinsic))
  })

  const expectRefusedBeforePopup = async (
    request: RequestBytesSign | RequestExtrinsicSign,
    error: string,
  ) => {
    const countBefore = requestStore.getCounts().get("substrate-sign")
    await expect(signSubstrate(DAPP_URL, request, quantumResistant, PORT)).rejects.toThrow(error)
    expect(requestStore.getCounts().get("substrate-sign")).toBe(countBefore)
    expect(windowManager.popupOpen).not.toHaveBeenCalled()
  }

  test("refuses to sign a message", async () => {
    await expectRefusedBeforePopup(
      new RequestBytesSign({ address: quantumResistant.address, data: "0x1234", type: "bytes" }),
      "Quantum-resistant accounts cannot sign messages: Bittensor defines no message signing",
    )
  })

  test("refuses a transaction for another network", async () => {
    vi.mocked(chaindataProvider.getNetworkByGenesisHash).mockResolvedValue(network("polkadot"))

    await expectRefusedBeforePopup(
      new RequestExtrinsicSign(payload),
      "Quantum-resistant accounts work on Bittensor only",
    )
  })

  test("refuses a dapp that would assemble the transaction from a signature", async () => {
    await expectRefusedBeforePopup(
      new RequestExtrinsicSign({ ...payload, withSignedTransaction: false }),
      // the error tells the dapp's developer how to fix it
      "call signPayload with withSignedTransaction: true and broadcast the signedTransaction",
    )
  })

  test("refuses a dapp that opts in with anything but true", async () => {
    await expectRefusedBeforePopup(
      new RequestExtrinsicSign({
        ...payload,
        withSignedTransaction: "true" as unknown as boolean,
      }),
      // the error tells the dapp's developer how to fix it
      "call signPayload with withSignedTransaction: true and broadcast the signedTransaction",
    )
  })

  test("returns the signed transaction, and watches it by its own hash", async () => {
    const response = signSubstrate(
      DAPP_URL,
      new RequestExtrinsicSign(payload),
      quantumResistant,
      PORT,
    )
    await waitFor(() => expect(windowManager.popupOpen).toHaveBeenCalled())

    const [queued] = requestStore.getAllRequests("substrate-sign")
    const { id } = queued
    await new SigningHandler({} as ExtensionStore).handle(
      "message-id",
      "pri(signing.approveSign)",
      { id },
      PORT,
    )

    await expect(response).resolves.toEqual({
      id,
      signature: signedExtrinsic.signature,
      signedTransaction: signedExtrinsic.signedTransaction,
    })
    expect(signWithMlDsaAccount).toHaveBeenCalledWith(
      "bittensor-testnet",
      expect.any(TypeRegistry),
      undefined,
      payload,
    )
    expect(watchSubstrateTransaction).toHaveBeenCalledWith(
      network("bittensor-testnet"),
      expect.any(TypeRegistry),
      payload,
      signedExtrinsic.signature,
      expect.objectContaining({ extrinsicHash: signedExtrinsic.hash }),
    )
  })
})
