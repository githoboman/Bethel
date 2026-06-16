#![no_std]
//! Veritas — Registry contract.
//!
//! Anchors publish the Merkle-sum commitment roots they will later prove against.
//! Storing the roots here (auth'd to the issuer) is what binds a solvency proof to a
//! *published, auditable* commitment: the verifier contract cross-checks the roots in a
//! submitted proof against whatever the issuer published here. See CLAUDE.md §3B.
//!
//! Roots are 32-byte field elements (a BN254 Poseidon hash output). They are opaque to
//! this contract — it never sees a balance, only commitments.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, Address, BytesN, Env, Symbol,
};

/// The published commitment set for one issuer at one epoch.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RootSet {
    /// Root of the Merkle-sum tree over reserve commitments (private side).
    pub reserves_root: BytesN<32>,
    /// Root of the liability commitments. For the demo this is derived from the
    /// anchor's on-chain issued supply (a public, verifiable liability), but it is
    /// stored as a root so a v2 can make liabilities private without a schema change.
    pub liabilities_root: BytesN<32>,
    /// Monotonic epoch counter. Strictly increasing per issuer; the verifier uses it
    /// for freshness / anti-replay.
    pub epoch: u64,
    /// Ledger timestamp the roots were published at (for display / auditing).
    pub published_at: u64,
}

#[contracttype]
enum DataKey {
    /// issuer Address -> RootSet
    Roots(Address),
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// New epoch must be strictly greater than the issuer's last published epoch.
    EpochNotIncreasing = 1,
    /// No roots have ever been published for this issuer.
    NoRoots = 2,
}

#[contract]
pub struct Registry;

#[contractimpl]
impl Registry {
    /// Publish (or update) an issuer's commitment roots for a new epoch.
    ///
    /// Requires the issuer's authorization. The epoch must be strictly greater than the
    /// last one published by this issuer — this prevents an issuer from quietly rolling
    /// the registry back to an older root to re-validate a stale proof.
    pub fn publish_roots(
        env: Env,
        issuer: Address,
        reserves_root: BytesN<32>,
        liabilities_root: BytesN<32>,
        epoch: u64,
    ) -> Result<(), Error> {
        // Only the issuer themselves may publish their roots.
        issuer.require_auth();

        let key = DataKey::Roots(issuer.clone());
        if let Some(prev) = env
            .storage()
            .persistent()
            .get::<DataKey, RootSet>(&key)
        {
            if epoch <= prev.epoch {
                return Err(Error::EpochNotIncreasing);
            }
        }

        let root_set = RootSet {
            reserves_root: reserves_root.clone(),
            liabilities_root: liabilities_root.clone(),
            epoch,
            published_at: env.ledger().timestamp(),
        };

        env.storage().persistent().set(&key, &root_set);

        // Event: (topic = "roots_pub", issuer) -> (reserves_root, liabilities_root, epoch)
        env.events().publish(
            (Symbol::new(&env, "roots_pub"), issuer),
            (reserves_root, liabilities_root, epoch),
        );

        Ok(())
    }

    /// Read an issuer's currently published root set. Errors if the issuer is unknown.
    pub fn get_roots(env: Env, issuer: Address) -> Result<RootSet, Error> {
        env.storage()
            .persistent()
            .get::<DataKey, RootSet>(&DataKey::Roots(issuer))
            .ok_or(Error::NoRoots)
    }

    /// Convenience read: has this issuer ever published roots?
    pub fn has_roots(env: Env, issuer: Address) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Roots(issuer))
    }
}

mod test;
