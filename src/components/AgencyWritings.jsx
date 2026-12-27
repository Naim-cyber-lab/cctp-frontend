import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { getAgencyWritings } from "../api/client";
import { sourceText } from "./WorkSheet";
import "../library.css";

/** LIB-UX-08 : rédactions des anciens CCTP de l'agence sur le thème du bloc ouvert. « Reprendre » remplit le champ, rien n'est enregistré. */
export function AgencyWritings({ blockId, onUse, onClose }) {
  const [query, setQuery] = useState(""), [data, setData] = useState(null), [error, setError] = useState(""), [open, setOpen] = useState(null);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => getAgencyWritings(blockId, query.trim()).then((value) => { if (live) { setData(value); setError(""); } }, (reason) => live && setError(reason.message || "Vos anciens textes n’ont pas pu être lus.")), query ? 300 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [blockId, query]);
  return <section className="lib lib-writings" data-agency-writings aria-label="Rédactions de votre agence">
    <header><b>Rédactions de votre agence</b><button type="button" onClick={onClose}>Fermer la liste</button></header>
    <label className="lib-search"><Search size={16} aria-hidden="true" /><input type="search" data-agency-writings-search aria-label="Rechercher dans vos anciens CCTP" placeholder="Rechercher dans vos anciens CCTP" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {!data ? !error && <p>Recherche dans vos anciens CCTP…</p> : !data.passages.length ? <p className="lib-empty" data-agency-writings-none>{data.documents ? query ? "Aucun passage ne contient ces mots." : "Aucun texte proche de ce bloc. Essayez une recherche." : "Aucun ancien CCTP importé. Ajoutez-en dans la Bibliothèque, « Documents historiques »."}</p>
      : <ul>{data.passages.map((row, index) => <li key={`${row.documentId}:${index}`} data-agency-writing><small>{sourceText({ title: row.document, article: row.article, page: row.page })}</small>{row.title && <b>{row.title}</b>}<p>{row.text}</p>{row.fixedValues.length > 0 && <p className="lib-hint" data-agency-writing-values>Valeurs propres à cet ancien texte, à vérifier : {row.fixedValues.join(", ")}</p>}
        {open === index && <p className="lib-text is-old" data-agency-writing-context>{row.context}</p>}
        <span className="lib-pair"><button type="button" className="lib-main" data-agency-writing-use onClick={() => onUse(row)}>Reprendre ce texte</button><button type="button" data-agency-writing-source onClick={() => setOpen(open === index ? null : index)}>{open === index ? "Masquer la source" : "Voir la source"}</button></span></li>)}</ul>}
  </section>;
}
