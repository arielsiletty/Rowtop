use soroban_sdk::{
    Address, Env, IntoVal, MuxedAddress, Symbol,
    events::Event,
    symbol_short,
    testutils::{
        Address as _, AuthorizedFunction, AuthorizedInvocation, Events as _, Ledger as _, MockAuth,
        MockAuthInvoke,
    },
    token, vec,
};

use super::{LEDGER_TIME, RAW_PRICE, price_data, set_price, setup, std};
use crate::{Error, Funded, Loan, LoanStatus, Rowtop, RowtopArgs, RowtopClient, oracle::PriceData};

const PRINCIPAL: i128 = 5_000_000;
const AMOUNT: i128 = 6_430_149_314;

struct Funding {
    env: Env,
    oracle: Address,
    token: Address,
    rowtop: Address,
    lender: Address,
    borrower: Address,
    id: u64,
}

impl Funding {
    fn new() -> Self {
        let (env, oracle, token) = setup();
        let rowtop = env.register(Rowtop, RowtopArgs::__constructor(&oracle, &token, &None));
        let lender = Address::generate(&env);
        let borrower = Address::generate(&env);
        let id = RowtopClient::new(&env, &rowtop).mock_all_auths().propose(
            &lender,
            &borrower,
            &PRINCIPAL,
            &(LEDGER_TIME + 1),
        );
        set_price(&env, &oracle, Some(&price_data(RAW_PRICE)));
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

    fn assert_funding_error(&self, max_amount: i128, error: Error) {
        let before = self.env.to_ledger_snapshot();
        assert_eq!(
            self.client()
                .mock_all_auths()
                .try_fund(&self.id, &max_amount),
            Err(Ok(error))
        );
        assert!(self.env.events().all().events().is_empty());
        assert_eq!(self.env.to_ledger_snapshot(), before);
    }
}

#[test]
fn funding_transfers_exact_ceil_once_and_publishes_execution_price() {
    let f = Funding::new();
    let client = f.client();
    client.mock_all_auths().accept(&f.id);
    f.mint(&f.lender, AMOUNT + 10);
    f.mint(&f.borrower, 3);
    f.env.ledger().set_timestamp(LEDGER_TIME + 2);

    client.mock_all_auths().fund(&f.id, &AMOUNT);
    assert_eq!(
        f.env.auths(),
        std::vec![(
            f.lender.clone(),
            AuthorizedInvocation {
                function: AuthorizedFunction::Contract((
                    f.rowtop.clone(),
                    symbol_short!("fund"),
                    (f.id, AMOUNT).into_val(&f.env),
                )),
                sub_invocations: std::vec![AuthorizedInvocation {
                    function: AuthorizedFunction::Contract((
                        f.token.clone(),
                        Symbol::new(&f.env, "transfer"),
                        (&f.lender, MuxedAddress::from(&f.borrower), AMOUNT).into_val(&f.env),
                    )),
                    sub_invocations: std::vec![],
                }],
            }
        )]
    );
    let event = Funded {
        loan_id: f.id,
        lender: f.lender.clone(),
        borrower: f.borrower.clone(),
        principal_ug: PRINCIPAL,
        remaining_ug: PRINCIPAL,
        status: LoanStatus::Active,
        amount: AMOUNT,
        price: RAW_PRICE,
        price_decimals: 14,
        price_ts: LEDGER_TIME,
        ledger_ts: LEDGER_TIME + 2,
    };
    assert_eq!(
        f.env.events().all().filter_by_contract(&f.rowtop),
        vec![
            &f.env,
            (
                f.rowtop.clone(),
                vec![
                    &f.env,
                    symbol_short!("funded").into_val(&f.env),
                    f.id.into_val(&f.env)
                ],
                event.data(&f.env),
            )
        ]
    );
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.lender), 10);
    assert_eq!(token.balance(&f.borrower), AMOUNT + 3);
    assert_eq!(
        client.get_loan(&f.id),
        Loan {
            lender: f.lender.clone(),
            borrower: f.borrower.clone(),
            principal_ug: PRINCIPAL,
            remaining_ug: PRINCIPAL,
            due_ts: LEDGER_TIME + 1,
            status: LoanStatus::Active,
        }
    );
    f.assert_funding_error(AMOUNT, Error::InvalidLoanStatus);
}

#[test]
fn funding_enforces_actor_status_and_max_amount_without_mutating_state() {
    let f = Funding::new();
    let client = f.client();
    f.mint(&f.lender, AMOUNT);
    f.assert_funding_error(AMOUNT, Error::InvalidLoanStatus);
    client.mock_all_auths().accept(&f.id);
    f.assert_funding_error(0, Error::InvalidMaxAmount);
    f.assert_funding_error(-1, Error::InvalidMaxAmount);
    f.assert_funding_error(AMOUNT - 1, Error::FundingLimitExceeded);

    let fund = MockAuthInvoke {
        contract: &f.rowtop,
        fn_name: "fund",
        args: (f.id, AMOUNT).into_val(&f.env),
        sub_invokes: &[MockAuthInvoke {
            contract: &f.token,
            fn_name: "transfer",
            args: (&f.lender, MuxedAddress::from(&f.borrower), AMOUNT).into_val(&f.env),
            sub_invokes: &[],
        }],
    };
    for (actor, invocation) in [
        (&f.borrower, fund.clone()),
        (
            &f.lender,
            MockAuthInvoke {
                sub_invokes: &[],
                ..fund.clone()
            },
        ),
    ] {
        let auth = [MockAuth {
            address: actor,
            invoke: &invocation,
        }];
        f.env.mock_auths(&auth);
        let before = f.env.to_ledger_snapshot();
        assert!(client.try_fund(&f.id, &AMOUNT).is_err());
        assert!(f.env.events().all().events().is_empty());
        assert_eq!(f.env.to_ledger_snapshot(), before);
    }

    client
        .mock_auths(&[MockAuth {
            address: &f.lender,
            invoke: &fund,
        }])
        .fund(&f.id, &AMOUNT);
    assert_eq!(client.get_loan(&f.id).status, LoanStatus::Active);
}

#[test]
fn funding_uses_current_price_and_rejects_invalid_snapshots() {
    let f = Funding::new();
    f.client().mock_all_auths().accept(&f.id);
    f.mint(&f.lender, AMOUNT);

    for (price, error) in [
        (None, Error::PriceMissing),
        (Some(price_data(0)), Error::InvalidPrice),
        (Some(price_data(-1)), Error::InvalidPrice),
        (
            Some(PriceData {
                price: RAW_PRICE,
                timestamp: LEDGER_TIME - 901,
            }),
            Error::StalePrice,
        ),
        (
            Some(PriceData {
                price: RAW_PRICE,
                timestamp: LEDGER_TIME + 1,
            }),
            Error::FuturePrice,
        ),
        (Some(price_data(i128::MAX)), Error::Overflow),
        (Some(price_data(RAW_PRICE * 2)), Error::FundingLimitExceeded),
    ] {
        set_price(&f.env, &f.oracle, price.as_ref());
        f.assert_funding_error(AMOUNT, error);
    }

    set_price(&f.env, &f.oracle, Some(&price_data(RAW_PRICE / 2)));
    f.client().mock_all_auths().fund(&f.id, &AMOUNT);
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.borrower), 3_215_074_657);
    assert_eq!(token.balance(&f.lender), AMOUNT - 3_215_074_657);
}

#[test]
fn token_transfer_failure_rolls_back_both_balances_and_the_loan() {
    let f = Funding::new();
    f.client().mock_all_auths().accept(&f.id);
    f.mint(&f.lender, AMOUNT - 1);
    f.assert_funding_error(AMOUNT, Error::TransferFailed);

    // SAC debits the sender before crediting the recipient. Force the credit to fail.
    f.mint(&f.lender, 1);
    f.mint(&f.borrower, i128::MAX);
    f.assert_funding_error(AMOUNT, Error::TransferFailed);

    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.lender), AMOUNT);
    assert_eq!(token.balance(&f.borrower), i128::MAX);
    assert_eq!(f.client().get_loan(&f.id).status, LoanStatus::Accepted);
}
