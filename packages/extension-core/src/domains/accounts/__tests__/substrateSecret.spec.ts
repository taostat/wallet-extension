import { hexToU8a, u8aToHex } from "@polkadot/util"
import {
  cryptoWaitReady,
  ed25519PairFromSeed,
  encodeAddress,
  sr25519PairFromSeed,
} from "@polkadot/util-crypto"
import { beforeAll, describe, expect, it, vi } from "vitest"

import type { MessageTypes, RequestTypes, ResponseTypes } from "../../../types"
import type { Port } from "../../../types/base"
import { keyringStore } from "../../keyring/store"
import AccountsHandler from "../handler"
import {
  getSubstrateSecretAddress,
  getSubstrateSecretKey,
  SUBSTRATE_SECRET_ED25519_ERROR,
  SUBSTRATE_SECRET_INVALID_ERROR,
} from "../substrateSecret"

vi.mock("../../../libs/Handler", () => ({
  ExtensionHandler: class {
    stores: unknown
    constructor(stores: unknown) {
      this.stores = stores
    }
  },
}))
vi.mock("../../../libs/Analytics", () => ({ walletAnalytics: { capture: vi.fn() } }))
vi.mock("../../keyring/store", () => ({ keyringStore: { addAccountKeypair: vi.fn() } }))

const MINI_SECRET = `0x${"42".repeat(32)}`

beforeAll(cryptoWaitReady)

describe("raw sr25519 and ed25519 keys", () => {
  it.each([
    ["sr25519", sr25519PairFromSeed],
    ["ed25519", ed25519PairFromSeed],
  ] as const)("gives a %s seed the account polkadot-js derives", (curve, pairFromSeed) => {
    const secretKey = getSubstrateSecretKey(MINI_SECRET, curve)

    expect(getSubstrateSecretAddress(secretKey, curve)).toBe(
      encodeAddress(pairFromSeed(hexToU8a(MINI_SECRET)).publicKey, 42),
    )
  })

  it("takes an expanded sr25519 secret key as it is", () => {
    const pair = sr25519PairFromSeed(hexToU8a(`0x${"07".repeat(32)}`))
    const secretKey = getSubstrateSecretKey(
      ` ${u8aToHex(pair.secretKey).toUpperCase()} `,
      "sr25519",
    )

    expect(u8aToHex(secretKey)).toBe(u8aToHex(pair.secretKey))
    expect(getSubstrateSecretAddress(secretKey, "sr25519")).toBe(encodeAddress(pair.publicKey, 42))
  })

  it("refuses an expanded secret key for ed25519", () => {
    expect(() => getSubstrateSecretKey(`0x${"07".repeat(64)}`, "ed25519")).toThrow(
      SUBSTRATE_SECRET_ED25519_ERROR,
    )
  })

  it.each([
    ["a short key", `0x${"42".repeat(31)}`],
    ["a key without 0x", "42".repeat(32)],
    ["a phrase", "bottom drive obey lake curtain smoke basket hold race lonely fit walk"],
  ])("refuses %s", (_, secret) => {
    expect(() => getSubstrateSecretKey(secret, "sr25519")).toThrow(SUBSTRATE_SECRET_INVALID_ERROR)
  })

  it("imports a key into the keyring, then wipes it", async () => {
    const app = { getIsOnboarded: vi.fn(async () => true) }
    const handler = new AccountsHandler({ app } as never)
    const send = <M extends MessageTypes>(type: M, request: RequestTypes[M]) =>
      handler.handle("1", type, request, {} as Port) as Promise<ResponseTypes[M]>
    let stored: Uint8Array | undefined
    vi.mocked(keyringStore.addAccountKeypair).mockImplementation(async (options) => {
      stored = options.secretKey
      return {
        address: getSubstrateSecretAddress(Uint8Array.from(options.secretKey), "ed25519"),
      } as never
    })

    const address = await send("pri(accounts.add.substrateSecret)", {
      name: "Imported",
      secret: MINI_SECRET,
      curve: "ed25519",
    })

    expect(address).toBe(encodeAddress(ed25519PairFromSeed(hexToU8a(MINI_SECRET)).publicKey, 42))
    expect(keyringStore.addAccountKeypair).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Imported", curve: "ed25519" }),
    )
    expect(stored?.every((byte) => byte === 0)).toBe(true)
  })
})
