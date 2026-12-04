# Bittensor quantum-resistant accounts in dApps

How the wallet exposes Bittensor's quantum-resistant accounts (ML-DSA-65, Falcon-512, Falcon-1024) to dApps, why it works this way, and what a dApp has to do to support them.

Decided 2026-12-04. Tracked in taostat/wallet-extension#19 (task 5, "dApp signer API").

## The problem

A quantum-resistant account's transaction doesn't fit the usual Polkadot signing model:

- Its proof is 1.7 to 5.4 KB and goes in the extrinsic's **signer** field, as `MultiAddress::Raw`. The signature field holds a fixed placeholder: `MultiSignature::Ed25519` with 64 bytes of `0x4d`.
- So a dApp can't take a signature from `signPayload` and build the transaction itself, as it does for sr25519 or ed25519. It needs the complete signed transaction from the wallet.
- Bittensor defines no message signing for these accounts, so `signRaw` and wallet sign-in can't work.

Until now dApps saw these accounts as ordinary `sr25519` accounts and found out only when signing was refused. A dApp couldn't hide message signing, explain why, or prepare the right transaction ahead of time.

## Decision

**Every account is listed the way dApps already expect. Quantum-resistant accounts also carry two optional fields that say what they are.**

```js
// injected.accounts.get() and injected.accounts.subscribe()
{ address: "5Cys…", name: "Main", type: "sr25519" }      // ordinary account: unchanged
{ address: "5Fuw…", name: "Vault", type: "sr25519",       // quantum-resistant account
  signingScheme: "mldsa65",                               // "mldsa65" | "falcon512" | "falcon1024"
  accountMode: "standard" }                               // "standard" | "hashed"
```

- `type` stays `sr25519` for quantum-resistant accounts, as before.
- `signingScheme` and `accountMode` appear on quantum-resistant accounts only. Every other account looks exactly as it did.
- The values are subtensor's own terms, the same ones `bittensor-core` and btcli use (`--crypto-type ms|falcon512|falcon1024`, `--type standard|hashed`). `hashed` is subtensor's name for an account with rotating keys.
- Signing is unchanged:
  - `signPayload` needs `withSignedTransaction: true` and returns the complete `signedTransaction`.
  - Anything else is refused before a popup opens, with an error that says what the dApp must do.
  - `signRaw` is always refused.

### Why

The wallet is used by many dApps we don't control, not only Taostats sites. The goal was that nothing changes for any dApp that doesn't care about these accounts, and that supporting them is a small, additive change for one that does.

- **No dApp breaks.** Ordinary accounts are untouched. Quantum-resistant accounts keep the type every dApp library already accepts. No dApp meets an unknown account type, which some could filter out or fail on, taking ordinary accounts down with them.
- **Some dApps work with no change.** dApps built on polkadot-api already send `withSignedTransaction: true` and broadcast what comes back, so quantum-resistant accounts can sign there today.
- **Other dApps fail clearly.** polkadot.js dApps that don't opt in get an error naming the fix. Nothing is broadcast that can't succeed.
- **Opting in is additive.** A dApp that wants full support reads two optional fields. It doesn't need different code for ordinary accounts.

### Options considered

1. **Put the scheme in `type`** (for example `type: "mldsa65"`). `type` is the one extra field that `@polkadot/extension-dapp`'s `web3Accounts()` keeps, so every dApp would see the marker without a lookup. Rejected: dApps that filter by type or build a keypair from it would hide these accounts, or fail on an unknown type. That risks breaking dApps the wallet works with today.
2. **Keep `sr25519` with no marker.** No dApp changes, but a dApp can only learn what an account is by being refused. Rejected: dApps can't hide message signing or sign-in, explain why, or track the right transaction hash.
3. **Keep `sr25519` and add optional fields.** Chosen.

Also decided:

- **No `signatureFormat` or other new field in the signing result.** The account fields already tell the dApp what it's dealing with, and the dApp must broadcast `signedTransaction` whatever the result says. A format name would be our own invention, with nothing upstream to match.
- **The fields aren't gated by a setting.** They describe the account and reveal nothing secret. The address already identifies the account on chain.

### Trade-off accepted

`@polkadot/extension-dapp`'s `web3Accounts()` rebuilds each account and keeps only `address`, `type`, `name`, `genesisHash` and `source`. dApps that use it (including Taostats' auth-gateway, taostats-web and delegates-app) have to read the fields with one extra lookup; see below.

## Supporting quantum-resistant accounts in a dApp

### 1. Detect them

If you call the extension directly:

```js
const injected = await window.injectedWeb3[source].enable("My dApp")
const accounts = await injected.accounts.get()
const isQuantumResistant = (account) => account.signingScheme !== undefined
```

If you use `@polkadot/extension-dapp`, `web3Accounts()` drops the fields. Look them up from the extension the account came from:

```js
const injected = await web3FromSource(account.meta.source)
const full = await injected.accounts.get()
const signingScheme = full.find((a) => a.address === account.address)?.signingScheme
```

### 2. Sign transactions

Ask for the signed transaction and broadcast it as returned:

```js
const { signedTransaction } = await injected.signer.signPayload({
  ...payload,
  withSignedTransaction: true,
})
```

- **polkadot-api** (`getPolkadotSignerFromPjs`) does this already.
- **polkadot.js:** pass `withSignedTransaction: true` in the options of `signAndSend`/`signAsync`. polkadot.js then broadcasts the returned transaction. But it still looks for the transaction in blocks under the hash of the transaction it would have built itself, so it never sees its events. For a quantum-resistant account, take the hash of the extrinsic you broadcast (blake2-256 of its bytes) and follow that one.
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

- Account fields: `getPjsInjectedAccount` in `packages/extension-core/src/domains/accounts/helpers.ts`
- Refusals before a popup: `packages/extension-core/src/domains/signing/requests.ts`
- Signing after approval: `signingApproveMlDsa` in `packages/extension-core/src/domains/signing/handler.ts`
