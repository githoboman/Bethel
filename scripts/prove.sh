#!/usr/bin/env bash
# Compile the circuit, execute against Prover.toml, generate an UltraHonk proof, and export
# the VK — in the exact format the on-chain verifier (rs-soroban-ultrahonk) expects.
# Run under Linux/WSL (Noir's nargo + bb are not native-Windows). See README "Toolchain".
#
# PINNED (must match the vendored verifier engine, or on-chain verification fails):
#   Noir 1.0.0-beta.9   (noirup --version 1.0.0-beta.9)
#   Barretenberg 0.87.0 (bbup --version 0.87.0)
#
# The Stellar UltraHonk verifier expects a keccak Fiat–Shamir transcript, so proof + VK are
# generated with `--oracle_hash keccak` (NOT the default poseidon2). This is the #1 reason a
# proof verifies locally but reverts on-chain.
#
# Usage:
#   1) node scripts/build-tree.mjs --reserves 1000,500 --liabilities 1200 --epoch 1 --issuer <G..>
#   2) ./scripts/prove.sh
set -euo pipefail

cd "$(dirname "$0")/../circuits/solvency"

echo "==> nargo --version"; nargo --version
echo "==> bb --version";    bb --version

echo "==> Running circuit tests (locks JS<->Noir Poseidon match + solvency logic)"
nargo test

echo "==> Executing circuit against Prover.toml (generates witness)"
nargo execute witness

echo "==> Compiling circuit"
nargo compile

echo "==> Proving (UltraHonk / BN254, keccak transcript for Stellar)"
bb prove \
  --scheme ultra_honk \
  --oracle_hash keccak \
  -b ./target/solvency.json \
  -w ./target/solvency.gz \
  -o ./target

echo "==> Exporting verifying key (must match the proof's scheme + oracle hash)"
bb write_vk \
  --scheme ultra_honk \
  --oracle_hash keccak \
  -b ./target/solvency.json \
  -o ./target

echo
echo "Artifacts in circuits/solvency/target/: solvency.json (circuit), proof, vk, public_inputs"
echo "Next: init the verifier with the raw VK bytes + registry id:"
echo "  stellar contract invoke --id <VERIFIER_ID> -- init --vk_bytes <vk-file> --registry <REGISTRY_ID>"
