#![no_std]

use soroban_sdk::contract;

pub mod oracle;

#[contract]
pub struct Rowtop;

#[cfg(test)]
mod tests;
