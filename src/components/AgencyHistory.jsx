import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, FolderOpen, Search, Trash2, Upload } from "lucide-react";
import { deleteReferenceCctp, getAgencyHistory } from "../api/client";
import { droppedFiles, useReferenceImport } from "../hooks/useReferenceImport";
import { ImportProgress } from "./ImportProgress";
import "../library.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const STATUS = { ready: "Analysé", processing: "Lecture en cours", failed: "Non lu" };
const PAGE = 20;

/** LIB-UX-01 et 15 : on importe ici et on suit l'analyse ; chaque élément trouvé se vérifie dans son module. */
export function AgencyHistory({ onOpenWorks, onOpenPrices, onCheckPrices, onOpenSection }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [query, setQuery] = useState(""), [busy, setBusy] = useState(false), [report, setReport] = useState(""), [limit, setLimit] = useState(PAGE), [dragging, setDragging] = useState(false);
  const files = useRef(null), folder = useRef(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => getAgencyHistory().then((value) => { if (alive.current) setData(value); return value; }, (reason) => { if (alive.current) setError(reason.message || "Vos documents n’ont pas pu être chargés."); }), []);
  useEffect(() => { load(); }, [load]);
  const { rows, busy: importing, add, retry } = useReferenceImport({ onReady: load, onSettled: load });
  const send = async (selected) => { if (!selected.length) return; setError(""); const message = await add(selected); if (message && alive.current) setError(message); };
  const remove = async (item) => {
    if (!window.confirm(`Supprimer définitivement « ${item.name} » ?\nLes ouvrages déjà validés restent dans votre bibliothèque, mais le document ne pourra plus être rouvert.`)) return;
    setBusy(true); setError(""); setReport("");
    try { await deleteReferenceCctp(item.id); await load(); if (alive.current) setReport(`« ${item.name} » est supprimé.`); } catch (reason) { if (alive.current) setError(reason.message || "L’action n’a pas abouti."); } finally { if (alive.current) setBusy(false); }
  };
  const drop = { onDragOver: (event) => { if ([...event.dataTransfer.types].includes("Files")) { event.preventDefault(); setDragging(true); } }, onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }, onDrop: (event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); setDragging(false); droppedFiles(event.dataTransfer).then(send); } };
  const importer = <div className="lib-actions"><button type="button" className="lib-main" data-history-import onClick={() => files.current.click()}><Upload size={16} /> Importer des documents</button><button type="button" onClick={() => folder.current.click()}><FolderOpen size={16} /> Importer un dossier</button></div>;
  if (!data) return <section className="lib" data-agency-history>{error ? <><p className="lib-error" role="alert">{error}</p><button type="button" onClick={() => { setError(""); load(); }}>Réessayer</button></> : <p>Chargement de vos documents…</p>}</section>;
  const empty = !data.documents.length && !rows.length, documents = data.documents.filter((item) => fold(query).split(/\s+/).filter(Boolean).every((word) => fold(item.name).includes(word))), { toCheck, models, prices, pricesToCheck } = data.totals;
  const results = [
    ["cctp", "CCTP", toCheck, plural(toCheck, "ouvrage"), models > 0 ? `${plural(models, "ouvrage validé", "ouvrages validés")} dans Mes ouvrages` : "Mes ouvrages", () => onOpenWorks({ tab: toCheck ? "check" : "all" })],
    ["dpgf", "DPGF", pricesToCheck, `${pricesToCheck} prix`, prices > 0 ? `${prices} prix ${prices > 1 ? "enregistrés" : "enregistré"} dans Prix et références` : "Prix et références", () => onCheckPrices(pricesToCheck ? true : undefined)],
    ["faisabilite", "Faisabilité", 0, "", "Vos ratios et vos points de vigilance", () => onOpenSection("feasprices")],
    ["planning", "Planning", 0, "", "Vos activités et vos durées", () => onOpenSection("tasks")],
  ];
  return <section className={`lib ${dragging ? "is-dragging" : ""}`} data-agency-history {...drop}>
    <input ref={files} hidden multiple type="file" accept=".pdf,.docx,.xlsx,.xlsm,.csv" data-history-files onChange={(event) => { send([...event.target.files]); event.target.value = ""; }} /><input ref={folder} hidden multiple type="file" webkitdirectory="" onChange={(event) => { send([...event.target.files]); event.target.value = ""; }} />
    <header className="lib-sheet-head"><div><h2>Documents historiques</h2><p>Importez vos anciens CCTP et vos bordereaux de prix. Ce que Calepin y trouve se vérifie ensuite dans chaque module.</p></div>{!empty && importer}</header>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <div aria-live="polite">{report && <p className="lib-done" data-history-report>{report}</p>}</div>
    {rows.length > 0 && <ImportProgress rows={rows} busy={importing} onRetry={retry} quiet />}
    {empty ? <div className="lib-first" data-history-empty><h3>Retrouvez votre savoir-faire dans Calepin</h3><p>Déposez ici vos anciens CCTP (PDF ou Word) et vos prix (Excel ou CSV). Vous vérifiez chaque ouvrage et chaque prix avant qu’il serve de référence.</p>{importer}</div> : <>
      <h3>Résultats de l’analyse</h3>
      <ul className="lib-rows" data-history-results>{results.map(([key, label, count, what, detail, open]) => <li key={key}><button type="button" data-history-result={key} data-count={count} onClick={open}><span><b>{label}</b><small>{detail}</small></span><strong>{count ? `${what} à vérifier` : "Rien à vérifier"}</strong>{count > 0 && <em className="lib-status is-warn">À vérifier</em>}<ChevronRight size={18} aria-hidden="true" /></button></li>)}</ul>
      <p className="lib-hint">Calepin lit aujourd’hui les ouvrages des CCTP et les prix des bordereaux. Les ratios et les durées ne sont pas encore lus dans vos documents.</p>
      <h3>Documents importés ({data.documents.length})</h3>
      {data.documents.length > 5 && <div className="lib-filters"><label className="lib-search"><Search size={16} aria-hidden="true" /><input type="search" data-history-search aria-label="Rechercher un document" placeholder="Rechercher un document" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} /></label></div>}
      <ul className="lib-list" data-history-documents>{documents.slice(0, limit).map((item) => <li key={item.id} data-history-document={item.kind}><div><b>{item.name}</b><p>{item.kind === "PRICES" ? ["Prix", item.prices > 0 && `${item.prices} enregistré${item.prices > 1 ? "s" : ""}`, item.toCheck > 0 && `${item.toCheck} à vérifier`].filter(Boolean).join(", ") : item.status === "ready" ? `CCTP, ${item.works ? plural(item.works, "ouvrage reconnu", "ouvrages reconnus") : "aucun ouvrage de plâtrerie reconnu"}` : item.error || "CCTP"}, importé le {day(item.importedAt)}</p></div><span className={`lib-status ${item.status === "ready" ? "is-ok" : item.status === "failed" ? "is-bad" : ""}`}>{STATUS[item.status] || item.status}</span>
        <span className="lib-pair">{item.kind === "PRICES" ? <>{item.toCheck > 0 && <button type="button" data-history-prices-check onClick={() => onCheckPrices(item.name)}>Vérifier ({item.toCheck})</button>}{item.prices > 0 && <button type="button" onClick={() => onOpenPrices(item.name)}>Voir les prix</button>}</> : <>{item.toCheck > 0 ? <button type="button" data-history-open-check onClick={() => onOpenWorks({ tab: "check", doc: item.id })}>Vérifier ({item.toCheck})</button> : item.saved > 0 && <button type="button" data-history-open-works onClick={() => onOpenWorks({ tab: "all", doc: item.id })}>Voir les ouvrages</button>}{item.mine && <button type="button" className="lib-icon" aria-label={`Supprimer ${item.name}`} title="Supprimer" disabled={busy} onClick={() => remove(item)}><Trash2 size={16} /></button>}</>}</span></li>)}{!documents.length && <li className="lib-empty">{data.documents.length ? "Aucun document ne correspond." : "La lecture est en cours."}</li>}</ul>
      {documents.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite</button>}
    </>}
  </section>;
}
