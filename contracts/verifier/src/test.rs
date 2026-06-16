#![cfg(test)]

use super::*;
use crate::groth16::{Proof, VerifyingKey};
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    Address, BytesN, Env,
};

// --- helpers -------------------------------------------------------------------------

fn g1_zero(env: &Env) -> BytesN<64> {
    BytesN::from_array(env, &[0u8; 64])
}
fn g2_zero(env: &Env) -> BytesN<128> {
    BytesN::from_array(env, &[0u8; 128])
}

/// A structurally-valid VK with the correct IC shape (N_PUBLIC_INPUTS + 1 = 5 points).
/// Points are the identity encoding (all-zero) — fine for exercising the *logic* gates
/// that run before / independently of the cryptographic pairing result. The real VK is
/// produced by the Noir circuit export (Phase 2) and drives the #[ignore]d e2e test.
fn dummy_vk(env: &Env) -> VerifyingKey {
    let mut ic = Vec::new(env);
    for _ in 0..(N_PUBLIC_INPUTS + 1) {
        ic.push_back(g1_zero(env));
    }
    VerifyingKey {
        alpha: g1_zero(env),
        beta: g2_zero(env),
        gamma: g2_zero(env),
        delta: g2_zero(env),
        ic,
    }
}

fn dummy_proof(env: &Env) -> Proof {
    Proof {
        a: g1_zero(env),
        b: g2_zero(env),
        c: g1_zero(env),
    }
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
    let res = h.verifier.try_init(
        &dummy_vk(&h.env),
        &Address::generate(&h.env),
    );
    assert_eq!(res, Err(Ok(Error::AlreadyInitialized)));
}

#[test]
fn init_rejects_wrong_vk_shape() {
    let env = Env::default();
    let registry_id = env.register(registry::Registry {}, ());
    let verifier_id = env.register(Verifier {}, ());
    let verifier = VerifierClient::new(&env, &verifier_id);

    // IC too short.
    let mut bad = dummy_vk(&env);
    bad.ic.pop_back();
    let res = verifier.try_init(&bad, &registry_id);
    assert_eq!(res, Err(Ok(Error::BadVkShape)));
}

// --- logic gates that run before the pairing check -----------------------------------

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

// --- NOTE on the cryptographic success path ------------------------------------------
//
// The full "valid proof verifies, then is_solvent flips true" path requires a real
// Groth16 proof + VK exported from the Noir circuit (Phase 1/2). That arrives as a test
// vector under test-vectors/ and is loaded by the #[ignore]d test below. Until then we
// do NOT assert a passing pairing with dummy points: an all-identity VK trivially
// satisfies e(0,0)·... == 1, which would be a misleading green. The stale-epoch /
// attestation-flip assertions are therefore also part of that vectorized test.
//
// #[test] #[ignore = "needs real VK+proof from Phase 1"]
// fn end_to_end_solvent_then_stale() { /* load vector, submit, assert is_solvent, ... */ }
