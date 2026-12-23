import { useSyncExternalStore } from "react";

/** 1044 — Réponses du questionnaire telles qu'elles sont à l'écran, partagées avec la fenêtre de personnalisation (une seule source de vérité).
 *  { projectId, state, saved, failed, savedCount, activeWorkId } ; `saved` = tout est enregistré sur le serveur. null quand aucun questionnaire n'est ouvert. */
let snapshot = null;
const listeners = new Set();
const emit = () => listeners.forEach((listener) => listener());
export const publishLive = (patch) => {
  const next = { savedCount: 0, ...(snapshot?.projectId === patch.projectId ? snapshot : {}), ...patch };
  if (next.saved && (!snapshot?.saved || snapshot.state !== next.state)) next.savedCount += 1;   // nouvel état enregistré : les conséquences sont à recalculer
  if (snapshot && Object.keys(next).every((key) => next[key] === snapshot[key])) return;
  snapshot = next; emit();
};
export const clearLive = (projectId) => { if (snapshot?.projectId === projectId) { snapshot = null; emit(); } };
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
export function useQuestionnaireLive(projectId) {
  const live = useSyncExternalStore(subscribe, () => snapshot);
  return live?.projectId === projectId ? live : null;
}
const asText = (value) => (Array.isArray(value) ? value.join(" ; ") : String(value ?? ""));
/** Réponse à l'écran pour une cible (« project » ou identifiant d'ouvrage) ; undefined si le questionnaire ouvert ne la contient pas. */
export function liveAnswer(live, target, questionId) {
  if (!live || !target) return undefined;
  if (target === "project") return questionId in (live.state?.inheritedProject || {}) ? undefined : asText(live.state?.project?.[questionId]);
  const work = (live.state?.works || []).find((item) => String(item.id) === String(target));
  return work ? asText(work.answers?.[questionId]) : undefined;
}
