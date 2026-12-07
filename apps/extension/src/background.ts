import "@common/enableAnyloggerLogsInDevelopment"
import "@common/i18nConfig"
import "@common/zodConfig"
import "extension-core/background"

import {
  BITTENSOR_CORE_WASM_FILE,
  loadBittensorCore,
  onBittensorCoreCrash,
} from "@taostats-wallet/bittensor-core-wasm"
import { log } from "extension-shared"

// Keys for Bittensor's rotating and quantum-resistant accounts. Deriving and signing with those
// accounts waits until this has loaded.
loadBittensorCore(chrome.runtime.getURL(BITTENSOR_CORE_WASM_FILE)).catch((err) =>
  log.error("Failed to load Bittensor account keys", err),
)

// After a crash the module can't be used or loaded again here: restart the extension, which loads
// it afresh (and locks the wallet). The delay lets the failed request report its error first.
onBittensorCoreCrash(() => {
  log.error("Bittensor account keys crashed: restarting the extension")
  setTimeout(() => chrome.runtime.reload(), 1_000)
})
