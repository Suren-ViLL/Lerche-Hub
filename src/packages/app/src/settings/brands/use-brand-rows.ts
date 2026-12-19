import { useCallback, useEffect, useRef, useState } from "react";
import type { BrandRow, NativeMethod, Snapshot } from "@agent-hud/protocol";
import { knownClients } from "../agents/agent-rows";

/** What `brand_rows` answers for this computer, read when a page opens and
 * whenever what it rests on changes (a switch, a path the person set, a
 * client seen for the first time): first without versions, which only reads
 * the disk, then with them. `recheck` reads the shell's PATH again first.
 * Null until the first answer, and for good where nothing answers it (a
 * browser). */
export function useBrandRows(
  snapshot: Snapshot,
  action: (
    method: NativeMethod,
    params?: Record<string, unknown>,
  ) => Promise<unknown>,
  includeVersions = true,
) {
  const [rows, setRows] = useState<BrandRow[] | null>(null);
  // Nothing answered: the page stops standing in for rows that won't come.
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const latest = useRef(action);
  latest.current = action;
  const known = knownClients(snapshot).join(",");
  // A recheck may have waited on the launch check since an older render.
  // Ask with the clients known now, not the ones it captured then.
  const latestKnown = useRef(known);
  latestKnown.current = known;
  // A switch or an engine chosen changes how each thing goes: read again.
  const settings = snapshot.settings;
  const switches = JSON.stringify([
    settings.agentSwitches ?? {},
    settings.agentEngines ?? {},
  ]);
  // Both phases belong to the same request. A newer load supersedes the
  // entire read, including its version cache writes and success notice.
  const turn = useRef(0);
  // The latest versions found, by engine and the path read: laid over any
  // rows shown, those read since without versions too.
  const versions = useRef(new Map<string, string>());
  const withVersions = (answer: BrandRow[]) =>
    answer.map((row) => ({
      ...row,
      engines: row.engines.map((engine) => {
        const install = engine.install;
        const version = install?.path
          ? versions.current.get(
              versionKey(engine.id, engine.kind, install.path),
            )
          : undefined;
        return install && !install.version && version
          ? { ...engine, install: { ...install, version } }
          : engine;
      }),
    }));
  const load = useCallback(
    async (recheck: boolean) => {
      const mine = ++turn.current;
      const ask = (withVersion: boolean, again: boolean) =>
        latest.current("brand_rows", {
          known: latestKnown.current ? latestKnown.current.split(",") : [],
          versions: withVersion,
          recheck: again,
        }) as Promise<BrandRow[]>;
      setChecking(true);
      setFailed(false);
      try {
        const quick = await ask(false, recheck);
        if (mine !== turn.current) return false;
        setRows(withVersions(quick));
        if (!includeVersions) return true;
        const full = await ask(true, false);
        if (mine !== turn.current) return false;
        versions.current.clear();
        for (const row of full)
          for (const engine of row.engines) {
            const install = engine.install;
            if (install?.path && install.version)
              versions.current.set(
                versionKey(engine.id, engine.kind, install.path),
                install.version,
              );
          }
        setRows(full);
        return true;
      } catch (failure) {
        if (mine !== turn.current) return false;
        setFailed(true);
        if (recheck) throw failure;
        return false;
      } finally {
        if (mine === turn.current) setChecking(false);
      }
    },
    [includeVersions],
  );
  useEffect(() => {
    void load(false);
    return () => {
      turn.current++;
    };
  }, [load, switches, known]);
  return {
    rows,
    /** Still reading the first rows. */
    loading: rows === null && !failed,
    checking,
    recheck: () => load(true),
    reload: async () => {
      await load(false);
    },
  };
}

/** Where a version found is kept: the engine, and the path it was read at. */
function versionKey(id: string, kind: string, path: string) {
  return `${id}:${kind}:${path}`;
}
