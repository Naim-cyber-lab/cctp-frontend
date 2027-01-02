import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { getPlanningLibrary, setPlanningLink } from "../api/client";

const problem = (reason) => reason?.detail?.message || (typeof reason?.detail === "string" ? reason.detail : "") || reason?.message || "L’action n’a pas abouti.";
const FROM = { STANDARD: "Standard Calepin", AGENCY: "Ajoutée par votre agence", RULE: "Déclenche la création de l’activité" };

/** Activités de planning d'une prestation. La même relation se modifie aussi depuis la bibliothèque Planning. */
export function PrestationActivities({ item, onOpenActivity }) {
  const [data, setData] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [hidden, setHidden] = useState(false);
  useEffect(() => { let live = true; getPlanningLibrary().then((value) => live && setData(value), (reason) => live && (reason?.status === 404 ? setHidden(true) : setError(problem(reason)))); return () => { live = false; }; }, []);
  if (hidden) return null;
  const set = (activity, linked) => { setBusy(true); setError(""); setPlanningLink(activity, item.itemKey, linked).then(setData, (reason) => setError(problem(reason))).finally(() => setBusy(false)); };
  const all = (data?.activities || []).filter((one) => !one.template_id.startsWith("REF:")), source = (one) => one.prestations.find((tied) => tied.key === item.itemKey)?.source, mine = all.filter(source);
  return <section data-prestation-activities><h3>Activités de planning</h3>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {!data ? !error && <p>Chargement…</p> : <>
      {mine.length ? <ul className="lib-list">{mine.map((one) => <li key={one.template_id} data-prestation-activity={one.template_id}><div><b>{one.label}</b><p>{[one.phase, one.agencyDays ? `${one.agencyDays} j` : one.duration_method === "PRODUCTIVITY" ? `${one.duration_value} ${one.duration_unit} par jour` : "Durée à renseigner", FROM[source(one)]].filter(Boolean).join(" · ")}</p></div>
        {onOpenActivity && <button type="button" onClick={() => onOpenActivity(one.template_id)}>Ouvrir</button>}
        {data.canEdit && source(one) !== "RULE" && <button type="button" className="lib-icon" data-prestation-activity-remove disabled={busy} aria-label={`Ne plus associer « ${one.label} »`} title="Ne plus associer" onClick={() => set(one.template_id, false)}><X size={15} /></button>}</li>)}</ul> : <p className="lib-empty">Aucune activité associée.</p>}
      {data.canEdit && <select aria-label="Associer une activité de planning" data-prestation-activity-add value="" disabled={busy} onChange={(event) => event.target.value && set(event.target.value, true)}><option value="">Associer une activité…</option>{all.filter((one) => !source(one)).map((one) => <option key={one.template_id} value={one.template_id}>{one.label}</option>)}</select>}</>}
  </section>;
}

/** Prestations d'une activité, côté bibliothèque Planning. */
export function ActivityPrestations({ item, catalog, canEdit, busy, onSet, onReset, onOpen }) {
  const [find, setFind] = useState(""), plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(), words = plain(find).split(/\s+/).filter(Boolean);
  const tied = new Set(item.prestations.map((one) => one.key)), found = words.length ? catalog.filter((one) => one.itemKey && !tied.has(one.itemKey) && words.every((word) => plain(one.label).includes(word))).slice(0, 8) : [];
  return <section data-planning-prestations><h3>Prestations associées</h3>
    {item.prestations.length ? <ul className="lib-list">{item.prestations.map((one) => <li key={one.key} data-planning-prestation={one.key}><div><b>{one.label}</b><p>{FROM[one.source]}</p></div>{onOpen && <button type="button" data-planning-prestation-open onClick={() => onOpen(one.key)}>Voir</button>}{canEdit && one.source !== "RULE" && <button type="button" className="lib-icon" data-planning-prestation-remove disabled={busy} aria-label={`Ne plus associer « ${one.label} »`} title="Ne plus associer" onClick={() => onSet(one.key, false)}><X size={15} /></button>}</li>)}</ul> : <p className="lib-empty">Aucune. L’activité s’ajoute sans lien avec la DPGF.</p>}
    {canEdit && <><input type="text" aria-label="Chercher une prestation à associer" placeholder="Associer une prestation : cloison, trappe…" data-planning-prestation-search value={find} onChange={(event) => setFind(event.target.value)} />
      {found.length > 0 && <ul className="lib-list">{found.map((one) => <li key={one.itemKey}><div><b>{one.label}</b></div><button type="button" data-planning-prestation-add={one.itemKey} disabled={busy} onClick={() => { onSet(one.itemKey, true); setFind(""); }}>Associer</button></li>)}</ul>}
      {words.length > 0 && !found.length && <p className="lib-empty">Aucune autre prestation ne correspond.</p>}
      {item.linksChanged && <button type="button" data-planning-prestation-reset disabled={busy} onClick={onReset}>Rétablir les associations Calepin</button>}</>}
  </section>;
}
