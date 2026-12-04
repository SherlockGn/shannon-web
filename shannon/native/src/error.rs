//! A single error type for everything a command can fail with.
//!
//! Two traits are doing the work here:
//!   * `thiserror::Error` generates the `Display` impl from the `#[error(...)]`
//!     attributes, plus the `From` conversions for `#[from]` fields — that is
//!     what lets `?` turn an `io::Error` into an `AppError` automatically.
//!   * `Serialize` is what Tauri requires of a command's error type, so the
//!     message can be rejected into the frontend's `catch` block.

use serde::{Serialize, Serializer};

#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("could not locate a home directory for the current user")]
    NoHomeDir,

    #[error("Claude data directory not found at {0}")]
    NoClaudeDir(String),

    #[error("unknown project: {0}")]
    UnknownProject(String),

    #[error("{0}")]
    Io(#[from] std::io::Error),
}

/// Serialize as a plain string; the frontend only ever shows the message.
///
/// Note the fully-qualified `std::result::Result`: the `Result<T>` alias below
/// takes one parameter and would shadow the two-parameter std type here.
impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// Shorthand for the rest of the crate: `Result<Vec<Project>>`.
pub type Result<T> = std::result::Result<T, AppError>;
