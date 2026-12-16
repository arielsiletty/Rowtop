use soroban_sdk::{
    Address, Env, IntoVal,
    testutils::{
        Address as _, Ledger as _, MockAuth, MockAuthInvoke,
        storage::{Instance as _, Persistent as _},
    },
};

use super::{LEDGER_TIME, setup};
use crate::{DataKey, Error, Loan, LoanStatus, MIN_PRINCIPAL_UG, Rowtop, RowtopArgs, RowtopClient};

fn deploy(env: &Env, oracle: &Address, token: &Address) -> Address {
    env.register(Rowtop, RowtopArgs::__constructor(oracle, token, &None))
}

#[test]
fn proposal_requires_lender_and_only_stored_borrower_can_accept() {
    let (env, oracle, token) = setup();
    let rowtop = deploy(&env, &oracle, &token);
    let client = RowtopClient::new(&env, &rowtop);
    let lender = Address::generate(&env);
    let borrower = Address::generate(&env);
    let outsider = Address::generate(&env);
    let due_ts = LEDGER_TIME + 1;
    let propose = MockAuthInvoke {
        contract: &rowtop,
        fn_name: "propose",
        args: (&lender, &borrower, MIN_PRINCIPAL_UG, due_ts).into_val(&env),
        sub_invokes: &[],
    };

    assert!(
        client
            .mock_auths(&[MockAuth {
                address: &borrower,
                invoke: &propose,
            }])
            .try_propose(&lender, &borrower, &MIN_PRINCIPAL_UG, &due_ts)
            .is_err()
    );
    assert_eq!(client.try_get_loan(&1), Err(Ok(Error::LoanNotFound)));

    let id = client
        .mock_auths(&[MockAuth {
            address: &lender,
            invoke: &propose,
        }])
        .propose(&lender, &borrower, &MIN_PRINCIPAL_UG, &due_ts);
    assert_eq!(id, 1);
    let proposed = Loan {
        lender: lender.clone(),
        borrower: borrower.clone(),
        principal_ug: MIN_PRINCIPAL_UG,
        remaining_ug: MIN_PRINCIPAL_UG,
        due_ts,
        status: LoanStatus::Proposed,
    };
    assert_eq!(client.get_loan(&id), proposed);
    assert!(env.auths().is_empty());

    let accept = MockAuthInvoke {
        contract: &rowtop,
        fn_name: "accept",
        args: (id,).into_val(&env),
        sub_invokes: &[],
    };
    assert!(client.try_accept(&id).is_err());
    for wrong_actor in [&lender, &outsider] {
        assert!(
            client
                .mock_auths(&[MockAuth {
                    address: wrong_actor,
                    invoke: &accept,
                }])
                .try_accept(&id)
                .is_err()
        );
        assert_eq!(client.get_loan(&id), proposed);
    }

    env.ledger().set_timestamp(due_ts + 1);
    let borrower_auth = [MockAuth {
        address: &borrower,
        invoke: &accept,
    }];
    client.mock_auths(&borrower_auth).accept(&id);
    assert_eq!(
        client.get_loan(&id),
        Loan {
            status: LoanStatus::Accepted,
            ..proposed
        }
    );

    let before = env.to_ledger_snapshot();
    assert_eq!(
        client.mock_auths(&borrower_auth).try_accept(&id),
        Err(Ok(Error::InvalidLoanStatus))
    );
    assert_eq!(client.try_accept(&2), Err(Ok(Error::LoanNotFound)));
    assert_eq!(env.to_ledger_snapshot(), before);
}

#[test]
fn invalid_proposals_leave_storage_unchanged_and_ids_are_sequential() {
    let (env, oracle, token) = setup();
    let rowtop = deploy(&env, &oracle, &token);
    let client = RowtopClient::new(&env, &rowtop);
    let lender = Address::generate(&env);
    let borrower = Address::generate(&env);
    let due_ts = LEDGER_TIME + 1;
    let before = env.to_ledger_snapshot();

    for (party, principal, due, error) in [
        (&lender, MIN_PRINCIPAL_UG, due_ts, Error::InvalidParties),
        (&borrower, -1, due_ts, Error::PrincipalTooSmall),
        (
            &borrower,
            MIN_PRINCIPAL_UG - 1,
            due_ts,
            Error::PrincipalTooSmall,
        ),
        (
            &borrower,
            MIN_PRINCIPAL_UG,
            LEDGER_TIME,
            Error::InvalidDueDate,
        ),
        (
            &borrower,
            MIN_PRINCIPAL_UG,
            LEDGER_TIME - 1,
            Error::InvalidDueDate,
        ),
    ] {
        assert_eq!(
            client
                .mock_all_auths()
                .try_propose(&lender, party, &principal, &due),
            Err(Ok(error))
        );
        assert_eq!(env.to_ledger_snapshot(), before);
    }

    for (id, principal) in [(1, MIN_PRINCIPAL_UG), (2, 5_000_000)] {
        assert_eq!(
            client
                .mock_all_auths()
                .propose(&lender, &borrower, &principal, &due_ts),
            id
        );
        assert_eq!(client.get_loan(&id).remaining_ug, principal);
    }
}

#[test]
fn missing_or_exhausted_counter_never_restarts_allocation() {
    let (env, oracle, token) = setup();
    let rowtop = deploy(&env, &oracle, &token);
    let client = RowtopClient::new(&env, &rowtop);
    let lender = Address::generate(&env);
    let borrower = Address::generate(&env);
    let due_ts = LEDGER_TIME + 1;
    assert_eq!(
        client
            .mock_all_auths()
            .propose(&lender, &borrower, &MIN_PRINCIPAL_UG, &due_ts),
        1
    );

    env.as_contract(&rowtop, || {
        env.storage().persistent().remove(&DataKey::LastLoanId);
    });
    let before = env.to_ledger_snapshot();
    assert_eq!(
        client
            .mock_all_auths()
            .try_propose(&lender, &borrower, &MIN_PRINCIPAL_UG, &due_ts),
        Err(Ok(Error::MissingLoanCounter))
    );
    assert_eq!(env.to_ledger_snapshot(), before);

    env.as_contract(&rowtop, || {
        env.storage()
            .persistent()
            .set(&DataKey::LastLoanId, &(u64::MAX - 1));
    });
    assert_eq!(
        client
            .mock_all_auths()
            .propose(&lender, &borrower, &MIN_PRINCIPAL_UG, &due_ts),
        u64::MAX
    );
    let before = env.to_ledger_snapshot();
    assert_eq!(
        client
            .mock_all_auths()
            .try_propose(&lender, &borrower, &MIN_PRINCIPAL_UG, &due_ts),
        Err(Ok(Error::Overflow))
    );
    assert_eq!(env.to_ledger_snapshot(), before);
}

#[test]
fn loan_calls_extend_only_the_relevant_entries_at_the_ttl_threshold() {
    let (env, oracle, token) = setup();
    env.ledger().set_min_persistent_entry_ttl(20);
    env.ledger().set_max_entry_ttl(1_000);
    let rowtop = deploy(&env, &oracle, &token);
    let client = RowtopClient::new(&env, &rowtop);
    let lender = Address::generate(&env);
    let borrower = Address::generate(&env);
    let propose = || {
        client
            .mock_all_auths()
            .propose(&lender, &borrower, &MIN_PRINCIPAL_UG, &(LEDGER_TIME + 1))
    };
    let ttls = |id| {
        env.as_contract(&rowtop, || {
            (
                env.storage().instance().get_ttl(),
                env.storage().persistent().get_ttl(&DataKey::LastLoanId),
                env.storage().persistent().get_ttl(&DataKey::Loan(id)),
            )
        })
    };
    let id = propose();
    assert_eq!(ttls(id), (1_000, 1_000, 1_000));

    env.ledger().set_sequence_number(499);
    assert_eq!(client.get_loan(&id).status, LoanStatus::Proposed);
    assert_eq!(ttls(id), (501, 501, 501));

    env.ledger().set_sequence_number(500);
    assert_eq!(client.get_loan(&id).status, LoanStatus::Proposed);
    assert_eq!(ttls(id), (1_000, 500, 1_000));
    let second = propose();
    assert_eq!(second, id + 1);
    assert_eq!(ttls(second), (1_000, 1_000, 1_000));

    env.ledger().set_sequence_number(1_000);
    client.mock_all_auths().accept(&second);
    assert_eq!(ttls(second), (1_000, 500, 1_000));
    assert_eq!(ttls(id), (1_000, 500, 500));
}
