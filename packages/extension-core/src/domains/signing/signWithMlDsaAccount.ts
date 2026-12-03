import { TypeRegistry } from "@polkadot/types"
import { SignerPayloadJSON } from "@polkadot/types/types"
import { DotNetworkId } from "@taostats-wallet/chaindata-provider"

import { chainConnector } from "../../rpcs/chain-connector"
import { withSecretKey } from "../keyring/withSecretKey"
import {
  HASHED_ACCOUNTS_ENABLED_KEY,
  MLDSA_DISABLED_ERROR,
  SCALE_TRUE,
  signMlDsaExtrinsic,
} from "./signMlDsaExtrinsic"

/**
 * Signs `payload` with the quantum-resistant (ML-DSA-65) account at its address, if the network has
 * these accounts switched on. Returns the whole signed extrinsic: it can't be rebuilt from a
 * signature, so callers must broadcast (or hand back) `signedTransaction` and watch `hash`.
 */
export const signWithMlDsaAccount = async (
  chainId: DotNetworkId,
  registry: TypeRegistry,
  payload: SignerPayloadJSON,
) => {
  const enabled = await chainConnector.send<string | null>(
    chainId,
    "state_getStorage",
    [HASHED_ACCOUNTS_ENABLED_KEY],
    false,
  )
  if (enabled !== SCALE_TRUE) throw new Error(MLDSA_DISABLED_ERROR)

  return withSecretKey(payload.address, (master) => signMlDsaExtrinsic(registry, payload, master))
}
