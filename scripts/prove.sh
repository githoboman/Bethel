#!/usr/bin/env bash
# Compile the circuit, execute against Prover.toml, generate a proof, and export the VK.
# Run under Linux/WSL (Noir's nargo + bb are not native-Windows). See README "Toolchain".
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

echo "==> Proving (UltraHonk / BN254)"
bb prove -b ./target/solvency.json -w ./target/witness.gz -o ./target

echo "==> Exporting verifying key"
bb write_vk -b ./target/solvency.json -o ./target

echo
echo "Artifacts in circuits/solvency/target/: solvency.json (circuit), proof, vk"
echo "Next: convert vk -> Soroban VerifyingKey scval and call verifier.init(vk, registry)."
