//! The SEP-40 interface used by Rowtop, matching the Reflector contract spec.

use soroban_sdk::{Address, Env, Symbol, Vec, contractclient, contracttype, symbol_short};

use crate::{Error, pricing::PriceSnapshot};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contractclient(name = "OracleClient")]
pub trait PriceFeed {
    fn assets(env: Env) -> Vec<Asset>;
    fn decimals(env: Env) -> u32;
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

pub(crate) fn read_price(
    env: &Env,
    oracle: &Address,
    max_age: u64,
) -> Result<PriceSnapshot, Error> {
    let client = OracleClient::new(env, oracle);
    let data = match client.try_lastprice(&Asset::Other(symbol_short!("XAU"))) {
        Ok(Ok(Some(data))) => data,
        Ok(Ok(None)) => return Err(Error::PriceMissing),
        _ => return Err(Error::OracleUnavailable),
    };
    if data.price <= 0 {
        return Err(Error::InvalidPrice);
    }

    let age = env
        .ledger()
        .timestamp()
        .checked_sub(data.timestamp)
        .ok_or(Error::FuturePrice)?;
    if age > max_age {
        return Err(Error::StalePrice);
    }

    let decimals = match client.try_decimals() {
        Ok(Ok(decimals)) => decimals,
        _ => return Err(Error::OracleUnavailable),
    };
    PriceSnapshot::new(data, decimals)
}
