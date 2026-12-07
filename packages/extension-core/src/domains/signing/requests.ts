import { Account, isAccountBittensorQuantum } from "@taostats-wallet/keyring"

import type { Port } from "../../types/base"
import type { SubstrateSigningRequest } from "./types"
import { requestStore } from "../../libs/requests/store"
import { chaindataProvider } from "../../rpcs/chaindata"
import { isRawPayload } from "../../util/isJsonPayload"
import { isBittensorNetworkId } from "../bittensor/constants"

// dapp developers read these: each says what the dapp can do (docs/bittensor-quantum-dapps.md)
export const MLDSA_MESSAGE_SIGNING_ERROR =
  "Quantum-resistant accounts cannot sign messages: Bittensor defines no message signing for them"
export const MLDSA_NETWORK_ERROR = "Quantum-resistant accounts work on Bittensor only"
export const MLDSA_SIGNED_TRANSACTION_ERROR =
  "Quantum-resistant accounts need a signed transaction: call signPayload with withSignedTransaction: true and broadcast the signedTransaction it returns"

/**
 * The signer field of a quantum-resistant transaction holds a 5 KB proof, so a dapp can't rebuild
 * the transaction from a signature: it must ask for the signed transaction. Bittensor defines no
 * message signing for these accounts.
 */
const assertMlDsaRequestSupported = async ({ payload }: SubstrateSigningRequest["request"]) => {
  if (isRawPayload(payload)) throw new Error(MLDSA_MESSAGE_SIGNING_ERROR)

  const network = await chaindataProvider.getNetworkByGenesisHash(payload.genesisHash)
  if (!network || !isBittensorNetworkId(network.id)) throw new Error(MLDSA_NETWORK_ERROR)

  // only `true` opts in: a dapp must not get a signed transaction it didn't explicitly ask for
  if (payload.withSignedTransaction !== true) throw new Error(MLDSA_SIGNED_TRANSACTION_ERROR)
}

export const signSubstrate = async (
  url: string,
  request: SubstrateSigningRequest["request"],
  account: Account,
  port: Port,
) => {
  if (isAccountBittensorQuantum(account)) await assertMlDsaRequestSupported(request)

  return requestStore.createRequest(
    {
      type: "substrate-sign",
      url,
      request,
      account,
    },
    port,
  )
}
