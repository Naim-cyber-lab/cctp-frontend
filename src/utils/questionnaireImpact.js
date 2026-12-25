import { evaluateQuestionnaireExpression, isQuestionVisible, widgetFits, widgetScope } from "./questionnaireLogic.js";

/** 1082 — Questions qu'une réponse affiche, masque ou rend possibles. Aucun référentiel de dépendances ici : tout est déduit des règles d'affichage
 *  du questionnaire (standard + agence) et du moteur qui décide réellement de l'affichage (isQuestionVisible). */
const text = (value) => (Array.isArray(value) ? value.join(" ; ") : String(value ?? "")).trim();
const isGroup = (expr) => expr?.op === "and" || expr?.op === "or";

/** Questions réellement lues par une condition simple, observées en l'évaluant (couvre aussi les conditions nommées du moteur). */
function readsOf(leaf) {
  const seen = new Set();
  evaluateQuestionnaireExpression(leaf, new Proxy({}, { get: (_t, key) => { if (typeof key === "string") seen.add(key); return undefined; } }));
  return seen;
}
const leavesOf = (expr) => (!expr || expr.op === "true" ? [] : isGroup(expr) ? (expr.args || []).flatMap(leavesOf) : [expr]);

/** true / false quand la seule réponse testée suffit à décider, null quand cela dépend encore d'une autre réponse. */
function decidedBy(expr, questionId, answers) {
  if (!expr || expr.op === "true") return true;
  if (isGroup(expr)) {
    const parts = (expr.args || []).map((arg) => decidedBy(arg, questionId, answers)), stop = expr.op === "or";
    return parts.includes(stop) ? stop : parts.includes(null) ? null : !stop;
  }
  const reads = readsOf(expr), result = evaluateQuestionnaireExpression(expr, answers);
  if (!reads.has(questionId)) return null;
  return reads.size === 1 || result ? result : null;
}

function conditionText(expr, label) {
  if (isGroup(expr)) return (expr.args || []).map((arg) => { const t = conditionText(arg, label); return isGroup(arg) ? `(${t})` : t; }).join(expr.op === "and" ? " et " : " ou ");
  const name = `« ${label(expr.q)} »`, values = (expr.values || []).map((v) => `« ${v} »`).join(" ou ");
  switch (expr.op) {
    case "eq": return expr.value ? `${name} = « ${expr.value} »` : `${name} est vide`;
    case "neq": return expr.value ? `${name} n’est pas « ${expr.value} »` : `${name} est renseignée`;
    case "contains": return `${name} contient « ${expr.value} »`;
    case "not_contains": return `${name} ne contient pas « ${expr.value} »`;
    case "in": return `${name} = ${values}`;
    case "contains_any": return `${name} contient ${values}`;
    default: return `la réponse à ${[...readsOf(expr)].map((id) => `« ${label(id)} »`).join(" ou ")} le demande`;
  }
}

/** [{ id, label, kind: SHOWN | LATER | HIDDEN, condition, required, answered, feeds, workId, works }] pour `answer` donnée à `questionId`. */
export function questionEffects({ manifest, state, target, targets = [], scope, questionId, answer, options = [], feeds = {}, skip = new Set() }) {
  const rules = manifest.applicability?.rules || {}, byId = Object.fromEntries(manifest.questions.map((q) => [q.id, q]));
  const label = (id) => byId[id]?.label || id, isProject = scope === "project";
  const dependents = new Set(manifest.questions.map((q) => q.id).filter((id) => id !== questionId && !skip.has(id) && leavesOf(rules[id]?.display?.expr).some((leaf) => readsOf(leaf).has(questionId))));
  if (!dependents.size) return [];
  const project = { ...(state?.inheritedProject || {}), ...(state?.project || {}) };
  const saved = state?.works || [], works = isProject ? saved : saved.filter((w) => String(w.id) === String(target));
  if (!isProject && !works.length) works.push({ id: target, family: targets.find((t) => t.id === target)?.family, answers: {} });
  // mêmes périmètres que l'écran : les questions du projet ne lisent que les réponses du projet ; celles d'un ouvrage lisent le projet puis l'ouvrage
  const places = [...(isProject ? [{ scope: "project", answers: project, own: project }] : []),
    ...works.map((w) => ({ scope: "work", work: w, answers: { ...project, ...(w.answers || {}), __family: w.family }, own: w.answers || {} }))];
  const found = new Map();
  for (const place of places) for (const widget of manifest.widgets) {
    if (widgetScope(widget) !== place.scope || (place.work && !widgetFits(widget, place.work.family))) continue;
    for (const id of widget.questions) {
      if (!dependents.has(id) || !byId[id]) continue;
      const visibleWith = (value) => isQuestionVisible(id, manifest.applicability, { ...place.answers, [questionId]: value });
      const expr = rules[id].display.expr, decided = decidedBy(expr, questionId, { ...place.answers, [questionId]: answer });
      let kind;
      if (visibleWith(answer)) {
        // affichée quelle que soit la réponse : ce n'est pas une conséquence de celle-ci
        if (["", "Non", ...options].every((value) => text(value) === text(answer) || visibleWith(value))) continue;
        kind = "SHOWN";
      } else if (rules[id].scope?.strict_family && !isQuestionVisible(id, { rules: { [id]: { scope: rules[id].scope } } }, place.answers)) continue;   // jamais posée pour cette famille
      else kind = decided === false ? "HIDDEN" : "LATER";
      const name = place.work ? text(place.work.answers?.["Q-W01"]) || place.work.label || place.work.id : null, before = found.get(id);
      const rank = { SHOWN: 0, LATER: 1, HIDDEN: 2 };
      if (before && rank[before.kind] < rank[kind]) continue;
      const names = before && before.kind === kind ? before.names : [];
      found.set(id, { id, label: label(id), kind, condition: conditionText(expr, label), required: Boolean(rules[id].display.required_when_visible), answered: Boolean(text(place.own[id])), feeds: feeds[id] || [], place: [widget.step, widget.title].filter(Boolean).join(" · "),
        workId: before?.kind === kind ? before.workId : place.work?.id ?? null, names: name && !names.includes(name) ? [...names, name] : names });
    }
  }
  // les questions qui dépendent le plus directement de cette réponse d'abord
  const depth = (id) => leavesOf(rules[id].display.expr).length;
  return [...found.values()].sort((a, b) => depth(a.id) - depth(b.id)).map(({ names, ...item }) => ({ ...item, works: isProject && names.length ? names : null }));
}
