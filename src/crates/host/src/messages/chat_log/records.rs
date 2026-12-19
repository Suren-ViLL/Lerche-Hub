use super::*;
impl ChatLog {
    #[cfg(test)]
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn record_user_send(
        &self,
        to_client: &str,
        to_session_id: &str,
        to_title: Option<String>,
        project: Option<String>,
        text: &str,
        reply_to: Option<String>,
        state_str: &str,
        reason: Option<String>,
        sent_at_ms: i64,
        baseline_cursor: Option<u64>,
    ) -> ChatRecord {
        self.record_user_send_ex(
            to_client,
            to_session_id,
            to_title,
            project,
            None,
            false,
            text,
            None,
            None,
            Vec::new(),
            None,
            reply_to,
            state_str,
            reason,
            sent_at_ms,
            baseline_cursor,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub(crate) fn record_user_send_ex(
        &self,
        to_client: &str,
        to_session_id: &str,
        to_title: Option<String>,
        project: Option<String>,
        workspace_id: Option<String>,
        init_only: bool,
        wire_text: &str,
        display_text: Option<String>,
        batch_id: Option<String>,
        attachments: Vec<Value>,
        role: Option<String>,
        reply_to: Option<String>,
        state_str: &str,
        reason: Option<String>,
        sent_at_ms: i64,
        baseline_cursor: Option<u64>,
    ) -> ChatRecord {
        let id = self.next_id("u", sent_at_ms);
        let save_words = self.record_words();
        let stored_text = save_words.then(|| truncate_words(wire_text));
        let stored_display = save_words
            .then_some(display_text)
            .flatten()
            .map(|s| truncate_words(&s));
        let stored_attachments = if save_words { attachments } else { Vec::new() };
        let record = ChatRecord {
            id: id.clone(),
            kind: "user".into(),
            from_client: "user".into(),
            from_session_id: String::new(),
            from_title: None,
            to_client: to_client.to_owned(),
            to_session_id: to_session_id.to_owned(),
            to_title: to_title.clone().filter(|_| save_words),
            text: stored_text,
            reply_to,
            sent_at_ms,
            state: state_str.to_owned(),
            reason,
            project: project.clone(),
            batch_id,
            display_text: stored_display,
            attachments: stored_attachments,
            role,
            workspace_id: workspace_id.clone(),
            init_only,
            deleted: false,
        };
        {
            let mut guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            guard.upsert(record.clone());
            if !matches!(
                state_str,
                "refused" | "expired" | "failed" | "interrupted" | "cancelled"
            ) && !to_session_id.is_empty()
                && baseline_cursor.is_some()
            {
                guard.pending.push(PendingReply {
                    user_msg_id: id,
                    client: to_client.to_owned(),
                    session_id: to_session_id.to_owned(),
                    session_title: to_title.filter(|_| save_words),
                    project,
                    workspace_id,
                    init_only,
                    prompt_trimmed: wire_text.trim().to_owned(),
                    sent_at_ms,
                    baseline_cursor,
                    turn_id: None,
                    scan: Scan::default(),
                    retain_words: save_words,
                });
            }
            self.append_line_locked(&record);
        }
        self.emit_updated();
        record
    }

    pub(crate) fn delete_one(&self, id: &str, now: i64) -> Result<bool, String> {
        self.delete_many(&[id], now)
    }
    pub(crate) fn delete_many(&self, ids: &[&str], now: i64) -> Result<bool, String> {
        {
            let mut guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            if ids.is_empty()
                || ids.iter().any(|id| {
                    !guard.index.contains_key(*id) || guard.records[guard.index[*id]].deleted
                })
            {
                return Ok(false);
            };
            let mut next_records = guard.records.clone();
            for id in ids {
                next_records[guard.index[*id]].deleted = true;
            }
            let compacted = compact_records(next_records, now);
            // Persist before mutating in-memory state so disk failures don't diverge.
            self.rewrite_all_locked(&compacted)?;
            guard.records = compacted;
            guard.rebuild_index();
            guard
                .pending
                .retain(|p| !ids.contains(&p.user_msg_id.as_str()));
            for id in ids {
                guard.previews.remove(*id);
            }
        }
        self.emit_updated();
        Ok(true)
    }

    pub(crate) fn clear_all(&self, now: i64) -> Result<(), String> {
        {
            let mut guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            let mut next_records = guard.records.clone();
            for rec in &mut next_records {
                rec.deleted = true;
                rec.text = None;
            }
            let compacted = compact_records(next_records, now);
            self.rewrite_all_locked(&compacted)?;
            guard.records = compacted;
            guard.rebuild_index();
            guard.pending.clear();
            guard.previews.clear();
            guard.claimed_prompts.clear();
        }
        self.emit_updated();
        Ok(())
    }
}
impl Exchanges for ChatLog {
    fn changed(&self, exchange: &Exchange, words: Option<&str>) {
        let stored_text = words.filter(|_| self.record_words()).map(truncate_words);
        let incoming = ChatRecord {
            id: exchange.id.clone(),
            kind: if exchange.start { "start" } else { "agent" }.into(),
            from_client: exchange.from.client.clone(),
            from_session_id: exchange.from.session_id.clone(),
            from_title: exchange.from.title.clone(),
            to_client: exchange.to.client.clone(),
            to_session_id: exchange.to.session_id.clone(),
            to_title: exchange.to.title.clone(),
            text: stored_text,
            reply_to: exchange.reply_to.clone(),
            sent_at_ms: exchange.sent_at_ms,
            state: exchange.state.clone(),
            reason: exchange.reason.clone(),
            project: None,
            batch_id: None,
            display_text: None,
            attachments: Vec::new(),
            role: None,
            workspace_id: None,
            init_only: false,
            deleted: false,
        };
        let wrote = {
            let mut guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            if let Some(rec) = guard.upsert(incoming) {
                self.append_line_locked(&rec);
                true
            } else {
                false
            }
        };
        if wrote {
            self.emit_updated();
        }
    }
}

pub(super) fn truncate_words(text: &str) -> String {
    if text.len() <= MAX_WORDS_BYTES {
        return text.to_owned();
    }
    let mut end = MAX_WORDS_BYTES;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &text[..end])
}

// Journal can replay old exchanges. Keep only redacted IDs for those.
fn compact_records(records: Vec<ChatRecord>, _now: i64) -> Vec<ChatRecord> {
    records
        .into_iter()
        .filter(|r| !r.deleted || matches!(r.kind.as_str(), "agent" | "start"))
        .map(|mut r| {
            if r.deleted {
                r.text = None;
                r.display_text = None;
                r.attachments.clear();
                r.project = None;
                r.from_title = None;
                r.to_title = None;
                r.reason = None;
            }
            r
        })
        .collect()
}
