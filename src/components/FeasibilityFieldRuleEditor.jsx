import { useMemo, useState } from "react";
import { apiFetch } from "../api/client";

/** FEAS-CADRAGE-013 : éditeur de règle DANS le tiroir d'un champ du cadrage. Condition = ce champ ; conséquences = Points à traiter, Estimation, Notice.
 *  Il écrit les MÊMES objets que la Bibliothèque (PUT /feasibility-rules puis publication) : une règle créée ici apparaît dans la Bibliothèque et inversement — aucun second moteur. */
const POINT_TYPES = [["ADD_STUDY_OR_ACTION", "Étude ou action à obtenir"], ["ADD_POINT_TO_SECURE", "Point à sécuriser"]];
const VISIBILITY = [["UNTIL_RESOLVED", "Tant que le point n’est pas résolu"], ["ALWAYS", "Toujours"], ["HIDDEN", "Ne pas afficher"]];
const errorText = (error) => error?.detail?.message || error?.message || "Une erreur est survenue";

/** La règle tient-elle dans cet éditeur ? (une condition sur CE champ, mode « ajouter ») : sinon on renvoie vers la Bibliothèque. */
export const editableHere = (rule, fieldKey) => rule.mode === "ADD" && (rule.conditions?.children || []).length === 1 && rule.conditions.children[0].field === fieldKey && rule.status !== "ARCHIVED";

export function FieldRuleEditor({ fieldKey, code, rulesData, rule, onDone, onCancel }) {
  const field = rulesData.vocabulary.fields.find((f) => f.key === fieldKey);
  const initial = useMemo(() => rule ? { ...rule, actions: (rule.actions || []).map((a) => ({ ...a })), answers: [].concat(rule.conditions.children[0].value || []) }
    : { rule_key: null, name: "", description: "", category: "TECHNICAL", mode: "ADD", priority: 500, actions: [], notice_wording: "", notice_visibility: "UNTIL_RESOLVED", answers: code && code !== "UNKNOWN" && field.values.some((v) => v.code === code) ? [code] : [] }, [rule, code, field]);
  const [draft, setDraft] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState(""), [note, setNote] = useState(""), [tested, setTested] = useState(false);
  const label = (c) => field.values.find((v) => v.code === c)?.label || c;
  const name = draft.name.trim() || `${field.label} : ${draft.answers.map(label).join(" ou ") || "…"}`;
  const setAction = (index, patch) => setDraft({ ...draft, actions: draft.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)) });
  const payload = () => ({ rule_key: draft.rule_key, name, description: draft.description || "", category: draft.category, mode: "ADD", base_rule_id: null, priority: draft.priority,
    conditions: { operator: "AND", children: [{ field: fieldKey, operator: "IN", value: draft.answers }] }, actions: draft.actions.filter((a) => (a.type === "ADD_COMPONENT" ? a.component_id : (a.label || "").trim())).map((a) => (a.type === "ADD_COMPONENT" ? { type: "ADD_COMPONENT", component_id: a.component_id, include: a.include || "SUGGEST" } : { type: a.type, label: a.label.trim(), item_type: a.item_type || "STUDY" })),
    notice_wording: draft.notice_wording.trim(), notice_visibility: draft.notice_visibility });
  const run = async (publish) => {
    setBusy(true); setError(""); setNote("");
    try {
      if (!draft.answers.length) throw { message: "Choisissez au moins une réponse qui déclenche la règle." };
      const body = payload();
      if (!body.actions.length && !body.notice_wording) throw { message: "Ajoutez au moins une conséquence : point à traiter, poste d’estimation ou mention dans la Notice." };
      const saved = await apiFetch("/feasibility-rules", { method: "PUT", body: JSON.stringify(body) });
      if (publish) await apiFetch(`/feasibility-rules/${saved.rule_key}/publish`, { method: "POST", body: JSON.stringify({ propose_existing: false }) });
      setDraft({ ...draft, rule_key: saved.rule_key }); setNote(publish ? "Règle publiée pour les nouveaux projets de l’agence. Elle apparaît aussi dans Bibliothèque › Faisabilité › Règles de faisabilité." : "Brouillon enregistré (il n’est appliqué à aucun projet tant qu’il n’est pas publié).");
      onDone?.(!!publish);
    } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  const applies = draft.answers.includes(code);
  const components = rulesData.vocabulary.components;
  return <section data-feas-rule-editor style={{ border: "1px solid #cfd8c7", borderRadius: 10, padding: 10, display: "grid", gap: 8 }}>
    <b>{draft.rule_key ? "Modifier la règle" : "Nouvelle règle sur ce champ"}</b>
    <label>Nom de la règle<input data-feas-rule-name maxLength={200} placeholder={name} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
    <fieldset data-feas-rule-when style={{ border: 0, padding: 0, margin: 0 }}><legend><b>Quand</b> « {field.label} » est :</legend>
      {field.values.map((v) => <label key={v.code} className="inline-check" style={{ display: "inline-flex", gap: 4, marginRight: 10 }}><input type="checkbox" data-feas-rule-answer={v.code} checked={draft.answers.includes(v.code)} onChange={(e) => setDraft({ ...draft, answers: e.target.checked ? [...draft.answers, v.code] : draft.answers.filter((c) => c !== v.code) })} /> {v.label}</label>)}</fieldset>
    <div data-feas-rule-points style={{ display: "grid", gap: 4 }}><b>Points à traiter</b>
      {draft.actions.map((a, index) => a.type !== "ADD_COMPONENT" && <div key={index} data-feas-rule-action="points" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <select aria-label="Type de point" value={a.type} onChange={(e) => setAction(index, { type: e.target.value })}>{POINT_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <input aria-label="Intitulé du point" placeholder="Intitulé (ex. Étude géotechnique à confirmer)" value={a.label || ""} onChange={(e) => setAction(index, { label: e.target.value })} style={{ flex: 1, minWidth: 140 }} />
        <button type="button" className="link-button" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })}>Supprimer</button></div>)}
      <button type="button" className="secondary" data-feas-rule-add-point onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "ADD_STUDY_OR_ACTION", label: "", item_type: "STUDY" }] })} style={{ justifySelf: "start" }}>+ Point à traiter</button></div>
    <div data-feas-rule-estimation style={{ display: "grid", gap: 4 }}><b>Estimation</b>
      {draft.actions.map((a, index) => a.type === "ADD_COMPONENT" && <div key={index} data-feas-rule-action="estimation" style={{ display: "flex", gap: 6 }}>
        <select aria-label="Poste d’estimation" value={a.component_id || ""} onChange={(e) => setAction(index, { component_id: e.target.value })} style={{ flex: 1 }}><option value="">— poste —</option>{components.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <button type="button" className="link-button" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })}>Supprimer</button></div>)}
      <button type="button" className="secondary" data-feas-rule-add-component onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "ADD_COMPONENT", component_id: "", include: "SUGGEST" }] })} style={{ justifySelf: "start" }}>+ Poste d’estimation</button></div>
    <div data-feas-rule-notice style={{ display: "grid", gap: 4 }}><b>Notice</b>
      <textarea data-feas-rule-wording rows={2} maxLength={1000} aria-label="Mention dans la Notice" placeholder="Mention dans « Points restant à sécuriser » (facultatif)" value={draft.notice_wording} onChange={(e) => setDraft({ ...draft, notice_wording: e.target.value })} />
      {draft.notice_wording.trim() && <select aria-label="Affichage dans la Notice" value={draft.notice_visibility} onChange={(e) => setDraft({ ...draft, notice_visibility: e.target.value })}>{VISIBILITY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</div>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <button type="button" className="secondary" data-feas-rule-test disabled={!code} title={code ? undefined : "La valeur de ce champ n’est pas renseignée"} onClick={() => setTested(true)}>Tester sur ce projet</button>
      <button type="button" className="secondary" data-feas-rule-save disabled={busy} onClick={() => run(false)}>Enregistrer le brouillon</button>
      <button type="button" className="primary" data-feas-rule-publish disabled={busy} onClick={() => run(true)}>Publier pour l’agence</button>
      <button type="button" className="link-button" data-feas-rule-cancel onClick={onCancel}>Fermer l’éditeur</button></div>
    {tested && <small data-feas-rule-test-result>Avec la valeur actuelle de ce projet : {applies ? "cette règle s’appliquerait (points, postes et mention ci-dessus)." : "cette règle ne s’appliquerait pas."} Rien n’est enregistré par ce test.</small>}
    {error && <div className="err" role="alert" data-feas-rule-error>{error}</div>}
    {note && <small data-feas-rule-note>{note}</small>}
    <small className="muted">Les règles sont celles de la Bibliothèque : elles valent pour les nouveaux projets de l’agence. Les projets en cours ne changent pas.</small>
  </section>;
}
