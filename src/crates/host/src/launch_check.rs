//! The check at launch: for every brand with an engine on this computer,
//! whether what Agent HUD puts into it (its hooks, its plugin, its observer,
//! the HUD tools: the brand's fittings) is there, adding what is missing, and
//! one result the person is shown in Settings. Nothing here is a setting:
//! all of it goes in by default (owner, 2026-12-05), into the brands that
//! are on.
//!
//! Each fitting stands one of: there; added now; ours but older than this
//! copy, which only a write that failed leaves (hooks are brought up to the
//! copy that launched in every client, Codex too: owner, 2026-12-11);
//! turned off by the person in the client; or failed. The last three carry the one fix a button runs (`fix`): install,
//! update or turn on. Nothing the person turned off is turned on without
//! that button (owner, 2026-12-06).
//!
//! The hooks go in when the app starts (`Runtime::delegate_hook_owner`);
//! this reads how that went. A plugin and the HUD tools go in here, through
//! the same owners the Settings buttons use.
use agent_hud_runtime::brand::model::{self as brand, Fitting};
use agent_hud_runtime::l10n::tr;
use serde_json::{json, Value};
use std::sync::{Mutex, PoisonError, TryLockError};
use std::time::Instant;
use tauri::{Emitter, Manager};
#[path = "launch_check/tools.rs"]
mod tools;
use tools::{note_tools_added, tools};

/// Hold the gate across installation and publication. Only blocking workers
/// wait for it. The settings window can always read status immediately.
#[derive(Default)]
pub struct LaunchCheck(Mutex<Option<(Instant, Value)>>);

/// How one fitting of one brand stands.
enum Outcome {
    /// It was there already.
    There,
    /// It was missing or older and went in now.
    Added,
    /// Ours but older than this copy, left as it is until the person asks.
    Older(String),
    /// The person turned it off in the client.
    Off(String),
    /// Agent HUD added it before and the person took it out since: it
    /// goes in again only by the button.
    Removed(String),
    /// It is not there, and why.
    Failed(String),
    /// In place, but sessions running now cannot use it, and why: nothing
    /// here fixes that.
    Cut(String),
}

impl Outcome {
    fn of(result: Result<bool, String>) -> Self {
        match result {
            Ok(false) => Self::There,
            Ok(true) => Self::Added,
            Err(error) => Self::Failed(error),
        }
    }
    fn row(self, brand: &brand::Brand, fitting: Fitting) -> Value {
        let (state, note, fix) = match self {
            Self::There => ("there", None, None),
            Self::Added => ("added", None, None),
            Self::Older(note) => ("older", Some(note), Some("update")),
            Self::Off(note) => ("off", Some(note), Some("enable")),
            Self::Removed(note) => ("removed", Some(note), Some("install")),
            Self::Failed(error) => ("failed", Some(error), Some("install")),
            Self::Cut(note) => ("cut", Some(note), None),
        };
        // What running sessions need to take it, once it went in or changed.
        let after = (!matches!(state, "there" | "cut" | "off" | "removed"))
            .then(|| after(brand.id, fitting));
        json!({"brand": brand.id, "name": brand.name, "fitting": fitting,
            "state": state, "note": note, "fix": fix, "after": after})
    }
}

/// What the person does for running sessions to take a fitting that went in
/// or changed.
fn after(brand: &str, fitting: Fitting) -> String {
    match (brand, fitting) {
        ("claude", Fitting::Plugin) => {
            tr!("Claude Code sessions already running use it once you run /reload-plugins in them, or start them again.")
        }
        ("deepseek", Fitting::Plugin) => tr!("Restart DeepSeek Harness to load it."),
        (brand, Fitting::Hooks) if agent_hud_runtime::hooks::asks_again(brand) => {
            agent_hud_runtime::hooks::setup_step(brand).unwrap_or_default()
        }
        _ => tr!("Sessions already running take it after they restart."),
    }
}

/// Runs the check in the background and tells the Settings window when it
/// is done.
pub(crate) fn run(app: &tauri::AppHandle) {
    let requested = Instant::now();
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<LaunchCheck>();
        let mut last = state.0.lock().unwrap_or_else(PoisonError::into_inner);
        state.0.clear_poison();
        // Startup, a plugin or several quick requests may all ask at once.
        // A check that started after this request already reads the state it asks about.
        if already_checked(&last, requested).is_none() {
            check_and_publish(&app, &mut last);
        }
    });
}

/// A check whose read started at `started` (after `requested`) already answers it.
/// Completion time is not enough: a check begun before the request may have
/// sampled state the person has since changed.
fn already_checked(
    last: &Option<(Instant, Value)>,
    requested: Instant,
) -> Option<Value> {
    last.as_ref()
        .filter(|(started, _)| *started >= requested)
        .map(|(_, result)| result.clone())
}

fn check_and_publish(app: &tauri::AppHandle, last: &mut Option<(Instant, Value)>) -> Value {
    let started = Instant::now();
    let result = check(app);
    *last = Some((started, result.clone()));
    let _ = app.emit("agents:launch-check", &result);
    result
}

/// How one fitting stands, by `look`. The demo leaves the person's clients
/// alone: it looks into none of them, where looking adds what is missing,
/// and shows every fitting in place.
fn stands(demo: bool, look: impl FnOnce() -> Outcome) -> Outcome {
    if demo {
        Outcome::There
    } else {
        look()
    }
}

fn check(app: &tauri::AppHandle) -> Value {
    let demo = crate::demo::leaves_clients_alone(app).is_err();
    if !demo && app.state::<crate::HostOptions>().canonical_executable.is_none() {
        return json!({"at": chrono::Utc::now().to_rfc3339(), "rows": [], "brands": [], "monitorOnly": true});
    }
    let rows = agent_hud_runtime::brand_rows(&json!({})).unwrap_or(Value::Null);
    let here = |id: &str| {
        let row = rows
            .as_array()
            .into_iter()
            .flatten()
            .find(|row| row["id"] == id);
        row.is_some_and(|row| row["here"] == true)
    };
    let service = app.try_state::<super::service::Service>();
    let on = |id: &str| {
        service.as_ref().is_none_or(|service| {
            let backend = service
                .backend
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            backend.runtime.agent_on(id)
        })
    };
    let hooks = service.as_ref().filter(|_| !demo).map(|service| {
        let hooks = service.hooks.lock().unwrap_or_else(PoisonError::into_inner);
        hooks.status(true)
    });
    let mut all = Vec::new();
    for brand in brand::ALL
        .iter()
        .filter(|brand| here(brand.id) && on(brand.id))
    {
        for fitting in agent_hud_runtime::brand_fittings(brand) {
            let outcome = stands(demo, || match fitting {
                Fitting::Hooks | Fitting::Observer => hooks_outcome(hooks.as_ref(), brand),
                Fitting::Plugin => plugin(app, brand.id),
                Fitting::Tools => tools(app, brand),
            });
            all.push(outcome.row(brand, fitting));
        }
    }
    let brands = summary(&all);
    json!({"at": chrono::Utc::now().to_rfc3339(), "rows": all, "brands": brands})
}

/// For each brand with something wrong, the one row its page shows, with
/// the one button: older first, then failed; last a note that running
/// sessions cannot use one, which has no button. A fitting the person
/// turned off or took out is not wrong.
fn summary(rows: &[Value]) -> Vec<Value> {
    let mut brands: Vec<Value> = Vec::new();
    // What the person turned off or took out is their choice, not a
    // problem: its row keeps its button, and the brand is not flagged.
    let rank = |state: &Value| match state.as_str() {
        Some("older") => 1,
        Some("failed") => 2,
        Some("cut") => 3,
        _ => 4,
    };
    for row in rows.iter().filter(|row| rank(&row["state"]) < 4) {
        match brands.iter_mut().find(|kept| kept["brand"] == row["brand"]) {
            Some(kept) if rank(&row["state"]) < rank(&kept["state"]) => *kept = row.clone(),
            Some(_) => {}
            None => brands.push(row.clone()),
        }
    }
    brands
}

/// How a brand's hooks went in when the app started.
fn hooks_outcome(status: Option<&Value>, brand: &brand::Brand) -> Outcome {
    let Some(status) = status else {
        return Outcome::Failed(tr!("Agent HUD's hooks are not running"));
    };
    let mut rows = status["clients"].as_array().into_iter().flatten();
    let row = rows.find(|row| row["source"] == brand.id);
    let notice = |row: Option<&Value>| {
        row.and_then(|row| row["notice"].as_str())
            .or(status["notice"].as_str())
            .map(str::to_owned)
            .unwrap_or_else(|| tr!("The hooks are not in its settings"))
    };
    match row {
        Some(row) if row["installed"] == true => Outcome::There,
        // Left as they are: updating them has the client ask for a review.
        Some(row)
            if row["state"] == "older" && agent_hud_runtime::hooks::asks_again(brand.id) =>
        {
            Outcome::Older(tr!(
                "Agent HUD's hooks in {{name}} are from an older version. Updating them makes {{name}} ask you to review them again before it runs them.",
                name = brand.name
            ))
        }
        row => Outcome::Failed(notice(row)),
    }
}

fn plugin(app: &tauri::AppHandle, brand: &str) -> Outcome {
    match brand {
        "claude" => {
            if super::claude_plugin::standing(app).1 {
                return Outcome::Off(tr!("Claude Code has Agent HUD's plugin turned off, so messages to Claude Code sessions do not arrive. Turn it on in Claude Code's plugins."));
            }
            let outcome = Outcome::of(super::claude_plugin::ensure(app));
            match (&outcome, super::claude_plugin::standing(app).0.as_deref()) {
                (Outcome::Failed(_), _) => outcome,
                (_, Some("update")) => Outcome::Older(tr!(
                    "Claude Code runs an older Agent HUD plugin than this version's."
                )),
                _ => outcome,
            }
        }
        "deepseek" => match Outcome::of(super::deepseek_plugin::ensure(app)) {
            Outcome::There if super::deepseek_plugin::unloaded(app) => Outcome::Cut(tr!("DeepSeek Harness is open but has not loaded Agent HUD's plugin, so its sessions can't receive messages. Restart DeepSeek Harness. If this stays, it keeps its data in a folder Agent HUD doesn't know.")),
            outcome => outcome,
        },
        _ => Outcome::Failed(tr!("Agent HUD has no plugin for this agent")),
    }
}

/// Runs the fix a row offers (`fix`) for one fitting of one brand, as the
/// person asked with its button.
fn fix(app: &tauri::AppHandle, brand: &str, fitting: Fitting, fix: &str) -> Result<(), String> {
    crate::demo::leaves_clients_alone(app)?;
    match (fitting, fix) {
        (Fitting::Plugin, _) if brand == "claude" => {
            super::claude_plugin::act(app, fix).map(|_| ())
        }
        (Fitting::Plugin, _) if brand == "deepseek" => {
            super::deepseek_plugin::ensure(app).map(|_| ())
        }
        (Fitting::Tools, "enable") => super::mcp_clients::turn_on(app, brand),
        (Fitting::Tools, _) => super::mcp_clients::ensure(app, brand).map(|added| {
            note_tools_added(brand);
            // The check after it reads whether a running Harness loaded them.
            if added && brand == "deepseek" {
                super::deepseek_plugin::tools_cut(app, true);
            }
        }),
        (Fitting::Hooks | Fitting::Observer, _) => {
            let service = app
                .try_state::<super::service::Service>()
                .ok_or_else(|| tr!("Agent HUD's hooks are not running"))?;
            let mut hooks = service.hooks.lock().unwrap_or_else(PoisonError::into_inner);
            if fitting == Fitting::Hooks {
                hooks.update_client(brand)
            } else {
                hooks.set_enabled(true)
            }
        }
        _ => Err("Unknown fix".into()),
    }
}

/// The last check's result (`status`), a new check (`run`), or one row's
/// fix and then a new check (`fix`, naming `brand`, `fitting` and the
/// row's `fix`), for the Settings window alone: null while the first check
/// is still running. A fix answers the check with what running sessions need
/// to take it (`after`).
#[tauri::command]
pub async fn native_launch_check(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    action: String,
    brand: Option<String>,
    fitting: Option<Fitting>,
    fix: Option<String>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("The launch check is shown in Settings".into());
    }
    match action.as_str() {
        "status" => {
            let state = app.state::<LaunchCheck>();
            let last = match state.0.try_lock() {
                Ok(last) => last,
                Err(TryLockError::WouldBlock) => return Ok(Value::Null),
                Err(TryLockError::Poisoned(_)) => return Err("Launch check interrupted".into()),
            };
            Ok(last.as_ref().map_or(Value::Null, |(_, result)| result.clone()))
        }
        "run" | "fix" => {
            let requested = Instant::now();
            tauri::async_runtime::spawn_blocking(move || {
                let state = app.state::<LaunchCheck>();
                let mut last = state.0.lock().unwrap_or_else(PoisonError::into_inner);
                state.0.clear_poison();
                if action == "fix" {
                    let brand = brand.ok_or("A fix names its brand")?;
                    let fitting = fitting.ok_or("A fix names its fitting")?;
                    let what = fix.ok_or("A fix names what it does")?;
                    self::fix(&app, &brand, fitting, &what)?;
                    let mut result = check_and_publish(&app, &mut last);
                    result["after"] = json!(after(&brand, fitting));
                    return Ok(result);
                }
                // A check that started while we waited already did the work.
                if let Some(result) = already_checked(&last, requested) {
                    return Ok(result);
                }
                Ok(check_and_publish(&app, &mut last))
            })
            .await
            .map_err(|error| error.to_string())?
        }
        _ => Err("Unknown launch check action".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_brand_shows_its_one_row_older_first_and_what_the_person_turned_off_is_no_problem() {
        let row = |brand: &str, state: &str| json!({"brand": brand, "state": state});
        let rows = [
            row("codex", "there"),
            row("codex", "failed"),
            row("codex", "older"),
            row("claude", "added"),
            row("claude", "off"),
            row("kimi", "there"),
        ];
        let brands = summary(&rows);
        // Claude's plugin, turned off by the person, is not flagged.
        assert_eq!(brands.len(), 1);
        assert_eq!(brands[0]["state"], "older");
    }

    /// Looking into a client installs what is missing from this copy's
    /// folder. A demo that did so moved Claude Code's plugin to its own
    /// folder, and the product running beside it lost every Claude session.
    #[test]
    fn the_demo_shows_every_fitting_in_place_and_looks_into_no_client() {
        let shown = stands(true, || panic!("the demo looked into a client"));
        assert!(matches!(shown, Outcome::There));
        let found = stands(false, || Outcome::Added);
        assert!(matches!(found, Outcome::Added));
    }

    #[test]
    fn a_check_started_after_the_request_answers_requests_made_while_it_ran() {
        let requested = Instant::now();
        let result = json!({"at": "done"});
        assert!(already_checked(&None, requested).is_none());
        let before = Some((
            requested.checked_sub(std::time::Duration::from_millis(1)).unwrap(),
            result.clone(),
        ));
        assert!(already_checked(&before, requested).is_none());
        let at_request = Some((requested, result.clone()));
        assert_eq!(already_checked(&at_request, requested), Some(result.clone()));
        let after = Some((
            requested + std::time::Duration::from_millis(1),
            result.clone(),
        ));
        assert_eq!(already_checked(&after, requested), Some(result));
    }
}
