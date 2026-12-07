import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ScaleApi } from "@taostats-wallet/sapi"
import { renderHook, waitFor } from "@testing-library/react"
import { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"

import { parseReceivingAddress } from "../receivingAddress"
import { useRecipientRegistration } from "../useRecipientRegistration"

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, string>) =>
      key.replace(/{{(\w+)}}/g, (_, name) => values?.[name] ?? ""),
  }),
}))

const RECIPIENT = parseReceivingAddress(
  "tao_AQEHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHB2_GKIFP7N0l",
)
const DEPOSIT = 2n * 10n ** 8n

/** a network with receiving addresses switched on, where the recipient isn't registered */
const sapi = {
  id: "bittensor-testnet",
  getConstant: vi.fn(() => DEPOSIT),
  getStorage: vi.fn(async (pallet: string, entry: string) =>
    pallet === "AdminUtils" && entry === "HashedAccountsEnabled" ? true : null,
  ),
} as unknown as ScaleApi

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    {children}
  </QueryClientProvider>
)

describe("useRecipientRegistration", () => {
  it("asks for the deposit to register an unregistered recipient of TAO", async () => {
    const { result } = renderHook(
      () => useRecipientRegistration(sapi, RECIPIENT, "substrate-native"),
      { wrapper },
    )

    await waitFor(() =>
      expect(result.current.data).toEqual({ status: "unregistered", deposit: DEPOSIT }),
    )
  })

  it("refuses any other token at once, before reading the chain", async () => {
    vi.mocked(sapi.getStorage).mockClear()

    const { result } = renderHook(
      () => useRecipientRegistration(sapi, RECIPIENT, "substrate-dtao"),
      { wrapper },
    )

    await waitFor(() =>
      expect(result.current.error?.message).toBe("Only TAO can be sent to a receiving address"),
    )
    expect(sapi.getStorage).not.toHaveBeenCalled()
  })
})
