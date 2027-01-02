import { useMemo, useState } from "react";
import { apiFetch } from "../api/client";

/** FEAS-CADRAGE-013 / FEAS-RULES-INLINE-001 : éditeur de règle DANS le tiroir d'un champ du cadrage, sans passer par la Bibliothèque.
 *  SI (une ou plusieurs conditions, ET / OU) ALORS (points à traiter, postes d'estimation, mention dans la Notice). Il écrit les MÊMES objets que la Bibliothèque
 *  (PUT /feasibility-rules puis publication) : une règle créée ici apparaît dans la Bibliothèque et inversement — aucun second moteur. */
const POINT_TYPES = [["ADD_STUDY_OR_ACTION", "Étude ou action à obtenir"], ["ADD_POINT_TO_SECURE", "Point à sécuriser"]];
/** Types d'étude ou d'action déjà connus du moteur : « Déclencher une étude ou une action » (FEAS-IMPACT-TYPES-001). */
export const ITEM_TYPES = [["STUDY", "Étude"], ["INVESTIGATION", "Investigation"], ["ACTION", "Action à mener"], ["DOCUMENT", "Document à obtenir"], ["VISIT", "Visite"], ["QUOTE", "Devis à demander"], ["VALIDATION", "Validation"], ["OTHER", "Autre"]];
const VISIBILITY =[["UNTIL_RESOLVED", "Tant que le point n’est pas résolu"], ["ALWAYS", "Toujours"], ["HIDDEN", "Ne pas afficher"]];
const OPERATORS = [["IN", "est l’un de"], ["NOT_IN", "n’est aucun de"]];
const OPERATOR_TEXT = { EQ: "est", NEQ: "n’est pas", IN: "est", NOT_IN: "n’est pas" };
/** Type d'une donnée : « enum » (liste de réponses), « number » ou « text » (saisie libre). */
const kindOf = (fields, key) => { const kind = fields.find((f) => f.key === key)?.kind || "enum"; return kind === "multi" ? "enum" : kind; };   // un choix multiple se saisit comme une liste de réponses
const isMulti = (fields, key) => fields.find((f) => f.key === key)?.kind === "multi";
const MULTI_OPS = [["IN", "contient l’un de"], ["NOT_IN", "ne contient aucun de"]];
const COMPARATOR_TEXT = { NUM_EQ: "est égal à", NUM_NEQ: "est différent de", GT: "est supérieur à", GTE: "est supérieur ou égal à", LT: "est inférieur à", LTE: "est inférieur ou égal à", CONTAINS: "contient", NOT_CONTAINS: "ne contient pas" };
const NUMBER_OPS = [["NUM_EQ", "est égal à"], ["NUM_NEQ", "est différent de"], ["GT", "est supérieur à"], ["GTE", "est supérieur ou égal à"], ["LT", "est inférieur à"], ["LTE", "est inférieur ou égal à"]];
const TEXT_OPS = [["CONTAINS", "contient"], ["NOT_CONTAINS", "ne contient pas"]];
const freshCond = (kind) => (kind === "number" ? { operator: "GT", value: [], text: "" } : kind === "text" ? { operator: "CONTAINS", value: [], text: "" } : { operator: "IN", value: [] });
const MODULES = [["CCTP", "CCTP"], ["DPGF", "DPGF"], ["PLANNING", "Planning"]];
const errorText = (error) => error?.detail?.message || error?.message || "Une erreur est survenue";

/** La règle tient-elle dans cet éditeur ? (mode « ajouter » qui s'appuie sur ce champ) : les règles qui remplacent ou désactivent une règle du Standard restent dans la Bibliothèque. */
export const editableHere = (rule, fieldKey) => rule.mode === "ADD" && rule.status !== "ARCHIVED" && (rule.conditions?.children || []).every((child) => child.field && !["BETWEEN", "IS_EMPTY", "IS_FILLED"].includes(child.operator)) && (rule.conditions?.children || []).some((child) => child.field === fieldKey);

/** `beforeSave` (facultatif) : appelé avec le corps de la règle juste avant l'enregistrement ; il peut créer ce dont la règle dépend (ex. la question en cours de saisie) et renvoyer le corps corrigé. */
/** 1063 : conséquences exécutées dans les livrables (même moteur de règles que les points et l'estimation). */
const EFFECTS = {
  ADD_CCTP_PRESCRIPTION: { key: "cctp", title: "Prescription ajoutée au CCTP", button: "Prescription CCTP", summary: "ajoute une prescription au CCTP", placeholder: "Ex. Les interventions sont réalisées en dehors des horaires d’ouverture de l’établissement." },
  ADD_DPGF_ITEM: { key: "dpgf", title: "Poste proposé dans la DPGF", button: "Poste DPGF", summary: "propose un poste dans la DPGF", placeholder: "Description du poste (facultative)" },
  ADD_PLANNING_CONSTRAINT: { key: "planning", title: "Contrainte ajoutée au Planning", button: "Contrainte Planning", summary: "ajoute une contrainte au Planning", placeholder: "Ex. Plages d’intervention à définir avec l’exploitant avant démarrage." },
};

export function FieldRuleEditor({ fieldKey, code, rulesData, rule, onDone, onCancel, beforeSave }) {
  const fields = rulesData.vocabulary.fields.filter((one) => one.kind !== "date");   // une date ne se compare que dans la Bibliothèque
  const field = fields.find((f) => f.key === fieldKey);
  const initial = useMemo(() => rule
    ? { ...rule, actions: (rule.actions || []).map((a) => ({ ...a })), group: rule.conditions?.operator === "OR" ? "OR" : "AND", conds: (rule.conditions?.children || []).map((c) => (kindOf(fields, c.field) === "enum" ? { field: c.field, operator: c.operator === "EQ" ? "IN" : c.operator === "NEQ" ? "NOT_IN" : c.operator, value: [].concat(c.value || []) } : { field: c.field, operator: c.operator, value: [], text: String([].concat(c.value ?? "")[0] ?? "") })) }
    : { rule_key: null, name: "", description: "", category: "TECHNICAL", mode: "ADD", priority: 500, actions: [], notice_wording: "", notice_visibility: "UNTIL_RESOLVED", group: "AND", conds: [kindOf(fields, fieldKey) === "enum" ? { field: fieldKey, operator: "IN", value: code && code !== "UNKNOWN" && field.values.some((v) => v.code === code) ? [code] : [] } : { field: fieldKey, ...freshCond(kindOf(fields, fieldKey)) }] }, [rule, code, field, fieldKey]);
  const [draft, setDraft] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState(""), [note, setNote] = useState(""), [tested, setTested] = useState(false);
  const def = (key) => fields.find((f) => f.key === key);
  const valueLabel = (key, c) => def(key)?.values.find((v) => v.code === c)?.label || c;
  const filled = (c) => (kindOf(fields, c.field) === "enum" ? c.value.length > 0 : String(c.text || "").trim() !== "");
  const sentence = draft.conds.filter(filled).map((c) => (kindOf(fields, c.field) === "enum" ? `${def(c.field)?.label || c.field} ${isMulti(fields, c.field) ? (c.operator === "NOT_IN" ? "ne contient aucun de" : "contient") : OPERATOR_TEXT[c.operator]} ${c.value.map((v) => valueLabel(c.field, v)).join(" ou ")}` : `${def(c.field)?.label || c.field} ${COMPARATOR_TEXT[c.operator]} ${kindOf(fields, c.field) === "text" ? `« ${c.text.trim()} »` : c.text.trim()}`)).join(draft.group === "OR" ? " OU " : " ET ");
  const name = draft.name.trim() || sentence || `${field.label} : …`;
  const setAction = (index, patch) => setDraft({ ...draft, actions: draft.actions.map((a, i) => (i === index ? { ...a, ...patch } : a)) });
  const setCond = (index, patch) => setDraft({ ...draft, conds: draft.conds.map((c, i) => (i === index ? { ...c, ...patch } : c)) });
  const payload = () => ({ rule_key: draft.rule_key, name, description: draft.description || "", category: draft.category, mode: "ADD", base_rule_id: null, priority: draft.priority,
    conditions: { operator: draft.group, children: draft.conds.filter(filled).map((c) => ({ field: c.field, operator: c.operator, value: kindOf(fields, c.field) === "enum" ? c.value : c.text.trim() })) }, actions: draft.actions.filter((a) => (a.type === "ADD_COMPONENT" ? a.component_id : EFFECTS[a.type] ? (a.text || a.label || "").trim() : (a.label || "").trim())).map((a) => (EFFECTS[a.type] ? { type: a.type, text: (a.text || "").trim(), label: (a.label || a.text || "").trim(), unit: a.unit || "forfait" } : a.type === "ADD_COMPONENT" ? { type: "ADD_COMPONENT", component_id: a.component_id, include: a.include || "SUGGEST" } : a.type === "ADD_PROJECT_INFO" ? { type: "ADD_PROJECT_INFO", label: a.label.trim(), text: (a.text || "").trim(), modules: a.modules || [] } : { ...a, type: a.type, label: a.label.trim(), item_type: a.item_type || "STUDY", modules: a.modules || [] })),
    notice_wording: draft.notice_wording.trim(), notice_visibility: draft.notice_visibility });
  const run = async (publish) => {
    setBusy(true); setError(""); setNote("");
    try {
      if (!draft.conds.length || draft.conds.some((c) => !filled(c))) throw { message: "Chaque condition doit avoir au moins une réponse, un nombre ou un texte renseigné." };
      let body = payload();
      if (!body.actions.length && !body.notice_wording) throw { message: "Ajoutez au moins une conséquence : point à traiter, poste d’estimation ou mention dans la Notice." };
      if (beforeSave) body = await beforeSave(body);
      const saved = await apiFetch("/feasibility-rules", { method: "PUT", body: JSON.stringify(body) });
      if (publish) await apiFetch(`/feasibility-rules/${saved.rule_key}/publish`, { method: "POST", body: JSON.stringify({ propose_existing: false }) });
      setDraft({ ...draft, rule_key: saved.rule_key }); setNote(publish ? "Règle publiée pour les nouveaux projets de l’agence. Elle apparaît aussi dans Bibliothèque › Faisabilité › Règles de faisabilité." : "Brouillon enregistré (il n’est appliqué à aucun projet tant qu’il n’est pas publié).");
      onDone?.(!!publish);
    } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  /** Cette condition est-elle vraie pour la valeur actuelle de CE champ ? Les conditions sur d'autres champs ne sont pas connues ici : « dépend d'autres champs ». */
  const evaluate = (c) => c.field !== fieldKey || kindOf(fields, c.field) !== "enum" ? null : (c.operator === "IN" ? c.value.includes(code) : !c.value.includes(code));
  const results = draft.conds.map(evaluate), known = results.filter((r) => r !== null);
  const verdict = !code && known.length ? "inconnue" : known.length < results.length ? (draft.group === "AND" && known.includes(false) ? "non" : draft.group === "OR" && known.includes(true) ? "oui" : "partielle") : (draft.group === "AND" ? known.every(Boolean) : known.some(Boolean)) ? "oui" : "non";
  const components = rulesData.vocabulary.components;
  const remaining = fields.filter((f) => !draft.conds.some((c) => c.field === f.key));
  return <section data-feas-rule-editor style={{ border: "1px solid #cfd8c7", borderRadius: 10, padding: 10, display: "grid", gap: 8 }}>
    <b>{draft.rule_key ? "Modifier la règle" : "Nouvelle règle"}</b>
    <label>Nom de la règle<input data-feas-rule-name maxLength={200} placeholder={name} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
    <fieldset data-feas-rule-when style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}><legend><b>SI</b></legend>
      {draft.conds.map((c, index) => <div key={index} data-feas-rule-condition={index} style={{ display: "grid", gap: 4, border: "1px solid #eef0ec", borderRadius: 8, padding: 8 }}>
        {index > 0 && <span style={{ fontSize: 12 }}><b>{draft.group === "OR" ? "OU" : "ET"}</b></span>}
        <span style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          {index === 0 && c.field === fieldKey ? <b>« {field.label} »</b> : <select aria-label="Champ de la condition" data-feas-rule-field value={c.field} onChange={(e) => setCond(index, { field: e.target.value, ...freshCond(kindOf(fields, e.target.value)) })}>{[def(c.field), ...remaining].filter(Boolean).map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select>}
          <select aria-label="Comparaison" data-feas-rule-operator value={c.operator} onChange={(e) => setCond(index, { operator: e.target.value })}>{(kindOf(fields, c.field) === "number" ? NUMBER_OPS : kindOf(fields, c.field) === "text" ? TEXT_OPS : isMulti(fields, c.field) ? MULTI_OPS : OPERATORS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          {index > 0 && <button type="button" className="link-button" data-feas-rule-remove-condition onClick={() => setDraft({ ...draft, conds: draft.conds.filter((_, i) => i !== index) })}>Retirer</button>}</span>
        {kindOf(fields, c.field) !== "enum" && <input data-feas-rule-value aria-label="Valeur de la comparaison" type={kindOf(fields, c.field) === "number" ? "number" : "text"} maxLength={100} placeholder={kindOf(fields, c.field) === "number" ? "Nombre" : "Texte recherché"} value={c.text || ""} onChange={(e) => setCond(index, { text: e.target.value })} style={{ maxWidth: 220 }} />}
        <span>{(def(c.field)?.values || []).map((v) => <label key={v.code} className="inline-check" style={{ display: "inline-flex", gap: 4, marginRight: 10 }}><input type="checkbox" {...(index === 0 && c.field === fieldKey ? { "data-feas-rule-answer": v.code } : {})} checked={c.value.includes(v.code)} onChange={(e) => setCond(index, { value: e.target.checked ? [...c.value, v.code] : c.value.filter((x) => x !== v.code) })} /> {v.label}</label>)}</span></div>)}
      <span style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        {remaining.length > 0 && <button type="button" className="secondary" data-feas-rule-add-condition onClick={() => setDraft({ ...draft, conds: [...draft.conds, { field: remaining[0].key, ...freshCond(kindOf(fields, remaining[0].key)) }] })}>+ Ajouter une condition</button>}
        {draft.conds.length > 1 && <label>Les conditions sont liées par <select data-feas-rule-group value={draft.group} onChange={(e) => setDraft({ ...draft, group: e.target.value })}><option value="AND">ET (toutes)</option><option value="OR">OU (au moins une)</option></select></label>}</span></fieldset>
    <div data-feas-rule-then style={{ display: "grid", gap: 8 }}><b>ALORS</b>
    <div data-feas-rule-points style={{ display: "grid", gap: 4 }}><b>Points à traiter</b>
      {draft.actions.map((a, index) => a.type !== "ADD_COMPONENT" && a.type !== "ADD_PROJECT_INFO" && !EFFECTS[a.type] && <div key={index} data-feas-rule-action="points" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <select aria-label="Type de point" value={a.type} onChange={(e) => setAction(index, { type: e.target.value })}>{POINT_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {a.type === "ADD_STUDY_OR_ACTION" && <select aria-label="Nature de l’étude ou de l’action" data-feas-rule-item-type value={a.item_type || "STUDY"} onChange={(e) => setAction(index, { item_type: e.target.value })}>{ITEM_TYPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}
        <input aria-label="Intitulé du point" placeholder="Intitulé (ex. Étude géotechnique à confirmer)" value={a.label || ""} onChange={(e) => setAction(index, { label: e.target.value })} style={{ flex: 1, minWidth: 140 }} />
        <span data-feas-rule-modules style={{ flexBasis: "100%", fontSize: 13 }}>Visible aussi dans : {MODULES.map(([m, l]) => <label key={m} className="inline-check" style={{ display: "inline-flex", gap: 4, marginRight: 10 }}><input type="checkbox" checked={(a.modules || []).includes(m)} onChange={(e) => setAction(index, { modules: e.target.checked ? [...(a.modules || []), m] : (a.modules || []).filter((x) => x !== m) })} /> {l}</label>)}</span>
        <button type="button" className="link-button" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })}>Supprimer</button></div>)}
      <button type="button" className="secondary" data-feas-rule-add-point onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "ADD_STUDY_OR_ACTION", label: "", item_type: "STUDY" }] })} style={{ justifySelf: "start" }}>+ Point à traiter</button></div>
    <div data-feas-rule-info style={{ display: "grid", gap: 4 }}><b>Informations retenues pour le projet</b>
      {draft.actions.map((a, index) => a.type === "ADD_PROJECT_INFO" && <div key={index} data-feas-rule-action="info" style={{ display: "grid", gap: 4, border: "1px solid #eef0ec", borderRadius: 8, padding: 8 }}>
        <input aria-label="Titre de l'information" data-feas-rule-info-label placeholder="Titre (ex. Site occupé en continu)" maxLength={200} value={a.label || ""} onChange={(e) => setAction(index, { label: e.target.value })} />
        <textarea aria-label="Texte de l'information" data-feas-rule-info-text rows={2} maxLength={600} placeholder="Ce qu'il faut retenir (ex. Prévoir un phasage par zones)" value={a.text || ""} onChange={(e) => setAction(index, { text: e.target.value })} />
        <span data-feas-rule-modules style={{ fontSize: 13 }}>Visible dans : {MODULES.map(([m, l]) => <label key={m} className="inline-check" style={{ display: "inline-flex", gap: 4, marginRight: 10 }}><input type="checkbox" checked={(a.modules || []).includes(m)} onChange={(e) => setAction(index, { modules: e.target.checked ? [...(a.modules || []), m] : (a.modules || []).filter((x) => x !== m) })} /> {l}</label>)}</span>
        <button type="button" className="link-button" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })} style={{ justifySelf: "start" }}>Supprimer</button></div>)}
      <button type="button" className="secondary" data-feas-rule-add-info onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "ADD_PROJECT_INFO", label: "", text: "", modules: [] }] })} style={{ justifySelf: "start" }}>+ Information retenue</button></div>
    <div data-feas-rule-estimation style={{ display: "grid", gap: 4 }}><b>Estimation</b>
      {draft.actions.map((a, index) => a.type === "ADD_COMPONENT" && <div key={index} data-feas-rule-action="estimation" style={{ display: "flex", gap: 6 }}>
        <select aria-label="Poste d’estimation" value={a.component_id || ""} onChange={(e) => setAction(index, { component_id: e.target.value })} style={{ flex: 1 }}><option value="">— poste —</option>{components.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <button type="button" className="link-button" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })}>Supprimer</button></div>)}
      <button type="button" className="secondary" data-feas-rule-add-component onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type: "ADD_COMPONENT", component_id: "", include: "SUGGEST" }] })} style={{ justifySelf: "start" }}>+ Poste d’estimation</button></div>
    <div data-feas-rule-deliverables style={{ display: "grid", gap: 4 }}><b>CCTP, DPGF et Planning</b>
      <small className="muted">Appliqués réellement : le texte est ajouté au CCTP (chapitre Plâtrerie), le poste apparaît dans la DPGF, la contrainte dans le Planning. Ils disparaissent si la réponse change.</small>
      {draft.actions.map((a, index) => EFFECTS[a.type] && <div key={index} data-feas-rule-action={EFFECTS[a.type].key} style={{ display: "grid", gap: 4, border: "1px solid #eef0ec", borderRadius: 8, padding: 8 }}>
        <b style={{ fontSize: 13 }}>{EFFECTS[a.type].title}</b>
        {a.type === "ADD_DPGF_ITEM" && <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}><input aria-label="Désignation du poste" data-feas-rule-effect-label placeholder="Désignation (ex. Plus-value travaux en horaires décalés)" maxLength={200} value={a.label || ""} onChange={(e) => setAction(index, { label: e.target.value })} style={{ flex: 1, minWidth: 160 }} />
          <select aria-label="Unité" data-feas-rule-effect-unit value={a.unit || "forfait"} onChange={(e) => setAction(index, { unit: e.target.value })}>{["forfait", "u", "m²", "ml", "ens", "h", "j"].map((u) => <option key={u}>{u}</option>)}</select></span>}
        <textarea aria-label={EFFECTS[a.type].title} data-feas-rule-effect-text rows={2} maxLength={1500} placeholder={EFFECTS[a.type].placeholder} value={a.text || ""} onChange={(e) => setAction(index, { text: e.target.value })} />
        <button type="button" className="link-button" onClick={() => setDraft({ ...draft, actions: draft.actions.filter((_, i) => i !== index) })} style={{ justifySelf: "start" }}>Supprimer</button></div>)}
      <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{Object.entries(EFFECTS).map(([type, e]) => <button key={type} type="button" className="secondary" data-feas-rule-add-effect={e.key} onClick={() => setDraft({ ...draft, actions: [...draft.actions, { type, text: "", label: "", unit: "forfait" }] })}>+ {e.button}</button>)}</span></div>
    <div data-feas-rule-notice style={{ display: "grid", gap: 4 }}><b>Notice</b>
      <textarea data-feas-rule-wording rows={2} maxLength={1000} aria-label="Mention dans la Notice" placeholder="Mention dans « Points restant à sécuriser » (facultatif)" value={draft.notice_wording} onChange={(e) => setDraft({ ...draft, notice_wording: e.target.value })} />
      {draft.notice_wording.trim() && <select aria-label="Affichage dans la Notice" value={draft.notice_visibility} onChange={(e) => setDraft({ ...draft, notice_visibility: e.target.value })}>{VISIBILITY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</div></div>
    <p data-feas-rule-summary style={{ margin: 0, fontSize: 13, background: "#eef5f0", borderRadius: 8, padding: "6px 10px" }}><b>Résumé :</b> {sentence ? `lorsque ${sentence}` : "choisissez au moins une réponse"}, Calepin {[
      draft.actions.filter((a) => a.type !== "ADD_COMPONENT" && !EFFECTS[a.type] && (a.label || "").trim()).length ? `crée ${draft.actions.filter((a) => a.type !== "ADD_COMPONENT" && !EFFECTS[a.type] && (a.label || "").trim()).length} point(s) à traiter` : "",
      draft.actions.filter((a) => a.type === "ADD_COMPONENT" && a.component_id).length ? `ajoute ${draft.actions.filter((a) => a.type === "ADD_COMPONENT" && a.component_id).length} poste(s) d’estimation` : "",
      draft.notice_wording.trim() ? "ajoute une mention dans la Notice" : "",
      ...Object.entries(EFFECTS).map(([type, e]) => draft.actions.some((a) => a.type === type && (a.text || a.label || "").trim()) ? e.summary : "")].filter(Boolean).join(", ") || "n’a encore aucune conséquence"}.</p>
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <button type="button" className="secondary" data-feas-rule-test onClick={() => setTested(true)}>Tester sur ce projet</button>
      <button type="button" className="secondary" data-feas-rule-save disabled={busy} onClick={() => run(false)}>Enregistrer le brouillon</button>
      <button type="button" className="primary" data-feas-rule-publish disabled={busy} onClick={() => run(true)}>Publier pour l’agence</button>
      <button type="button" className="link-button" data-feas-rule-cancel onClick={onCancel}>Fermer l’éditeur</button></div>
    {tested && <small data-feas-rule-test-result>Avec les valeurs actuelles de ce projet : {verdict === "oui" ? "cette règle s’appliquerait (points, postes et mention ci-dessus)." : verdict === "non" ? "cette règle ne s’appliquerait pas." : verdict === "inconnue" ? "la valeur de ce champ n’est pas renseignée : impossible de conclure." : "la règle dépend aussi d’autres champs : elle s’appliquerait si leurs réponses correspondent."} Rien n’est enregistré par ce test.</small>}
    {error && <div className="err" role="alert" data-feas-rule-error>{error}</div>}
    {note && <small data-feas-rule-note>{note}</small>}
    <small className="muted">Les règles sont celles de la Bibliothèque : elles valent pour les nouveaux projets de l’agence. Les projets en cours ne changent pas.</small>
  </section>;
}
