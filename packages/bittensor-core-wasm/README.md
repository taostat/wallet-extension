# @taostats-wallet/bittensor-core-wasm

Bittensor account keys for the wallet, compiled to WASM from subtensor's own Rust core, `bittensor-core`, at a pinned release. Using the chain's code means key derivation, account ids and transaction proofs match the chain and btcli exactly.

It covers the account types the TypeScript keyring doesn't:

| Account type        | Mode                  |
| ------------------- | --------------------- |
| ML-DSA-65           | fixed key or rotating |
| Falcon-512          | fixed key or rotating |
| Falcon-1024         | fixed key or rotating |
| sr25519 and ed25519 | rotating (hashed)     |

## Usage

```ts
import { AccountKey, AccountType, loadBittensorCore } from "@taostats-wallet/bittensor-core-wasm"

await loadBittensorCore()

const key = AccountKey.fromSeed(master, AccountType.Falcon512)
const proof = key.signTransaction(payload) // goes in the signer field as MultiAddress::Raw
key.free() // wipes the key's secrets
```

Always call `free()` when you're done with a key, so its secrets are wiped.

## Rebuilding

`src/generated` is committed, so building the extension needs no Rust. To rebuild it, for example after changing `rust/src` or moving to a new subtensor release, you need:

- `rustup`
- `wasm-bindgen-cli` at the version pinned in `scripts/build.sh`

Install `wasm-bindgen-cli` with:

```bash
cargo install wasm-bindgen-cli --version 0.2.104 --locked
```

Then run:

```bash
pnpm --filter @taostats-wallet/bittensor-core-wasm build:wasm
```

The script clones subtensor at the pinned tag and commit, puts `rust/src` in place of the sources of subtensor's `sdk/bittensor-core-wasm` crate, and builds with subtensor's own `Cargo.lock` and toolchain. The first build downloads polkadot-sdk and takes a while.

To move to a new subtensor release, update `SUBTENSOR_TAG`, `SUBTENSOR_COMMIT` and `WASM_BINDGEN_VERSION` in `scripts/build.sh`, rebuild, and run the tests. The tests include subtensor's recovery vectors.
