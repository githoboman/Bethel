// Derive the circuit's `issuer_id` public input from a Stellar address.
//
// This MUST produce the same field element as the verifier contract's `issuer_field_id`
// (keccak256 of the address XDR, with the top byte zeroed so it is < the BN254 scalar
// modulus). Getting the XDR framing byte-for-byte identical to the contract's
// `Address::to_xdr` is a known interop hazard — VALIDATE this against a deployed contract
// (call a debug view, or compare against a logged value) before trusting a real proof.
//
// Until validated end-to-end, `deriveIssuerId` is the single place to fix if ids disagree.

import { keccak_256 } from "@noble/hashes/sha3";
import { Address } from "@stellar/stellar-sdk";
import { mod } from "./field";

function bytesToBigIntBE(b: Uint8Array): bigint {
  let x = 0n;
  for (const byte of b) x = (x << 8n) | BigInt(byte);
  return x;
}

/**
 * issuer_id = keccak256( XDR(ScAddress) ) with the top byte zeroed.
 *
 * Contract side (Rust): `issuer.clone().to_xdr(env)` then keccak256, `arr[0] = 0`.
 * SDK side: `Address(g).toScAddress().toXDR()` is the closest analog to `ScAddress` XDR.
 */
export function deriveIssuerId(stellarAddress: string): bigint {
  const scAddr = new Address(stellarAddress).toScAddress();
  const xdrBytes = new Uint8Array(scAddr.toXDR()); // Buffer -> Uint8Array
  const h = keccak_256(xdrBytes);
  const masked = new Uint8Array(h);
  masked[0] = 0; // guarantee < 2^248 < r
  return mod(bytesToBigIntBE(masked));
}
