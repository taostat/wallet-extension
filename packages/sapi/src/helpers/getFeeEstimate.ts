import { AccountId, compact } from "@polkadot-api/substrate-bindings"
import { IRuntimeVersionBase, SignatureOptions, SignerPayloadJSON } from "@polkadot/types/types"
import { Binary } from "polkadot-api"

import log from "../log"
import { getExtrinsicDispatchInfo } from "./getExtrinsicDispatchInfo"
import { getRuntimeCallResult } from "./getRuntimeCallResult"
import { getTypeRegistry } from "./getTypeRegistry"
import { createMlDsaTx, getMlDsaFeeEstimateProof } from "./mlDsa"
import { getExtrinsicExtraAndCall } from "./pjsTxParts"
import { Chain, ChainInfo } from "./types"

/** Prices a bare (no length prefix) signed extrinsic with TransactionPaymentApi.query_info */
const queryPartialFee = async (chain: Chain, bytes: Uint8Array) => {
  const result = await getRuntimeCallResult<{ partial_fee: bigint }>(
    chain,
    "TransactionPaymentApi",
    "query_info",
    [Binary.fromBytes(bytes), bytes.length],
  )
  // Do not throw if partialFee is 0n. This is a valid response, eg: Bittensor remove_stake fee estimation is 0n.
  if (!result?.partial_fee && result.partial_fee !== 0n) {
    throw new Error("partialFee is not found")
  }
  return result.partial_fee
}

/**
 * A fake-signed extrinsic as large as the one `payload`'s account would sign, without its length
 * prefix. `extrinsic` is set for classical accounts, for the fallback fee query.
 */
export const getFeeEstimateTx = async (
  chain: Chain,
  payload: SignerPayloadJSON,
  chainInfo: ChainInfo,
) => {
  // TODO do this without PJS / registry => waiting for @polkadot-api/tx-utils
  const registry = getTypeRegistry(chain, payload)

  // Bittensor quantum-resistant accounts put a proof of 1.7 to 5.4 KB in the signer field: fees
  // depend on the encoded length, so price an extrinsic of that size
  const mlDsaProfile = await chain.connector.getQuantumProfile(payload.address)
  if (mlDsaProfile) {
    const signedTx = createMlDsaTx(
      getMlDsaFeeEstimateProof(AccountId().enc(payload.address), mlDsaProfile),
      getExtrinsicExtraAndCall(registry, payload),
    )
    const lengthPrefixSize = compact.enc(compact.dec(signedTx)).length
    return { bytes: signedTx.subarray(lengthPrefixSize), extrinsic: undefined }
  }

  const extrinsic = registry.createType("Extrinsic", payload)

  extrinsic.signFake(payload.address, {
    appId: 0,
    nonce: payload.nonce,
    blockHash: payload.blockHash,
    genesisHash: payload.genesisHash,
    runtimeVersion: {
      specVersion: chainInfo.specVersion,
      transactionVersion: chainInfo.transactionVersion,
      // other fields aren't necessary for signing
    } as IRuntimeVersionBase,
  } as SignatureOptions)

  return { bytes: extrinsic.toU8a(true), extrinsic }
}

export const getFeeEstimate = async (
  chain: Chain,
  payload: SignerPayloadJSON,
  chainInfo: ChainInfo,
) => {
  const { bytes, extrinsic } = await getFeeEstimateTx(chain, payload, chainInfo)
  if (!extrinsic) return queryPartialFee(chain, bytes)

  try {
    return await queryPartialFee(chain, bytes)
  } catch (err) {
    log.error("Failed to get fee estimate using getRuntimeCallValue", { err })
  }

  // fallback to pjs encoded state call, in case the above fails (extracting runtime calls codecs might require metadata V15)
  // Note: PAPI will consider TransactionPaymentApi as first class api so it should work even without V15, but this is not the case yet.
  const { partialFee } = await getExtrinsicDispatchInfo(chain, extrinsic)

  return BigInt(partialFee)
}
