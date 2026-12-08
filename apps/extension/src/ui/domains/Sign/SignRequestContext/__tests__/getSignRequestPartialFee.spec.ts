import { SignerPayloadJSON } from "@polkadot/types/types"
import { describe, expect, it, vi } from "vitest"

import { getSignRequestPartialFee } from "../getSignRequestPartialFee"

const payload = { address: "5CkbUXjVXkVb2eupoAQxYLXseyUKb4Tow17i6HTAR3pMgwQn" } as SignerPayloadJSON

describe("getSignRequestPartialFee", () => {
  it("prices a quantum-resistant account's request with the proof-sized estimate", async () => {
    const getFeeEstimate = vi.fn().mockResolvedValue(1_143_449n)
    const getClassicalFee = vi.fn().mockResolvedValue(960_915n)
    const getQuantumProfile = vi.fn().mockResolvedValue(7)

    await expect(
      getSignRequestPartialFee({
        payload,
        sapi: { getFeeEstimate },
        getQuantumProfile,
        getClassicalFee,
      }),
    ).resolves.toBe(1_143_449n)
    expect(getQuantumProfile).toHaveBeenCalledWith(payload.address)
    expect(getFeeEstimate).toHaveBeenCalledWith(payload)
    expect(getClassicalFee).not.toHaveBeenCalled()
  })

  it("keeps the classical estimate for an ordinary account", async () => {
    const getFeeEstimate = vi.fn()
    const getClassicalFee = vi.fn().mockResolvedValue(869_285n)

    await expect(
      getSignRequestPartialFee({
        payload,
        sapi: { getFeeEstimate },
        getQuantumProfile: vi.fn().mockResolvedValue(null),
        getClassicalFee,
      }),
    ).resolves.toBe(869_285n)
    expect(getFeeEstimate).not.toHaveBeenCalled()
  })

  it("keeps the classical estimate when there is no sapi for the chain", async () => {
    const getQuantumProfile = vi.fn().mockResolvedValue(7)
    const getClassicalFee = vi.fn().mockResolvedValue(960_915n)

    await expect(
      getSignRequestPartialFee({ payload, sapi: null, getQuantumProfile, getClassicalFee }),
    ).resolves.toBe(960_915n)
    expect(getQuantumProfile).not.toHaveBeenCalled()
  })
})
