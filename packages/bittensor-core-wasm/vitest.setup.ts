// Loads the WASM module before tests, as the background script does at startup. Packages whose
// tests derive or sign with rotating or quantum-resistant accounts list this in setupFiles.
import { readFileSync } from "node:fs"
import path from "node:path"

import { loadBittensorCoreSync } from "./src"

loadBittensorCoreSync(readFileSync(path.join(__dirname, "src/generated/bittensor_core_bg.wasm")))
