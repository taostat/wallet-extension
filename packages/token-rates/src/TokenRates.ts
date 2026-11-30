import { Token, TokenId } from "@taostats-wallet/chaindata-provider"
import { cloneDeep } from "lodash-es"

import {
  SUPPORTED_CURRENCIES,
  TokenRateCurrency,
  TokenRateData,
  TokenRates,
  TokenRatesList,
} from "./types"

export class TokenRatesError extends Error {
  response?: Response
  constructor(message: string, response?: Response) {
    super(message)
    this.response = response
  }
}

export const ALL_CURRENCY_IDS = Object.keys(SUPPORTED_CURRENCIES) as TokenRateCurrency[]
export type TokenRatesApiConfig = {
  apiUrl: string
}

export const DEFAULT_TOKEN_RATES_CONFIG: TokenRatesApiConfig = {
  // Use env override when set, otherwise fall back to production URL.
  // `??` ensures the type is always `string` (not `string | undefined`).
  apiUrl: process.env.TAOSTATS_API_URL ?? "https://taostats.io/api/wallet-extension",
}

export async function fetchTokenRates(
  tokens: Record<TokenId, Token>,
  currencyIdsParam: TokenRateCurrency[] = ALL_CURRENCY_IDS,
  config: TokenRatesApiConfig = DEFAULT_TOKEN_RATES_CONFIG,
): Promise<TokenRatesList> {
  const currencyIds = [...new Set(currencyIdsParam).add("tao")]

  const filteredTokens = Object.values(tokens)
    .filter((token) => token.type === "substrate-dtao")
    .map((token) => {
      return {
        id: token.id,
        type: token.type,
        netuid: token.netuid,
        networkId: token.networkId,
      }
    })
    .filter((token) => token.networkId === "bittensor")

  // taostats api call, returns all subnets
  const response = await fetch(`${config.apiUrl}/token-rates`)
  if (!response.ok) throw new TokenRatesError("Failed to fetch token rates", response)

  const rawTokenRates: RawTokenRates = await response.json()

  const ratesByNetuid = parseTokenRates(rawTokenRates, currencyIds)

  // build a TokenRatesList from the token prices result
  const ratesList: TokenRatesList = Object.fromEntries(
    filteredTokens.map((token) => [token.id, ratesByNetuid.get(String(token.netuid)) ?? null]),
  ) as TokenRatesList

  const rootEntry = ratesList["bittensor:substrate-dtao:0"]
  if (rootEntry) {
    ratesList["bittensor:substrate-native"] = cloneDeep(rootEntry)
  }

  return ratesList
}

/**
 * One entry per subnet, each holding one `[price, marketCap, change24h, { id: netuid }]` tuple (USD).
 *
 * Entries must be matched using their `id`, never their position: the wallet's list of active subnets
 * can differ from the API's (new subnets, tokens disabled by the user), which would attribute the
 * price of one subnet to another.
 */
type RawTokenRates = Array<Array<
  [number | null, number | null, number | null, { id: string }?]
> | null>

const ROOT_NETUID = "0"

const parseTokenRates = (
  rawTokenRates: RawTokenRates,
  currencyIds: TokenRateCurrency[],
): Map<string, TokenRates> => {
  const usdRatesByNetuid = new Map(
    rawTokenRates.flatMap((entry) => {
      const usdRate = entry?.[0]
      const netuid = usdRate?.[3]?.id
      // a missing price is better than the price of another subnet
      return usdRate && netuid !== undefined ? [[String(netuid), usdRate] as const] : []
    }),
  )

  const [taoUsdPrice, , taoUsdChange24h] = usdRatesByNetuid.get(ROOT_NETUID) ?? []

  // TOKEN<>TAO rate, calculated based on TAO<>USD rate and TOKEN<>USD rate
  const getTaoRate = (
    netuid: string,
    usdPrice: number | null,
    usdChange24h: number | null,
  ): TokenRateData => {
    if (netuid === ROOT_NETUID) return toRateData(1, null, null)

    return toRateData(
      typeof usdPrice === "number" && typeof taoUsdPrice === "number" && taoUsdPrice !== 0
        ? usdPrice / taoUsdPrice
        : null,
      null,
      typeof usdChange24h === "number" && typeof taoUsdChange24h === "number"
        ? (1 + usdChange24h) / (1 + taoUsdChange24h) - 1
        : null,
    )
  }

  return new Map(
    [...usdRatesByNetuid].map(([netuid, [price, marketCap, change24h]]) => [
      netuid,
      Object.fromEntries(
        currencyIds.map((currencyId) => [
          currencyId,
          currencyId === "tao"
            ? getTaoRate(netuid, price, change24h)
            : toRateData(price, marketCap, change24h),
        ]),
      ) as TokenRates,
    ]),
  )
}

const toRateData = (price: number | null, marketCap: number | null, change24h: number | null) =>
  ({ price, marketCap, change24h }) as TokenRateData
