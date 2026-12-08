import { SignerPayloadJSON } from "@polkadot/types/types"
import { QuantumProfile, ScaleApi } from "@taostats-wallet/sapi"

/**
 * The fee shown for a dapp's signing request.
 *
 * A quantum-resistant account's transaction carries a proof of 1.7 to 5.4 KB, and the chain
 * charges weight to verify it. A fee priced with a classical dummy signature leaves both out (for
 * a Falcon-512 Add Stake through Taostats Shield, 960,915 rao against the 1,143,449 the chain
 * charged), so those accounts are priced with `sapi.getFeeEstimate`, which builds a fake-signed
 * transaction carrying a proof of the account's size and profile. Ordinary accounts keep the
 * classical estimate.
 */
export const getSignRequestPartialFee = async ({
  payload,
  sapi,
  getQuantumProfile,
  getClassicalFee,
}: {
  payload: SignerPayloadJSON
  sapi: Pick<ScaleApi, "getFeeEstimate"> | null | undefined
  getQuantumProfile: (address: string) => Promise<QuantumProfile | null>
  getClassicalFee: () => Promise<bigint>
}): Promise<bigint> => {
  if (sapi && (await getQuantumProfile(payload.address))) return sapi.getFeeEstimate(payload)

  return getClassicalFee()
}
