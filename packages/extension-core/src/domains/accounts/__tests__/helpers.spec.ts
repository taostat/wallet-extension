import { DotNetwork } from "@taostats-wallet/chaindata-provider"
import { Account } from "@taostats-wallet/keyring"
import { describe, expect, test } from "vitest"

import {
  filterAccountsByAddresses,
  getPublicAccounts,
  isAccountCompatibleWithNetwork,
} from "../helpers"

const quantumResistant: Account = {
  type: "keypair",
  curve: "bittensor-mldsa65",
  address: "5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d",
  name: "Quantum-resistant",
  createdAt: 0,
}

const dotNetwork = (id: string) =>
  ({ id, platform: "polkadot", genesisHash: "0x01", account: "*25519" }) as DotNetwork

describe("quantum-resistant accounts", () => {
  test("are compatible with Bittensor networks only", () => {
    expect(isAccountCompatibleWithNetwork(dotNetwork("bittensor"), quantumResistant)).toBe(true)
    expect(isAccountCompatibleWithNetwork(dotNetwork("bittensor-testnet"), quantumResistant)).toBe(
      true,
    )
    expect(isAccountCompatibleWithNetwork(dotNetwork("polkadot"), quantumResistant)).toBe(false)
  })

  test("are exposed to dapps as sr25519, the type dapp libraries accept", () => {
    expect(
      getPublicAccounts([quantumResistant], filterAccountsByAddresses([quantumResistant.address])),
    ).toEqual([expect.objectContaining({ address: quantumResistant.address, type: "sr25519" })])
  })
})
