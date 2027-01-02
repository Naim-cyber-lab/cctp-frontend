import { useState } from "react";
import { ChevronRight, FileSearch, Pencil, RotateCcw } from "lucide-react";
import { attachPlanningDuration, resetPlanningLinks, setPlanningActivityDays, setPlanningLink } from "../api/client";
import { HistorySource } from "./HistorySource";
import { LibDrawer } from "./LibDrawer";
import { ActivityPrestations } from "./PrestationLinks";
import "../library.css";
import "../planning-library.css";

const number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 });
export const ORIGIN = { AGENCY: ["Agence", "is-ok"], HISTORY: ["Historique", "is-new"], CALEPIN: ["Calepin", ""] };
const SHORT = { jours: "j", semaines: "sem.", mois: "mois", "jours calendaires": "j calendaires" };
export const span = (row) => `${number.format(row.value)}${row.max ? ` à ${number.format(row.max)}` : ""} ${SHORT[row.unit] || row.unit}`;
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const problem = (reason) => reason?.detail?.message || reason?.message || "L’action n’a pas abouti.";

function Duration({ item }) {
  if (item.agencyDays) return <b>{number.format(item.agencyDays)} j</b>;
  if (item.duration_method === "PRODUCTIVITY") return <b>{number.format(item.duration_value)} {item.duration_unit} par jour</b>;
  return <span className="pl-muted">{item.history.length ? "À choisir" : "À définir"}</span>;
}

/** Tableau compact : une ligne par activité, la fiche s'ouvre au clic. */
export function ActivityTable({ activities, focusKey, onOpen }) {
  return <div className="pl-table" role="table" aria-label="Activités et durées" data-planning-library-templates>
    <div role="row" className="pl-head"><span role="columnheader">Activité</span><span role="columnheader">Durée agence</span><span role="columnheader">Durées historiques</span><span role="columnheader">Ajout</span><span role="columnheader">Origine</span></div>
    {activities.map((item) => { const [label, tone] = ORIGIN[item.origin], focused = Boolean(focusKey) && focusKey === item.template_id;
      return <div role="row" key={item.template_id} data-planning-template={item.template_id} data-origin={item.source_level || "REFERENCE"} data-focused={focused ? "true" : "false"} ref={focused ? (node) => node?.scrollIntoView?.({ block: "center" }) : undefined}>
        <span role="cell"><button type="button" className="pl-open" data-planning-open={item.template_id} onClick={() => onOpen(item.template_id)}>{item.label}<ChevronRight size={15} aria-hidden="true" /></button><small>{[item.phase, item.family, item.prestations.length ? plural(item.prestations.length, "prestation") : ""].filter((one, at, all) => one && all.indexOf(one) === at).join(" · ")}</small></span>
        <span role="cell" data-label="Durée agence" data-planning-template-duration><Duration item={item} /></span>
        <span role="cell" data-label="Durées historiques">{item.history.length ? item.history.length < 3 ? item.history.map(span).join(", ") : plural(item.history.length, "durée") : <span className="pl-muted">Aucune</span>}</span>
        <span role="cell" data-label="Ajout">{item.automatic ? "Automatique" : "Manuel"}</span>
        <span role="cell" data-label="Origine" data-planning-template-origin><i className={`lib-status ${tone}`}>{label}</i></span></div>; })}
  </div>;
}

/** Durées validées que Calepin n'a pas su relier seul : rattacher, créer une activité, ou garder comme simple référence. */
export function LooseDurations({ rows, activities, canEdit, onData, onCreate }) {
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [source, setSource] = useState(null);
  const send = (row, activity) => { setBusy(row.id); setError(""); attachPlanningDuration(row.id, activity).then(onData, (reason) => setError(problem(reason))).finally(() => setBusy("")); };
  const waiting = rows.filter((row) => !row.activity), kept = rows.filter((row) => row.activity === "NONE");
  const line = (row) => <li key={row.id} data-planning-loose={row.id}><div><b>{row.title}</b><small>{[span(row), row.oldProject, row.document.name].filter(Boolean).join(" · ")}</small></div>
    {canEdit && <span className="lib-actions"><select aria-label={`Rattacher « ${row.title} » à une activité`} data-planning-attach value="" disabled={busy === row.id} onChange={(event) => event.target.value && send(row, event.target.value)}><option value="">Rattacher à…</option>{activities.filter((item) => !item.template_id.startsWith("REF:")).map((item) => <option key={item.template_id} value={item.template_id}>{item.label}</option>)}</select>
      <button type="button" data-planning-create-from onClick={() => onCreate(row)}>Créer une activité</button>
      {row.activity !== "NONE" && <button type="button" data-planning-keep disabled={busy === row.id} onClick={() => send(row, "NONE")}>Garder comme référence</button>}</span>}
    {(row.document.id || row.source.sheetFile) && <button type="button" onClick={() => setSource(row)}><FileSearch size={15} /> Voir la source</button>}</li>;
  if (!rows.length) return null;
  return <section className="pl-loose" data-planning-loose-list>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {waiting.length > 0 && <><h3>{plural(waiting.length, "durée")} à rattacher</h3><ul className="lib-list">{waiting.map(line)}</ul></>}
    {kept.length > 0 && <details className="lib-fold" data-planning-kept><summary>Autres durées historiques ({kept.length})</summary><ul className="lib-list">{kept.map(line)}</ul></details>}
    {source && <LibDrawer title="Source de la durée" onClose={() => setSource(null)}><HistorySource item={source} onClose={() => setSource(null)} /></LibDrawer>}
  </section>;
}

export function ActivitySheet({ item, activities, catalog = [], onOpenPrestation, canEdit, onData, onClose, onCustomize, onRestore }) {
  const [editing, setEditing] = useState(false), [days, setDays] = useState(String(item.agencyDays || "")), [busy, setBusy] = useState(false), [error, setError] = useState(""), [source, setSource] = useState(null);
  const run = (work) => { setBusy(true); setError(""); return work.then((data) => { onData(data); setEditing(false); }, (reason) => setError(problem(reason))).finally(() => setBusy(false)); };
  const valid = /^\d+$/.test(days) && Number(days) > 0 && Number(days) <= 2000, provenance = item.provenance || {}, reference = item.template_id.startsWith("REF:");
  const quantities = item.history.some((row) => row.quantity);
  return <LibDrawer title={item.label} onClose={onClose} dirty={editing && days !== String(item.agencyDays || "")} data-planning-sheet={item.template_id}>
    <p className="pl-muted">{[item.lot, item.phase, item.family].filter((one, at, all) => one && all.indexOf(one) === at).join(" · ")}{item.standard_label && item.standard_label !== item.label ? ` · Standard Calepin : ${item.standard_label}` : ""}</p>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <section className="pl-reference" data-planning-reference><div><small>Durée de référence agence</small>
      {editing ? <form onSubmit={(event) => { event.preventDefault(); if (valid) run(setPlanningActivityDays(item.template_id, Number(days))); }}><label><input type="text" inputMode="numeric" autoFocus aria-label="Durée en jours ouvrés" data-planning-days value={days} onChange={(event) => setDays(event.target.value)} /> jours ouvrés</label>
        <span className="lib-actions"><button type="submit" className="lib-main" data-planning-days-save disabled={!valid || busy}>Enregistrer</button><button type="button" onClick={() => { setEditing(false); setDays(String(item.agencyDays || "")); }}>Annuler</button>{item.agencyDays && <button type="button" data-planning-days-remove disabled={busy} onClick={() => run(setPlanningActivityDays(item.template_id, null))}>Retirer</button>}</span></form>
        : <strong><Duration item={item} /></strong>}
      <p>{item.agencyDays ? "Proposée dans vos nouveaux plannings. À adapter à chaque projet." : item.duration_method === "PRODUCTIVITY" ? "Calculée avec la quantité de chaque projet." : "Calepin n’impose aucune durée."}</p></div>
      {canEdit && !editing && <button type="button" className="lib-icon" aria-label="Modifier la durée de référence" data-planning-days-edit onClick={() => { setDays(String(item.agencyDays || "")); setEditing(true); }}><Pencil size={16} /></button>}</section>
    {!reference && <ActivityPrestations item={item} catalog={catalog} canEdit={canEdit} busy={busy} onOpen={onOpenPrestation} onSet={(key, linked) => run(setPlanningLink(item.template_id, key, linked))} onReset={() => run(resetPlanningLinks(item.template_id))} />}
    <h3>Durées historiques</h3>
    {!item.history.length ? <p className="lib-empty">Aucune pour l’instant. Elles viennent de vos anciens documents validés et de vos plannings.</p>
      : <ul className="lib-list pl-history" data-planning-history>{item.history.map((row) => <li key={row.id} data-planning-history-row={row.id}><div><b>{span(row)}</b><small>{[row.oldProject, row.document.name, row.title !== item.label && row.title, quantities && (row.quantity ? `${number.format(row.quantity)} ${row.quantityUnit}` : "quantité inconnue")].filter(Boolean).join(" · ")}</small>
          {row.automatic && <small>Rattachée par Calepin d’après son intitulé.</small>}</div>
        <span className="lib-actions">{(row.document.id || row.source.sheetFile) && <button type="button" data-planning-history-source onClick={() => setSource(source?.id === row.id ? null : row)}><FileSearch size={15} /> Voir la source</button>}
          {canEdit && Number.isInteger(row.days) && row.days !== item.agencyDays && <button type="button" data-planning-use-days disabled={busy} onClick={() => run(setPlanningActivityDays(item.template_id, row.days))}>Prendre comme référence</button>}
          {canEdit && !row.project && <select aria-label="Changer d’activité" data-planning-move value={item.template_id} disabled={busy} onChange={(event) => run(attachPlanningDuration(row.id, event.target.value))}>{activities.filter((one) => !one.template_id.startsWith("REF:")).map((one) => <option key={one.template_id} value={one.template_id}>{one.label}</option>)}<option value="NONE">Aucune activité</option></select>}</span></li>)}</ul>}
    {source && <HistorySource item={source} onClose={() => setSource(null)} />}
    <dl className="pl-facts">
      <div><dt>Ouvrages associés</dt><dd>{item.works || "Aucun ouvrage précis"}</dd></div>
      <div><dt>Mode d’ajout</dt><dd><i className={`lib-status ${item.automatic ? "is-ok" : ""}`}>{item.automatic ? "Automatique" : reference ? "Selon le projet" : "Manuel"}</i> <span data-planning-template-source>{provenance.source_label}</span><small data-planning-template-when>{provenance.when}</small></dd></div>
      <div><dt>Activités préalables</dt><dd data-planning-template-after>{item.after_labels?.length ? item.after_labels.join(", ") : "Aucune activité préalable"}</dd></div>
      {item.sequence_steps?.length > 0 && <div><dt>Sous-étapes</dt><dd>{item.sequence_steps.join(" → ")}</dd></div>}</dl>
    {canEdit && !reference && <footer className="lib-actions pl-foot"><button type="button" data-template-customize onClick={() => onCustomize(item)}><Pencil size={15} /> Modifier l’activité</button>
      {item.source_level === "AGENCY" && <button type="button" data-template-restore onClick={() => window.confirm(item.base_template_id ? "Revenir au standard Calepin pour cette activité ?\nVos réglages seront supprimés." : "Supprimer cette activité de votre bibliothèque ?") && onRestore(item)}><RotateCcw size={15} /> {item.base_template_id ? "Restaurer le standard" : "Supprimer"}</button>}</footer>}
  </LibDrawer>;
}

export function Sequences({ dependencies, query }) {
  const has = (...texts) => !query.trim() || texts.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const agency = dependencies.agency.filter((row) => has(row.before, row.after)), calepin = dependencies.calepin.filter((row) => has(row.before, row.after)), observed = dependencies.observed.filter((row) => has(row.document, ...row.steps));
  const [all, setAll] = useState(false);
  const pairs = (rows) => <ul className="lib-list">{rows.map((row, index) => <li key={index}><div><b>{row.after}</b><small>Après : {row.before}</small></div></li>)}</ul>;
  return <div className="pl-sequences" data-planning-sequences>
    <section data-planning-dependencies="agency"><h3>Dépendances de votre agence <i className="lib-status is-ok">Réutilisées</i></h3>{agency.length ? pairs(agency) : <p className="lib-empty">Aucune. Ouvrez une activité, puis « Modifier l’activité », pour choisir ce qui la précède.</p>}</section>
    <section data-planning-dependencies="observed"><h3>Enchaînements observés <i className="lib-status is-warn">À examiner</i></h3><p className="lib-hint">Ordre des lignes dans vos anciens plannings. Il ne devient jamais une règle tout seul.</p>
      {observed.length ? <ul className="lib-list">{observed.map((row) => <li key={row.document}><div><b>{row.document}</b><small>{row.steps.join(" → ")}</small></div></li>)}</ul> : <p className="lib-empty">Aucun ancien planning validé.</p>}</section>
    <section data-planning-dependencies="calepin"><h3>Dépendances métier Calepin <i className="lib-status">Standard</i></h3>{pairs(all ? calepin : calepin.slice(0, 8))}{calepin.length > 8 && !all && <button type="button" onClick={() => setAll(true)}>Afficher les {calepin.length} dépendances</button>}</section>
  </div>;
}
