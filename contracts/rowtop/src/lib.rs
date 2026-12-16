#![no_std]

use soroban_sdk::{
    Address, Env, Executable, contract, contracterror, contractimpl, contracttype, token,
};

pub mod oracle;
pub mod pricing;

const DEFAULT_MAX_AGE: u64 = 900;
const USDC_DECIMALS: u32 = 7;

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidConfig = 1,
    NegativeAmount = 2,
    OracleUnavailable = 3,
    PriceMissing = 4,
    InvalidPrice = 5,
    FuturePrice = 6,
    StalePrice = 7,
    UnsupportedDecimals = 8,
    Overflow = 9,
}

#[contracttype]
#[derive(Clone)]
struct Config {
    oracle: Address,
    token: Address,
    max_age: u64,
}

#[contracttype]
enum DataKey {
    Config,
}

#[contract]
pub struct Rowtop;

#[contractimpl]
impl Rowtop {
    /// Sets the immutable configuration during deployment. Omit max_age for 900 seconds.
    pub fn __constructor(
        env: Env,
        oracle: Address,
        token: Address,
        max_age: Option<u64>,
    ) -> Result<(), Error> {
        let max_age = max_age.unwrap_or(DEFAULT_MAX_AGE);
        let rowtop = env.current_contract_address();
        if max_age == 0
            || oracle == token
            || oracle == rowtop
            || token == rowtop
            || !matches!(oracle.executable(), Some(Executable::Wasm(_)))
            || !matches!(
                token.executable(),
                Some(Executable::Wasm(_) | Executable::StellarAsset)
            )
            || token::Client::new(&env, &token).try_decimals() != Ok(Ok(USDC_DECIMALS))
        {
            return Err(Error::InvalidConfig);
        }

        env.storage().instance().set(
            &DataKey::Config,
            &Config {
                oracle,
                token,
                max_age,
            },
        );
        Ok(())
    }

    /// Estimates micrograms for a nonnegative amount in 10^-7 USDC units.
    pub fn quote(env: Env, amount: i128) -> Result<i128, Error> {
        if amount < 0 {
            return Err(Error::NegativeAmount);
        }
        let config: Config = env
            .storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::InvalidConfig)?;
        oracle::read_price(&env, &config.oracle, config.max_age)?.usdc_to_ug(amount)
    }
}

#[cfg(test)]
mod tests;
