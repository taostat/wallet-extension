// The curves of Bittensor's quantum-resistant accounts: ML-DSA-65, Falcon-512 and Falcon-1024
// keys, each fixed or rotating after every transaction. They share one proof format, and the chain
// stores both schemes' rotating accounts in its `MlDsaAccounts` map, so "MlDsa" in names below this
// folder covers Falcon too.
import type { KeypairCurve } from "../types"

export const MLDSA_ROTATING_PROFILE = 4
export const MLDSA_FIXED_PROFILE = 5
export const FALCON512_ROTATING_PROFILE = 6
export const FALCON512_FIXED_PROFILE = 7
export const FALCON1024_ROTATING_PROFILE = 8
export const FALCON1024_FIXED_PROFILE = 9

export type QuantumProfile =
  | typeof MLDSA_ROTATING_PROFILE
  | typeof MLDSA_FIXED_PROFILE
  | typeof FALCON512_ROTATING_PROFILE
  | typeof FALCON512_FIXED_PROFILE
  | typeof FALCON1024_ROTATING_PROFILE
  | typeof FALCON1024_FIXED_PROFILE

export type QuantumScheme = "mldsa65" | "falcon512" | "falcon1024"

export type QuantumCurve = Extract<KeypairCurve, `bittensor-${QuantumScheme}${"" | "-rotating"}`>

type QuantumCurveInfo = { profile: QuantumProfile; scheme: QuantumScheme; rotating: boolean }

const QUANTUM_CURVES: Record<QuantumCurve, QuantumCurveInfo> = {
  "bittensor-mldsa65": { profile: MLDSA_FIXED_PROFILE, scheme: "mldsa65", rotating: false },
  "bittensor-mldsa65-rotating": {
    profile: MLDSA_ROTATING_PROFILE,
    scheme: "mldsa65",
    rotating: true,
  },
  "bittensor-falcon512": { profile: FALCON512_FIXED_PROFILE, scheme: "falcon512", rotating: false },
  "bittensor-falcon512-rotating": {
    profile: FALCON512_ROTATING_PROFILE,
    scheme: "falcon512",
    rotating: true,
  },
  "bittensor-falcon1024": {
    profile: FALCON1024_FIXED_PROFILE,
    scheme: "falcon1024",
    rotating: false,
  },
  "bittensor-falcon1024-rotating": {
    profile: FALCON1024_ROTATING_PROFILE,
    scheme: "falcon1024",
    rotating: true,
  },
}

export const QUANTUM_SCHEMES: QuantumScheme[] = ["mldsa65", "falcon512", "falcon1024"]

const getQuantumCurveInfo = (curve: KeypairCurve): QuantumCurveInfo | null =>
  curve in QUANTUM_CURVES ? QUANTUM_CURVES[curve as QuantumCurve] : null

export const isQuantumCurve = (curve: KeypairCurve): curve is QuantumCurve =>
  getQuantumCurveInfo(curve) !== null

export const getQuantumCurveProfile = (curve: KeypairCurve): QuantumProfile | null =>
  getQuantumCurveInfo(curve)?.profile ?? null

export const getQuantumCurveScheme = (curve: KeypairCurve): QuantumScheme | null =>
  getQuantumCurveInfo(curve)?.scheme ?? null

export const isRotatingQuantumCurve = (curve: KeypairCurve) =>
  getQuantumCurveInfo(curve)?.rotating ?? false

/** The curve of a scheme's fixed or rotating accounts */
export const getQuantumCurve = (scheme: QuantumScheme, rotating: boolean): QuantumCurve =>
  rotating ? `bittensor-${scheme}-rotating` : `bittensor-${scheme}`

export const isQuantumProfile = (profile: number): profile is QuantumProfile =>
  profile >= MLDSA_ROTATING_PROFILE && profile <= FALCON1024_FIXED_PROFILE

/** Rotating profiles are even, fixed ones odd */
export const isRotatingQuantumProfile = (profile: number) => profile % 2 === 0

export const getQuantumProfileScheme = (profile: QuantumProfile): QuantumScheme =>
  profile <= MLDSA_FIXED_PROFILE
    ? "mldsa65"
    : profile <= FALCON512_FIXED_PROFILE
      ? "falcon512"
      : "falcon1024"

export const getQuantumProfileCurve = (profile: QuantumProfile): QuantumCurve =>
  getQuantumCurve(getQuantumProfileScheme(profile), isRotatingQuantumProfile(profile))
