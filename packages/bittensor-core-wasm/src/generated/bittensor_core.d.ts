/* tslint:disable */
/* eslint-disable */
/**
 * The module's stack, as `[low, high)` byte offsets in its memory. Between calls nothing on it is
 * live, so the caller zeroes it after each call to drop whatever secrets were moved through it.
 */
export function stackBounds(): Uint32Array;
/**
 * A new 24-word phrase, as quantum-resistant accounts require
 */
export function generateMnemonic(): string;
/**
 * The subtensor release this module was built from
 */
export function subtensorVersion(): string;
/**
 * The account types this module handles. Values are bittensor-core's crypto type codes, the
 * same ones btcli and the Python SDK store in keyfiles.
 */
export enum AccountType {
  /**
   * Rotating sr25519 (hashed)
   */
  HashedSr25519 = 4,
  /**
   * Rotating ed25519 (hashed)
   */
  HashedEd25519 = 6,
  /**
   * Rotating ML-DSA-65
   */
  MlDsa65Rotating = 7,
  /**
   * Fixed-key ML-DSA-65
   */
  MlDsa65 = 8,
  /**
   * Fixed-key Falcon-512
   */
  Falcon512 = 9,
  /**
   * Rotating Falcon-512
   */
  Falcon512Rotating = 10,
  /**
   * Fixed-key Falcon-1024
   */
  Falcon1024 = 11,
  /**
   * Rotating Falcon-1024
   */
  Falcon1024Rotating = 12,
}
/**
 * A rotating or quantum-resistant account. Its secrets are wiped when it's freed (`free()`).
 */
export class AccountKey {
  private constructor();
  free(): void;
  [Symbol.dispose](): void;
  /**
   * From a BIP39 phrase. Quantum-resistant types need 24 words.
   */
  static fromMnemonic(mnemonic: string, account_type: AccountType, password?: string | null): AccountKey;
  /**
   * From the account's 32-byte master seed: for quantum-resistant types, the first half of the
   * BIP39 seed; for hashed sr25519/ed25519, the mini secret.
   */
  static fromSeed(seed: Uint8Array, account_type: AccountType): AccountKey;
  /**
   * The same account, signing with the key generation read from chain (rotating types only).
   */
  atGeneration(generation: bigint): AccountKey;
  ss58Address(ss58_format?: number | null): string;
  /**
   * The commitment to the signing key of a generation
   */
  commitment(generation: bigint): Uint8Array;
  /**
   * `tao_` receiving address for rotating types, ordinary SS58 for fixed-key types
   */
  receivingAddress(): string;
  /**
   * Signs a transaction payload (call ‖ extensions ‖ implicit data, unhashed) and returns the
   * complete signer proof that goes in the extrinsic's signer field as `MultiAddress::Raw`.
   * Fails if the browser can't supply fresh randomness.
   */
  signTransaction(payload: Uint8Array): Uint8Array;
  /**
   * As `signTransaction`, with caller-supplied randomness: for test vectors only.
   */
  signTransactionWithRandomness(payload: Uint8Array, randomness: Uint8Array): Uint8Array;
  readonly cryptoType: number;
  /**
   * "standard" or "hashed"
   */
  readonly accountMode: string;
  /**
   * "sr25519", "ed25519", "mldsa65", "falcon512" or "falcon1024"
   */
  readonly signingScheme: string;
  /**
   * The 32-byte account id, stable across key rotations
   */
  readonly accountId: Uint8Array;
  /**
   * The SCALE-encoded descriptor the account id commits to (registration needs it)
   */
  readonly descriptor: Uint8Array;
  readonly generation: bigint;
  /**
   * The signing public key of the current generation
   */
  readonly signingPublicKey: Uint8Array;
}

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
  readonly memory: WebAssembly.Memory;
  readonly stackBounds: () => [number, number];
  readonly __wbg_accountkey_free: (a: number, b: number) => void;
  readonly accountkey_fromMnemonic: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
  readonly accountkey_fromSeed: (a: number, b: number, c: number) => [number, number, number];
  readonly accountkey_atGeneration: (a: number, b: bigint) => [number, number, number];
  readonly accountkey_cryptoType: (a: number) => number;
  readonly accountkey_accountMode: (a: number) => [number, number];
  readonly accountkey_signingScheme: (a: number) => [number, number];
  readonly accountkey_accountId: (a: number) => [number, number];
  readonly accountkey_ss58Address: (a: number, b: number) => [number, number];
  readonly accountkey_descriptor: (a: number) => [number, number, number, number];
  readonly accountkey_generation: (a: number) => [bigint, number, number];
  readonly accountkey_signingPublicKey: (a: number) => [number, number, number, number];
  readonly accountkey_commitment: (a: number, b: bigint) => [number, number, number, number];
  readonly accountkey_receivingAddress: (a: number) => [number, number, number, number];
  readonly accountkey_signTransaction: (a: number, b: number, c: number) => [number, number, number, number];
  readonly accountkey_signTransactionWithRandomness: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
  readonly generateMnemonic: () => [number, number, number, number];
  readonly subtensorVersion: () => [number, number];
  readonly __wbindgen_exn_store: (a: number) => void;
  readonly __externref_table_alloc: () => number;
  readonly __wbindgen_export_2: WebAssembly.Table;
  readonly __wbindgen_free: (a: number, b: number, c: number) => void;
  readonly __wbindgen_malloc: (a: number, b: number) => number;
  readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
  readonly __externref_table_dealloc: (a: number) => void;
  readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;
/**
* Instantiates the given `module`, which can either be bytes or
* a precompiled `WebAssembly.Module`.
*
* @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
*
* @returns {InitOutput}
*/
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
* If `module_or_path` is {RequestInfo} or {URL}, makes a request and
* for everything else, calls `WebAssembly.instantiate` directly.
*
* @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
*
* @returns {Promise<InitOutput>}
*/
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
