# Security review: Bittensor quantum-resistant accounts

Reviewed 2026-12-05, for taostat/wallet-extension#19. Covers how the wallet handles the secrets of ML-DSA-65, Falcon-512 and Falcon-1024 accounts (standard and hashed): from import or creation, through storage, unlocking, signing and export.

The cryptography itself is subtensor's (`bittensor-core` at v497, compiled to WASM in `packages/bittensor-core-wasm`). This review checks how the wallet uses it, not the algorithms.

## Where the secrets go

| Step                                     | Secret                                                             | Code                                                                                  | Wiped after use                                                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Import (phrase, seed or recovery export) | 24-word phrase, passphrase, or 32-byte seed                        | `accounts/handler.ts` `addQuantumRecovery`, `quantumRecoveryKey.ts`                   | The derived master, BIP39 seed and entropy: yes. The pasted text: no (JS strings can't be wiped, see below)            |
| Storage                                  | 32-byte master seed; phrase entropy if the wallet keeps the phrase | `keyring/Keyring.ts`                                                                  | Encrypted with the password hash, like every other account                                                             |
| Unlock for signing                       | master seed                                                        | `keyring/withSecretKey.ts`                                                            | Yes, in `finally`                                                                                                      |
| Signing                                  | master seed, derived keys                                          | `signing/signWithMlDsaAccount.ts` → `crypto/mldsa` `withMlDsaKey` → WASM `AccountKey` | Yes: JS copy, WASM key (freed), and since this review, every other copy in the module's memory                         |
| Export                                   | phrase or seed                                                     | `accounts/handler.ts` `accountExportQuantumJson`, `quantumAccountsJson.ts`            | Needs the password. The seed buffer is wiped; the secret leaves the background only encrypted with the export password |

Nothing on these paths logs, stores unencrypted, or sends a secret to Sentry or analytics. Analytics records only the account type and export mode.

## Findings

### Fixed: secrets left in the WASM module's memory

`bittensor-core` wipes the secrets its keys hold (`Zeroizing`), and the wallet frees every key after use. But other copies stayed in the module's memory after signing:

- wasm-bindgen's copy of the master seed passed to `AccountKey.fromSeed`, freed without being wiped;
- temporary heap buffers inside `bittensor-core`;
- copies of the seed moved through the module's stack (five after one signature, in testing).

Anything that could read the background's memory could find the master seed there long after signing. Fixed in `packages/bittensor-core-wasm/rust/src/memory.rs` and `src/index.ts`:

- every heap allocation in the module is zeroed when it's freed;
- after each outermost call, `withBittensorCore` zeroes the module's whole stack (its bounds come from the linker's `__stack_low` / `__stack_high`).

`src/__tests__/secretWiping.spec.ts` signs with each quantum-resistant type and checks that neither the seed nor a phrase and passphrase remain anywhere in the module's memory. Against the previous build it fails for every type.

### Fixed earlier in this audit

- **Crash in the module** (hole 6): a panic aborts mid-call, leaving that call's secrets unwiped. `withBittensorCore` now zeroes all of the module's memory, refuses further use and has the background restart the extension.
- **No randomness** (hole 6): signing refuses ("post-quantum signing randomness unavailable") rather than signing with weak randomness. Tested.
- **Falcon format** (hole 5): the module must sign exactly as subtensor does with fn-dsa 0.3.0, and the build checks the pin.
- **Restored accounts** (hole 4): every importable type restores subtensor's account for a given phrase.

### Accepted

- **JS strings can't be wiped.** Recovery phrases, hex seeds and recovery exports are strings while they're typed, pasted, sent between the UI and the background, or shown for export. The garbage collector frees them eventually, but nothing can zero them. Every account type in the wallet has the same limitation.
- **`signTransactionWithRandomness` ships in production** (hole 6). It signs deterministically, which ML-DSA's standard allows. Subtensor mixes the seed, message and public key into Falcon's randomness, so reuse can't expose the key. Nothing in the wallet calls it; the Falcon format check needs it.
- **`generateMnemonic` from the module** returns a phrase that isn't wiped from the module's memory after it's read. The wallet doesn't use it (phrases come from `@taostats-wallet/crypto`); only tests do.

### Not covered

- The correctness and side-channel resistance of subtensor's ML-DSA (vendored `fips204`) and Falcon (`fn-dsa` 0.3.0) code. Both wipe their own keys (`ZeroizeOnDrop`).
- Copies the browser itself makes (JIT, structured cloning between extension contexts), which the wallet can't control.
