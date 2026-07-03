// In-browser Noir prover — ISOLATED so the rest of the app doesn't depend on bb.js.
//
// STATUS: stubbed. The real implementation (commented at the bottom) loads the compiled
// circuit JSON + @noir-lang/noir_js + @aztec/bb.js (UltraHonkBackend), generates a witness
// from ProofInputs, produces an UltraHonk proof on BN254, and returns the two byte blobs the
// Soroban verifier's `submit_proof(proof_bytes: Bytes, ...)` expects. Swapping the stub for
// the real one requires NO change to callers — they always get a `SolvencyProof`.
//
// Proof system: Noir → **UltraHonk** (verified on-chain by the vendored
// ultrahonk_soroban_verifier). This is the official Noir-on-Stellar path — NOT Groth16.
// Toolchain must match the verifier engine: Noir 1.0.0-beta.9 + Barretenberg 0.87.0.
//
// Until the circuit compiles under WSL, `generateProof` throws a clear, user-facing
// "prover not yet wired" error so the UI degrades honestly rather than faking a green check.

import type { ProofInputs } from "./tree";

/**
 * An UltraHonk solvency proof, as the two `Bytes` arguments the verifier contract takes:
 * - `proof`: the raw UltraHonk proof (PROOF_FIELDS=456 × 32 = 14,592 bytes).
 * - `publicInputs`: the public inputs concatenated as 32-byte big-endian field elements,
 *   in the LOCKED order [reserves_root, liabilities_root, epoch, issuer_id].
 */
export interface SolvencyProof {
  proof: Uint8Array;
  publicInputs: Uint8Array;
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

/** Encode a field element as 32 big-endian bytes (matches the contract's public-input layout). */
export function fieldToBytes32BE(x: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = x;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** Concatenate the public inputs in the LOCKED order into one 32*N byte blob. */
export function packPublicInputs(inputs: ProofInputs): Uint8Array {
  const parts = [
    fieldToBytes32BE(inputs.reserves.root),
    fieldToBytes32BE(inputs.liabilities.root),
    fieldToBytes32BE(inputs.epoch),
    fieldToBytes32BE(inputs.issuerId),
  ];
  const out = new Uint8Array(parts.length * 32);
  parts.forEach((p, i) => out.set(p, i * 32));
  return out;
}

/* ------------------------------------------------------------------------------------
 * REAL IMPLEMENTATION (enable after `nargo compile` produces target/solvency.json and the
 * VK is exported with bb 0.87.0). Kept here so the wiring is one uncomment away.
 *
 * import { Noir } from "@noir-lang/noir_js";
 * import { UltraHonkBackend } from "@aztec/bb.js";
 * import circuit from "@/circuit/solvency.json"; // copied from circuits/solvency/target
 *
 * const toHex32 = (x: bigint) => "0x" + x.toString(16).padStart(64, "0");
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
 *   // keccak flavor matches the on-chain transcript hashing used by the verifier engine.
 *   const { proof } = await backend.generateProof(witness, { keccak: true });
 *   // We rebuild publicInputs ourselves (locked order) rather than trust bb's ordering.
 *   return { proof, publicInputs: packPublicInputs(inputs) };
 * }
 * ----------------------------------------------------------------------------------- */
