/** CCTP-UX : un seul calcul pour tous les compteurs du questionnaire. Chaque question applicable a un seul état. */
export const STATUS = { done: "Renseignée", confirm: "À confirmer", conflict: "Conflit à résoudre", missing: "À compléter", optional: "Facultative" };
// question qui donne le type d'un ouvrage de cette famille
export const TYPE_QUESTION = { cloison: "Q-CLO01", doublage: "Q-DOU01", plafond: "Q-PLF03", habillage: "Q-HAB01", acoustique: "Q-ACO05" };

/** Nécessaire à une rédaction utile : nom, localisation et type de l'ouvrage, puis les précisions d'une exigence à laquelle on a répondu « Oui ». Le reste est facultatif. */
export function isNecessary(question, work) {
  const rule = String(question.display_rule || "");
  if (/optionnel|facultati/i.test(rule)) return false;
  return Boolean(work && ["Q-W01", "Q-W02", TYPE_QUESTION[work.family]].includes(question.id)) || /=\s*oui/i.test(rule);
}
const live = (state) => (state.conflicts || []).filter((row) => !row.resolved);
export const conflictOf = (state, scope, id) => live(state).find((row) => row.kind !== "to_confirm" && row.questionId === id && row.workId === scope);
export const doubtOf = (state, scope, id) => live(state).find((row) => row.kind === "to_confirm" && row.questionId === id && row.workId === scope);

/** `rows` : questions applicables ({scope, id, question, work, answered, pending}). */
export function withStatus(rows, state) {
  return rows.map((row) => ({ ...row, status: conflictOf(state, row.scope, row.id) ? "conflict" : row.pending || doubtOf(state, row.scope, row.id) ? "confirm" : row.answered ? "done" : isNecessary(row.question, row.work) ? "missing" : "optional" }));
}
export function countStatus(rows) {
  const out = { total: rows.length, done: 0, confirm: 0, conflict: 0, missing: 0, optional: 0 };
  rows.forEach((row) => { out[row.status] += 1; });
  return { ...out, todo: out.confirm + out.conflict + out.missing };
}
/** Conflits et propositions dont la question n'est pas affichée : ils restent à trancher. */
export const hiddenDecisions = (rows, state) => { const seen = new Set(rows.map((row) => `${row.scope}|${row.id}`)); return live(state).filter((row) => !seen.has(`${row.workId}|${row.questionId}`) && (row.workId === "project" || (state.works || []).some((work) => work.id === row.workId))); };
