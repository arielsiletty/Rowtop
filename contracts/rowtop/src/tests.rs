use soroban_sdk::{
    Env, Vec, contract, contractimpl, symbol_short,
    testutils::{EnvTestConfig, Ledger as _},
    vec,
};

use crate::oracle::{Asset, OracleClient, PriceData, PriceFeed};

#[contract]
struct MockOracle;

#[contractimpl]
impl PriceFeed for MockOracle {
    fn assets(env: Env) -> Vec<Asset> {
        vec![&env, Asset::Other(symbol_short!("XAU"))]
    }

    fn decimals(env: Env) -> u32 {
        env.storage()
            .instance()
            .get(&symbol_short!("decimals"))
            .unwrap()
    }

    fn lastprice(env: Env, asset: Asset) -> Option<PriceData> {
        if asset != Asset::Other(symbol_short!("XAU")) {
            return None;
        }
        env.storage().instance().get(&symbol_short!("quote"))
    }
}

#[test]
fn sep40_fixture_serves_deterministic_quotes() {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    let oracle_id = env.register(MockOracle, ());
    let oracle = OracleClient::new(&env, &oracle_id);
    let xau = Asset::Other(symbol_short!("XAU"));
    let ledger_time = 10_000_u64;
    let raw_price = 400_000_000_000_000_000_i128;
    let scenarios = [
        ("valid", Some((raw_price, ledger_time))),
        ("missing", None),
        ("zero", Some((0, ledger_time))),
        ("negative", Some((-raw_price, ledger_time))),
        ("stale", Some((raw_price, ledger_time - 901))),
        ("future", Some((raw_price, ledger_time + 1))),
    ];

    env.ledger().set_timestamp(ledger_time);
    env.as_contract(&oracle_id, || {
        env.storage()
            .instance()
            .set(&symbol_short!("decimals"), &14_u32);
    });
    assert_eq!(oracle.assets(), vec![&env, xau.clone()]);
    assert_eq!(oracle.decimals(), 14);
    assert_eq!(oracle.lastprice(&Asset::Other(symbol_short!("BTC"))), None);

    for (scenario, quote) in scenarios {
        let expected = quote.map(|(price, timestamp)| PriceData { price, timestamp });
        env.as_contract(&oracle_id, || {
            let storage = env.storage().instance();
            let key = symbol_short!("quote");
            if let Some(price) = &expected {
                storage.set(&key, price);
            } else {
                storage.remove(&key);
            }
        });
        assert_eq!(oracle.lastprice(&xau), expected, "{scenario}");
    }
}
