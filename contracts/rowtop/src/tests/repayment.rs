use soroban_sdk::{
    IntoVal, MuxedAddress,
    events::Event,
    symbol_short,
    testutils::{Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token, vec,
};

use super::{FUND_AMOUNT, LEDGER_TIME, LoanFixture, PRINCIPAL, RAW_PRICE, price_data, set_price};
use crate::{DataKey, Error, Loan, LoanStatus, Repaid, oracle::PriceData};

const INSTALLMENT: i128 = 1_000_000_000;
const INSTALLMENT_UG: i128 = 777_586;

impl LoanFixture {
    fn fund(&self) {
        let client = self.client();
        client.mock_all_auths().accept(&self.id);
        self.mint(&self.lender, FUND_AMOUNT);
        client.mock_all_auths().fund(&self.id, &FUND_AMOUNT);
    }

    fn assert_repayment_error(&self, amount: i128, min_ug: i128, error: Error) {
        let before = self.env.to_ledger_snapshot();
        assert_eq!(
            self.client()
                .mock_all_auths()
                .try_repay(&self.id, &amount, &min_ug),
            Err(Ok(error))
        );
        assert!(self.env.events().all().events().is_empty());
        assert_eq!(self.env.to_ledger_snapshot(), before);
    }

    fn assert_repaid_event(
        &self,
        amount: i128,
        ug_paid: i128,
        remaining_ug: i128,
        status: LoanStatus,
    ) {
        let event = Repaid {
            loan_id: self.id,
            lender: self.lender.clone(),
            borrower: self.borrower.clone(),
            ug_paid,
            remaining_ug,
            status,
            amount,
            price: RAW_PRICE,
            price_decimals: 14,
            price_ts: LEDGER_TIME,
            ledger_ts: self.env.ledger().timestamp(),
        };
        assert_eq!(
            self.env.events().all().filter_by_contract(&self.rowtop),
            vec![
                &self.env,
                (
                    self.rowtop.clone(),
                    vec![
                        &self.env,
                        symbol_short!("repaid").into_val(&self.env),
                        self.id.into_val(&self.env),
                    ],
                    event.data(&self.env),
                )
            ]
        );
    }
}

#[test]
fn repaying_100_usdc_after_due_date_updates_balances_and_records_exact_micrograms() {
    let f = LoanFixture::new();
    f.fund();
    f.env.ledger().set_timestamp(LEDGER_TIME + 900);
    let client = f.client();
    assert_eq!(
        client
            .mock_all_auths()
            .repay(&f.id, &INSTALLMENT, &INSTALLMENT_UG),
        INSTALLMENT_UG
    );
    f.assert_repaid_event(INSTALLMENT, INSTALLMENT_UG, 4_222_414, LoanStatus::Active);

    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.borrower), FUND_AMOUNT - INSTALLMENT);
    assert_eq!(token.balance(&f.lender), INSTALLMENT);
    let loan = client.get_loan(&f.id);
    assert_eq!(loan.principal_ug, PRINCIPAL);
    assert_eq!(loan.remaining_ug, 4_222_414);
    assert_eq!(loan.status, LoanStatus::Active);
}

#[test]
fn exact_and_excess_payments_charge_only_the_payoff_and_close_the_loan() {
    for offered in [FUND_AMOUNT, i128::MAX] {
        let f = LoanFixture::new();
        f.fund();
        let client = f.client();
        f.assert_repayment_error(offered, PRINCIPAL + 1, Error::RepaymentSlippage);

        assert_eq!(
            client
                .mock_auths(&[MockAuth {
                    address: &f.borrower,
                    invoke: &MockAuthInvoke {
                        contract: &f.rowtop,
                        fn_name: "repay",
                        args: (f.id, offered, PRINCIPAL).into_val(&f.env),
                        sub_invokes: &[MockAuthInvoke {
                            contract: &f.token,
                            fn_name: "transfer",
                            args: (&f.borrower, MuxedAddress::from(&f.lender), FUND_AMOUNT)
                                .into_val(&f.env),
                            sub_invokes: &[],
                        }],
                    },
                }])
                .repay(&f.id, &offered, &PRINCIPAL),
            PRINCIPAL
        );
        f.assert_repaid_event(FUND_AMOUNT, PRINCIPAL, 0, LoanStatus::Repaid);

        let token = token::Client::new(&f.env, &f.token);
        assert_eq!(token.balance(&f.borrower), 0);
        assert_eq!(token.balance(&f.lender), FUND_AMOUNT);
        let loan = client.get_loan(&f.id);
        assert_eq!(loan.remaining_ug, 0);
        assert_eq!(loan.status, LoanStatus::Repaid);
        f.assert_repayment_error(1, 0, Error::InvalidLoanStatus);
    }
}

#[test]
fn one_unit_below_payoff_leaves_one_microgram_then_payoff_uses_remaining_balance() {
    let f = LoanFixture::new();
    f.fund();
    let client = f.client();
    assert_eq!(
        client.mock_all_auths().repay(&f.id, &(FUND_AMOUNT - 1), &0),
        PRINCIPAL - 1
    );
    f.assert_repaid_event(FUND_AMOUNT - 1, PRINCIPAL - 1, 1, LoanStatus::Active);
    let loan = client.get_loan(&f.id);
    assert_eq!(loan.remaining_ug, 1);
    assert_eq!(loan.status, LoanStatus::Active);

    let final_payoff = 1_287;
    f.mint(&f.borrower, final_payoff);
    assert_eq!(client.mock_all_auths().repay(&f.id, &INSTALLMENT, &1), 1);
    f.assert_repaid_event(final_payoff, 1, 0, LoanStatus::Repaid);
    let token = token::Client::new(&f.env, &f.token);
    assert_eq!(token.balance(&f.borrower), 1);
    assert_eq!(token.balance(&f.lender), FUND_AMOUNT - 1 + final_payoff);
    assert_eq!(client.get_loan(&f.id).status, LoanStatus::Repaid);
}

#[test]
fn rejected_amounts_and_oracle_prices_leave_loan_and_token_state_unchanged() {
    let f = LoanFixture::new();
    f.assert_repayment_error(INSTALLMENT, 0, Error::InvalidLoanStatus);
    f.fund();

    f.assert_repayment_error(0, 0, Error::InvalidRepaymentAmount);
    f.assert_repayment_error(-1, 0, Error::InvalidRepaymentAmount);
    f.assert_repayment_error(INSTALLMENT, -1, Error::InvalidMinUg);
    f.assert_repayment_error(1, 0, Error::RepaymentTooSmall);
    f.assert_repayment_error(INSTALLMENT, INSTALLMENT_UG + 1, Error::RepaymentSlippage);
    set_price(
        &f.env,
        &f.oracle,
        Some(&PriceData {
            price: RAW_PRICE,
            timestamp: LEDGER_TIME - 901,
        }),
    );
    f.assert_repayment_error(INSTALLMENT, 0, Error::StalePrice);

    set_price(&f.env, &f.oracle, Some(&price_data(RAW_PRICE * 2)));
    f.assert_repayment_error(INSTALLMENT, INSTALLMENT_UG, Error::RepaymentSlippage);
    assert_eq!(
        f.client()
            .mock_all_auths()
            .repay(&f.id, &INSTALLMENT, &388_793),
        388_793
    );
    assert_eq!(f.client().get_loan(&f.id).remaining_ug, PRINCIPAL - 388_793);
}

#[test]
fn nonpositive_active_balance_is_rejected() {
    let f = LoanFixture::new();
    f.fund();
    let mut loan: Loan = f.client().get_loan(&f.id);
    for remaining_ug in [0, -1] {
        loan.remaining_ug = remaining_ug;
        f.env.as_contract(&f.rowtop, || {
            f.env
                .storage()
                .persistent()
                .set(&DataKey::Loan(f.id), &loan);
        });
        f.assert_repayment_error(INSTALLMENT, 0, Error::InvalidRemainingBalance);
    }
}

#[test]
fn wrong_actor_or_failed_token_transfer_cannot_change_the_loan() {
    let f = LoanFixture::new();
    f.fund();
    let client = f.client();
    f.env.mock_auths(&[MockAuth {
        address: &f.lender,
        invoke: &MockAuthInvoke {
            contract: &f.rowtop,
            fn_name: "repay",
            args: (f.id, INSTALLMENT, 0_i128).into_val(&f.env),
            sub_invokes: &[],
        },
    }]);
    let before = f.env.to_ledger_snapshot();
    assert!(client.try_repay(&f.id, &INSTALLMENT, &0).is_err());
    assert!(f.env.events().all().events().is_empty());
    assert_eq!(f.env.to_ledger_snapshot(), before);
    f.env.set_auths(&[]);

    set_price(&f.env, &f.oracle, Some(&price_data(RAW_PRICE * 2)));
    f.assert_repayment_error(FUND_AMOUNT + 1, 0, Error::TransferFailed);
    set_price(&f.env, &f.oracle, Some(&price_data(RAW_PRICE)));
    // SAC debits the sender before crediting the recipient.
    f.mint(&f.lender, i128::MAX);
    f.assert_repayment_error(INSTALLMENT, 0, Error::TransferFailed);
    assert_eq!(client.get_loan(&f.id).remaining_ug, PRINCIPAL);
}
