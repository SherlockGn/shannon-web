
mod error;
mod model;
mod references;
mod scan;

use napi::bindgen_prelude::AsyncTask;
use napi::{Env, Error as NapiError, Result as NapiResult, Status, Task};
use napi_derive::napi;

/// Map a scanner error into something JS can catch.
fn to_napi(error: impl std::fmt::Display) -> NapiError {
    NapiError::new(Status::GenericFailure, error.to_string())
}

fn projects_json() -> NapiResult<String> {
    let projects = scan::list_projects().map_err(to_napi)?;
    serde_json::to_string(&projects).map_err(to_napi)
}

fn sessions_json(project_id: &str) -> NapiResult<String> {
    let sessions = scan::list_sessions(project_id).map_err(to_napi)?;
    serde_json::to_string(&sessions).map_err(to_napi)
}

pub struct ScanProjects;

impl Task for ScanProjects {
    type Output = String;
    type JsValue = String;

    /// Runs on a libuv worker thread, not the JS thread. rayon then fans this
    /// out again across every core from inside that worker.
    fn compute(&mut self) -> NapiResult<Self::Output> {
        projects_json()
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> NapiResult<Self::JsValue> {
        Ok(output)
    }
}

pub struct ScanSessions {
    project_id: String,
}

impl Task for ScanSessions {
    type Output = String;
    type JsValue = String;

    fn compute(&mut self) -> NapiResult<Self::Output> {
        sessions_json(&self.project_id)
    }

    fn resolve(&mut self, _env: Env, output: Self::Output) -> NapiResult<Self::JsValue> {
        Ok(output)
    }
}

/// Scan every project. Returns a Promise; the event loop stays free.
#[napi(ts_return_type = "Promise<string>")]
pub fn list_projects() -> AsyncTask<ScanProjects> {
    AsyncTask::new(ScanProjects)
}

/// Scan one project's sessions. Returns a Promise.
#[napi(ts_return_type = "Promise<string>")]
pub fn list_sessions(project_id: String) -> AsyncTask<ScanSessions> {
    AsyncTask::new(ScanSessions { project_id })
}

/// Parse every session in every project. This is the work that costs
/// something: ~140 MB of JSONL, rayon-parallel across all cores.
fn scan_all_json() -> NapiResult<String> {
    let projects = scan::list_projects().map_err(to_napi)?;
    let mut total = 0usize;
    for project in &projects {
        total += scan::list_sessions(&project.id).map_err(to_napi)?.len();
    }
    serde_json::to_string(&serde_json::json!({
        "projects": projects.len(),
        "sessions": total,
    }))
    .map_err(to_napi)
}

pub struct ScanAll;

impl Task for ScanAll {
    type Output = String;
    type JsValue = String;
    fn compute(&mut self) -> NapiResult<Self::Output> {
        scan_all_json()
    }
    fn resolve(&mut self, _env: Env, output: Self::Output) -> NapiResult<Self::JsValue> {
        Ok(output)
    }
}

/// Full scan on a libuv worker. The event loop keeps ticking.
#[napi(ts_return_type = "Promise<string>")]
pub fn scan_all() -> AsyncTask<ScanAll> {
    AsyncTask::new(ScanAll)
}

#[napi]
pub fn scan_all_blocking() -> NapiResult<String> {
    scan_all_json()
}
