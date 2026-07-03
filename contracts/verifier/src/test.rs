#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    Address, Bytes, BytesN, Env,
};

// --- helpers -------------------------------------------------------------------------

/// A structurally-valid UltraHonk VK the engine's loader accepts (header parses, correct
/// length), with zeroed G1 points. Good for exercising the LOGIC gates that run before the
/// cryptographic check. Layout (see ultrahonk_soroban_verifier::utils::load_vk_from_bytes):
///   4 header u64 (BE): circuit_size, log_circuit_size, public_inputs_size, pub_inputs_offset
///   then 27 * 64 = 1728 bytes of G1 points. Total = 32 + 1728 = 1760 bytes.
/// Constraints: log in [1,28]; circuit_size == 2^log; public_inputs_size >= 16 (PAIRING_POINTS);
/// pub_inputs_offset <= circuit_size. The real VK comes from the Noir circuit export (bb).
fn dummy_vk(env: &Env) -> Bytes {
    let log_n: u64 = 4;
    let circuit_size: u64 = 1 << log_n; // 16
    let public_inputs_size: u64 = 16 + N_PUBLIC_INPUTS as u64; // 20 (>= PAIRING_POINTS_SIZE)
    let pub_inputs_offset: u64 = 1;

    let mut vk = Bytes::new(env);
    for word in [circuit_size, log_n, public_inputs_size, pub_inputs_offset] {
        vk.extend_from_array(&word.to_be_bytes());
    }
    // 27 G1 points * 64 bytes = 1728 zero bytes.
    let zeros = [0u8; 64];
    for _ in 0..27 {
        vk.extend_from_array(&zeros);
    }
    vk
}

/// A proof of the correct byte length is not needed for the logic-gate tests (they return
/// before the crypto check). An empty Bytes is fine there.
fn dummy_proof(env: &Env) -> Bytes {
    Bytes::new(env)
}

fn root(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

struct Harness {
    env: Env,
    verifier: VerifierClient<'static>,
    registry: registry::RegistryClient<'static>,
    issuer: Address,
}

fn setup() -> Harness {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(10_000);

    let registry_id = env.register(registry::Registry {}, ());
    let registry = registry::RegistryClient::new(&env, &registry_id);

    let verifier_id = env.register(Verifier {}, ());
    let verifier = VerifierClient::new(&env, &verifier_id);
    verifier.init(&dummy_vk(&env), &registry_id);

    let issuer = Address::generate(&env);
    Harness {
        env,
        verifier,
        registry,
        issuer,
    }
}

// --- init guard ----------------------------------------------------------------------

#[test]
fn init_is_one_shot() {
    let h = setup();
    let res = h.verifier.try_init(&dummy_vk(&h.env), &Address::generate(&h.env));
    assert_eq!(res, Err(Ok(Error::AlreadyInitialized)));
}

#[test]
fn init_rejects_bad_vk() {
    let env = Env::default();
    let registry_id = env.register(registry::Registry {}, ());
    let verifier_id = env.register(Verifier {}, ());
    let verifier = VerifierClient::new(&env, &verifier_id);

    // Empty / wrong-length VK must be rejected at init.
    let res = verifier.try_init(&Bytes::new(&env), &registry_id);
    assert_eq!(res, Err(Ok(Error::BadVk)));
}

// --- logic gates that run before the crypto check ------------------------------------

#[test]
fn rejects_when_no_roots_published() {
    let h = setup();
    let res = h.verifier.try_submit_proof(
        &h.issuer,
        &dummy_proof(&h.env),
        &root(&h.env, 1),
        &root(&h.env, 2),
        &1,
    );
    assert_eq!(res, Err(Ok(Error::NoRoots)));
}

#[test]
fn rejects_root_mismatch() {
    let h = setup();
    // Publish one set of roots...
    h.registry
        .publish_roots(&h.issuer, &root(&h.env, 0xAA), &root(&h.env, 0xBB), &1);
    // ...but submit a proof claiming different roots.
    let res = h.verifier.try_submit_proof(
        &h.issuer,
        &dummy_proof(&h.env),
        &root(&h.env, 0x11),
        &root(&h.env, 0xBB),
        &1,
    );
    assert_eq!(res, Err(Ok(Error::RootMismatch)));
}

#[test]
fn rejects_epoch_mismatch_vs_registry() {
    let h = setup();
    h.registry
        .publish_roots(&h.issuer, &root(&h.env, 0xAA), &root(&h.env, 0xBB), &7);
    // roots match, but epoch disagrees with the registry
    let res = h.verifier.try_submit_proof(
        &h.issuer,
        &dummy_proof(&h.env),
        &root(&h.env, 0xAA),
        &root(&h.env, 0xBB),
        &6,
    );
    assert_eq!(res, Err(Ok(Error::EpochMismatch)));
}

#[test]
fn is_solvent_defaults_false() {
    let h = setup();
    assert_eq!(h.verifier.is_solvent(&h.issuer), (false, 0));
    assert_eq!(h.verifier.attestation(&h.issuer), None);
}

#[test]
fn vk_bytes_is_readable() {
    let h = setup();
    let stored = h.verifier.vk_bytes();
    assert_eq!(stored, dummy_vk(&h.env));
}

// --- NOTE on the cryptographic success path ------------------------------------------
//
// The full "valid proof verifies, then is_solvent flips true" path requires a real UltraHonk
// proof + VK exported from the Noir circuit via bb (Noir 1.0.0-beta.9 / bb 0.87.0). That
// arrives as a test vector under test-vectors/ and is loaded by an #[ignore]d test once the
// circuit is compiled (needs Linux/WSL). We do NOT assert a passing verify with the dummy VK:
// its zeroed points cannot satisfy the pairing, and forging one would be a misleading green.
// The stale-epoch / attestation-flip assertions are part of that vectorized test.
