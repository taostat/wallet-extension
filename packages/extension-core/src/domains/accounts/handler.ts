import { ResponseAccountsExport } from "@polkadot/extension-base/background/types"
import { KeyringPair$Json } from "@polkadot/keyring/types"
import { KeyringPairs$Json } from "@polkadot/ui-keyring/types"
import { assert, objectSpread, stringToU8a, u8aToHex } from "@polkadot/util"
import { jsonEncrypt } from "@polkadot/util-crypto"
import {
  addressFromMnemonic,
  addressFromPublicKey,
  base64,
  encryptTaostatsAppImport,
  getAccountPlatformFromAddress,
  getPublicKeyFromSecret,
  isMlDsaMnemonic,
  isQuantumCurve,
  KeypairCurve,
  QuantumCurve,
} from "@taostats-wallet/crypto"
import {
  AccountKeypair,
  AccountType,
  AddAccountKeypairOptions,
  isAccountBittensorQuantum,
} from "@taostats-wallet/keyring"
import { log } from "extension-shared"
import { combineLatest } from "rxjs"

import type { MessageTypes, RequestTypes, ResponseType } from "../../types"
import type { QuantumRecovery } from "./quantumRecovery"
import type { TaoAppAccount, TaoAppAccountSecret } from "./taoAppBackup"
import type {
  RequestAccountContactUpdate,
  RequestAccountCreateFromJson,
  RequestAccountExport,
  RequestAccountExportAll,
  RequestAccountExportQuantumRecovery,
  RequestAccountExternalSetIsPortfolio,
  RequestAccountForget,
  RequestAccountRename,
  RequestAccountsCatalogAction,
  RequestAccountTaostatsAppImport,
  RequestAddAccountDerive,
  RequestAddAccountExternal,
  RequestAddAccountKeypair,
  RequestAddAccountQuantumRecovery,
  RequestAddAccountSubstrateSecret,
  RequestAddressLookup,
  RequestNextDerivationPath,
  RequestTaoAppBackupImport,
  RequestTaoAppBackupRead,
  ResponseAccountExport,
  ResponseAccountExportQuantumRecovery,
  ResponseAccountTaostatsAppImport,
  ResponseTaoAppBackupRead,
} from "./types"
import { genericAsyncSubscription } from "../../handlers/subscriptions"
import { walletAnalytics } from "../../libs/Analytics"
import { ExtensionHandler } from "../../libs/Handler"
import { Port } from "../../types/base"
import { getSecretKeyFromPjsJson } from "../keyring/getSecretKeyFromPjsJson"
import { keyringStore } from "../keyring/store"
import { getNextDerivationPathForMnemonicId } from "../keyring/utils"
import { withPjsKeyringPair } from "../keyring/withPjsKeyringPair"
import { sortAccounts } from "./helpers"
import { encryptQuantumAccountsJson, QuantumAccountsJsonEntry } from "./quantumAccountsJson"
import { formatQuantumRecoveryExport } from "./quantumRecovery"
import { getQuantumRecoveryMaster } from "./quantumRecoveryKey"
import { AccountsCatalogData, emptyCatalog } from "./store.catalog"
import {
  getSubstrateSecretAddress,
  getSubstrateSecretKey,
  isSubstrateSecretCurve,
} from "./substrateSecret"
import { clearTaoAppAccounts, readTaoAppBackup, toTaoAppBackupAccount } from "./taoAppBackup"

// existing values for the method field, prior to keyring migration
type AnalyticsAccountMethod =
  | "derived"
  | "seed"
  | "privateKey"
  | "json"
  | "qr"
  | "hardware"
  | "watched"

export default class AccountsHandler extends ExtensionHandler {
  private async captureAccountCreateEvent(
    address: string,
    method: AccountType | AnalyticsAccountMethod,
  ) {
    let type = "unknown"
    try {
      type = getAccountPlatformFromAddress(address)

      // match with legacy naming
      if (type === "polkadot") type = "substrate"
    } catch (e) {
      log.warn("Unknown encoding for address", address)
    }

    // match with legacy naming
    if (method === "ledger-polkadot") method = "hardware"
    if (method === "ledger-ethereum") method = "hardware"
    if (method === "polkadot-vault") method = "qr"
    if (method === "watch-only") method = "watched"

    walletAnalytics.capture("account create", {
      type,
      method,
      isOnboarded: await this.stores.app.getIsOnboarded(),
    })
  }

  private async accountCreateJson({
    unlockedPairs,
  }: RequestAccountCreateFromJson): Promise<string[]> {
    const password = await this.stores.password.getPassword()
    assert(password, "Not logged in")

    const options: AddAccountKeypairOptions[] = unlockedPairs.map((json) => {
      return {
        name: json.meta?.name || "Json Import",
        curve: json.encoding.content[1] as KeypairCurve,
        secretKey: getSecretKeyFromPjsJson(json, ""),
      }
    })

    const accounts = await keyringStore.addAccountKeypairMulti(options)

    return accounts.map((a) => {
      if (a.type === "keypair") this.captureAccountCreateEvent(a.address, "json")
      return a.address
    })
  }

  private async accountForget({ address }: RequestAccountForget): Promise<boolean> {
    const account = await keyringStore.getAccount(address)
    assert(account, "Unable to find account")

    walletAnalytics.capture("account forget", {
      type: account.type,
      curve: account.type === "keypair" ? account.curve : undefined,
    })

    await keyringStore.removeAccount(address)

    // remove associated authorizations
    this.stores.sites.forgetAccount(address)

    // remove from accounts catalog store (sorting, folders)
    this.stores.accountsCatalog.syncAccounts(await keyringStore.getAccounts())

    return true
  }

  private async accountExport({
    address,
    password,
    exportPw,
  }: RequestAccountExport): Promise<ResponseAccountExport> {
    await this.stores.password.checkPassword(password)

    if (isAccountBittensorQuantum(await keyringStore.getAccount(address)))
      throw new Error("Quantum-resistant accounts are backed up with their recovery phrase only")

    const { err, val } = await withPjsKeyringPair(address, async (pair) => {
      walletAnalytics.capture("account export", { type: pair.type, mode: "json" })

      return {
        exportedJson: pair.toJson(exportPw),
      }
    })
    if (err) throw new Error(val as string)
    return val
  }

  /**
   * A quantum-resistant account's recovery export: its recovery phrase if the wallet keeps one,
   * otherwise the 32-byte seed its keys come from (all an account imported from a seed has).
   */
  private async accountExportQuantumRecovery({
    address,
    password,
  }: RequestAccountExportQuantumRecovery): Promise<ResponseAccountExportQuantumRecovery> {
    await this.stores.password.checkPassword(password)

    // secrets are encrypted with the session password hash, not the plaintext
    const passwordHash = await this.stores.password.getPassword()
    assert(passwordHash, "Unauthorised")

    const account = await keyringStore.getAccount(address)
    assert(isAccountBittensorQuantum(account), "Not a quantum-resistant account")

    walletAnalytics.capture("account export", { type: account.curve, mode: "recovery" })

    return {
      exported: formatQuantumRecoveryExport(
        account.curve,
        await this.getQuantumRecovery(account, passwordHash),
      ),
    }
  }

  private async getQuantumRecovery(
    account: AccountKeypair,
    passwordHash: string,
  ): Promise<QuantumRecovery> {
    if (account.mnemonicId && !account.derivationPath) {
      const phrase = await keyringStore.getMnemonicText(account.mnemonicId, passwordHash)
      // recovery exports hold 24-word phrases only; any other phrase falls back to the seed
      if (isMlDsaMnemonic(phrase)) return { kind: "mnemonic", phrase }
    }

    const secretKey = await keyringStore.getAccountSecretKey(account.address, passwordHash)
    try {
      return { kind: "seed", seedHex: u8aToHex(secretKey) as `0x${string}` }
    } finally {
      secretKey.fill(0)
    }
  }

  private async accountTaostatsAppImport({
    address,
    password,
    pin,
  }: RequestAccountTaostatsAppImport): Promise<ResponseAccountTaostatsAppImport> {
    await this.stores.password.checkPassword(password)

    // Secret keys are encrypted with the session password hash, not the plaintext.
    const passwordHash = await this.stores.password.getPassword()
    assert(passwordHash, "Unauthorised")

    const account = await keyringStore.getAccount(address)
    assert(account, "Account not found")
    assert(account.type === "keypair", "Only keypair accounts can be imported")
    assert(account.curve === "sr25519", "Only sr25519 accounts can be imported")

    const secretKey = await keyringStore.getAccountSecretKey(address, passwordHash)
    try {
      const qrPayload = encryptTaostatsAppImport({
        pin,
        plaintext: {
          curve: "sr25519",
          address: account.address,
          name: account.name,
          secretKey: u8aToHex(secretKey),
        },
      })

      walletAnalytics.capture("account export", { type: "sr25519", mode: "taostats-app-import" })

      return { qrPayload }
    } finally {
      secretKey.fill(0)
    }
  }

  /**
   * Exports all hot accounts to a json file using p.js compatible json format. Quantum-resistant
   * accounts, which that format can't hold, go in an extra `quantumAccounts` section.
   */
  private async accountExportAll({
    password,
    exportPw,
  }: RequestAccountExportAll): Promise<ResponseAccountsExport> {
    await this.stores.password.checkPassword(password)

    const accounts = await keyringStore.getAccounts()

    const accountsToExport = accounts.filter(
      (account) =>
        // export only keypair accounts, others have metadata that are specific to each wallet
        account.type === "keypair" &&
        // only export pjs compatible accounts to be compatible with pjs json format
        ["sr25519", "ed25519", "ecdsa", "ethereum"].includes(account.curve),
    )

    const jsonAccounts: KeyringPair$Json[] = []

    // fetch secretKeys sequentially to avoid lock issues
    for (const { address } of accountsToExport) {
      const { err, val } = await withPjsKeyringPair(address, (pair) => pair.toJson(exportPw))
      if (err) throw new Error(val as string)
      jsonAccounts.push(val)
    }

    // export accounts the same way as keyring.backupAccounts() from @polkadot/ui-keyring
    const exportedJson = objectSpread(
      {},
      jsonEncrypt(stringToU8a(JSON.stringify(jsonAccounts)), ["batch-pkcs8"], exportPw),
      {
        accounts: jsonAccounts.map((account) => ({
          address: account.address,
          meta: account.meta,
        })),
      },
    ) as KeyringPairs$Json

    // quantum-resistant keys don't fit the pjs format: add them in a section of their own
    const quantumAccounts = accounts.filter(isAccountBittensorQuantum)
    if (quantumAccounts.length)
      Object.assign(exportedJson, {
        quantumAccounts: await this.getQuantumAccountsJson(quantumAccounts, exportPw),
      })

    return { exportedJson }
  }

  /**
   * One quantum-resistant account as a password-protected file: the "export all" format holding
   * just this account, so it imports through Import via JSON with its name.
   */
  private async accountExportQuantumJson({
    address,
    password,
    exportPw,
  }: RequestAccountExport): Promise<ResponseAccountsExport> {
    await this.stores.password.checkPassword(password)

    const account = await keyringStore.getAccount(address)
    assert(isAccountBittensorQuantum(account), "Not a quantum-resistant account")

    walletAnalytics.capture("account export", { type: account.curve, mode: "json" })

    // an empty pjs batch, which also lets the file's password be checked the usual way
    const exportedJson = objectSpread(
      {},
      jsonEncrypt(stringToU8a(JSON.stringify([])), ["batch-pkcs8"], exportPw),
      { accounts: [], quantumAccounts: await this.getQuantumAccountsJson([account], exportPw) },
    ) as KeyringPairs$Json

    return { exportedJson }
  }

  private async getQuantumAccountsJson(
    accounts: (AccountKeypair & { curve: QuantumCurve })[],
    exportPw: string,
  ) {
    // secrets are encrypted with the session password hash, not the plaintext
    const passwordHash = await this.stores.password.getPassword()
    assert(passwordHash, "Unauthorised")

    const entries: QuantumAccountsJsonEntry[] = []
    for (const account of accounts)
      entries.push({
        address: account.address,
        name: account.name,
        curve: account.curve,
        recovery: await this.getQuantumRecovery(account, passwordHash),
      })

    return encryptQuantumAccountsJson(entries, exportPw)
  }

  private async accountExternalSetIsPortfolio({
    address,
    isPortfolio,
  }: RequestAccountExternalSetIsPortfolio): Promise<boolean> {
    await keyringStore.updateAccount(address, { isPortfolio })
    return true
  }

  private async accountRename({ address, name }: RequestAccountRename): Promise<boolean> {
    await keyringStore.updateAccount(address, { name })
    return true
  }

  private accountsSubscribe(id: string, port: Port) {
    return genericAsyncSubscription<"pri(accounts.subscribe)">(
      id,
      port,
      // make sure the sort order is updated when the catalog changes
      combineLatest([keyringStore.accounts$, this.stores.accountsCatalog.observable]),
      ([accounts]) => sortAccounts(this.stores.accountsCatalog)(accounts),
    )
  }

  private accountsCatalogSubscribe(id: string, port: Port) {
    return genericAsyncSubscription<"pri(accounts.catalog.subscribe)">(
      id,
      port,
      // make sure the list of accounts in the catalog is updated when the keyring changes
      combineLatest([keyringStore.accounts$, this.stores.accountsCatalog.observable]),
      async ([, catalog]): Promise<AccountsCatalogData> =>
        // on first start-up, the store (loaded from localstorage) will be empty
        //
        // when this happens, instead of sending `{}` or `undefined` to the frontend,
        // we'll send an empty catalog of the correct type `AccountsCatalogData`
        Object.keys(catalog).length === 0 ? emptyCatalog : catalog,
    )
  }

  private accountsCatalogRunActions(actions: RequestAccountsCatalogAction[]) {
    return this.stores.accountsCatalog.runActions(actions)
  }

  private async addressLookup(lookup: RequestAddressLookup): Promise<string> {
    switch (lookup.type) {
      case "mnemonicId": {
        const { mnemonicId, derivationPath, curve } = lookup

        const password = await this.stores.password.getPassword()
        assert(password, "Not logged in")

        const mnemonic = await keyringStore.getMnemonicText(mnemonicId, password)

        return addressFromMnemonic(mnemonic, derivationPath, curve)
      }
      case "mnemonic": {
        const { mnemonic, derivationPath, curve } = lookup
        return addressFromMnemonic(mnemonic, derivationPath, curve)
      }
      case "quantumRecovery": {
        assert(isQuantumCurve(lookup.curve), "Not a quantum-resistant account type")
        const master = await getQuantumRecoveryMaster(lookup.recovery, lookup.curve)
        try {
          return addressFromPublicKey(getPublicKeyFromSecret(master, lookup.curve), "ss58")
        } finally {
          master.fill(0)
        }
      }
      case "substrateSecret": {
        assert(isSubstrateSecretCurve(lookup.curve), "Not an sr25519 or ed25519 account type")
        const secretKey = getSubstrateSecretKey(lookup.secret, lookup.curve)
        try {
          return getSubstrateSecretAddress(secretKey, lookup.curve)
        } finally {
          secretKey.fill(0)
        }
      }
    }
  }

  /**
   * A phrase without a passphrase imports like any recovery phrase, which the wallet keeps for
   * backup. A seed, or a phrase with a passphrase, imports the account's key alone.
   */
  private async accountsAddQuantumRecovery({
    name,
    recovery,
    curve,
  }: RequestAddAccountQuantumRecovery): Promise<string> {
    // the user just entered it, so has it backed up
    return this.addQuantumRecovery(name, recovery, curve, true)
  }

  private async addQuantumRecovery(
    name: string,
    recovery: QuantumRecovery,
    curve: RequestAddAccountQuantumRecovery["curve"],
    confirmed: boolean,
  ): Promise<string> {
    const password = await this.stores.password.getPassword()
    assert(password, "Not logged in")
    assert(isQuantumCurve(curve), "Not a quantum-resistant account type")

    if (recovery.kind === "mnemonic" && !recovery.passphrase) {
      const account = await keyringStore.addAccountDerive({
        type: "new-mnemonic",
        mnemonic: recovery.phrase,
        mnemonicName: `${name} Recovery Phrase`,
        confirmed,
        curve,
        derivationPath: "",
        name,
      })
      this.captureAccountCreateEvent(account.address, account.type)
      return account.address
    }

    const secretKey = await getQuantumRecoveryMaster(recovery, curve)
    try {
      const account = await keyringStore.addAccountKeypair({ name, curve, secretKey })
      this.captureAccountCreateEvent(account.address, account.type)
      return account.address
    } finally {
      secretKey.fill(0)
    }
  }

  /** Imports an sr25519 or ed25519 account from its raw key: a hex seed or secret key */
  private async accountsAddSubstrateSecret({
    name,
    secret,
    curve,
  }: RequestAddAccountSubstrateSecret): Promise<string> {
    assert(isSubstrateSecretCurve(curve), "Not an sr25519 or ed25519 account type")
    const secretKey = getSubstrateSecretKey(secret, curve)
    try {
      const account = await keyringStore.addAccountKeypair({ name, curve, secretKey })
      this.captureAccountCreateEvent(account.address, "privateKey")
      return account.address
    } finally {
      secretKey.fill(0)
    }
  }

  /** Lists a tao.app backup's accounts, without their secrets, for the user to choose from */
  private async taoAppBackupRead({
    backup,
    password,
  }: RequestTaoAppBackupRead): Promise<ResponseTaoAppBackupRead> {
    const accounts = await readTaoAppBackup(backup, password)
    try {
      return {
        accounts: await Promise.all(
          accounts.map(async (account) => ({
            ...toTaoAppBackupAccount(account),
            exists: !!(await keyringStore.getAccount(account.address)),
          })),
        ),
      }
    } finally {
      clearTaoAppAccounts(accounts)
    }
  }

  /**
   * Imports the chosen accounts of a tao.app backup, decrypting it again so its secrets never
   * wait in memory between the two steps. Accounts the wallet already has are left alone.
   */
  private async taoAppBackupImport({
    backup,
    password,
    ids,
  }: RequestTaoAppBackupImport): Promise<string[]> {
    const accounts = await readTaoAppBackup(backup, password)
    try {
      const imported: string[] = []
      for (const account of accounts) {
        if (!account.secret || !ids.includes(account.id)) continue
        if (await keyringStore.getAccount(account.address)) continue
        imported.push(await this.addTaoAppAccount(account, account.secret))
      }
      walletAnalytics.capture("account import", { mode: "tao.app backup", count: imported.length })
      return imported
    } finally {
      clearTaoAppAccounts(accounts)
    }
  }

  private async addTaoAppAccount(
    { name, address }: TaoAppAccount,
    secret: TaoAppAccountSecret,
  ): Promise<string> {
    switch (secret.kind) {
      case "phrase": {
        const account = await keyringStore.addAccountDerive({
          type: "new-mnemonic",
          mnemonic: secret.mnemonic,
          mnemonicName: `${name} Recovery Phrase`,
          // tao.app may never have had the user write it down
          confirmed: false,
          curve: secret.curve,
          derivationPath: "",
          name,
        })
        this.captureAccountCreateEvent(account.address, account.type)
        return account.address
      }
      case "key": {
        const account = await keyringStore.addAccountKeypair({
          name,
          curve: secret.curve,
          secretKey: secret.secretKey,
        })
        this.captureAccountCreateEvent(account.address, account.type)
        return account.address
      }
      case "quantum":
        return this.addQuantumRecovery(name, secret.recovery, secret.curve, false)
      case "watched": {
        const account = await keyringStore.addAccountExternal({
          type: "watch-only",
          name,
          address,
          isPortfolio: true,
        })
        return account.address
      }
    }
  }

  private async getNextDerivationPath({
    mnemonicId,
    curve,
  }: RequestNextDerivationPath): Promise<string> {
    const { val: derivationPath, ok } = await getNextDerivationPathForMnemonicId(mnemonicId, curve)
    assert(ok, "Failed to lookup next available derivation path")

    return derivationPath
  }

  private async accountsAddExternal(options: RequestAddAccountExternal): Promise<string[]> {
    const password = await this.stores.password.getPassword()
    assert(password, "Not logged in")

    const accounts = await keyringStore.addAccountExternalMulti(options)

    for (const account of accounts) this.captureAccountCreateEvent(account.address, account.type)

    return accounts.map((a) => a.address)
  }

  private async accountsAddDerive(options: RequestAddAccountDerive): Promise<string[]> {
    const password = await this.stores.password.getPassword()
    assert(password, "Not logged in")

    const accounts = await keyringStore.addAccountDeriveMulti(options)

    for (const account of accounts) this.captureAccountCreateEvent(account.address, account.type)

    return accounts.map((a) => a.address)
  }

  private async accountsAddKeypair(options: RequestAddAccountKeypair): Promise<string[]> {
    const password = await this.stores.password.getPassword()
    assert(password, "Not logged in")

    const deserializedOptions = options.map((o) => ({
      ...o,
      secretKey: base64.decode(o.secretKey),
    }))

    const accounts = await keyringStore.addAccountKeypairMulti(deserializedOptions)

    for (const account of accounts) this.captureAccountCreateEvent(account.address, account.type)

    return accounts.map((a) => a.address)
  }

  private async updateContact({ address, name, genesisHash }: RequestAccountContactUpdate) {
    const account = await keyringStore.getAccount(address)
    if (account?.type !== "contact") throw new Error("Contact not found")

    await keyringStore.updateAccount(address, { name, genesisHash })

    return true
  }

  public async handle<TMessageType extends MessageTypes>(
    id: string,
    type: TMessageType,
    request: RequestTypes[TMessageType],
    port: Port,
  ): Promise<ResponseType<TMessageType>> {
    switch (type) {
      case "pri(accounts.add.external)":
        return this.accountsAddExternal(request as RequestAddAccountExternal)
      case "pri(accounts.add.derive)":
        return this.accountsAddDerive(request as RequestAddAccountDerive)
      case "pri(accounts.add.keypair)":
        return this.accountsAddKeypair(request as RequestAddAccountKeypair)
      case "pri(accounts.add.substrateSecret)":
        return this.accountsAddSubstrateSecret(request as RequestAddAccountSubstrateSecret)
      case "pri(accounts.taoAppBackup.read)":
        return this.taoAppBackupRead(request as RequestTaoAppBackupRead)
      case "pri(accounts.taoAppBackup.import)":
        return this.taoAppBackupImport(request as RequestTaoAppBackupImport)
      case "pri(accounts.add.quantumRecovery)":
        return this.accountsAddQuantumRecovery(request as RequestAddAccountQuantumRecovery)
      case "pri(accounts.create.json)":
        return this.accountCreateJson(request as RequestAccountCreateFromJson)
      case "pri(accounts.external.setIsPortfolio)":
        return this.accountExternalSetIsPortfolio(request as RequestAccountExternalSetIsPortfolio)
      case "pri(accounts.forget)":
        return this.accountForget(request as RequestAccountForget)
      case "pri(accounts.export)":
        return this.accountExport(request as RequestAccountExport)
      case "pri(accounts.export.quantumJson)":
        return this.accountExportQuantumJson(request as RequestAccountExport)
      case "pri(accounts.export.quantumRecovery)":
        return this.accountExportQuantumRecovery(request as RequestAccountExportQuantumRecovery)
      case "pri(accounts.export.all)":
        return this.accountExportAll(request as RequestAccountExportAll)
      case "pri(accounts.taostatsAppImport)":
        return this.accountTaostatsAppImport(request as RequestAccountTaostatsAppImport)
      case "pri(accounts.rename)":
        return this.accountRename(request as RequestAccountRename)
      case "pri(accounts.update.contact)":
        return this.updateContact(request as RequestAccountContactUpdate)
      case "pri(accounts.subscribe)":
        return this.accountsSubscribe(id, port)
      case "pri(accounts.catalog.subscribe)":
        return this.accountsCatalogSubscribe(id, port)
      case "pri(accounts.catalog.runActions)":
        return this.accountsCatalogRunActions(request as RequestAccountsCatalogAction[])
      case "pri(accounts.address.lookup)":
        return this.addressLookup(request as RequestAddressLookup)
      case "pri(accounts.derivationPath.next)":
        return this.getNextDerivationPath(request as RequestNextDerivationPath)
      default:
        throw new Error(`Unable to handle message of type ${type}`)
    }
  }
}
