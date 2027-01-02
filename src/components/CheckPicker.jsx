import { useState } from "react";
import { X } from "lucide-react";

const plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const PAGE = 60;

/** Choix multiple par cases à cocher, avec recherche et filtres : remplace les listes « Ctrl + clic ». Une ligne : { id, label, sub?, why? (pourquoi elle est indisponible), [clé de filtre] }. */
export function CheckPicker({ name, label, items, value, onChange, filters = [], placeholder = "Rechercher…", none }) {
  const [find, setFind] = useState(""), [by, setBy] = useState({}), [limit, setLimit] = useState(PAGE);
  const words = plain(find).split(/\s+/).filter(Boolean), known = new Map(items.map((one) => [one.id, one]));
  const shown = items.filter((one) => filters.every(({ key }) => !by[key] || one[key] === by[key]) && words.every((word) => plain(`${one.label} ${one.sub || ""}`).includes(word)));
  const toggle = (id) => onChange(value.includes(id) ? value.filter((one) => one !== id) : [...value, id]);
  const narrow = (change) => { setLimit(PAGE); change(); };
  return <div className="ckp" role="group" aria-label={label} data-picker={name}>
    {value.length ? <ul className="ckp-chosen" aria-label="Sélection">{value.map((id) => <li key={id} data-picker-chosen={id}><span>{known.get(id)?.label || "Élément retiré de la bibliothèque"}</span><button type="button" aria-label={`Retirer « ${known.get(id)?.label || id} »`} onClick={() => toggle(id)}><X size={14} /></button></li>)}</ul> : <p className="lib-hint" data-picker-none>{none}</p>}
    {items.length > 8 && <div className="ckp-tools"><input type="text" aria-label={placeholder} placeholder={placeholder} data-picker-search value={find} onChange={(event) => narrow(() => setFind(event.target.value))} onKeyDown={(event) => event.key === "Enter" && event.preventDefault()} />
      {filters.map(({ key, all, title }) => { const options = [...new Set(items.map((one) => one[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")); return options.length > 1 && <select key={key} aria-label={title} data-picker-filter={key} value={by[key] || ""} onChange={(event) => narrow(() => setBy({ ...by, [key]: event.target.value }))}><option value="">{all}</option>{options.map((one) => <option key={one}>{one}</option>)}</select>; })}</div>}
    {shown.length ? <ul className="ckp-list">{shown.slice(0, limit).map((one) => { const on = value.includes(one.id), off = Boolean(one.why) && !on; return <li key={one.id}><label className={off ? "is-off" : undefined}><input type="checkbox" data-picker-item={one.id} checked={on} disabled={off} onChange={() => toggle(one.id)} /><span>{one.label}{(one.why || one.sub) && <small>{one.why || one.sub}</small>}</span></label></li>; })}
      {shown.length > limit && <li><button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite ({shown.length - limit})</button></li>}</ul> : <p className="lib-empty">Aucun résultat.</p>}
  </div>;
}
