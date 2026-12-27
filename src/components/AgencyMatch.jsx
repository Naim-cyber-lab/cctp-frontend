import { AlertTriangle, Check, CircleHelp } from "lucide-react";
import { useState } from "react";
import "../agency-match.css";

const money = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value);

/** « Ouvrage agence identifié » : un ouvrage déjà utilisé par l'agence, comparé à ce que demandent les documents du projet. Rien n'est repris sans le choix de l'utilisateur ; les documents du projet passent toujours avant. */
export function AgencyMatch({ matches, chosen, onChoose }) {
  const [at, setAt] = useState(0);
  if (!matches?.length) return null;
  const match = matches[at % matches.length], used = chosen?.key === match.key;
  return (
    <section className="am" data-agency-match={match.key} aria-label="Ouvrage de votre agence">
      <header><div><small>{match.template ? "Modèle de votre agence" : "Déjà décrit dans vos anciens CCTP"}</small><h5>{match.name}</h5><p>{match.source.title}{match.occurrences > 1 && `, trouvé dans ${match.occurrences} documents`}</p></div>{used && <span className="am-used" data-agency-used>Utilisé</span>}</header>
      <ul>
        {match.fits.map((row) => <li key={row.topic} className="is-ok"><Check size={16} aria-hidden="true" />{row.topic} compatible : {row.value}</li>)}
        {match.adapt.map((row) => <li key={row.topic} className="is-adapt" data-agency-adapt={row.topic}><AlertTriangle size={16} aria-hidden="true" /><span>{row.topic} à adapter<span className="am-versus"><span><small>Votre agence</small><b>{row.agency}</b></span><span><small>Ce projet</small><b>{row.project}</b></span></span></span></li>)}
        {match.silent.length > 0 && <li><CircleHelp size={16} aria-hidden="true" />L’ancien ouvrage ne précise pas : {match.silent.map((row) => row.topic.toLowerCase()).join(", ")}</li>}
      </ul>
      {match.price && <p data-agency-price>Prix dans votre bibliothèque : {match.price.min === match.price.max ? money(match.price.min) : `de ${money(match.price.min)} à ${money(match.price.max)}`}{match.price.unit && ` / ${match.price.unit}`} ({match.price.count > 1 ? `${match.price.count} lignes proches` : "une ligne proche"}, à titre indicatif)</p>}
      <p>{match.answers.length ? `${match.answers.length > 1 ? `${match.answers.length} réponses absentes` : "1 réponse absente"} de vos documents peut${match.answers.length > 1 ? "vent" : ""} être reprise${match.answers.length > 1 ? "s" : ""} : ${match.answers.slice(0, 4).map((row) => row.label.replace(/\s*\?$/, "")).join(", ")}${match.answers.length > 4 ? "…" : "."}` : "Vos documents répondent déjà à tout ce que cet ouvrage apporte."}{match.adapt.length > 0 && " La valeur demandée par ce projet est gardée."}</p>
      <div className="am-actions">
        {match.answers.length > 0 && <button type="button" className={used ? "" : "is-primary"} data-agency-use aria-pressed={used} onClick={() => onChoose(used ? null : match)}>{used ? "Ne plus utiliser" : "Utiliser et adapter cet ouvrage"}</button>}
        {matches.length > 1 && <button type="button" data-agency-other onClick={() => { setAt(at + 1); onChoose(null); }}>Voir un autre modèle ({(at % matches.length) + 1}/{matches.length})</button>}
      </div>
    </section>
  );
}
