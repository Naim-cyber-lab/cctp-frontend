import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import { span } from "./PlanningActivities";

/** Ajouter une activité de la bibliothèque : la durée de l'agence est proposée, les durées historiques aident à choisir. Rien n'est converti ni imposé. */
export function PlanningTaskChoice({ items, busy, onAdd }) {
  const [item, setItem] = useState(null), [days, setDays] = useState(""), [quantity, setQuantity] = useState("");
  const pick = (next) => { setItem(next); setDays(next.agencyDays ? String(next.agencyDays) : ""); setQuantity(""); };
  if (!item) return <div className="pln-task-choices">{items.filter((one) => !one.template_id.startsWith("REF:")).map((one) => <button type="button" className="secondary" key={one.template_id} data-planning-choice={one.template_id} onClick={() => pick(one)}><b>{one.label}</b>
    <small>{one.family} · {one.agencyDays ? `Durée agence : ${one.agencyDays} j` : one.duration_method === "PRODUCTIVITY" ? `${one.duration_value} ${one.duration_unit} par jour` : one.history.length ? `${one.history.length} durée${one.history.length > 1 ? "s" : ""} historique${one.history.length > 1 ? "s" : ""}` : "Durée à renseigner"}</small></button>)}</div>;
  const productive = item.duration_method === "PRODUCTIVITY", valid = !days || (/^\d+$/.test(days) && Number(days) > 0 && Number(days) <= 2000), amount = Number(quantity.replace(",", "."));
  return <form className="pln-choice" data-planning-choice-form onSubmit={(event) => { event.preventDefault(); if (valid) onAdd({ label: item.label, template_id: item.template_id, unit: productive ? item.duration_unit : item.default_unit, quantity: productive && amount > 0 ? amount : null, duration_working_days: days ? Number(days) : null, source: "TASK_LIBRARY" }); }}>
    <button type="button" className="secondary" onClick={() => setItem(null)}><ArrowLeft size={14} /> Toutes les activités</button>
    <b>{item.label}</b>
    {productive && <label>Quantité ({item.duration_unit}) <input type="text" inputMode="decimal" data-planning-choice-quantity value={quantity} onChange={(event) => setQuantity(event.target.value)} /><small>{item.duration_value} {item.duration_unit} par jour et par équipe : la durée sera calculée si vous la laissez vide.</small></label>}
    <label>Durée en jours ouvrés <input type="text" inputMode="numeric" data-planning-choice-days value={days} placeholder="À renseigner" onChange={(event) => setDays(event.target.value)} /><small>{item.agencyDays && String(item.agencyDays) === days ? "Durée de référence de votre agence. Modifiable pour ce projet." : days ? "Pour ce projet seulement." : "Vous pouvez la laisser vide et la renseigner plus tard."}</small></label>
    {item.history.length > 0 && <div data-planning-choice-history><small>Durées historiques</small><ul>{item.history.map((row) => <li key={row.id}><span>{span(row)} · {row.oldProject || row.document.name}{row.quantity ? ` · ${row.quantity} ${row.quantityUnit}` : ""}</span>{Number.isInteger(row.days) && String(row.days) !== days && <button type="button" className="secondary" data-planning-choice-use onClick={() => setDays(String(row.days))}>Utiliser {row.days} j</button>}</li>)}</ul></div>}
    {!valid && <p className="err" role="alert">Indiquez un nombre entier de jours, de 1 à 2000.</p>}
    <button type="submit" className="primary" data-planning-choice-add disabled={busy || !valid}>Ajouter au planning</button>
  </form>;
}
