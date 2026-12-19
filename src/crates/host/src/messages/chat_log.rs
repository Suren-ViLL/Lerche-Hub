//! Persistent local chat archive for Lerche Hub's Messages view: captures
//! agent-to-agent exchanges via `Exchanges`, records user messages sent from
//! the Messages composer, and captures the assistant's reply turn back into
//! the stream.
use super::AgentMessages;
use agent_hud_messaging::{Exchange, Exchanges, UserTarget, QUERY_WAIT_MS};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    fs::{self, OpenOptions},
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex, PoisonError,
    },
    time::Instant,
};
use tauri::Emitter;

const PENDING_REPLY_TTL_MS: i64 = 30 * 60_000;
const MAX_MESSAGES_RETURNED: usize = 500;
const MAX_WORDS_BYTES: usize = 256 * 1024;
const MAX_REPLY_PAGES: usize = 6;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatRecord {
    pub id: String,
    /// `"agent"` | `"start"` | `"user"` | `"reply"`
    pub kind: String,
    pub from_client: String,
    pub from_session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_title: Option<String>,
    pub to_client: String,
    pub to_session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reply_to: Option<String>,
    pub sent_at_ms: i64,
    pub state: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub batch_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_text: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub attachments: Vec<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub workspace_id: Option<String>,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub init_only: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub deleted: bool,
}

#[derive(Clone, Debug)]
struct PendingReply {
    user_msg_id: String,
    client: String,
    session_id: String,
    session_title: Option<String>,
    project: Option<String>,
    workspace_id: Option<String>,
    init_only: bool,
    prompt_trimmed: String,
    sent_at_ms: i64,
    baseline_cursor: Option<u64>,
    turn_id: Option<String>,
    scan: Scan,
    retain_words: bool,
}

struct StoreState {
    timeline: BTreeSet<(i64, String)>,
    records: Vec<ChatRecord>,
    index: HashMap<String, usize>,
    pending: Vec<PendingReply>,
    /// In-memory live partial replies keyed by user_msg_id (never written to JSONL).
    previews: HashMap<String, String>,
    /// Stable prompt identifiers (`row.id`, or fallback `turnId`/`pos`) already
    /// claimed by finalized replies per `session_id` so overlapping baselines
    /// and sliding windows never double-claim the same reply.
    claimed_prompts: HashMap<String, HashSet<String>>,
}

impl StoreState {
    fn new() -> Self {
        Self {
            timeline: BTreeSet::new(),
            records: Vec::new(),
            index: HashMap::new(),
            pending: Vec::new(),
            previews: HashMap::new(),
            claimed_prompts: HashMap::new(),
        }
    }

    fn rebuild_index(&mut self) {
        self.index.clear();
        self.timeline.clear();
        for (i, r) in self.records.iter().enumerate() {
            self.index.insert(r.id.clone(), i);
            if !r.deleted {
                self.timeline.insert((r.sent_at_ms, r.id.clone()));
            }
        }
    }

    fn upsert(&mut self, incoming: ChatRecord) -> Option<&ChatRecord> {
        if let Some(&pos) = self.index.get(&incoming.id) {
            let cur = &mut self.records[pos];
            if cur.deleted {
                return None;
            }
            let mut changed = false;
            if cur.text.is_none() && incoming.text.is_some() {
                cur.text = incoming.text;
                changed = true;
            }
            if cur.state != incoming.state {
                cur.state = incoming.state;
                changed = true;
            }
            if cur.reason != incoming.reason {
                cur.reason = incoming.reason;
                changed = true;
            }
            if cur.to_session_id.is_empty() && !incoming.to_session_id.is_empty() {
                cur.to_session_id = incoming.to_session_id;
                changed = true;
            }
            if cur.to_title.is_none() && incoming.to_title.is_some() {
                cur.to_title = incoming.to_title;
                changed = true;
            }
            if cur.from_title.is_none() && incoming.from_title.is_some() {
                cur.from_title = incoming.from_title;
                changed = true;
            }
            if cur.project.is_none() && incoming.project.is_some() {
                cur.project = incoming.project;
                changed = true;
            }
            if cur.workspace_id.is_none() && incoming.workspace_id.is_some() {
                cur.workspace_id = incoming.workspace_id;
                changed = true;
            }
            if incoming.init_only && !cur.init_only {
                cur.init_only = true;
                changed = true;
            }
            if incoming.deleted && !cur.deleted {
                cur.deleted = true;
                self.timeline.remove(&(cur.sent_at_ms, cur.id.clone()));
                changed = true;
            }
            return changed.then_some(cur);
        }
        if !incoming.deleted {
            self.timeline
                .insert((incoming.sent_at_ms, incoming.id.clone()));
        }
        let pos = self.records.len();
        self.index.insert(incoming.id.clone(), pos);
        self.records.push(incoming);
        self.records.last()
    }
}

pub(crate) struct ChatLog {
    path: PathBuf,
    /// Serializes both in-memory updates and JSONL file appends/rewrites so
    /// appends can never race with atomic rewrites. Never held across external
    /// queries or `emit` calls.
    state: Mutex<StoreState>,
    record_words: AtomicBool,
    polling: AtomicBool,
    seq: AtomicU64,
    app: Option<tauri::AppHandle>,
}

struct PollGuard<'a>(&'a AtomicBool);
impl Drop for PollGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

impl ChatLog {
    pub(crate) fn load(directory: &Path, app: Option<tauri::AppHandle>) -> Arc<Self> {
        let path = directory.join("messaging").join("chat-log.jsonl");
        let mut state = StoreState::new();
        if let Ok(file) = fs::File::open(&path) {
            for line in BufReader::new(file).lines().map_while(Result::ok) {
                let line = line.trim();
                if line.is_empty() {
                    continue;
                }
                if let Ok(record) = serde_json::from_str::<ChatRecord>(line) {
                    state.upsert(record);
                }
            }
        }
        Arc::new(Self {
            path,
            state: Mutex::new(state),
            record_words: AtomicBool::new(true),
            polling: AtomicBool::new(false),
            seq: AtomicU64::new(1),
            app,
        })
    }

    pub(crate) fn set_record_words(&self, enabled: bool) {
        if self.record_words.swap(enabled, Ordering::SeqCst) && !enabled {
            let mut state = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            state.previews.clear();
            for item in &mut state.pending {
                item.retain_words = false;
                item.scan.body.clear();
            }
        }
    }

    pub(crate) fn record_words(&self) -> bool {
        self.record_words.load(Ordering::Relaxed)
    }

    pub(crate) fn has_pending(&self) -> bool {
        let guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        !guard.pending.is_empty()
    }

    fn append_line_locked(&self, record: &ChatRecord) {
        if let Some(parent) = self.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(mut file) = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
        {
            if let Ok(line) = serde_json::to_string(record) {
                let _ = writeln!(file, "{line}");
            }
        }
    }

    fn rewrite_all_locked(&self, records: &[ChatRecord]) -> Result<(), String> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let n = self.seq.fetch_add(1, Ordering::Relaxed);
        let temp = self
            .path
            .with_extension(format!("jsonl.{}.{n}.tmp", std::process::id()));
        let persist = || -> std::io::Result<()> {
            let mut file = std::io::BufWriter::with_capacity(65536, fs::File::create(&temp)?);
            for record in records {
                serde_json::to_writer(&mut file, record)?;
                file.write_all(b"\n")?;
            }
            file.flush()?;
            drop(file);
            fs::rename(&temp, &self.path)
        };
        if let Err(err) = persist() {
            let _ = fs::remove_file(&temp);
            return Err(err.to_string());
        }
        Ok(())
    }

    fn emit_updated(&self) {
        if let Some(app) = &self.app {
            let _ = app.emit("chat:updated", json!({}));
        }
    }

    fn next_id(&self, prefix: &str, now: i64) -> String {
        let n = self.seq.fetch_add(1, Ordering::Relaxed);
        format!("{prefix}-{now}-{n}")
    }

    pub(crate) fn list(&self) -> Vec<ChatRecord> {
        let guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let mut items: Vec<_> = guard
            .timeline
            .iter()
            .rev()
            .take(MAX_MESSAGES_RETURNED)
            .map(|(_, id)| guard.records[guard.index[id]].clone())
            .collect();
        items.reverse();
        items
    }

    pub(crate) fn pending_ids(&self) -> Vec<String> {
        self.state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .pending
            .iter()
            .map(|p| p.user_msg_id.clone())
            .collect()
    }

    pub(crate) fn previews(&self) -> HashMap<String, String> {
        if !self.record_words() {
            return HashMap::new();
        }
        self.state
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .previews
            .clone()
    }

    /// Maps each session_id to its single oldest pending user message ID —
    /// the only turn eligible to show a Stop button while running.
    pub(crate) fn stoppable_ids(&self) -> Vec<String> {
        let guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let mut seen = HashSet::new();
        guard
            .pending
            .iter()
            .filter(|p| seen.insert(&p.session_id) && p.client == "deepseek" && p.turn_id.is_some())
            .map(|p| p.user_msg_id.clone())
            .collect()
    }

    pub(crate) fn active_pending_by_session(&self) -> HashMap<String, String> {
        let guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let mut out = HashMap::new();
        for item in &guard.pending {
            out.entry(item.session_id.clone())
                .or_insert_with(|| item.user_msg_id.clone());
        }
        out
    }

    /// Verifies that `message_id` is the oldest active pending turn for
    /// `(client, session_id)` so a queued follow-up can never interrupt an
    /// earlier running turn. Returns the confirmed `turn_id` when known.
    pub(crate) fn stop_target_check(
        &self,
        client: &str,
        session_id: &str,
        message_id: Option<&str>,
    ) -> Result<Option<String>, String> {
        let Some(mid) = message_id.filter(|s| !s.is_empty()) else {
            return Err("缺少目标消息 ID，无法确认要停止的轮次。".into());
        };
        let guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
        let head = guard.pending.iter().find(|p| p.session_id == session_id);
        match head {
            Some(p)
                if p.user_msg_id == mid
                    && p.client == client
                    && client == "deepseek"
                    && p.turn_id.is_some() =>
            {
                Ok(p.turn_id.clone())
            }
            _ => Err("该消息仍在排队或已结束，不能中断其他正在生成的轮次。".into()),
        }
    }

    /// Retires a pending entry & its live preview after a confirmed interrupt.
    pub(crate) fn mark_interrupted(&self, message_id: &str) {
        let changed = {
            let mut guard = self.state.lock().unwrap_or_else(PoisonError::into_inner);
            let before = guard.pending.len();
            guard.pending.retain(|p| p.user_msg_id != message_id);
            let removed_preview = guard.previews.remove(message_id).is_some();
            if let Some(&pos) = guard.index.get(message_id) {
                if guard.records[pos].state != "interrupted" {
                    guard.records[pos].state = "interrupted".into();
                    let rec = guard.records[pos].clone();
                    self.append_line_locked(&rec);
                    true
                } else {
                    before != guard.pending.len() || removed_preview
                }
            } else {
                before != guard.pending.len() || removed_preview
            }
        };
        if changed {
            self.emit_updated();
        }
    }
}
/// Forwards `Exchanges` notifications to both an existing product store and
/// Lerche Hub's local `ChatLog`.
pub(super) struct TeeExchanges {
    pub primary: Arc<dyn Exchanges>,
    pub secondary: Arc<dyn Exchanges>,
}

impl Exchanges for TeeExchanges {
    fn changed(&self, exchange: &Exchange, words: Option<&str>) {
        self.primary.changed(exchange, words);
        self.secondary.changed(exchange, words);
    }
}

mod records;
use records::truncate_words;
mod polling;
use polling::*;
mod commands;

/// Tauri command for the Settings window's QQ-style Messages page.
#[tauri::command]
pub(crate) async fn native_chat(
    window: tauri::WebviewWindow,
    app: tauri::AppHandle,
    action: String,
    params: Option<Value>,
) -> Result<Value, String> {
    if window.label() != "main" {
        return Err("Messages are shown in Settings".into());
    }
    let params = params.unwrap_or(Value::Null);
    tauri::async_runtime::spawn_blocking(move || {
        let owner = crate::held::messages(&app)?;
        match action.as_str() {
            "list" => owner.chat_list(),
            "models" => owner.chat_models(),
            "start" => owner.chat_start(&params),
            "send" => owner.chat_send(&params),
            "stop" => owner.chat_stop(&params),
            "delete_batch" => owner.chat_delete_batch(&params),
            "delete" => {
                let id = params["id"].as_str().ok_or("Message id is required")?;
                owner.chat_delete(id)
            }
            "clear" => owner.chat_clear(),
            _ => Err("Unknown chat action".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent_hud_messaging::Party;

    fn sample_exchange(id: &str, state: &str) -> Exchange {
        Exchange {
            id: id.into(),
            start: false,
            from: Party {
                client: "deepseek".into(),
                session_id: "deepseek:s1".into(),
                title: Some("DS".into()),
            },
            to: Party {
                client: "antigravity".into(),
                session_id: "antigravity:a1".into(),
                title: Some("AG".into()),
            },
            as_user: false,
            reply_to: None,
            follows: None,
            replied_by: None,
            asked: true,
            sent_at_ms: 1_700_000_000_000,
            ended_at_ms: None,
            turn: None,
            fingerprint: "abc".into(),
            state: state.into(),
            reason: None,
        }
    }

    #[test]
    fn exchanges_persist_words_and_survive_journal_replay_without_words() {
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        let ex1 = sample_exchange("m-1", "queued");
        log.changed(&ex1, Some("你好世界"));
        let ex2 = sample_exchange("m-1", "started");
        log.changed(&ex2, None);

        let reopened = ChatLog::load(dir.path(), None);
        reopened.changed(&ex2, None);
        let items = reopened.list();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].text.as_deref(), Some("你好世界"));
        assert_eq!(items[0].state, "started");
    }

    #[test]
    fn delete_keeps_tombstone_against_journal_replay() {
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        let ex = sample_exchange("m-del", "started");
        log.changed(&ex, Some("secret"));
        log.delete_one("m-del", ex.sent_at_ms + 1_000).unwrap();
        assert!(log.list().is_empty());

        let reopened = ChatLog::load(dir.path(), None);
        reopened.changed(&ex, Some("replayed secret"));
        assert!(reopened.list().is_empty());
        assert!(!fs::read_to_string(&reopened.path)
            .unwrap()
            .contains("secret"));
    }

    #[test]
    fn failed_replace_preserves_messages_and_cleans_temp() {
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        log.changed(&sample_exchange("m-fail", "started"), Some("still here"));
        let backup = log.path.with_extension("backup");
        fs::rename(&log.path, &backup).unwrap();
        fs::create_dir(&log.path).unwrap();
        assert!(log.delete_one("m-fail", 42).is_err());
        assert_eq!(log.list()[0].text.as_deref(), Some("still here"));
        assert_eq!(fs::read_dir(log.path.parent().unwrap()).unwrap().count(), 2);
    }

    #[test]
    fn extracts_full_multichunk_reply_after_baseline_only_when_idle() {
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        let msg = log.record_user_send(
            "deepseek",
            "deepseek:s1",
            None,
            None,
            "帮我看下状态",
            None,
            "queued",
            None,
            1_700_000_000_000,
            Some(5),
        );
        // While waitingForApproval, do not finalize intermediate assistant text.
        let waiting = json!({"sessions": [{"id": "deepseek:s1", "state": "waitingForApproval"}]});
        let query = |_m: &str, params: Value| -> Result<Value, String> {
            assert_eq!(params["messageCursor"], 5);
            Ok(json!({
                "endMessageCursor": 12,
                "messagesComplete": true,
                "messages": [
                    {"role": "user", "isPrompt": true, "text": "帮我看下状态"},
                    {"role": "assistant", "text": "第一段结论。"},
                    {"role": "assistant", "toolCall": {"name": "read"}, "text": "tool"},
                    {"role": "assistant", "text": "第二段补充。"}
                ]
            }))
        };
        log.poll_pending(&waiting, &query, 1_700_000_005_000);
        assert_eq!(log.list().len(), 1);

        // Once idle, both assistant text segments are joined as one reply bubble.
        let idle = json!({"sessions": [{"id": "deepseek:s1", "state": "idle"}]});
        log.poll_pending(&idle, &query, 1_700_000_010_000);
        let items = log.list();
        assert_eq!(items.len(), 2);
        assert_eq!(items[1].reply_to.as_deref(), Some(msg.id.as_str()));
        assert_eq!(
            items[1].text.as_deref(),
            Some("第一段结论。\n\n第二段补充。")
        );
    }

    #[test]
    fn poll_pending_does_not_write_reply_if_parent_deleted_in_flight() {
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        let msg = log.record_user_send(
            "deepseek",
            "deepseek:s1",
            None,
            None,
            "继续",
            None,
            "queued",
            None,
            1_700_000_000_000,
            Some(10),
        );
        let idle = json!({"sessions": [{"id": "deepseek:s1", "state": "idle"}]});
        let log_for_query = log.clone();
        let msg_id = msg.id.clone();
        let query = move |_m: &str, _params: Value| -> Result<Value, String> {
            // Simulate user deleting the message while session_detail is running.
            log_for_query
                .delete_one(&msg_id, 1_700_000_002_000)
                .unwrap();
            Ok(json!({
                "endMessageCursor": 15,
                "messagesComplete": true,
                "messages": [
                    {"role": "user", "isPrompt": true, "text": "继续"},
                    {"role": "assistant", "text": "不该复活的回复"}
                ]
            }))
        };
        log.poll_pending(&idle, &query, 1_700_000_005_000);
        assert!(log.list().is_empty());
    }

    #[test]
    fn extract_reply_matches_wrapped_and_crlf_prompts() {
        let rows = vec![
            json!({"role": "user", "isPrompt": true, "turn": 7, "text": "<USER_REQUEST>\r\n请检查塔罗牌页面\r\n</USER_REQUEST>"}),
            json!({"role": "assistant", "turn": 7, "text": "已核对样式和脚本，一切正常。"}),
            json!({"role": "assistant", "turn": 8, "text": "另一个轮次的私密内容不应混入。"}),
        ];
        assert_eq!(
            extract_reply_from_rows(&rows, "请检查塔罗牌页面").as_deref(),
            Some("已核对样式和脚本，一切正常。")
        );
    }

    #[test]
    fn extract_reply_never_cross_matches_other_turn_or_shared_prefix() {
        let rows = vec![
            json!({"role": "user", "isPrompt": true, "turn": 1, "text": "请继续检查私密密钥文件"}),
            json!({"role": "assistant", "turn": 1, "text": "私密回复内容"}),
        ];
        assert_eq!(extract_reply_from_rows(&rows, "继续"), None);

        let shared_prefix_rows = vec![
            json!({"role": "user", "isPrompt": true, "turn": 2, "text": "[工作区: 演示空间 · C:\\Users\\alice\\Desktop\\Projects\\演示空间]\n帮我看另一个任务"}),
            json!({"role": "assistant", "turn": 2, "text": "另一个任务的私密结论"}),
        ];
        assert_eq!(
            extract_reply_from_rows(
                &shared_prefix_rows,
                "[工作区: 演示空间 · C:\\Users\\alice\\Desktop\\Projects\\演示空间]\n我发出的原始问题"
            ),
            None
        );
    }

    #[test]
    fn identical_back_to_back_prompts_match_one_to_one_without_duplicating_reply() {
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        let first = log.record_user_send_ex(
            "deepseek",
            "deepseek:s1",
            None,
            None,
            Some("ws-1".into()),
            false,
            "继续",
            Some("继续".into()),
            None,
            Vec::new(),
            None,
            None,
            "queued",
            None,
            1_700_000_000_000,
            Some(5),
        );
        let second = log.record_user_send_ex(
            "deepseek",
            "deepseek:s1",
            None,
            None,
            Some("ws-1".into()),
            false,
            "继续",
            Some("继续".into()),
            None,
            Vec::new(),
            None,
            None,
            "queued",
            None,
            1_700_000_001_000,
            Some(5),
        );

        // Neither queued message has a confirmed turn identity.
        assert!(log
            .stop_target_check("deepseek", "deepseek:s1", Some(&first.id))
            .is_err());
        assert!(log
            .stop_target_check("deepseek", "deepseek:s1", Some(&second.id))
            .is_err());

        let idle = json!({"sessions": [{"id": "deepseek:s1", "state": "idle"}]});
        // Poll 1: only first prompt has appeared in transcript so far.
        let query_one = |_m: &str, _p: Value| -> Result<Value, String> {
            Ok(json!({
                "endMessageCursor": 8,
                "messagesComplete": true,
                "messages": [
                    {"role": "user", "isPrompt": true, "turn": 1, "text": "继续"},
                    {"role": "assistant", "turn": 1, "text": "第一轮回复"}
                ]
            }))
        };
        log.poll_pending(&idle, &query_one, 1_700_000_002_000);
        let items_after_1 = log.list();
        assert_eq!(items_after_1.len(), 3);
        let reply1 = items_after_1
            .iter()
            .find(|m| m.reply_to.as_deref() == Some(first.id.as_str()))
            .unwrap();
        assert_eq!(reply1.text.as_deref(), Some("第一轮回复"));
        assert_eq!(reply1.workspace_id.as_deref(), Some("ws-1"));
        assert!(items_after_1
            .iter()
            .all(|m| m.reply_to.as_deref() != Some(second.id.as_str())));

        // Poll 2 with still only turn 1: second must NOT steal turn 1's reply.
        log.poll_pending(&idle, &query_one, 1_700_000_003_000);
        assert_eq!(log.list().len(), 3);

        // Poll 3 once turn 2 lands: second claims turn 2's reply cleanly.
        let query_two = |_m: &str, _p: Value| -> Result<Value, String> {
            Ok(json!({
                "endMessageCursor": 11,
                "messagesComplete": true,
                "messages": [
                    {"role": "user", "isPrompt": true, "turn": 1, "text": "继续"},
                    {"role": "assistant", "turn": 1, "text": "第一轮回复"},
                    {"role": "user", "isPrompt": true, "turn": 2, "text": "继续"},
                    {"role": "assistant", "turn": 2, "text": "第二轮回复"}
                ]
            }))
        };
        log.poll_pending(&idle, &query_two, 1_700_000_004_000);
        let items_after_2 = log.list();
        assert_eq!(items_after_2.len(), 4);
        let reply2 = items_after_2
            .iter()
            .find(|m| m.reply_to.as_deref() == Some(second.id.as_str()))
            .unwrap();
        assert_eq!(reply2.text.as_deref(), Some("第二轮回复"));
    }

    #[test]
    fn reply_inherits_workspace_id_and_init_only() {
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        let init_msg = log.record_user_send_ex(
            "codex",
            "codex:c1",
            None,
            None,
            Some("ws-demo".into()),
            true,
            "请只回复已就绪",
            None,
            None,
            Vec::new(),
            None,
            None,
            "started",
            None,
            1_700_000_000_000,
            Some(0),
        );
        let idle = json!({"sessions": [{"id": "codex:c1", "state": "idle"}]});
        let query = |_m: &str, _p: Value| -> Result<Value, String> {
            Ok(json!({
                "endMessageCursor": 2,
                "messagesComplete": true,
                "messages": [
                    {"role": "user", "isPrompt": true, "text": "请只回复已就绪"},
                    {"role": "assistant", "text": "已就绪，等待指令。"}
                ]
            }))
        };
        log.poll_pending(&idle, &query, 1_700_000_001_000);
        let items = log.list();
        assert_eq!(items.len(), 2);
        assert!(items[0].init_only);
        assert!(items[1].init_only);
        assert_eq!(items[1].workspace_id.as_deref(), Some("ws-demo"));
        assert_eq!(items[1].reply_to.as_deref(), Some(init_msg.id.as_str()));
    }

    #[test]
    fn turn_id_contract_isolates_cross_turn_reply_without_user_row_and_skips_incomplete_pages() {
        // Mirrors core/src/conversation/page.rs output shape ("turnId").
        let rows = vec![
            json!({"id": "row-10", "role": "user", "isPrompt": true, "turnId": "t-100", "text": "帮我看下"}),
            json!({"id": "row-11", "role": "assistant", "turnId": "t-100", "text": "当前轮回复。"}),
            // No user row in between, only turnId changes:
            json!({"id": "row-12", "role": "assistant", "turnId": "t-101", "text": "下一轮私密输出不应混入。"}),
        ];
        let matched =
            extract_reply_from_rows_unclaimed(&rows, "帮我看下", Some(0), &HashSet::new())
                .expect("should match turnId prompt");
        assert_eq!(matched.0, "id:row-10");
        assert_eq!(matched.1.as_deref(), Some("t-100"));
        assert_eq!(matched.2, "当前轮回复。");

        // Incomplete page (messagesComplete: false) must NOT finalize reply on idle.
        let dir = tempfile::tempdir().unwrap();
        let log = ChatLog::load(dir.path(), None);
        let msg = log.record_user_send_ex(
            "deepseek",
            "deepseek:s1",
            None,
            None,
            Some("ws-1".into()),
            false,
            "帮我看下",
            None,
            None,
            Vec::new(),
            None,
            None,
            "started",
            None,
            1_700_000_000_000,
            Some(0),
        );
        let idle = json!({"sessions": [{"id": "deepseek:s1", "state": "idle"}]});
        let incomplete_query = |_m: &str, _p: Value| -> Result<Value, String> {
            Ok(json!({
                "endMessageCursor": 3,
                "messagesComplete": false,
                "messagesPending": true,
                "messages": rows
            }))
        };
        log.poll_pending(&idle, &incomplete_query, 1_700_000_001_000);
        assert_eq!(log.list().len(), 1);

        // Missing messageId on stop_target_check must be rejected.
        assert!(log
            .stop_target_check("deepseek", "deepseek:s1", None)
            .is_err());

        // Confirmed interrupt retires pending and preview cleanly.
        log.mark_interrupted(&msg.id);
        assert!(log.pending_ids().is_empty());
    }
}

#[cfg(test)]
mod regression_tests {
    use super::*;
    #[test]
    fn resumes_after_page_budget_with_and_without_recording() {
        for enabled in [false, true] {
            let dir = tempfile::tempdir().unwrap();
            let log = ChatLog::load(dir.path(), None);
            log.set_record_words(enabled);
            let msg = log.record_user_send(
                "deepseek",
                "s",
                None,
                None,
                "question",
                None,
                "queued",
                None,
                1,
                Some(0),
            );
            let query = |_: &str, p: Value| {
                let c = p["messageCursor"].as_u64().unwrap();
                let row = match c {
                    0 => json!({"role":"user","text":"question","id":"q","turnId":"42"}),
                    7 => json!({"role":"assistant","text":"answer","turnId":"42"}),
                    _ => json!({"role":"tool","text":"ignore"}),
                };
                Ok(
                    json!({"nextMessageCursor":c+1,"endMessageCursor":c+1,"messagesComplete":c>=7,"messages":[row]}),
                )
            };
            let snapshot = json!({"sessions":[{"id":"s","state":"idle"}]});
            log.poll_pending(&snapshot, &query, 2);
            assert_eq!(log.pending_ids(), vec![msg.id.clone()]);
            assert!(log
                .stop_target_check("antigravity", "s", Some(&msg.id))
                .is_err());
            log.poll_pending(&snapshot, &query, 3);
            assert!(log.pending_ids().is_empty());
            assert_eq!(log.list()[1].text.as_deref(), enabled.then_some("answer"));
            if !enabled {
                let disk = fs::read_to_string(&log.path).unwrap();
                assert!(!disk.contains("answer") && !disk.contains("question"));
            }
        }
    }
    #[test]
    fn batch_delete_is_atomic_and_survives_reload() {
        let d = tempfile::tempdir().unwrap();
        let log = ChatLog::load(d.path(), None);
        let a = log.record_user_send(
            "deepseek",
            "s",
            None,
            None,
            "first",
            None,
            "queued",
            None,
            1,
            Some(0),
        );
        let b = log.record_user_send(
            "deepseek",
            "s",
            None,
            None,
            "second",
            None,
            "queued",
            None,
            2,
            Some(0),
        );
        assert!(!log.delete_many(&[&a.id, "unknown"], 3).unwrap());
        assert_eq!(log.list().len(), 2);
        assert!(log.delete_many(&[&a.id, &b.id], 4).unwrap());
        assert!(ChatLog::load(d.path(), None).list().is_empty());
    }
}
