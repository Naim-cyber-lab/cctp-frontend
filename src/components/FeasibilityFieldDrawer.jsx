import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { apiFetch } from "../api/client";
import { InlinePersonalizationTrigger, openLibraryAt } from "./InlinePersonalization";
import { FieldRuleEditor, editableHere } from "./FeasibilityFieldRuleEditor";

/** FEAS-CADRAGE-001/003/005/006/007 : le crayon d'un champ du cadrage ouvre le même drawer à onglets que le questionnaire CCTP (Question · Réponses · Règles · Impact).
 *  Les règles affichées sont celles de la Bibliothèque Faisabilité (mêmes objets, aucun second moteur) : le champ montre ce que chaque réponse déclenche et mène à leur édition.
 *  L'agence peut renommer le champ et masquer des réponses (affichage seulement : les valeurs enregistrées et les règles ne changent pas ; « Non connu à ce stade » reste toujours proposé). */
let overridesCache = null, cacheProject = null;
const reloadOverrides = (projectId) => apiFetch(`/feasibility-fields${projectId ? `?cctp_id=${projectId}` : ""}`).then((data) => { overridesCache = data; cacheProject = projectId || null; window.dispatchEvent(new CustomEvent("calepin:feas-overrides")); return data; });
/** Personnalisations d'affichage de l'agence (libellés, réponses masquées) ; se recharge après chaque enregistrement. */
export function useFeasOverrides(projectId) {
  const [data, setData] = useState(cacheProject === (projectId || null) ? overridesCache : null);
  useEffect(() => { let alive = true; const sync = () => alive && cacheProject === (projectId || null) && setData(overridesCache); window.addEventListener("calepin:feas-overrides", sync); if (!overridesCache || cacheProject !== (projectId || null)) reloadOverrides(projectId).catch(() => {}); return () => { alive = false; window.removeEventListener("calepin:feas-overrides", sync); }; }, [projectId]);
  return data;
}
export const fieldLabel = (data, key, standard) => (data?.overrides?.[key]?.label || standard);
/** Réponses proposées : les réponses masquées disparaissent, sauf celle déjà choisie dans le projet. */
export const orderCodes = (order, codes) => { const known = (order || []).filter((code) => codes.includes(code) && code !== "UNKNOWN"); return [...known, ...codes.filter((code) => !known.includes(code) && code !== "UNKNOWN"), ...codes.filter((code) => code === "UNKNOWN")]; };
const customOf = (data, key) => data?.overrides?.[key]?.custom || [];
export const visibleCodes = (data, key, codes, current) => orderCodes(data?.overrides?.[key]?.order, [...codes, ...customOf(data, key).map((c) => c.code).filter((c) => !codes.includes(c))]).filter((code) => !(data?.overrides?.[key]?.hidden || []).includes(code) || code === current);
/** Libellé d'une réponse : celui de l'agence ou du projet s'il existe, sinon le libellé Standard. */
export const answerText = (data, key, code, standard) => data?.overrides?.[key]?.answers?.[code] || customOf(data, key).find((c) => c.code === code)?.label || standard;
const CUSTOMIZABLE = ["project_nature", "soil_knowledge", "structural_knowledge", "asbestos_status"];
const TYPE_LABEL = { select: "choix unique", multi: "choix multiples", text: "texte", number: "nombre" };

const refersTo = (item, key) => {
  const when = String(item.when || ""), fieldsIn = (conditions) => ((conditions && conditions.children) || []).map((child) => child.field);
  return fieldsIn(item.structured).includes(key) || fieldsIn(item.conditions).includes(key) || new RegExp(`(^|[.\\s(])${key}($|[\\s)\\]'])`).test(when);
};

const codeLabel = (code) => ({ TRUE: "Oui", FALSE: "Non", UNKNOWN: "Non connu à ce stade" })[code] || code;
/** La règle s'applique-t-elle à ce projet pour la valeur actuelle du champ ? « partial » : elle dépend aussi d'autres champs. */
function appliesTo(item, key, code) {
  const children = (item.structured || item).conditions ? (item.conditions.children || []) : ((item.structured && item.structured.children) || []);
  const mine = children.filter((child) => child.field === key);
  if (!mine.length || !code) return "unknown";
  const ok = mine.every((child) => { const values = [].concat(child.value || []); return child.operator === "EQ" || child.operator === "IN" ? values.includes(code) : !values.includes(code); });
  if (!ok) return "no";
  return children.length > mine.length ? "partial" : "yes";
}

export function FeasibilityFieldDrawer({ fieldKey, definition, code = "", options = [], projectId, onClose }) {
  const overrides = useFeasOverrides(projectId), [scope, setScope] = useState(projectId ? "project" : "agency");
  const scopeQuery = scope === "project" && projectId ? `?cctp_id=${projectId}` : "", savedScope = overrides?.scopes?.[fieldKey] || null;
  const saved = overrides?.overrides?.[fieldKey] || null, [labelDraft, setLabelDraft] = useState(null), [hiddenDraft, setHiddenDraft] = useState(null), [busy, setBusy] = useState(false), [note, setNote] = useState(""), [orderDraft, setOrderDraft] = useState(null), [answersDraft, setAnswersDraft] = useState(null), [customDraft, setCustomDraft] = useState(null), [newAnswer, setNewAnswer] = useState("");
  const shown = saved && (savedScope === scope || (scope === "project" && savedScope === "agency")) ? saved : (scope === "agency" ? overrides?.agencyOverrides?.[fieldKey] : null) || null, labelValue = labelDraft ?? (shown?.label || ""), hiddenValue = hiddenDraft ?? (shown?.hidden || []), orderValue = orderDraft ?? (shown?.order || []), answersValue = answersDraft ?? (shown?.answers || {}), dirty = labelDraft !== null || hiddenDraft !== null || orderDraft !== null || answersDraft !== null || customDraft !== null;
  const standardLabel = overrides?.catalog?.[fieldKey]?.label || definition.label, customSaved = (scope === "agency" ? overrides?.agencyOverrides?.[fieldKey]?.custom : overrides?.overrides?.[fieldKey]?.custom) || [], customValue = customDraft ?? customSaved, answers = [...(overrides?.catalog?.[fieldKey]?.options || options.map((o) => (typeof o === "string" ? { code: o, label: o } : o))), ...customValue.filter((c) => c.code).map((c) => ({ code: c.code, label: c.label, custom: true }))];
  const save = async () => { setBusy(true); setError(""); setNote(""); try { const result = await apiFetch(`/feasibility-fields/${fieldKey}${scopeQuery}`, { method: "PUT", body: JSON.stringify({ label: labelValue, hidden: hiddenValue, order: orderValue, answers: answersValue, custom: scope === "agency" ? customValue : [] }) }); await reloadOverrides(projectId); setLabelDraft(null); setHiddenDraft(null); setOrderDraft(null); setAnswersDraft(null); setCustomDraft(null); setNewAnswer(""); setNote(result.note); } catch (reason) { setError(reason?.detail?.message || reason?.message || "Enregistrement impossible."); } finally { setBusy(false); } };
  const restore = async () => { setBusy(true); setError(""); setNote(""); try { await apiFetch(`/feasibility-fields/${fieldKey}${scopeQuery}`, { method: "DELETE" }); await reloadOverrides(projectId); setLabelDraft(null); setHiddenDraft(null); setOrderDraft(null); setAnswersDraft(null); setCustomDraft(null); setNewAnswer(""); setNote(scope === "project" ? "Ce projet suit de nouveau le standard de l’agence (ou Calepin)." : "Standard Calepin rétabli pour ce champ."); } catch (reason) { setError(reason?.detail?.message || reason?.message || "Retour au Standard impossible."); } finally { setBusy(false); } };
  const [tested, setTested] = useState(false);
  const [tab, setTab] = useState("question");
  const [data, setData] = useState(null), [error, setError] = useState(""), [editing, setEditing] = useState(null);
  useEffect(() => { document.body.classList.add("inline-drawer-open"); return () => document.body.classList.remove("inline-drawer-open"); }, []);
  const reloadRules = () => apiFetch("/feasibility-rules").then(setData).catch(() => {});
  useEffect(() => { apiFetch("/feasibility-rules").then(setData).catch((reason) => setError(reason?.detail?.message || reason?.message || "Règles indisponibles.")); }, []);
  const rules = useMemo(() => {
    if (!data) return { standard: [], agency: [], points: 0, components: 0, notice: 0 };
    const standard = (data.standard || []).filter((item) => refersTo(item, fieldKey));
    const agency = (data.agency || []).filter((rule) => refersTo(rule, fieldKey) && rule.status !== "ARCHIVED");
    const points = standard.filter((item) => item.kind === "STUDY").length + agency.reduce((n, rule) => n + (rule.actions || []).filter((a) => a.type !== "ADD_COMPONENT").length, 0);
    const components = standard.filter((item) => item.kind === "COMPONENT").length + agency.reduce((n, rule) => n + (rule.actions || []).filter((a) => a.type === "ADD_COMPONENT").length, 0);
    const notice = standard.filter((item) => (item.modules || []).includes("Notice")).length + agency.filter((rule) => (rule.notice_wording || "").trim()).length;
    return { standard, agency, points, components, notice };
  }, [data, fieldKey]);
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
  const componentLabel = (id) => data?.vocabulary?.components?.find((c) => c.id === id)?.label || id;
  /** Impacts affichés comme objets explicites : ceux des règles de l'agence (modifiables ici) et ceux du Standard (lecture seule). */
  const impacts = useMemo(() => [
    ...rules.standard.map((item) => ({ kind: item.kind === "COMPONENT" ? "estimation" : "point", label: item.name, rule: null })),
    ...rules.agency.flatMap((rule) => [...(rule.actions || []).map((action, index) => ({ kind: action.type === "ADD_COMPONENT" ? "estimation" : "point", label: action.type === "ADD_COMPONENT" ? componentLabel(action.component_id) : action.label, rule, actionIndex: index, removable: true })), ...((rule.notice_wording || "").trim() ? [{ kind: "notice", label: rule.notice_wording.trim(), rule, notice: true, removable: true }] : [])]),
  ], [rules, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const removeImpact = async (item) => {
    if (!window.confirm(`Supprimer cet impact de la règle « ${item.rule.name} » ?${item.rule.status === "PUBLISHED" ? "\nLa règle sera republiée pour les nouveaux projets de l’agence." : ""}`)) return;
    const remaining = (item.rule.actions || []).filter((_, index) => index !== item.actionIndex), wording = item.notice ? "" : item.rule.notice_wording || "";
    if (!remaining.length && !wording.trim()) { setError("Une règle doit garder au moins une conséquence : supprimez la règle dans la Bibliothèque, ou ajoutez un autre impact d’abord."); return; }
    setBusy(true); setError("");
    try {
      const saved = await apiFetch("/feasibility-rules", { method: "PUT", body: JSON.stringify({ ...item.rule, actions: remaining, notice_wording: wording }) });
      if (item.rule.status === "PUBLISHED") await apiFetch(`/feasibility-rules/${saved.rule_key}/publish`, { method: "POST", body: JSON.stringify({ propose_existing: false }) });
      await reloadRules(); setNote("Impact supprimé.");
    } catch (reason) { setError(reason?.detail?.message || reason?.message || "Suppression impossible."); } finally { setBusy(false); }
  };
  const tabButton = (id, name) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "primary" : "secondary"} data-feas-field-tab={id} onClick={() => setTab(id)} style={{ padding: "5px 10px" }}>{name}</button>;
  const newRule = () => { try { sessionStorage.setItem("calepin.feasRulePreset", JSON.stringify({ field: fieldKey, code, label: definition.label })); } catch { /* stockage indisponible */ } library(); };
  const library = () => { onClose(); openLibraryAt(projectId, { category: "faisabilite", section: "feasrules", label: "Bibliothèque › Faisabilité › Règles de faisabilité" }); };
  return <aside className="inline-drawer" role="dialog" aria-label="Personnaliser le champ" data-feas-field-drawer data-feas-field-key={fieldKey} style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(460px, 100vw)", background: "var(--paper, #fff)", boxShadow: "-4px 0 24px rgba(0,0,0,.18)", padding: 16, zIndex: 60, display: "grid", gap: 8, gridTemplateRows: projectId ? "auto auto auto auto 1fr auto" : "auto auto auto 1fr auto", alignContent: "start" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 }}><div><small className="eyebrow">Personnaliser le champ</small><h3 style={{ margin: "2px 0" }} data-feas-field-title>{fieldLabel(overrides, fieldKey, definition.label)}</h3></div>
      <button type="button" className="secondary" aria-label="Fermer" data-feas-field-close onClick={onClose}><X size={14} /></button></header>
    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="canon-badge" data-feas-field-origin style={{ fontSize: 11 }}>{savedScope === "project" ? "Personnalisé pour ce projet" : savedScope === "agency" ? "Personnalisé par votre agence" : "Standard Calepin"}</span><small className="muted">Les règles se modifient dans la Bibliothèque : ce sont les mêmes objets.</small></div>
    {projectId && <fieldset data-feas-field-scope style={{ border: 0, borderBottom: "1px solid #eef0ec", margin: 0, padding: "0 0 6px", display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }} title="Ce projet : ne modifie pas les autres projets. Mon agence : devient le comportement par défaut des futurs projets."><legend style={{ fontSize: 12, float: "left", padding: 0, marginRight: 8 }}>Appliquer la modification à :</legend><label className="inline-check"><input type="radio" name="feas-scope" data-feas-field-scope-option="project" checked={scope === "project"} onChange={() => { setScope("project"); setLabelDraft(null); setHiddenDraft(null); setOrderDraft(null); setAnswersDraft(null); setCustomDraft(null); setNewAnswer(""); }} /> Ce projet</label><label className="inline-check"><input type="radio" name="feas-scope" data-feas-field-scope-option="agency" checked={scope === "agency"} onChange={() => { setScope("agency"); setLabelDraft(null); setHiddenDraft(null); setOrderDraft(null); setAnswersDraft(null); setCustomDraft(null); setNewAnswer(""); }} /> Mon agence</label><small className="muted" style={{ flexBasis: "100%" }}>{scope === "project" ? "Ce projet : ne modifie pas les autres projets." : "Mon agence : devient le comportement par défaut des futurs projets."}</small></fieldset>}
    <div role="tablist" className="inline-tabs" style={{ display: "flex", gap: 4 }}>{[["question", "Question"], ["answers", "Réponses"], ["rules", "Règles"], ["impact", "Impact"]].map(([id, name]) => tabButton(id, name))}</div>
    <div data-feas-field-body style={{ minHeight: 0, overflowY: "auto", display: "grid", gap: 8, alignContent: "start" }}>
      {error && <div className="err" role="alert" data-feas-field-error>{error}</div>}
      {tab === "question" && <dl data-feas-field-question style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 14px" }}><dt className="muted">Libellé</dt><dd style={{ margin: 0 }}><input data-feas-field-label maxLength={80} aria-label="Libellé du champ" placeholder={standardLabel} value={labelValue} onChange={(e) => setLabelDraft(e.target.value)} /><small className="muted" style={{ display: "block" }}>Standard : {standardLabel}</small></dd><dt className="muted">Type de réponse</dt><dd style={{ margin: 0 }}>{TYPE_LABEL[definition.type] || definition.type}</dd><dt className="muted">« Non connu à ce stade »</dt><dd style={{ margin: 0 }}>Toujours proposé</dd></dl>}
      {tab === "answers" && (answers.length ? <div data-feas-field-answers style={{ display: "grid", gap: 4 }}><small className="muted">Renommez, réordonnez ou décochez une réponse pour ne plus la proposer. Les projets qui l'ont déjà choisie la gardent ; « Non connu à ce stade » reste toujours proposé.</small>{orderCodes(orderValue, answers.map((o) => o.code)).map((code, index, all) => { const option = answers.find((o) => o.code === code), locked = code === "UNKNOWN", move = (delta) => { const next = [...all.filter((c) => c !== "UNKNOWN")], at = next.indexOf(code); [next[at], next[at + delta]] = [next[at + delta], next[at]]; setOrderDraft(next); }, moveButtons = <><button type="button" className="secondary" aria-label="Monter" data-feas-field-answer-up disabled={index === 0} onClick={() => move(-1)} style={{ padding: "2px 7px" }}>↑</button><button type="button" className="secondary" aria-label="Descendre" data-feas-field-answer-down disabled={index >= all.filter((c) => c !== "UNKNOWN").length - 1} onClick={() => move(1)} style={{ padding: "2px 7px" }}>↓</button></>; return <div key={code} data-feas-field-answer={code} style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" aria-label={`Proposer « ${option.label} »`} checked={locked || !hiddenValue.includes(code)} disabled={locked} onChange={(e) => setHiddenDraft(e.target.checked ? hiddenValue.filter((c) => c !== code) : [...hiddenValue, code])} />{locked ? <span>{option.label} <small className="muted">· toujours proposé, toujours en dernier</small></span> : option.custom ? <><input data-feas-field-custom-label aria-label={`Libellé de la réponse personnalisée « ${option.label} »`} maxLength={60} value={option.label} disabled={scope !== "agency"} onChange={(e) => setCustomDraft(customValue.map((c) => (c.code === code ? { ...c, label: e.target.value } : c)))} style={{ flex: 1 }} /><small className="muted" title="Cette réponse n’a aucun effet tant qu’une règle ne s’y rattache">personnalisée</small>{moveButtons}</> : <><input data-feas-field-answer-label aria-label={`Libellé de « ${option.label} »`} maxLength={60} placeholder={option.label} value={answersValue[code] || ""} onChange={(e) => setAnswersDraft({ ...answersValue, [code]: e.target.value })} style={{ flex: 1 }} />{moveButtons}</>}</div>; })}{CUSTOMIZABLE.includes(fieldKey) && (scope === "agency" ? (customValue.length < 5 && <div data-feas-field-add-answer style={{ display: "flex", gap: 6, marginTop: 6 }}><input data-feas-field-new-answer maxLength={60} aria-label="Nouvelle réponse" placeholder="Nouvelle réponse (ex. À confirmer par le BET)" value={newAnswer} onChange={(e) => setNewAnswer(e.target.value)} style={{ flex: 1 }} /><button type="button" className="secondary" data-feas-field-add-answer-button disabled={!newAnswer.trim()} onClick={() => { setCustomDraft([...customValue, { label: newAnswer.trim() }]); setNewAnswer(""); }}>Ajouter</button></div>) : <small className="muted" data-feas-field-add-answer-hint>Une réponse nouvelle se crée pour l’agence : choisissez « Standard de mon agence ».</small>)}{customValue.filter((c) => !c.code).map((c, i) => <div key={`new-${i}`} data-feas-field-answer-new style={{ display: "flex", gap: 6, alignItems: "center" }}><span style={{ flex: 1 }}>{c.label} <small className="muted">· nouvelle, à enregistrer</small></span><button type="button" className="secondary" aria-label="Retirer" onClick={() => setCustomDraft(customValue.filter((x) => x !== c))} style={{ padding: "2px 7px" }}>×</button></div>)}<small className="muted">Une réponse nouvelle n’a aucun effet tant qu’une règle ne s’y rattache (onglet Règles). Elle ne se supprime pas : on la masque.</small></div> : <p className="muted">Ce champ n’a pas de liste de réponses : la saisie est libre.</p>)}
      {tab === "rules" && <div data-feas-field-rules style={{ display: "grid", gap: 6 }}>
        {!data ? <p className="muted">Chargement des règles…</p> : <>
          <p style={{ margin: 0 }}><b>Cette réponse déclenche :</b> {plural(rules.points, "point à traiter", "points à traiter")} · {plural(rules.components, "poste d’estimation", "postes d’estimation")} · {plural(rules.notice, "bloc de Notice", "blocs de Notice")}</p>
          {rules.standard.length + rules.agency.length === 0 && <p className="muted" data-feas-field-no-rule>Aucune règle ne dépend de ce champ.</p>}
          <ul style={{ margin: 0, paddingLeft: 18 }}>{rules.standard.map((item) => <li key={item.rule_id} data-feas-field-rule="standard">{item.name} <small className="muted">· {item.behaviour}</small></li>)}{rules.agency.map((rule) => <li key={rule.rule_key} data-feas-field-rule="agency">{rule.name} <small className="muted">· règle de votre agence</small> {editableHere(rule, fieldKey) ? <button type="button" className="link-button" data-feas-field-edit-rule onClick={() => setEditing({ rule })}>Modifier ici</button> : <small className="muted" title="Cette règle remplace ou désactive une règle du Standard : elle se modifie dans la Bibliothèque.">(dans la Bibliothèque)</small>}</li>)}</ul>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" className="secondary" data-feas-field-open-rules onClick={() => setEditing({ rule: rules.agency.find((rule) => editableHere(rule, fieldKey)) || null })}>Voir / modifier les règles</button>
            <button type="button" className="link-button" data-feas-field-library onClick={library} title="Administration globale du référentiel de règles">Ouvrir la Bibliothèque</button>
            <button type="button" className="secondary" data-feas-field-new-rule onClick={() => setEditing({ rule: null })}>Ajouter une règle ici</button>
            <button type="button" className="secondary" data-feas-field-test disabled={!code} title={code ? undefined : "La valeur de ce champ n’est pas renseignée"} onClick={() => setTested(true)}>Tester sur ce projet</button></div>
          {editing && <FieldRuleEditor key={editing.rule?.rule_key || "new"} fieldKey={fieldKey} code={code} rulesData={data} rule={editing.rule} onDone={reloadRules} onCancel={() => setEditing(null)} />}
          {tested && <section data-feas-field-test-result style={{ border: "1px solid #e2e6dd", borderRadius: 10, padding: 8 }}><b>Avec la valeur actuelle « {codeLabel(code)} »</b><ul style={{ margin: "4px 0", paddingLeft: 18 }}>{[...rules.standard, ...rules.agency].map((item) => { const state = appliesTo(item, fieldKey, code); return <li key={item.rule_id || item.rule_key} data-feas-field-test-row={state}>{item.name} — {state === "yes" ? "s’applique à ce projet" : state === "partial" ? "dépend aussi d’autres champs" : state === "no" ? "ne s’applique pas" : "à vérifier"}</li>; })}</ul><small className="muted">Rien n’est enregistré : c’est une lecture des règles actuelles sur ce projet.</small></section>}</>}</div>}
      {tab === "impact" && <div data-feas-field-impact style={{ display: "grid", gap: 8 }}><b>Cette réponse déclenche</b>
        {!data ? <p className="muted">Chargement…</p> : <>
          {[["point", "Point à traiter"], ["estimation", "Estimation"], ["notice", "Notice"]].map(([kind, title]) => { const list = impacts.filter((item) => item.kind === kind); return <section key={kind} data-feas-impact-group={kind}><b style={{ fontSize: 13 }}>{title}</b>
            {!list.length && <p className="muted" style={{ margin: "2px 0" }}>Aucun.</p>}
            <ul style={{ margin: "2px 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 4 }}>{list.map((item, index) => <li key={`${kind}-${index}`} data-feas-impact={kind} style={{ border: "1px solid #eef0ec", borderRadius: 8, padding: "6px 8px", display: "grid", gap: 2 }}>
              <span>{item.label}</span><small className="muted">{item.rule ? `Règle de votre agence : ${item.rule.name}` : "Règle Standard Calepin"}</small>
              <span style={{ display: "flex", gap: 10 }}>{item.rule && editableHere(item.rule, fieldKey)
                ? <><button type="button" className="link-button" data-feas-impact-edit onClick={() => { setTab("rules"); setEditing({ rule: item.rule }); }}>Modifier</button>{item.removable && <button type="button" className="link-button" data-feas-impact-remove disabled={busy} onClick={() => removeImpact(item)}>Supprimer</button>}</>
                : <small className="muted">{item.rule ? "Cette règle remplace une règle du Standard : elle se modifie dans la Bibliothèque." : "Pour le changer, ajoutez une règle de votre agence."}</small>}</span></li>)}</ul></section>; })}
          <button type="button" className="secondary" data-feas-impact-add onClick={() => { setTab("rules"); setEditing({ rule: null }); }} style={{ justifySelf: "start" }}>+ Ajouter un impact</button>
          <p data-feas-impact-summary style={{ margin: 0, fontSize: 13, background: "#eef5f0", borderRadius: 8, padding: "6px 10px" }}><b>Résumé :</b> pour ce champ, Calepin {[plural(rules.points, "crée 1 point à traiter", `crée ${rules.points} points à traiter`), plural(rules.components, "ajoute 1 poste d’estimation", `ajoute ${rules.components} postes d’estimation`), plural(rules.notice, "ajoute 1 bloc dans la Notice", `ajoute ${rules.notice} blocs dans la Notice`)].filter((_, index) => [rules.points, rules.components, rules.notice][index] > 0).join(", ") || "ne déclenche rien"}. Les projets existants restent inchangés.</p></>}</div>}
    </div>
    <footer style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap", borderTop: "1px solid #eef0ec", paddingTop: 8 }}>{note && <small data-feas-field-note style={{ marginRight: "auto" }}>{note}</small>}{saved && savedScope === scope && <button type="button" className="secondary" data-feas-field-restore disabled={busy} onClick={restore}>Revenir au Standard</button>}{dirty && <button type="button" className="primary" data-feas-field-save disabled={busy} onClick={save}>Enregistrer pour l'agence</button>}<button type="button" className="link-button" data-feas-field-cancel onClick={onClose}>Fermer</button></footer>
  </aside>;
}

/** Crayon à placer à côté du libellé d'un champ du cadrage : ouvre le drawer du champ (événement, le crayon ne connaît pas le drawer). */
export function FeasFieldPencil({ fieldKey, code = "", label, type = "select", options = [], projectId }) {
  return <InlinePersonalizationTrigger label="Personnaliser ce champ" onOpen={() => window.dispatchEvent(new CustomEvent("calepin:feas-field", { detail: { fieldKey, code, label, type, options, projectId } }))} />;
}

/** Hôte unique du drawer de champ (monté une fois dans le cadrage). */
export function FeasFieldHost() {
  const [target, setTarget] = useState(null);
  useEffect(() => { const handler = (event) => setTarget(event.detail || null); window.addEventListener("calepin:feas-field", handler); return () => window.removeEventListener("calepin:feas-field", handler); }, []);
  return target ? <FeasibilityFieldDrawer key={target.fieldKey} fieldKey={target.fieldKey} definition={{ label: target.label, type: target.type }} code={target.code} options={target.options} projectId={target.projectId} onClose={() => setTarget(null)} /> : null;
}