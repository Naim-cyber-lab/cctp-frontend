// ING-UX-03 — une seule règle pour ranger une information lue : l'écran, ses compteurs et ses catégories la partagent. Aucun élément n'est compté deux fois.
export const GENERAL_KINDS = { GENERAL: "Prescription générale", CONDITIONAL: "Prescription conditionnelle", ADMIN: "Clause administrative", CHAPTER: "Titre de chapitre" };   // 1046 : ne décrit aucun ouvrage précis

const TREATED = { APPLIED: ["Appliquée", "ok"], NO_CHANGE: ["Déjà à jour", "ok"], KEPT: ["Conservée", "ref"], CHANGED: ["Modifiée depuis", "ref"] };

/** { category, label, tone, group } : group = "todo" (à traiter), "done" (traité) ou "free" (aucune action nécessaire). */
export function statusOf(fact) {
  const { decision, application, reliability, blocked, isWork } = fact.review;
  if (decision.code === "REJECTED") return { category: "closed", label: decision.label, tone: "ref", group: "done" };
  if (decision.code === "VALIDATED") {
    if (application.code === "FAILED") return { category: "failed", label: "Échec d’application", tone: "error", group: "todo" };
    if (application.code === "INCOMPLETE") return blocked ? { category: "done", label: "Conservée", tone: "ref", group: "done" } : { category: "loose", label: "À rattacher", tone: "todo", group: "todo" };
    const [label, tone] = TREATED[application.code] || [application.label, "ref"];
    return { category: "done", label, tone, group: "done" };
  }
  if (GENERAL_KINDS[fact.context?.kind]) return { category: "general", label: "Pour information", tone: "ref", group: "free" };
  if (blocked) return { category: "reference", label: "Pour information", tone: "ref", group: "free" };
  if (decision.code === "CONFLICT") return { category: "conflicts", label: "Conflit", tone: "error", group: "todo" };
  if (isWork) return { category: "todo", label: "À rattacher", tone: "todo", group: "todo" };
  return { category: "todo", label: reliability.code === "INFERRED" ? "À confirmer" : "À vérifier", tone: "todo", group: "todo" };
}

/** Un conflit par champ, même s'il oppose plusieurs lectures. */
export const conflictGroups = (facts) => Object.values(facts.reduce((acc, f) => {
  const x = f.review.fields[0] || {}, key = `${x.workId || x.work || ""}|${x.label || f.concept_id}`;
  (acc[key] ||= { key, facts: [] }).facts.push(f); return acc;
}, {}));

const fold = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Recherche commune : chaque mot tapé doit se trouver quelque part dans l'information. */
export const found = (query, ...texts) => { const all = fold(texts.flat(3).filter(Boolean).join(" ")); return fold(query).split(/\s+/).every((w) => all.includes(w)); };
