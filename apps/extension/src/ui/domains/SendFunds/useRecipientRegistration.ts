// Adapted from Talisman Wallet (GPL-3.0)
import { useQuery } from "@tanstack/react-query"
import { Token } from "@taostats-wallet/chaindata-provider"
import { ScaleApi } from "@taostats-wallet/sapi"
import { useTranslation } from "react-i18next"

import { getRegistrationDeposit } from "../Account/BittensorRegistration/registerTx"
import {
  isSameDescriptor,
  ReceivingRecipient,
  RecipientRegistration,
  StoredDescriptor,
} from "./receivingAddress"

export type { RecipientRegistration }

class RecipientRefusedError extends Error {}

const MAX_RETRIES = 3

const hasConstant = (sapi: ScaleApi, pallet: string, constant: string) => {
  try {
    sapi.getConstant(pallet, constant)
    return true
  } catch {
    return false
  }
}

/** Whether the account behind a receiving address is registered, else the deposit to register it */
export const useRecipientRegistration = (
  sapi: ScaleApi | null | undefined,
  recipient: ReceivingRecipient | null | undefined,
  tokenType: Token["type"] | undefined,
) => {
  const { t } = useTranslation()

  return useQuery({
    queryKey: ["recipientRegistration", sapi?.id, recipient?.receivingAddress, tokenType],
    queryFn: async (): Promise<RecipientRegistration | null> => {
      if (!sapi || !recipient) return null

      if (tokenType !== "substrate-native")
        throw new RecipientRefusedError(
          t("Only {{symbol}} can be sent to a receiving address", { symbol: "TAO" }),
        )

      if (!hasConstant(sapi, "HashedAccounts", "RegistrationDeposit"))
        throw new RecipientRefusedError(t("This network doesn't support receiving addresses"))

      const enabled = await sapi.getStorage<boolean | null>(
        "AdminUtils",
        "HashedAccountsEnabled",
        [],
      )
      if (!enabled)
        throw new RecipientRefusedError(
          t("This network doesn't accept transfers to receiving addresses right now"),
        )

      const record = await sapi.getStorage<{ descriptor: StoredDescriptor } | null>(
        "HashedAccounts",
        recipient.kind === "hashed" ? "Accounts" : "MlDsaAccounts",
        [recipient.address],
      )
      if (!record) return { status: "unregistered", deposit: await getRegistrationDeposit(sapi) }

      if (!isSameDescriptor(record.descriptor, recipient))
        throw new RecipientRefusedError(
          t("This receiving address doesn't match the account registered on the network"),
        )
      return { status: "registered" }
    },
    enabled: !!sapi && !!recipient,
    refetchInterval: 12_000,
    retry: (failureCount, error) =>
      !(error instanceof RecipientRefusedError) && failureCount < MAX_RETRIES,
  })
}
