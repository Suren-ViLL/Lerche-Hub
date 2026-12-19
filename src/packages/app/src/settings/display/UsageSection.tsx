import { type HUDConfig } from "@agent-hud/hud/model";
import { Row, Section } from "../SettingsPrimitives";
import { Segments } from "../SettingsControls";
import { displayControls, type DisplayProps } from "./controls";

function usageSubtitle(
  style: HUDConfig["simpleStyle"],
  t: DisplayProps["t"],
): string {
  switch (style) {
    case "rings":
      return t("One ring per window round the logo, the first outermost.");
    case "segments":
      return t("One ring round the logo, split into a segment per window.");
    case "bars":
      return t("One bar per window beside the logo, the first on top.");
    case "numbers":
      return t("The most used window's percentage beside the logo.");
  }
}

/** Downscales & center-crops an uploaded image file to a crisp 192×192 PNG data URL. */
export function UsageSection({
  config,
  update,
  t,
  isAll = false,
}: DisplayProps & { isAll?: boolean }) {
  const { slider, toggle, percent } = displayControls({ config, update, t });
  if (!isAll && config.mode !== "simple") return null;
  return (
    <Section title={t("Usage")}>
      <Row
        title={t("Usage style")}
        subtitle={usageSubtitle(config.simpleStyle, t)}
      >
        <Segments
          label={t("Usage style")}
          value={config.simpleStyle}
          options={[
            ["rings", t("Rings")],
            ["segments", t("Segments")],
            ["bars", t("Bars")],
            ["numbers", t("Numbers")],
          ]}
          change={(value) =>
            update({ simpleStyle: value as HUDConfig["simpleStyle"] })
          }
        />
      </Row>
      {config.simpleStyle !== "numbers" &&
        slider(
          "ringWidth",
          config.simpleStyle === "bars"
            ? t("Bar thickness")
            : t("Ring thickness"),
          1,
          4,
          0.5,
          (value) =>
            `${(config.simpleStyle === "bars" ? value + 0.5 : value).toFixed(1)} pt`,
        )}
      {config.simpleStyle !== "numbers" &&
        toggle(
          "showsNumbers",
          t("Show numbers"),
          t("The most used window's percentage beside each logo."),
        )}
      {(config.simpleStyle === "numbers" || config.showsNumbers) && (
        <>
          {toggle("greyNumbers", t("Grey numbers"))}
          {config.greyNumbers &&
            slider(
              "greyNumberOpacity",
              t("Number opacity"),
              0.25,
              1,
              0.05,
              percent,
            )}
          {toggle(
            "shortestWindowFirst",
            t("Shortest window first"),
            t("The shortest window's percentage beside each logo."),
          )}
        </>
      )}
      {toggle(
        "separatesAgents",
        t("Separate agents"),
        t("Hovering a logo opens only its agent."),
      )}
    </Section>
  );
}
