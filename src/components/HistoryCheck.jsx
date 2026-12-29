import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, FileSearch, Pencil, Undo2, X } from "lucide-react";
import { correctHistoryItem, decideHistoryItems, getHistoryItems } from "../api/client";
import { HistorySource } from "./HistorySource";
import { LibDrawer } from "./LibDrawer";
import "../library.css";
import "../history-check.css";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }), number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
export const KINDS = { PRICE: ["Prix", "prix", "prix"], POST: ["Postes d’estimation", "poste", "postes"], RATIO: ["Ratios économiques", "ratio", "ratios"], POINT: ["Points de vigilance", "point de vigilance", "points de vigilance"], TEXT: ["Textes de notice", "texte", "textes"], METHOD: ["Méthodes de travail", "méthode", "méthodes"], RULE: ["Règles et taux habituels", "taux habituel", "taux habituels"], DURATION: ["Durées indicatives", "durée", "durées"], CONTEXT: ["Contexte de l’ancien projet", "information", "informations"] };
const ORDER = Object.keys(KINDS);
const STATUS = { TO_CHECK: ["À vérifier", "is-warn"], VALID: ["Validé", "is-ok"], REJECTED: ["Rejeté", ""] };
const CATEGORIES = [["PROGRAM", "Programme"], ["TECHNICAL", "Technique"], ["REGULATORY", "Réglementaire"], ["SITE", "Site"], ["ECONOMIC", "Économique"], ["SCHEDULE", "Calendrier"]];
const priced = (kind) => kind === "PRICE" || kind === "POST";
const FIELDS = {
  PRICE: [["designation", "Désignation", "wide"], ["lot", "Lot"], ["family", "Famille"], ["work", "Poste ou ouvrage associé"], ["unitPrice", "Prix unitaire HT (€)", "number"], ["unit", "Unité"], ["quantity", "Quantité dans l’ancien projet", "number"], ["date", "Date de référence", "date"], ["nature", "Nature du prix", "nature"], ["economic", "Ce que mesure le prix", "economics"], ["role", "Place dans l’ouvrage", "roles"], ["tax", "Taxe", "taxes"]],
  RATIO: [["title", "Intitulé", "wide"], ["ratio", "Ratio", "number"], ["unit", "Unité"]], DURATION: [["title", "Activité", "wide"], ["value", "Durée", "number"], ["max", "Jusqu’à (facultatif)", "number"], ["unit", "Unité"]],
  POINT: [["title", "Intitulé", "wide"], ["description", "Description", "area"], ["action", "Action attendue", "area"], ["category", "Catégorie", "category"]], TEXT: [["title", "Intitulé", "wide"], ["text", "Texte", "area"]], METHOD: [["title", "Intitulé", "wide"], ["text", "Méthode", "area"]], RULE: [["title", "Intitulé", "wide"], ["value", "Taux (%)", "number"], ["text", "Explication", "area"]],
};
FIELDS.POST = [...FIELDS.PRICE.slice(0, 7), ["amount", "Montant HT (€)", "number"], ...FIELDS.PRICE.slice(7)];

function main(kind, data) {
  if (priced(kind)) return data.unitPrice ? `${euro.format(data.unitPrice)} / ${data.unit || "unité à préciser"}` : data.amount ? `${euro.format(data.amount)} HT` : "";
  if (kind === "RATIO") return `${number.format(data.ratio)} ${data.unit}`;
  if (kind === "DURATION") return `${number.format(data.value)}${data.max ? ` à ${number.format(data.max)}` : ""} ${data.unit}`;
  return kind === "RULE" ? `${number.format(data.value)} %` : "";
}
const shown = (key, value, natures) => (value === null || value === undefined || value === "" ? "vide" : ["nature", "economic", "role"].includes(key) ? natures[value] || value : key === "category" ? CATEGORIES.find(([id]) => id === value)?.[1] || value : key === "date" ? day(value) : typeof value === "number" ? number.format(value) : value);

function Editor({ item, natures, lists, busy, onSave, onClose }) {
  const fields = FIELDS[item.kind], [kind, setKind] = useState(item.kind);
  const [form, setForm] = useState(() => Object.fromEntries(fields.map(([key, , type]) => [key, lists[type] ? item.classification?.[key] || "" : item.payload[key] === null || item.payload[key] === undefined ? "" : String(item.payload[key]).replace(".", typeof item.payload[key] === "number" ? "," : ".")])));
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const numeric = (text) => Number(String(text).replace(/[\s\u00a0\u202f]/g, "").replace(",", ".")), wrong = fields.find(([key, , type]) => type === "number" && form[key].trim() && !(numeric(form[key]) >= 0));
  const submit = (event) => {
    event.preventDefault();
    if (kind !== item.kind) { onSave({ kind }); return; }
    onSave(Object.fromEntries(fields.map(([key, , type]) => [key, type === "number" ? (form[key].trim() ? numeric(form[key]) : null) : type === "date" ? form[key] || null : form[key]])));
  };
  return <form className="hc-form" data-history-item-form onSubmit={submit}>
    {["POINT", "TEXT", "METHOD"].includes(item.kind) && item.status !== "VALID" && <label>Rubrique<select data-item-field="kind" value={kind} onChange={(event) => setKind(event.target.value)}>{["POINT", "TEXT", "METHOD"].map((key) => <option key={key} value={key}>{KINDS[key][0]}</option>)}</select></label>}
    {kind === item.kind && fields.map(([key, label, type]) => <label key={key} className={["wide", "area"].includes(type) ? "is-wide" : ""}>{label}{type === "area" ? <textarea data-item-field={key} rows={Math.min(9, Math.max(2, Math.ceil(form[key].length / 80)))} value={form[key]} onChange={set(key)} />
      : lists[type] ? <select data-item-field={key} value={form[key]} onChange={set(key)}>{Object.entries(lists[type]).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      : type === "nature" || type === "category" ? <select data-item-field={key} value={form[key]} onChange={set(key)}>{(type === "nature" ? Object.entries(natures) : CATEGORIES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        : <input data-item-field={key} type={type === "date" ? "date" : "text"} inputMode={type === "number" ? "decimal" : undefined} value={type === "date" ? form[key].slice(0, 10) : form[key]} onChange={set(key)} />}</label>)}
    {wrong && <p className="lib-error is-wide" role="alert">« {wrong[1]} » doit être un nombre.</p>}
    <div className="lib-actions is-wide"><button type="submit" className="lib-main" data-item-save disabled={busy || Boolean(wrong)}>Enregistrer</button><button type="button" onClick={onClose}>Annuler</button></div>
  </form>;
}

function Card({ onQuestion, item, natures, lists, busy, editing, sourced, onEdit, onSource, onDecide, onSave }) {
  const kindOf = item.classification, taxed = kindOf?.tax === "TTC" && Boolean(item.payload.unitPrice);
  const data = item.payload, value = main(item.kind, data), [label, tone] = STATUS[item.status], [copied, setCopied] = useState(false);
  const details = priced(item.kind) ? [data.quantity && `${number.format(data.quantity)} ${data.unit || ""}`.trim(), data.unitPrice && data.amount && `${euro.format(data.amount)} HT`, data.date && day(data.date), item.natureLabel, kindOf?.economic !== "UNIT" && lists.economics[kindOf?.economic], kindOf?.role !== "BASE" && lists.roles[kindOf?.role]].filter(Boolean).join(" · ") : "";
  const where = item.source.row ? `${item.source.sheet ? `Feuille ${item.source.sheet} · ` : ""}Ligne ${item.source.row}` : item.source.page ? `Page ${item.source.page}` : "";
  const changed = item.changed ? (FIELDS[item.kind] || []).filter(([key]) => (item.original[key] ?? "") !== (data[key] ?? "")) : [];
  const openable = item.document.id || item.source.sheetFile, body = data.text || data.description;
  return <li className={`hc-card ${sourced ? "is-open" : ""}`} data-history-item={item.id} data-kind={item.kind} data-status={item.status}>
    <header><div><b>{data.designation || data.title}</b>{priced(item.kind) && (data.lot || data.family) && <small>{[data.lot, data.family].filter(Boolean).join(" · ")}</small>}</div><span className={`lib-status ${tone}`} data-history-item-status>{label}</span></header>
    {editing ? <Editor item={item} natures={natures} lists={lists} busy={busy} onSave={onSave} onClose={() => onEdit(false)} /> : <>
      {value && <strong data-history-item-value>{value}</strong>}{details && <p>{details}</p>}{taxed && <p className="lib-error" data-history-item-tax>Ce prix est en TTC. Saisissez le prix HT, puis choisissez « HT ».</p>}
      {body && body !== data.title && <p className="lib-text">{body}</p>}{data.action && <p><b>Action :</b> {data.action}</p>}
      {data.state && <p className="hc-muted" data-history-item-state>Dans l’ancien projet : {data.state}. Cet état n’est jamais repris.</p>}
      {changed.length > 0 && <details data-history-item-original><summary>Lu dans le document</summary><dl>{changed.map(([key, name]) => <div key={key}><dt>{name}</dt><dd>{shown(key, item.original[key] ?? ({ economic: "", role: "", tax: "HT" })[key], { ...natures, ...lists.economics, ...lists.roles })}</dd></div>)}</dl></details>}
      <div className="hc-where"><span>{[item.document.name, where].filter(Boolean).join(" · ")}</span>{openable ? <button type="button" className="hc-link" data-history-item-source aria-pressed={sourced} onClick={onSource}><FileSearch size={15} /> Voir la source</button> : <small>Réimportez le fichier pour voir la ligne.</small>}</div>
      {item.status === "VALID" && <p className="hc-muted">Enregistré dans {item.kind === "POST" && data.unitPrice && !["ens", "forfait", ""].includes(data.unit || "") ? "Faisabilité, Estimation et dans les prix relevés" : item.place}.</p>}
      <footer>{item.canDecide && <>{item.status !== "VALID" && <button type="button" className="hc-ok" data-history-item-valid disabled={busy || taxed || (item.kind === "PRICE" && !data.unit)} title={item.kind === "PRICE" && !data.unit ? "Indiquez d’abord l’unité" : ""} onClick={() => onDecide("VALID")}><Check size={15} /> Valider</button>}
        <button type="button" data-history-item-edit disabled={busy} onClick={() => onEdit(true)}><Pencil size={15} /> {item.kind === "PRICE" && !data.unit ? "Préciser l’unité" : "Modifier"}</button>
        {item.status === "TO_CHECK" ? <button type="button" className="hc-no" data-history-item-reject disabled={busy} onClick={() => onDecide("REJECTED")}><X size={15} /> Rejeter</button> : <button type="button" data-history-item-undo disabled={busy} onClick={() => onDecide("TO_CHECK")}><Undo2 size={15} /> Annuler la décision</button>}</>}
        {onQuestion && item.status === "VALID" && item.kind === "METHOD" && <button type="button" data-history-item-question onClick={() => onQuestion({ label: data.title, help: data.text || "" })}>En faire une question</button>}
        {item.status === "VALID" && data.text && <button type="button" data-history-item-copy onClick={() => navigator.clipboard?.writeText(data.text).then(() => setCopied(true), () => {})}><Copy size={15} /> {copied ? "Copié" : "Copier le texte"}</button>}</footer></>}
  </li>;
}

/** Vérification des éléments lus dans les anciens documents. `section` : un module de la bibliothèque ; `document` : un seul document. Ce sont les mêmes lignes et les mêmes statuts. */
export function HistoryCheck({ onQuestion, section = "", document: only = "", start = "", onChanged }) {
  const [data, setData] = useState(null), [tab, setTab] = useState("TO_CHECK"), [doc, setDoc] = useState(typeof start === "string" ? start : ""), [limit, setLimit] = useState(only ? 30 : 6), [open, setOpen] = useState(Boolean(only || start));
  const [edit, setEdit] = useState(""), [source, setSource] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [report, setReport] = useState(""), [keep, setKeep] = useState([]), alive = useRef(true), told = useRef(onChanged);
  told.current = onChanged;
  const load = useCallback(() => getHistoryItems({ section, document: only }).then((value) => { if (alive.current) setData(value); }, (reason) => { if (alive.current && only) setError(reason.message || "Les éléments n’ont pas pu être chargés."); }), [section, only]);
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);
  if (!data) return error ? <p className="lib lib-error" role="alert">{error}</p> : only ? <p>Chargement…</p> : null;
  const context = data.items.filter((item) => item.kind === "CONTEXT"), all = data.items.filter((item) => item.kind !== "CONTEXT");
  if (!all.length && !only) return null;
  const names = [...new Set(all.map((item) => item.document.name))], mine = all.filter((item) => !doc || !names.includes(doc) || item.document.name === doc), of = (status) => mine.filter((item) => item.status === status);
  const waiting = of("TO_CHECK"), done = mine.length - waiting.length;
  // une carte que l'on vient de trancher reste en place, avec « Annuler la décision », jusqu'au changement d'onglet
  const rows = mine.filter((item) => item.status === tab || keep.includes(item.id)).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind)), visible = rows.slice(0, limit), kinds = [...new Set(visible.map((item) => item.kind))], sourced = mine.find((item) => item.id === source);
  const run = async (work) => { setBusy(true); setError(""); setReport(""); try { await work(); told.current?.(); } catch (reason) { if (alive.current) setError(reason.message || "L’action n’a pas abouti."); } finally { if (alive.current) setBusy(false); } };
  const merge = (items) => setData((now) => ({ ...now, items: now.items.map((item) => items.find((one) => one.id === item.id) || item) }));
  const decide = (ids, decision) => run(async () => { const result = await decideHistoryItems(ids, decision); if (!alive.current) return; setKeep((now) => (ids.length > 1 ? now : [...new Set([...now, ...ids])])); merge(result.items); if (ids.length > 1) setReport(`${plural(ids.length - result.skipped.length, "élément validé", "éléments validés")}.${result.skipped.length ? ` ${plural(result.skipped.length, "prix reste", "prix restent")} à vérifier : l’unité manque ou le prix est en TTC.` : ""}`); });
  const save = (item, body) => run(async () => { const next = await correctHistoryItem(item.id, body); if (!alive.current) return; merge([next]); setEdit(body.kind ? item.id : ""); setReport(item.status === "VALID" ? "Modification enregistrée dans votre bibliothèque." : "Correction enregistrée. L’élément reste à vérifier."); });
  const show = (next) => { setTab(next); setKeep([]); setEdit(""); setLimit(only ? 30 : 6); };
  const deciding = waiting.filter((item) => item.canDecide);
  const body = <div className={`hc ${sourced ? "has-source" : ""}`}><div className="hc-list">
    <div className="hc-bar"><div className="lib-tabs" role="tablist" aria-label="Statut des éléments">{[["TO_CHECK", "À vérifier"], ["VALID", "Validés"], ["REJECTED", "Rejetés"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} data-history-items-tab={key} onClick={() => show(key)}>{label} ({of(key).length})</button>)}</div>
      {!only && names.length > 1 && <select aria-label="Document d’origine" data-history-items-document value={names.includes(doc) ? doc : ""} onChange={(event) => { setDoc(event.target.value); setKeep([]); }}><option value="">Tous les documents</option>{names.map((name) => <option key={name}>{name}</option>)}</select>}</div>
    {error && <p className="lib-error" role="alert">{error}</p>}<div aria-live="polite">{report && <p className="lib-done" data-history-items-report>{report}</p>}</div>
    {!rows.length && <p className="lib-empty" data-history-items-none>{!all.length ? "Aucun élément à vérifier dans ce document." : tab === "TO_CHECK" ? "Tout est vérifié." : "Rien ici pour l’instant."}</p>}
    {kinds.map((kind) => <section key={kind} data-history-items-kind={kind}>{(only || kinds.length > 1) && <h3>{KINDS[kind][0]}{only && <small> {rows.find((item) => item.kind === kind).place}</small>}</h3>}<ul>{visible.filter((item) => item.kind === kind).map((item) => <Card key={`${item.id}:${item.kind}`} onQuestion={onQuestion} item={item} natures={data.natures} lists={{ economics: data.economics || {}, roles: data.roles || {}, taxes: data.taxes || {} }} busy={busy} editing={edit === item.id} sourced={source === item.id} onEdit={(on) => setEdit(on ? item.id : "")} onSource={() => setSource(source === item.id ? "" : item.id)} onDecide={(decision) => decide([item.id], decision)} onSave={(next) => save(item, next)} />)}</ul></section>)}
    {rows.length > limit && <button type="button" data-history-items-more onClick={() => setLimit(limit + 30)}>Afficher la suite ({rows.length - limit})</button>}
    {only && context.length > 0 && <details className="hc-context" data-history-context><summary>{KINDS.CONTEXT[0]} ({context.length})</summary><p className="lib-hint">Ces informations décrivent l’ancien projet. Elles ne sont jamais reprises dans un nouveau.</p><dl>{context.map((item) => <div key={item.id}><dt>{item.payload.title}</dt><dd>{item.payload.value}</dd></div>)}</dl></details>}
    {mine.length > 0 && <div className="hc-foot"><span data-history-items-progress>{plural(done, "élément traité", "éléments traités")} sur {mine.length}</span>{tab === "TO_CHECK" && deciding.length > 1 && <button type="button" className="lib-main" data-history-items-all disabled={busy} onClick={() => window.confirm(`Valider les ${deciding.length} éléments restants ?\nVous pourrez annuler chaque décision ensuite.`) && decide(deciding.map((item) => item.id), "VALID")}>Valider les {deciding.length} restants</button>}</div>}
  </div>{sourced && <HistorySource item={sourced} onClose={() => setSource("")} />}</div>;
  if (only) return body;
  return <section className="lib hc-block" data-history-items={section}><button type="button" className="hc-toggle" aria-expanded={open || waiting.length > 0 && open} data-history-items-open onClick={() => setOpen(!open)}><span><b>Issus de vos anciens documents</b><small>{waiting.length ? `${plural(waiting.length, "élément")} à vérifier avant de servir dans vos projets` : `${plural(of("VALID").length, "élément validé", "éléments validés")}`}</small></span>{waiting.length > 0 && <em className="lib-status is-warn">À vérifier</em>}<span className="hc-open">{open ? "Masquer" : waiting.length ? "Vérifier" : "Voir"}</span></button>{open && body}</section>;
}

/** Vérification d'un document entier, depuis « Documents historiques ». Fermer garde toutes les décisions. */
export function HistoryDocumentCheck({ id, name, onClose, onChanged }) {
  return <LibDrawer title={name} onClose={onClose} data-history-document-check><HistoryCheck document={id} onChanged={onChanged} /></LibDrawer>;
}
