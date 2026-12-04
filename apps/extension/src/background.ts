import "@common/enableAnyloggerLogsInDevelopment"
import "@common/i18nConfig"
import "@common/zodConfig"
import "extension-core/background"

import { BITTENSOR_CORE_WASM_FILE, loadBittensorCore } from "@taostats-wallet/bittensor-core-wasm"
import { log } from "extension-shared"

// Keys for Bittensor's rotating and quantum-resistant accounts. Deriving and signing with those
// accounts waits until this has loaded.
loadBittensorCore(chrome.runtime.getURL(BITTENSOR_CORE_WASM_FILE)).catch((err) =>
  log.error("Failed to load Bittensor account keys", err),
)
