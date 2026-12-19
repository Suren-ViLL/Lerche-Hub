use super::*;
fn session_state<'a>(snapshot: &'a Value, session_id: &str) -> Option<&'a str> {
    snapshot["sessions"]
        .as_array()?
        .iter()
        .find(|s| s["id"].as_str() == Some(session_id))
        .and_then(|s| s["state"].as_str())
}

fn row_turn_value(row: &Value) -> Option<&Value> {
    row.get("turnId")
        .filter(|v| !v.is_null())
        .or_else(|| row.get("turn").filter(|v| !v.is_null()))
}

fn row_turn_string(val: &Value) -> Option<String> {
    match val {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

fn stable_prompt_key(row: &Value, baseline_cursor: Option<u64>, idx: usize) -> String {
    if let Some(id) = row.get("id").and_then(|v| match v {
        Value::String(s) if !s.is_empty() => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        _ => None,
    }) {
        return format!("id:{id}");
    }
    if let Some(tid) = row_turn_value(row).and_then(row_turn_string) {
        return format!("turn:{tid}");
    }
    format!(
        "pos:{}:{idx}",
        baseline_cursor.map_or_else(|| "tail".into(), |c| c.to_string())
    )
}

fn unwrap_known_prompt_envelope(text: &str) -> &str {
    let trimmed = text.trim();
    for (open, close) in [
        ("<USER_REQUEST>", "</USER_REQUEST>"),
        ("<user_message>", "</user_message>"),
    ] {
        if let Some(rest) = trimmed.strip_prefix(open) {
            if let Some(inner) = rest.strip_suffix(close) {
                return inner.trim();
            }
        }
    }
    trimmed
}

/// Cursor checkpoints are private to a pending message. No tool payloads or
/// previously visited pages are retained while waiting for the next poll.
#[derive(Clone, Debug, Default)]
pub(super) struct Scan {
    cursor: Option<u64>,
    key: Option<String>,
    turn: Option<String>,
    pub(super) body: String,
    answered: bool,
    ended: bool,
}

impl Scan {
    fn consume(
        &mut self,
        rows: &[Value],
        prompt: &str,
        cursor: Option<u64>,
        taken: &HashSet<String>,
        keep: bool,
    ) {
        let needle = prompt.trim().replace("\r\n", "\n");
        for (idx, row) in rows.iter().enumerate() {
            if self.ended {
                break;
            }
            let turn = row_turn_value(row).and_then(row_turn_string);
            let user = row["role"] == "user" && row["isPrompt"] != false;
            if self.key.is_none() {
                if !user || needle.is_empty() {
                    continue;
                }
                let text = row["text"]
                    .as_str()
                    .unwrap_or("")
                    .trim()
                    .replace("\r\n", "\n");
                if text != needle && unwrap_known_prompt_envelope(&text) != needle {
                    continue;
                }
                let key = stable_prompt_key(row, cursor, idx);
                if taken.contains(&key) {
                    continue;
                }
                self.key = Some(key);
                self.turn = turn;
                continue;
            }
            if user || (self.turn.is_some() && turn.is_some() && turn != self.turn) {
                self.ended = true;
                break;
            }
            if row["role"] != "assistant" || !row["toolCall"].is_null() {
                continue;
            }
            let Some(text) = row["text"]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            self.answered = true;
            if keep && self.body.len() < MAX_WORDS_BYTES {
                if !self.body.is_empty() {
                    self.body.push_str("\n\n");
                }
                self.body.push_str(&truncate_words(text));
                if self.body.len() > MAX_WORDS_BYTES {
                    self.body = truncate_words(&self.body);
                }
            }
        }
    }
}

#[cfg(test)]
pub(super) fn extract_reply_from_rows_unclaimed(
    rows: &[Value],
    prompt: &str,
    cursor: Option<u64>,
    taken: &HashSet<String>,
) -> Option<(String, Option<String>, String)> {
    let mut scan = Scan::default();
    scan.consume(rows, prompt, cursor, taken, true);
    scan.answered
        .then(|| (scan.key.unwrap(), scan.turn, scan.body))
}
#[cfg(test)]
pub(super) fn extract_reply_from_rows(rows: &[Value], prompt: &str) -> Option<String> {
    extract_reply_from_rows_unclaimed(rows, prompt, None, &HashSet::new()).map(|t| t.2)
}

impl ChatLog {
    /// - single-flight guarded so concurrent callers never duplicate queries
    /// - matches duplicate identical prompts 1-to-1 in chronological order
    /// - while `running`, updates in-memory live previews without touching JSONL
    /// - once `idle`, finalizes the assistant's reply once into JSONL.
    pub(crate) fn poll_pending(
        &self,
        snapshot: &Value,
        query: &dyn Fn(&str, Value) -> Result<Value, String>,
        now: i64,
    ) {
        if self
            .polling
            .compare_exchange(false, true, Ordering::Acquire, Ordering::Relaxed)
            .is_err()
        {
            return;
        }
        let _guard = PollGuard(&self.polling);

        let (pending, mut claimed_map) = {
            let mut guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            guard
                .pending
                .retain(|p| now.saturating_sub(p.sent_at_ms) <= PENDING_REPLY_TTL_MS);
            let active_ids: HashSet<String> = guard
                .pending
                .iter()
                .map(|p| p.user_msg_id.clone())
                .collect();
            guard.previews.retain(|k, _| active_ids.contains(k));
            let active_sessions: HashSet<String> =
                guard.pending.iter().map(|p| p.session_id.clone()).collect();
            guard
                .claimed_prompts
                .retain(|k, _| active_sessions.contains(k));
            (guard.pending.clone(), guard.claimed_prompts.clone())
        };
        if pending.is_empty() {
            return;
        }

        let mut changed = false;
        let mut pages = HashMap::new();
        for item in pending {
            let state = session_state(snapshot, &item.session_id);
            if !matches!(state, Some("idle" | "running")) {
                continue;
            }
            // Never match an old identical message from a sliding tail.
            let Some(mut cursor) = item.scan.cursor.or(item.baseline_cursor) else {
                continue;
            };
            let mut scan = item.scan;
            let claimed = claimed_map.entry(item.session_id.clone()).or_default();
            let keep = item.retain_words && self.record_words();
            let mut complete = scan.ended;
            for _ in 0..MAX_REPLY_PAGES {
                if complete {
                    break;
                }
                let page=pages.entry((item.session_id.clone(),cursor)).or_insert_with(||query(
                    "session_detail",json!({"id":item.session_id,"messageCursor":cursor,"messageLimit":200,"callLimit":1,QUERY_WAIT_MS:800})
                ).ok());
                let Some(page) = page else { break };
                if page["messagesPending"] == true {
                    break;
                }
                let finished = page["messagesComplete"] == true;
                let next = page["nextMessageCursor"].as_u64().filter(|n| *n > cursor);
                if !finished && next.is_none() {
                    break;
                }
                if let Some(rows) = page["messages"].as_array() {
                    scan.consume(rows, &item.prompt_trimmed, Some(cursor), claimed, keep);
                }
                complete = finished;
                if complete {
                    if let Some(end) = page["endMessageCursor"].as_u64().filter(|n| *n > cursor) {
                        scan.cursor = Some(end);
                    }
                    break;
                }
                let Some(next) = page["nextMessageCursor"].as_u64().filter(|n| *n > cursor) else {
                    // An incomplete page without progress is retried, never committed.
                    break;
                };
                cursor = next;
                scan.cursor = Some(next);
            }
            if let Some(key) = &scan.key {
                claimed.insert(key.clone());
            }
            let mut guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            let Some(pos) = guard
                .pending
                .iter()
                .position(|p| p.user_msg_id == item.user_msg_id)
            else {
                continue;
            };
            let keep = keep && guard.pending[pos].retain_words && self.record_words();
            if !keep {
                scan.body.clear();
            }
            let mid = item.user_msg_id;
            if complete && scan.answered && state == Some("idle") {
                guard.pending.remove(pos);
                guard.previews.remove(&mid);
                if let Some(key) = scan.key {
                    guard
                        .claimed_prompts
                        .entry(item.session_id.clone())
                        .or_default()
                        .insert(key);
                }
                let record = ChatRecord {
                    id: format!("a-{mid}"),
                    kind: "reply".into(),
                    from_client: item.client,
                    from_session_id: item.session_id,
                    from_title: item.session_title,
                    to_client: "user".into(),
                    to_session_id: String::new(),
                    to_title: None,
                    text: keep.then_some(scan.body),
                    reply_to: Some(mid),
                    sent_at_ms: now,
                    state: "completed".into(),
                    reason: None,
                    project: item.project,
                    batch_id: None,
                    display_text: None,
                    attachments: Vec::new(),
                    role: None,
                    workspace_id: item.workspace_id,
                    init_only: item.init_only,
                    deleted: false,
                };
                if let Some(record) = guard.upsert(record) {
                    self.append_line_locked(&record);
                }
                changed = true;
            } else {
                if guard.pending[pos].turn_id != scan.turn {
                    guard.pending[pos].turn_id = scan.turn.clone();
                    changed = true;
                }
                if keep
                    && state == Some("running")
                    && !scan.body.is_empty()
                    && guard.previews.get(&mid) != Some(&scan.body)
                {
                    guard.previews.insert(mid, scan.body.clone());
                    changed = true;
                }
                guard.pending[pos].scan = scan;
            }
        }
        if changed {
            self.emit_updated();
        }
    }
}
