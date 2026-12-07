import { compact } from "@polkadot-api/substrate-bindings"
import { mergeUint8 } from "@polkadot-api/utils"
import { SignerPayloadJSON } from "@polkadot/types/types"
import { Binary } from "polkadot-api"

import { getFeeEstimate, getFeeEstimateTx } from "./getFeeEstimate"
import { getPayloadWithMetadataHash } from "./getPayloadWithMetadataHash"
import { assertMevShieldCiphertextLength, MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2 } from "./mevShield"
import { toPjsHex } from "./papi"
import { Chain, ChainInfo } from "./types"

/**
 * The payload of a call, for pricing it locally: immortal era, nonce 0, genesis as the block hash.
 * Weight does not depend on the nonce or the head, so this does not read chain state.
 */
const getInclusionFeePayload = (
  chain: Chain,
  chainInfo: ChainInfo,
  palletName: string,
  methodName: string,
  args: unknown,
  address: string,
  genesisHash: `0x${string}`,
) => {
  const { codec, location } = chain.builder.buildCall(palletName, methodName)
  const method = Binary.fromBytes(mergeUint8([new Uint8Array(location), codec.enc(args)]))
  const signedExtensions = chain.metadata.extrinsic.signedExtensions.map((ext) => ext.identifier)

  const basePayload: SignerPayloadJSON = {
    address,
    genesisHash,
    blockHash: genesisHash,
    method: method.asHex(),
    signedExtensions,
    nonce: toPjsHex(0, 4),
    specVersion: toPjsHex(chainInfo.specVersion, 4),
    transactionVersion: toPjsHex(chainInfo.transactionVersion, 4),
    blockNumber: toPjsHex(0, 4),
    era: "0x00",
    tip: toPjsHex(0, 16),
    assetId: undefined,
    version: 4,
  }

  const { payload } = getPayloadWithMetadataHash(chain, chainInfo, basePayload)

  if (payload.signedExtensions.includes("CheckAppId"))
    (payload as SignerPayloadJSON & { appId: number }).appId = 0

  return payload
}

/** Prices a call with one TransactionPaymentApi_query_info, fake-signed locally */
export const getInclusionFee = async (
  chain: Chain,
  chainInfo: ChainInfo,
  palletName: string,
  methodName: string,
  args: unknown,
  address: string,
  genesisHash: `0x${string}`,
) =>
  getFeeEstimate(
    chain,
    getInclusionFeePayload(chain, chainInfo, palletName, methodName, args, address, genesisHash),
    chainInfo,
  )

/**
 * Prices a call sent with MEV Shield: the call itself, plus the `MevShield.submit_encrypted`
 * carrier holding it encrypted, which the same account signs and pays for. The carrier grows with
 * the signed call, which for quantum-resistant accounts includes a proof of 1.7 to 5.4 KB.
 * Throws if the encrypted call would be larger than the carrier accepts.
 */
export const getMevShieldInclusionFee = async (
  chain: Chain,
  chainInfo: ChainInfo,
  palletName: string,
  methodName: string,
  args: unknown,
  address: string,
  genesisHash: `0x${string}`,
) => {
  const innerPayload = getInclusionFeePayload(
    chain,
    chainInfo,
    palletName,
    methodName,
    args,
    address,
    genesisHash,
  )
  const { bytes: innerTx } = await getFeeEstimateTx(chain, innerPayload, chainInfo)

  // what gets encrypted is the signed call with its length prefix
  const ciphertextLength =
    compact.enc(innerTx.length).length + innerTx.length + MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2
  assertMevShieldCiphertextLength(ciphertextLength)

  const [innerFee, carrierFee] = await Promise.all([
    getFeeEstimate(chain, innerPayload, chainInfo),
    getInclusionFee(
      chain,
      chainInfo,
      "MevShield",
      "submit_encrypted",
      { ciphertext: Binary.fromBytes(new Uint8Array(ciphertextLength)) },
      address,
      genesisHash,
    ),
  ])

  return innerFee + carrierFee
}
