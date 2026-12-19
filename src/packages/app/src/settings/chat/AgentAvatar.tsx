import {
  mascotRingColor,
  mascotURL,
  type MascotStyle,
} from "@agent-hud/hud/bots/mascots";
import { AgentLogo } from "../AgentLogo";

/** Built-in warm paper-and-ink portrait avatar for the user ("Me") when no
 * custom avatar image has been uploaded yet. */
function DefaultUserPortrait({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <defs>
        <linearGradient id="lh-user-bg" x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF3C7" />
          <stop offset="100%" stopColor="#FDE68A" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="20" fill="url(#lh-user-bg)" />
      {/* Subtle ink mountain & bird horizon */}
      <path d="M2 31 Q12 24 21 28 T38 26 L40 40 L0 40 Z" fill="#F59E0B" opacity="0.22" />
      {/* Head & shoulders silhouette in warm ink */}
      <circle cx="20" cy="15.2" r="6.2" fill="#78350F" />
      <path
        d="M9.5 34.5 C10.4 27.6 14.7 23.8 20 23.8 C25.3 23.8 29.6 27.6 30.5 34.5 Z"
        fill="#92400E"
      />
      {/* Warm scarf / collar accent */}
      <path d="M15.4 24.4 Q20 27.4 24.6 24.4 L23.4 27.8 Q20 29.4 16.6 27.8 Z" fill="#D97706" />
      {/* Tiny sparkle star */}
      <path d="M30.5 9.2 L31.3 11.2 L33.3 12 L31.3 12.8 L30.5 14.8 L29.7 12.8 L27.7 12 L29.7 11.2 Z" fill="#B45309" opacity="0.7" />
    </svg>
  );
}

/** Displays a crisp circular headshot mascot (with brand color rim) when in
 * avatar mode, honoring user-uploaded custom mascots (including `source="user"`)
 * and falling back to the standard vector AgentLogo for agents without a mascot. */
export function AgentAvatar({
  source,
  size = 26,
  mascotStyle = "avatar",
  customMascots,
  className,
}: {
  source: string;
  size?: number;
  mascotStyle?: MascotStyle;
  customMascots?: Record<string, string> | null;
  className?: string;
}) {
  if (source === "user") {
    const customUrl = customMascots?.user?.trim();
    const isCustom = Boolean(customUrl && customUrl.startsWith("data:image/"));
    const ring = mascotRingColor("user");
    return (
      <span
        className={className}
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          overflow: "hidden",
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          border: `1.5px solid ${ring}`,
          background: "#FEF3C7",
          boxSizing: "border-box",
        }}
      >
        {isCustom ? (
          <img
            src={customUrl}
            alt="Me"
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "center",
              display: "block",
            }}
            draggable={false}
          />
        ) : (
          <DefaultUserPortrait size={Math.max(14, size - 3)} />
        )}
      </span>
    );
  }

  const url =
    mascotStyle === "avatar" ? mascotURL(source, customMascots) : null;
  if (url) {
    const isCustom = url.startsWith("data:image/");
    const ring = mascotRingColor(source);
    return (
      <span
        className={className}
        style={{
          width: size,
          height: size,
          borderRadius: "50%",
          overflow: "hidden",
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          border: `1.5px solid ${ring}`,
          background: "var(--muted)",
          boxSizing: "border-box",
        }}
      >
        <img
          src={url}
          alt={source}
          style={{
            width: isCustom ? "100%" : "148%",
            height: isCustom ? "100%" : "148%",
            objectFit: "cover",
            objectPosition: isCustom ? "center" : "50% 8%",
            display: "block",
          }}
          draggable={false}
        />
      </span>
    );
  }
  return <AgentLogo source={source} size={Math.max(14, size - 4)} />;
}
