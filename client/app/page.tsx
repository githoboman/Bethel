"use client";

import { useState } from "react";
import Link from "next/link";
import { isSolvent, type SolvencyStatus } from "@/lib/stellar";
import { contractsConfigured } from "@/lib/config";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "result"; issuer: string; status: SolvencyStatus }
  | { kind: "error"; message: string };

export default function VerifierPage() {
  const [issuer, setIssuer] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });

  async function check() {
    const trimmed = issuer.trim();
    if (!trimmed) return;
    setState({ kind: "loading" });
    try {
      const status = await isSolvent(trimmed);
      setState({ kind: "result", issuer: trimmed, status });
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-6 py-16">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Veritas</h1>
          <p className="text-sm text-zinc-400">
            Zero-knowledge proof-of-reserves for Stellar anchors
          </p>
        </div>
        <Link
          href="/anchor"
          className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium hover:bg-zinc-800"
        >
          Anchor mode →
        </Link>
      </header>

      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6">
        <label htmlFor="issuer" className="text-sm font-medium text-zinc-300">
          Issuer account (G…)
        </label>
        <div className="mt-2 flex gap-2">
          <input
            id="issuer"
            value={issuer}
            onChange={(e) => setIssuer(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && check()}
            placeholder="GADBHE…"
            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm outline-none focus:border-emerald-500"
          />
          <button
            onClick={check}
            disabled={state.kind === "loading" || !issuer.trim()}
            className="rounded-lg bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            {state.kind === "loading" ? "Checking…" : "Check solvency"}
          </button>
        </div>
        {!contractsConfigured() && (
          <p className="mt-3 text-xs text-amber-400">
            Contracts not configured. Set NEXT_PUBLIC_VERIFIER_CONTRACT_ID after deploy.
          </p>
        )}
      </section>

      <StatusCard state={state} />

      <p className="text-center text-xs text-zinc-500">
        The result is read trustlessly from the on-chain verifier. No balance, account list,
        or total is ever revealed — only the boolean solvency attestation and its epoch.
      </p>
    </main>
  );
}

function StatusCard({ state }: { state: State }) {
  if (state.kind === "idle" || state.kind === "loading") {
    return (
      <div className="flex h-48 items-center justify-center rounded-2xl border border-dashed border-zinc-800 text-zinc-600">
        {state.kind === "loading" ? "Reading attestation…" : "Enter an issuer to check"}
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="rounded-2xl border border-red-900 bg-red-950/40 p-6 text-red-300">
        <p className="font-semibold">Could not read attestation</p>
        <p className="mt-1 break-words text-sm text-red-400/80">{state.message}</p>
      </div>
    );
  }

  const { status, issuer } = state;
  if (status.solvent) {
    return (
      <div className="rounded-2xl border border-emerald-700 bg-emerald-950/40 p-8 text-center">
        <div className="text-6xl">✓</div>
        <p className="mt-2 text-3xl font-extrabold text-emerald-400">SOLVENT</p>
        <p className="mt-1 text-sm text-emerald-300/80">
          as of epoch {status.epoch.toString()}
        </p>
        <p className="mt-4 break-all font-mono text-xs text-zinc-500">{issuer}</p>
      </div>
    );
  }
  return (
    <div className="rounded-2xl border border-zinc-700 bg-zinc-900 p-8 text-center">
      <div className="text-6xl text-zinc-600">—</div>
      <p className="mt-2 text-3xl font-extrabold text-zinc-400">UNVERIFIED</p>
      <p className="mt-1 text-sm text-zinc-500">
        No solvency attestation on-chain for this issuer.
      </p>
      <p className="mt-4 break-all font-mono text-xs text-zinc-600">{issuer}</p>
    </div>
  );
}
