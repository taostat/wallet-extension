import { TypeRegistry } from "@polkadot/types"
import { sign as signExtrinsic } from "@polkadot/types/extrinsic/util"
import { hexToU8a, u8aToHex } from "@polkadot/util"
import { SignerPayloadJSON } from "@substrate/txwrapper-core"
import { DotNetwork } from "@taostats-wallet/chaindata-provider"
import { blake2b256, encryptKemAeadV1, encryptKemAeadV2 } from "@taostats-wallet/crypto"
import { isAccountBittensorQuantum } from "@taostats-wallet/keyring"
import {
  assertMevShieldCiphertextLength,
  MEV_SHIELD_CIPHERTEXT_OVERHEAD_V1,
  MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2,
} from "@taostats-wallet/sapi"
import { Binary, FixedSizeBinary, mergeUint8, parseMetadataRpc } from "@taostats-wallet/scale"
import { log, TAOSTATS_API_URL } from "extension-shared"

import { ExtensionHandler } from "../../libs/Handler"
import { chainConnector } from "../../rpcs/chain-connector"
import { chaindataProvider } from "../../rpcs/chaindata"
import { MessageHandler, MessageTypes, RequestTypes, ResponseType } from "../../types"
import { Port } from "../../types/base"
import { getMetadataDef } from "../../util/getMetadataDef"
import { getTypeRegistry } from "../../util/getTypeRegistry"
import { keyringStore } from "../keyring/store"
import { withPjsKeyringPair } from "../keyring/withPjsKeyringPair"
import { SignedExtrinsic } from "../signing/signMlDsaExtrinsic"
import { signWithMlDsaAccount, SignWithMlDsaAccountOptions } from "../signing/signWithMlDsaAccount"
import {
  deferTransactionExplorerLink,
  dismissTransaction,
  ExtrinsicInBlock,
  getExtrinsicHash,
  setTransactionExplorerId,
  updateTransactionStatus,
  watchSubstrateTransaction,
} from "../transactions"
import { getExtrinsicOutcome } from "./extrinsicEvents"

export class SubHandler extends ExtensionHandler {
  private getMevShieldMode(specVersion: number): "v1" | "disabled" | "v2" {
    if (specVersion <= 384) return "v1"
    if (specVersion === 385) return "disabled"
    return "v2"
  }

  /** Sign `payload` with its account's keypair, as `submit` and `sign` do. */
  private signWithKeypair = (
    chain: DotNetwork,
    registry: TypeRegistry,
    payload: SignerPayloadJSON,
  ) =>
    withPjsKeyringPair(payload.address, async (pair) => {
      const extrinsicPayload = registry.createType("ExtrinsicPayload", payload, {
        version: payload.version,
      })

      // LAOS signing bug workaround
      return typeof chain?.hasExtrinsicSignatureTypePrefix !== "boolean"
        ? // use default value of `withType`
          // (auto-detected by whether `ExtrinsicSignature` is an `Enum` or not in the chain metadata)
          extrinsicPayload.sign(pair).signature
        : // use override value of `withType` from chaindata
          u8aToHex(
            signExtrinsic(registry, pair, extrinsicPayload.toU8a({ method: true }), {
              // use chaindata override value of `withType`
              withType: chain.hasExtrinsicSignatureTypePrefix,
            }),
          )
    })

  /**
   * Sign `payload` with its account's key and return the signed extrinsic. Bittensor ML-DSA
   * accounts carry their proof in the signer field, so their extrinsic can't be rebuilt from a
   * signature: always use the signed transaction and hash returned here.
   */
  private signExtrinsic = async (
    chain: DotNetwork,
    registry: TypeRegistry,
    metadataRpc: `0x${string}` | undefined,
    payload: SignerPayloadJSON,
    mlDsaOptions?: SignWithMlDsaAccountOptions,
  ): Promise<SignedExtrinsic> => {
    const account = await keyringStore.getAccount(payload.address)

    if (isAccountBittensorQuantum(account))
      return (
        await signWithMlDsaAccount(chain.id, registry, metadataRpc, payload, mlDsaOptions)
      ).unwrap()

    const signature = (await this.signWithKeypair(chain, registry, payload)).unwrap()
    return assembleExtrinsic(registry, payload, signature)
  }

  private submit: MessageHandler<"pri(substrate.rpc.submit)"> = async ({
    payload,
    signature,
    txInfo,
  }) => {
    const chain = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
    if (!chain) throw new Error(`Chain not found for genesis hash ${payload.genesisHash}`)

    const { registry, metadataRpc } = await getTypeRegistry(
      payload.genesisHash,
      payload.specVersion,
      payload.signedExtensions,
    )

    const signed = signature
      ? assembleExtrinsic(registry, payload, signature)
      : await this.signExtrinsic(chain, registry, metadataRpc, payload)
    const { hash } = signed

    await watchSubstrateTransaction(chain, registry, payload, signed.signature, {
      txInfo,
      extrinsicHash: hash,
    })

    try {
      await chainConnector.send(chain.id, "author_submitExtrinsic", [signed.signedTransaction])
    } catch (err) {
      if (hash) dismissTransaction(hash)
      throw err
    }

    return { hash }
  }

  /**
   * Sign `payload` without broadcasting it. Only for accounts whose key is in this wallet (keypair):
   * nothing is shown to the user here, so the caller must have asked for their consent already.
   */
  private sign: MessageHandler<"pri(substrate.rpc.sign)"> = async ({ payload }) => {
    const account = await keyringStore.getAccount(payload.address)
    if (!account) throw new Error(`Can't sign: account ${payload.address} is not in this wallet`)
    if (account.type !== "keypair")
      throw new Error(
        `Can't sign: only an account whose key is in this wallet (keypair) can sign here, and ${payload.address} is a ${account.type} account`,
      )
    // `submitAndWatch` rebuilds the extrinsic from the signature, which these accounts can't do
    if (isAccountBittensorQuantum(account))
      throw new Error("Can't sign: quantum-resistant accounts can't sign here yet")

    const chain = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
    if (!chain) throw new Error(`Chain not found for genesis hash ${payload.genesisHash}`)

    const { registry } = await getTypeRegistry(
      payload.genesisHash,
      payload.specVersion,
      payload.signedExtensions,
    )

    const result = await this.signWithKeypair(chain, registry, payload)
    if (result.err) {
      const reason = result.val instanceof Error ? result.val.message : result.val
      throw new Error(`Can't sign: ${reason}`)
    }

    const signature = result.val
    return { signature, extrinsicHash: getExtrinsicHash(registry, payload, signature) }
  }

  /**
   * Broadcast `payload` with a `signature` from `sign`, and resolve once it is in a block (best or
   * finalized, whichever is seen first) with that block's hash and the extrinsic's own events.
   * The extrinsic is watched like `submit`'s (History entry, status updates); the watch's own
   * subscriptions say when it is in a block.
   */
  private submitAndWatch: MessageHandler<"pri(substrate.rpc.submitAndWatch)"> = async ({
    payload,
    signature,
    txInfo,
  }) => {
    const chain = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
    if (!chain) throw new Error(`Chain not found for genesis hash ${payload.genesisHash}`)

    const { registry } = await getTypeRegistry(
      payload.genesisHash,
      payload.specVersion,
      payload.signedExtensions,
    )

    const tx = registry.createType(
      "Extrinsic",
      { method: payload.method },
      { version: payload.version },
    )

    // apply signature to the modified payload
    tx.addSignature(payload.address, signature, payload)

    const hash = tx.hash.toHex()

    let onInBlock!: (inBlock: ExtrinsicInBlock | null) => void
    const inBlock = new Promise<ExtrinsicInBlock | null>((resolve) => {
      onInBlock = resolve
    })

    const watchedHash = await watchSubstrateTransaction(chain, registry, payload, signature, {
      txInfo,
      onInBlock,
    })
    if (!watchedHash) {
      await dismissTransaction(hash)
      throw new Error(`Couldn't watch extrinsic ${hash}, so it was not submitted`)
    }

    try {
      await chainConnector.send(chain.id, "author_submitExtrinsic", [tx.toHex()])
    } catch (err) {
      dismissTransaction(hash)
      const reason = err instanceof Error ? err.message : String(err)
      throw new Error(`Couldn't submit extrinsic ${hash}: ${reason}`, { cause: err })
    }

    const found = await inBlock
    if (!found)
      throw new Error(
        `Extrinsic ${hash} was submitted but not seen in a block within 90 seconds. It may still be included: check the account's history before trying again.`,
      )

    return {
      blockHash: found.blockHash,
      ...getExtrinsicOutcome(registry, found.events, found.extrinsicIndex),
    }
  }

  private submitWithBittensorMevShield: MessageHandler<"pri(substrate.rpc.submit.withBittensorMevShield)"> =
    async ({ payload, txInfo }) => {
      const chain = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
      if (!chain) throw new Error(`Chain not found for genesis hash ${payload.genesisHash}`)

      const { registry, metadataRpc } = await getTypeRegistry(
        payload.genesisHash,
        payload.specVersion,
        payload.signedExtensions,
      )
      if (!metadataRpc) throw new Error("Metadata RPC not found")

      const mevShieldMode = this.getMevShieldMode(Number(payload.specVersion))
      if (mevShieldMode === "disabled") {
        throw new Error("MEV shield is disabled on this chain version")
      }

      // increment nonce of the inner payload as it will be executed after the wrapper transaction
      const innerPayload: SignerPayloadJSON = {
        ...payload,
        nonce: toPjsHex(BigInt(payload.nonce) + 1n),
      }

      const innerTx = await this.signExtrinsic(chain, registry, metadataRpc, innerPayload, {
        isShieldedInner: true,
      })
      const signedInnerHash = innerTx.hash

      // fetch MevShield next key from chain storage
      const { builder } = parseMetadataRpc(metadataRpc)
      const storageCodec = builder.buildStorage("MevShield", "NextKey")
      const stateKey = storageCodec.keys.enc()
      const hexValue = await chainConnector.send<string | null>(
        chain.id,
        "state_getStorage",
        [stateKey],
        false,
      )
      if (!hexValue) throw new Error("MevShield NextKey not found")
      const nextKeyBinary = storageCodec.value.dec(hexValue) as Binary

      const innerBytes = hexToU8a(innerTx.signedTransaction)

      let ciphertextBytes: Uint8Array
      let commitment: Uint8Array | undefined

      if (mevShieldMode === "v1") {
        ciphertextBytes = await encryptKemAeadV1(nextKeyBinary.asBytes(), innerBytes)
        commitment = blake2b256(innerBytes)
      } else {
        ciphertextBytes = await encryptKemAeadV2(nextKeyBinary.asBytes(), innerBytes)
      }
      // before the carrier is signed: nothing is broadcast yet
      assertMevShieldCiphertextLength(ciphertextBytes.length)

      const { codec, location } = builder.buildCall("MevShield", "submit_encrypted")
      const args =
        mevShieldMode === "v1"
          ? {
              commitment: new FixedSizeBinary(commitment as Uint8Array),
              ciphertext: new Binary(ciphertextBytes),
            }
          : {
              ciphertext: new Binary(ciphertextBytes),
            }
      const method = Binary.fromBytes(mergeUint8([new Uint8Array(location), codec.enc(args)]))

      // Subtensor CheckMortality rejects submitEncrypted with immortal era or period > 8
      // (InvalidTransaction::Stale → "Transaction is outdated"). Stake payloads use period 64;
      // rebuild a period-8 mortal era from the same birth block as the inner payload.
      const submitEncryptedEraPeriod = 8
      const blockNumber = Number(BigInt(payload.blockNumber))
      const era = registry
        .createType("ExtrinsicEra", {
          current: blockNumber,
          period: submitEncryptedEraPeriod,
        })
        .toHex()

      const outerPayload: SignerPayloadJSON = {
        ...payload,
        method: method.asHex(),
        mode: 0,
        metadataHash: undefined,
        era,
      }

      // sign the outer tx payload
      const outerTx = await this.signExtrinsic(chain, registry, metadataRpc, outerPayload)
      const signedOuterHash = outerTx.hash

      // watch execution of both transactions (both should appear in tx history)
      await watchSubstrateTransaction(chain, registry, outerPayload, outerTx.signature, {
        txInfo,
        extrinsicHash: signedOuterHash,
      })
      await watchSubstrateTransaction(chain, registry, innerPayload, innerTx.signature, {
        txInfo,
        extrinsicHash: signedInnerHash,
      })

      try {
        // submit only outer tx
        await chainConnector.send(chain.id, "author_submitExtrinsic", [outerTx.signedTransaction])
      } catch (err) {
        if (signedInnerHash) dismissTransaction(signedInnerHash)
        if (signedOuterHash) dismissTransaction(signedOuterHash)
        throw err
      }

      return { hash: signedOuterHash }
    }

  private submitWithTaostatsShield: MessageHandler<"pri(substrate.rpc.submit.withTaostatsShield)"> =
    async ({ payload, txInfo, signedInnerTxHex }) => {
      const chain = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
      if (!chain) throw new Error(`Chain not found for genesis hash ${payload.genesisHash}`)

      const { registry, metadataRpc } = await getTypeRegistry(
        payload.genesisHash,
        payload.specVersion,
        payload.signedExtensions,
      )
      if (!metadataRpc) throw new Error("Metadata RPC not found")

      const mevShieldMode = this.getMevShieldMode(Number(payload.specVersion))
      if (mevShieldMode === "disabled") {
        throw new Error("MEV shield is disabled on this chain version")
      }

      const innerPayload: SignerPayloadJSON = {
        ...payload,
      }

      let signatureInner: `0x${string}`
      let signedInnerHash: `0x${string}`
      let signedInnerTxHexToSubmit: `0x${string}`

      if (signedInnerTxHex) {
        const innerTx = registry.createType("Extrinsic", hexToU8a(signedInnerTxHex))
        signatureInner = innerTx.signature.toHex()
        signedInnerHash = innerTx.hash.toHex()
        signedInnerTxHexToSubmit = signedInnerTxHex
      } else {
        const innerTx = await this.signExtrinsic(chain, registry, metadataRpc, innerPayload)

        signatureInner = innerTx.signature
        signedInnerHash = innerTx.hash
        signedInnerTxHexToSubmit = innerTx.signedTransaction
      }

      // Taostats encrypts it into the same carrier: refuse here what the chain would refuse there
      assertMevShieldCiphertextLength(
        hexToU8a(signedInnerTxHexToSubmit).length +
          (mevShieldMode === "v1"
            ? MEV_SHIELD_CIPHERTEXT_OVERHEAD_V1
            : MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2),
      )

      // Register the pending transaction before the shield API responds.
      // The in-progress screen opens on this inner hash, without an explorer link.
      await watchSubstrateTransaction(chain, registry, innerPayload, signatureInner, {
        txInfo,
        extrinsicHash: signedInnerHash,
      })
      await deferTransactionExplorerLink(signedInnerHash)

      void this.postTaostatsShield(signedInnerTxHexToSubmit, mevShieldMode, signedInnerHash)

      return { hash: signedInnerHash }
    }

  private postTaostatsShield = async (
    signedInnerTxHex: `0x${string}`,
    mevShieldMode: "v1" | "v2",
    hash: `0x${string}`,
  ) => {
    try {
      if (!TAOSTATS_API_URL) throw new Error("TAOSTATS_API_URL is not configured")

      const response = await fetch(`${TAOSTATS_API_URL}/mevshield/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          signedInnerTxHex,
          mevShieldMode,
        }),
      })

      let raw: unknown
      try {
        raw = await response.json()
      } catch {
        throw new Error("Invalid response from Taostats Shield")
      }

      const data = raw as { success?: boolean; txHash?: string; hash?: string; error?: string }
      const explorerId = data.txHash || data.hash
      if (!response.ok || data.success === false) {
        throw new Error(
          data.error || `Taostats Shield submit failed: ${response.status} ${response.statusText}`,
        )
      }

      // The API hash is the one Taostats has indexed. The link stays hidden until it arrives.
      if (explorerId) await setTransactionExplorerId(hash, explorerId)
    } catch (err) {
      log.error("Taostats Shield submit failed", { err, hash })
      await updateTransactionStatus(hash, "error")
    }
  }

  private send: MessageHandler<"pri(substrate.rpc.send)"> = ({
    chainId,
    method,
    params,
    isCacheable,
  }) => {
    return chainConnector.send(chainId, method, params, isCacheable)
  }

  private metadata: MessageHandler<"pri(substrate.metadata.get)"> = ({
    genesisHash,
    specVersion,
  }) => {
    return getMetadataDef(genesisHash, specVersion)
  }

  public async handle<TMessageType extends MessageTypes>(
    id: string,
    type: TMessageType,
    request: RequestTypes[TMessageType],
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    port: Port,
  ): Promise<ResponseType<TMessageType>> {
    switch (type) {
      // --------------------------------------------------------------------
      // substrate RPC handlers -----------------------------
      // --------------------------------------------------------------------
      case "pri(substrate.rpc.send)":
        return this.send(request as RequestTypes["pri(substrate.rpc.send)"])

      case "pri(substrate.rpc.submit)":
        return this.submit(request as RequestTypes["pri(substrate.rpc.submit)"])

      case "pri(substrate.rpc.sign)":
        return this.sign(request as RequestTypes["pri(substrate.rpc.sign)"])

      case "pri(substrate.rpc.submitAndWatch)":
        return this.submitAndWatch(request as RequestTypes["pri(substrate.rpc.submitAndWatch)"])

      case "pri(substrate.rpc.submit.withBittensorMevShield)":
        return this.submitWithBittensorMevShield(
          request as RequestTypes["pri(substrate.rpc.submit.withBittensorMevShield)"],
        )

      case "pri(substrate.rpc.submit.withTaostatsShield)":
        return this.submitWithTaostatsShield(
          request as RequestTypes["pri(substrate.rpc.submit.withTaostatsShield)"],
        )

      // --------------------------------------------------------------------
      // substrate chain metadata -----------------------------
      // --------------------------------------------------------------------
      case "pri(substrate.metadata.get)":
        return this.metadata(request as RequestTypes["pri(substrate.metadata.get)"])
    }
    throw new Error(`Unable to handle message of type ${type} (substrate)`)
  }
}

const toPjsHex = (value: number | bigint, minByteLen?: number) => {
  let inner = value.toString(16)
  inner = (inner.length % 2 ? "0" : "") + inner
  const nPaddedBytes = Math.max(0, (minByteLen || 0) - inner.length / 2)
  return ("0x" + "00".repeat(nPaddedBytes) + inner) as `0x${string}`
}

/** The extrinsic `signature` (from a classical key) makes when applied to `payload` */
const assembleExtrinsic = (
  registry: TypeRegistry,
  payload: SignerPayloadJSON,
  signature: `0x${string}`,
): SignedExtrinsic => {
  const tx = registry.createType(
    "Extrinsic",
    { method: payload.method },
    { version: payload.version },
  )
  tx.addSignature(payload.address, signature, payload)
  return { signature, signedTransaction: tx.toHex(), hash: tx.hash.toHex() }
}
