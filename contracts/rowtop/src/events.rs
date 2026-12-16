use soroban_sdk::{Address, contractevent};

use crate::LoanStatus;

#[contractevent(topics = ["proposed"])]
pub struct Proposed {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub borrower: Address,
    pub principal_ug: i128,
    pub remaining_ug: i128,
    pub due_ts: u64,
    pub status: LoanStatus,
    pub amount: i128,
    pub ledger_ts: u64,
}

#[contractevent(topics = ["accepted"])]
pub struct Accepted {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub borrower: Address,
    pub remaining_ug: i128,
    pub status: LoanStatus,
    pub amount: i128,
    pub ledger_ts: u64,
}

#[contractevent(topics = ["funded"])]
pub struct Funded {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub borrower: Address,
    pub principal_ug: i128,
    pub remaining_ug: i128,
    pub status: LoanStatus,
    pub amount: i128,
    pub price: i128,
    pub price_decimals: u32,
    pub price_ts: u64,
    pub ledger_ts: u64,
}

#[contractevent(topics = ["repaid"])]
pub struct Repaid {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub borrower: Address,
    pub ug_paid: i128,
    pub remaining_ug: i128,
    pub status: LoanStatus,
    pub amount: i128,
    pub price: i128,
    pub price_decimals: u32,
    pub price_ts: u64,
    pub ledger_ts: u64,
}

#[contractevent(topics = ["forgiven"])]
pub struct Forgiven {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub borrower: Address,
    pub ug_forgiven: i128,
    pub remaining_ug: i128,
    pub status: LoanStatus,
    pub amount: i128,
    pub ledger_ts: u64,
}

#[contractevent(topics = ["cancelled"])]
pub struct Cancelled {
    #[topic]
    pub loan_id: u64,
    pub lender: Address,
    pub borrower: Address,
    pub principal_ug: i128,
    pub remaining_ug: i128,
    pub status: LoanStatus,
    pub amount: i128,
    pub ledger_ts: u64,
}
