import { assert } from "@polkadot/util"
import { APPROVAL_UI_MESSAGES, log, PORT_EXTENSION } from "extension-shared"

import { siteNeedsConnectAuthorization } from "../domains/sitesAuthorised/siteAuthorization"
import { windowManager } from "../libs/WindowManager"
import { MessageTypes, TransportRequestMessage } from "../types"
import Extension from "./Extension"
import { extensionStores, tabStores } from "./stores"
import Tabs from "./Tabs"

const extension = new Extension(extensionStores)
const tabs = new Tabs(tabStores)

// dev mode logs shouldn't log content for these messages
const OBFUSCATE_LOG_MESSAGES: MessageTypes[] = [
  "pri(app.authenticate)",
  "pri(app.checkPassword)",
  "pri(app.changePassword)",
  "pri(app.changePassword.subscribe)",
  "pri(accounts.export)",
  "pri(accounts.export.all)",
  "pri(accounts.export.quantumRecovery)",
  "pri(accounts.taostatsAppImport)",
  "pri(accounts.add.quantumRecovery)",
  "pri(accounts.add.substrateSecret)",
  "pri(accounts.taoAppBackup.read)",
  "pri(accounts.taoAppBackup.import)",
  "pri(accounts.add.derive)",
  "pri(accounts.add.keypair)",
  "pri(accounts.create.json)",
  "pri(accounts.address.lookup)",
  "pri(app.onboardCreatePassword)",
  "pri(mnemonics.setVerifierCertMnemonic)",
  "pri(mnemonics.unlock)",
  "pri(mnemonics.validateMnemonic)",
]
const OBFUSCATED_PAYLOAD = "#OBFUSCATED#"

// ignore the ones that generate too much spam, making it hard to debug other things
const IGNORED_LOG_MESSAGES: MessageTypes[] = [
  "pub(ping)",
  "pri(keepalive)",
  "pri(keepunlocked)",
  "pri(app.analyticsCapture)",
  "pub(taostats.rpc.byGenesisHash.subscribe)",
  "pub(taostats.rpc.byGenesisHash.unsubscribe)",
  "pub(taostats.rpc.byGenesisHash.send)",
]

const formatFrom = (source: string) => {
  if (["extension", "<unknown>"].includes(source)) return source
  if (!source) return source
  try {
    const urlObj = new URL(source)
    return urlObj?.host
  } catch (err) {
    return source
  }
}

const PORT_DISCONNECTED_MESSAGES = [
  "Attempting to use a disconnected port object",
  "Attempt to postMessage on disconnected port",
]

const taostatsHandler = <TMessageType extends MessageTypes>(
  data: TransportRequestMessage<TMessageType>,
  port: chrome.runtime.Port,
  extensionPortName = PORT_EXTENSION,
): void => {
  const start = performance.now()
  const { id, message, request } = data
  const isExtension = port.name === extensionPortName
  const sender = port.sender as chrome.runtime.MessageSender
  const from = isExtension ? "extension" : sender?.url || "<unknown>"
  const source = `${formatFrom(from)}: ${id}: ${message}`
  const shouldLog = !OBFUSCATE_LOG_MESSAGES.includes(message)

  if (!IGNORED_LOG_MESSAGES.includes(message))
    log.debug(`[${port.name} REQ] ${source}`, { request: shouldLog ? request : OBFUSCATED_PAYLOAD })

  // Open the side panel synchronously while the user gesture is still active.
  // Skip silent re-authorisation (`enable()` on an already-connected site) so dapp
  // wallet dialogs do not pop the extension sidebar or leave tab-scoped bindings.
  const shouldCaptureApprovalGesture =
    !isExtension &&
    APPROVAL_UI_MESSAGES.has(message) &&
    (message !== "pub(authorize.tab)" || siteNeedsConnectAuthorization(sender?.url))

  if (shouldCaptureApprovalGesture) {
    windowManager.captureGestureAndOpenSidePanel(sender.tab?.id, sender.tab?.windowId)
  }

  const safePostMessage = (port: chrome.runtime.Port | undefined, message: unknown): void => {
    // only send message back to port if it's still connected, unfortunately this check is not reliable in all browsers
    if (!port) return

    try {
      port.postMessage(message)
    } catch (e) {
      if (e instanceof Error && PORT_DISCONNECTED_MESSAGES.includes(e.message)) {
        // this means that the user has done something like close the tab
        port.disconnect()
        return
      }
      throw e
    }
  }

  // handle the request and get a promise as a response
  const promise = isExtension
    ? extension.handle(id, message, request, port)
    : tabs.handle(id, message, request, port, from)

  // resolve the promise and send back the response
  promise
    .then((response): void => {
      if (!IGNORED_LOG_MESSAGES.includes(message)) {
        const duration = `${(performance.now() - start).toFixed(2)}ms`
        log.debug(`[${port.name} RES] ${source}`, {
          request: shouldLog ? request : OBFUSCATED_PAYLOAD,
          response: shouldLog ? response : OBFUSCATED_PAYLOAD,
          duration,
        })
      }
      // between the start and the end of the promise, the user may have closed
      // the tab, in which case port will be undefined
      assert(port, "Port has been disconnected")

      safePostMessage(port, { id, response })

      // heap cleanup
      response = null
    })
    .catch((error) => {
      const duration = `${(performance.now() - start).toFixed(2)}ms`
      log.error(`[${port.name} ERR] ${source}:: ${error.message}`, { error, duration })

      if (error instanceof Error && PORT_DISCONNECTED_MESSAGES.includes(error.message)) {
        // this means that the user has done something like close the tab
        port.disconnect()
        return
      }

      safePostMessage(port, { id, error: error.message })
    })
    .finally(() => {
      // heap cleanup
      data.request = null
    })
}

export default taostatsHandler
