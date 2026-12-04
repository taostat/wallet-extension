import { DotNetwork } from "@taostats-wallet/chaindata-provider"
import { Account } from "@taostats-wallet/keyring"
import { describe, expect, test } from "vitest"

import {
  filterAccountsByAddresses,
  getPjsInjectedAccount,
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

  test.each([
    ["bittensor-mldsa65", "mldsa65", "standard"],
    ["bittensor-mldsa65-rotating", "mldsa65", "hashed"],
    ["bittensor-falcon512", "falcon512", "standard"],
    ["bittensor-falcon512-rotating", "falcon512", "hashed"],
    ["bittensor-falcon1024", "falcon1024", "standard"],
    ["bittensor-falcon1024-rotating", "falcon1024", "hashed"],
  ] as const)("tell dapps a %s account's signing scheme and mode", (curve, signingScheme, mode) => {
    const account = { ...quantumResistant, curve } as Account

    expect(getPjsInjectedAccount(account)).toEqual({
      address: account.address,
      name: account.name,
      type: "sr25519",
      signingScheme,
      accountMode: mode,
    })
  })

  test("keep their fields alongside the Portal's own", () => {
    expect(getPjsInjectedAccount(quantumResistant, { includePortalOnlyInfo: true })).toEqual({
      address: quantumResistant.address,
      name: quantumResistant.name,
      type: "sr25519",
      signingScheme: "mldsa65",
      accountMode: "standard",
      readonly: false,
      partOfPortfolio: false,
    })
  })
})

describe("ordinary accounts", () => {
  const ordinary: Account[] = [
    {
      type: "keypair",
      curve: "sr25519",
      address: "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY",
      name: "sr25519",
      createdAt: 0,
    },
    {
      type: "keypair",
      curve: "ed25519",
      address: "5FA9nQDVg267DEd8m1ZypXLBnvN7SFxYwV7ndqSYGiN9TTpu",
      name: "ed25519",
      createdAt: 0,
    },
  ]

  test.each(ordinary)("look exactly as before to dapps ($name)", (account) => {
    // no quantum-resistant fields, not even as undefined keys
    expect(getPjsInjectedAccount(account)).toStrictEqual({
      address: account.address,
      name: account.name,
      type: "sr25519",
    })
  })
})
