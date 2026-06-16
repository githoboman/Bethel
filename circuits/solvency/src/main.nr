// Veritas — solvency circuit (Merkle-sum proof-of-reserves).
//
// Proves, without revealing any balance:
//   "I know reserve balances committed under `reserves_root` and liability balances
//    committed under `liabilities_root`, every balance is non-negative, and
//    sum(reserves) - sum(liabilities) >= 0."
//
// Public inputs (LOCKED ORDER — must match the Soroban verifier's build_public_inputs):
//   reserves_root, liabilities_root, epoch, issuer_id
//
// Hashing: BN254 Poseidon (circomlib-compatible, `std::hash::poseidon::bn254::hash_2`).
// This is the SAME Poseidon that poseidon-lite's `poseidon2([a,b])` computes off-chain
// (scripts/build-tree.mjs). The `poseidon_match` test locks that agreement with the
// known-answer values printed by `node scripts/build-tree.mjs --self-test`. If you change
// the hash on one side, that test (and every on-chain proof) breaks — by design.

use std::hash::poseidon::bn254::hash_2;

global DEPTH: u32 = 8;
global N_LEAVES: u32 = 256; // 2^DEPTH

// Leaf commitment: hiding (blind) + binding (Poseidon).
fn commit(balance: Field, blind: Field) -> Field {
    hash_2([balance, blind])
}

// Recompute the Merkle root over a full layer of N_LEAVES leaves, bottom-up.
fn merkle_root(leaves: [Field; N_LEAVES]) -> Field {
    // Work in a mutable buffer; after each pass the first `width` entries are the layer.
    let mut layer = leaves;
    let mut width = N_LEAVES;
    for _ in 0..DEPTH {
        let half = width / 2;
        for i in 0..half {
            layer[i] = hash_2([layer[2 * i], layer[2 * i + 1]]);
        }
        width = half;
    }
    layer[0]
}

// Build one side: range-check each balance, commit each leaf, recompute the root, and
// return (root, sum). Padding leaves (balance 0) commit to (0, 0) — matching the builder's
// PAD_BLIND = 0, so the JS and in-circuit roots agree.
fn build_side<let N: u32>(
    balances: [Field; N_LEAVES],
    blinds: [Field; N_LEAVES],
) -> (Field, Field) {
    let mut leaves: [Field; N_LEAVES] = [0; N_LEAVES];
    let mut sum: Field = 0;
    for i in 0..N_LEAVES {
        // Range check: 0 <= balance < 2^64. This is THE proof-of-reserves defense — it
        // forbids forging solvency with a negative (wrapped) balance (CLAUDE.md §7).
        let bal = balances[i];
        bal.assert_max_bit_size::<64>();
        sum += bal;
        leaves[i] = commit(bal, blinds[i]);
    }
    let root = merkle_root(leaves);
    (root, sum)
}

fn main(
    // public
    reserves_root: pub Field,
    liabilities_root: pub Field,
    epoch: pub Field,
    issuer_id: pub Field,
    // private — reserves side
    reserves_balances: [Field; N_LEAVES],
    reserves_blinds: [Field; N_LEAVES],
    // private — liabilities side
    liabilities_balances: [Field; N_LEAVES],
    liabilities_blinds: [Field; N_LEAVES],
) {
    // (1)(3) reserves: commitments under root, each balance range-checked.
    let (r_root, r_sum) = build_side(reserves_balances, reserves_blinds);
    // (5) bind to the published reserves root.
    assert(r_root == reserves_root, "reserves_root mismatch");

    // (2)(3) liabilities: same.
    let (l_root, l_sum) = build_side(liabilities_balances, liabilities_blinds);
    assert(l_root == liabilities_root, "liabilities_root mismatch");

    // (4) solvency: sum(reserves) - sum(liabilities) >= 0  <=>  l_sum <= r_sum.
    // Both sums are < N_LEAVES * 2^64 < 2^72, so the difference is well within the field
    // and the bit-size comparison is sound.
    let diff = r_sum - l_sum;
    diff.assert_max_bit_size::<72>(); // diff >= 0 (no field wraparound)

    // epoch & issuer_id are public inputs that bind the proof to a specific attestation
    // context. They carry no in-circuit constraint beyond being public; the verifier
    // contract checks them against the registry. Touch them so they are not optimized out.
    assert(epoch == epoch);
    assert(issuer_id == issuer_id);
}

#[test]
fn poseidon_match() {
    // Known-answer values from `node scripts/build-tree.mjs --self-test`.
    // Locks the JS (poseidon-lite) <-> Noir (std bn254 poseidon) agreement.
    assert(
        hash_2([1, 2])
            == 7853200120776062878684798364095072458815029376092732009249414926327459813530,
    );
    assert(
        hash_2([0, 0])
            == 14744269619966411208579211824598458697587494354926760081771325075741142829156,
    );
    assert(
        commit(100, 7)
            == 20314762832060800235005013950890863925711851467935060351526242202954911843733,
    );
}

#[test]
fn solvent_passes() {
    // reserves {1000, 500} (rest 0), liabilities {1200} (rest 0). 1500 >= 1200.
    let mut r_bal: [Field; N_LEAVES] = [0; N_LEAVES];
    let mut l_bal: [Field; N_LEAVES] = [0; N_LEAVES];
    let zero_blinds: [Field; N_LEAVES] = [0; N_LEAVES];
    r_bal[0] = 1000;
    r_bal[1] = 500;
    l_bal[0] = 1200;

    let (r_root, r_sum) = build_side(r_bal, zero_blinds);
    let (l_root, l_sum) = build_side(l_bal, zero_blinds);
    assert(r_sum == 1500);
    assert(l_sum == 1200);
    // roots are deterministic for zero blinds; just assert the inequality holds.
    let diff = r_sum - l_sum;
    diff.assert_max_bit_size::<72>();
    // silence unused
    assert(r_root == r_root);
    assert(l_root == l_root);
}

#[test(should_fail)]
fn insolvent_fails() {
    // reserves {100}, liabilities {999}. 100 < 999 -> diff underflows the field, the
    // 72-bit check must reject it.
    let mut r_bal: [Field; N_LEAVES] = [0; N_LEAVES];
    let mut l_bal: [Field; N_LEAVES] = [0; N_LEAVES];
    let zero_blinds: [Field; N_LEAVES] = [0; N_LEAVES];
    r_bal[0] = 100;
    l_bal[0] = 999;
    let (_r_root, r_sum) = build_side(r_bal, zero_blinds);
    let (_l_root, l_sum) = build_side(l_bal, zero_blinds);
    let diff = r_sum - l_sum; // 100 - 999 wraps to a huge field element
    diff.assert_max_bit_size::<72>(); // must fail
}

#[test(should_fail)]
fn negative_balance_forgery_fails() {
    // The classic attack: try to fake solvency with a "negative" reserve that wraps the
    // field to look enormous. The per-leaf 64-bit range check must reject it.
    let mut r_bal: [Field; N_LEAVES] = [0; N_LEAVES];
    let zero_blinds: [Field; N_LEAVES] = [0; N_LEAVES];
    // -1 in the field = r-1, a ~254-bit value -> fails assert_max_bit_size::<64>().
    r_bal[0] = -1;
    let (_root, _sum) = build_side(r_bal, zero_blinds);
}
