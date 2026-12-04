/* tslint:disable */
/* eslint-disable */
export const memory: WebAssembly.Memory;
export const __wbg_accountkey_free: (a: number, b: number) => void;
export const accountkey_fromMnemonic: (a: number, b: number, c: number, d: number, e: number) => [number, number, number];
export const accountkey_fromSeed: (a: number, b: number, c: number) => [number, number, number];
export const accountkey_atGeneration: (a: number, b: bigint) => [number, number, number];
export const accountkey_cryptoType: (a: number) => number;
export const accountkey_accountMode: (a: number) => [number, number];
export const accountkey_signingScheme: (a: number) => [number, number];
export const accountkey_accountId: (a: number) => [number, number];
export const accountkey_ss58Address: (a: number, b: number) => [number, number];
export const accountkey_descriptor: (a: number) => [number, number, number, number];
export const accountkey_generation: (a: number) => [bigint, number, number];
export const accountkey_signingPublicKey: (a: number) => [number, number, number, number];
export const accountkey_commitment: (a: number, b: bigint) => [number, number, number, number];
export const accountkey_receivingAddress: (a: number) => [number, number, number, number];
export const accountkey_signTransaction: (a: number, b: number, c: number) => [number, number, number, number];
export const accountkey_signTransactionWithRandomness: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
export const generateMnemonic: () => [number, number, number, number];
export const subtensorVersion: () => [number, number];
export const __wbindgen_exn_store: (a: number) => void;
export const __externref_table_alloc: () => number;
export const __wbindgen_export_2: WebAssembly.Table;
export const __wbindgen_malloc: (a: number, b: number) => number;
export const __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
export const __externref_table_dealloc: (a: number) => void;
export const __wbindgen_free: (a: number, b: number, c: number) => void;
export const __wbindgen_start: () => void;
