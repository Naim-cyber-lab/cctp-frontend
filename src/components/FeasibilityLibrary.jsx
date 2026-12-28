import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { apiFetch } from "../api/client";
import { HistoryCheck } from "./HistoryCheck";
import { LibDrawer } from "./LibDrawer";
import "../library.css";

const errorText = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";
const send = (path, method, body) => apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

export const POINT_CATEGORIES = [["PROGRAM", "Programme"], ["TECHNICAL", "Technique"], ["REGULATORY", "Réglementaire"], ["SITE", "Site"], ["ECONOMIC", "Économie"], ["SCHEDULE", "Planning"]];
const TYPES = [["STUDY", "Étude ou vérification"], ["DOCUMENT", "Document à obtenir"], ["VALIDATION", "Décision ou confirmation"], ["ACTION", "Action à mener"]];
const EMPTY = { title: "", description: "", impact: "", action: "", category: "TECHNICAL", itemType: "STUDY", source: "" };

function PointSheet({ point, canEdit, onClose, onDone }) {
  const [form, setForm] = useState(point), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const dirty = Object.keys(EMPTY).some((key) => (form[key] || "") !== (point[key] || "")), set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const act = async (fn, note) => { setBusy(true); setError(""); try { await fn(); onDone(note); } catch (reason) { setError(errorText(reason)); setBusy(false); } };
  const body = Object.fromEntries(Object.keys(EMPTY).map((key) => [key, form[key] || ""]));
  const area = (key, label, hint) => <label>{label}<textarea rows={2} data-agency-point-field={key} placeholder={hint} value={form[key]} disabled={!canEdit} onChange={set(key)} /></label>;
  return <LibDrawer title={point.id ? point.title : "Nouveau point de vigilance"} onClose={onClose} dirty={canEdit && dirty} data-agency-point-sheet>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <p><span className="lib-status">Ajout manuel</span> Ce point n’apparaît jamais seul : vous le choisissez dans un projet, onglet des points à traiter.</p>
    <form className="lib-form" onSubmit={(event) => { event.preventDefault(); act(() => (point.id ? send(`/feasibility-points/${point.id}`, "PUT", body) : send("/feasibility-points", "POST", body)), "Point enregistré."); }}>
      <label>Intitulé<input data-agency-point-field="title" maxLength={200} value={form.title} disabled={!canEdit} onChange={set("title")} /></label>
      {area("description", "Description", "Pourquoi vérifier ce point ?")}{area("impact", "Impact", "Ce qu’il peut changer : coût, délai, faisabilité")}{area("action", "Action attendue", "Ex. Demander le diagnostic au maître d’ouvrage")}
      <label>Catégorie<select data-agency-point-field="category" value={form.category} disabled={!canEdit} onChange={set("category")}>{POINT_CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Nature<select value={form.itemType} disabled={!canEdit} onChange={set("itemType")}>{TYPES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      {point.id ? <p className="lib-hint">Provenance : {point.source ? `« ${point.source} »` : "créé dans la bibliothèque"}</p> : <label>Provenance, si ce point vient d’une ancienne étude<input maxLength={200} value={form.source} onChange={set("source")} /></label>}
      {canEdit && <div className="lib-actions"><button type="submit" className="lib-main" data-agency-point-save disabled={busy || form.title.trim().length < 3 || !dirty}>Enregistrer</button>{point.id && <button type="button" data-agency-point-archive disabled={busy} onClick={() => window.confirm("Retirer ce point de votre bibliothèque ?\nLes projets qui l’ont repris le gardent.") && act(() => send(`/feasibility-points/${point.id}`, "DELETE"), "Point retiré.")}>Retirer de la bibliothèque</button>}</div>}
    </form></LibDrawer>;
}

/** Points de vigilance : ceux qu'une règle crée (automatiques) et ceux que l'agence reprend à la main. Un point n'est dit automatique que si une règle active le déclenche. */
export function PointsLibrary({ canEdit, query = "", check, onOpenRules }) {
  const [points, setPoints] = useState(null), [rules, setRules] = useState(null), [kind, setKind] = useState("all"), [open, setOpen] = useState(null), [note, setNote] = useState(""), [error, setError] = useState("");
  const load = useCallback(() => Promise.all([apiFetch("/feasibility-points"), apiFetch("/feasibility-rules")]).then(([mine, all]) => { setPoints(mine.points); setRules(all); }, (reason) => setError(errorText(reason))), []);
  useEffect(() => { load(); }, [load]);
  if (!points || !rules) return <p className="lib">{error || "Chargement…"}</p>;
  const fields = Object.fromEntries(rules.vocabulary.fields.map((field) => [field.key, field])), operator = (code) => rules.vocabulary.operators.find((one) => one.code === code)?.label || "";
  const when = (rule) => (rule.conditions?.children || []).map((one) => `${fields[one.field]?.label || "Question retirée"} ${operator(one.operator)} ${[].concat(one.value || []).map((value) => fields[one.field]?.values?.find((row) => row.code === value)?.label || value).join(" ou ")}`).join(rule.conditions?.operator === "OR" ? " ou " : " et ");
  const replaced = new Set(rules.agency.filter((rule) => rule.status === "PUBLISHED" && rule.mode !== "ADD").map((rule) => rule.base_rule_id));
  const rows = [
    ...points.map((point) => ({ key: point.id, kind: "manual", title: point.title, text: point.description, point, status: ["Ajout manuel", ""], from: point.source ? `Repris de « ${point.source} »` : "Votre agence" })),
    ...rules.agency.filter((rule) => rule.status !== "ARCHIVED" && rule.mode !== "DISABLE").flatMap((rule) => (rule.actions || []).filter((action) => action.type !== "ADD_COMPONENT" && action.label).map((action, index) => ({ key: `${rule.rule_key}:${index}`, kind: "auto", title: action.label, text: when(rule), rule: rule.name, effects: rule.notice_wording ? "Mention ajoutée dans la Notice" : "", status: rule.status === "PUBLISHED" ? ["Automatique", "is-ok"] : ["Brouillon, sans effet", "is-warn"], from: "Règle de votre agence" }))),
    ...rules.standard.flatMap((rule) => rule.effects.points.map((label, index) => ({ key: `${rule.rule_id}:${index}`, kind: "auto", title: label, text: rule.clauses.map((one) => one.replace(/^Cadrage · /, "")).join(", "), rule: rule.name, effects: rule.effects.notice, status: replaced.has(rule.rule_id) ? ["Désactivé ou remplacé", "is-warn"] : ["Automatique", "is-ok"], from: "Standard Calepin" }))),
  ];
  const typed = query.trim().toLowerCase(), shown = rows.filter((row) => (kind === "all" || row.kind === kind) && (!typed || `${row.title} ${row.text}`.toLowerCase().includes(typed)));
  return <section className="lib" data-points-library>
    <HistoryCheck section="feaspoints" start={check} onChanged={load} />
    <div className="lib-filters"><nav className="library-filters" aria-label="Type de point">{[["all", "Tous"], ["manual", "Ajoutés à la main"], ["auto", "Créés par une règle"]].map(([id, label]) => <button key={id} type="button" className={kind === id ? "lib-main" : ""} data-points-kind={id} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}</nav>{canEdit && <button type="button" data-agency-point-add onClick={() => setOpen({ point: EMPTY })}><Plus size={16} /> Ajouter un point</button>}</div>
    {note && <p className="lib-done" role="status">{note}</p>}{error && <p className="lib-error" role="alert">{error}</p>}
    {!shown.length ? <p className="lib-empty" data-points-library-empty>{kind === "manual" && !typed ? "Aucun point gardé par votre agence. Ajoutez-en un ici, ou gardez un point depuis un projet." : "Aucun point ne correspond."}</p> : <ul className="lib-rows">{shown.map((row) => <li key={row.key} data-library-point={row.kind}><button type="button" onClick={() => setOpen(row)}><span><b>{row.title}</b><small>{row.from}</small><em className={`lib-status ${row.status[1]}`}>{row.status[0]}</em></span><ChevronRight size={18} aria-hidden="true" /></button></li>)}</ul>}
    {open?.point && <PointSheet point={open.point} canEdit={canEdit} onClose={() => setOpen(null)} onDone={(text) => { setOpen(null); setNote(text); load(); }} />}
    {open?.rule && <LibDrawer title={open.title} onClose={() => setOpen(null)} data-library-point-sheet><dl className="lib-table">{[["Statut", open.status[0]], ["Provenance", open.from], ["Se déclenche si", open.text || "La règle n’a pas encore de condition"], ["Règle", open.rule], ["Autre effet", open.effects || "Aucun"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><span>{value}</span></dd></div>)}</dl><div className="lib-actions"><button type="button" data-library-point-rules onClick={onOpenRules}>Voir les règles métier</button></div></LibDrawer>}
  </section>;
}

/** Dans un projet : reprendre des points gardés par l'agence. Ils sont copiés, à confirmer et à traiter sur ce projet. */
export function PointPicker({ existing = [], onAdd, onClose }) {
  const [points, setPoints] = useState(null), [picked, setPicked] = useState([]), [error, setError] = useState("");
  useEffect(() => { apiFetch("/feasibility-points").then((value) => setPoints(value.points), (reason) => setError(errorText(reason))); }, []);
  const have = new Set(existing.map((title) => String(title || "").trim().toLowerCase()));
  return <LibDrawer title="Points de votre agence" onClose={onClose} data-point-picker>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {!points ? !error && <p>Chargement…</p> : !points.length ? <p className="lib-empty">Aucun point gardé. Ajoutez-en dans la Bibliothèque, « Faisabilité » puis « Points de vigilance ».</p> : <><ul className="lib-list">{points.map((point) => { const there = have.has(point.title.toLowerCase()); return <li key={point.id}><input type="checkbox" id={`point-${point.id}`} data-point-pick={point.id} disabled={there} checked={picked.includes(point.id)} onChange={(event) => setPicked(event.target.checked ? [...picked, point.id] : picked.filter((id) => id !== point.id))} /><div><label htmlFor={`point-${point.id}`}><b>{point.title}</b></label><p>{there ? "Déjà dans ce projet" : point.description || point.action}</p></div></li>; })}</ul>
      <div className="lib-actions"><button type="button" className="lib-main" data-point-pick-add disabled={!picked.length} onClick={() => onAdd(points.filter((point) => picked.includes(point.id)))}>Ajouter au projet{picked.length ? ` (${picked.length})` : ""}</button></div></>}
  </LibDrawer>;
}
