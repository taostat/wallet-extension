/** Networks where quantum-resistant (ML-DSA-65) accounts exist */
export const BITTENSOR_NETWORK_IDS: readonly string[] = ["bittensor", "bittensor-testnet"]

export const isBittensorNetworkId = (networkId: string) => BITTENSOR_NETWORK_IDS.includes(networkId)
