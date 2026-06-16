// BN254 scalar field helpers shared by the browser tree builder and prover.
// MUST stay in sync with scripts/build-tree.mjs and circuits/solvency/src/main.nr.

/** BN254 scalar field modulus (r). */
export const FIELD =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;

/** Fixed Merkle tree depth — 2^8 = 256 leaves per side (CLAUDE.md §3A). */
export const DEPTH = 8;
export const N_LEAVES = 1 << DEPTH;

/** Deterministic blind for padding leaves (commit(0, 0)); matches builder PAD_BLIND. */
export const PAD_BLIND = 0n;

export function mod(x: bigint): bigint {
  const r = x % FIELD;
  return r < 0n ? r + FIELD : r;
}

/** Cryptographically-random blinding factor in [0, FIELD). */
export function randomBlind(): bigint {
  const buf = new Uint8Array(32);
  crypto.getRandomValues(buf);
  let x = 0n;
  for (const b of buf) x = (x << 8n) | BigInt(b);
  return mod(x);
}

/** A field element as a 0x-prefixed 32-byte hex string (big-endian), for contract calls. */
export function toHex32(x: bigint): string {
  return "0x" + mod(x).toString(16).padStart(64, "0");
}

/** Parse a decimal or 0x-hex string into a field element. */
export function parseField(s: string): bigint {
  const t = s.trim();
  return mod(t.startsWith("0x") ? BigInt(t) : BigInt(t));
}
