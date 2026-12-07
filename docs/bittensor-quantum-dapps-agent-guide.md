# Supporting quantum-resistant accounts from the Taostats Wallet: a guide for coding agents

This guide is for a coding agent adding support to a Bittensor dApp. It covers what to change and what to leave alone, with working code.

Background and design decisions: [bittensor-quantum-dapps.md](./bittensor-quantum-dapps.md).

## Summary

- The Taostats Wallet extension registers as `window.injectedWeb3["taostats"]`. It follows the standard polkadot.js injected API.
- It can hold Bittensor quantum-resistant accounts. Each is listed with its signing scheme as `type`: `"mldsa65"`, `"falcon512"` or `"falcon1024"`. It also has an `accountMode` field: `"standard"` (fixed key) or `"hashed"` (rotating keys).
- **Ordinary accounts (`sr25519`, `ed25519`, `ecdsa`, `ethereum`) are unchanged.** Keep every existing code path for them exactly as it is. Add the new behaviour as a branch that only runs for quantum-resistant accounts.
- A quantum-resistant account's proof (1.7 to 5.4 KB) goes in the extrinsic's signer field. Only the wallet can build the transaction, so the dApp must broadcast the wallet's signed transaction as-is.
- These accounts can't sign messages. `signRaw` is always refused.
- They only work on Bittensor mainnet and testnet.

## Rules

1. **Detect** quantum-resistant accounts by `type`. Don't infer it from anything else.
2. **List them yourself** from `injected.accounts.get()` / `subscribe()`. Several library helpers drop accounts with types they don't know.
3. **Sign** with `signPayload` and `withSignedTransaction: true`. Keep the `signedTransaction` the wallet returns.
4. **Broadcast those exact bytes.** Don't rebuild the extrinsic from `signature`.
5. **Track the transaction** by blake2-256 of those bytes. With polkadot.js, don't use `signAndSend`. It broadcasts the right bytes but follows a different hash, so it never sees the result.
6. **Don't offer message signing.** Hide or disable sign-in, "sign message" and anything else that calls `signRaw`, and say why.
7. **Fees:** add the length fee for the extra bytes. Estimates made with a dummy classical signature are too low.
8. **Rotating accounts (`accountMode: "hashed"`)** allow only one transaction in flight. Wait for the previous one before allowing the next.
9. **Leave ordinary accounts alone.** Nothing they do should change, including fees, signing calls and hashes.

## 1. Detect and list accounts

```ts
export const QUANTUM_RESISTANT_TYPES = ["mldsa65", "falcon512", "falcon1024"] as const
export type QuantumResistantType = (typeof QUANTUM_RESISTANT_TYPES)[number]

export const isQuantumResistant = (account: { type?: string | null } | null | undefined): boolean =>
  typeof account?.type === "string" &&
  (QUANTUM_RESISTANT_TYPES as readonly string[]).includes(account.type)

const injected = await window.injectedWeb3["taostats"].enable("My dApp")
const accounts = await injected.accounts.get()
// { address, name, type: "sr25519" }                                  ordinary, unchanged
// { address, name, type: "mldsa65", accountMode: "standard" }         quantum-resistant
```

How the common libraries handle these accounts:

| Library                                     | What happens                                                                                     | What to do                                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `@polkadot/extension-dapp` `web3Accounts()` | Keeps `type` and drops `accountMode`. An `accountType: ["sr25519"]` filter drops these accounts. | Don't filter them out. Read `accountMode` from `injected.accounts.get()`.                           |
| polkadot.js keyring `addFromAddress`        | Throws: the type is unknown.                                                                     | Never pass these accounts to it. Catch errors around it, so one account can't break the whole list. |
| `@polkadot/ui-keyring`                      | Logs and skips the account.                                                                      | List them from `injected.accounts.get()`.                                                           |
| polkadot-api `connectInjectedExtension`     | Drops accounts of unknown types.                                                                 | Read the accounts yourself and use `getPolkadotSignerFromPjs` (section 3).                          |

The wallet only gives a site the quantum-resistant accounts the user connects to it.

## 2. Sign and send with polkadot.js (`@polkadot/api`)

Use this only for quantum-resistant accounts. Ordinary accounts keep using `signAndSend`.

```ts
import type { ApiPromise } from "@polkadot/api"
import type { Signer, SubmittableExtrinsic } from "@polkadot/api/types"
import type { ExtrinsicStatus } from "@polkadot/types/interfaces"
import { SubmittableResult } from "@polkadot/api"
import { u8aToHex } from "@polkadot/util"
import { blake2AsHex } from "@polkadot/util-crypto"

type Hex = `0x${string}`

/** Signs `tx` and returns the wallet's own signed extrinsic and its on-chain hash. */
export async function signForBroadcast(
  tx: SubmittableExtrinsic<"promise">,
  address: string,
  walletSigner: Signer, // injected.signer
): Promise<{ signedTransaction: Hex; txHash: Hex }> {
  // Keep the wallet's bytes: what signAsync leaves on `tx` isn't them in every polkadot.js version.
  let signedTransaction: Hex | undefined
  const signer: Signer = {
    // No signRaw on purpose: polkadot.js then always uses signPayload.
    signPayload: async (payload) => {
      const result = await walletSigner.signPayload!(payload)
      const bytes = result.signedTransaction
      signedTransaction = bytes ? (typeof bytes === "string" ? bytes : u8aToHex(bytes)) : undefined
      return result
    },
  }

  await tx.signAsync(address, { signer, withSignedTransaction: true })
  if (!signedTransaction) throw new Error("The wallet did not return the signed transaction")

  return { signedTransaction, txHash: blake2AsHex(signedTransaction, 256) }
}

/** Broadcasts the signed bytes and reports every status, with the extrinsic's events once it is in a block. */
export async function submitAndWatch(
  api: ApiPromise,
  signedTransaction: Hex,
  txHash: Hex,
  onResult: (result: SubmittableResult) => void,
): Promise<() => void> {
  const toResult = async (status: ExtrinsicStatus): Promise<SubmittableResult> => {
    const hash = api.registry.createType("Hash", txHash)
    if (!status.isInBlock && !status.isFinalized)
      return new SubmittableResult({ status, txHash: hash })

    const blockHash = status.isInBlock ? status.asInBlock : status.asFinalized
    const { block, events } = await api.derive.tx.events(blockHash)
    const txIndex = block.block.extrinsics.findIndex((xt) => xt.hash.toHex() === txHash)
    if (txIndex === -1) return new SubmittableResult({ status, txHash: hash })

    return new SubmittableResult({
      status,
      txHash: hash,
      txIndex,
      blockNumber: block.block.header.number.unwrap(),
      events: events.filter(
        ({ phase }) => phase.isApplyExtrinsic && phase.asApplyExtrinsic.eqn(txIndex),
      ),
    })
  }

  // Handle updates one at a time, so a slow InBlock lookup can't land after Finalized.
  let queue = Promise.resolve()
  return api.rpc.author.submitAndWatchExtrinsic(signedTransaction, (status) => {
    queue = queue.then(async () => onResult(await toResult(status))).catch(console.error)
  })
}
```

Use it from the existing submit function, branching on the account type:

```ts
if (isQuantumResistant(account)) {
  const { signedTransaction, txHash } = await signForBroadcast(tx, account.address, injected.signer)
  await submitAndWatch(api, signedTransaction, txHash, (result) => handleResult(result))
  return
}
// ordinary accounts: the existing code, unchanged
await tx.signAndSend(account.address, { signer: injected.signer }, handleResult)
```

`SubmittableResult` has the same shape `signAndSend` passes to its callback. Existing result handling (`status.isInBlock`, `ExtrinsicSuccess` / `ExtrinsicFailed`, `dispatchError`) works unchanged. Unsubscribe once the status is Finalized, Dropped, Invalid, Usurped or FinalityTimeout.

### Transactions wrapped inside other transactions

Some calls embed a signed extrinsic inside another one, for example MEV Shield's encrypted submission. For these, embed the wallet's `signedTransaction` bytes, not `signedTx.toU8a()`. Use `signForBroadcast` to get them.

## 3. Sign and send with polkadot-api

polkadot-api already asks for the signed transaction (`withSignedTransaction: true`), broadcasts it and follows it by its own hash. Only the signer setup changes:

```ts
import { getPolkadotSignerFromPjs } from "@polkadot-api/pjs-signer"

const signer = getPolkadotSignerFromPjs(
  account.address,
  injected.signer.signPayload,
  injected.signer.signRaw,
)
const result = await tx.signAndSubmit(signer)
```

Use this for accounts from `injected.accounts.get()`, because `connectInjectedExtension` drops quantum-resistant accounts. `signBytes` on this signer fails for quantum-resistant accounts (rule 6).

## 4. Fees

Estimates from `paymentInfo` (polkadot.js) or `getEstimatedFees` (polkadot-api) are sized with a classical signature. Add the length fee for the bytes the proof adds:

| `type`       | Extra bytes |
| ------------ | ----------- |
| `falcon512`  | 1,700       |
| `falcon1024` | 3,200       |
| `mldsa65`    | 5,400       |

```ts
const EXTRA_BYTES: Record<QuantumResistantType, number> = {
  falcon512: 1_700,
  falcon1024: 3_200,
  mldsa65: 5_400,
}

let fee = (await tx.paymentInfo(account.address)).partialFee.toBigInt()
if (isQuantumResistant(account)) {
  const extra = await api.call.transactionPaymentApi.queryLengthToFee(
    EXTRA_BYTES[account.type as QuantumResistantType],
  )
  fee += BigInt(extra.toString())
}
```

The length fee isn't scaled by the fee multiplier, so it adds straight onto `partialFee`. The wallet's approval popup shows the real fee.

## 5. Rotating accounts (`accountMode: "hashed"`)

- The account must be registered on chain before its first transaction. The user registers it in the wallet.
- It signs with a new key after every transaction, so it can have only one transaction in flight. Disable submit until the previous one is finalized, or show the wallet's error (below).
- Its receiving address is a `tao_` address, shown in the wallet's Receive screen.

## 6. Errors

The wallet's errors arrive as rejected promises from `signPayload` / `signRaw`. Match on these messages to show a helpful explanation:

| When                                                | Message                                                                                                                                                  |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `signRaw`, sign-in                                  | `Quantum-resistant accounts cannot sign messages: Bittensor defines no message signing for them`                                                         |
| `signPayload` without `withSignedTransaction: true` | `Quantum-resistant accounts need a signed transaction: call signPayload with withSignedTransaction: true and broadcast the signedTransaction it returns` |
| Not Bittensor mainnet or testnet                    | `Quantum-resistant accounts work on Bittensor only`                                                                                                      |
| The network has the feature switched off            | `Quantum-resistant accounts are switched off on this network`                                                                                            |
| Rotating account not registered                     | `Register this account on Bittensor first`                                                                                                               |
| Rotating account with a transaction in flight       | `Wait until this account's previous transaction is confirmed`                                                                                            |
| The user rejected the request                       | `Cancelled`                                                                                                                                              |

The first three are refused before any popup opens.

## 7. Features that can't support these accounts yet

Disable these for quantum-resistant accounts, show a short notice, and refuse in code before signing:

- anything that calls `signRaw`: sign-in, "sign message", off-chain orders or intents signed as messages
- flows signed by a library that builds the extrinsic from `signature` and can't take `signedTransaction`
- flows that hand the account to another SDK's signer, unless that SDK broadcasts the wallet's `signedTransaction`

## 8. Checklist

- [ ] Quantum-resistant accounts appear in the account picker, read from `injected.accounts.get()`.
- [ ] Ordinary accounts list, sign, pay fees and broadcast exactly as before.
- [ ] Transactions from quantum-resistant accounts use `withSignedTransaction: true`, broadcast the wallet's bytes and are tracked by blake2-256 of them.
- [ ] Success and failure (events, `dispatchError`) are reported for these transactions.
- [ ] Message signing and sign-in are hidden or disabled for them, with a reason.
- [ ] Fee estimates include the extra length fee.
- [ ] A rotating account can't submit a second transaction while one is in flight.
- [ ] The wallet's error messages are shown in plain words.
- [ ] Tests cover both a quantum-resistant and an ordinary account for each changed path.

## Testing

Use Bittensor testnet. In the Taostats Wallet, create a quantum-resistant account ("New Quantum-Resistant Account" under Add account), fund it, and connect it to the dApp. Each scheme produces a different transaction size, so test at least one Falcon account and one ML-DSA-65 account.
