

export function formatTime(ms: number, zh: boolean): string {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  const mon = d.getMonth() + 1;
  const day = d.getDate();
  return zh ? `${mon}月${day}日 ${hh}:${mm}` : `${mon}/${day} ${hh}:${mm}`;
}

export function stateLabel(state: string, zh: boolean): { text: string; bad?: boolean } | null {
  switch (state) {
    case "interrupted": return {text:zh?"已停止":"Stopped"};
    case "queued":
      return { text: zh ? "排队中" : "Queued" };
    case "steered":
      return { text: zh ? "已插话" : "Steered" };
    case "held":
      return { text: zh ? "离线挂起" : "Held" };
    case "refused":
    case "expired":
      return { text: zh ? "未送达" : state, bad: true };
    case "uncertain":
      return { text: zh ? "待确认" : "Uncertain" };
    default:
      return null;
  }
}
