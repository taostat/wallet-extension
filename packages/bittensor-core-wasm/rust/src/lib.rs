//! Browser bindings for Bittensor's account keys, built from subtensor's own `bittensor-core`
//! so that key derivation, account ids and transaction proofs match the chain and btcli exactly.
//!
//! Only the key surface the wallet needs is exposed: the rotating (hashed) and quantum-resistant
//! account types. Standard sr25519 and ed25519 accounts stay in the wallet's TypeScript keyring.
//!
//! Adapted from subtensor's `sdk/bittensor-core-wasm` (Apache-2.0).

use bittensor_core::keys::{self, DEFAULT_SS58_FORMAT};
use wasm_bindgen::prelude::*;

mod errors;
mod memory;

use errors::{to_js_err, value_err};

/// The account types this module handles. Values are bittensor-core's crypto type codes, the
/// same ones btcli and the Python SDK store in keyfiles.
#[wasm_bindgen]
#[derive(Clone, Copy)]
pub enum AccountType {
    /// Rotating sr25519 (hashed)
    HashedSr25519 = 4,
    /// Rotating ed25519 (hashed)
    HashedEd25519 = 6,
    /// Rotating ML-DSA-65
    MlDsa65Rotating = 7,
    /// Fixed-key ML-DSA-65
    MlDsa65 = 8,
    /// Fixed-key Falcon-512
    Falcon512 = 9,
    /// Rotating Falcon-512
    Falcon512Rotating = 10,
    /// Fixed-key Falcon-1024
    Falcon1024 = 11,
    /// Rotating Falcon-1024
    Falcon1024Rotating = 12,
}

fn crypto_code(account_type: AccountType) -> u8 {
    match account_type {
        AccountType::HashedSr25519 => keys::CRYPTO_HASHED,
        AccountType::HashedEd25519 => keys::CRYPTO_HASHED_ED25519,
        AccountType::MlDsa65Rotating => keys::CRYPTO_MLDSA65,
        AccountType::MlDsa65 => keys::CRYPTO_MLDSA65_FIXED,
        AccountType::Falcon512 => keys::CRYPTO_FALCON512,
        AccountType::Falcon512Rotating => keys::CRYPTO_FALCON512_HASHED,
        AccountType::Falcon1024 => keys::CRYPTO_FALCON1024,
        AccountType::Falcon1024Rotating => keys::CRYPTO_FALCON1024_HASHED,
    }
}

/// A rotating or quantum-resistant account. Its secrets are wiped when it's freed (`free()`).
#[wasm_bindgen]
pub struct AccountKey {
    inner: keys::Keypair,
}

#[wasm_bindgen]
impl AccountKey {
    /// From a BIP39 phrase. Quantum-resistant types need 24 words.
    #[wasm_bindgen(js_name = fromMnemonic)]
    pub fn from_mnemonic(
        mnemonic: &str,
        account_type: AccountType,
        password: Option<String>,
    ) -> Result<AccountKey, JsValue> {
        let inner =
            keys::Keypair::from_mnemonic(mnemonic, crypto_code(account_type), password.as_deref())
                .map_err(to_js_err)?;
        Ok(Self { inner })
    }

    /// From the account's 32-byte master seed: for quantum-resistant types, the first half of the
    /// BIP39 seed; for hashed sr25519/ed25519, the mini secret.
    #[wasm_bindgen(js_name = fromSeed)]
    pub fn from_seed(seed: &[u8], account_type: AccountType) -> Result<AccountKey, JsValue> {
        let inner = keys::Keypair::from_seed(seed, crypto_code(account_type)).map_err(to_js_err)?;
        Ok(Self { inner })
    }

    /// The same account, signing with the key generation read from chain (rotating types only).
    #[wasm_bindgen(js_name = atGeneration)]
    pub fn at_generation(&self, generation: u64) -> Result<AccountKey, JsValue> {
        Ok(Self {
            inner: self.inner.at_generation(generation).map_err(to_js_err)?,
        })
    }

    #[wasm_bindgen(getter, js_name = cryptoType)]
    pub fn crypto_type(&self) -> u8 {
        self.inner.crypto_type()
    }

    /// "standard" or "hashed"
    #[wasm_bindgen(getter, js_name = accountMode)]
    pub fn account_mode(&self) -> String {
        self.inner.account_type().into()
    }

    /// "sr25519", "ed25519", "mldsa65", "falcon512" or "falcon1024"
    #[wasm_bindgen(getter, js_name = signingScheme)]
    pub fn signing_scheme(&self) -> String {
        self.inner.signing_scheme().into()
    }

    /// The 32-byte account id, stable across key rotations
    #[wasm_bindgen(getter, js_name = accountId)]
    pub fn account_id(&self) -> Vec<u8> {
        self.inner.public_key_bytes().to_vec()
    }

    #[wasm_bindgen(js_name = ss58Address)]
    pub fn ss58_address(&self, ss58_format: Option<u16>) -> String {
        keys::ss58_from_public(
            self.inner.public_key_bytes(),
            ss58_format.unwrap_or(DEFAULT_SS58_FORMAT),
        )
    }

    /// The SCALE-encoded descriptor the account id commits to (registration needs it)
    #[wasm_bindgen(getter)]
    pub fn descriptor(&self) -> Result<Vec<u8>, JsValue> {
        self.inner.authorization_descriptor().map_err(to_js_err)
    }

    #[wasm_bindgen(getter)]
    pub fn generation(&self) -> Result<u64, JsValue> {
        self.inner.authorization_generation().map_err(to_js_err)
    }

    /// The signing public key of the current generation
    #[wasm_bindgen(getter, js_name = signingPublicKey)]
    pub fn signing_public_key(&self) -> Result<Vec<u8>, JsValue> {
        self.inner.authorization_public_key().map_err(to_js_err)
    }

    /// The commitment to the signing key of a generation
    pub fn commitment(&self, generation: u64) -> Result<Vec<u8>, JsValue> {
        self.inner
            .authorization_commitment(generation)
            .map_err(to_js_err)
    }

    /// `tao_` receiving address for rotating types, ordinary SS58 for fixed-key types
    #[wasm_bindgen(js_name = receivingAddress)]
    pub fn receiving_address(&self) -> Result<String, JsValue> {
        self.inner.hashed_receiving_address().map_err(to_js_err)
    }

    /// Signs a transaction payload (call ‖ extensions ‖ implicit data, unhashed) and returns the
    /// complete signer proof that goes in the extrinsic's signer field as `MultiAddress::Raw`.
    /// Fails if the browser can't supply fresh randomness.
    #[wasm_bindgen(js_name = signTransaction)]
    pub fn sign_transaction(&self, payload: &[u8]) -> Result<Vec<u8>, JsValue> {
        self.inner.sign_authorization(payload).map_err(to_js_err)
    }

    /// As `signTransaction`, with caller-supplied randomness: for test vectors only.
    #[wasm_bindgen(js_name = signTransactionWithRandomness)]
    pub fn sign_transaction_with_randomness(
        &self,
        payload: &[u8],
        randomness: &[u8],
    ) -> Result<Vec<u8>, JsValue> {
        let random = <[u8; 32]>::try_from(randomness)
            .map_err(|_| value_err("randomness must be exactly 32 bytes"))?;
        if keys::is_pq_crypto(self.inner.crypto_type()) {
            return self
                .inner
                .sign_mldsa_with_randomness(payload, &random)
                .map_err(to_js_err);
        }
        Err(value_err(
            "explicit randomness is only supported for quantum-resistant types",
        ))
    }
}

/// A new 24-word phrase, as quantum-resistant accounts require
#[wasm_bindgen(js_name = generateMnemonic)]
pub fn generate_mnemonic() -> Result<String, JsValue> {
    keys::Keypair::generate_mnemonic(24).map_err(to_js_err)
}

/// The subtensor release this module was built from
#[wasm_bindgen(js_name = subtensorVersion)]
pub fn subtensor_version() -> String {
    option_env!("SUBTENSOR_VERSION")
        .unwrap_or("unknown")
        .to_string()
}
