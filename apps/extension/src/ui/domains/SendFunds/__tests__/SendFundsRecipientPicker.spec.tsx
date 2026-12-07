import { DotNetwork, Token } from "@taostats-wallet/chaindata-provider"
import { encodeAnyAddress } from "@taostats-wallet/crypto"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Account } from "extension-core"
import { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SendFundsRecipientPicker } from "../SendFundsRecipientPicker"

const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const BOB = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"
const QUANTUM_RESISTANT = "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d"
const STRANGER = "5HGjWAeFDfFCWPsjFQdVV2Msvz2XtMktvgocEZcCj68kUMaw"

const ACCOUNTS: Account[] = [
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 0 },
  { type: "keypair", curve: "sr25519", address: BOB, name: "Bob", createdAt: 1 },
  {
    type: "keypair",
    curve: "bittensor-mldsa65",
    address: QUANTUM_RESISTANT,
    name: "Quantum-resistant",
    createdAt: 2,
  },
]

const POLKADOT = {
  id: "polkadot",
  name: "Polkadot",
  platform: "polkadot",
  account: "*25519",
  prefix: 0,
} as unknown as DotNetwork

const DOT = { id: "polkadot:substrate-native", networkId: "polkadot", type: "substrate-native" }

const wizard = vi.hoisted(() => ({ set: vi.fn() }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  Trans: ({ defaults }: { defaults: string }) => defaults,
}))
vi.mock("@ui/apps/popup/pages/SendFunds/context", () => ({
  useSendFundsWizard: () => ({
    from: ALICE,
    to: undefined,
    tokenId: DOT.id,
    set: wizard.set,
  }),
}))
vi.mock("../useSendFunds", () => ({ useSendFunds: () => ({ setRecipientWarning: vi.fn() }) }))
vi.mock("@ui/state", () => ({
  useAccounts: () => ACCOUNTS,
  useNetworkById: () => POLKADOT,
  useToken: () => DOT as unknown as Token,
}))
vi.mock("../../Account/BittensorRegistration/useBittensorRegistration", () => ({
  useUnregisteredRotatingAddresses: () => new Set(),
}))
vi.mock("@taostats/components/ScrollContainer", () => ({
  ScrollContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock("../../Networks/NetworkLogo", () => ({ NetworkLogo: () => null }))
vi.mock("../SendFundsAccountsList", () => ({
  SendFundsAccountsList: ({
    accounts,
    onSelect,
  }: {
    accounts: { address: string; name?: string }[]
    onSelect?: (address: string) => void
  }) => (
    <>
      {accounts.map((account) => (
        <button type="button" key={account.address} onClick={() => onSelect?.(account.address)}>
          {account.name ?? account.address}
        </button>
      ))}
    </>
  ),
}))

const search = (value: string) =>
  fireEvent.change(screen.getByPlaceholderText("Enter address"), { target: { value } })
const submit = () => fireEvent.keyUp(screen.getByPlaceholderText("Enter address"), { key: "Enter" })

describe("SendFundsRecipientPicker", () => {
  beforeEach(() => {
    wizard.set.mockClear()
  })
  afterEach(cleanup)

  it.each([
    ["generic", QUANTUM_RESISTANT],
    ["Polkadot", encodeAnyAddress(QUANTUM_RESISTANT, { ss58Format: 0 })],
  ])(
    "does not offer the wallet's quantum-resistant account, pasted in %s format, off Bittensor",
    async (_, address) => {
      render(<SendFundsRecipientPicker />)

      search(address)
      // let the search reach the picker before submitting
      await new Promise((resolve) => setTimeout(resolve, 300))
      submit()

      expect(screen.queryByText(address)).toBeNull()
      expect(wizard.set).not.toHaveBeenCalled()
    },
  )

  it("offers a pasted address the wallet does not know", async () => {
    render(<SendFundsRecipientPicker />)

    search(STRANGER)
    expect(await screen.findByText(STRANGER)).toBeTruthy()
    submit()

    expect(wizard.set).toHaveBeenCalledWith("to", STRANGER, true)
  })
})
