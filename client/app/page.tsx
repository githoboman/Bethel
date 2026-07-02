"use client";

import { useState } from "react";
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
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-10 px-6 py-16">
      <section className="text-center">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line-gold/60 bg-accent-soft px-3 py-1 text-xs font-medium text-accent">
          <span className="h-1.5 w-1.5 rounded-full bg-accent" />
          On-chain solvency attestation
        </span>
        <h1 className="font-display mt-5 text-4xl font-semibold tracking-tight text-foreground sm:text-[2.75rem]">
          Is this anchor <span className="text-gold-gradient italic">fully backed?</span>
        </h1>
        <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-muted">
          Check whether a Stellar issuer has proven{" "}
          <span className="font-medium text-foreground">reserves ≥ liabilities</span> — verified
          on-chain, with no balance ever revealed.
        </p>
      </section>

      <section className="rounded-2xl border border-line bg-surface/70 p-2 shadow-xl shadow-black/30 backdrop-blur">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="issuer"
            value={issuer}
            onChange={(e) => setIssuer(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && check()}
            placeholder="Issuer account — G…"
            spellCheck={false}
            className="flex-1 rounded-xl bg-transparent px-4 py-3 font-mono text-sm text-foreground outline-none placeholder:text-muted/50"
          />
          <button
            onClick={check}
            disabled={state.kind === "loading" || !issuer.trim()}
            className="rounded-xl bg-accent px-6 py-3 text-sm font-semibold text-accent-fg shadow-[0_10px_30px_-12px_rgba(212,175,55,0.9)] transition hover:brightness-110 disabled:opacity-40 disabled:shadow-none"
          >
            {state.kind === "loading" ? "Checking…" : "Check solvency"}
          </button>
        </div>
        {!contractsConfigured() && (
          <p className="px-3 pb-2 pt-1 text-xs text-warning">
            Verifier contract not configured yet — set{" "}
            <code className="font-mono">NEXT_PUBLIC_VERIFIER_CONTRACT_ID</code> after deploy.
          </p>
        )}
      </section>

      <StatusCard state={state} />

      <ul className="grid gap-3 sm:grid-cols-3">
        <Assurance title="Unforgeable" body="A false solvency claim cannot produce a valid proof." />
        <Assurance title="Non-revealing" body="No balance, account, or total is ever disclosed." />
        <Assurance title="Trustless" body="Anyone reads the result directly from the chain." />
      </ul>
    </main>
  );
}

function StatusCard({ state }: { state: State }) {
  if (state.kind === "idle" || state.kind === "loading") {
    return (
      <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line bg-surface/30 text-sm text-muted">
        {state.kind === "loading" ? (
          <>
            <Spinner />
            Reading attestation from chain…
          </>
        ) : (
          "Enter an issuer account to check its solvency"
        )}
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="rounded-2xl border border-negative/40 bg-negative-bg p-6">
        <p className="font-semibold text-negative">Could not read attestation</p>
        <p className="mt-1 break-words text-sm text-negative/80">{state.message}</p>
      </div>
    );
  }

  const { status, issuer } = state;
  if (status.solvent) {
    return (
      <div className="glow-positive overflow-hidden rounded-2xl border border-positive/40 bg-positive-bg">
        <div className="flex items-center gap-4 p-7">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-positive text-positive-fg shadow-[0_0_28px_-2px_rgba(52,211,153,0.7)]">
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" aria-hidden>
              <path
                d="M5 12.5l4 4 10-10.5"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div>
            <p className="font-display text-3xl font-bold tracking-tight text-positive">SOLVENT</p>
            <p className="text-sm text-positive/70">
              Proven fully backed · as of epoch {status.epoch.toString()}
            </p>
          </div>
        </div>
        <div className="border-t border-positive/20 bg-background/30 px-7 py-3">
          <IssuerLine issuer={issuer} />
        </div>
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xl shadow-black/30">
      <div className="flex items-center gap-4 p-7">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted ring-1 ring-line">
          <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" aria-hidden>
            <path d="M6 12h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </span>
        <div>
          <p className="font-display text-3xl font-bold tracking-tight text-foreground">
            UNVERIFIED
          </p>
          <p className="text-sm text-muted">No on-chain solvency attestation for this issuer.</p>
        </div>
      </div>
      <div className="border-t border-line bg-background/40 px-7 py-3">
        <IssuerLine issuer={issuer} />
      </div>
    </div>
  );
}

function IssuerLine({ issuer }: { issuer: string }) {
  return (
    <p className="break-all font-mono text-xs text-muted">
      <span className="text-foreground/35">issuer </span>
      {issuer}
    </p>
  );
}

function Assurance({ title, body }: { title: string; body: string }) {
  return (
    <li className="rounded-xl border border-line bg-surface/50 p-4 transition hover:border-line-gold/50 hover:bg-surface">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">{body}</p>
    </li>
  );
}

function Spinner() {
  return (
    <svg className="h-5 w-5 animate-spin text-accent" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" className="opacity-20" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
