import { encryptKemAeadV1, encryptKemAeadV2 } from "@taostats-wallet/crypto"
import {
  MEV_SHIELD_CIPHERTEXT_OVERHEAD_V1,
  MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2,
} from "@taostats-wallet/sapi"
import { describe, expect, it } from "vitest"

// the fee estimate and the size check work out the ciphertext's length without encrypting
describe("MEV Shield ciphertext length", () => {
  it.each([
    ["v1", encryptKemAeadV1, MEV_SHIELD_CIPHERTEXT_OVERHEAD_V1],
    ["v2", encryptKemAeadV2, MEV_SHIELD_CIPHERTEXT_OVERHEAD_V2],
  ] as const)(
    "%s adds a fixed overhead to the signed transaction",
    async (_, encrypt, overhead) => {
      // an all-zero ML-KEM-768 encapsulation key is well-formed: encryption works, its secrecy is irrelevant here
      const publicKey = new Uint8Array(1184)
      for (const length of [0, 100, 5_500]) {
        const ciphertext = await encrypt(publicKey, new Uint8Array(length))
        expect(ciphertext.length).toBe(length + overhead)
      }
    },
  )
})
