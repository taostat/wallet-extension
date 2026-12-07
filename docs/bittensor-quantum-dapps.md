# Bittensor quantum-resistant accounts in dApps

How the wallet exposes Bittensor's quantum-resistant accounts (ML-DSA-65, Falcon-512, Falcon-1024) to dApps, why it works this way, and what a dApp has to do to support them.

For step-by-step instructions with complete code, to hand to a coding agent: [bittensor-quantum-dapps-agent-guide.md](./bittensor-quantum-dapps-agent-guide.md).

Decided 2026-12-04. Tracked in taostat/wallet-extension#19 (task 5, "dApp signer API").

## The problem

A quantum-resistant account's transaction doesn't fit the usual Polkadot signing model:

- Its proof is 1.7 to 5.4 KB and goes in the extrinsic's **signer** field, as `MultiAddress::Raw`. The signature field holds subtensor's fixed carrier signature: `MultiSignature::Ed25519` with 64 bytes of `0x4d` (`CARRIER_SIGNATURE` in subtensor's `primitives/hashed`).
- So a dApp can't take a signature from `signPayload` and build the transaction itself, as it does for sr25519 or ed25519. It needs the complete signed transaction from the wallet.
- Bittensor defines no message signing for these accounts, so `signRaw` and wallet sign-in can't work.

A dApp therefore has to know which accounts are quantum-resistant, and has to handle them differently.

## Decision

**Quantum-resistant accounts are listed with their real type. Every other account is unchanged.**

```js
// injected.accounts.get() and injected.accounts.subscribe()
{ address: "5Cys…", name: "Main", type: "sr25519" }     // ordinary account: unchanged
{ address: "5Fuw…", name: "Vault", type: "mldsa65",     // quantum-resistant account
  accountMode: "standard" }                              // "standard" | "hashed"
```

- `type` is the signing scheme: `"mldsa65"`, `"falcon512"` or `"falcon1024"`.
- `accountMode` appears on quantum-resistant accounts only: `"standard"` (fixed key) or `"hashed"` (rotating keys).
- The values are subtensor's own terms, the same ones `bittensor-core` and btcli use (`--crypto-type ms|falcon512|falcon1024`, `--type standard|hashed`).
- Signing:
  - `signPayload` needs `withSignedTransaction: true` and returns the complete `signedTransaction`.
  - Anything else is refused before a popup opens, with an error that says what the dApp must do.
  - `signRaw` is always refused.

### Why

Supporting these accounts takes work in almost every dApp, whatever the wallet reports. polkadot.js dApps, the large majority, must ask for the signed transaction and track its hash themselves. dApps with a sign-in step must offer another way in. Few dApps would work unchanged.

So the account should say what it is, and dApps that integrate should branch on it:

- **`type` tells the truth.** No dApp is told an account has an sr25519 key when it doesn't.
- **Ordinary accounts are untouched.** They look exactly as before to every dApp.
- **dApps that haven't integrated leave quantum-resistant accounts out**, rather than showing an account that can't do what the dApp expects (see below).
- **Integrating is one branch on `type`.**

### What dApps that haven't integrated do with these accounts

The common dApp libraries only handle four account types: `sr25519`, `ed25519`, `ecdsa` and `ethereum`.

- **polkadot-api:** `connectInjectedExtension` (`@polkadot-api/pjs-signer`) drops accounts of any other type.
- **polkadot.js keyring:** `keyring.addFromAddress` throws `TYPE_ADDRESS[type] is not a function`. `@polkadot/ui-keyring` (polkadot.js Apps and dApps like it) catches this per account, logs `Keyring: Unable to inject …` and skips the account.
- **`@polkadot/extension-dapp`:** `web3Accounts()` passes the type through. With `accountType: ["sr25519"]`, it leaves these accounts out.
- **dApps that read `accounts.get()` themselves** show the account. Signing then fails with one of the wallet's errors (below), so nothing is broadcast.

The one risk to ordinary accounts: a dApp that passes every injected account to `keyring.addFromAddress` without catching errors would fail at the first quantum-resistant account, and could lose its whole account list. ui-keyring doesn't do this. A dApp with its own loading code should catch the error, or check `type` first.

### Options considered

1. **List them as `sr25519` and add `signingScheme`/`accountMode` fields.** Built first, then reversed the same day. It got quantum-resistant accounts past the libraries above, so polkadot-api dApps could sign with them unchanged. But most dApps need changes anyway, and `type: "sr25519"` is false: these accounts have no sr25519 key. Keeping a misleading type for the few dApps that would work unchanged wasn't worth it.
2. **List them as `sr25519` with no marker.** Rejected: a dApp could only learn what an account is by being refused.
3. **List them with their real type.** Chosen.
4. **Real type only for dApps that opt in** (sr25519 for the rest). Rejected: more wallet code, and it keeps the misleading type for most dApps.

Also decided:

- **No `signatureFormat` or other new field in the signing result.** `signature` is the carrier signature, exactly what's in the transaction's signature field, so libraries that read it get a well-formed value. The proof is in the signer field of `signedTransaction`. `type` already tells the dApp what it's dealing with. A format name would be our own invention, with nothing upstream to match.
- **Not gated by a setting.** The type reveals nothing secret. The address already identifies the account on chain.

## Supporting quantum-resistant accounts in a dApp

### 1. List them

Read the accounts from the extension yourself. Library helpers that only accept polkadot.js's four types leave these accounts out.

```js
const QUANTUM_RESISTANT_TYPES = ["mldsa65", "falcon512", "falcon1024"]
const isQuantumResistant = (account) => QUANTUM_RESISTANT_TYPES.includes(account.type)

const injected = await window.injectedWeb3[source].enable("My dApp")
const accounts = await injected.accounts.get()
```

- **`@polkadot/extension-dapp`:** `web3Accounts()` keeps `type`, so `isQuantumResistant(account)` works on its result. Don't pass an `accountType` filter that leaves these types out. `accountMode` is dropped; read it from `injected.accounts.get()` if you need it.
- **polkadot.js keyring:** don't pass these accounts to `keyring.addFromAddress`. It doesn't know their type.
- **polkadot-api:** use `getPolkadotSignerFromPjs` (`@polkadot-api/pjs-signer`) directly instead of `connectInjectedExtension`, which drops these accounts. See below.

### 2. Sign and track transactions

Ask for the signed transaction, broadcast it as returned, and follow it by the hash of those bytes.

**polkadot.js.** Don't use `signAndSend`: it broadcasts the returned transaction, but follows a different hash (that of the transaction it would have built itself), so it never sees the transaction's events.

```js
import { blake2AsHex } from "@polkadot/util-crypto"

// keep the wallet's signed transaction: what signAsync returns isn't it in every polkadot.js version
let bytes
const signer = {
  signPayload: async (payload) => {
    const result = await injected.signer.signPayload(payload)
    bytes = result.signedTransaction
    return result
  },
}

const tx = api.tx.subtensorModule.addStake(hotkey, netuid, amount)
await tx.signAsync(account.address, { signer, withSignedTransaction: true })
const hash = blake2AsHex(bytes, 256) // the hash to look for in blocks

await api.rpc.author.submitAndWatchExtrinsic(bytes, (status) => {
  // when status is InBlock or Finalized, find the extrinsic with `hash` in that block and read
  // its events (ExtrinsicSuccess / ExtrinsicFailed)
})
```

**polkadot-api.** It already asks for the signed transaction, broadcasts it and follows it by its own hash. Only the account list needs changing:

```js
import { getPolkadotSignerFromPjs } from "@polkadot-api/pjs-signer"

const signer = getPolkadotSignerFromPjs(
  account.address,
  injected.signer.signPayload,
  injected.signer.signRaw,
)
```

- Sending `withSignedTransaction: true` for every account is harmless: ordinary accounts return a signed transaction too.
- Quantum-resistant accounts work on Bittensor mainnet and testnet only. Other networks are refused.

### 3. Don't offer message signing

Hide or disable "sign message", wallet sign-in and anything else that calls `signRaw` for quantum-resistant accounts, and say why: Bittensor doesn't define message signing for these accounts. Sign-in has to use another account or another method, such as email.

### 4. Fees

The transaction is larger than a classical one: +1.7 KB for Falcon-512, +3.2 KB for Falcon-1024, +5.4 KB for ML-DSA-65. Fee estimates made with a classical dummy signature are too low. The wallet's approval popup shows the real fee.

### 5. Hashed (rotating) accounts

When `accountMode` is `"hashed"`, the account signs with a new key after every transaction:

- It must be registered on chain before its first transaction.
- It can have only one transaction in flight. The wallet refuses to sign another until the previous one is finalized.
- Its receiving address is a `tao_` address, shown in the wallet's Receive screen.

### Errors

| Situation                                           | Error message                                                                                                                                            |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signRaw` or sign-in                                | `Quantum-resistant accounts cannot sign messages: Bittensor defines no message signing for them`                                                         |
| `signPayload` without `withSignedTransaction: true` | `Quantum-resistant accounts need a signed transaction: call signPayload with withSignedTransaction: true and broadcast the signedTransaction it returns` |
| Not a Bittensor network                             | `Quantum-resistant accounts work on Bittensor only`                                                                                                      |

## Where it lives in the code

- Account type and mode: `getPjsInjectedAccount` in `packages/extension-core/src/domains/accounts/helpers.ts`
- Refusals before a popup: `packages/extension-core/src/domains/signing/requests.ts`
- Signing after approval: `signingApproveMlDsa` in `packages/extension-core/src/domains/signing/handler.ts`
