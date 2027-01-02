import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Search, Trash2 } from "lucide-react";
import { getPlanningActivityChoice } from "../api/client";
import { fold, num } from "../utils/prestations";
import { span } from "./PlanningActivities";
import { PrestaDialog } from "./PrestaDialog";
import "../planning-library.css";

const PAGE = 40, number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const WHY = { DPGF: "Liées à votre DPGF", CCTP: "Liées aux ouvrages du CCTP", LOT: "Autres activités de vos lots", USED: "Souvent utilisées", OTHER: "Autres activités" };
const ORIGINS = [["CALEPIN", "Standard Calepin"], ["AGENCY", "Agence"], ["HISTORY", "Avec un historique"]];
const problem = (reason) => reason?.detail?.message || (typeof reason?.detail === "string" ? reason.detail : "") || reason?.message || "L’action n’a pas abouti.";
const s = (n) => (n > 1 ? "s" : ""), uniq = (rows) => [...new Set(rows.filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
const isRate = (item) => item.duration_method === "PRODUCTIVITY";
const timeText = (item) => (item.agencyDays ? `Durée agence : ${item.agencyDays} j` : item.proposal ? `${item.proposal.days} j, d’après la quantité` : isRate(item) ? `${number.format(item.duration_value)} ${item.duration_unit} par jour` : item.history.length ? `${item.history.length} durée${s(item.history.length)} historique${s(item.history.length)}` : "Durée à renseigner");
const daysOf = (quantity, rate) => (quantity > 0 && rate > 0 ? Math.max(1, Math.ceil(quantity / rate - 1e-9)) : null);

/** Ajouter des activités au planning : chercher, cocher, vérifier durées et enchaînements, tout ajouter d'un coup. Rien n'est ajouté avant la confirmation. */
export function PlanningActivityPicker({ projectId, onAdd, onClose }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [all, setAll] = useState(false), [filters, setFilters] = useState({ query: "", lot: "", family: "", phase: "", origin: "", timed: "" }), [limit, setLimit] = useState(PAGE);
  const [chosen, setChosen] = useState([]), [links, setLinks] = useState({}), [step, setStep] = useState("list"), [busy, setBusy] = useState(false);
  const body = useRef(null), scroll = useRef(0);
  const load = () => { setError(""); getPlanningActivityChoice(projectId).then((value) => { setData(value); setAll(!value.activities.some((one) => one.rank !== "OTHER")); }, (reason) => setError(problem(reason))); };
  useEffect(load, [projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = data?.activities || [], words = fold(filters.query).split(/\s+/).filter(Boolean), set = (key) => (event) => { setFilters({ ...filters, [key]: event.target.value }); setLimit(PAGE); };
  const matches = useMemo(() => items.filter((one) => {
    if ((filters.lot && one.lot !== filters.lot) || (filters.family && one.family !== filters.family) || (filters.phase && one.phase !== filters.phase)) return false;
    if (filters.origin && (filters.origin === "HISTORY" ? !one.history.length : filters.origin === "AGENCY" ? one.origin !== "AGENCY" : one.origin === "AGENCY")) return false;
    if (filters.timed && !(one.agencyDays || isRate(one) || one.history.length)) return false;
    const text = fold([one.label, one.family, one.works, ...(one.aliases || []), ...one.prestations.map((tied) => tied.label), ...one.lines.map((line) => line.designation)].join(" "));
    return words.every((word) => text.includes(word));
  }), [items, filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = all ? matches : matches.filter((one) => one.rank !== "OTHER"), elsewhere = matches.length - shown.length;
  const isOn = (item) => chosen.some((row) => row.item.template_id === item.template_id);
  const toggle = (item) => setChosen(isOn(item) ? chosen.filter((row) => row.item.template_id !== item.template_id) : [...chosen, { item, days: item.proposal ? String(item.proposal.days) : "", from: item.proposal?.source || "", quantity: item.quantity ? String(item.quantity) : "" }]);
  const edit = (id, change) => setChosen(chosen.map((row) => (row.item.template_id === id ? { ...row, ...change } : row)));
  const go = (next) => { if (step === "list") scroll.current = body.current?.scrollTop || 0; setError(""); setStep(next); window.setTimeout(() => { if (body.current) body.current.scrollTop = next === "list" ? scroll.current : 0; }, 0); };
  // un enchaînement se propose avec une tâche du planning, ou avec une autre activité de la sélection
  const pairs = useMemo(() => {
    const out = new Map(), ids = new Map(chosen.map(({ item }) => [item.template_id, item.label]));
    for (const { item } of chosen) for (const one of item.relations) {
      const other = one.task || (ids.has(one.template) && one.template !== item.template_id ? one.template : null);
      if (!other) continue;
      const before = one.before ? other : item.template_id, after = one.before ? item.template_id : other, key = `${before}|${after}`, known = out.get(key);
      if (!known || one.source === "AGENCY") out.set(key, { key, before, after, source: one.source, first: one.before ? one.label : item.label, then: one.before ? item.label : one.label });
    }
    return [...out.values()];
  }, [chosen]);
  const linked = (pair) => links[pair.key] ?? pair.source === "AGENCY", fits = (row) => !row.days || (/^\d+$/.test(row.days) && Number(row.days) > 0 && Number(row.days) <= 2000), ready = chosen.length > 0 && chosen.every(fits);
  const finish = async () => {
    setBusy(true); setError("");
    try {
      await onAdd({ links: pairs.filter(linked).map(({ before, after }) => ({ before, after })),
        tasks: chosen.map(({ item, days, quantity }) => ({ template_id: item.template_id, label: item.label, duration_working_days: days ? Number(days) : null, quantity: num(quantity) > 0 ? num(quantity) : null, unit: item.unit || null, line_ids: item.lines.map((line) => line.key), source: "TASK_LIBRARY" })) });
    } catch (reason) { setError(problem(reason)); setBusy(false); }
  };
  const explain = (row) => !row.days ? "À renseigner plus tard si vous ne la connaissez pas." : row.from === "AGENCY" ? "Durée de référence de votre agence." : row.from === "RATE" ? `Calculée : ${number.format(num(row.quantity))} ${row.item.unit} ÷ ${number.format(row.item.duration_value)} ${row.item.unit} par jour.` : row.from === "HISTORY" ? "Reprise d’une durée historique." : "Saisie pour ce projet.";
  const footer = step === "list" ? <><span className="presta-count" aria-live="polite" data-planning-choice-count={chosen.length}>{chosen.length ? `${chosen.length} activité${s(chosen.length)} sélectionnée${s(chosen.length)}` : "Aucune sélection"}</span>{chosen.length > 0 && <button type="button" className="presta-link" data-planning-choice-clear onClick={() => setChosen([])}>Effacer la sélection</button>}<button type="button" className="presta-main" data-planning-choice-next disabled={!chosen.length} onClick={() => go("confirm")}>Continuer</button></>
    : <><button type="button" data-planning-choice-back disabled={busy} onClick={() => go("list")}><ArrowLeft size={15} /> Retour à la liste</button><button type="button" className="presta-main" data-planning-choice-add disabled={busy || !ready} onClick={finish}>{busy ? "Ajout…" : chosen.length > 1 ? `Ajouter les ${chosen.length} activités` : "Ajouter au planning"}</button></>;
  const select = (key, label, options) => options.length > 1 && <select aria-label={label} data-planning-choice-filter={key} value={filters[key]} onChange={set(key)}><option value="">{label}</option>{options.map((one) => (Array.isArray(one) ? <option key={one[0]} value={one[0]}>{one[1]}</option> : <option key={one}>{one}</option>))}</select>;
  let group = "";
  return <PrestaDialog wide title={step === "list" ? "Ajouter des activités au planning" : "Durées et enchaînements"} subtitle={step === "list" ? "" : "Tout reste modifiable ensuite dans le planning."} onClose={onClose} dirty={chosen.length > 0 && !busy} footer={footer} bodyRef={body} data-planning-picker data-planning-step={step}>
    {error && <p className="presta-error" role="alert">{error} {!data && <button type="button" className="presta-link" onClick={load}>Réessayer</button>}</p>}
    {step === "list" && <><div className="presta-tools pl-pick-tools"><label className="presta-search"><Search size={17} aria-hidden="true" /><input type="search" autoFocus data-planning-choice-search aria-label="Rechercher une activité" placeholder="Activité, prestation ou ouvrage" value={filters.query} onChange={set("query")} /></label>
      <div className="presta-seg" role="group" aria-label="Activités affichées"><button type="button" data-planning-choice-scope="project" aria-pressed={!all} onClick={() => { setAll(false); setLimit(PAGE); }}>Pour ce projet</button><button type="button" data-planning-choice-scope="all" aria-pressed={all} onClick={() => { setAll(true); setLimit(PAGE); }}>Toute la bibliothèque</button></div>
      <div className="pl-pick-filters">{select("lot", "Tous les lots", uniq(items.map((one) => one.lot)))}{select("family", "Toutes les familles", uniq(items.map((one) => one.family)))}{select("phase", "Toutes les phases", uniq(items.map((one) => one.phase)))}{select("origin", "Toutes les origines", ORIGINS)}
        <label className="presta-check"><input type="checkbox" data-planning-choice-filter="timed" checked={Boolean(filters.timed)} onChange={(event) => setFilters({ ...filters, timed: event.target.checked ? "1" : "" })} /> Avec une durée connue</label></div></div>
      {!data ? !error && <p className="presta-hint" role="status">Chargement des activités…</p> : <>
        {shown.slice(0, limit).map((item) => { const head = item.rank !== group && WHY[item.rank]; group = item.rank; return <div key={item.template_id}>{head && <h3 className="pl-pick-group">{head}</h3>}
          <div className={`presta-list pl-pick${isOn(item) ? " is-on" : ""}`}><label data-planning-choice={item.template_id}><input type="checkbox" checked={isOn(item)} onChange={() => toggle(item)} />
            <span><b>{item.label}</b><small>{[item.lot, item.phase].filter(Boolean).join(" · ")}</small>{item.lines.length > 0 && <small data-planning-choice-lines>{item.lines[0].designation}{item.lines.length > 1 ? ` et ${item.lines.length - 1} autre${s(item.lines.length - 1)}` : ""}{item.quantity ? ` · ${number.format(item.quantity)} ${item.unit}` : ""}</small>}{item.present.length > 0 && <small className="pl-pick-present" data-planning-choice-present>Déjà au planning : {item.present[0].label}{item.present.length > 1 ? ` et ${item.present.length - 1} autre${s(item.present.length - 1)}` : ""}</small>}</span>
            <span className="presta-price"><small>{timeText(item)}</small></span></label></div></div>; })}
        {!shown.length && <p className="presta-hint" data-planning-choice-empty>{all ? "Aucune activité ne correspond." : "Aucune activité de ce projet ne correspond."}</p>}
        {shown.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite ({shown.length - limit})</button>}
        {!all && elsewhere > 0 && <button type="button" className="presta-link" data-planning-choice-wide onClick={() => setAll(true)}>Chercher dans toute la bibliothèque ({elsewhere} de plus)</button>}</>}</>}
    {step === "confirm" && <><ul className="presta-confirm">{chosen.map((row) => { const { item } = row, id = item.template_id; return <li key={id} data-planning-choice-row={id}>
      <div className="presta-row"><b className="presta-grow">{item.label}</b>
        {isRate(item) && <label>Quantité ({item.duration_unit})<input type="text" inputMode="decimal" data-planning-choice-quantity value={row.quantity} onChange={(event) => { const next = { quantity: event.target.value }, days = daysOf(num(event.target.value), item.duration_value); if (["", "RATE"].includes(row.from)) Object.assign(next, { days: days ? String(days) : "", from: days ? "RATE" : "" }); edit(id, next); }} /></label>}
        <label>Durée (jours ouvrés)<input type="text" inputMode="numeric" placeholder="À renseigner" data-planning-choice-days aria-invalid={!fits(row)} value={row.days} onChange={(event) => edit(id, { days: event.target.value.trim(), from: event.target.value.trim() ? "OWN" : "" })} /></label>
        <button type="button" className="presta-x" aria-label={`Retirer ${item.label}`} data-planning-choice-remove onClick={() => { const next = chosen.filter((one) => one !== row); setChosen(next); if (!next.length) go("list"); }}><Trash2 size={16} /></button></div>
      {fits(row) ? <small data-planning-choice-why>{explain(row)}</small> : <p className="presta-error" role="alert">Indiquez un nombre entier de jours, de 1 à 2000.</p>}
      {item.present.length > 0 && <p className="presta-warn">Déjà au planning : « {item.present[0].label} ». Vous pouvez l’ajouter quand même.</p>}
      {item.history.length > 0 && <details data-planning-choice-history><summary><span>{item.history.length} durée{s(item.history.length)} historique{s(item.history.length)}</span></summary><ul className="pl-pick-history">{item.history.map((one) => <li key={one.id}><span>{span(one)} · {one.oldProject || one.document.name}{one.quantity ? ` · ${number.format(one.quantity)} ${one.quantityUnit}` : ""}</span>{Number.isInteger(one.days) && String(one.days) !== row.days && <button type="button" data-planning-choice-use onClick={() => edit(id, { days: String(one.days), from: "HISTORY" })}>Utiliser {one.days} j</button>}</li>)}</ul></details>}</li>; })}</ul>
      {pairs.length > 0 && <fieldset className="pl-pick-links" data-planning-choice-links><legend>Enchaînements proposés</legend>{pairs.map((pair) => <label className="presta-check" key={pair.key} data-planning-choice-link={pair.key}><input type="checkbox" checked={linked(pair)} onChange={(event) => setLinks({ ...links, [pair.key]: event.target.checked })} /><span><span>{pair.first} <b>puis</b> {pair.then}</span><small>{pair.source === "AGENCY" ? "Règle de votre agence" : "Ordre habituel du métier, à vérifier"}</small></span></label>)}</fieldset>}</>}
  </PrestaDialog>;
}

/** Ce qui a changé dans la DPGF pour des activités déjà ajoutées : l'utilisateur choisit, rien ne change tout seul. */
export function ActivityReviews({ reviews, busy, onDecide, onRemove }) {
  if (!reviews.length) return null;
  return <section className="pln-card" data-planning-reviews aria-label="Activités à revoir"><b>{reviews.length} activité{s(reviews.length)} à revoir</b>
    {reviews.map((one) => <div key={one.task_id} className="pl-review" data-planning-review={one.task_id} data-kind={one.kind}><p><b>{one.label} :</b> {one.text[0].toLowerCase() + one.text.slice(1)}{one.manual && one.days ? " Vous aviez saisi la durée vous-même." : ""}</p>
      <span className="pln-inline">{one.days && one.days !== one.current_days && <button type="button" className="secondary" data-planning-review-apply disabled={busy} onClick={() => onDecide(one, "apply")}>Passer {one.current_days ? `de ${one.current_days} à ` : "à "}{one.days} j</button>}
        {one.kind === "REMOVED" && <button type="button" className="secondary" data-planning-review-remove disabled={busy} onClick={() => onRemove(one)}>Retirer l’activité</button>}
        <button type="button" className="link-button" data-planning-review-keep disabled={busy} onClick={() => onDecide(one, "keep")}>Garder telle quelle</button></span></div>)}</section>;
}
