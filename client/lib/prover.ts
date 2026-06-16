// In-browser Noir prover — ISOLATED so the rest of the app doesn't depend on bb.js.
//
// STATUS: stubbed. The real implementation (commented at the bottom) loads the compiled
// circuit JSON + @noir-lang/noir_js + @aztec/bb.js, generates a witness from ProofInputs,
// proves on BN254, and returns the proof in the exact byte layout the Soroban verifier's
// `Proof { a:[u8;64], b:[u8;128], c:[u8;64] }` expects. Swapping the stub for the real one
// requires NO change to callers — they always get a `SolvencyProof`.
//
// Until the circuit compiles under WSL (Phase 1/2), `generateProof` throws a clear,
// user-facing "prover not yet wired" error so the UI degrades honestly rather than faking
// a green check.

import type { ProofInputs } from "./tree";

/** Groth16 proof points in the verifier contract's uncompressed BN254 encoding. */
export interface SolvencyProof {
  /** G1 point A — 64 bytes (be(X)||be(Y)). */
  a: Uint8Array;
  /** G2 point B — 128 bytes. */
  b: Uint8Array;
  /** G1 point C — 64 bytes. */
  c: Uint8Array;
}

export class ProverNotReadyError extends Error {
  constructor() {
    super(
      "The in-browser prover is not wired yet (circuit pending compile). " +
        "Roots are computed locally, but proof generation is stubbed.",
    );
    this.name = "ProverNotReadyError";
  }
}

/**
 * Generate a solvency proof from witness inputs.
 *
 * IMPORTANT: callers must check `inputs.solvent` first. A false statement (reserves <
 * liabilities) is UNPROVABLE — the real prover will fail to satisfy the circuit. We surface
 * that up front rather than letting bb.js throw an opaque constraint error.
 */
export async function generateProof(inputs: ProofInputs): Promise<SolvencyProof> {
  if (!inputs.solvent) {
    throw new Error(
      "Cannot generate a proof: reserves < liabilities. A false solvency claim is " +
        "cryptographically unprovable — this is the point.",
    );
  }
  throw new ProverNotReadyError();
}

/** Whether the real prover is available (lets the UI show a banner instead of erroring late). */
export const PROVER_READY = false;

/* ------------------------------------------------------------------------------------
 * REAL IMPLEMENTATION (enable after `nargo compile` produces target/solvency.json and a
 * VK is exported). Kept here so the wiring is one uncomment away.
 *
 * import { Noir } from "@noir-lang/noir_js";
 * import { UltraHonkBackend } from "@aztec/bb.js";
 * import circuit from "@/circuit/solvency.json"; // copied from circuits/solvency/target
 *
 * export async function generateProof(inputs: ProofInputs): Promise<SolvencyProof> {
 *   if (!inputs.solvent) throw new Error("reserves < liabilities is unprovable");
 *   const noir = new Noir(circuit);
 *   const backend = new UltraHonkBackend(circuit.bytecode);
 *   const witnessInput = {
 *     reserves_root: toHex32(inputs.reserves.root),
 *     liabilities_root: toHex32(inputs.liabilities.root),
 *     epoch: inputs.epoch.toString(),
 *     issuer_id: toHex32(inputs.issuerId),
 *     reserves_balances: inputs.reserves.balances.map((b) => b.toString()),
 *     reserves_blinds: inputs.reserves.blinds.map((b) => b.toString()),
 *     liabilities_balances: inputs.liabilities.balances.map((b) => b.toString()),
 *     liabilities_blinds: inputs.liabilities.blinds.map((b) => b.toString()),
 *   };
 *   const { witness } = await noir.execute(witnessInput);
 *   const proof = await backend.generateProof(witness);
 *   return splitProofPoints(proof.proof); // slice into a(64) / b(128) / c(64)
 * }
 * ----------------------------------------------------------------------------------- */
