use super::*;
fn session_project(snapshot: &Value, session_id: &str) -> Option<String> {
    if session_id.is_empty() {
        return None;
    }
    let s = snapshot["sessions"]
        .as_array()?
        .iter()
        .find(|s| s["id"].as_str() == Some(session_id))?;
    s["folder"]
        .as_str()
        .or_else(|| s["cwd"].as_str())
        .or_else(|| s["project"].as_str())
        .map(str::to_owned)
}

fn enrich_sessions(user_sessions: &Value, snapshot: &Value) -> Vec<Value> {
    let mut by_id: HashMap<&str, &Value> = HashMap::new();
    if let Some(items) = snapshot["sessions"].as_array() {
        for item in items {
            if let Some(id) = item["id"].as_str() {
                by_id.insert(id, item);
            }
        }
    }
    user_sessions["sessions"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|row| {
            let mut row = row.clone();
            if let Some(id) = row["id"].as_str() {
                if let Some(full) = by_id.get(id) {
                    if let Some(obj) = row.as_object_mut() {
                        obj.insert("clientId".into(), full["clientId"].clone());
                        obj.insert("clientLabel".into(), full["client"].clone());
                        if obj.get("folder").is_none_or(Value::is_null) {
                            obj.insert(
                                "folder".into(),
                                full["folder"]
                                    .as_str()
                                    .or_else(|| full["cwd"].as_str())
                                    .map(|v| Value::String(v.to_owned()))
                                    .unwrap_or(Value::Null),
                            );
                        }
                    }
                }
            }
            row
        })
        .collect()
}

impl AgentMessages {
    pub(crate) fn poll_chat_replies(&self, snapshot: &Value) {
        self.chat_log
            .set_record_words(snapshot["settings"]["chatRecordWords"] != false);
        if !self.chat_log.has_pending() {
            return;
        }
        let query = self.query_until(Some(Instant::now() + crate::messages::LOOK_WAIT));
        let now = chrono::Utc::now().timestamp_millis();
        self.chat_log.poll_pending(snapshot, &query, now);
    }

    pub(crate) fn chat_list(&self) -> Result<Value, String> {
        let snapshot = self.snapshot()?;
        self.chat_log
            .set_record_words(snapshot["settings"]["chatRecordWords"] != false);
        let listing = self.as_user(|messaging, host| messaging.user_sessions(host))?;
        let sessions = enrich_sessions(&listing, &snapshot);
        let mut messages = self.chat_log.list();
        let projects: HashMap<_, _> = snapshot["sessions"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|s| {
                let path = s["folder"]
                    .as_str()
                    .or_else(|| s["cwd"].as_str())
                    .or_else(|| s["project"].as_str())?;
                Some((s["id"].as_str()?, path))
            })
            .collect();
        for msg in &mut messages {
            if msg.project.is_none() {
                msg.project = projects
                    .get(msg.from_session_id.as_str())
                    .or_else(|| projects.get(msg.to_session_id.as_str()))
                    .map(|s| s.to_string());
            }
        }
        Ok(json!({
            "messages": messages,
            "sessions": sessions,
            "starts": listing["starts"],
            "pendingIds": self.chat_log.pending_ids(),
            "stoppableIds": self.chat_log.stoppable_ids(),
            "activePendingBySession": self.chat_log.active_pending_by_session(),
            "previews": self.chat_log.previews(),
            "aliases": snapshot["settings"]["agentAliases"],
            "seats": snapshot["settings"]["chatSeats"],
            "recordWords": snapshot["settings"]["chatRecordWords"] != false,
        }))
    }

    pub(crate) fn chat_models(&self) -> Result<Value, String> {
        self.as_user(|messaging, host| messaging.user_models(host.snapshot))
    }

    pub(crate) fn chat_start(&self, params: &Value) -> Result<Value, String> {
        let client = params["client"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Target agent is required")?;
        let text = params["text"].as_str().unwrap_or("").trim();
        if text.is_empty() {
            return Err("Initial prompt is empty".into());
        }
        let folder = params["folder"].as_str().unwrap_or("").trim().to_owned();
        let permission = params["permission"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let model = params["model"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let reasoning_effort = params["reasoningEffort"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let workspace_path = params["workspacePath"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .or_else(|| (!folder.is_empty()).then(|| folder.clone()));
        let workspace_id = params["workspaceId"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let init_only = params["initOnly"].as_bool().unwrap_or(false);

        let snapshot = self.snapshot()?;
        self.chat_log
            .set_record_words(snapshot["settings"]["chatRecordWords"] != false);

        let target = UserTarget::New {
            client: client.to_owned(),
            folder,
            permission,
            model,
            reasoning_effort,
            allow_folder: true,
        };
        let now = chrono::Utc::now().timestamp_millis();
        let receipt =
            self.as_user(|messaging, host| messaging.user_send(&target, text, host, now))??;

        let state_str = receipt["state"].as_str().unwrap_or("refused");
        let reason = receipt["reason"].as_str().map(str::to_owned);
        let session_id = receipt["sessionId"]
            .as_str()
            .filter(|s| !s.is_empty())
            .unwrap_or("");
        let title = text
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .map(|l| l.chars().take(60).collect::<String>());

        let message = if state_str != "refused" {
            Some(self.chat_log.record_user_send_ex(
                client,
                session_id,
                title,
                workspace_path,
                workspace_id,
                init_only,
                text,
                None,
                None,
                Vec::new(),
                None,
                None,
                state_str,
                reason.clone(),
                now,
                Some(0),
            ))
        } else {
            None
        };

        Ok(json!({
            "ok": matches!(state_str, "started" | "queued" | "steered"),
            "state": state_str,
            "reason": reason,
            "sessionId": if session_id.is_empty() { Value::Null } else { Value::String(session_id.to_owned()) },
            "message": message,
            "receipt": receipt,
        }))
    }

    pub(crate) fn chat_send(&self, params: &Value) -> Result<Value, String> {
        let client = params["client"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Target agent is required")?;
        let session_id = params["sessionId"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Target session is required")?;
        let text = params["text"].as_str().unwrap_or("").trim();
        if text.is_empty() {
            return Err("Message text is empty".into());
        }
        let reply_to = params["replyTo"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let snapshot = self.snapshot()?;
        self.chat_log
            .set_record_words(snapshot["settings"]["chatRecordWords"] != false);

        // Capture current transcript cursor before sending so reply polling
        // only inspects rows appended after this message.
        let query = self.query_until(Some(Instant::now() + crate::messages::LOOK_WAIT));
        let read_cursor = || {
            query(
                "session_detail",
                json!({
                    "id": session_id,
                    "messageTail": true,
                    "messageLimit": 1,
                    "callLimit": 1,
                    QUERY_WAIT_MS: 800,
                }),
            )
            .ok()
            .and_then(|v| v["endMessageCursor"].as_u64())
        };
        let baseline_cursor = read_cursor().or_else(read_cursor);

        let model = params["model"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let reasoning_effort = params["reasoningEffort"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let prefer_steer = params["preferSteer"].as_bool().unwrap_or(true);
        let batch_id = params["batchId"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let display_text = params["displayText"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let role = params["role"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let workspace_id = params["workspaceId"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned);
        let init_only = params["initOnly"].as_bool().unwrap_or(false);
        let attachments: Vec<Value> = params["attachments"]
            .as_array()
            .cloned()
            .unwrap_or_default();

        let target = UserTarget::Session {
            client: client.to_owned(),
            session_id: session_id.to_owned(),
            permission: None,
            model,
            reasoning_effort,
            prefer_steer,
        };
        let now = chrono::Utc::now().timestamp_millis();
        let receipt =
            self.as_user(|messaging, host| messaging.user_send(&target, text, host, now))??;

        let state_str = receipt["state"].as_str().unwrap_or("queued");
        let reason = receipt["reason"].as_str().map(str::to_owned);
        let resolved_id = receipt["sessionId"]
            .as_str()
            .filter(|s| !s.is_empty())
            .unwrap_or(session_id);
        let session_info = snapshot["sessions"]
            .as_array()
            .and_then(|arr| arr.iter().find(|s| s["id"].as_str() == Some(resolved_id)));
        let title = session_info
            .and_then(|s| s["title"].as_str())
            .map(str::to_owned);
        let project = session_project(&snapshot, resolved_id);

        let message = self.chat_log.record_user_send_ex(
            client,
            resolved_id,
            title,
            project,
            workspace_id,
            init_only,
            text,
            display_text,
            batch_id,
            attachments,
            role,
            reply_to,
            state_str,
            reason,
            now,
            baseline_cursor,
        );
        Ok(json!({
            "message": message,
            "tracking": baseline_cursor.is_some(),
            "receipt": receipt,
        }))
    }

    pub(crate) fn chat_stop(&self, params: &Value) -> Result<Value, String> {
        let client = params["client"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Target agent is required")?;
        let session_id = params["sessionId"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or("Target session is required")?;
        let message_id = params["messageId"]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let expected_turn_id = match self
            .chat_log
            .stop_target_check(client, session_id, message_id)
        {
            Ok(turn_id) => turn_id,
            Err(reason) => {
                return Ok(json!({
                    "ok": false,
                    "state": "refused",
                    "reason": reason,
                    "sessionId": session_id,
                }))
            }
        };
        let now = chrono::Utc::now().timestamp_millis();
        let res = self.as_user(|messaging, host| {
            messaging.user_stop(client, session_id, expected_turn_id, host, now)
        })??;
        if res["ok"] == true {
            if let Some(mid) = message_id {
                self.chat_log.mark_interrupted(mid);
            }
        }
        Ok(res)
    }

    pub(crate) fn delete_unused_attachment(&self, path: &str) -> Result<Value, String> {
        let guard = self
            .chat_log
            .state
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        let target = Path::new(path);
        let referenced = guard
            .records
            .iter()
            .filter(|r| !r.deleted)
            .flat_map(|r| &r.attachments)
            .filter_map(|a| a["path"].as_str())
            .any(|p| {
                // Managed screenshots have unique generated file names. Fail closed
                // on matching names without doing network I/O under the store lock.
                Path::new(p)
                    .file_name()
                    .zip(target.file_name())
                    .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
            });
        if referenced || !guard.pending.is_empty() {
            return Ok(json!({"deleted":false}));
        }
        crate::workspace_attachments::delete_managed_attachment(path)
    }

    pub(crate) fn chat_delete_batch(&self, params: &Value) -> Result<Value, String> {
        let ids = Vec::<&str>::deserialize(&params["ids"]).map_err(|e| e.to_string())?;
        if ids.len() > MAX_MESSAGES_RETURNED {
            return Err("Too many messages".into());
        }
        let deleted = self
            .chat_log
            .delete_many(&ids, chrono::Utc::now().timestamp_millis())?;
        Ok(json!({"deleted":deleted}))
    }

    pub(crate) fn chat_delete(&self, id: &str) -> Result<Value, String> {
        let now = chrono::Utc::now().timestamp_millis();
        let removed = self.chat_log.delete_one(id, now)?;
        Ok(json!({ "deleted": removed }))
    }

    pub(crate) fn chat_clear(&self) -> Result<Value, String> {
        let now = chrono::Utc::now().timestamp_millis();
        self.chat_log.clear_all(now)?;
        Ok(json!({ "cleared": true }))
    }
}
