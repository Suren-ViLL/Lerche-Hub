// Anthropomorphic chibi mascot sprites & per-agent visual identity for Lerche Hub.
import { agentArtworkKey } from "../agent-artwork";

export type MascotStyle = "avatar" | "bot" | "logo";

interface BuiltinMascotSpec {
  file: string;
  ringColor: string;
  /** Square headshot crop [x, y, size] in normalized 0..1 coordinates so faces stay large and crisp at 20–28pt. */
  headCrop: readonly [number, number, number];
}

const BUILTIN_MASCOTS: Readonly<Record<string, BuiltinMascotSpec>> = {
  deepseek: {
    file: "deepseek",
    ringColor: "#2563EB",
    headCrop: [0.16, 0.02, 0.68],
  },
  openai: {
    file: "codex",
    ringColor: "#10A37F",
    headCrop: [0.17, 0.02, 0.66],
  },
  antigravity: {
    file: "antigravity",
    ringColor: "#7C3AED",
    headCrop: [0.16, 0.03, 0.68],
  },
};

const FALLBACK_RINGS: Readonly<Record<string, string>> = {
  user: "#B45309",
  claude: "#EA580C",
  kimi: "#0891B2",
  cursor: "#3B82F6",
  glm: "#2563EB",
  qwen: "#6366F1",
};

const imageCache = new Map<string, Promise<HTMLImageElement>>();

export function mascotKey(source: string): string {
  return agentArtworkKey(source);
}

export function mascotRingColor(source: string): string {
  const key = agentArtworkKey(source);
  return BUILTIN_MASCOTS[key]?.ringColor ?? FALLBACK_RINGS[key] ?? "#6366F1";
}

export function builtinMascotURL(source: string): string | null {
  const key = agentArtworkKey(source);
  const spec = BUILTIN_MASCOTS[key];
  if (!spec) return null;
  return new URL(`../assets/mascots/${spec.file}.png`, import.meta.url).href;
}

export function mascotURL(
  source: string,
  customMascots?: Record<string, string> | null,
): string | null {
  const key = agentArtworkKey(source);
  const custom = customMascots?.[key]?.trim();
  if (custom && custom.startsWith("data:image/")) return custom;
  return builtinMascotURL(source);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  let loading = imageCache.get(src);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Cannot load mascot image"));
      img.src = src;
    });
    imageCache.set(src, loading);
  }
  return loading;
}

/** Loads the mascot as a crisp 256×256 headshot canvas (cropped tightly onto the face for built-in chibis, or center-square-cropped for user uploads). */
export function loadMascot(
  source: string,
  customDataUrl?: string | null,
): Promise<HTMLCanvasElement | null> {
  const key = agentArtworkKey(source);
  const custom = customDataUrl?.trim();
  const isCustom = Boolean(custom && custom.startsWith("data:image/"));
  const url = isCustom ? custom! : builtinMascotURL(source);
  if (!url) return Promise.resolve(null);

  return loadImage(url)
    .then((img) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      const iw = img.naturalWidth || img.width || 256;
      const ih = img.naturalHeight || img.height || 256;

      if (!isCustom && BUILTIN_MASCOTS[key]) {
        const [cx, cy, cs] = BUILTIN_MASCOTS[key].headCrop;
        const sx = cx * iw;
        const sy = cy * ih;
        const sw = cs * iw;
        const sh = cs * ih;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 256, 256);
      } else {
        const side = Math.min(iw, ih);
        const sx = (iw - side) / 2;
        const sy = (ih - side) / 2;
        ctx.drawImage(img, sx, sy, side, side, 0, 0, 256, 256);
      }
      return canvas;
    })
    .catch(() => null);
}
