// Adapted from Talisman Wallet (GPL-3.0)
import { hex } from "@taostats-wallet/crypto"
import { ScaleApi } from "@taostats-wallet/sapi"

import { getQuantumRegistrationDescriptor } from "../../SendFunds/receivingAddress"

/** The deposit governance set, else the runtime's default */
export const getRegistrationDeposit = async (sapi: ScaleApi) =>
  (await sapi.getStorage<bigint | null>(
    "HashedAccounts",
    "HashedAccountRegistrationDeposit",
    [],
  )) ?? sapi.getConstant<bigint>("HashedAccounts", "RegistrationDeposit")

/** Registers a rotating account, paid by `payer`, refusing a deposit above the one shown */
export const getRegisterPayload = ({
  sapi,
  payer,
  descriptor,
  deposit,
}: {
  sapi: ScaleApi
  payer: string
  descriptor: `0x${string}`
  deposit: bigint
}) => {
  return sapi.getExtrinsicPayload(
    "Utility",
    "batch_all",
    {
      calls: [
        sapi.getDecodedCall("HashedAccounts", "check_registration_deposit", {
          max_deposit: deposit,
        }),
        sapi.getDecodedCall("HashedAccounts", "register", {
          descriptor: getQuantumRegistrationDescriptor(hex.decode(descriptor.slice(2))),
        }),
      ],
    },
    { address: payer },
  )
}
