#![no_std]
//! Veritas — Verifier contract.
//!
//! Verifies a Groth16 solvency proof on BN254 (Soroban Protocol 26 host functions),
//! cross-checks the proof's public roots against the issuer's published roots in the
//! `registry`, enforces epoch freshness, and records a `SolvencyAttestation`. See
//! CLAUDE.md §3B.
//!
//! The verifying key is written once at init and then frozen — it cannot be swapped,
//! so the meaning of "valid proof" is fixed for the life of the contract.

mod groth16;

use groth16::{Proof, VerifyingKey};
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, BytesN, Env, Symbol, Vec, U256,
};

/// PUBLIC-INPUT ORDER — LOCKED. The circuit exposes exactly these, in this order.
/// The on-chain `pub[]` vector MUST match the circuit's, or a locally-valid proof fails
/// here (CLAUDE.md §7, the #1 gotcha). Order:
///   0: reserves_root
///   1: liabilities_root
///   2: epoch
///   3: issuer_id
const N_PUBLIC_INPUTS: u32 = 4;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SolvencyAttestation {
    pub epoch: u64,
    pub verified_at: u64,
}

#[contracttype]
enum DataKey {
    /// The frozen verifying key (set once at init).
    Vk,
    /// The registry contract this verifier cross-checks roots against (set at init).
    Registry,
    /// issuer Address -> SolvencyAttestation
    Attestation(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// init() called more than once.
    AlreadyInitialized = 1,
    /// A read/op happened before init().
    NotInitialized = 2,
    /// vk.ic length did not match N_PUBLIC_INPUTS + 1.
    BadVkShape = 3,
    /// The BN254 pairing check failed — proof is invalid.
    InvalidProof = 4,
    /// Proof's roots do not match the issuer's published roots in the registry.
    RootMismatch = 5,
    /// Proof epoch is not strictly newer than the last attestation (replay / stale).
    StaleEpoch = 6,
    /// Proof epoch does not match the epoch published in the registry.
    EpochMismatch = 7,
    /// Issuer has never published roots in the registry.
    NoRoots = 8,
}

#[contract]
pub struct Verifier;

#[contractimpl]
impl Verifier {
    /// Initialize once: freeze the verifying key and bind to a registry contract.
    pub fn init(env: Env, vk: VerifyingKey, registry: Address) -> Result<(), Error> {
        if env.storage().instance().has(&DataKey::Vk) {
            return Err(Error::AlreadyInitialized);
        }
        if vk.ic.len() != N_PUBLIC_INPUTS + 1 {
            return Err(Error::BadVkShape);
        }
        env.storage().instance().set(&DataKey::Vk, &vk);
        env.storage().instance().set(&DataKey::Registry, &registry);
        Ok(())
    }

    /// Verify a solvency proof and, on success, record the attestation.
    ///
    /// Steps (all must pass):
    ///   1. roots/epoch in the proof match the issuer's published roots in the registry,
    ///   2. epoch is strictly newer than the issuer's last attestation (anti-replay),
    ///   3. the BN254 Groth16 pairing check holds for public inputs
    ///      [reserves_root, liabilities_root, epoch, issuer_id].
    ///
    /// `issuer` authorizes the submission (proofs are not anonymous submissions; the
    /// privacy is over *balances*, not over *who* is attesting).
    pub fn submit_proof(
        env: Env,
        issuer: Address,
        proof: Proof,
        reserves_root: BytesN<32>,
        liabilities_root: BytesN<32>,
        epoch: u64,
    ) -> Result<(), Error> {
        issuer.require_auth();

        let vk: VerifyingKey = env
            .storage()
            .instance()
            .get(&DataKey::Vk)
            .ok_or(Error::NotInitialized)?;
        let registry_id: Address = env
            .storage()
            .instance()
            .get(&DataKey::Registry)
            .ok_or(Error::NotInitialized)?;

        // (1) Cross-check the published roots/epoch from the registry.
        let reg = registry::RegistryClient::new(&env, &registry_id);
        if !reg.has_roots(&issuer) {
            return Err(Error::NoRoots);
        }
        let published = reg.get_roots(&issuer);
        if published.reserves_root != reserves_root
            || published.liabilities_root != liabilities_root
        {
            return Err(Error::RootMismatch);
        }
        if published.epoch != epoch {
            return Err(Error::EpochMismatch);
        }

        // (2) Freshness: strictly increasing epoch vs. last attestation.
        if let Some(prev) = env
            .storage()
            .persistent()
            .get::<DataKey, SolvencyAttestation>(&DataKey::Attestation(issuer.clone()))
        {
            if epoch <= prev.epoch {
                return Err(Error::StaleEpoch);
            }
        }

        // (3) The actual ZK check. Build public inputs in the LOCKED order.
        let public_inputs = build_public_inputs(
            &env,
            &reserves_root,
            &liabilities_root,
            epoch,
            &issuer,
        );
        if !groth16::verify(&env, &vk, &proof, &public_inputs) {
            return Err(Error::InvalidProof);
        }

        // Success: record attestation + emit event.
        let attestation = SolvencyAttestation {
            epoch,
            verified_at: env.ledger().timestamp(),
        };
        env.storage()
            .persistent()
            .set(&DataKey::Attestation(issuer.clone()), &attestation);

        env.events().publish(
            (Symbol::new(&env, "solvent"), issuer),
            epoch,
        );

        Ok(())
    }

    /// Public read: is this issuer currently attested solvent, and as of which epoch?
    /// Returns (false, 0) if there is no attestation. This is the call any wallet/dApp makes.
    pub fn is_solvent(env: Env, issuer: Address) -> (bool, u64) {
        match env
            .storage()
            .persistent()
            .get::<DataKey, SolvencyAttestation>(&DataKey::Attestation(issuer))
        {
            Some(a) => (true, a.epoch),
            None => (false, 0),
        }
    }

    /// Full attestation read (epoch + timestamp), or None.
    pub fn attestation(env: Env, issuer: Address) -> Option<SolvencyAttestation> {
        env.storage()
            .persistent()
            .get::<DataKey, SolvencyAttestation>(&DataKey::Attestation(issuer))
    }
}

/// Derive the ordered public-input scalars the circuit was proven against.
///
/// LOCKED ORDER (see N_PUBLIC_INPUTS): [reserves_root, liabilities_root, epoch, issuer_id].
/// - roots are 32-byte Poseidon (BN254) outputs, already < field modulus -> U256 big-endian.
/// - epoch is a u64 widened to U256.
/// - issuer_id is the field-element id of the Stellar address (see `issuer_field_id`).
fn build_public_inputs(
    env: &Env,
    reserves_root: &BytesN<32>,
    liabilities_root: &BytesN<32>,
    epoch: u64,
    issuer: &Address,
) -> Vec<U256> {
    let mut v = Vec::new(env);
    v.push_back(U256::from_be_bytes(env, &reserves_root.clone().into()));
    v.push_back(U256::from_be_bytes(env, &liabilities_root.clone().into()));
    v.push_back(U256::from_u32(env, 0).add(&U256::from_u128(env, epoch as u128)));
    v.push_back(issuer_field_id(env, issuer));
    v
}

/// Map a Stellar `Address` to a single BN254 field element used as the circuit's
/// `issuer_id` public input. We hash the address's XDR bytes with keccak256 and reduce
/// by masking to 31 bytes (248 bits), which is unconditionally below the BN254 scalar
/// modulus (~254 bits) — so it is a valid `Fr` with no modular bias to reason about.
/// The dashboard derives the SAME id off-chain when generating the witness.
fn issuer_field_id(env: &Env, issuer: &Address) -> U256 {
    use soroban_sdk::xdr::ToXdr;
    let bytes = issuer.clone().to_xdr(env);
    let h = env.crypto().keccak256(&bytes);
    let mut arr = h.to_array();
    arr[0] = 0; // mask top byte -> guaranteed < 2^248 < r
    U256::from_be_bytes(env, &BytesN::from_array(env, &arr).into())
}

mod test;
