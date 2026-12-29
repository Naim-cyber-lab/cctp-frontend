import { useState } from "react";
import { FileSearch } from "lucide-react";
import { ORIGIN, amountText, optionFacts, price, unitText } from "../utils/prestations";
import { HistorySource } from "./HistorySource";

/** Les prix connus d'une prestation, chacun avec sa date, son lieu et son document. Aucun n'est coché à la place de l'utilisateur sans le dire. */
export function PriceOptions({ item, unit, value, onChange, name }) {
  const [source, setSource] = useState(null), [all, setAll] = useState(false);
  const options = item?.options || [], shown = all ? options : options.slice(0, 5);
  const row = (id, title, text, amount, extra) => <li key={id} className={value === id ? "is-on" : ""}><label><input type="radio" name={name} checked={value === id} data-price-choice={id} onChange={() => onChange(id)} /><span><b>{title}</b>{text && <small>{text}</small>}</span>{amount && <strong>{amount}</strong>}</label>{extra}</li>;
  return <div className="presta-prices" role="radiogroup" aria-label="Choix du prix">
    <ul>{shown.map((one) => row(one.id, one.level === "HISTORY" ? one.label : ORIGIN[one.level], optionFacts(one), amountText(one, unit), one.origin?.available && <button type="button" className="presta-link" data-price-source-open onClick={() => setSource(source === one.id ? null : one.id)}><FileSearch size={14} /> {source === one.id ? "Fermer la source" : "Voir la source"}</button>))}
      {row("own", "Mon propre prix", "")}{row("none", "Sans prix", "Le poste reste « À chiffrer ».")}</ul>
    {options.length > shown.length && <button type="button" className="presta-link" onClick={() => setAll(true)}>Voir {options.length - shown.length} autre{options.length - shown.length > 1 ? "s" : ""} prix</button>}
    {item?.waiting.length > 0 && <p className="presta-hint" data-price-waiting>{item.waiting.length} prix relevé{item.waiting.length > 1 ? "s" : ""} à vérifier dans la bibliothèque ({item.waiting.slice(0, 2).map((one) => (one.price ? `${price(one.price)}/${unitText(unit)}` : "sans prix")).join(", ")}). Non proposé{item.waiting.length > 1 ? "s" : ""} tant que vous ne l{item.waiting.length > 1 ? "es" : "’"} avez pas validé{item.waiting.length > 1 ? "s" : ""}.</p>}
    {source && <div className="presta-source lib"><HistorySource item={options.find((one) => one.id === source).origin} onClose={() => setSource(null)} /></div>}
  </div>;
}
