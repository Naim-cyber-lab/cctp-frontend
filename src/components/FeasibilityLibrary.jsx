import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import { apiFetch } from "../api/client";
import { HistoryCheck } from "./HistoryCheck";
import { LibDrawer } from "./LibDrawer";
import { TAG_CATEGORY } from "./FeasibilityPoints";
import { EMPTY_POINT, PointRuleSheet, isPointRule } from "./PointRuleSheet";
import { sentence } from "../utils/ruleConditions";
import "../library.css";

const errorText = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";

export const POINT_CATEGORIES = [["PROGRAM", "Programme"], ["TECHNICAL", "Technique"], ["REGULATORY", "Réglementaire"], ["SITE", "Site"], ["ECONOMIC", "Économie"], ["SCHEDULE", "Planning"]];
/** Points de vigilance : ceux qu'une règle crée (automatiques) et ceux que l'agence reprend à la main. Un point n'est dit automatique que si une règle active le déclenche.
 *  LIB-FEAS-RULES : un point automatique de l'agence EST une règle de faisabilité ; aucun second moteur. */
export function PointsLibrary({ canEdit, query = "", check, onOpenRules }) {
  const [points, setPoints] = useState(null), [rules, setRules] = useState(null), [kind, setKind] = useState("all"), [open, setOpen] = useState(null), [note, setNote] = useState(""), [error, setError] = useState("");
  const load = useCallback(() => Promise.all([apiFetch("/feasibility-points"), apiFetch("/feasibility-rules")]).then(([mine, all]) => { setPoints(mine.points); setRules(all); }, (reason) => setError(errorText(reason))), []);
  useEffect(() => { load(); }, [load]);
  if (!points || !rules) return <p className="lib">{error || "Chargement…"}</p>;
  const fields = Object.fromEntries(rules.vocabulary.fields.map((field) => [field.key, field])), versionOf = (ruleId) => rules.agency.find((rule) => rule.base_rule_id === ruleId && rule.mode !== "ADD" && rule.status !== "ARCHIVED");
  const rows = [
    ...points.map((point) => ({ key: point.id, kind: "manual", title: point.title, text: point.description, point, status: ["Ajout manuel", ""], from: point.source ? `Repris de « ${point.source} »` : "Votre agence" })),
    ...rules.agency.filter((rule) => rule.mode !== "DISABLE" && (rule.status !== "ARCHIVED" || rule.mode === "ADD")).flatMap((rule) => (rule.actions || []).filter((action) => action.type !== "ADD_COMPONENT" && action.label).map((action, index) => ({ key: `${rule.rule_key}:${index}`, kind: "auto", title: action.label, text: sentence(rule.conditions, fields), rule: rule.name, own: isPointRule(rule) ? rule : null, sensitive: rule.sensitive, effects: rule.notice_wording ? "Mention ajoutée dans la Notice" : "",
      status: rule.status === "ARCHIVED" ? ["Désactivé", ""] : rule.status === "PUBLISHED" ? [rule.conditions?.always ? "Toujours inclus" : "Automatique", "is-ok"] : rule.live_version ? ["Automatique, modification en brouillon", "is-warn"] : ["Brouillon, sans effet", "is-warn"], from: rule.mode === "REPLACE" ? "Mon agence, adapté du Standard Calepin" : "Mon agence" }))),
    ...rules.standard.flatMap((rule) => rule.effects.points.map((label, index) => ({ key: `${rule.rule_id}:${index}`, kind: "auto", title: label, text: rule.clauses.map((one) => one.replace(/^Cadrage · /, "")).join(", "), rule: rule.name, base: rule, version: versionOf(rule.rule_id), sensitive: rule.sensitive, effects: rule.effects.notice, status: !rule.overridden ? ["Automatique", "is-ok"] : rule.overridden.mode === "DISABLE" ? ["Désactivé par votre agence", "is-warn"] : ["Remplacé par votre version", "is-warn"], from: "Standard Calepin" }))),
  ];
  const typed = query.trim().toLowerCase(), shown = rows.filter((row) => (kind === "all" || row.kind === kind) && (!typed || `${row.title} ${row.text}`.toLowerCase().includes(typed)));
  return <section className="lib" data-points-library>
    <HistoryCheck section="feaspoints" start={check} onChanged={load} />
    <div className="lib-filters"><nav className="library-filters" aria-label="Type de point">{[["all", "Tous"], ["manual", "Ajoutés à la main"], ["auto", "Créés par une règle"]].map(([id, label]) => <button key={id} type="button" className={kind === id ? "lib-main" : ""} data-points-kind={id} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}</nav>{canEdit && <button type="button" data-agency-point-add onClick={() => setOpen({ point: EMPTY_POINT })}><Plus size={16} /> Ajouter un point</button>}</div>
    {note && <p className="lib-done" role="status">{note}</p>}{error && <p className="lib-error" role="alert">{error}</p>}
    {!shown.length ? <p className="lib-empty" data-points-library-empty>{kind === "manual" && !typed ? "Aucun point gardé par votre agence. Ajoutez-en un ici, ou gardez un point depuis un projet." : "Aucun point ne correspond."}</p> : <ul className="lib-rows">{shown.map((row) => <li key={row.key} data-library-point={row.kind}><button type="button" onClick={() => setOpen(row)}><span><b>{row.title}</b><small>{row.from}{row.kind === "auto" && row.text ? ` · ${row.text}` : ""}</small>{row.sensitive && <em className="lib-status" data-point-row-sensitive>Réglementation ou sécurité</em>}<em className={`lib-status ${row.status[1]}`}>{row.status[0]}</em></span><ChevronRight size={18} aria-hidden="true" /></button></li>)}</ul>}
    {(open?.point || open?.own || open?.adapt) && <PointRuleSheet key={open.key || "new"} point={open.point} rule={open.own} base={open.adapt ? open.base : null} categories={POINT_CATEGORIES} categoryOf={(base) => base.point?.category || TAG_CATEGORY[base.point?.blocking?.[0]] || "TECHNICAL"} vocabulary={rules.vocabulary} canEdit={canEdit} onClose={() => setOpen(null)} onDone={(text) => { setOpen(null); setNote(text); load(); }} />}
    {open?.rule && !open.own && !open.adapt && <LibDrawer title={open.title} onClose={() => setOpen(null)} data-library-point-sheet><dl className="lib-table">{[["Statut", open.status[0]], ["Provenance", open.from], ["Se déclenche si", open.text || "La règle n’a pas encore de condition"], ["Règle", open.rule], ["Autre effet", open.effects || "Aucun"]].map(([label, value]) => <div key={label}><dt>{label}</dt><dd><span>{value}</span></dd></div>)}</dl>
      <div className="lib-actions">{canEdit && open.base && (!open.version ? <button type="button" className="lib-main" data-library-point-adapt onClick={() => setOpen({ ...open, adapt: true })}>Adapter pour mon agence</button> : open.version.mode === "REPLACE" && isPointRule(open.version) ? <button type="button" className="lib-main" data-library-point-version onClick={() => setOpen({ key: open.version.rule_key, own: open.version })}>Voir ma version</button> : null)}<button type="button" data-library-point-rules onClick={onOpenRules}>Voir les règles métier</button></div></LibDrawer>}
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
