// Network + contract configuration. Filled in after deploy (scripts/deploy-testnet.sh).
// Public env vars (NEXT_PUBLIC_*) are inlined into the browser bundle at build time.

export const NETWORK = {
  passphrase:
    process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org",
  networkLabel: process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "testnet",
};

export const CONTRACTS = {
  registry: process.env.NEXT_PUBLIC_REGISTRY_CONTRACT_ID ?? "",
  verifier: process.env.NEXT_PUBLIC_VERIFIER_CONTRACT_ID ?? "",
};

export function contractsConfigured(): boolean {
  return CONTRACTS.registry.length > 0 && CONTRACTS.verifier.length > 0;
}
