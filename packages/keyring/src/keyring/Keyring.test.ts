import {
  addressFromPublicKey,
  base58,
  decodeReceivingAddress,
  deriveKeypair,
  encodeMlDsaReceivingAddress,
  entropyToSeed,
  hex,
  KeypairCurve,
  mnemonicToEntropy,
} from "@taostats-wallet/crypto"
import { beforeAll, describe, expect, it } from "vitest"

import { Keyring } from "./Keyring"

const MNEMONIC = {
  name: "test",
  mnemonic: "test test test test test test test test test test test junk",
  confirmed: true,
}
const DERIVATION_PATH_SUBSTRATE = "//Alice"
const DERIVATION_PATH_ETHEREUM = "m/44'/60'/0'/0/0"
const DERIVATION_PATH_SOLANA = "m/44'/501'/0'/0'"
const CONTACT_ADDRESS = "5DceuTr7XPqw67PNHW9ewzzo2cZ7Cm8HgfjwUqEpd8Mh8QNg"

const MLDSA_MNEMONIC = [...Array(23).fill("abandon"), "art"].join(" ")
const VALID_PASSWORD = " VALID_PASSWORD 😎 "
const WRONG_PASSWORD = " WRONG_PASSWORD 😡 "
const WRONG_PASSWORD_2 = VALID_PASSWORD.trim()

let keyring: Keyring
let mnemonicId: string

describe("keyring", () => {
  beforeAll(async () => {
    keyring = Keyring.create()

    const created = await keyring.addMnemonic(MNEMONIC, VALID_PASSWORD)
    mnemonicId = created.id

    expect("entropy" in created).toBeFalsy()
  })

  it("retrieve mnemonic text", async () => {
    const mnemonic = await keyring.getMnemonicText(mnemonicId, VALID_PASSWORD)
    expect(mnemonic).toEqual(MNEMONIC.mnemonic)
  })

  it("cannot retrieve mnemonic text with wrong password", async () => {
    await expect(() => keyring.getMnemonicText(mnemonicId, WRONG_PASSWORD)).rejects.toThrow(
      "Failed to decrypt data",
    )
    await expect(() => keyring.getMnemonicText(mnemonicId, WRONG_PASSWORD_2)).rejects.toThrow(
      "Failed to decrypt data",
    )
  })

  it("cannot add an account with a wrong password", async () => {
    await expect(() =>
      keyring.addAccountDerive(
        {
          type: "existing-mnemonic",
          mnemonicId,
          curve: "ed25519",
          derivationPath: DERIVATION_PATH_SUBSTRATE,
          name: "My account",
        },
        WRONG_PASSWORD,
      ),
    ).rejects.toThrow("Invalid password")
  })

  it("rejects duplicate mnemonic", async () => {
    await expect(() =>
      keyring.addMnemonic(
        {
          ...MNEMONIC,
          name: "duplicate",
          confirmed: false,
        },
        VALID_PASSWORD,
      ),
    ).rejects.toThrow("Mnemonic already exists")
  })

  it("rejects invalid mnemonic", async () => {
    await expect(() =>
      keyring.addMnemonic(
        {
          ...MNEMONIC,
          name: "duplicate",
          mnemonic: MNEMONIC.mnemonic.replace("junk", "test"),
          confirmed: false,
        },
        VALID_PASSWORD,
      ),
    ).rejects.toThrow("Invalid mnemonic")
  })

  it("add account watch-only", () => {
    keyring.addAccountExternal({
      type: "watch-only",
      address: "D85kXmhRyMQGC7jg59n523H7sb6ZBj3Mn3puusP2TshQLGx",
      name: "My contact",
      isPortfolio: true,
    })

    expect(keyring.getAccount("D85kXmhRyMQGC7jg59n523H7sb6ZBj3Mn3puusP2TshQLGx")).toBeTruthy()
  })

  it("add account contact", () => {
    keyring.addAccountExternal({
      type: "contact",
      address: CONTACT_ADDRESS,
      name: "My contact",
      genesisHash: "0xdeadbeef",
    })

    expect(keyring.getAccount(CONTACT_ADDRESS)).toBeTruthy()
  })

  it("add account ecdsa from secret", () => testAddFromSecret("ecdsa", DERIVATION_PATH_SUBSTRATE))
  it("add account ecdsa from mnemonic", () =>
    testAddFromMnemonic("ecdsa", DERIVATION_PATH_SUBSTRATE))

  it("add account sr25519 from secret", () =>
    testAddFromSecret("sr25519", DERIVATION_PATH_SUBSTRATE))
  it("add account sr25519 from mnemonic", () =>
    testAddFromMnemonic("sr25519", DERIVATION_PATH_SUBSTRATE))

  it("add account ed25519 from secret", () =>
    testAddFromSecret("ed25519", DERIVATION_PATH_SUBSTRATE))
  it("add account ed25519 from mnemonic", () =>
    testAddFromMnemonic("ed25519", DERIVATION_PATH_SUBSTRATE))

  // Ethereum and Solana support was removed: deriving those accounts must fail
  // and must not leave a half-added account behind.
  it.each([
    ["ethereum", DERIVATION_PATH_ETHEREUM],
    ["solana", DERIVATION_PATH_SOLANA],
  ] as const)("rejects deriving a %s account", async (curve, derivationPath) => {
    const accountsBefore = keyring.getAccounts().length

    await expect(
      keyring.addAccountDerive(
        { type: "existing-mnemonic", mnemonicId, curve, derivationPath, name: "My account" },
        VALID_PASSWORD,
      ),
    ).rejects.toThrow("Unsupported curve")

    expect(keyring.getAccounts()).toHaveLength(accountsBefore)
  })

  it("rotating quantum-resistant accounts keep the descriptor they register with", async () => {
    const quantumKeyring = Keyring.create()
    const rotating = await quantumKeyring.addAccountDerive(
      {
        type: "new-mnemonic",
        name: "rotating",
        mnemonicName: "quantum",
        mnemonic: MLDSA_MNEMONIC,
        confirmed: true,
        curve: "bittensor-mldsa65-rotating",
        derivationPath: "",
      },
      VALID_PASSWORD,
    )
    const standard = await quantumKeyring.addAccountDerive(
      {
        type: "existing-mnemonic",
        mnemonicId: quantumKeyring.getMnemonics()[0]!.id,
        name: "standard",
        curve: "bittensor-mldsa65",
        derivationPath: "",
      },
      VALID_PASSWORD,
    )

    if (rotating.type !== "keypair" || standard.type !== "keypair")
      throw new Error("keypair expected")
    expect(rotating.address).not.toBe(standard.address)
    expect(rotating.mlDsaDescriptor).toMatch(/^0x0204[0-9a-f]{128}$/)
    expect(() =>
      encodeMlDsaReceivingAddress(hex.decode(rotating.mlDsaDescriptor!.slice(2))),
    ).not.toThrow()
    expect(standard.mlDsaDescriptor).toBeUndefined()
  })

  it("keeps one Falcon account of each size and mode per phrase, with its descriptor if rotating", async () => {
    const quantumKeyring = Keyring.create()
    const first = await quantumKeyring.addAccountDerive(
      {
        type: "new-mnemonic",
        name: "falcon512",
        mnemonicName: "quantum",
        mnemonic: MLDSA_MNEMONIC,
        confirmed: true,
        curve: "bittensor-falcon512",
        derivationPath: "",
      },
      VALID_PASSWORD,
    )
    const mnemonicId = quantumKeyring.getMnemonics()[0]!.id
    const others = []
    for (const curve of [
      "bittensor-falcon512-rotating",
      "bittensor-falcon1024",
      "bittensor-falcon1024-rotating",
    ] as const)
      others.push(
        await quantumKeyring.addAccountDerive(
          { type: "existing-mnemonic", mnemonicId, name: curve, curve, derivationPath: "" },
          VALID_PASSWORD,
        ),
      )
    const [falcon512Rotating, falcon1024, falcon1024Rotating] = others.map((account) => {
      if (account.type !== "keypair") throw new Error("keypair expected")
      return account
    })
    if (first.type !== "keypair") throw new Error("keypair expected")

    expect(new Set([first, ...others].map((account) => account.address)).size).toBe(4)
    expect(first.mlDsaDescriptor).toBeUndefined()
    expect(falcon1024!.mlDsaDescriptor).toBeUndefined()
    expect(falcon512Rotating!.mlDsaDescriptor).toMatch(/^0x0206[0-9a-f]{128}$/)
    expect(falcon1024Rotating!.mlDsaDescriptor).toMatch(/^0x0208[0-9a-f]{128}$/)
    // the address the keyring shows is the account its receiving address registers
    const { accountId } = decodeReceivingAddress(
      encodeMlDsaReceivingAddress(hex.decode(falcon512Rotating!.mlDsaDescriptor!.slice(2))),
    )
    expect(addressFromPublicKey(accountId, "ss58")).toBe(falcon512Rotating!.address)
  })

  it("can export", async () => {
    const derived = await keyring.addAccountDerive(
      {
        type: "existing-mnemonic",
        mnemonicId,
        curve: "ed25519",
        derivationPath: DERIVATION_PATH_SUBSTRATE,
        name: "My account",
      },
      VALID_PASSWORD,
    )

    const restored = Keyring.load(keyring.toJson())

    expect(JSON.stringify(restored.getAccounts())).toEqual(JSON.stringify(keyring.getAccounts()))

    const restoredMnemonic = await restored.getMnemonicText(mnemonicId, VALID_PASSWORD)
    expect(restoredMnemonic).toEqual(MNEMONIC.mnemonic)

    const originalSecret = await keyring.getAccountSecretKey(derived.address, VALID_PASSWORD)
    const restoredSecret = await restored.getAccountSecretKey(derived.address, VALID_PASSWORD)

    expect(base58.encode(originalSecret)).toEqual(base58.encode(restoredSecret))
  })

  it("drops stored Signet vault accounts on load, keeping everything else", async () => {
    const stored = keyring.toJson()
    const signet = {
      type: "signet",
      address: "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY",
      name: "Old vault",
      genesisHash: "0xdeadbeef",
      url: "https://example.com",
      createdAt: 0,
    }
    const data = { ...stored, accounts: [...stored.accounts, signet] } as typeof stored

    const restored = Keyring.load(data)

    expect(restored.getAccount(signet.address)).toBeNull()
    expect(restored.getAccounts().some((a) => (a.type as string) === "signet")).toBe(false)
    expect(JSON.stringify(restored.getAccounts())).toEqual(JSON.stringify(keyring.getAccounts()))
    // the dropped account doesn't come back when the keyring is saved again
    expect(restored.toJson().accounts).toHaveLength(stored.accounts.length)
    // secrets of the remaining accounts still decrypt
    expect(await restored.getMnemonicText(mnemonicId, VALID_PASSWORD)).toEqual(MNEMONIC.mnemonic)
  })
})

const testAddFromSecret = async (curve: KeypairCurve, derivationPath: string) => {
  const entropy = mnemonicToEntropy(MNEMONIC.mnemonic)
  const seed = await entropyToSeed(entropy, curve)
  const pair = deriveKeypair(seed, derivationPath, curve)

  await keyring.addAccountKeypair(
    {
      curve,
      secretKey: pair.secretKey,
      name: "My account",
    },
    VALID_PASSWORD,
  )

  expect(keyring.getAccount(pair.address)).toBeTruthy()
  expect(() => keyring.removeAccount(pair.address)).not.toThrow()
  expect(keyring.getAccount(pair.address)).toBeNull()
}

const testAddFromMnemonic = async (curve: KeypairCurve, derivationPath: string) => {
  const { address } = await keyring.addAccountDerive(
    {
      type: "existing-mnemonic",
      mnemonicId,
      curve,
      derivationPath,
      name: "My account",
    },
    VALID_PASSWORD,
  )

  expect(keyring.getAccount(address)).toBeTruthy()
  expect(() => keyring.removeAccount(address)).not.toThrow()
  expect(keyring.getAccount(address)).toBeNull()
}
