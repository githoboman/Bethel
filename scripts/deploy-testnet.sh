#!/usr/bin/env bash
# Build + deploy registry and verifier to Stellar testnet, then init the verifier.
#
# Prereqs:
#   - stellar-cli (pinned in CLAUDE.md), a funded testnet identity
#   - a VK exported from the circuit (circuits/solvency/target/vk) once Noir is wired
#   - $ANCHOR_SECRET / identity configured; see .env.example
#
# Usage: ANCHOR=<identity-name> ./scripts/deploy-testnet.sh
set -euo pipefail

NETWORK="${STELLAR_NETWORK:-testnet}"
ANCHOR="${ANCHOR:-anchor}"   # stellar keys identity name

echo "==> Building contracts (wasm32-unknown-unknown, release)"
cargo build --target wasm32-unknown-unknown --release

REG_WASM="target/wasm32-unknown-unknown/release/registry.wasm"
VER_WASM="target/wasm32-unknown-unknown/release/verifier.wasm"

echo "==> Optimizing wasm"
stellar contract optimize --wasm "$REG_WASM" || true
stellar contract optimize --wasm "$VER_WASM" || true
REG_WASM="${REG_WASM%.wasm}.optimized.wasm"; [ -f "$REG_WASM" ] || REG_WASM="target/wasm32-unknown-unknown/release/registry.wasm"
VER_WASM="${VER_WASM%.wasm}.optimized.wasm"; [ -f "$VER_WASM" ] || VER_WASM="target/wasm32-unknown-unknown/release/verifier.wasm"

echo "==> Deploying registry"
REGISTRY_ID=$(stellar contract deploy --wasm "$REG_WASM" --source "$ANCHOR" --network "$NETWORK")
echo "    registry: $REGISTRY_ID"

echo "==> Deploying verifier"
VERIFIER_ID=$(stellar contract deploy --wasm "$VER_WASM" --source "$ANCHOR" --network "$NETWORK")
echo "    verifier: $VERIFIER_ID"

echo "==> NOTE: init the verifier with the exported VK + registry id once the VK exists:"
echo "    stellar contract invoke --id $VERIFIER_ID --source $ANCHOR --network $NETWORK \\"
echo "      -- init --vk <vk-json/scval> --registry $REGISTRY_ID"

echo
echo "Add these to client/.env.local and .env:"
echo "NEXT_PUBLIC_REGISTRY_CONTRACT_ID=$REGISTRY_ID"
echo "NEXT_PUBLIC_VERIFIER_CONTRACT_ID=$VERIFIER_ID"
