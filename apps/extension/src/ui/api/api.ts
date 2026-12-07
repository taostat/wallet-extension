import { HexString } from "@polkadot/util/types"
import { SignerPayloadJSON, WalletTransactionInfo } from "extension-core"

import PortMessageService from "@common/PortMessageService"

import MessageTypes from "./types"

const messageService = new PortMessageService()

export const api: MessageTypes = {
  keepalive: () => messageService.sendMessage("pri(keepalive)"),
  keepunlocked: () => messageService.sendMessage("pri(keepunlocked)"),
  unsubscribe: (id) => messageService.sendMessage("pri(unsubscribe)", { id }),
  // UNSORTED
  onboardCreatePassword: (pass, passConfirm) =>
    messageService.sendMessage("pri(app.onboardCreatePassword)", { pass, passConfirm }),
  authenticate: (pass) => messageService.sendMessage("pri(app.authenticate)", { pass }),
  lock: () => messageService.sendMessage("pri(app.lock)"),
  changePassword: (currentPw, newPw, newPwConfirm) =>
    messageService.sendMessage("pri(app.changePassword)", { currentPw, newPw, newPwConfirm }),
  changePasswordSubscribe: (currentPw, newPw, newPwConfirm, cb) =>
    messageService.subscribe(
      "pri(app.changePassword.subscribe)",
      { currentPw, newPw, newPwConfirm },
      cb,
    ),
  checkPassword: (password) => messageService.sendMessage("pri(app.checkPassword)", { password }),
  authStatus: () => messageService.sendMessage("pri(app.authStatus)"),
  authStatusSubscribe: (cb) => messageService.subscribe("pri(app.authStatus.subscribe)", null, cb),
  dashboardOpen: (route) => messageService.sendMessage("pri(app.dashboardOpen)", { route }),
  onboardOpen: () => messageService.sendMessage("pri(app.onboardOpen)"),
  popupOpen: (argument?: string) => messageService.sendMessage("pri(app.popupOpen)", argument),
  promptLogin: () => messageService.sendMessage("pri(app.promptLogin)"),
  approveMetaRequest: (id) => messageService.sendMessage("pri(metadata.approve)", { id }),
  rejectMetaRequest: (id) => messageService.sendMessage("pri(metadata.reject)", { id }),
  allowPhishingSite: (url) => messageService.sendMessage("pri(app.phishing.addException)", { url }),

  // app messages -------------------------------------------------------
  analyticsCapture: (request) => messageService.sendMessage("pri(app.analyticsCapture)", request),
  sendFundsOpen: (request = {}) => messageService.sendMessage("pri(app.sendFunds.open)", request),
  resetWallet: () => messageService.sendMessage("pri(app.resetWallet)"),
  subscribeRequests: (cb) => messageService.subscribe("pri(app.requests)", null, cb),

  // signing messages ------------------------------------------------
  cancelSignRequest: (id) => messageService.sendMessage("pri(signing.cancel)", { id }),
  approveSign: (id, payload) =>
    messageService.sendMessage("pri(signing.approveSign)", {
      id,
      payload,
    }),
  approveSignHardware: (id, signature, payload) =>
    messageService.sendMessage("pri(signing.approveSign.hardware)", {
      id,
      signature,
      payload,
    }),
  approveSignQr: (id, signature, payload) =>
    messageService.sendMessage("pri(signing.approveSign.qr)", {
      id,
      signature,
      payload,
    }),

  // encrypt messages -------------------------------------------------------
  approveEncrypt: (id) =>
    messageService.sendMessage("pri(encrypt.approveEncrypt)", {
      id,
    }),
  approveDecrypt: (id) =>
    messageService.sendMessage("pri(encrypt.approveDecrypt)", {
      id,
    }),
  cancelEncryptRequest: (id) => messageService.sendMessage("pri(encrypt.cancel)", { id }),

  // mnemonic messages -------------------------------------------------------
  mnemonicsSubscribe: (cb) => messageService.subscribe("pri(mnemonics.subscribe)", null, cb),
  mnemonicUnlock: (mnemonicId, password) =>
    messageService.sendMessage("pri(mnemonics.unlock)", { mnemonicId, password }),
  mnemonicConfirm: (mnemonicId, confirmed: boolean) =>
    messageService.sendMessage("pri(mnemonics.confirm)", { mnemonicId, confirmed }),
  mnemonicRename: (mnemonicId, name) =>
    messageService.sendMessage("pri(mnemonics.rename)", { mnemonicId, name }),
  mnemonicDelete: (mnemonicId) =>
    messageService.sendMessage("pri(mnemonics.delete)", { mnemonicId }),
  validateMnemonic: (mnemonic) =>
    messageService.sendMessage("pri(mnemonics.validateMnemonic)", mnemonic),
  setVerifierCertMnemonic: (options) =>
    messageService.sendMessage("pri(mnemonics.setVerifierCertMnemonic)", options),

  // account messages ---------------------------------------------------
  accountAddExternal: (options) =>
    messageService.sendMessage("pri(accounts.add.external)", options),
  accountAddDerive: (options) => messageService.sendMessage("pri(accounts.add.derive)", options),
  accountAddKeypair: (options) => messageService.sendMessage("pri(accounts.add.keypair)", options),
  accountAddQuantumRecovery: (options) =>
    messageService.sendMessage("pri(accounts.add.quantumRecovery)", options),
  accountCreateFromJson: (unlockedPairs) =>
    messageService.sendMessage("pri(accounts.create.json)", { unlockedPairs }),
  accountsSubscribe: (cb) => messageService.subscribe("pri(accounts.subscribe)", null, cb),
  accountsCatalogSubscribe: (cb) =>
    messageService.subscribe("pri(accounts.catalog.subscribe)", null, cb),
  accountsCatalogRunActions: (actions) =>
    messageService.sendMessage("pri(accounts.catalog.runActions)", actions),
  accountForget: (address) => messageService.sendMessage("pri(accounts.forget)", { address }),
  accountExport: (address, password, exportPw) =>
    messageService.sendMessage("pri(accounts.export)", { address, password, exportPw }),
  accountAddSubstrateSecret: (options) =>
    messageService.sendMessage("pri(accounts.add.substrateSecret)", options),
  taoAppBackupRead: (backup, password) =>
    messageService.sendMessage("pri(accounts.taoAppBackup.read)", { backup, password }),
  taoAppBackupImport: (backup, password, ids) =>
    messageService.sendMessage("pri(accounts.taoAppBackup.import)", { backup, password, ids }),
  accountExportQuantumRecovery: (address, password) =>
    messageService.sendMessage("pri(accounts.export.quantumRecovery)", { address, password }),
  accountExportQuantumJson: (address, password, exportPw) =>
    messageService.sendMessage("pri(accounts.export.quantumJson)", { address, password, exportPw }),
  accountExportAll: (password, exportPw) =>
    messageService.sendMessage("pri(accounts.export.all)", { password, exportPw }),
  accountTaostatsAppImport: (address, password, pin) =>
    messageService.sendMessage("pri(accounts.taostatsAppImport)", { address, password, pin }),
  accountRename: (address, name) =>
    messageService.sendMessage("pri(accounts.rename)", { address, name }),
  accountUpdateContact: (options) =>
    messageService.sendMessage("pri(accounts.update.contact)", options),
  accountExternalSetIsPortfolio: (address, isPortfolio) =>
    messageService.sendMessage("pri(accounts.external.setIsPortfolio)", { address, isPortfolio }),
  addressLookup: (lookup) => messageService.sendMessage("pri(accounts.address.lookup)", lookup),
  getNextDerivationPath: (mnemonicId, curve) =>
    messageService.sendMessage("pri(accounts.derivationPath.next)", { mnemonicId, curve }),

  // balance messages ---------------------------------------------------
  getBalance: ({ tokenId, address }) =>
    messageService.sendMessage("pri(balances.get)", { tokenId, address }),
  balances: (cb) => messageService.subscribe("pri(balances.subscribe)", null, cb),
  balancesByParams: (addressesAndTokens, cb) =>
    messageService.subscribe(
      "pri(balances.byparams.subscribe)",
      {
        addressesAndTokens,
      },
      cb,
    ),

  // authorized sites messages ------------------------------------------
  authorizedSites: () => messageService.sendMessage("pri(sites.list)"),
  authorizedSitesSubscribe: (cb) => messageService.subscribe("pri(sites.subscribe)", null, cb),
  authorizedSite: (id) => messageService.sendMessage("pri(sites.byid)", { id }),
  authorizedSiteSubscribe: (id, cb) =>
    messageService.subscribe("pri(sites.byid.subscribe)", { id }, cb),
  authorizedSiteForget: (id, type) => messageService.sendMessage("pri(sites.forget)", { id, type }),
  authorizedSiteUpdate: (id, authorisedSite) =>
    messageService.sendMessage("pri(sites.update)", { id, authorisedSite }),
  authorizedSitesDisconnectAll: (type) =>
    messageService.sendMessage("pri(sites.disconnect.all)", { type }),
  authorizedSitesForgetAll: (type) => messageService.sendMessage("pri(sites.forget.all)", { type }),

  // authorization requests messages ------------------------------------
  authrequestApprove: (id, addresses) =>
    messageService.sendMessage("pri(sites.requests.approve)", { id, addresses }),
  authrequestReject: (id) => messageService.sendMessage("pri(sites.requests.reject)", { id }),
  authrequestIgnore: (id) => messageService.sendMessage("pri(sites.requests.ignore)", { id }),

  // track metadata updates ----------------------------------------------
  metadataUpdatesSubscribe: (genesisHash, cb) =>
    messageService.subscribe("pri(metadata.updates.subscribe)", { id: genesisHash }, cb),

  // chain message types
  generateChainSpecsQr: (genesisHash) =>
    messageService.sendMessage("pri(chains.generateQr.addNetworkSpecs)", { genesisHash }),
  generateChainMetadataQr: (genesisHash, specVersion) =>
    messageService.sendMessage("pri(chains.generateQr.updateNetworkMetadata)", {
      genesisHash,
      specVersion,
    }),

  // chaindata message types
  networks: (cb) => messageService.subscribe("pri(chaindata.networks.subscribe)", null, cb),
  networkUpsert: ({ platform, network, nativeToken }) =>
    messageService.sendMessage("pri(chaindata.networks.upsert)", {
      platform,
      network,
      nativeToken,
    }),
  networkRemove: (id) => messageService.sendMessage("pri(chaindata.networks.remove)", { id }),

  tokens: (cb) => messageService.subscribe("pri(chaindata.tokens.subscribe)", null, cb),
  tokenUpsert: (token) => messageService.sendMessage("pri(chaindata.tokens.upsert)", token),
  tokenRemove: (id) => messageService.sendMessage("pri(chaindata.tokens.remove)", { id }),

  // tokenRates message types
  tokenRates: (cb) => messageService.subscribe("pri(tokenRates.subscribe)", null, cb),

  // substrate rpc messages
  subSend: <T>(chainId: string, method: string, params: unknown[], isCacheable?: boolean) =>
    messageService.sendMessage("pri(substrate.rpc.send)", {
      chainId,
      method,
      params,
      isCacheable,
    }) as Promise<T>,
  subSubmit: (payload: SignerPayloadJSON, signature?: HexString, txInfo?: WalletTransactionInfo) =>
    messageService.sendMessage("pri(substrate.rpc.submit)", {
      payload,
      signature,
      txInfo,
    }),
  subSign: (payload: SignerPayloadJSON) =>
    messageService.sendMessage("pri(substrate.rpc.sign)", { payload }),
  subSubmitAndWatch: (
    payload: SignerPayloadJSON,
    signature: HexString,
    txInfo?: WalletTransactionInfo,
  ) =>
    messageService.sendMessage("pri(substrate.rpc.submitAndWatch)", {
      payload,
      signature,
      txInfo,
    }),
  subSubmitWithBittensorMevShield: (payload: SignerPayloadJSON, txInfo?: WalletTransactionInfo) =>
    messageService.sendMessage("pri(substrate.rpc.submit.withBittensorMevShield)", {
      payload,
      txInfo,
    }),
  subSubmitWithTaostatsShield: (
    payload: SignerPayloadJSON,
    txInfo?: WalletTransactionInfo,
    signedInnerTxHex?: `0x${string}`,
  ) =>
    messageService.sendMessage("pri(substrate.rpc.submit.withTaostatsShield)", {
      payload,
      txInfo,
      signedInnerTxHex,
    }),
  subChainMetadata: (genesisHash, specVersion) =>
    messageService.sendMessage("pri(substrate.metadata.get)", {
      genesisHash,
      specVersion,
    }),

  defiPositionsSubscribe: (cb) =>
    messageService.subscribe("pri(defi.positions.subscribe)", null, cb),

  // bittensor
  bittensorValidatorsSubscribe: (cb) =>
    messageService.subscribe("pri(bittensor.validators.subscribe)", null, cb),

  // sendFunds
  confirmedAddressesSubscribe: (cb) =>
    messageService.subscribe("pri(sendFunds.confirmedAddresses.subscribe)", null, cb),
  addConfirmedAddress: (tokenId, address) =>
    messageService.sendMessage("pri(sendFunds.confirmedAddresses.add)", { tokenId, address }),
}
