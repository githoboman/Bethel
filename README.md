# Veritas — Zero-Knowledge Proof-of-Reserves for Stellar

> An anchor proves **`reserves ≥ liabilities`** (it is fully backed) to anyone on-chain —
> **without revealing its reserve balance, per-account holdings, or customer data.**

Built for **Stellar Hacks: Real-World ZK** (Jun 2026).
Stack: **Noir** (off-chain proving, BN254) · **Soroban / Rust** (on-chain verification,
Protocol 26 BN254 host functions) · **Next.js** verifier dashboard.

---

## The problem

Stellar runs on **anchors** — entities that issue tokens (USDC, fiat stablecoins, tokenized
assets) and are supposed to hold 1:1 reserves backing them. Today users have to *trust* that
the backing exists. Opaque reserves are exactly how centralized failures (FTX, etc.) happen.

**Veritas** lets an anchor cryptographically prove it is fully backed —
`sum(reserves) ≥ sum(liabilities)` — while keeping the actual numbers, account list, and
customer balances private. The proof is verified **on-chain** by a Soroban contract, so any
wallet, app, or regulator can check "this issuer is solvent" with a single trustless call.

## What is proven

> "I know reserve balances committed under `reserves_root` and liability balances committed
> under `liabilities_root`, every balance is non-negative, and `sum(reserves) −
> sum(liabilities) ≥ 0` — without revealing any individual balance or the totals."

- **Private inputs:** all reserve/liability balances and their blinding factors.
- **Public inputs (locked order):** `reserves_root`, `liabilities_root`, `epoch`, `issuer_id`.
- **The circuit asserts:** each leaf is `poseidon(balance, blind)` under the published root;
  every balance is in `[0, 2^64)` (range check); `sum(reserves) − sum(liabilities) ≥ 0`; and
  the roots equal the public inputs.

## Architecture

```
Anchor   → builds Merkle-sum tree of reserve commitments → publishes reserves_root → registry
Anchor   → off-chain: Noir prover generates solvency proof (sum(r) − sum(l) ≥ 0)
Anchor   → calls verifier.submit_proof(proof, reserves_root, liabilities_root, epoch)
Verifier → BN254 pairing check + roots match registry + epoch fresh → stores SolvencyAttestation
Anyone   → reads is_solvent(issuer) → (true/false, epoch), with zero balance disclosure
```

| Layer | Path | What it does |
|---|---|---|
| Circuit (Noir) | `circuits/solvency/src/main.nr` | Merkle-sum solvency proof on BN254 |
| Registry (Soroban) | `contracts/registry` | Issuers publish/update commitment roots (issuer-auth'd) |
| Verifier (Soroban) | `contracts/verifier` | Groth16 pairing check + root cross-check + epoch freshness + attestation |
| Dashboard (Next.js) | `client/` | Public verifier (`/`) + anchor mode (`/anchor`); in-browser proving |
| Tree builder (Node) | `scripts/build-tree.mjs` | Balances → roots + witness (`Prover.toml`) |

## Why ZK does load-bearing work here

- The solvency claim is **unforgeable** (you cannot fake a passing proof) and **non-revealing**
  (you cannot extract balances from it).
- **Negative-balance defense:** without the per-leaf range check, an anchor could fake solvency
  with a negative entry — *the* classic proof-of-reserves attack. The circuit forbids it.
- **Freshness / anti-replay:** epochs are strictly increasing, so an insolvent anchor cannot
  replay an old solvent proof. Enforced in both `registry` and `verifier`.
- **Totals never leak:** only roots, epoch, and issuer id are public — never any sum.

## Toolchain (pinned)

| Tool | Version | Notes |
|---|---|---|
| stellar-cli | 25.2.0 | `stellar --version` |
| soroban-sdk | 25.2.0 | native **BN254** + Poseidon host functions (Protocol 26) |
| Noir / nargo | ≥1.0.0-beta | Linux/macOS or **WSL** (no native Windows) |
| Barretenberg `bb` | matches `@aztec/bb.js` 4.x | prover & on-chain VK must share this version |
| Node | 24 | tree builder + Next.js |

> **Windows note:** `nargo`/`bb` do not install natively on Windows — use WSL or Linux/macOS.
> The contracts, tree builder, and dashboard all run natively on Windows.

## Run it

```bash
# 1. Contracts — build + test (Rust)
cargo test
cargo build --target wasm32-unknown-unknown --release

# 2. Tree builder + Poseidon self-test (Node)
npm install
npm run self-test
node scripts/build-tree.mjs --reserves 1000,500 --liabilities 1200 --epoch 1 --issuer <G..>

# 3. Circuit (Linux/WSL)
./scripts/prove.sh        # nargo test + execute + compile + bb prove + export VK

# 4. Deploy to testnet
ANCHOR=<identity> ./scripts/deploy-testnet.sh
# then init verifier with the exported VK + registry id

# 5. Dashboard
cd client
cp .env.example .env.local   # fill NEXT_PUBLIC_*_CONTRACT_ID from the deploy output
npm run dev                  # http://localhost:3000
```

## Threat model (defended)

| Attack | Defense |
|---|---|
| Forge solvency with a **negative balance** | per-leaf `[0, 2^64)` range check in-circuit |
| **Replay** an old solvent proof after going insolvent | strictly-increasing `epoch` in registry + verifier |
| Submit a proof against **roots the anchor never published** | verifier cross-checks roots vs. registry |
| Swap the **verifying key** to accept fake proofs | VK frozen at `init` (one-shot guard) |
| **Leak** the reserve total | totals are never public inputs; only roots/epoch/issuer id |

## Build status

- ✅ **Registry + Verifier contracts** — implemented, unit-tested (10 tests), build to WASM
  (registry 13 KB, verifier 29 KB — well under the 128 KiB limit).
- ✅ **Tree builder** — produces roots + `Prover.toml`; Poseidon known-answer self-test.
- ✅ **Next.js dashboard** — both routes build clean; wallet + contract calls wired.
- ✅ **Noir circuit** — written (Merkle-sum + range checks + inequality), with KAT-locked
  Poseidon and solvent/insolvent/forgery tests. Hashes via the pinned `noir-lang/poseidon`
  library (the ex-stdlib impl) so it can't drift from the off-chain circomlib Poseidon.
- ✅ **Poseidon cross-impl match — verified** (`npm run verify-poseidon`). The off-chain
  `poseidon-lite` hash is byte-identical to Noir's `poseidon::bn254::hash_2`, checked against
  Noir's *own* committed test vector (`hash_2([1,2]) == 0x115cc0f5…417189a`, from
  `noir-lang/poseidon` v0.3.0 `src/tests.nr`). This closes the "roots won't agree on-chain"
  risk **without** needing a Noir install.
- ⏳ **Circuit compile + on-chain VK** — pending a Linux/WSL prove run; the in-browser prover
  is stubbed (`client/lib/prover.ts`) behind a stable interface until then. On that machine,
  `nargo test` re-confirms `poseidon_match` in-circuit; then `./scripts/prove.sh` exports the VK.

## License

MIT.
