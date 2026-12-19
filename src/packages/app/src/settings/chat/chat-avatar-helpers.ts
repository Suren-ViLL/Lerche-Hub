import { type ChatMember } from "./chat-helpers";

export function encodeAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("无法读取图片文件"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("不支持的图片格式"));
      img.onload = () => {
        const size = 192;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        const iw = img.naturalWidth || img.width || size;
        const ih = img.naturalHeight || img.height || size;
        const side = Math.min(iw, ih);
        ctx.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, size, size);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = String(reader.result ?? "");
    };
    reader.readAsDataURL(file);
  });
}

export function seatDotClass(member: ChatMember, agLsOn = false): string {
  if (!member.boundSession) return "";
  if (member.boundSession.reachable === true) return "is-on";
  if (member.boundSession.reachable === null) {
    return member.id === "antigravity" && agLsOn ? "is-on" : "is-maybe";
  }
  return "";
}
