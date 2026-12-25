import { useSyncExternalStore } from "react";

/** 1044 — état du cadrage tel qu'il est à l'écran, partagé avec la fenêtre de personnalisation d'un champ : { projectId, state, savedCount, failed }. */
let snapshot = null;
const listeners = new Set();
export const publishCadrage = (projectId, patch, saved = false) => {
  const before = snapshot?.projectId === projectId ? snapshot : { projectId, savedCount: 0 };
  snapshot = { ...before, ...patch, savedCount: before.savedCount + (saved ? 1 : 0) }; listeners.forEach((l) => l());
};
const subscribe = (l) => { listeners.add(l); return () => listeners.delete(l); };
export function useCadrageLive(projectId) { const live = useSyncExternalStore(subscribe, () => snapshot); return live?.projectId === projectId ? live : null; }
/** Valeur à l'écran d'un chemin simple (« project.occupied_site ») ; undefined quand le chemin n'est pas dans l'état. */
export function cadrageValue(live, path) {
  if (!live?.state || !path) return undefined;
  let node = live.state;
  for (const key of String(path).split(".")) { if (node === null || typeof node !== "object" || !(key in node)) return undefined; node = node[key]; }
  return node !== null && typeof node === "object" ? undefined : node;
}
