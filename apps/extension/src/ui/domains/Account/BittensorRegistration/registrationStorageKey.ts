import { u8aConcat, u8aToHex } from "@polkadot/util"
import { blake2AsU8a, decodeAddress, xxhashAsU8a } from "@polkadot/util-crypto"

const ML_DSA_ACCOUNTS_PREFIX = u8aConcat(
  xxhashAsU8a("HashedAccounts", 128),
  xxhashAsU8a("MlDsaAccounts", 128),
)

/** Storage key of `HashedAccounts.MlDsaAccounts` (Blake2_128Concat of the account id) */
export const getMlDsaRegistrationStorageKey = (address: string) => {
  const accountId = decodeAddress(address)
  return u8aToHex(
    u8aConcat(ML_DSA_ACCOUNTS_PREFIX, blake2AsU8a(accountId, 128), accountId),
  ) as `0x${string}`
}
