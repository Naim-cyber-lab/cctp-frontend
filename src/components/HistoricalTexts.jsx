import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { getHistoricalTexts, proposeTeamClause } from "../api/client";
import { sourceText } from "./WorkSheet";
import "../library.css";

const PAGE = 30;

/** LIB-UX-07 : passages des anciens documents de l'agence, à consulter et à copier. Rien n'est inséré dans un CCTP depuis cette liste. */
export function HistoricalTexts({ canPropose = false, onOpenHistory }) {
  const [search, setSearch] = useState(""), [family, setFamily] = useState(""), [theme, setTheme] = useState(""), [document, setDocument] = useState("");
  const [data, setData] = useState(null), [error, setError] = useState(""), [open, setOpen] = useState(""), [done, setDone] = useState({ key: "", text: "" }), [busy, setBusy] = useState(false);
  const typed = search.trim();
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => getHistoricalTexts({ q: typed, family, theme, document, limit: PAGE }).then((value) => { if (live) { setData(value); setError(""); } }, (reason) => live && setError(reason.message || "Vos anciens textes n’ont pas pu être lus.")), typed ? 300 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [typed, family, theme, document]);
  const more = () => getHistoricalTexts({ q: typed, family, theme, document, limit: PAGE, offset: data.passages.length }).then((next) => setData((now) => ({ ...now, passages: [...now.passages, ...next.passages] })), (reason) => setError(reason.message));
  const copy = async (row, key) => { try { await navigator.clipboard.writeText(row.text); setDone({ key, text: "Texte copié." }); } catch { setError("La copie est bloquée par votre navigateur : sélectionnez le texte à la main."); } };
  const toClause = async (row, key) => {
    setBusy(true); setError("");
    try { await proposeTeamClause({ label: (row.title || row.text).slice(0, 80), text: row.text, lot_id: "06", tags: ["ancien document"] }); setDone({ key, text: "Ajouté dans « Clauses libres ». Relisez-la avant de l’utiliser." }); }
    catch (reason) { setError(reason.message || "La clause n’a pas pu être créée."); } finally { setBusy(false); }
  };
  if (error && !data) return <p className="lib lib-error" role="alert">{error}</p>;
  if (!data) return <p className="lib">Lecture de vos anciens documents…</p>;
  if (!data.documents.length) return <section className="lib lib-first" data-historical-empty><h2>Aucun ancien document</h2><p>Importez vos anciens CCTP ou notices : leurs textes apparaîtront ici, prêts à être copiés ou repris dans un bloc.</p>{onOpenHistory && <button type="button" className="lib-main" onClick={onOpenHistory}>Importer des documents</button>}</section>;
  const choice = (label, value, set, rows, all) => <select aria-label={label} data-historical-filter={label} value={value} onChange={(event) => set(event.target.value)}><option value="">{all}</option>{rows.map((row) => <option key={row.key || row.id} value={row.key || row.id}>{row.label || row.title}</option>)}</select>;
  const name = (rows, keys) => rows.filter((row) => keys.includes(row.key)).map((row) => row.label);
  return <section className="lib" data-historical-texts>
    <p className="lib-hint">Ces textes viennent de vos anciens documents, mot pour mot. Aucun n’est ajouté automatiquement à un CCTP. Pour en reprendre un dans un bloc, ouvrez le bloc puis « Reprendre une rédaction de mon agence ».</p>
    <div className="lib-filters"><label className="lib-search"><Search size={16} aria-hidden="true" /><input type="search" data-historical-search aria-label="Rechercher dans les textes historiques" placeholder="Rechercher un texte" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      {choice("Ouvrage", family, setFamily, data.families, "Tous les ouvrages")}{choice("Thème", theme, setTheme, data.themes, "Tous les thèmes")}{choice("Document", document, setDocument, data.documents, "Tous les documents")}</div>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <p data-historical-total>{data.total} passage{data.total > 1 ? "s" : ""}</p>
    {!data.passages.length ? <p className="lib-empty">Aucun passage ne correspond à ces filtres.</p> : <div className="lib-cards">{data.passages.map((row, index) => { const key = `${row.documentId}:${index}`; return <article key={key} className="lib-card" data-historical-text>
      <header><div>{row.title && <p><b>{row.title}</b></p>}<small>{[sourceText({ title: row.document, article: row.article, page: row.page }), ...name(data.families, row.families), ...name(data.themes, row.themes)].join(" · ")}</small></div></header>
      <p className="lib-text">{row.text}</p>
      {row.fixedValues.length > 0 && <p className="lib-hint" data-historical-values>Valeurs propres à cet ancien projet, à vérifier : {row.fixedValues.join(", ")}</p>}
      {open === key && <p className="lib-text is-old">{row.context}</p>}
      {done.key === key && <p className="lib-done" role="status" data-historical-done>{done.text}</p>}
      <footer><button type="button" data-historical-copy onClick={() => copy(row, key)}>Copier le texte</button>{canPropose && <button type="button" data-historical-clause disabled={busy} onClick={() => toClause(row, key)}>En faire une clause libre</button>}<button type="button" data-historical-context onClick={() => setOpen(open === key ? "" : key)}>{open === key ? "Masquer l’article" : "Voir l’article entier"}</button></footer></article>; })}</div>}
    {data.passages.length < data.total && <div className="lib-actions"><button type="button" data-historical-more onClick={more}>Voir plus de passages</button></div>}
  </section>;
}
