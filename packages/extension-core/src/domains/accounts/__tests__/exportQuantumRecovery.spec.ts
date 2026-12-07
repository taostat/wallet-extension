import { hex } from "@taostats-wallet/crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { MessageTypes, RequestTypes, ResponseTypes } from "../../../types"
import type { Port } from "../../../types/base"
import { keyringStore } from "../../keyring/store"
import AccountsHandler from "../handler"
import { parseQuantumRecovery } from "../quantumRecovery"

vi.mock("../../../libs/Handler", () => ({
  ExtensionHandler: class {
    stores: unknown
    constructor(stores: unknown) {
      this.stores = stores
    }
  },
}))
vi.mock("../../../libs/Analytics", () => ({ walletAnalytics: { capture: vi.fn() } }))
vi.mock("../../keyring/store", () => ({
  keyringStore: {
    getAccount: vi.fn(),
    getAccountSecretKey: vi.fn(),
    getMnemonicText: vi.fn(),
  },
}))

const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")
const ABANDON_ABOUT = [...Array(11).fill("abandon"), "about"].join(" ")
const SEED = `0x${"29".repeat(32)}` as const

const password = {
  checkPassword: vi.fn(async (pw: string) => {
    if (pw !== "pass") throw new Error("Incorrect password")
  }),
  getPassword: vi.fn(async () => "session-hash"),
}
const handler = new AccountsHandler({ password } as never)
const send = <M extends MessageTypes>(type: M, request: RequestTypes[M]) =>
  handler.handle("1", type, request, {} as Port) as Promise<ResponseTypes[M]>

const exportRecovery = (passwordAttempt = "pass") =>
  send("pri(accounts.export.quantumRecovery)", { address: "5Fake", password: passwordAttempt })

const account = (fields: Record<string, unknown>) =>
  vi.mocked(keyringStore.getAccount).mockResolvedValue({
    type: "keypair",
    curve: "bittensor-falcon512",
    address: "5Fake",
    name: "Falcon",
    createdAt: 0,
    ...fields,
  } as never)

describe("quantum-resistant recovery export", () => {
  beforeEach(() => {
    vi.mocked(keyringStore.getAccountSecretKey).mockReset()
    vi.mocked(keyringStore.getMnemonicText).mockReset()
  })

  it("exports an account imported from a seed as that seed, with its type", async () => {
    account({})
    const secretKey = hex.decode(SEED.slice(2))
    vi.mocked(keyringStore.getAccountSecretKey).mockResolvedValue(secretKey)

    const { exported } = await exportRecovery()

    expect(JSON.parse(exported)).toEqual({
      cryptoType: "falcon512-fixed",
      recovery: { kind: "seed", seedHex: SEED },
    })
    expect(parseQuantumRecovery(exported)).toEqual({
      curve: "bittensor-falcon512",
      recovery: { kind: "seed", seedHex: SEED },
    })
    // read with the session password hash, then wiped
    expect(keyringStore.getAccountSecretKey).toHaveBeenCalledWith("5Fake", "session-hash")
    expect(secretKey.every((byte) => byte === 0)).toBe(true)
  })

  it("exports an account with a recovery phrase as that phrase", async () => {
    account({ curve: "bittensor-mldsa65-rotating", mnemonicId: "m1", derivationPath: "" })
    vi.mocked(keyringStore.getMnemonicText).mockResolvedValue(ABANDON_ART)

    const { exported } = await exportRecovery()

    expect(parseQuantumRecovery(exported)).toEqual({
      curve: "bittensor-mldsa65-rotating",
      recovery: { kind: "mnemonic", phrase: ABANDON_ART },
    })
    expect(keyringStore.getAccountSecretKey).not.toHaveBeenCalled()
  })

  it("falls back to the seed when the phrase isn't one a recovery export holds", async () => {
    account({ mnemonicId: "m1", derivationPath: "" })
    vi.mocked(keyringStore.getMnemonicText).mockResolvedValue(ABANDON_ABOUT)
    vi.mocked(keyringStore.getAccountSecretKey).mockResolvedValue(hex.decode(SEED.slice(2)))

    const { exported } = await exportRecovery()

    expect(parseQuantumRecovery(exported).recovery).toEqual({ kind: "seed", seedHex: SEED })
  })

  it("refuses a wrong password before reading anything", async () => {
    account({})

    await expect(exportRecovery("wrong")).rejects.toThrow("Incorrect password")
    expect(keyringStore.getAccountSecretKey).not.toHaveBeenCalled()
  })

  it("refuses an account that isn't quantum-resistant", async () => {
    account({ curve: "sr25519" })

    await expect(exportRecovery()).rejects.toThrow("Not a quantum-resistant account")
    expect(keyringStore.getAccountSecretKey).not.toHaveBeenCalled()
  })
})
