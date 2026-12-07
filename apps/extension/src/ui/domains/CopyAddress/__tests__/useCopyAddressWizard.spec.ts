import { act, renderHook } from "@testing-library/react"
import { Account } from "extension-core"
import { describe, expect, it, vi } from "vitest"

import { useCopyAddressWizardProvider } from "../useCopyAddressWizard"

const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const QUANTUM_RESISTANT = "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d"
const ROTATING = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"

const ACCOUNTS: Account[] = [
  { type: "keypair", curve: "sr25519", address: ALICE, name: "Alice", createdAt: 0 },
  {
    type: "keypair",
    curve: "bittensor-mldsa65",
    address: QUANTUM_RESISTANT,
    name: "Quantum-resistant",
    createdAt: 1,
  },
  {
    type: "keypair",
    curve: "bittensor-mldsa65-rotating",
    address: ROTATING,
    name: "Rotating",
    createdAt: 2,
    mlDsaDescriptor: `0x0204${"11".repeat(64)}`,
  },
]

vi.mock("../useCopyAddressModal", () => ({
  useCopyAddressModal: () => ({ open: vi.fn(), close: vi.fn() }),
}))
vi.mock("@ui/state", () => ({
  useAccounts: () => ACCOUNTS,
  useAccountByAddress: (address?: string) => ACCOUNTS.find((a) => a.address === address) ?? null,
  useNetworkByGenesisHash: () => null,
  useNetworkById: () => null,
  useNetworksMapById: () => ({}),
  useToken: () => null,
}))
vi.mock("@ui/util/copyAddress", () => ({ copyAddress: vi.fn() }))
vi.mock("@ui/util/getAccountAvatarDataUri", () => ({ getAccountAvatarDataUri: () => undefined }))
vi.mock("@ui/util/getBase64ImageFromUrl", () => ({ getBase64ImageFromUrl: vi.fn() }))

/** the wizard on the generic (Substrate) format, with no account picked yet */
const renderGenericWizard = () =>
  renderHook(() => useCopyAddressWizardProvider({ inputs: { networkId: null } }))

describe("receive, from the generic format", () => {
  it("copies an ordinary account in the generic format", () => {
    const { result } = renderGenericWizard()

    act(() => result.current.setAddress(ALICE))

    expect(result.current.networkId).toBeNull()
    expect(result.current.route).toBe("copy")
  })

  it.each([
    ["standard", QUANTUM_RESISTANT],
    ["rotating", ROTATING],
  ])("sends a %s quantum-resistant account to the network list instead", (_, address) => {
    const { result } = renderGenericWizard()

    act(() => result.current.setAddress(address))

    expect(result.current.networkId).toBeUndefined()
    expect(result.current.route).toBe("chain")
  })
})
