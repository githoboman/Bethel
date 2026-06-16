# CLAUDE.md — Veritas

> Zero-knowledge **Proof-of-Reserves** for Stellar anchors & issuers.
> An anchor proves **`reserves ≥ liabilities`** (it is fully backed) to anyone on-chain — **without revealing its actual reserve balance, per-account holdings, or customer data.**
>
> Built for **Stellar Hacks: Real-World ZK** (Jun 15 → Jun 29, 2026).
> Stack: **Noir** (off-chain proving, BN254) + **Soroban/Rust** (on-chain verification, Protocol 26 host functions) + single-file HTML verifier dashboard.

---

## 0. Read this first (context for Claude Code)

Solo-founder hackathon build. Ship a working end-to-end demo over a perfect codebase. Guiding rules:

- **Prefer the hackathon's official starter verifier** over hand-rolling pairing math. Check the DoraHacks `RESOURCES` tab for a Noir/Soroban verifier template before writing any BN254 verification by hand. If one exists, build on it. This is the single biggest time-saver.
- **BN254, not BLS12-381.** Noir's default Barretenberg backend proves on BN254. Protocol 26 (Yardstick, mainnet May 6 2026) added native BN254 host functions to Soroban — the cheap, supported path. Do **not** attempt the BLS12-381 Noir backend (Interstellar); it is research-stage and will burn the timeline.
- **Poseidon for all in-circuit hashing.** Cheap in-circuit, supported on Soroban.
- **Pin Noir (`noirup`) + stellar-cli versions on Day 1** and record them in the README. Prover and on-chain verifier MUST be built against the same Barretenberg version, or proofs that pass locally fail on-chain.
- The dashboard is a **Next.js 15 app** (App Router + TypeScript + Tailwind) in `client/`. In-browser proving via `@noir-lang/noir_js` + `@aztec/bb.js` (WASM) so reserve numbers never leave the page.
- Every contract file starts with `#![no_std]`. Rust std is too big for the 128 KiB Soroban contract limit.

---

## 1. The problem (why this wins)

Stellar's ecosystem runs on **anchors** — entities that issue tokens (USDC, fiat-backed stablecoins, tokenized assets) and are supposed to hold 1:1 reserves backing them. Today users have to *trust* that the backing exists. Centralized failures (FTX, etc.) happen precisely because reserves are opaque.

**Veritas** lets an anchor cryptographically prove it is fully backed — `sum(reserves) ≥ sum(liabilities)` — while keeping the actual numbers, account list, and customer balances private. The proof is verified on-chain by a Soroban contract, so any wallet, app, or regulator can check "this issuer is solvent" with a single call, trustlessly.

### Why this is a strong submission
- **ZK does real, load-bearing work**: the solvency claim is *unforgeable* and *non-revealing* — you cannot fake it and you cannot extract the balances from it.
- **Real-world, on-theme**: institutional / compliance use case on a payments-native chain. Exactly what the hackathon asks for ("identity & compliance proofs," "verifiable computation").
- **Stellar-specific & unbuilt**: prediction markets and plain confidential transfers already exist on Stellar; auditable-yet-private proof-of-reserves for anchors does not.
- **Legible 2-min demo**: show "Issuer is SOLVENT ✓" go green on-chain while the reserve figure never appears anywhere.

---

## 2. What exactly is proven

The anchor holds a set of reserve UTXOs/accounts with balances `r_1..r_n` and owes a set of liabilities `l_1..l_m` (issued token supply / customer claims).

**The ZK statement (Merkle-Sum / proof-of-solvency pattern):**

> "I know a set of reserve balances committed under `reserves_root`, and a set of liabilities committed under `liabilities_root`, such that `sum(reserves) − sum(liabilities) ≥ 0`, every balance is non-negative, and these roots are the ones I published — without revealing any individual balance or the totals."

- **Private inputs:** all reserve balances `r_i`, all liability balances `l_j`, their Merkle paths, blinding factors.
- **Public inputs:** `reserves_root`, `liabilities_root`, `timestamp`/`epoch`, `issuer_id`.
- **Circuit asserts:**
  1. Each committed reserve leaf `= poseidon(r_i, blind_i)` is under `reserves_root` (Merkle membership).
  2. Each committed liability leaf `= poseidon(l_j, blind_j)` is under `liabilities_root`.
  3. Every `r_i ≥ 0` and every `l_j ≥ 0` (range checks — prevents faking solvency with negative entries; this is the classic Merkle-sum attack to defend against).
  4. `sum(r_i) − sum(l_j) ≥ 0` (the solvency inequality).
  5. The roots equal the public inputs (binds the proof to published, auditable commitments).

> **Note on liabilities:** for the hackathon demo, derive `liabilities_root` from the on-chain issued supply of the anchor's asset (provably the real liability), and keep the *reserve* side private. That gives the cleanest "private reserves vs. public, verifiable liabilities" story. A v2 can make liabilities private too (full Merkle-sum proof-of-liabilities like the exchange PoR pattern).

---

## 3. Architecture

```
Anchor   → builds Merkle-sum tree of reserve commitments → publishes reserves_root → registry
Anchor   → off-chain: Noir prover generates solvency proof (sum(r) − sum(l) ≥ 0)
Anchor   → calls verifier.submit_proof(proof, [reserves_root, liabilities_root, epoch, issuer_id])
Verifier → BN254 pairing check + roots match registry + epoch fresh → stores SolvencyAttestation
Anyone   → reads is_solvent(issuer_id) → true/false + epoch, with zero balance disclosure
```

### Three layers

**A. Off-chain circuit (Noir)** — `circuits/solvency/src/main.nr`
Implements the statement in §2: Merkle membership for reserves + liabilities, per-leaf range checks, and the summed inequality. Start with fixed tree depth 8 (256 leaves per side) for the demo.

**B. On-chain contracts (Soroban / Rust, `#![no_std]`)** — two contracts:

- **`registry`**: anchors publish/update their `reserves_root` (and `liabilities_root` if private).
  - State: `Map<issuer_id, RootSet { reserves_root, liabilities_root, epoch }>`.
  - `publish_roots(issuer, reserves_root, liabilities_root, epoch)` — auth'd to the issuer. Emits `RootsPublished`.
  - `get_roots(issuer) -> RootSet`.
- **`verifier`**: verifies the solvency proof and records the attestation.
  - State: verifying key (init once, guarded), `Map<issuer_id, SolvencyAttestation { epoch, verified_at }>`.
  - `submit_proof(proof, public_inputs)`:
    1. BN254 pairing check via Protocol 26 host functions.
    2. assert `reserves_root` / `liabilities_root` match the issuer's published roots in `registry`.
    3. assert `epoch` is newer than the last attestation (freshness / anti-replay).
    4. on success, store `SolvencyAttestation` and emit `SolvencyVerified { issuer, epoch }`.
  - `is_solvent(issuer) -> (bool, epoch)` — public read; the thing any dApp/wallet calls.

**C. Verifier dashboard (Next.js 15, App Router + TS + Tailwind)** — `client/`
- **Anchor mode** (`/anchor`): input reserve balances (local only), build the Merkle-sum tree, publish roots via `registry`, run the Noir prover in-browser (`@noir-lang/noir_js` + `@aztec/bb.js` WASM), submit `submit_proof`. Reserve numbers never leave the page.
- **Public/verifier mode** (`/`): enter an `issuer_id`, call `is_solvent`, render a big green **SOLVENT ✓ (as of epoch N)** or red **UNVERIFIED**. This is the demo money-shot.
- Wallet: Freighter connect + sign, Stellar JS SDK for contract calls.
- Proving is isolated behind `lib/prover.ts` — stubbed until the circuit compiles (post-WSL), then swap in real bb.js with no UI change.

---

## 4. Repository layout

```
veritas/
├── CLAUDE.md                  # this file
├── README.md                  # public-facing (write last, for judges)
├── circuits/
│   └── solvency/
│       ├── Nargo.toml
│       ├── src/main.nr        # Merkle-sum solvency circuit
│       └── Prover.toml        # test inputs
├── contracts/
│   ├── registry/
│   │   ├── Cargo.toml
│   │   └── src/lib.rs
│   └── verifier/
│       ├── Cargo.toml
│       └── src/lib.rs
├── client/                    # Next.js 15 app (App Router + TS + Tailwind)
│   ├── app/                   #   / (public verifier) + /anchor (anchor mode)
│   ├── lib/                   #   prover.ts (bb.js, stubbed), stellar.ts, tree.ts
│   └── package.json
├── scripts/
│   ├── build-tree.mjs         # build Merkle-sum tree, emit roots + witness (Prover.toml)
│   ├── prove.sh               # nargo execute + bb prove + export VK wrapper
│   └── deploy-testnet.sh      # build + deploy both contracts
└── test-vectors/
    └── solvent.json           # known-good (solvent) + insolvent inputs/outputs
```

---

## 5. Build order (do them in order; front-load the risky parts)

### Phase 1 — Circuit (Days 1–3) ⚠️ highest risk
- [ ] Scaffold `circuits/solvency` with `nargo new`.
- [ ] Poseidon commitment + Merkle membership for the reserve side (fixed depth 8).
- [ ] Add the liability side (start: liabilities = public issued supply, single value or small tree).
- [ ] Add per-leaf **range checks** (`r_i ≥ 0`, `l_j ≥ 0`) — do not skip; this closes the negative-balance solvency forgery.
- [ ] Add the summed inequality `sum(r) − sum(l) ≥ 0`.
- [ ] Get `nargo execute` / `nargo prove` / `nargo verify` passing locally.
- [ ] Save BOTH a solvent (passes) and an insolvent (fails) test vector to `test-vectors/`.
**Exit criterion:** solvent witness verifies; insolvent witness and a negative-balance forgery both fail.

### Phase 2 — Verifier contract (Days 4–7) ⚠️ encoding risk
- [ ] **First: check DoraHacks RESOURCES for an official Noir→Soroban verifier template.** Adopt it if present.
- [ ] Wire Barretenberg's exported verifier to Protocol 26 BN254 host functions.
- [ ] Pin down field encoding, proof serialization byte order, and **public-input ordering** (most common bug: "valid locally, fails on-chain").
- [ ] Unit-test `submit_proof` against the Phase 1 vectors on local network.
- [ ] Deploy to testnet; verify the solvent proof on-chain, confirm the insolvent one reverts.
**Exit criterion:** solvent proof verifies on testnet; tampered/insolvent proof reverts.

### Phase 3 — Registry + attestation logic (Days 8–10)
- [ ] `registry`: `publish_roots` (issuer-auth'd) + `get_roots` + event.
- [ ] `verifier`: cross-check roots against registry, enforce epoch freshness, store `SolvencyAttestation`, emit event.
- [ ] `is_solvent(issuer)` public read.
- [ ] Test stale-epoch rejection (re-submitting old epoch → revert) and root-mismatch rejection.

### Phase 4 — Dashboard (Days 11–13)
- [ ] `index.html` anchor mode: enter balances locally → build tree → publish roots → in-browser proof → submit.
- [ ] Public mode: `issuer_id` → `is_solvent` → big green/red status card with epoch + timestamp.
- [ ] Full end-to-end on testnet: publish → prove → verify → public check shows SOLVENT.
- [ ] Failure UX: insolvent attempt shows the proof simply *cannot be generated* (powerful — you literally can't prove a false statement).

### Phase 5 — Ship (Day 14)
- [ ] Record 2-min demo: emphasize the reserve number NEVER appears while "SOLVENT ✓" verifies on-chain; then show that an insolvent anchor cannot produce a proof at all.
- [ ] Write `README.md`: problem (trust in anchor backing), architecture diagram, run steps, what ZK does here, threat model (negative-balance defense, freshness).
- [ ] Clean repo, MIT license, push public. Submit BUIDL on DoraHacks.

---

## 6. Toolchain / commands

```bash
# Noir
noirup
nargo --version            # RECORD this version in README

# circuit
cd circuits/solvency
nargo execute              # run with Prover.toml inputs
nargo prove
nargo verify

# Soroban
stellar --version          # RECORD this version in README
cargo build --target wasm32-unknown-unknown --release
stellar contract deploy --wasm <path>.wasm --network testnet

# dashboard (no build step)
cd client && python3 -m http.server 8080
```

Accounts: a funded **testnet** anchor account + a public reader. Friendbot-fund. Never commit secret keys — local `.env`, gitignored.

---

## 7. Hard constraints / gotchas

- **Public-input ordering between Noir and the on-chain verifier must match exactly.** First suspect when a proof passes locally but fails on-chain.
- **Range checks are not optional.** Without `r_i ≥ 0` / `l_j ≥ 0`, an anchor can forge solvency with a negative liability/reserve. This is *the* known proof-of-reserves attack — defending it is a talking point for the README.
- **Never reveal totals as public inputs.** Only roots, epoch, and issuer_id are public. If `sum(reserves)` leaks into public inputs, the privacy claim is void.
- **Fixed Merkle depth (8).** Don't build a dynamic-depth circuit for the demo.
- **Epoch freshness.** Without it, an anchor replays an old solvent proof after becoming insolvent. Enforce strictly-increasing epoch in `verifier`.
- **`#![no_std]` everywhere in contracts.** Guard the verifying-key init so it can't be swapped.
- **Test the negative cases explicitly** — insolvent, stale epoch, wrong root, forged negative balance. Judges and README both want these shown.

---

## 8. Stretch goals (only if Phase 1–5 are green)

- **Private liabilities too:** full Merkle-sum proof-of-liabilities (each customer can later verify their balance is included), matching the exchange PoR standard.
- **Multi-asset reserves:** prove solvency across several reserve assets with an oracle price input.
- **Auditor view-key:** selective disclosure letting a regulator see totals while the public sees only the boolean.
- **Scheduled attestations:** a cron/relayer that re-proves each epoch automatically, so `is_solvent` is always fresh.

---

## 9. Definition of done

A reviewer can: clone the repo, fund a testnet anchor, enter reserve balances that never leave the browser, publish roots, generate a solvency proof, submit it to Soroban testnet, then independently call `is_solvent(issuer)` and watch it return **SOLVENT ✓** — all without ever seeing the reserve figure — and confirm that an insolvent anchor cannot produce a passing proof. README walks them through it in under 15 minutes; the demo video shows it in under 2.
