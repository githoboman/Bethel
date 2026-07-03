// Soroban contract interaction: Freighter wallet + RPC read/write for registry & verifier.
//
// Reads (is_solvent, get_roots) are simulated against RPC and need no wallet.
// Writes (publish_roots, submit_proof) are built, signed via Freighter, and sent.

import {
  Address,
  Contract,
  TransactionBuilder,
  BASE_FEE,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc,
} from "@stellar/stellar-sdk";
import {
  isConnected,
  isAllowed,
  setAllowed,
  requestAccess,
  getAddress,
  signTransaction,
} from "@stellar/freighter-api";
import { NETWORK, CONTRACTS } from "./config";
import type { SolvencyProof } from "./prover";

function server(): rpc.Server {
  return new rpc.Server(NETWORK.rpcUrl, {
    allowHttp: NETWORK.rpcUrl.startsWith("http://"),
  });
}

// --- wallet ---------------------------------------------------------------------------

export async function connectWallet(): Promise<string> {
  if (!(await isConnected()).isConnected) {
    throw new Error("Freighter not detected. Install the Freighter extension.");
  }
  if (!(await isAllowed()).isAllowed) {
    await setAllowed();
  }
  const access = await requestAccess();
  if (access.error) throw new Error(access.error);
  return access.address;
}

export async function currentAddress(): Promise<string | null> {
  try {
    const a = await getAddress();
    return a.address || null;
  } catch {
    return null;
  }
}

// --- low-level: simulate (read) / invoke (write) --------------------------------------

async function readContract(
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<unknown> {
  const srv = server();
  const contract = new Contract(contractId);
  // A throwaway source account is fine for read-only simulation.
  const source = await srv.getAccount(
    "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  ).catch(() => null);
  // Build a minimal tx purely to simulate; if the null source fails, fall back to a real one.
  const sourceAcc =
    source ??
    (await srv.getAccount(await requireAddress()));
  const tx = new TransactionBuilder(sourceAcc, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await srv.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) {
    throw new Error(`simulation failed: ${sim.error}`);
  }
  const retval = sim.result?.retval;
  return retval ? scValToNative(retval) : null;
}

async function requireAddress(): Promise<string> {
  const a = await currentAddress();
  if (!a) throw new Error("connect a wallet first");
  return a;
}

async function invokeContract(
  contractId: string,
  method: string,
  args: xdr.ScVal[],
): Promise<string> {
  const srv = server();
  const caller = await requireAddress();
  const account = await srv.getAccount(caller);
  const contract = new Contract(contractId);

  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  const prepared = await srv.prepareTransaction(tx);
  const signed = await signTransaction(prepared.toXDR(), {
    networkPassphrase: NETWORK.passphrase,
    address: caller,
  });
  if (signed.error) throw new Error(signed.error);

  const signedTx = TransactionBuilder.fromXDR(signed.signedTxXdr, NETWORK.passphrase);
  const sent = await srv.sendTransaction(signedTx);
  if (sent.status === "ERROR") {
    throw new Error(`submit failed: ${JSON.stringify(sent.errorResult)}`);
  }
  // Poll for completion.
  let result = await srv.getTransaction(sent.hash);
  for (let i = 0; i < 30 && result.status === "NOT_FOUND"; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    result = await srv.getTransaction(sent.hash);
  }
  if (result.status !== "SUCCESS") {
    throw new Error(`transaction ${sent.hash} ended ${result.status}`);
  }
  return sent.hash;
}

// --- scval helpers --------------------------------------------------------------------

/** 32-byte field element (bigint) -> ScVal BytesN<32>, big-endian. */
function fieldToBytes32(x: bigint): xdr.ScVal {
  const hex = x.toString(16).padStart(64, "0");
  const buf = Buffer.from(hex, "hex");
  return xdr.ScVal.scvBytes(buf);
}

function proofToScVal(p: SolvencyProof): xdr.ScVal {
  // The verifier takes the raw UltraHonk proof as a single `Bytes` (PROOF_BYTES = 14,592).
  // The contract rebuilds the public inputs itself from (roots, epoch, issuer) in the locked
  // order, so we do NOT send p.publicInputs here — the on-chain ordering stays authoritative.
  return xdr.ScVal.scvBytes(Buffer.from(p.proof));
}

// --- public API: registry -------------------------------------------------------------

export async function publishRoots(
  issuer: string,
  reservesRoot: bigint,
  liabilitiesRoot: bigint,
  epoch: bigint,
): Promise<string> {
  return invokeContract(CONTRACTS.registry, "publish_roots", [
    new Address(issuer).toScVal(),
    fieldToBytes32(reservesRoot),
    fieldToBytes32(liabilitiesRoot),
    nativeToScVal(epoch, { type: "u64" }),
  ]);
}

// --- public API: verifier -------------------------------------------------------------

export async function submitProof(
  issuer: string,
  proof: SolvencyProof,
  reservesRoot: bigint,
  liabilitiesRoot: bigint,
  epoch: bigint,
): Promise<string> {
  // submit_proof(issuer, proof_bytes, reserves_root, liabilities_root, epoch)
  return invokeContract(CONTRACTS.verifier, "submit_proof", [
    new Address(issuer).toScVal(),
    proofToScVal(proof),
    fieldToBytes32(reservesRoot),
    fieldToBytes32(liabilitiesRoot),
    nativeToScVal(epoch, { type: "u64" }),
  ]);
}

export interface SolvencyStatus {
  solvent: boolean;
  epoch: bigint;
}

/** Public read — the call any wallet/dApp makes. Returns (solvent, epoch). */
export async function isSolvent(issuer: string): Promise<SolvencyStatus> {
  const res = (await readContract(CONTRACTS.verifier, "is_solvent", [
    new Address(issuer).toScVal(),
  ])) as [boolean, bigint] | null;
  if (!res) return { solvent: false, epoch: 0n };
  return { solvent: Boolean(res[0]), epoch: BigInt(res[1] ?? 0) };
}
