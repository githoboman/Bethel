//! Minimal Groth16 verifier over BN254, using Soroban Protocol 26 host functions.
//!
//! Verification equation (single multi-pairing form, what `pairing_check` wants):
//!
//! ```text
//!   e(A, B) · e(-alpha, beta) · e(-L, gamma) · e(-C, delta) == 1
//! ```
//!
//! where `L = IC[0] + Σ_i public_i · IC[i+1]` is the public-input linear combination
//! in G1. The verifying key supplies alpha (G1), beta/gamma/delta (G2) and IC (G1).
//!
//! Point encoding is the SDK's Ethereum-compatible uncompressed form:
//!   G1 = be(X)||be(Y)            (64 bytes)
//!   G2 = be(X.c1)||be(X.c0)||be(Y.c1)||be(Y.c0)  (128 bytes)
//! These structs hold the already-encoded bytes; the prover/exporter is responsible
//! for emitting them in this exact layout (the classic "passes locally, fails on-chain"
//! bug lives here — see CLAUDE.md §7).

use soroban_sdk::{
    contracttype,
    crypto::bn254::{Bn254G1Affine, Bn254G2Affine, Fr},
    vec, BytesN, Env, Vec, U256,
};

/// Groth16 verifying key. `ic` has length `n_public + 1`.
#[contracttype]
#[derive(Clone)]
pub struct VerifyingKey {
    pub alpha: BytesN<64>,    // G1
    pub beta: BytesN<128>,    // G2
    pub gamma: BytesN<128>,   // G2
    pub delta: BytesN<128>,   // G2
    pub ic: Vec<BytesN<64>>,  // G1[], length n_public + 1
}

/// A Groth16 proof: A (G1), B (G2), C (G1).
#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: BytesN<64>,   // G1
    pub b: BytesN<128>,  // G2
    pub c: BytesN<64>,   // G1
}

fn g1(b: &BytesN<64>) -> Bn254G1Affine {
    Bn254G1Affine::from_bytes(b.clone())
}

fn g2(b: &BytesN<128>) -> Bn254G2Affine {
    Bn254G2Affine::from_bytes(b.clone())
}

/// Verify a Groth16 proof against `vk` for the ordered list of public inputs.
///
/// Returns `true` iff the proof is valid. Panics if `public_inputs.len() + 1 != vk.ic.len()`
/// (a misconfiguration that must fail loudly, never silently pass).
pub fn verify(env: &Env, vk: &VerifyingKey, proof: &Proof, public_inputs: &Vec<U256>) -> bool {
    let n = public_inputs.len();
    // IC must have exactly one more element than there are public inputs.
    if vk.ic.len() != n + 1 {
        panic!("vk.ic length does not match number of public inputs");
    }

    // L = IC[0] + Σ public_i · IC[i+1]
    let mut l = g1(&vk.ic.get_unchecked(0));
    for i in 0..n {
        let scalar = Fr::from_u256(public_inputs.get_unchecked(i));
        let ic_point = g1(&vk.ic.get_unchecked(i + 1));
        l = l + (ic_point * scalar);
    }

    // Build the multi-pairing:
    //   e(A, B) · e(-alpha, beta) · e(-L, gamma) · e(-C, delta) == 1
    let a = g1(&proof.a);
    let b = g2(&proof.b);
    let neg_alpha = -g1(&vk.alpha);
    let beta = g2(&vk.beta);
    let neg_l = -l;
    let gamma = g2(&vk.gamma);
    let neg_c = -g1(&proof.c);
    let delta = g2(&vk.delta);

    let vp1: Vec<Bn254G1Affine> = vec![env, a, neg_alpha, neg_l, neg_c];
    let vp2: Vec<Bn254G2Affine> = vec![env, b, beta, gamma, delta];

    env.crypto().bn254().pairing_check(vp1, vp2)
}
