import type { SignerPayloadJSON } from "@polkadot/types/types"
import RequestBytesSign from "@polkadot/extension-base/background/RequestBytesSign"
import RequestExtrinsicSign from "@polkadot/extension-base/background/RequestExtrinsicSign"
import { Keyring } from "@taostats-wallet/keyring"
import { waitFor } from "@testing-library/dom"
import { describe, expect, test, vi } from "vitest"

import { signSubstrate } from "../../../domains/signing/requests"
import { requestStore } from "../../../libs/requests/store"
import { windowManager } from "../../../libs/WindowManager"

const mnemonic = "seed sock milk update focus rotate barely fade car face mechanic mercy"
const password = "passw0rd"
const QUANTUM_MNEMONIC = [...Array(23).fill("abandon"), "art"].join(" ")

const createAccount = () => {
  const keyring = Keyring.create()
  return keyring.addAccountDerive(
    {
      type: "new-mnemonic",
      mnemonicName: "Test Mnemonic",
      mnemonic,
      name: "Test Account",
      curve: "sr25519",
      derivationPath: "",
      confirmed: true,
    },
    password,
  )
}

vi.mock("../../../libs/WindowManager", () => {
  return {
    windowManager: {
      popupOpen: vi.fn().mockImplementation(async () => {
        return 1
      }),
    },
  }
})

describe("Signing requests store", () => {
  test("create request method", async () => {
    const account = await createAccount()
    const payload: SignerPayloadJSON = {
      address: account.address,
      blockHash: "0xe1b1dda72998846487e4d858909d4f9a6bbd6e338e4588e5d809de16b1317b80",
      blockNumber: "0x00000393",
      era: "0x3601",
      genesisHash: "0x242a54b35e1aad38f37b884eddeb71f6f9931b02fac27bf52dfb62ef754e5e62",
      method: "0x040105fa8eaf04151687736326c9fea17e25fc5287613693c912909cb226aa4794f26a4882380100",
      nonce: "0x0000000000000000",
      signedExtensions: [
        "CheckSpecVersion",
        "CheckTxVersion",
        "CheckGenesis",
        "CheckMortality",
        "CheckNonce",
        "CheckWeight",
        "ChargeTransactionPayment",
      ],
      specVersion: "0x00000026",
      tip: "0x00000000000000000000000000000000",
      transactionVersion: "0x00000005",
      version: 4,
    }

    expect(requestStore.getCounts().get("substrate-sign")).toBe(0)
    signSubstrate(
      "http://test.com",
      new RequestExtrinsicSign(payload),
      account,
      {} as chrome.runtime.Port,
    )

    await waitFor(() => expect(requestStore.getCounts().get("substrate-sign")).toBe(1))
    expect(windowManager.popupOpen).toBeCalled()
  })

  test("refuses message signing for quantum-resistant accounts before any popup", async () => {
    const keyring = Keyring.create()
    const account = await keyring.addAccountDerive(
      {
        type: "new-mnemonic",
        mnemonicName: "Quantum Mnemonic",
        mnemonic: QUANTUM_MNEMONIC,
        name: "Quantum Account",
        curve: "bittensor-mldsa65",
        derivationPath: "",
        confirmed: true,
      },
      password,
    )
    const countBefore = requestStore.getCounts().get("substrate-sign")
    vi.mocked(windowManager.popupOpen).mockClear()

    await expect(
      signSubstrate(
        "http://test.com",
        new RequestBytesSign({ address: account.address, data: "0x00", type: "bytes" }),
        account,
        {} as chrome.runtime.Port,
      ),
    ).rejects.toThrow("Quantum-resistant accounts cannot sign messages")

    expect(requestStore.getCounts().get("substrate-sign")).toBe(countBefore)
    expect(windowManager.popupOpen).not.toBeCalled()
  })
})

// load bearing export
export {}
