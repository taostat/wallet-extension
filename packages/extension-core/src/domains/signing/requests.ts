import { Account, isAccountBittensorMlDsa } from "@taostats-wallet/keyring"

import type { Port } from "../../types/base"
import type { SubstrateSigningRequest } from "./types"
import { requestStore } from "../../libs/requests/store"

export const signSubstrate = (
  url: string,
  request: SubstrateSigningRequest["request"],
  account: Account,
  port: Port,
) => {
  // the signer field of their transactions holds a 5 KB proof, so a dapp can't rebuild one from a
  // signature, and Bittensor defines no message signing for them
  if (isAccountBittensorMlDsa(account))
    throw new Error("Quantum-resistant accounts cannot sign for dapps yet")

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
