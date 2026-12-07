import { act, renderHook } from "@testing-library/react"
import { Account } from "extension-core"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { api } from "@ui/api"

import useAuthorisedSiteById from "../useAuthorisedSiteById"

const ALICE = "5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY"
const UNREGISTERED = "5FNcHeq5GzzTVq8Ht2Q7wBXqxoXQ6DHSgLR5BPURGEmttHps"
const UNREGISTERED_CONNECTED = "5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty"
const REGISTERED = "5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y"

const ACCOUNTS = [ALICE, UNREGISTERED, UNREGISTERED_CONNECTED, REGISTERED].map(
  (address) => ({ address }) as Account,
)

vi.mock("@ui/api", () => ({ api: { authorizedSiteUpdate: vi.fn() } }))
vi.mock("@ui/state", () => ({
  useAuthorisedSites: () => ({
    "app.example": {
      id: "app.example",
      url: "https://app.example",
      addresses: [ALICE, UNREGISTERED_CONNECTED],
    },
  }),
}))
vi.mock("../useInjectableAccounts", () => ({ useInjectableAccounts: () => ACCOUNTS }))
vi.mock("@ui/domains/Account/BittensorRegistration/useBittensorRegistration", () => ({
  useUnregisteredRotatingAddresses: () => new Set([UNREGISTERED, UNREGISTERED_CONNECTED]),
}))

const renderSite = () => renderHook(() => useAuthorisedSiteById("app.example", "polkadot"))
const lastUpdate = () => vi.mocked(api.authorizedSiteUpdate).mock.lastCall?.[1].addresses

describe("connected site settings", () => {
  beforeEach(() => {
    vi.mocked(api.authorizedSiteUpdate).mockClear()
  })

  it("block connecting an unregistered rotating account that isn't connected yet", () => {
    const { result } = renderSite()

    expect(result.current.blockedAddresses).toEqual([UNREGISTERED])
  })

  it("connect all accounts but the blocked ones", () => {
    const { result } = renderSite()

    act(() => result.current.toggleAll(true))

    expect(lastUpdate()).toEqual([ALICE, UNREGISTERED_CONNECTED, REGISTERED])
  })

  it("still disconnect an unregistered rotating account that is connected", () => {
    const { result } = renderSite()

    act(() => result.current.toggleOne(UNREGISTERED_CONNECTED))

    expect(lastUpdate()).toEqual([ALICE])
  })
})
