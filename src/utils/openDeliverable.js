/** 1047 — un seul chemin pour ouvrir un élément précis du projet, par ses identifiants (jamais par son libellé). L'événement est traité par ExactNavigation. */
const NAMES = { question: "Voir la question", field: "Voir le champ", issues: "Voir le point à traiter", estimate: "Voir le poste d’estimation", notice: "Voir le passage de la notice", cctp: "Voir le passage du CCTP", dpgf: "Voir le poste DPGF", planning: "Voir l’activité Planning", control: "Voir le prérequis Planning", general: "Voir les informations générales", work: "Voir l’ouvrage" };
// questions communes à tous les lots : elles se renseignent une seule fois, dans le cadrage du projet, jamais dans le questionnaire d'un lot
const SHARED = { "Q-P01": { module: "field", fieldKey: "project_nature" }, "Q-P02": { module: "field", fieldKey: "building_type" }, "Q-P03": { module: "field", fieldKey: "occupied_site" }, "Q-P04": { module: "general", field: "constraints" }, "Q-P16": { module: "general", field: "phases" } };
const real = (target) => (target.module === "question" && SHARED[target.questionId]) || target;
export const openTarget = (asked) => { const target = real(asked); send(target); };
const send = (target) => window.dispatchEvent(new CustomEvent("calepin:goto", { detail: target }));
const known = (t) => ({ question: t.lotId && t.questionId, field: t.fieldKey, issues: t.id || t.ruleId, estimate: t.id || t.catalogId, notice: t.id, cctp: t.lotId && t.text, dpgf: t.lotId && t.key, planning: t.key, control: t.holdpointId || t.key, general: true, work: t.lotId && t.workId })[t.module];
/** { label, go } vers l'élément, ou null quand on n'a pas de quoi l'identifier (aucun lien vague vers une page de module). */
export function openDeliverable(module, ids, onClose) {
  const target = real({ ...ids, module });
  return NAMES[target.module] && known(target) ? { label: NAMES[target.module], go: () => { onClose?.(); openTarget(target); } } : null;
}
