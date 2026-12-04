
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

impl Serialize for AppError {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

/// Shorthand for the rest of the crate: `Result<Vec<Project>>`.
pub type Result<T> = std::result::Result<T, AppError>;
