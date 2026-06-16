#![cfg(test)]

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    Address, BytesN, Env,
};

fn setup() -> (Env, RegistryClient<'static>, Address) {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(Registry, ());
    let client = RegistryClient::new(&env, &contract_id);
    let issuer = Address::generate(&env);
    (env, client, issuer)
}

fn root(env: &Env, b: u8) -> BytesN<32> {
    BytesN::from_array(env, &[b; 32])
}

#[test]
fn publish_and_get() {
    let (env, client, issuer) = setup();
    env.ledger().set_timestamp(1_000);

    client.publish_roots(&issuer, &root(&env, 0xAA), &root(&env, 0xBB), &1);

    let rs = client.get_roots(&issuer);
    assert_eq!(rs.reserves_root, root(&env, 0xAA));
    assert_eq!(rs.liabilities_root, root(&env, 0xBB));
    assert_eq!(rs.epoch, 1);
    assert_eq!(rs.published_at, 1_000);
    assert!(client.has_roots(&issuer));
}

#[test]
fn epoch_must_increase() {
    let (env, client, issuer) = setup();
    client.publish_roots(&issuer, &root(&env, 1), &root(&env, 2), &5);

    // re-publishing the same or older epoch must fail
    let same = client.try_publish_roots(&issuer, &root(&env, 1), &root(&env, 2), &5);
    assert_eq!(same, Err(Ok(Error::EpochNotIncreasing)));

    let older = client.try_publish_roots(&issuer, &root(&env, 1), &root(&env, 2), &4);
    assert_eq!(older, Err(Ok(Error::EpochNotIncreasing)));

    // a newer epoch succeeds and overwrites
    client.publish_roots(&issuer, &root(&env, 9), &root(&env, 8), &6);
    assert_eq!(client.get_roots(&issuer).epoch, 6);
    assert_eq!(client.get_roots(&issuer).reserves_root, root(&env, 9));
}

#[test]
fn unknown_issuer_errors() {
    let (_env, client, issuer) = setup();
    assert!(!client.has_roots(&issuer));
    let res = client.try_get_roots(&issuer);
    assert_eq!(res, Err(Ok(Error::NoRoots)));
}

#[test]
fn publish_requires_issuer_auth() {
    // The call must require the issuer's auth.
    let env = Env::default();
    let contract_id = env.register(Registry, ());
    let client = RegistryClient::new(&env, &contract_id);
    let issuer = Address::generate(&env);

    env.mock_all_auths();
    client.publish_roots(&issuer, &root(&env, 1), &root(&env, 2), &1);

    // Assert an auth was recorded for the issuer on publish_roots.
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, issuer);
}
