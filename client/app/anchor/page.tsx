"use client";

import { useState } from "react";
import Link from "next/link";
import { buildProofInputs, type ProofInputs } from "@/lib/tree";
import { deriveIssuerId } from "@/lib/issuer";
import { generateProof, PROVER_READY } from "@/lib/prover";
import { connectWallet, publishRoots, submitProof } from "@/lib/stellar";
import { contractsConfigured } from "@/lib/config";

function parseBalances(s: string): bigint[] {
  return s
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => BigInt(t));
}

type Step = { label: string; status: "pending" | "active" | "done" | "error"; detail?: string };

export default function AnchorPage() {
  const [address, setAddress] = useState<string | null>(null);
  const [reservesInput, setReservesInput] = useState("1000, 500, 250");
  const [liabilitiesInput, setLiabilitiesInput] = useState("1200");
  const [epoch, setEpoch] = useState("1");
  const [inputs, setInputs] = useState<ProofInputs | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [busy, setBusy] = useState(false);

  function setStep(i: number, patch: Partial<Step>) {
    setSteps((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }

  async function connect() {
    try {
      setAddress(await connectWallet());
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e));
    }
  }

  // Build the Merkle-sum tree entirely in the browser. Balances never leave the page.
  function buildLocal() {
    try {
      const reserves = parseBalances(reservesInput);
      const liabilities = parseBalances(liabilitiesInput);
      const issuerId = address ? deriveIssuerId(address) : 0n;
      const pi = buildProofInputs(reserves, liabilities, BigInt(epoch), issuerId);
      setInputs(pi);
    } catch (e) {
      alert(`Bad input: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function runFlow() {
    if (!address) return alert("Connect a wallet first.");
    if (!inputs) return alert("Build the tree first.");
    if (!inputs.solvent) {
      return alert(
        "These balances are INSOLVENT (reserves < liabilities). A proof cannot be generated — that's the point.",
      );
    }
    setBusy(true);
    const flow: Step[] = [
      { label: "Publish commitment roots (registry)", status: "pending" },
      { label: "Generate solvency proof (in-browser, private)", status: "pending" },
      { label: "Submit proof to verifier (on-chain)", status: "pending" },
    ];
    setSteps(flow);
    try {
      setStep(0, { status: "active" });
      const tx1 = await publishRoots(
        address,
        inputs.reserves.root,
        inputs.liabilities.root,
        inputs.epoch,
      );
      setStep(0, { status: "done", detail: tx1 });

      setStep(1, { status: "active" });
      const proof = await generateProof(inputs);
      setStep(1, { status: "done" });

      setStep(2, { status: "active" });
      const tx2 = await submitProof(
        address,
        proof,
        inputs.reserves.root,
        inputs.liabilities.root,
        inputs.epoch,
      );
      setStep(2, { status: "done", detail: tx2 });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const activeIdx = flow.findIndex((s) => s.status !== "done");
      if (activeIdx >= 0) setStep(activeIdx, { status: "error", detail: msg });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-6 py-12">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Anchor mode</h1>
          <p className="text-sm text-zinc-400">Prove solvency without revealing balances</p>
        </div>
        <Link href="/" className="text-sm text-emerald-400 hover:underline">
          ← Public verifier
        </Link>
      </header>

      <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
        {address ? (
          <span className="break-all font-mono text-xs text-zinc-300">{address}</span>
        ) : (
          <button
            onClick={connect}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold hover:bg-emerald-500"
          >
            Connect Freighter
          </button>
        )}
      </div>

      <section className="grid gap-4 rounded-xl border border-zinc-800 bg-zinc-900/50 p-5">
        <Field label="Reserve balances (private — local only)">
          <textarea
            value={reservesInput}
            onChange={(e) => setReservesInput(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-500"
          />
        </Field>
        <Field label="Liability balances">
          <textarea
            value={liabilitiesInput}
            onChange={(e) => setLiabilitiesInput(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-500"
          />
        </Field>
        <Field label="Epoch (must strictly increase)">
          <input
            value={epoch}
            onChange={(e) => setEpoch(e.target.value)}
            className="w-32 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-500"
          />
        </Field>
        <button
          onClick={buildLocal}
          className="justify-self-start rounded-lg border border-zinc-600 px-4 py-2 text-sm font-medium hover:bg-zinc-800"
        >
          Build Merkle-sum tree
        </button>
      </section>

      {inputs && <RootsPanel inputs={inputs} />}

      {inputs && (
        <button
          onClick={runFlow}
          disabled={busy || !contractsConfigured() || !inputs.solvent}
          className="rounded-xl bg-emerald-600 px-5 py-3 font-semibold hover:bg-emerald-500 disabled:opacity-40"
        >
          {busy ? "Running…" : "Publish · Prove · Submit"}
        </button>
      )}

      {!PROVER_READY && inputs && (
        <p className="text-xs text-amber-400">
          Note: the in-browser prover is stubbed until the circuit is compiled. Roots publish,
          but proof submission will report the prover is not yet wired.
        </p>
      )}

      {steps.length > 0 && <StepList steps={steps} />}
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-sm font-medium text-zinc-300">{label}</span>
      {children}
    </label>
  );
}

function RootsPanel({ inputs }: { inputs: ProofInputs }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-xs">
      <Row k="reserves_root" v={inputs.reserves.root.toString()} />
      <Row k="liabilities_root" v={inputs.liabilities.root.toString()} />
      <Row k="issuer_id" v={inputs.issuerId.toString()} />
      <div className="mt-2 flex items-center gap-2">
        <span
          className={
            inputs.solvent
              ? "rounded bg-emerald-900 px-2 py-0.5 font-semibold text-emerald-300"
              : "rounded bg-red-900 px-2 py-0.5 font-semibold text-red-300"
          }
        >
          {inputs.solvent ? "SOLVENT (provable)" : "INSOLVENT (unprovable)"}
        </span>
        <span className="text-zinc-600">
          sums stay local; never published or proven as numbers
        </span>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2 py-0.5">
      <span className="w-32 shrink-0 text-zinc-500">{k}</span>
      <span className="break-all font-mono text-zinc-300">{v}</span>
    </div>
  );
}

function StepList({ steps }: { steps: Step[] }) {
  const icon = { pending: "○", active: "◐", done: "✓", error: "✕" } as const;
  const color = {
    pending: "text-zinc-600",
    active: "text-amber-400",
    done: "text-emerald-400",
    error: "text-red-400",
  } as const;
  return (
    <ol className="grid gap-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
      {steps.map((s, i) => (
        <li key={i} className="flex flex-col gap-0.5">
          <span className={`flex items-center gap-2 text-sm ${color[s.status]}`}>
            <span>{icon[s.status]}</span>
            {s.label}
          </span>
          {s.detail && (
            <span className="ml-6 break-all font-mono text-xs text-zinc-500">{s.detail}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
