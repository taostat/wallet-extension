import { describe, expect, it } from "vitest"

import { getMlDsaRegistrationStorageKey } from "./registrationStorageKey"
import { shouldOfferRegistration } from "./useBittensorRegistration"

describe("shouldOfferRegistration", () => {
  it.each([
    [["unregistered", "unregistered"], true],
    [["unregistered", "unknown"], true],
    [["registered", "unregistered"], false],
    [["unknown", "unknown"], false],
    [["not-needed", "not-needed"], false],
    [[], false],
  ] as const)("%j → %s", (registrations, expected) => {
    expect(shouldOfferRegistration([...registrations])).toBe(expected)
  })
})

describe("getMlDsaRegistrationStorageKey", () => {
  it("is HashedAccounts.MlDsaAccounts, keyed by Blake2_128Concat of the account id", () => {
    // account id aa4018…64ef (Bittensor's reference vector)
    const key = getMlDsaRegistrationStorageKey("5Fuw396EmC877oPz39aopWXWdEwdJ3KkmYVzpWsDcPTsoy8d")

    expect(key.length).toBe(2 + 2 * (16 + 16 + 16 + 32))
    expect(key.endsWith("aa4018475de4922453c911cc9b469f6c5b0c85135e77a3db98d8f6fe325064ef")).toBe(
      true,
    )
  })
})
