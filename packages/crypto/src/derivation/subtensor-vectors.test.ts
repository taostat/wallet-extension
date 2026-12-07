import { describe, expect, it } from "vitest"

import type { KeypairCurve } from "../types"
import { deriveKeypair } from "."
import { entropyToSeed, mnemonicToEntropy } from "../mnemonic"

// A wallet restored with a different derivation than btcli's gets a different, empty account, and
// nothing reports it. These addresses come from subtensor v497's own key code, run natively
// (`bittensor_core::keys::Keypair::from_mnemonic(phrase, crypto_type, password).ss58_address()`),
// not from this wallet's WASM build of it.
//
// btcli's other two types, hashed sr25519 (crypto type 4) and hashed ed25519 (6), can't be
// imported yet. Their vectors, for when they can:
//   ABANDON_ART: 5ELvzckdbaShVHktHtSa7gH77AWawQSyfeRLXT1sbvquNjha, 5DmKxUWxvHKuLKEYW5vJNgNK7556cs3fX6fXyRdRgiYjc8Fk
//   with TREZOR: 5CKBapE1qDGwT8KzsDxJChaLtxK1PZqDRmZK8pKJcKki1okf, 5Fr56bQ5WZcJvHfpCQVxHhv1DPFVkCLo6EAcxqEHuJZ4XNy6

const ABANDON_ART = [...Array(23).fill("abandon"), "art"].join(" ")
const ABANDON_ABOUT = [...Array(11).fill("abandon"), "about"].join(" ")

/** [curve, subtensor crypto type, address without a passphrase, address with "TREZOR"] */
const VECTORS: [KeypairCurve, number, string, string][] = [
  [
    "ed25519",
    0,
    "5FM25N8HGtacre9TnWQGRK32d1kUp1Gs6Dd7YiYpSPZLjmj6",
    "5EyiaC1oP6XRvfMBqWGenruUout4yVf6djiaTH6Fp4EM1x9i",
  ],
  [
    "sr25519",
    1,
    "5EPCUjPxiHAcNooYipQFWr9NmmXJKpNG5RhcntXwbtUySrgH",
    "5GHRV8fpuNjWCxfoRjCBc1BqY33ddAHs9DVdkhwccAjY71pN",
  ],
  [
    "bittensor-mldsa65-rotating",
    7,
    "5EUAhgwfrR7NUpo5q2tqyQvmnvgEqKwa2b7q12KaETRrVeUY",
    "5EqZBwrodX7zH5QvkKWfNA8rzFmy8NJ6myEo7xzfeBAUJiot",
  ],
  [
    "bittensor-mldsa65",
    8,
    "5CysN4n8t7rv69QJT7B1g1U7r6gK4weg1agY1MhSkxr49tNb",
    "5DQ7DRrvncG2aMqEqgsVt1JKBPyxj8HSRG6TM4HGVuE5BMb7",
  ],
  [
    "bittensor-falcon512",
    9,
    "5E4K2QqtgunUxVAq6H5aXPeVw3TSmRECei3voYM5zVNbpSYS",
    "5DH3heZhSmoCnVDNdQ8325jfUz8tsowibatHosiLav2Au4Xr",
  ],
  [
    "bittensor-falcon512-rotating",
    10,
    "5DvQ46TL3ozmzCALgWEeZASZMqBs7YD53dRHBB4a5bbzjRSJ",
    "5DHFWkcmeFGBeavPmhyGXw4X9BdVay8pDUtGtk96QzSNy1W5",
  ],
  [
    "bittensor-falcon1024",
    11,
    "5GtkHzJ1aq8hrAzq3baviawc8tr8fPhwCrbdMiyLUo4R8kkG",
    "5EgC1XSCr7VAQvDruPKuemko6WzwTJS6EkRZFHwcZGUnPMux",
  ],
  [
    "bittensor-falcon1024-rotating",
    12,
    "5DG14D3g6n5gbhBvaUysEASNGzHKRhZc4748BzsvQRbbxcSy",
    "5ERuReVrRNLuJwSV5f9Au1tSwyz4iK9HE5CWnFL7rf2w9DzK",
  ],
]

/** The account the wallet restores from `phrase`, as import does: no derivation path */
const restore = async (phrase: string, curve: KeypairCurve, passphrase?: string) => {
  const seed = await entropyToSeed(mnemonicToEntropy(phrase), curve, passphrase)
  return deriveKeypair(seed, "", curve).address
}

describe("restoring btcli wallets", () => {
  it.each(VECTORS)(
    "%s (subtensor crypto type %i) restores subtensor's account",
    async (curve, _, address, addressWithPassphrase) => {
      expect(await restore(ABANDON_ART, curve)).toBe(address)
      expect(await restore(ABANDON_ART, curve, "TREZOR")).toBe(addressWithPassphrase)
    },
  )

  // subtensor gives 12 and 24 zero words the same classical account
  it.each(VECTORS.slice(0, 2))(
    "%s restores the same account from a 12-word phrase",
    async (curve, _, address, addressWithPassphrase) => {
      expect(await restore(ABANDON_ABOUT, curve)).toBe(address)
      expect(await restore(ABANDON_ABOUT, curve, "TREZOR")).toBe(addressWithPassphrase)
    },
  )
})
