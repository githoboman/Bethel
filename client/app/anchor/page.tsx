"use client";

import { useState } from "react";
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

  function buildLocal() {
    try {
      const reserves = parseBalances(reservesInput);
      const liabilities = parseBalances(liabilitiesInput);
      const issuerId = address ? deriveIssuerId(address) : 0n;
      setInputs(buildProofInputs(reserves, liabilities, BigInt(epoch), issuerId));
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
      { label: "Publish commitment roots to registry", status: "pending" },
      { label: "Generate solvency proof in-browser (private)", status: "pending" },
      { label: "Submit proof to on-chain verifier", status: "pending" },
    ];
    setSteps(flow);
    try {
      setStep(0, { status: "active" });
      const tx1 = await publishRoots(address, inputs.reserves.root, inputs.liabilities.root, inputs.epoch);
      setStep(0, { status: "done", detail: tx1 });

      setStep(1, { status: "active" });
      const proof = await generateProof(inputs);
      setStep(1, { status: "done" });

      setStep(2, { status: "active" });
      const tx2 = await submitProof(address, proof, inputs.reserves.root, inputs.liabilities.root, inputs.epoch);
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
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-12">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">
          Anchor console
        </h1>
        <p className="text-sm text-muted">
          Prove your reserves cover your liabilities — without publishing a single balance.
        </p>
      </header>

      {/* Wallet */}
      <div className="flex items-center justify-between rounded-xl border border-line bg-surface/70 p-4 shadow-lg shadow-black/20">
        <div className="text-sm">
          <p className="font-medium text-foreground">Issuer wallet</p>
          {address ? (
            <p className="mt-0.5 break-all font-mono text-xs text-muted">{address}</p>
          ) : (
            <p className="mt-0.5 text-xs text-muted">Connect Freighter to sign as the issuer.</p>
          )}
        </div>
        {address ? (
          <span className="flex items-center gap-1.5 rounded-full bg-positive-bg px-3 py-1 text-xs font-medium text-positive ring-1 ring-positive/30">
            <span className="h-1.5 w-1.5 rounded-full bg-positive" /> Connected
          </span>
        ) : (
          <button
            onClick={connect}
            className="shrink-0 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg shadow-[0_8px_22px_-10px_rgba(212,175,55,0.9)] transition hover:brightness-110"
          >
            Connect Freighter
          </button>
        )}
      </div>

      {/* Step 1: balances */}
      <Panel step={1} title="Enter balances" subtitle="Processed locally in your browser — never transmitted.">
        <div className="grid gap-4">
          <Field label="Reserve balances">
            <textarea
              value={reservesInput}
              onChange={(e) => setReservesInput(e.target.value)}
              rows={2}
              spellCheck={false}
              className="w-full rounded-lg border border-line bg-background px-3 py-2 font-mono text-sm text-foreground outline-none transition focus:border-accent"
            />
          </Field>
          <Field label="Liability balances">
            <textarea
              value={liabilitiesInput}
              onChange={(e) => setLiabilitiesInput(e.target.value)}
              rows={2}
              spellCheck={false}
              className="w-full rounded-lg border border-line bg-background px-3 py-2 font-mono text-sm text-foreground outline-none transition focus:border-accent"
            />
          </Field>
          <div className="flex items-end justify-between gap-4">
            <Field label="Epoch (must strictly increase)">
              <input
                value={epoch}
                onChange={(e) => setEpoch(e.target.value)}
                className="w-28 rounded-lg border border-line bg-background px-3 py-2 font-mono text-sm text-foreground outline-none transition focus:border-accent"
              />
            </Field>
            <button
              onClick={buildLocal}
              className="rounded-lg border border-accent/60 px-4 py-2 text-sm font-semibold text-accent transition hover:bg-accent hover:text-accent-fg"
            >
              Build Merkle-sum tree
            </button>
          </div>
        </div>
      </Panel>

      {/* Step 2: commitments */}
      {inputs && (
        <Panel
          step={2}
          title="Commitments"
          subtitle="These roots are published on-chain. The underlying balances and totals are not."
        >
          <div className="grid gap-px overflow-hidden rounded-lg border border-line bg-line text-xs">
            <KV k="reserves_root" v={inputs.reserves.root.toString()} />
            <KV k="liabilities_root" v={inputs.liabilities.root.toString()} />
            <KV k="issuer_id" v={inputs.issuerId.toString()} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span
              className={
                inputs.solvent
                  ? "rounded-full bg-positive-bg px-3 py-1 text-xs font-semibold text-positive ring-1 ring-positive/30"
                  : "rounded-full bg-negative-bg px-3 py-1 text-xs font-semibold text-negative ring-1 ring-negative/30"
              }
            >
              {inputs.solvent ? "Solvent — provable" : "Insolvent — unprovable"}
            </span>
            <span className="text-xs text-muted">
              Totals stay on this device; they are never published or proven as numbers.
            </span>
          </div>
        </Panel>
      )}

      {/* Step 3: prove + submit */}
      {inputs && (
        <Panel step={3} title="Publish · Prove · Submit" subtitle="Generates the zero-knowledge proof and records the attestation.">
          <button
            onClick={runFlow}
            disabled={busy || !contractsConfigured() || !inputs.solvent}
            className="rounded-lg bg-accent px-5 py-3 text-sm font-semibold text-accent-fg shadow-[0_10px_30px_-12px_rgba(212,175,55,0.9)] transition hover:brightness-110 disabled:opacity-40 disabled:shadow-none"
          >
            {busy ? "Running…" : "Run attestation flow"}
          </button>
          {!contractsConfigured() && (
            <p className="mt-2 text-xs text-warning">
              Contracts not configured — set the <code className="font-mono">NEXT_PUBLIC_*_CONTRACT_ID</code> vars after deploy.
            </p>
          )}
          {!PROVER_READY && (
            <p className="mt-2 text-xs text-warning">
              The in-browser prover is stubbed until the circuit is compiled — roots publish, but
              proof submission reports the prover is not yet wired.
            </p>
          )}
          {steps.length > 0 && <StepList steps={steps} />}
        </Panel>
      )}
    </main>
  );
}

function Panel({
  step,
  title,
  subtitle,
  children,
}: {
  step: number;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-line bg-surface/70 p-5 shadow-lg shadow-black/20 backdrop-blur">
      <div className="mb-4 flex items-start gap-3">
        <span className="font-display flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-bold text-accent-fg">
          {step}
        </span>
        <div>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          <p className="text-xs text-muted">{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      {children}
    </label>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-3 bg-surface px-3 py-2">
      <span className="w-32 shrink-0 font-mono text-muted">{k}</span>
      <span className="break-all font-mono text-foreground/90">{v}</span>
    </div>
  );
}

function StepList({ steps }: { steps: Step[] }) {
  const color = {
    pending: "text-muted",
    active: "text-accent",
    done: "text-positive",
    error: "text-negative",
  } as const;
  return (
    <ol className="mt-4 grid gap-2.5 border-t border-line pt-4">
      {steps.map((s, i) => (
        <li key={i} className="flex flex-col gap-0.5">
          <span className={`flex items-center gap-2 text-sm font-medium ${color[s.status]}`}>
            <StepIcon status={s.status} />
            {s.label}
          </span>
          {s.detail && (
            <span className="ml-7 break-all font-mono text-xs text-muted">{s.detail}</span>
          )}
        </li>
      ))}
    </ol>
  );
}

function StepIcon({ status }: { status: Step["status"] }) {
  if (status === "done")
    return (
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-positive text-[11px] text-positive-fg">
        ✓
      </span>
    );
  if (status === "error")
    return (
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-negative text-[11px] text-white">
        ✕
      </span>
    );
  if (status === "active")
    return (
      <span className="flex h-5 w-5 items-center justify-center">
        <svg className="h-4 w-4 animate-spin text-accent" viewBox="0 0 24 24" fill="none">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" className="opacity-20" />
          <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </span>
    );
  return <span className="flex h-5 w-5 items-center justify-center text-muted">○</span>;
}
