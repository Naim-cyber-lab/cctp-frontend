import { useEffect, useState } from "react";
import { FileSearch, Search } from "lucide-react";
import { getAgencyWritings } from "../api/client";
import { contradictions, technicalChanges } from "../utils/technicalChanges";
import { sourceText } from "./WorkSheet";
import { WorkSourceViewer } from "./WorkSourceViewer";
import "../library.css";
import "../agency-writings.css";

/** LIB-RED : textes des anciens CCTP de l'agence qui remplissent la même fonction que le bloc ouvert. Les deux textes se comparent avant tout remplacement ; rien n'est enregistré ici. */
export function AgencyWritings({ blockId, blockLabel = "", current = "", variables = [], variableLabel = (name) => name, onUse, onClose }) {
  const [query, setQuery] = useState(""), [all, setAll] = useState(false), [data, setData] = useState(null), [error, setError] = useState("");
  const [picked, setPicked] = useState(null), [draft, setDraft] = useState(""), [viewer, setViewer] = useState(null), notice = blockId.startsWith("NOTICE.");
  useEffect(() => {
    let live = true; setData(null);
    const timer = setTimeout(() => getAgencyWritings(blockId, query.trim(), all).then((value) => { if (live) { setData(value); setError(""); } }, (reason) => live && setError(reason.message || "Vos anciens textes n’ont pas pu être lus.")), query ? 300 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [blockId, query, all]);
  const wide = all || Boolean(query.trim()), change = picked && technicalChanges(current, draft), against = picked ? contradictions(current, draft) : [], missing = picked ? variables.filter((name) => !draft.includes(`{${name}}`)) : [];
  return <section className="lib lib-writings" data-agency-writings aria-label="Rédactions de votre agence">
    <header><b>{picked ? "Comparer avant de remplacer" : "Rédactions de votre agence"}</b><button type="button" onClick={onClose}>Fermer la liste</button></header>
    {picked ? <div className="aw-compare" data-agency-writing-compare>
      <div><b>Texte actuel du bloc</b><p className="aw-current" data-agency-writing-current>{current || "Aucun texte."}</p></div>
      <label><b>Texte repris, modifiable</b><small>{sourceText({ title: picked.document, article: picked.article, page: picked.page })}</small><textarea rows={8} data-agency-writing-draft value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
      {missing.length > 0 && <div className="aw-note" data-agency-writing-variables><p>Le bloc utilise des informations du projet. Gardez-les dans le nouveau texte :</p>{missing.map((name) => <button key={name} type="button" onClick={() => setDraft((text) => `${text.trimEnd()} {${name}}`)}>Ajouter « {variableLabel(name)} »</button>)}</div>}
      {(picked.projectDetails || []).length > 0 && <p className="aw-note" data-agency-writing-details>Informations qui semblent propres à l’ancien projet : <b>{picked.projectDetails.join(", ")}</b>. À remplacer ou à retirer.</p>}
      {change.removed.length + change.added.length > 0 && <p className="aw-note" data-agency-writing-technical>Prescriptions différentes, à vérifier.{change.removed.length > 0 && <> Dans le texte actuel seulement : <b>{change.removed.join(", ")}</b>.</>}{change.added.length > 0 && <> Dans l’ancien texte seulement : <b>{change.added.join(", ")}</b>.</>}</p>}
      {against.length > 0 && <p className="aw-note" data-agency-writing-against>Les deux textes semblent se contredire : {against.map(([now, then], index) => <span key={now}>{index > 0 && " ; "}<b>{now}</b> aujourd’hui, <b>{then}</b> dans l’ancien texte</span>)}.</p>}
      <p className="lib-hint">Les conditions du bloc et les réponses du questionnaire ne changent pas.</p>
      <span className="lib-pair"><button type="button" className="lib-main" data-agency-writing-use disabled={!draft.trim()} onClick={() => onUse({ ...picked, text: draft.trim() })}>Remplacer le texte du bloc</button><button type="button" data-agency-writing-back onClick={() => setPicked(null)}>Retour à la liste</button></span>
    </div> : <>
      {blockLabel && <p className="lib-hint" data-agency-writings-block>Bloc concerné : {blockLabel}</p>}
      <label className="lib-search"><Search size={16} aria-hidden="true" /><input type="search" data-agency-writings-search aria-label="Rechercher dans vos anciens CCTP" placeholder="Rechercher dans vos anciens CCTP" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      {!notice && <div className="aw-tabs" role="group" aria-label="Textes affichés"><button type="button" aria-pressed={!wide} data-agency-writings-relevant onClick={() => { setAll(false); setQuery(""); }}>Textes pertinents</button><button type="button" aria-pressed={wide} data-agency-writings-all onClick={() => setAll(true)}>Tous les textes historiques</button></div>}
      {error && <p className="lib-error" role="alert">{error}</p>}
      {!data ? !error && <p>Recherche dans vos anciens CCTP…</p> : !data.passages.length ? <p className="lib-empty" data-agency-writings-none>{!data.documents ? "Aucun ancien CCTP importé. Ajoutez-en dans la Bibliothèque, « Documents historiques »." : query ? "Aucun passage ne contient ces mots." : "Aucun texte historique suffisamment proche de ce bloc rédactionnel."}</p>
        : <ul>{data.passages.map((row, index) => <li key={`${row.documentId}:${index}`} data-agency-writing>
          {(row.sameFunction || row.lot) && <span className="aw-head">{row.sameFunction && <span className="aw-same">Même fonction rédactionnelle</span>}{row.lot && <small>{row.lot}</small>}</span>}
          {row.title && <b>{row.title}</b>}<small>{sourceText({ title: row.document, article: row.article, page: row.page })}</small><p>{row.text}</p>
          {row.why && <small data-agency-writing-why>Correspondance : {row.why}.</small>}
          <span className="lib-pair"><button type="button" className="lib-main" data-agency-writing-preview onClick={() => { setPicked(row); setDraft(row.text); }}>Prévisualiser la reprise</button>{!notice && row.documentId && <button type="button" data-agency-writing-source onClick={() => setViewer(row)}><FileSearch size={15} /> Voir la source</button>}</span></li>)}</ul>}
      {!wide && !notice && data?.passages.length > 0 && <p className="lib-hint">Les textes sans correspondance suffisante sont masqués.</p>}</>}
    {viewer && <WorkSourceViewer source={{ id: viewer.documentId, page: viewer.page, title: viewer.document }} name={viewer.title || viewer.document} text={viewer.text} onClose={() => setViewer(null)} />}
  </section>;
}
