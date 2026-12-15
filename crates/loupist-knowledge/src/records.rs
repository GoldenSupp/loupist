use crate::{fingerprint, scope::Session, Actor, Error, Pin, Result};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

/// The host attests to an original, complete record and its permitted use before writing.
/// Never construct this wrapper from tool input. A digest alone cannot prove authorship.
pub struct VerifiedOriginal(pub Original);

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Original {
    pub pin: Pin,
    pub attribution: String,
    pub published_us: i64,
    pub observed_us: i64,
    pub fetched_us: i64,
}

pub(crate) fn text(value: &str) -> Result<()> {
    if value.trim().is_empty() || value.len() > 256 || value.chars().any(char::is_control) {
        return Err(Error::Invalid);
    }
    Ok(())
}

pub(crate) fn currency(code: &str) -> Result<()> {
    if !(3..=16).contains(&code.len())
        || !code.as_bytes()[0].is_ascii_uppercase()
        || !code
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
    {
        return Err(Error::Invalid);
    }
    Ok(())
}

pub(crate) fn now_us() -> Result<i64> {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| Error::Storage)?
        .as_micros()
        .try_into()
        .map_err(|_| Error::Storage)
}

impl Session<'_> {
    pub(crate) fn original<T: DeserializeOwned>(&self, source: &Original) -> Result<(T, String)> {
        if self.ctx.actor != Actor::User {
            return Err(Error::Denied);
        }
        text(&source.attribution)?;
        if !(0..=source.fetched_us).contains(&source.published_us)
            || !(0..=source.fetched_us).contains(&source.observed_us)
            || source.fetched_us > now_us()?
        {
            return Err(Error::Invalid);
        }
        let pin = &source.pin;
        let bytes = self.resolve(pin)?;
        let record = serde_json::from_str(&bytes).map_err(|_| Error::Invalid)?;
        // Route and surrounding JSON whitespace do not create new witnesses.
        let start = pin.selection.start as usize + (bytes.len() - bytes.trim_start().len());
        let end = start + bytes.trim().len();
        let witness = fingerprint("witness", (&pin.object, &pin.digest, start, end))?;
        Ok((record, witness))
    }

    pub(crate) fn shared_original<T: DeserializeOwned>(&self, raw: &str) -> Result<(T, Original)> {
        let mut source: Original = serde_json::from_str(raw).map_err(|_| Error::Storage)?;
        let bytes = self.resolve_shared(&mut source.pin)?;
        let record = serde_json::from_str(&bytes).map_err(|_| Error::Storage)?;
        Ok((record, source))
    }
}
