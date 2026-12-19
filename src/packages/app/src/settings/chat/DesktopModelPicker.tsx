import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Cpu, RefreshCw, Search, SlidersHorizontal } from "lucide-react";
import { clientSupportsModel, type ClientModelsRow } from "./session-control-helpers";

export type Choice = { model: string; effort: string };
export const follow: Choice = { model: "", effort: "" };

// Never pass a stale selection to a different desktop session or a newer catalog.
export function validChoice(row: ClientModelsRow | undefined, mode: "start" | "send", choice: Choice) {
  const selected = row?.models?.find(m => m.id === choice.model);
  if (!selected || !clientSupportsModel(row, mode)) return follow;
  const allowEffort = mode === "send" || row?.reasoningEffortAtStart;
  return {model: selected.id, effort: allowEffort && selected.supportedReasoningEfforts?.some(e => e.id === choice.effort) ? choice.effort : ""};
}

export function DesktopModelPicker({zh, client, row, mode, recent, value, onChange, loading, refresh, disabled}: {
  zh: boolean;
  client: string;
  row?: ClientModelsRow;
  mode: "start" | "send";
  recent?: string;
  value: Choice;
  onChange: (next: Choice) => void;
  loading: boolean;
  refresh: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState<"model"|"effort"|null>(null);
  const [query, setQuery] = useState("");
  const bar = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const opts = row?.models ?? [];
  const canPick = clientSupportsModel(row, mode);
  const picked = opts.find(m => m.id === value.model);
  const efforts = (mode === "send" || row?.reasoningEffortAtStart) ? picked?.supportedReasoningEfforts ?? [] : [];
  const current = recent || row?.default;
  const defaultName = opts.find(m => m.id === current)?.name || current;
  const fallback = zh ? "跟随桌面端" : "App default";
  const text = picked?.name || picked?.id || defaultName || (loading ? (zh ? "读取中…" : "Loading…") : fallback);
  const label = zh ? "模型" : "Model";
  const isEffort = open === "effort";
  const results = opts.filter(m => (m.name + " " + m.id).toLowerCase().includes(query.toLowerCase().trim()));
  const toggle = (button: HTMLButtonElement, type: "model"|"effort") => {
    trigger.current = button;
    setQuery("");
    setOpen(open === type ? null : type);
  };
  const choose = (choice: Choice) => {
    onChange(choice);
    setOpen(null);
    trigger.current?.focus();
  };
  useEffect(() => { setOpen(null); }, [client, disabled]);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!open || !el) return;
    const place = () => {
      const b = trigger.current?.getBoundingClientRect();
      if (!b) return;
      const up = b.top > window.innerHeight - b.bottom;
      el.style.left = Math.max(8, Math.min(b.left, window.innerWidth - el.offsetWidth - 8)) + "px";
      el.style.maxHeight = Math.min(380, (up ? b.top : window.innerHeight - b.bottom) - 14) + "px";
      el.style.top = up ? "auto" : b.bottom + 6 + "px";
      el.style.bottom = up ? window.innerHeight - b.top + 6 + "px" : "auto";
    };
    place();
    const dismiss = (e: Event) => {
      if (!el.contains(e.target as Node) && !bar.current?.contains(e.target as Node)) setOpen(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(null); trigger.current?.focus(); }
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const items = Array.from(el.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]"));
      if (!items.length) return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(at + (e.key === "ArrowDown" ? 1 : at < 0 ? 0 : -1) + items.length) % items.length].focus();
    };
    (el.querySelector<HTMLElement>("input") ?? el.querySelector<HTMLElement>("[aria-checked=true]") ?? el).focus({preventScroll:true});
    document.addEventListener("pointerdown",dismiss,true);
    document.addEventListener("focusin",dismiss,true);
    document.addEventListener("keydown",key,true);
    window.addEventListener("resize",place);
    window.addEventListener("scroll",place,true);
    return () => {
      document.removeEventListener("pointerdown",dismiss,true);
      document.removeEventListener("focusin",dismiss,true);
      document.removeEventListener("keydown",key,true);
      window.removeEventListener("resize",place);
      window.removeEventListener("scroll",place,true);
    };
  },[open]);
  const item = (id: string, title: string, note?: string, quota?: number) => {
    const active = id === (isEffort ? value.effort : value.model);
    return <button key={id} role="menuitemradio" aria-checked={active} type="button" title={id || title}
      onClick={() => choose(isEffort ? {...value, effort:id} : {model:id, effort:id === value.model ? value.effort : ""})}>
      <span><strong>{title}</strong>{note && <small>{note}</small>}</span>
      {quota != null && Number.isFinite(quota) && <em>{zh ? "余 " : ""}{Math.round(Math.max(0,Math.min(1,quota))*100)}%{zh ? "" : " left"}</em>}
      {active && <Check size={14}/>}
    </button>;
  };
  return <div className="lh-model" ref={bar}>
    <button type="button" disabled={disabled} aria-label={label+" · "+text} title={text}
      aria-expanded={open==="model"} aria-haspopup="menu" onClick={e=>toggle(e.currentTarget,"model")}>
      <Cpu size={14}/><span>{text}</span><ChevronDown size={12}/>
    </button>
    {canPick && efforts.length > 0 && <button type="button" disabled={disabled} aria-label={zh?"推理强度":"Reasoning effort"}
      aria-expanded={isEffort} aria-haspopup="menu" onClick={e=>toggle(e.currentTarget,"effort")}>
      <SlidersHorizontal size={13}/><span>{efforts.find(e=>e.id===value.effort)?.name || (zh?"默认强度":"Effort")}</span><ChevronDown size={12}/>
    </button>}
    {open && createPortal(<div className="lh-model-menu" tabIndex={-1} ref={panel} role="menu" aria-label={label}
      onClick={e=>e.stopPropagation()}>
      <div className="lh-menu-head">{isEffort ? (zh?"推理强度":"Reasoning effort") : (client==="codex"?"Codex · GPT":client==="antigravity"?"Antigravity":client==="deepseek"?"DeepSeek":client)}
        {!isEffort && <button type="button" aria-label={zh?"刷新模型":"Refresh models"} disabled={loading} onClick={refresh}><RefreshCw size={13} className={loading?"animate-spin":""}/></button>}
      </div>
      {canPick && !isEffort && opts.length>5 && <label><Search size={14}/><input placeholder={zh?"搜索模型":"Search models"} value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==="Enter" && !e.nativeEvent.isComposing && query.trim() && results.length)choose({model:results[0].id,effort:""})}}/></label>}
      <div className="lh-options">
      {isEffort ? <>
        {item("",zh?"默认强度":"Default",picked?.defaultReasoningEffort??undefined)}
        {efforts.map(e=>item(e.id,e.name||e.id,e.description))}
      </> : <>
        {!query && item("",fallback,defaultName ? (recent?(zh?"会话最近使用 · ":"Last used · "):(zh?"默认 · ":"Default · "))+defaultName:undefined)}
        {canPick ? results.map(m=>item(m.id,m.name||m.id,undefined,m.quota?.left)) :
          <p>{client==="codex"?(zh?"在 Codex 桌面窗口切换 GPT 模型和推理强度。这里沿用该窗口的选择。":"Change the model and effort in Codex. This chat follows its selection."):loading?(zh?"读取中…":"Loading…"):row?.reason||(zh?"请在对应桌面窗口中选择模型。":"Choose the model in its desktop app.")}</p>}
        {canPick && !results.length && <p>{zh?"没有匹配的模型":"No matches"}</p>}
      </>}
      </div>
    </div>,bar.current?.closest(".apple-app") ?? document.body)}
  </div>;
}
