// Adapted from Talisman Wallet (GPL-3.0)
import { ScaleApi } from "@taostats-wallet/sapi"
import { FixedSizeBinary } from "@taostats-wallet/scale"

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
  const version = Number.parseInt(descriptor.slice(2, 4), 16)
  const algorithm = Number.parseInt(descriptor.slice(4, 6), 16)
  const initialCommitment = FixedSizeBinary.fromHex(`0x${descriptor.slice(6)}`)

  return sapi.getExtrinsicPayload(
    "Utility",
    "batch_all",
    {
      calls: [
        sapi.getDecodedCall("HashedAccounts", "check_registration_deposit", {
          max_deposit: deposit,
        }),
        sapi.getDecodedCall("HashedAccounts", "register", {
          descriptor: {
            type: "MlDsa65",
            value: { version, algorithm, initial_commitment: initialCommitment },
          },
        }),
      ],
    },
    { address: payer },
  )
}
