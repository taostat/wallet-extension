import { readFileSync } from "node:fs"
import path from "node:path"
import { gunzipSync } from "node:zlib"

import { u8aToHex } from "@polkadot/util"
import { getConstantValueFromMetadata } from "@taostats-wallet/scale"
import { describe, expect, it } from "vitest"

import { getAcceptedQuantumCurve } from "../QuantumResistantKeyTypeSelector"
import { readAcceptedQuantumProfiles } from "../useAcceptedQuantumProfiles"

const FIXTURES = path.join(__dirname, "../../../../../../../packages/extension-core/tests/fixtures")

describe("readAcceptedQuantumProfiles", () => {
  it("reads both schemes' profiles from Bittensor's runtime metadata", () => {
    const metadataRpc = u8aToHex(
      gunzipSync(readFileSync(path.join(FIXTURES, "bittensor-testnet-metadata-v15.scale.gz"))),
    )

    const profiles = readAcceptedQuantumProfiles(<T>(pallet: string, constant: string) =>
      getConstantValueFromMetadata<T>(metadataRpc, pallet, constant),
    )

    expect(profiles).toEqual([4, 5, 6, 7, 8, 9])
  })

  it("accepts nothing of a scheme whose constant the runtime lacks", () => {
    const profiles = readAcceptedQuantumProfiles(<T>(_: string, constant: string) => {
      if (constant === "FalconAccountProfiles") throw new Error("not found")
      return Uint8Array.of(4, 5) as T
    })

    expect(profiles).toEqual([4, 5])
  })
})

describe("getAcceptedQuantumCurve", () => {
  it("keeps the choice while the network's answer is unknown or accepts it", () => {
    expect(getAcceptedQuantumCurve("bittensor-falcon512", null)).toBe("bittensor-falcon512")
    expect(getAcceptedQuantumCurve("bittensor-falcon512", [7])).toBe("bittensor-falcon512")
  })

  it("prefers the same scheme's other key type, then the schemes in order", () => {
    expect(getAcceptedQuantumCurve("bittensor-falcon512", [6, 4])).toBe(
      "bittensor-falcon512-rotating",
    )
    expect(getAcceptedQuantumCurve("bittensor-falcon1024", [5, 9])).toBe("bittensor-falcon1024")
    expect(getAcceptedQuantumCurve("bittensor-falcon1024-rotating", [5, 7])).toBe(
      "bittensor-mldsa65",
    )
  })

  it("offers nothing when the network accepts no quantum-resistant profile", () => {
    expect(getAcceptedQuantumCurve("bittensor-mldsa65", [])).toBeNull()
  })
})
