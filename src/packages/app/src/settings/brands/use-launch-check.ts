import { useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { BrandFitting, LaunchCheck, LaunchFix } from "@agent-hud/protocol";

/** How old a check may be when the page opens before it runs again. */
const STALE_MS = 30_000;
const STATUS_RETRY_MS = 5_000;

/** The check at launch (`native_launch_check`): what Agent HUD puts into
 * each agent, and whether it is there. Null while the first check runs and
 * outside the app; `again` runs it once more. */
export function useLaunchCheck() {
  const [check, setCheck] = useState<LaunchCheck | null>(null);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState(false);
  const accept = useCallback((next: LaunchCheck) => {
    setCheck(next);
    setFailed(false);
  }, []);
  const again = useCallback(async () => {
    if (!isTauri()) return;
    setRunning(true);
    try {
      const result = await invoke<LaunchCheck>("native_launch_check", {
        action: "run",
      });
      accept(result);
    } catch (failure) {
      setFailed(true);
      throw failure;
    } finally {
      setRunning(false);
    }
  }, [accept]);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let received = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Subscribe before reading status. A null status means the host is
    // already checking and may be installing components. Never duplicate it.
    const heard = getCurrentWebviewWindow().listen<LaunchCheck>(
      "agents:launch-check",
      ({ payload }) => {
        if (disposed) return;
        received = true;
        clearTimeout(timer);
        accept(payload);
      },
    );
    async function readStatus(initial: boolean) {
      try {
        if (disposed || received) return;
        const last = await invoke<LaunchCheck | null>("native_launch_check", {
          action: "status",
        });
        if (disposed || received) return;
        if (!last) {
          // Installation can take minutes. Poll only for a missed event,
          // one read at a time, and never turn a busy host into a failure.
          timer = setTimeout(() => void readStatus(false), STATUS_RETRY_MS);
          return;
        }
        accept(last);
        if (initial && !(Date.now() - Date.parse(last.at) < STALE_MS))
          await again();
      } catch {
        if (!disposed && !received) setFailed(true);
      }
    }
    void heard.then(
      () => readStatus(true),
      () => {
        if (!disposed && !received) setFailed(true);
      },
    );
    return () => {
      disposed = true;
      clearTimeout(timer);
      void heard.then(
        (unlisten) => unlisten(),
        () => {},
      );
    };
  }, [accept, again]);
  /** Sets one thing right, checks again, and says what running sessions
   * need now. */
  const fix = useCallback(
    async (brand: string, fitting: BrandFitting, what: LaunchFix) => {
      if (!isTauri()) return null;
      const next = await invoke<LaunchCheck | null>("native_launch_check", {
        action: "fix",
        brand,
        fitting,
        fix: what,
      });
      if (next) accept(next);
      return next?.after ?? null;
    },
    [accept],
  );
  return { check, running, failed, again, fix };
}
