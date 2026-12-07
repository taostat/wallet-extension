import { stringToU8a, u8aToString } from "@polkadot/util"
import { jsonDecrypt, jsonEncrypt } from "@polkadot/util-crypto"
import { hex } from "@taostats-wallet/crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { MessageTypes, RequestTypes, ResponseTypes } from "../../../types"
import type { Port } from "../../../types/base"
import { keyringStore } from "../../keyring/store"
import { withPjsKeyringPair } from "../../keyring/withPjsKeyringPair"
import AccountsHandler from "../handler"
import {
  decryptQuantumAccountsJson,
  encryptQuantumAccountsJson,
  getQuantumAccountsJson,
  QUANTUM_ACCOUNTS_JSON_CONTENT,
  QUANTUM_ACCOUNTS_JSON_INVALID_ERROR,
  QuantumAccountsJson,
  QuantumAccountsJsonEntry,
} from "../quantumAccountsJson"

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
    getAccounts: vi.fn(),
    getAccount: vi.fn(),
    getAccountSecretKey: vi.fn(),
    getMnemonicText: vi.fn(),
  },
}))
vi.mock("../../keyring/withPjsKeyringPair", () => ({ withPjsKeyringPair: vi.fn() }))

const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")
const ABANDON_ABOUT = [...Array(11).fill("abandon"), "about"].join(" ")
const SEED = `0x${"29".repeat(32)}` as const

const ENTRIES: QuantumAccountsJsonEntry[] = [
  {
    address: "5Phrase",
    name: "ML-DSA",
    curve: "bittensor-mldsa65",
    recovery: { kind: "mnemonic", phrase: ABANDON_ART },
  },
  {
    address: "5Seed",
    name: "Falcon",
    curve: "bittensor-falcon512-rotating",
    recovery: { kind: "seed", seedHex: SEED },
  },
]

describe("quantum-resistant accounts JSON section", () => {
  it("round-trips accounts with the file password, listing only addresses and names", () => {
    const section = encryptQuantumAccountsJson(ENTRIES, "export-pw")

    expect(section.accounts).toEqual([
      { address: "5Phrase", name: "ML-DSA" },
      { address: "5Seed", name: "Falcon" },
    ])
    expect(section.encoding.content).toEqual([QUANTUM_ACCOUNTS_JSON_CONTENT])
    // no secret in the clear
    expect(JSON.stringify(section)).not.toContain("abandon")
    expect(JSON.stringify(section)).not.toContain("2929")

    expect(decryptQuantumAccountsJson(section, "export-pw")).toEqual(ENTRIES)
  })

  it("stores each account as a standard recovery export", () => {
    const section = encryptQuantumAccountsJson(ENTRIES, "export-pw")
    const plaintext = JSON.parse(u8aToString(jsonDecrypt(section, "export-pw")))

    expect(plaintext).toEqual([
      {
        address: "5Phrase",
        name: "ML-DSA",
        cryptoType: "mldsa65-fixed",
        recovery: { kind: "mnemonic", phrase: ABANDON_ART },
      },
      {
        address: "5Seed",
        name: "Falcon",
        cryptoType: "falcon512-rotating",
        recovery: { kind: "seed", seedHex: SEED },
      },
    ])
  })

  it("refuses a wrong password", () => {
    const section = encryptQuantumAccountsJson(ENTRIES, "export-pw")
    expect(() => decryptQuantumAccountsJson(section, "wrong")).toThrow()
  })

  it("refuses an entry it doesn't fully understand", () => {
    const encrypt = (plaintext: unknown) =>
      ({
        ...jsonEncrypt(
          stringToU8a(JSON.stringify(plaintext)),
          [QUANTUM_ACCOUNTS_JSON_CONTENT],
          "pw",
        ),
        accounts: [],
      }) as QuantumAccountsJson

    const valid = {
      address: "5Seed",
      name: "Falcon",
      cryptoType: "falcon512-fixed",
      recovery: { kind: "seed", seedHex: SEED },
    }
    expect(decryptQuantumAccountsJson(encrypt([valid]), "pw")).toHaveLength(1)

    for (const bad of [
      { ...valid, extra: true },
      { ...valid, name: undefined },
      { ...valid, cryptoType: "sr25519" },
      { ...valid, recovery: { kind: "seed", seedHex: "0x1234" } },
    ])
      expect(() => decryptQuantumAccountsJson(encrypt([bad]), "pw")).toThrow()

    expect(() => decryptQuantumAccountsJson(encrypt({ not: "a list" }), "pw")).toThrow(
      QUANTUM_ACCOUNTS_JSON_INVALID_ERROR,
    )
  })

  it("finds the section in a file, and only a well-formed one", () => {
    const section = encryptQuantumAccountsJson(ENTRIES, "export-pw")

    expect(getQuantumAccountsJson({ accounts: [] })).toBeUndefined()
    expect(getQuantumAccountsJson({ accounts: [], quantumAccounts: section })).toBe(section)
    expect(() =>
      getQuantumAccountsJson({ quantumAccounts: { ...section, encoding: { content: ["pkcs8"] } } }),
    ).toThrow(QUANTUM_ACCOUNTS_JSON_INVALID_ERROR)
    expect(() => getQuantumAccountsJson({ quantumAccounts: "nope" })).toThrow(
      QUANTUM_ACCOUNTS_JSON_INVALID_ERROR,
    )
  })
})

describe("export all accounts", () => {
  const password = {
    checkPassword: vi.fn(async (pw: string) => {
      if (pw !== "pass") throw new Error("Incorrect password")
    }),
    getPassword: vi.fn(async () => "session-hash"),
  }
  const handler = new AccountsHandler({ password } as never)
  const send = <M extends MessageTypes>(type: M, request: RequestTypes[M]) =>
    handler.handle("1", type, request, {} as Port) as Promise<ResponseTypes[M]>

  const exportAll = (passwordAttempt = "pass") =>
    send("pri(accounts.export.all)", { password: passwordAttempt, exportPw: "export-pw" })

  const SR25519 = { type: "keypair", curve: "sr25519", address: "5Sr", name: "Sr", createdAt: 0 }
  const PHRASE_ACCOUNT = {
    type: "keypair",
    curve: "bittensor-mldsa65",
    address: "5Phrase",
    name: "ML-DSA",
    createdAt: 0,
    mnemonicId: "m1",
    derivationPath: "",
  }
  const SEED_ACCOUNT = {
    type: "keypair",
    curve: "bittensor-falcon512-rotating",
    address: "5Seed",
    name: "Falcon",
    createdAt: 0,
  }

  beforeEach(() => {
    vi.mocked(keyringStore.getAccountSecretKey).mockReset()
    vi.mocked(keyringStore.getMnemonicText).mockReset()
    vi.mocked(withPjsKeyringPair).mockReset()
    vi.mocked(withPjsKeyringPair).mockImplementation(
      async (address) =>
        ({
          ok: true,
          err: false,
          val: {
            address,
            meta: { name: "Sr" },
            encoded: "xx",
            encoding: { content: ["pkcs8", "sr25519"], type: ["none"], version: "3" },
          },
        }) as never,
    )
  })

  it("adds the quantum-resistant accounts in their own section", async () => {
    vi.mocked(keyringStore.getAccounts).mockResolvedValue([
      SR25519,
      PHRASE_ACCOUNT,
      SEED_ACCOUNT,
    ] as never)
    vi.mocked(keyringStore.getMnemonicText).mockResolvedValue(ABANDON_ART)
    const secretKey = hex.decode(SEED.slice(2))
    vi.mocked(keyringStore.getAccountSecretKey).mockResolvedValue(secretKey)

    const { exportedJson } = await exportAll()

    // the pjs batch still holds only the pjs-compatible account
    expect(exportedJson.accounts.map((a) => a.address)).toEqual(["5Sr"])
    expect(withPjsKeyringPair).toHaveBeenCalledTimes(1)

    const section = getQuantumAccountsJson(exportedJson)
    expect(section).toBeDefined()
    expect(decryptQuantumAccountsJson(section!, "export-pw")).toEqual(ENTRIES)

    // read with the session password hash, then wiped
    expect(keyringStore.getMnemonicText).toHaveBeenCalledWith("m1", "session-hash")
    expect(keyringStore.getAccountSecretKey).toHaveBeenCalledWith("5Seed", "session-hash")
    expect(secretKey.every((byte) => byte === 0)).toBe(true)
  })

  it("exports a file without quantum-resistant accounts as before", async () => {
    vi.mocked(keyringStore.getAccounts).mockResolvedValue([SR25519] as never)

    const { exportedJson } = await exportAll()

    expect(exportedJson).not.toHaveProperty("quantumAccounts")
    expect(keyringStore.getAccountSecretKey).not.toHaveBeenCalled()
  })

  it("refuses a wrong password before reading anything", async () => {
    vi.mocked(keyringStore.getAccounts).mockResolvedValue([SEED_ACCOUNT] as never)

    await expect(exportAll("wrong")).rejects.toThrow("Incorrect password")
    expect(keyringStore.getAccountSecretKey).not.toHaveBeenCalled()
  })
})

describe("export one quantum-resistant account as JSON", () => {
  const password = {
    checkPassword: vi.fn(async (pw: string) => {
      if (pw !== "pass") throw new Error("Incorrect password")
    }),
    getPassword: vi.fn(async () => "session-hash"),
  }
  const handler = new AccountsHandler({ password } as never)
  const send = <M extends MessageTypes>(type: M, request: RequestTypes[M]) =>
    handler.handle("1", type, request, {} as Port) as Promise<ResponseTypes[M]>

  const exportOne = (passwordAttempt = "pass") =>
    send("pri(accounts.export.quantumJson)", {
      address: "5Seed",
      password: passwordAttempt,
      exportPw: "export-pw",
    })

  beforeEach(() => {
    vi.mocked(keyringStore.getAccount).mockReset()
    vi.mocked(keyringStore.getAccountSecretKey).mockReset()
    vi.mocked(keyringStore.getMnemonicText).mockReset()
  })

  it("exports the account alone, in the export-all format, with its name", async () => {
    vi.mocked(keyringStore.getAccount).mockResolvedValue({
      type: "keypair",
      curve: "bittensor-falcon512-rotating",
      address: "5Seed",
      name: "Falcon",
      createdAt: 0,
    } as never)
    const secretKey = hex.decode(SEED.slice(2))
    vi.mocked(keyringStore.getAccountSecretKey).mockResolvedValue(secretKey)

    const { exportedJson } = await exportOne()

    // an empty pjs batch that still opens with the file's password
    expect(exportedJson.accounts).toEqual([])
    expect(JSON.parse(u8aToString(jsonDecrypt(exportedJson, "export-pw")))).toEqual([])

    const section = getQuantumAccountsJson(exportedJson)
    expect(section?.accounts).toEqual([{ address: "5Seed", name: "Falcon" }])
    expect(decryptQuantumAccountsJson(section!, "export-pw")).toEqual([ENTRIES[1]])
    expect(JSON.stringify(exportedJson)).not.toContain("2929")

    expect(keyringStore.getAccountSecretKey).toHaveBeenCalledWith("5Seed", "session-hash")
    expect(secretKey.every((byte) => byte === 0)).toBe(true)
  })

  it("falls back to the seed when the phrase isn't a 24-word one", async () => {
    vi.mocked(keyringStore.getAccount).mockResolvedValue({
      type: "keypair",
      curve: "bittensor-falcon512-rotating",
      address: "5Seed",
      name: "Falcon",
      createdAt: 0,
      mnemonicId: "m1",
      derivationPath: "",
    } as never)
    vi.mocked(keyringStore.getMnemonicText).mockResolvedValue(ABANDON_ABOUT)
    vi.mocked(keyringStore.getAccountSecretKey).mockResolvedValue(hex.decode(SEED.slice(2)))

    const { exportedJson } = await exportOne()

    const [entry] = decryptQuantumAccountsJson(getQuantumAccountsJson(exportedJson)!, "export-pw")
    expect(entry.recovery).toEqual({ kind: "seed", seedHex: SEED })
  })

  it("refuses a wrong password before reading anything", async () => {
    await expect(exportOne("wrong")).rejects.toThrow("Incorrect password")
    expect(keyringStore.getAccount).not.toHaveBeenCalled()
    expect(keyringStore.getAccountSecretKey).not.toHaveBeenCalled()
  })

  it("refuses an account that isn't quantum-resistant", async () => {
    vi.mocked(keyringStore.getAccount).mockResolvedValue({
      type: "keypair",
      curve: "sr25519",
      address: "5Seed",
      name: "Sr",
      createdAt: 0,
    } as never)

    await expect(exportOne()).rejects.toThrow("Not a quantum-resistant account")
    expect(keyringStore.getAccountSecretKey).not.toHaveBeenCalled()
  })
})
