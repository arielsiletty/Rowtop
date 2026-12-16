use soroban_sdk::{
    Address, IntoVal, Symbol, Val,
    events::Event,
    testutils::{Address as _, Events as _, Ledger as _, MockAuth, MockAuthInvoke},
    token, vec,
};

use super::{FUND_AMOUNT, LEDGER_TIME, LoanFixture, PRINCIPAL};
use crate::{Accepted, Cancelled, Error, Forgiven, Loan, LoanStatus, Proposed};

const INSTALLMENT: i128 = 1_000_000_000;

impl LoanFixture {
    fn assert_event(&self, topic: &str, data: Val) {
        assert_eq!(
            self.env.events().all().filter_by_contract(&self.rowtop),
            vec![
                &self.env,
                (
                    self.rowtop.clone(),
                    vec![
                        &self.env,
                        Symbol::new(&self.env, topic).into_val(&self.env),
                        self.id.into_val(&self.env),
                    ],
                    data,
                )
            ]
        );
        assert_eq!(self.env.events().all().events().len(), 1);
    }

    fn assert_no_effect(&self, invoke: impl FnOnce()) {
        let before = self.env.to_ledger_snapshot();
        invoke();
        assert!(self.env.events().all().events().is_empty());
        assert_eq!(self.env.to_ledger_snapshot(), before);
    }

    fn make_price_stale(&self) {
        self.env.ledger().set_timestamp(LEDGER_TIME + 901);
        assert_eq!(self.client().try_quote(&1), Err(Ok(Error::StalePrice)));
    }
}

#[test]
fn proposed_and_accepted_events_record_parties_and_no_transfer() {
    let f = LoanFixture::new();
    f.assert_event(
        "proposed",
        Proposed {
            loan_id: f.id,
            lender: f.lender.clone(),
            borrower: f.borrower.clone(),
            principal_ug: PRINCIPAL,
            remaining_ug: PRINCIPAL,
            due_ts: LEDGER_TIME + 1,
            status: LoanStatus::Proposed,
            amount: 0,
            ledger_ts: LEDGER_TIME,
        }
        .data(&f.env),
    );

    f.env.ledger().set_timestamp(LEDGER_TIME + 1);
    f.client().mock_all_auths().accept(&f.id);
    f.assert_event(
        "accepted",
        Accepted {
            loan_id: f.id,
            lender: f.lender.clone(),
            borrower: f.borrower.clone(),
            remaining_ug: PRINCIPAL,
            status: LoanStatus::Accepted,
            amount: 0,
            ledger_ts: LEDGER_TIME + 1,
        }
        .data(&f.env),
    );
}

#[test]
fn cancelling_before_funding_keeps_the_audit_snapshot_and_is_terminal() {
    for accepted in [false, true] {
        let f = LoanFixture::new();
        let client = f.client();
        if accepted {
            client.mock_all_auths().accept(&f.id);
        }
        f.assert_no_effect(|| {
            assert_eq!(
                client.mock_all_auths().try_forgive(&f.id, &1),
                Err(Ok(Error::InvalidLoanStatus))
            );
        });
        f.make_price_stale();
        client
            .mock_auths(&[MockAuth {
                address: &f.lender,
                invoke: &MockAuthInvoke {
                    contract: &f.rowtop,
                    fn_name: "cancel",
                    args: (f.id,).into_val(&f.env),
                    sub_invokes: &[],
                },
            }])
            .cancel(&f.id);
        f.assert_event(
            "cancelled",
            Cancelled {
                loan_id: f.id,
                lender: f.lender.clone(),
                borrower: f.borrower.clone(),
                principal_ug: PRINCIPAL,
                remaining_ug: PRINCIPAL,
                status: LoanStatus::Cancelled,
                amount: 0,
                ledger_ts: LEDGER_TIME + 901,
            }
            .data(&f.env),
        );
        assert_eq!(
            client.get_loan(&f.id),
            Loan {
                lender: f.lender.clone(),
                borrower: f.borrower.clone(),
                principal_ug: PRINCIPAL,
                remaining_ug: PRINCIPAL,
                due_ts: LEDGER_TIME + 1,
                status: LoanStatus::Cancelled,
            }
        );
        let token = token::Client::new(&f.env, &f.token);
        assert_eq!(token.balance(&f.lender), 0);
        assert_eq!(token.balance(&f.borrower), 0);
        f.assert_no_effect(|| {
            assert_eq!(
                client.mock_all_auths().try_cancel(&f.id),
                Err(Ok(Error::InvalidLoanStatus))
            );
            assert_eq!(
                client.mock_all_auths().try_accept(&f.id),
                Err(Ok(Error::InvalidLoanStatus))
            );
            assert_eq!(
                client.mock_all_auths().try_fund(&f.id, &FUND_AMOUNT),
                Err(Ok(Error::InvalidLoanStatus))
            );
            assert_eq!(
                client.mock_all_auths().try_forgive(&f.id, &1),
                Err(Ok(Error::InvalidLoanStatus))
            );
        });
    }
}

#[test]
fn forgiveness_reconciles_paid_and_waived_micrograms_with_final_balances() {
    let f = LoanFixture::new();
    f.fund();
    let client = f.client();
    f.assert_no_effect(|| {
        assert_eq!(
            client.mock_all_auths().try_cancel(&f.id),
            Err(Ok(Error::InvalidLoanStatus))
        );
    });

    // The form had loaded the full balance before the installment arrived.
    let previous_balance = client.get_loan(&f.id).remaining_ug;
    let ug_paid = client.mock_all_auths().repay(&f.id, &INSTALLMENT, &0);
    assert_eq!(ug_paid, 777_586);
    let remaining = client.get_loan(&f.id).remaining_ug;
    assert_eq!(remaining, previous_balance - ug_paid);
    f.make_price_stale();

    for (ug, error) in [
        (-1, Error::InvalidForgivenessAmount),
        (0, Error::InvalidForgivenessAmount),
        (remaining + 1, Error::ForgivenessExceedsBalance),
        (previous_balance, Error::ForgivenessExceedsBalance),
    ] {
        f.assert_no_effect(|| {
            assert_eq!(
                client.mock_all_auths().try_forgive(&f.id, &ug),
                Err(Ok(error))
            );
        });
    }

    let partial = 1_000_000;
    let last = remaining - partial;
    for (ug, remaining_ug, status) in [
        (partial, last, LoanStatus::Active),
        (last, 0, LoanStatus::Repaid),
    ] {
        client.mock_all_auths().forgive(&f.id, &ug);
        let event = Forgiven {
            loan_id: f.id,
            lender: f.lender.clone(),
            borrower: f.borrower.clone(),
            ug_forgiven: ug,
            remaining_ug,
            status,
            amount: 0,
            ledger_ts: LEDGER_TIME + 901,
        };
        f.assert_event("forgiven", event.data(&f.env));
        let loan = client.get_loan(&f.id);
        assert_eq!(loan.status, event.status);
        assert_eq!(loan.remaining_ug, remaining_ug);
        assert_eq!(loan.principal_ug, PRINCIPAL);
        let token = token::Client::new(&f.env, &f.token);
        assert_eq!(token.balance(&f.lender), INSTALLMENT);
        assert_eq!(token.balance(&f.borrower), FUND_AMOUNT - INSTALLMENT);
    }
    assert_eq!(ug_paid + partial + last, PRINCIPAL);
    f.assert_no_effect(|| {
        assert_eq!(
            client.mock_all_auths().try_forgive(&f.id, &1),
            Err(Ok(Error::InvalidLoanStatus))
        );
        assert_eq!(
            client.mock_all_auths().try_cancel(&f.id),
            Err(Ok(Error::InvalidLoanStatus))
        );
        assert_eq!(
            client.mock_all_auths().try_repay(&f.id, &1, &0),
            Err(Ok(Error::InvalidLoanStatus))
        );
    });
}

#[test]
fn only_the_stored_lender_authorizes_cancellation_or_forgiveness() {
    let f = LoanFixture::new();
    let client = f.client();
    let outsider = Address::generate(&f.env);
    for actor in [&f.borrower, &outsider] {
        f.env.mock_auths(&[MockAuth {
            address: actor,
            invoke: &MockAuthInvoke {
                contract: &f.rowtop,
                fn_name: "cancel",
                args: (f.id,).into_val(&f.env),
                sub_invokes: &[],
            },
        }]);
        f.assert_no_effect(|| assert!(client.try_cancel(&f.id).is_err()));
    }

    f.env.set_auths(&[]);
    f.fund();
    for actor in [&f.borrower, &outsider, &f.lender] {
        let ug = 1_i128;
        let auth = [MockAuth {
            address: actor,
            invoke: &MockAuthInvoke {
                contract: &f.rowtop,
                fn_name: "forgive",
                args: (f.id, ug).into_val(&f.env),
                sub_invokes: &[],
            },
        }];
        if actor == &f.lender {
            client.mock_auths(&auth).forgive(&f.id, &ug);
        } else {
            f.env.mock_auths(&auth);
            f.assert_no_effect(|| assert!(client.try_forgive(&f.id, &ug).is_err()));
        }
    }
    assert_eq!(client.get_loan(&f.id).remaining_ug, PRINCIPAL - 1);
}
