// Browser-side Merkle-sum tree builder. Mirrors scripts/build-tree.mjs exactly so the
// roots computed in the page match what the circuit proves and the contract stores.
// Reserve balances are processed entirely in-memory here and never sent anywhere.

import { poseidon2 } from "poseidon-lite";
import { N_LEAVES, PAD_BLIND, mod, randomBlind } from "./field";

export interface SideWitness {
  /** Per-leaf plaintext balances (private). Length N_LEAVES. */
  balances: bigint[];
  /** Per-leaf blinds (private). Length N_LEAVES. */
  blinds: bigint[];
  /** Merkle root over the hiding leaf commitments (public). */
  root: bigint;
  /** Sum of balances (PRIVATE — never a public input; for local display only). */
  sum: bigint;
}

export interface ProofInputs {
  reserves: SideWitness;
  liabilities: SideWitness;
  epoch: bigint;
  issuerId: bigint;
  solvent: boolean;
}

function commit(balance: bigint, blind: bigint): bigint {
  return poseidon2([mod(balance), mod(blind)]);
}

function hashPair(a: bigint, b: bigint): bigint {
  return poseidon2([a, b]);
}

function merkleRoot(leaves: bigint[]): bigint {
  let cur = leaves;
  while (cur.length > 1) {
    const next: bigint[] = [];
    for (let i = 0; i < cur.length; i += 2) next.push(hashPair(cur[i], cur[i + 1]));
    cur = next;
  }
  return cur[0];
}

/** Build one side from a list of plaintext balances (rest padded with commit(0,0)). */
export function buildSide(rawBalances: bigint[]): SideWitness {
  if (rawBalances.length > N_LEAVES) {
    throw new Error(`too many entries: ${rawBalances.length} > ${N_LEAVES}`);
  }
  const balances: bigint[] = [];
  const blinds: bigint[] = [];
  const leaves: bigint[] = [];
  let sum = 0n;
  for (let i = 0; i < N_LEAVES; i++) {
    if (i < rawBalances.length) {
      const bal = rawBalances[i];
      if (bal < 0n) throw new Error(`negative balance at index ${i}`);
      const blind = randomBlind();
      balances.push(bal);
      blinds.push(blind);
      leaves.push(commit(bal, blind));
      sum += bal;
    } else {
      balances.push(0n);
      blinds.push(PAD_BLIND);
      leaves.push(commit(0n, PAD_BLIND));
    }
  }
  return { balances, blinds, root: merkleRoot(leaves), sum };
}

export function buildProofInputs(
  reserveBalances: bigint[],
  liabilityBalances: bigint[],
  epoch: bigint,
  issuerId: bigint,
): ProofInputs {
  const reserves = buildSide(reserveBalances);
  const liabilities = buildSide(liabilityBalances);
  return {
    reserves,
    liabilities,
    epoch,
    issuerId,
    solvent: reserves.sum >= liabilities.sum,
  };
}
