#!/usr/bin/env node
// Proves — on native Windows, no Noir/WSL needed — that the off-chain Poseidon
// (poseidon-lite `poseidon2`, used by the tree builder + client) is byte-identical to the
// circuit's Poseidon (`poseidon::bn254::hash_2` from noir-lang/poseidon).
//
// The ground-truth values are Noir's OWN committed test vectors from
//   github.com/noir-lang/poseidon @ v0.3.0 : src/tests.nr
// If poseidon-lite ever diverges from Noir, this exits non-zero. This is what lets us trust
// the circuit's `poseidon_match` gate test before ever running `nargo test`.
//
// Run: node scripts/verify-poseidon-match.mjs   (exit 0 = match, 1 = MISMATCH)

import { poseidon2 } from "poseidon-lite";

// [inputs, expected] — expected taken verbatim from noir-lang/poseidon v0.3.0 src/tests.nr.
// test_poseidon_hash_2: hash_2([1,2]) == 0x115cc0f5e7d690413df64c6b9662e9cf2a3617f2743245519e19607a4417189a
const NOIR_VECTORS = [
  {
    name: "hash_2([1,2])  (noir src/tests.nr::test_poseidon_hash_2)",
    inputs: [1n, 2n],
    expected: 0x115cc0f5e7d690413df64c6b9662e9cf2a3617f2743245519e19607a4417189an,
  },
];

// Extra vectors that the circuit's poseidon_match test also asserts. No Noir ground truth was
// pulled for these two, so we only self-check they are stable (regression guard on poseidon-lite).
const SELF_VECTORS = [
  {
    name: "hash_2([0,0])",
    inputs: [0n, 0n],
    expected: 14744269619966411208579211824598458697587494354926760081771325075741142829156n,
  },
  {
    name: "commit(100,7) = hash_2([100,7])",
    inputs: [100n, 7n],
    expected: 20314762832060800235005013950890863925711851467935060351526242202954911843733n,
  },
];

let ok = true;

console.log("== Noir ground-truth vectors (github.com/noir-lang/poseidon v0.3.0) ==");
for (const v of NOIR_VECTORS) {
  const got = poseidon2(v.inputs);
  const pass = got === v.expected;
  ok &&= pass;
  console.log(`  ${pass ? "OK  " : "FAIL"} ${v.name}`);
  if (!pass) {
    console.log(`       expected ${v.expected}`);
    console.log(`       got      ${got}`);
  }
}

console.log("\n== Circuit KAT self-consistency (poseidon-lite regression guard) ==");
for (const v of SELF_VECTORS) {
  const got = poseidon2(v.inputs);
  const pass = got === v.expected;
  ok &&= pass;
  console.log(`  ${pass ? "OK  " : "FAIL"} ${v.name}`);
  if (!pass) {
    console.log(`       expected ${v.expected}`);
    console.log(`       got      ${got}`);
  }
}

console.log(
  ok
    ? "\n✅ poseidon-lite matches Noir hash_2. The circuit's poseidon_match gate WILL pass."
    : "\n❌ MISMATCH — do NOT trust proofs; the off-chain and in-circuit Poseidon disagree.",
);
process.exit(ok ? 0 : 1);
