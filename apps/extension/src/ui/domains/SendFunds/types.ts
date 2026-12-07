import type { ReceivingRecipient } from "./receivingAddress"

export type SendFundsTransactionProps = {
  tokenId: string | undefined
  from: string | undefined
  to: string | undefined
  /** set when `to` was given as a `tao_` receiving address */
  receivingRecipient?: ReceivingRecipient | null
  value: string | undefined
  sendMax: boolean
  allowReap: boolean
}
