use crate::{Error, oracle::PriceData};

const TROY_OUNCE_FACTOR: i128 = 311_034_768;
const USDC_TO_UG_EXPONENT: u32 = 8;
// Includes Reflector's 14 decimals while leaving headroom for amount multiplication.
const MAX_ORACLE_DECIMALS: u32 = 18;

/// One XAU price and its scale, shared by both conversions.
pub struct PriceSnapshot {
    data: PriceData,
    decimals: u32,
}

impl PriceSnapshot {
    pub(crate) fn new(data: PriceData, decimals: u32) -> Result<Self, Error> {
        if data.price <= 0 {
            return Err(Error::InvalidPrice);
        }
        if decimals > MAX_ORACLE_DECIMALS {
            return Err(Error::UnsupportedDecimals);
        }
        Ok(Self { data, decimals })
    }

    pub fn data(&self) -> &PriceData {
        &self.data
    }

    pub fn decimals(&self) -> u32 {
        self.decimals
    }

    /// Converts 10^-7 USDC units to micrograms, rounding down.
    pub fn usdc_to_ug(&self, amount: i128) -> Result<i128, Error> {
        if amount < 0 {
            return Err(Error::NegativeAmount);
        }
        let (gold, price) = self.factors()?;
        let numerator = amount.checked_mul(gold).ok_or(Error::Overflow)?;
        numerator.checked_div(price).ok_or(Error::InvalidPrice)
    }

    /// Converts micrograms to 10^-7 USDC units, rounding up.
    pub fn ug_to_usdc(&self, amount_ug: i128) -> Result<i128, Error> {
        if amount_ug < 0 {
            return Err(Error::NegativeAmount);
        }
        let (gold, price) = self.factors()?;
        let numerator = amount_ug.checked_mul(price).ok_or(Error::Overflow)?;
        let quotient = numerator.checked_div(gold).ok_or(Error::InvalidPrice)?;
        let remainder = numerator.checked_rem(gold).ok_or(Error::InvalidPrice)?;
        quotient
            .checked_add(i128::from(remainder != 0))
            .ok_or(Error::Overflow)
    }

    fn factors(&self) -> Result<(i128, i128), Error> {
        // Cancel the common power of ten before multiplying to keep intermediates smaller.
        let scale = 10_i128
            .checked_pow(self.decimals.abs_diff(USDC_TO_UG_EXPONENT))
            .ok_or(Error::Overflow)?;
        if self.decimals >= USDC_TO_UG_EXPONENT {
            let gold = TROY_OUNCE_FACTOR
                .checked_mul(scale)
                .ok_or(Error::Overflow)?;
            Ok((gold, self.data.price))
        } else {
            let price = self.data.price.checked_mul(scale).ok_or(Error::Overflow)?;
            Ok((TROY_OUNCE_FACTOR, price))
        }
    }
}
