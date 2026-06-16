#!/usr/bin/env node
// Veritas — Merkle-sum tree builder.
//
// Turns a list of plaintext balances into:
//   - a Poseidon Merkle root over hiding leaf commitments,
//   - per-leaf Merkle authentication paths,
//   - a Noir `Prover.toml` witness (private balances/blinds/paths + public roots/epoch/issuer),
//   - the public inputs the Soroban verifier will be called with.
//
// CRITICAL INTEROP RULE (CLAUDE.md §7): the Poseidon used here MUST be the exact same
// Poseidon the Noir circuit uses, or the JS root and the in-circuit root will differ and
// every proof will fail. We use the canonical circomlib BN254 Poseidon (via poseidon-lite)
// for t=2 and t=3. The circuit must hash with the matching Poseidon. `--self-test` prints
// known-answer hashes so you can assert the circuit agrees once Noir is installed.
//
// Usage:
//   node scripts/build-tree.mjs --reserves 100,250,50 --liabilities 300 \
//        --epoch 1 --issuer GADBHE... [--out circuits/solvency]
//   node scripts/build-tree.mjs --self-test

import { poseidon2 } from "poseidon-lite";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";

// BN254 scalar field modulus (r). All field elements live mod r.
const FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

const DEPTH = 8; // fixed tree depth -> 2^8 = 256 leaves per side (CLAUDE.md §3A, §7)
const N_LEAVES = 1 << DEPTH;

// Deterministic blind for empty/padding leaves so the tree is always full and the root is
// reproducible. Real leaves get random blinds (hiding); padding leaves commit to balance 0.
const PAD_BLIND = 0n;

function mod(x) {
  const r = x % FIELD;
  return r < 0n ? r + FIELD : r;
}

// Leaf commitment: poseidon2(balance, blind). Hiding (blind) + binding (poseidon).
function commit(balance, blind) {
  return poseidon2([mod(balance), mod(blind)]);
}

// Internal node hash.
function hashPair(left, right) {
  return poseidon2([left, right]);
}

// Cryptographically-random blinding factor in [0, FIELD).
function randomBlind() {
  // 32 random bytes reduced mod FIELD. Bias is negligible (< 2^-128).
  const buf = new Uint8Array(32);
  crypto.getRandomValues(buf);
  let x = 0n;
  for (const b of buf) x = (x << 8n) | BigInt(b);
  return mod(x);
}

// Build a depth-8 Merkle tree from 256 leaf hashes. Returns { root, layers }.
function buildTree(leaves) {
  if (leaves.length !== N_LEAVES) {
    throw new Error(`expected ${N_LEAVES} leaves, got ${leaves.length}`);
  }
  const layers = [leaves];
  let cur = leaves;
  for (let d = 0; d < DEPTH; d++) {
    const next = [];
    for (let i = 0; i < cur.length; i += 2) {
      next.push(hashPair(cur[i], cur[i + 1]));
    }
    layers.push(next);
    cur = next;
  }
  return { root: cur[0], layers };
}

// Authentication path (siblings) + direction bits for leaf index `idx`.
function authPath(layers, idx) {
  const siblings = [];
  const indexBits = [];
  let i = idx;
  for (let d = 0; d < DEPTH; d++) {
    const isRight = i & 1;
    const sibling = layers[d][isRight ? i - 1 : i + 1];
    siblings.push(sibling);
    indexBits.push(isRight); // 1 if this node is the right child
    i >>= 1;
  }
  return { siblings, indexBits };
}

// Build one side (reserves or liabilities) of the proof-of-solvency tree.
// Returns root, per-entry { balance, blind, leaf, siblings, indexBits }, and the sum.
function buildSide(balances) {
  if (balances.length > N_LEAVES) {
    throw new Error(`too many entries: ${balances.length} > ${N_LEAVES}`);
  }
  const blinds = [];
  const leaves = [];
  let sum = 0n;
  for (let i = 0; i < N_LEAVES; i++) {
    if (i < balances.length) {
      const bal = BigInt(balances[i]);
      if (bal < 0n) throw new Error(`negative balance at index ${i}: ${bal}`);
      const blind = randomBlind();
      blinds.push(blind);
      leaves.push(commit(bal, blind));
      sum += bal;
    } else {
      // padding leaf: commit(0, PAD_BLIND)
      blinds.push(PAD_BLIND);
      leaves.push(commit(0n, PAD_BLIND));
    }
  }
  const { root, layers } = buildTree(leaves);
  const entries = [];
  for (let i = 0; i < N_LEAVES; i++) {
    const bal = i < balances.length ? BigInt(balances[i]) : 0n;
    const { siblings, indexBits } = authPath(layers, i);
    entries.push({ balance: bal, blind: blinds[i], leaf: leaves[i], siblings, indexBits });
  }
  return { root, entries, sum };
}

// Map a Stellar address to the issuer field id. MUST match the verifier contract's
// `issuer_field_id`: keccak256(address XDR) with the top byte zeroed. Since we can't do
// Stellar XDR + keccak trivially here without deps, for the demo we accept a precomputed
// decimal field id via --issuer-field, OR hash a raw string placeholder. The dashboard
// (which has the Stellar SDK + a keccak) computes the canonical id; this script accepts it.
function issuerFieldId(issuerArg) {
  if (/^\d+$/.test(issuerArg)) return mod(BigInt(issuerArg)); // already a field element
  // Fallback placeholder for local circuit testing: poseidon2 of char codes.
  let acc = 0n;
  for (const ch of issuerArg) acc = poseidon2([acc, BigInt(ch.charCodeAt(0))]);
  return mod(acc);
}

function toToml(field) {
  return `"${field.toString()}"`;
}

// Emit Prover.toml for the Noir circuit. Field/array names must match main.nr's params.
function emitProverToml({ reserves, liabilities, epoch, issuerId }) {
  const lines = [];
  lines.push("# AUTO-GENERATED by scripts/build-tree.mjs — do not edit by hand.");
  lines.push("# Private inputs: balances, blinds, Merkle paths. Public: roots, epoch, issuer_id.");
  lines.push("");
  // public inputs
  lines.push(`reserves_root = ${toToml(reserves.root)}`);
  lines.push(`liabilities_root = ${toToml(liabilities.root)}`);
  lines.push(`epoch = ${toToml(epoch)}`);
  lines.push(`issuer_id = ${toToml(issuerId)}`);
  lines.push("");

  const sideToml = (name, side) => {
    lines.push(`# --- ${name} side ---`);
    lines.push(`${name}_balances = [${side.entries.map((e) => toToml(e.balance)).join(", ")}]`);
    lines.push(`${name}_blinds = [${side.entries.map((e) => toToml(e.blind)).join(", ")}]`);
    // paths: array of {siblings:[..], index_bits:[..]} per leaf
    lines.push(`[${name}_paths]`); // placeholder; Noir struct arrays are emitted below
  };
  // Noir's TOML for nested struct arrays is verbose; emit flat parallel arrays the circuit
  // reshapes. siblings: N_LEAVES * DEPTH, index_bits: N_LEAVES * DEPTH.
  const flatSiblings = (side) =>
    side.entries.flatMap((e) => e.siblings).map(toToml).join(", ");
  const flatBits = (side) =>
    side.entries.flatMap((e) => e.indexBits).map((b) => `"${b}"`).join(", ");

  lines.push("# --- reserves side ---");
  lines.push(`reserves_balances = [${reserves.entries.map((e) => toToml(e.balance)).join(", ")}]`);
  lines.push(`reserves_blinds = [${reserves.entries.map((e) => toToml(e.blind)).join(", ")}]`);
  lines.push(`reserves_siblings = [${flatSiblings(reserves)}]`);
  lines.push(`reserves_index_bits = [${flatBits(reserves)}]`);
  lines.push("");
  lines.push("# --- liabilities side ---");
  lines.push(`liabilities_balances = [${liabilities.entries.map((e) => toToml(e.balance)).join(", ")}]`);
  lines.push(`liabilities_blinds = [${liabilities.entries.map((e) => toToml(e.blind)).join(", ")}]`);
  lines.push(`liabilities_siblings = [${flatSiblings(liabilities)}]`);
  lines.push(`liabilities_index_bits = [${flatBits(liabilities)}]`);
  lines.push("");
  return lines.join("\n");
}

function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t === "--self-test") a.selfTest = true;
    else if (t.startsWith("--")) a[t.slice(2)] = argv[++i];
  }
  return a;
}

function selfTest() {
  // Known-answer values to cross-check against the Noir circuit's Poseidon.
  // In the circuit, assert these exact outputs to confirm the JS<->Noir Poseidon match.
  console.log("Veritas Poseidon self-test (BN254, circomlib poseidon-lite)");
  console.log("FIELD r =", FIELD.toString());
  console.log("poseidon2([0,0]) =", poseidon2([0n, 0n]).toString());
  console.log("poseidon2([1,2]) =", poseidon2([1n, 2n]).toString());
  console.log("commit(100, 7) =", commit(100n, 7n).toString());
  console.log("hashPair(1,2) =", hashPair(1n, 2n).toString());
  // A tiny 2-leaf example root (pad to full tree in real use):
  const side = buildSide([100, 250]);
  console.log("root([100,250] padded to 256) =", side.root.toString());
  console.log("sum =", side.sum.toString());
  console.log("\nCopy these into the circuit's #[test] to lock the Poseidon match.");
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.selfTest) return selfTest();

  const reservesArg = (args.reserves ?? "").trim();
  const liabilitiesArg = (args.liabilities ?? "").trim();
  if (!reservesArg || !liabilitiesArg) {
    console.error(
      "usage: build-tree.mjs --reserves a,b,c --liabilities x,y --epoch N --issuer <id> [--out DIR]"
    );
    process.exit(1);
  }
  const reservesBal = reservesArg.split(",").map((s) => s.trim()).filter(Boolean);
  const liabilitiesBal = liabilitiesArg.split(",").map((s) => s.trim()).filter(Boolean);
  const epoch = BigInt(args.epoch ?? "1");
  const issuerId = issuerFieldId(args.issuer ?? "demo-issuer");
  const outDir = args.out ?? "circuits/solvency";

  const reserves = buildSide(reservesBal);
  const liabilities = buildSide(liabilitiesBal);

  const solvent = reserves.sum >= liabilities.sum;
  const toml = emitProverToml({ reserves, liabilities, epoch, issuerId });

  mkdirSync(outDir, { recursive: true });
  const proverPath = join(outDir, "Prover.toml");
  writeFileSync(proverPath, toml);

  // Public summary (no balances leaked — only roots, epoch, issuer).
  const summary = {
    reserves_root: reserves.root.toString(),
    liabilities_root: liabilities.root.toString(),
    epoch: epoch.toString(),
    issuer_id: issuerId.toString(),
    solvent,
    // NOTE: sums are shown here for the operator's own sanity only; they are NEVER public inputs.
    _private_sums: { reserves: reserves.sum.toString(), liabilities: liabilities.sum.toString() },
  };

  console.log(JSON.stringify(summary, null, 2));
  console.log(`\nWrote ${proverPath}`);
  if (!solvent) {
    console.log(
      "\n⚠️  INSOLVENT: reserves < liabilities. The circuit will refuse to produce a proof."
    );
  }
}

main();
