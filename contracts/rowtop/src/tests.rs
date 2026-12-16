extern crate std;

use soroban_sdk::{
    Address, Env, IntoVal, Symbol, Vec, contract, contractimpl, symbol_short,
    testutils::{Address as _, EnvTestConfig, Ledger as _},
    token, vec,
};

use crate::{
    Error, Rowtop, RowtopArgs, RowtopClient,
    oracle::{self, Asset, OracleClient, PriceData, PriceFeed},
    pricing::PriceSnapshot,
};

mod closure;
mod funding;
mod loans;
mod repayment;

const LEDGER_TIME: u64 = 10_000;
const RAW_PRICE: i128 = 400_000_000_000_000_000;
const PRINCIPAL: i128 = 5_000_000;
const FUND_AMOUNT: i128 = 6_430_149_314;

struct LoanFixture {
    env: Env,
    oracle: Address,
    token: Address,
    rowtop: Address,
    lender: Address,
    borrower: Address,
    id: u64,
}

impl LoanFixture {
    fn new() -> Self {
        let (env, oracle, token) = setup();
        let rowtop = env.register(Rowtop, RowtopArgs::__constructor(&oracle, &token, &None));
        let lender = Address::generate(&env);
        let borrower = Address::generate(&env);
        set_price(&env, &oracle, Some(&price_data(RAW_PRICE)));
        let id = RowtopClient::new(&env, &rowtop).mock_all_auths().propose(
            &lender,
            &borrower,
            &PRINCIPAL,
            &(LEDGER_TIME + 1),
        );
        Self {
            env,
            oracle,
            token,
            rowtop,
            lender,
            borrower,
            id,
        }
    }

    fn client(&self) -> RowtopClient<'_> {
        RowtopClient::new(&self.env, &self.rowtop)
    }

    fn mint(&self, to: &Address, amount: i128) {
        token::StellarAssetClient::new(&self.env, &self.token)
            .mock_all_auths()
            .mint(to, &amount);
    }

    fn fund(&self) {
        let client = self.client();
        client.mock_all_auths().accept(&self.id);
        self.mint(&self.lender, FUND_AMOUNT);
        client.mock_all_auths().fund(&self.id, &FUND_AMOUNT);
    }
}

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
    let env = test_env();
    let oracle_id = env.register(MockOracle, ());
    let oracle = OracleClient::new(&env, &oracle_id);
    let xau = Asset::Other(symbol_short!("XAU"));
    let scenarios = [
        ("valid", Some((RAW_PRICE, LEDGER_TIME))),
        ("missing", None),
        ("zero", Some((0, LEDGER_TIME))),
        ("negative", Some((-RAW_PRICE, LEDGER_TIME))),
        ("stale", Some((RAW_PRICE, LEDGER_TIME - 901))),
        ("future", Some((RAW_PRICE, LEDGER_TIME + 1))),
    ];

    set_decimals(&env, &oracle_id, 14);
    assert_eq!(oracle.assets(), vec![&env, xau.clone()]);
    assert_eq!(oracle.decimals(), 14);
    assert_eq!(oracle.lastprice(&Asset::Other(symbol_short!("BTC"))), None);

    for (scenario, quote) in scenarios {
        let expected = quote.map(|(price, timestamp)| PriceData { price, timestamp });
        set_price(&env, &oracle_id, expected.as_ref());
        assert_eq!(oracle.lastprice(&xau), expected, "{scenario}");
    }
}

#[test]
fn quote_checks_default_and_configured_age_limits() {
    let (env, oracle, token) = setup();
    let rowtop = env.register(Rowtop, RowtopArgs::__constructor(&oracle, &token, &None));
    let custom = env.register(Rowtop, RowtopArgs::__constructor(&oracle, &token, &Some(1)));
    let client = RowtopClient::new(&env, &rowtop);
    let custom_client = RowtopClient::new(&env, &custom);
    let price = PriceData {
        price: RAW_PRICE,
        timestamp: LEDGER_TIME,
    };
    set_price(&env, &oracle, Some(&price));

    env.ledger().set_timestamp(LEDGER_TIME + 1);
    assert_eq!(custom_client.quote(&1_000_000_000), 777_586);
    env.ledger().set_timestamp(LEDGER_TIME + 2);
    assert_eq!(custom_client.try_quote(&1), Err(Ok(Error::StalePrice)));

    for (age, expected) in [
        (899, Ok(Ok(777_586))),
        (900, Ok(Ok(777_586))),
        (901, Err(Ok(Error::StalePrice))),
    ] {
        env.ledger().set_timestamp(LEDGER_TIME + age);
        assert_eq!(client.try_quote(&1_000_000_000), expected, "age {age}");
    }
}

#[test]
fn quote_reports_price_and_oracle_errors() {
    let (env, oracle, token) = setup();
    let rowtop = env.register(Rowtop, RowtopArgs::__constructor(&oracle, &token, &None));
    let client = RowtopClient::new(&env, &rowtop);
    let cases = [
        (None, Error::PriceMissing),
        (Some((0, LEDGER_TIME)), Error::InvalidPrice),
        (Some((-1, LEDGER_TIME)), Error::InvalidPrice),
        (Some((RAW_PRICE, LEDGER_TIME + 1)), Error::FuturePrice),
    ];
    for (price, error) in cases {
        let data = price.map(|(price, timestamp)| PriceData { price, timestamp });
        set_price(&env, &oracle, data.as_ref());
        assert_eq!(client.try_quote(&1), Err(Ok(error)));
    }

    set_price(&env, &oracle, Some(&price_data(RAW_PRICE)));
    set_decimals(&env, &oracle, 19);
    assert_eq!(client.try_quote(&1), Err(Ok(Error::UnsupportedDecimals)));

    env.as_contract(&oracle, || {
        env.storage().instance().remove(&symbol_short!("decimals"));
    });
    assert_eq!(client.try_quote(&1), Err(Ok(Error::OracleUnavailable)));

    // A wrongly configured Wasm contract can be callable but lack lastprice.
    let unrelated = env.register(NoPriceFeed, ());
    let rowtop = env.register(Rowtop, RowtopArgs::__constructor(&unrelated, &token, &None));
    assert_eq!(
        RowtopClient::new(&env, &rowtop).try_quote(&1),
        Err(Ok(Error::OracleUnavailable))
    );
}

#[test]
fn quote_matches_snapshot_and_does_not_write_or_require_auth() {
    let (env, oracle, token) = setup();
    let rowtop = env.register(Rowtop, RowtopArgs::__constructor(&oracle, &token, &None));
    let client = RowtopClient::new(&env, &rowtop);
    let oracle_client = OracleClient::new(&env, &oracle);

    for decimals in [0, 7, 8, 14, 18] {
        let raw_price = 4_000 * 10_i128.pow(decimals);
        set_decimals(&env, &oracle, decimals);
        set_price(&env, &oracle, Some(&price_data(raw_price)));
        let data = oracle_client
            .lastprice(&Asset::Other(symbol_short!("XAU")))
            .unwrap();
        let snapshot = oracle::read_price(&env, &oracle, 900).unwrap();
        assert_eq!(snapshot.data(), &data);
        assert_eq!(snapshot.decimals(), oracle_client.decimals());

        let before = env.to_ledger_snapshot();
        let amount = 1_000_000_000;
        assert_eq!(client.quote(&amount), 777_586);
        assert_eq!(client.quote(&amount), snapshot.usdc_to_ug(amount).unwrap());
        assert!(env.auths().is_empty());
        assert_eq!(env.to_ledger_snapshot(), before);

        let payoff = snapshot.ug_to_usdc(5_000_000).unwrap();
        assert_eq!(payoff, 6_430_149_314);
        assert_eq!(client.quote(&(payoff - 1)), 4_999_999);
        assert_eq!(client.quote(&payoff), 5_000_000);
    }
    assert_eq!(client.quote(&0), 0);
    assert_eq!(client.try_quote(&-1), Err(Ok(Error::NegativeAmount)));
    assert_eq!(client.try_quote(&i128::MAX), Err(Ok(Error::Overflow)));
}

#[test]
fn conversions_cover_exact_rounding_and_i128_bounds() {
    let snapshot = PriceSnapshot::new(price_data(622_069_536), 8).unwrap();
    assert_eq!(snapshot.usdc_to_ug(4), Ok(2));
    assert_eq!(snapshot.usdc_to_ug(3), Ok(1));
    assert_eq!(snapshot.ug_to_usdc(2), Ok(4));
    assert_eq!(snapshot.ug_to_usdc(0), Ok(0));
    assert_eq!(snapshot.ug_to_usdc(-1), Err(Error::NegativeAmount));
    assert_eq!(snapshot.ug_to_usdc(i128::MAX), Err(Error::Overflow));

    let fractional = PriceSnapshot::new(price_data(155_517_384), 8).unwrap();
    assert_eq!(fractional.ug_to_usdc(3), Ok(2));

    let large = PriceSnapshot::new(price_data(1), 8).unwrap();
    // A valid ceil even though numerator + denominator - 1 would overflow.
    assert_eq!(
        large.ug_to_usdc(i128::MAX),
        Ok(547_016_607_032_398_486_498_741_850_352)
    );
    assert_eq!(
        large.usdc_to_ug(547_016_607_032_398_486_498_741_850_351),
        Ok(i128::MAX - 70_102_159)
    );
    assert_eq!(
        large.usdc_to_ug(547_016_607_032_398_486_498_741_850_352),
        Err(Error::Overflow)
    );

    let oversized_price = PriceSnapshot::new(price_data(i128::MAX), 0).unwrap();
    assert_eq!(oversized_price.usdc_to_ug(1), Err(Error::Overflow));
    assert_eq!(oversized_price.ug_to_usdc(1), Err(Error::Overflow));
}

#[contract]
struct NoPriceFeed;

#[contractimpl]
impl NoPriceFeed {
    pub fn decimals() -> u32 {
        6
    }
}

#[test]
fn constructor_rejects_bad_config_and_cannot_be_called_after_deploy() {
    let (env, oracle, token) = setup();
    let missing = Address::generate(&env);
    let wrong_token = env.register(NoPriceFeed, ());
    let rowtop = env.register(Rowtop, RowtopArgs::__constructor(&oracle, &token, &None));
    let cases = [
        (&oracle, &token, Some(0)),
        (&oracle, &oracle, None),
        (&oracle, &wrong_token, None),
        (&missing, &token, None),
        (&oracle, &missing, None),
        (&token, &oracle, None),
    ];
    for (oracle, token, age) in cases {
        let args = RowtopArgs::__constructor(oracle, token, &age);
        let result =
            std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| env.register(Rowtop, args)));
        assert!(result.is_err());
    }

    let before = env.to_ledger_snapshot();
    let result = env.try_invoke_contract::<(), Error>(
        &rowtop,
        &Symbol::new(&env, "__constructor"),
        vec![
            &env,
            oracle.into_val(&env),
            token.into_val(&env),
            1_u64.into_val(&env),
        ],
    );
    assert!(result.is_err());
    assert_eq!(env.to_ledger_snapshot(), before);
}

fn test_env() -> Env {
    let env = Env::new_with_config(EnvTestConfig {
        capture_snapshot_at_drop: false,
    });
    env.ledger().set_timestamp(LEDGER_TIME);
    env
}

fn setup() -> (Env, Address, Address) {
    let env = test_env();
    let oracle = env.register(MockOracle, ());
    set_decimals(&env, &oracle, 14);
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    (env, oracle, token)
}

fn price_data(price: i128) -> PriceData {
    PriceData {
        price,
        timestamp: LEDGER_TIME,
    }
}

fn set_price(env: &Env, oracle: &Address, price: Option<&PriceData>) {
    env.as_contract(oracle, || {
        let storage = env.storage().instance();
        let key = symbol_short!("quote");
        if let Some(price) = price {
            storage.set(&key, price);
        } else {
            storage.remove(&key);
        }
    });
}

fn set_decimals(env: &Env, oracle: &Address, decimals: u32) {
    env.as_contract(oracle, || {
        env.storage()
            .instance()
            .set(&symbol_short!("decimals"), &decimals);
    });
}
