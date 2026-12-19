//! A new session started with the person's words from the HUD.
use super::*;

impl Messaging {
    #[allow(clippy::too_many_arguments)]
    pub(super) fn user_start(
        &mut self,
        client: &str,
        folder: &str,
        permission: Option<&str>,
        model: Option<&str>,
        reasoning_effort: Option<&str>,
        allow_folder: bool,
        text: &str,
        surface: &Surface,
        host: &Host<'_>,
        now: i64,
    ) -> Result<Value> {
        let language = language(host.snapshot);
        if !offers(client) {
            return Ok(refused(&words::other_client(language)));
        }
        if let Some(reason) = self.user_client_off(client, Use::Starts, host.snapshot, language) {
            return Ok(refused(&reason));
        }
        let provider = provider(client);
        let mut kept = self.preferences.start_folders.clone();
        if let Some(workspaces) = host.snapshot["settings"]["workspaces"].as_array() {
            for ws in workspaces {
                if let Some(p) = ws["path"].as_str().filter(|s| !s.trim().is_empty()) {
                    kept.push(p.to_owned());
                }
                if let Some(extras) = ws["extraPaths"].as_array() {
                    for ex in extras.iter().filter_map(Value::as_str) {
                        if !ex.trim().is_empty() {
                            kept.push(ex.to_owned());
                        }
                    }
                }
            }
        }
        let trimmed_folder = folder.trim();
        if allow_folder && !trimmed_folder.is_empty() && std::path::Path::new(trimmed_folder).is_dir() {
            kept.push(trimmed_folder.to_owned());
        }
        let offers = self
            .starts
            .offers_kept(&all_sessions(host.snapshot), By::Here, &kept);
        let Some(offer) = offers.iter().find(|offer| offer.provider == provider) else {
            return Ok(refused(&if client == "deepseek" {
                words::deepseek_cannot_start(language)
            } else {
                words::cannot_start(language, client)
            }));
        };
        let effective_folder = if client == "antigravity" {
            ""
        } else {
            trimmed_folder
        };
        let known = self.starts.offered_named(effective_folder, &offer.folders);
        let offered = if effective_folder.is_empty() {
            offer.without_folder
        } else {
            known.is_some()
        };
        if !offered {
            return Ok(refused(&words::folder(
                language,
                effective_folder,
                &offer.folders,
            )));
        }
        let folder = known.unwrap_or_else(|| effective_folder.to_owned());
        let (resolved_model, resolved_effort) =
            match self.resolve_user_model(client, model, reasoning_effort, false, language) {
                Ok(pair) => pair,
                Err(reason) => return Ok(refused(&reason)),
            };
        let receipt = self.starts.start_as(
            StartRequest {
                provider,
                request_id: uuid::Uuid::new_v4().to_string(),
                text: text.to_owned(),
                folder,
                title: Some(title_of(text)),
                model: resolved_model,
                reasoning_effort: resolved_effort,
                app: (client == "antigravity")
                    .then_some(agent_hud_platform::delivery::StartApp::Desktop),
                permission: permission.map(str::to_owned),
            },
            &offers,
            By::Here,
        );
        Ok(match receipt {
            Ok(receipt) => {
                self.clients.started(&receipt, surface, now);
                if receipt.handoff_pending {
                    (self.follow)(receipt.clone());
                }
                let state = match receipt.state.as_str() {
                    "started" => "started",
                    "uncertain" => "uncertain",
                    _ => "refused",
                };
                if state != "refused" {
                    let newcomer = Party {
                        client: client.to_owned(),
                        session_id: receipt.session_id.clone().unwrap_or_default(),
                        title: None,
                    };
                    (self.fly)(person_flight(&newcomer, true));
                }
                json!({
                    "state": state,
                    "reason": receipt.reason.as_deref().map(plain),
                    "sessionId": receipt.session_id,
                })
            }
            Err(error) => refused(&plain(&error.to_string())),
        })
    }
}

/// A new session's title: the words' first line that says something, at
/// most 80 characters.
fn title_of(text: &str) -> String {
    let line = text
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or_default();
    line.chars().take(80).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_is_the_first_line_that_says_something() {
        assert_eq!(
            title_of("\n  \n  Fix the toggle row  \nmore"),
            "Fix the toggle row"
        );
        assert_eq!(title_of(&"x".repeat(200)).chars().count(), 80);
    }
}
