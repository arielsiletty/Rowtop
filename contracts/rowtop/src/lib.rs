#![no_std]

use soroban_sdk::{
    Address, Env, Executable, contract, contracterror, contractimpl, contracttype, token,
};

mod events;
pub mod oracle;
pub mod pricing;

pub use events::{Accepted, Cancelled, Forgiven, Funded, Proposed, Repaid};

const DEFAULT_MAX_AGE: u64 = 900;
const USDC_DECIMALS: u32 = 7;
const MIN_PRINCIPAL_UG: i128 = 10_000;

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
    InvalidParties = 10,
    PrincipalTooSmall = 11,
    InvalidDueDate = 12,
    LoanNotFound = 13,
    InvalidLoanStatus = 14,
    MissingLoanCounter = 15,
    InvalidMaxAmount = 16,
    FundingLimitExceeded = 17,
    TransferFailed = 18,
    InvalidRepaymentAmount = 19,
    InvalidMinUg = 20,
    InvalidRemainingBalance = 21,
    RepaymentTooSmall = 22,
    RepaymentSlippage = 23,
    InvalidForgivenessAmount = 24,
    ForgivenessExceedsBalance = 25,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum LoanStatus {
    Proposed,
    Accepted,
    Active,
    Repaid,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Loan {
    pub lender: Address,
    pub borrower: Address,
    pub principal_ug: i128,
    pub remaining_ug: i128,
    pub due_ts: u64,
    pub status: LoanStatus,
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
    LastLoanId,
    Loan(u64),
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
        env.storage().persistent().set(&DataKey::LastLoanId, &0_u64);
        extend_instance_ttl(&env);
        extend_persistent_ttl(&env, &DataKey::LastLoanId);
        Ok(())
    }

    /// Creates a proposal in micrograms and returns its sequential ID, starting at 1.
    pub fn propose(
        env: Env,
        lender: Address,
        borrower: Address,
        principal_ug: i128,
        due_ts: u64,
    ) -> Result<u64, Error> {
        lender.require_auth();
        if lender == borrower {
            return Err(Error::InvalidParties);
        }
        if principal_ug < MIN_PRINCIPAL_UG {
            return Err(Error::PrincipalTooSmall);
        }
        if due_ts <= env.ledger().timestamp() {
            return Err(Error::InvalidDueDate);
        }

        let storage = env.storage().persistent();
        // Only deployment initializes the counter. Never allocate from an empty counter.
        let last_id: u64 = storage
            .get(&DataKey::LastLoanId)
            .ok_or(Error::MissingLoanCounter)?;
        let loan_id = last_id.checked_add(1).ok_or(Error::Overflow)?;
        let key = DataKey::Loan(loan_id);
        storage.set(
            &key,
            &Loan {
                lender: lender.clone(),
                borrower: borrower.clone(),
                principal_ug,
                remaining_ug: principal_ug,
                due_ts,
                status: LoanStatus::Proposed,
            },
        );
        storage.set(&DataKey::LastLoanId, &loan_id);
        extend_persistent_ttl(&env, &DataKey::LastLoanId);
        extend_persistent_ttl(&env, &key);
        extend_instance_ttl(&env);
        Proposed {
            loan_id,
            lender,
            borrower,
            principal_ug,
            remaining_ug: principal_ug,
            due_ts,
            status: LoanStatus::Proposed,
            amount: 0,
            ledger_ts: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(loan_id)
    }

    /// Only the stored borrower can accept a Proposed loan. The due date is informational.
    pub fn accept(env: Env, loan_id: u64) -> Result<(), Error> {
        let key = DataKey::Loan(loan_id);
        let mut loan = load_loan(&env, &key)?;
        loan.borrower.require_auth();
        if loan.status != LoanStatus::Proposed {
            return Err(Error::InvalidLoanStatus);
        }

        loan.status = LoanStatus::Accepted;
        save_loan(&env, &key, &loan);
        Accepted {
            loan_id,
            lender: loan.lender,
            borrower: loan.borrower,
            remaining_ug: loan.remaining_ug,
            status: loan.status,
            amount: 0,
            ledger_ts: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    /// Funds an Accepted loan using at most max_amount in 10^-7 USDC units.
    pub fn fund(env: Env, loan_id: u64, max_amount: i128) -> Result<(), Error> {
        let key = DataKey::Loan(loan_id);
        let mut loan = load_loan(&env, &key)?;
        loan.lender.require_auth();
        if loan.status != LoanStatus::Accepted {
            return Err(Error::InvalidLoanStatus);
        }
        if max_amount <= 0 {
            return Err(Error::InvalidMaxAmount);
        }

        let config = load_config(&env)?;
        let price = oracle::read_price(&env, &config.oracle, config.max_age)?;
        let amount = price.ug_to_usdc(loan.principal_ug)?;
        if amount > max_amount {
            return Err(Error::FundingLimitExceeded);
        }

        transfer(&env, &config.token, &loan.lender, &loan.borrower, amount)?;
        loan.status = LoanStatus::Active;
        save_loan(&env, &key, &loan);
        Funded {
            loan_id,
            lender: loan.lender,
            borrower: loan.borrower,
            principal_ug: loan.principal_ug,
            remaining_ug: loan.remaining_ug,
            status: loan.status,
            amount,
            price: price.data().price,
            price_decimals: price.decimals(),
            price_ts: price.data().timestamp,
            ledger_ts: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    /// Repays an Active loan, returning the micrograms paid after enforcing min_ug.
    pub fn repay(env: Env, loan_id: u64, amount: i128, min_ug: i128) -> Result<i128, Error> {
        let key = DataKey::Loan(loan_id);
        let mut loan = load_loan(&env, &key)?;
        loan.borrower.require_auth();
        if loan.status != LoanStatus::Active {
            return Err(Error::InvalidLoanStatus);
        }
        if amount <= 0 {
            return Err(Error::InvalidRepaymentAmount);
        }
        if min_ug < 0 {
            return Err(Error::InvalidMinUg);
        }
        if loan.remaining_ug <= 0 {
            return Err(Error::InvalidRemainingBalance);
        }

        let config = load_config(&env)?;
        let price = oracle::read_price(&env, &config.oracle, config.max_age)?;
        let payoff = price.ug_to_usdc(loan.remaining_ug)?;
        let (actual_amount, ug_paid) = if amount >= payoff {
            (payoff, loan.remaining_ug)
        } else {
            (amount, price.usdc_to_ug(amount)?)
        };
        if ug_paid == 0 {
            return Err(Error::RepaymentTooSmall);
        }
        if ug_paid < min_ug {
            return Err(Error::RepaymentSlippage);
        }

        // Below the ceil payoff the floor conversion is strictly less than the balance.
        loan.remaining_ug = loan
            .remaining_ug
            .checked_sub(ug_paid)
            .ok_or(Error::Overflow)?;
        if loan.remaining_ug == 0 {
            loan.status = LoanStatus::Repaid;
        }
        transfer(
            &env,
            &config.token,
            &loan.borrower,
            &loan.lender,
            actual_amount,
        )?;
        save_loan(&env, &key, &loan);
        Repaid {
            loan_id,
            lender: loan.lender,
            borrower: loan.borrower,
            ug_paid,
            remaining_ug: loan.remaining_ug,
            status: loan.status,
            amount: actual_amount,
            price: price.data().price,
            price_decimals: price.decimals(),
            price_ts: price.data().timestamp,
            ledger_ts: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(ug_paid)
    }

    /// Forgives a positive amount of an Active loan's remaining micrograms.
    pub fn forgive(env: Env, loan_id: u64, ug: i128) -> Result<(), Error> {
        let key = DataKey::Loan(loan_id);
        let mut loan = load_loan(&env, &key)?;
        loan.lender.require_auth();
        if loan.status != LoanStatus::Active {
            return Err(Error::InvalidLoanStatus);
        }
        if ug <= 0 {
            return Err(Error::InvalidForgivenessAmount);
        }
        if ug > loan.remaining_ug {
            return Err(Error::ForgivenessExceedsBalance);
        }

        loan.remaining_ug = loan.remaining_ug.checked_sub(ug).ok_or(Error::Overflow)?;
        if loan.remaining_ug == 0 {
            loan.status = LoanStatus::Repaid;
        }
        save_loan(&env, &key, &loan);
        Forgiven {
            loan_id,
            lender: loan.lender,
            borrower: loan.borrower,
            ug_forgiven: ug,
            remaining_ug: loan.remaining_ug,
            status: loan.status,
            amount: 0,
            ledger_ts: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    /// Cancels a Proposed or Accepted loan before any funds are transferred.
    pub fn cancel(env: Env, loan_id: u64) -> Result<(), Error> {
        let key = DataKey::Loan(loan_id);
        let mut loan = load_loan(&env, &key)?;
        loan.lender.require_auth();
        if !matches!(loan.status, LoanStatus::Proposed | LoanStatus::Accepted) {
            return Err(Error::InvalidLoanStatus);
        }

        loan.status = LoanStatus::Cancelled;
        save_loan(&env, &key, &loan);
        Cancelled {
            loan_id,
            lender: loan.lender,
            borrower: loan.borrower,
            principal_ug: loan.principal_ug,
            remaining_ug: loan.remaining_ug,
            status: loan.status,
            amount: 0,
            ledger_ts: env.ledger().timestamp(),
        }
        .publish(&env);
        Ok(())
    }

    /// Reads a loan without authorization. A submitted call can renew its TTL.
    pub fn get_loan(env: Env, loan_id: u64) -> Result<Loan, Error> {
        let key = DataKey::Loan(loan_id);
        let loan = load_loan(&env, &key)?;
        extend_persistent_ttl(&env, &key);
        extend_instance_ttl(&env);
        Ok(loan)
    }

    /// Estimates micrograms for a nonnegative amount in 10^-7 USDC units.
    pub fn quote(env: Env, amount: i128) -> Result<i128, Error> {
        if amount < 0 {
            return Err(Error::NegativeAmount);
        }
        let config = load_config(&env)?;
        oracle::read_price(&env, &config.oracle, config.max_age)?.usdc_to_ug(amount)
    }
}

fn load_config(env: &Env) -> Result<Config, Error> {
    env.storage()
        .instance()
        .get(&DataKey::Config)
        .ok_or(Error::InvalidConfig)
}

fn transfer(
    env: &Env,
    token: &Address,
    from: &Address,
    to: &Address,
    amount: i128,
) -> Result<(), Error> {
    match token::Client::new(env, token).try_transfer(from, to, &amount) {
        Ok(Ok(())) => Ok(()),
        _ => Err(Error::TransferFailed),
    }
}

fn load_loan(env: &Env, key: &DataKey) -> Result<Loan, Error> {
    env.storage()
        .persistent()
        .get(key)
        .ok_or(Error::LoanNotFound)
}

fn save_loan(env: &Env, key: &DataKey, loan: &Loan) {
    env.storage().persistent().set(key, loan);
    extend_persistent_ttl(env, key);
    extend_instance_ttl(env);
}

fn extend_instance_ttl(env: &Env) {
    let max_ttl = env.storage().max_ttl();
    env.storage().instance().extend_ttl(max_ttl / 2, max_ttl);
}

fn extend_persistent_ttl(env: &Env, key: &DataKey) {
    let max_ttl = env.storage().max_ttl();
    env.storage()
        .persistent()
        .extend_ttl(key, max_ttl / 2, max_ttl);
}

#[cfg(test)]
mod tests;
