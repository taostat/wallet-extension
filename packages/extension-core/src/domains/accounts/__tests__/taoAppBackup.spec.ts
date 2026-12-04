import { hexToU8a, u8aToHex } from "@polkadot/util"
import {
  cryptoWaitReady,
  ed25519PairFromSeed,
  encodeAddress,
  mnemonicToMiniSecret,
  sr25519PairFromSeed,
} from "@polkadot/util-crypto"
import { addressFromPublicKey, getPublicKeyFromSecret } from "@taostats-wallet/crypto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

import type { MessageTypes, RequestTypes, ResponseTypes } from "../../../types"
import type { Port } from "../../../types/base"
import { keyringStore } from "../../keyring/store"
import AccountsHandler from "../handler"
import {
  clearTaoAppAccounts,
  readTaoAppBackup,
  TAO_APP_BACKUP_INVALID_ERROR,
  TAO_APP_BACKUP_PASSWORD_ERROR,
  toTaoAppBackupAccount,
} from "../taoAppBackup"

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
    addAccountDerive: vi.fn(),
    addAccountKeypair: vi.fn(),
    addAccountExternal: vi.fn(),
  },
}))

// public test phrases only
const DEV_PHRASE = "bottom drive obey lake curtain smoke basket hold race lonely fit walk"
const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")
const SEED = `0x${"29".repeat(32)}`
const MINI_SECRET = `0x${"42".repeat(32)}`
const PASSWORD = "Backup-Pass1!"
const ITERATIONS = 10_000

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64")

/** Seals a vault the way tao.app writes a .tawb: PBKDF2-SHA256, then AES-GCM */
const makeBackup = async (
  accounts: unknown[],
  { password = PASSWORD, iterations = ITERATIONS } = {},
) => {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const passwordKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  )
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    passwordKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  )
  const plaintext = { version: 2, updatedAt: "", settings: {}, accounts, permissions: {} }
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(plaintext)),
  )
  return JSON.stringify({
    format: "taoapp-wallet-backup",
    version: 2,
    createdAt: "2026-12-04T00:00:00.000Z",
    accountCount: accounts.length,
    vault: {
      version: 1,
      updatedAt: "",
      kdf: { algorithm: "PBKDF2", hash: "SHA-256", iterations, salt: toBase64(salt) },
      cipher: { algorithm: "AES-GCM", iv: toBase64(iv) },
      ciphertext: toBase64(new Uint8Array(ciphertext)),
    },
  })
}

const ss58 = (publicKey: Uint8Array) => encodeAddress(publicKey, 42)

type Addresses = Record<string, string>
let addresses: Addresses
let expandedSecret: string

const account = (id: string, cryptoType: string | undefined, signer: object, address?: string) => ({
  id,
  label: `Account ${id}`,
  address: address ?? addresses[id],
  createdAt: "",
  ...(cryptoType ? { cryptoType } : {}),
  signer,
})

const allAccounts = () => [
  // no cryptoType: tao.app accounts from before it had other types
  account("phrase-sr", undefined, { kind: "software", mnemonic: DEV_PHRASE }),
  account("phrase-ed", "ed25519", { kind: "software", mnemonic: ` ${DEV_PHRASE}  ` }),
  account("seed-sr", "sr25519", { kind: "software", mnemonic: MINI_SECRET }),
  account("seed-ed", "ed25519", { kind: "software", mnemonic: MINI_SECRET }),
  account("expanded-sr", "sr25519", { kind: "software", mnemonic: expandedSecret }),
  account("mldsa-seed", "mldsa65-fixed", {
    kind: "software",
    recovery: { kind: "seed", seedHex: SEED },
  }),
  account("mldsa-phrase", "mldsa65-rotating", {
    kind: "software",
    recovery: { kind: "mnemonic", phrase: ABANDON_ART },
  }),
  account("watched", "sr25519", { kind: "watch_only" }, addresses["phrase-sr"]),
  account("ledger", "sr25519", { kind: "ledger", derivationPath: "" }, addresses["seed-sr"]),
  account("multisig", "sr25519", { kind: "multisig" }, addresses["seed-sr"]),
  account("pure", "sr25519", { kind: "pure_proxy" }, addresses["seed-sr"]),
  account(
    "hashed",
    "sr25519-hashed",
    { kind: "software", recovery: { kind: "seed", seedHex: SEED } },
    addresses["seed-sr"],
  ),
  account("mismatch", "sr25519", { kind: "software", mnemonic: DEV_PHRASE }, addresses["seed-sr"]),
  account("not-bip39", "sr25519", { kind: "software", mnemonic: "//Alice" }, addresses["seed-sr"]),
]

beforeAll(async () => {
  await cryptoWaitReady()
  const devSeed = mnemonicToMiniSecret(DEV_PHRASE)
  const mini = hexToU8a(MINI_SECRET)
  const expanded = sr25519PairFromSeed(hexToU8a(`0x${"07".repeat(32)}`))
  expandedSecret = u8aToHex(expanded.secretKey)
  addresses = {
    "phrase-sr": ss58(sr25519PairFromSeed(devSeed).publicKey),
    "phrase-ed": ss58(ed25519PairFromSeed(devSeed).publicKey),
    "seed-sr": ss58(sr25519PairFromSeed(mini).publicKey),
    "seed-ed": ss58(ed25519PairFromSeed(mini).publicKey),
    "expanded-sr": ss58(expanded.publicKey),
    // subtensor's account ids for these recoveries, as in quantumRecovery.spec.ts
    "mldsa-seed": ss58(
      hexToU8a("0x6c8d252bcd9eab684fd80682b6b94002702280fb99fb6df5b5f0354be93e1ab6"),
    ),
    "mldsa-phrase": ss58(
      hexToU8a("0x6a5d7aeb69015e323b30f0af8c6f42ba2c048163c856a6cf4eb0f7ef31627633"),
    ),
  }
})

describe("tao.app backup", () => {
  it("reads every account, giving each the account its secret derives", async () => {
    const accounts = await readTaoAppBackup(await makeBackup(allAccounts()), PASSWORD)
    const byId = Object.fromEntries(accounts.map((a) => [a.id, a]))

    expect(byId["phrase-sr"]).toMatchObject({
      name: "Account phrase-sr",
      type: "sr25519",
      skipReason: null,
      secret: { kind: "phrase", curve: "sr25519", mnemonic: DEV_PHRASE },
    })
    expect(byId["phrase-ed"]!.secret).toEqual({
      kind: "phrase",
      curve: "ed25519",
      mnemonic: DEV_PHRASE,
    })
    for (const id of ["seed-sr", "seed-ed", "expanded-sr"]) {
      const { secret, address } = byId[id]!
      expect(secret?.kind).toBe("key")
      if (secret?.kind !== "key") continue
      const publicKey = getPublicKeyFromSecret(secret.secretKey, secret.curve)
      expect(addressFromPublicKey(publicKey, "ss58")).toBe(address)
    }
    expect(byId["mldsa-seed"]!.secret).toEqual({
      kind: "quantum",
      curve: "bittensor-mldsa65",
      recovery: { kind: "seed", seedHex: SEED },
    })
    expect(byId["mldsa-phrase"]!.secret).toEqual({
      kind: "quantum",
      curve: "bittensor-mldsa65-rotating",
      recovery: { kind: "mnemonic", phrase: ABANDON_ART },
    })
    expect(byId["watched"]!.secret).toEqual({ kind: "watched" })
  })

  it("lists the accounts it can't import, with the reason", async () => {
    const accounts = await readTaoAppBackup(await makeBackup(allAccounts()), PASSWORD)
    const reasons = Object.fromEntries(accounts.map((a) => [a.id, a.skipReason]))

    expect(reasons).toMatchObject({
      "ledger": "ledger",
      "multisig": "multisig",
      "pure": "proxy",
      "hashed": "hashed",
      // a secret that doesn't give the account's address is never imported
      "mismatch": "mismatch",
      "not-bip39": "unsupported",
    })
    for (const id of Object.keys(reasons))
      if (reasons[id]) expect(accounts.find((a) => a.id === id)!.secret).toBeNull()
  })

  it("refuses a wrong password", async () => {
    await expect(readTaoAppBackup(await makeBackup(allAccounts()), "wrong")).rejects.toThrow(
      TAO_APP_BACKUP_PASSWORD_ERROR,
    )
  })

  it.each([
    ["JSON that isn't a backup", JSON.stringify({ encoded: "", encoding: {} })],
    ["text that isn't JSON", "taoapp-wallet-backup"],
  ])("refuses %s", async (_, text) => {
    await expect(readTaoAppBackup(text, PASSWORD)).rejects.toThrow(TAO_APP_BACKUP_INVALID_ERROR)
  })

  it("refuses a key derivation it would hang on", async () => {
    const backup = JSON.parse(await makeBackup([]))
    backup.vault.kdf.iterations = 50_000_000

    await expect(readTaoAppBackup(JSON.stringify(backup), PASSWORD)).rejects.toThrow(
      TAO_APP_BACKUP_INVALID_ERROR,
    )
  })

  it("keeps secrets from the UI and wipes keys after use", async () => {
    const accounts = await readTaoAppBackup(await makeBackup(allAccounts()), PASSWORD)
    const key = accounts.find((a) => a.id === "seed-sr")!.secret

    expect(accounts.map(toTaoAppBackupAccount).every((a) => !("secret" in a))).toBe(true)
    clearTaoAppAccounts(accounts)
    expect(key?.kind === "key" && key.secretKey.every((byte) => byte === 0)).toBe(true)
  })
})

describe("tao.app backup import", () => {
  const password = { getPassword: vi.fn(async () => "session-hash") }
  const app = { getIsOnboarded: vi.fn(async () => true) }
  const handler = new AccountsHandler({ password, app } as never)
  const send = <M extends MessageTypes>(type: M, request: RequestTypes[M]) =>
    handler.handle("1", type, request, {} as Port) as Promise<ResponseTypes[M]>

  beforeEach(() => {
    vi.mocked(keyringStore.getAccount)
      .mockReset()
      .mockResolvedValue(null as never)
    for (const fn of ["addAccountDerive", "addAccountKeypair", "addAccountExternal"] as const)
      vi.mocked(keyringStore[fn])
        .mockReset()
        .mockImplementation(async (options: never) => ({
          address: (options as { address?: string }).address ?? "5Imported",
          type: "keypair",
        }))
  })

  it("previews the accounts without their secrets, marking the ones the wallet has", async () => {
    vi.mocked(keyringStore.getAccount).mockImplementation(
      async (address: string) => (address === addresses["seed-ed"] ? { address } : null) as never,
    )

    const { accounts } = await send("pri(accounts.taoAppBackup.read)", {
      backup: await makeBackup(allAccounts()),
      password: PASSWORD,
    })

    expect(JSON.stringify(accounts)).not.toContain(DEV_PHRASE.split(" ")[0])
    expect(JSON.stringify(accounts)).not.toContain(MINI_SECRET.slice(2))
    expect(accounts.find((a) => a.id === "seed-ed")).toMatchObject({ exists: true })
    expect(accounts.find((a) => a.id === "seed-sr")).toMatchObject({ exists: false })
  })

  it("imports only the chosen accounts it can hold and doesn't have", async () => {
    vi.mocked(keyringStore.getAccount).mockImplementation(
      async (address: string) => (address === addresses["seed-ed"] ? { address } : null) as never,
    )

    await send("pri(accounts.taoAppBackup.import)", {
      backup: await makeBackup(allAccounts()),
      password: PASSWORD,
      ids: ["phrase-sr", "seed-sr", "seed-ed", "mldsa-seed", "watched", "ledger", "mismatch"],
    })

    expect(keyringStore.addAccountDerive).toHaveBeenCalledTimes(1)
    expect(keyringStore.addAccountDerive).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "new-mnemonic",
        mnemonic: DEV_PHRASE,
        curve: "sr25519",
        derivationPath: "",
        name: "Account phrase-sr",
        // so the wallet asks the user to back it up
        confirmed: false,
      }),
    )
    // seed-sr and the quantum-resistant seed; seed-ed is already in the wallet
    expect(vi.mocked(keyringStore.addAccountKeypair).mock.calls.map(([o]) => o.curve)).toEqual([
      "sr25519",
      "bittensor-mldsa65",
    ])
    expect(keyringStore.addAccountExternal).toHaveBeenCalledWith({
      type: "watch-only",
      name: "Account watched",
      address: addresses["phrase-sr"],
      isPortfolio: true,
    })
  })
})
