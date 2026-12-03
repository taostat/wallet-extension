const BITTENSOR_NETWORK_IDS = ["bittensor", "bittensor-testnet"]

export const isBittensorNetworkId = (networkId: string) => BITTENSOR_NETWORK_IDS.includes(networkId)
