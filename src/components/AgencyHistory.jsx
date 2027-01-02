import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, FolderOpen, RotateCw, Search, Trash2, Upload } from "lucide-react";
import { deleteReferenceCctp, getAgencyHistory, setHistoryProject, setHistoryType } from "../api/client";
import { droppedFiles, useReferenceImport } from "../hooks/useReferenceImport";
import { HistoryDocumentCheck, KINDS } from "./HistoryCheck";
import { ImportProgress } from "./ImportProgress";
import "../library.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const STATUS = { ready: ["Analysé", "is-ok"], processing: ["En cours", "is-new"], partial: ["Analyse partielle", "is-warn"], unsupported: ["Type non pris en charge", "is-warn"], failed: ["Échec", "is-bad"] };
/** Ce que Calepin a trouvé dans un document, en une phrase. */
const summary = (item) => [item.works > 0 && plural(item.works, "ouvrage"), ...Object.keys(KINDS).filter((kind) => kind !== "CONTEXT" && item.items?.[kind]).map((kind) => { const state = item.items[kind], n = state.toCheck + state.valid + state.rejected; return n > 0 && `${n} ${KINDS[kind][n > 1 ? 2 : 1]}`; })].filter(Boolean).join(", ");
const PAGE = 20;

/** Ancien projet, facultatif : un repère pour retrouver d'où vient un élément. */
function OldProject({ item, onSaved, onError }) {
  const [name, setName] = useState(item.oldProject || "");
  const save = () => { if (name.trim() !== (item.oldProject || "")) setHistoryProject(item.id, name).then(onSaved, (reason) => onError(reason.message || "Le nom du projet n’a pas été enregistré.")); };
  return <label className="history-project">Ancien projet <input type="text" data-history-project maxLength={160} placeholder="Facultatif" value={name} onChange={(event) => setName(event.target.value)} onBlur={save} onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()} /></label>;
}

/** LIB-UX-01 et 15 : on importe ici et on suit l'analyse ; chaque élément trouvé se vérifie dans son module. */
export function AgencyHistory({ onOpenWorks, onOpenPrices, onOpenSection }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [query, setQuery] = useState(""), [busy, setBusy] = useState(false), [report, setReport] = useState(""), [limit, setLimit] = useState(PAGE), [dragging, setDragging] = useState(false), [check, setCheck] = useState(null);
  const files = useRef(null), folder = useRef(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(() => getAgencyHistory().then((value) => { if (alive.current) setData(value); return value; }, (reason) => { if (alive.current) setError(reason.message || "Vos documents n’ont pas pu être chargés."); }), []);
  useEffect(() => { load(); }, [load]);
  const reading = Boolean(data?.documents.some((item) => item.status === "processing"));
  useEffect(() => { if (!reading) return undefined; const timer = setInterval(load, 2500); return () => clearInterval(timer); }, [reading, load]);
  const analyse = async (item, type) => { setBusy(true); setError(""); setReport(""); try { await setHistoryType(item.id, type); await load(); if (alive.current) setReport(`« ${item.name} » est relu. Vos décisions déjà prises sont gardées.`); } catch (reason) { if (alive.current) setError(reason.message || "L’analyse n’a pas pu être relancée."); } finally { if (alive.current) setBusy(false); } };
  const { rows, busy: importing, add, retry } = useReferenceImport({ onReady: load, onSettled: load });
  const send = async (selected) => { if (!selected.length) return; setError(""); const message = await add(selected); if (message && alive.current) setError(message); };
  const remove = async (item) => {
    if (!window.confirm(`Supprimer définitivement « ${item.name} » ?\nCe que vous avez validé (ouvrages, prix, textes, durées) reste dans votre bibliothèque, mais sa source ne pourra plus être rouverte. Les éléments encore à vérifier de ce document disparaissent.`)) return;
    setBusy(true); setError(""); setReport("");
    try { await deleteReferenceCctp(item.id); await load(); if (alive.current) setReport(`« ${item.name} » est supprimé.`); } catch (reason) { if (alive.current) setError(reason.message || "L’action n’a pas abouti."); } finally { if (alive.current) setBusy(false); }
  };
  const drop = { onDragOver: (event) => { if ([...event.dataTransfer.types].includes("Files")) { event.preventDefault(); setDragging(true); } }, onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }, onDrop: (event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); setDragging(false); droppedFiles(event.dataTransfer).then(send); } };
  const importer = <div className="lib-actions"><button type="button" className="lib-main" data-history-import onClick={() => files.current.click()}><Upload size={16} /> Importer des documents</button><button type="button" onClick={() => folder.current.click()}><FolderOpen size={16} /> Importer un dossier</button></div>;
  if (!data) return <section className="lib" data-agency-history>{error ? <><p className="lib-error" role="alert">{error}</p><button type="button" onClick={() => { setError(""); load(); }}>Réessayer</button></> : <p>Chargement de vos documents…</p>}</section>;
  const empty = !data.documents.length && !rows.length, documents = data.documents.filter((item) => fold(query).split(/\s+/).filter(Boolean).every((word) => fold(item.name).includes(word))), { toCheck, models, prices, pricesToCheck, feasibility, durationsToCheck } = data.totals;
  const feas = Object.values(feasibility).reduce((sum, n) => sum + n, 0), firstFeas = Object.keys(feasibility).find((key) => feasibility[key]) || "feasprices";
  const results = [
    ["cctp", "CCTP", toCheck, plural(toCheck, "ouvrage"), models > 0 ? `${plural(models, "ouvrage validé", "ouvrages validés")} dans Mes ouvrages` : "Mes ouvrages", () => onOpenWorks({ tab: toCheck ? "check" : "all" })],
    ["dpgf", "DPGF", pricesToCheck, `${pricesToCheck} prix`, prices > 0 ? `${prices} prix ${prices > 1 ? "enregistrés" : "enregistré"} dans Prix et prestations` : "Prix et prestations", () => onOpenSection("prices", pricesToCheck ? true : undefined)],
    ["faisabilite", "Faisabilité", feas, plural(feas, "élément"), feas ? [["feasprices", "Ratios d’estimation"], ["feaspoints", "Points de vigilance"], ["feasnotice", "Notice"], ["feasframing", "Cadrage"], ["feasrules", "Règles métier"]].filter(([key]) => feasibility[key]).map(([key, label]) => `${label} (${feasibility[key]})`).join(", ") : "Estimation, points de vigilance, textes et méthodes", () => onOpenSection(firstFeas, feas ? true : undefined)],
    ["planning", "Planning", durationsToCheck, plural(durationsToCheck, "durée"), "Activités et durées", () => onOpenSection("tasks", durationsToCheck ? true : undefined)],
  ];
  return <section className={`lib ${dragging ? "is-dragging" : ""}`} data-agency-history {...drop}>
    <input ref={files} hidden multiple type="file" accept=".pdf,.docx,.xlsx,.xlsm,.csv" data-history-files onChange={(event) => { send([...event.target.files]); event.target.value = ""; }} /><input ref={folder} hidden multiple type="file" webkitdirectory="" onChange={(event) => { send([...event.target.files]); event.target.value = ""; }} />
    <header className="lib-sheet-head"><div><h2>Documents historiques</h2><p>Importez vos anciens CCTP, études de faisabilité, notices, estimations, plannings et bordereaux de prix. Ce que Calepin y trouve se vérifie ensuite dans chaque module.</p></div>{!empty && importer}</header>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <div aria-live="polite">{report && <p className="lib-done" data-history-report>{report}</p>}</div>
    {rows.length > 0 && <ImportProgress rows={rows} busy={importing} onRetry={retry} quiet />}
    {empty ? <div className="lib-first" data-history-empty><h3>Retrouvez votre savoir-faire dans Calepin</h3><p>Déposez ici vos anciens CCTP et études (PDF ou Word) et vos prix (Excel ou CSV). Vous vérifiez chaque élément avant qu’il serve de référence.</p>{importer}</div> : <>
      <h3>Résultats de l’analyse</h3>
      <ul className="lib-rows" data-history-results>{results.map(([key, label, count, what, detail, open]) => <li key={key}><button type="button" data-history-result={key} data-count={count} onClick={open}><span><b>{label}</b><small>{detail}</small></span><strong>{count ? `${what} à vérifier` : "Rien à vérifier"}</strong>{count > 0 && <em className="lib-status is-warn">À vérifier</em>}<ChevronRight size={18} aria-hidden="true" /></button></li>)}</ul>
      <h3>Documents importés ({data.documents.length})</h3>
      {data.documents.length > 5 && <div className="lib-filters"><label className="lib-search"><Search size={16} aria-hidden="true" /><input type="search" data-history-search aria-label="Rechercher un document" placeholder="Rechercher un document" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} /></label></div>}
      <ul className="lib-list history-docs" data-history-documents>{documents.slice(0, limit).map((item) => { const [label, tone] = STATUS[item.status] || [item.status, ""], files = item.kind === "PRICES", still = item.status === "processing", items = item.itemsToCheck || 0, some = Object.keys(item.items || {}).length > 0; return <li key={item.id} data-history-document={item.kind} data-type={item.type} data-status={item.status}><div><b>{item.name}</b>
          <p>{files ? ["Prix", item.prices > 0 && `${item.prices} enregistré${item.prices > 1 ? "s" : ""}`, item.toCheck > 0 && `${item.toCheck} à vérifier`, item.rejected > 0 && `${item.rejected} rejeté${item.rejected > 1 ? "s" : ""}`].filter(Boolean).join(", ") : still ? "Analyse en cours" : item.error || summary(item) || "Rien à reprendre pour l’instant"}, importé le {day(item.importedAt)}</p>
          {item.missing?.length > 0 && <p data-history-missing>Rien trouvé pour : {item.missing.join(", ")}.</p>}{item.status === "unsupported" && <p>{item.type === "OTHER" ? "Choisissez le type du document pour l’analyser." : "Calepin ne sait pas encore lire les plans."}</p>}
          {!files && item.mine && !still && !(item.status === "failed" && !item.type) && <span className="lib-type"><label>Type <select data-history-type value={item.type} disabled={busy} onChange={(event) => analyse(item, event.target.value)}>{data.types.map((one) => <option key={one.key} value={one.key}>{one.label}</option>)}</select></label>{!item.typeSure && <small>À confirmer</small>}{item.status !== "failed" && <OldProject item={item} onSaved={load} onError={setError} />}<button type="button" className="lib-icon" data-history-again aria-label={`Relancer l’analyse de ${item.name}`} title="Relancer l’analyse" disabled={busy} onClick={() => analyse(item, item.type)}><RotateCw size={15} /></button></span>}</div>
        <span className="history-state"><span className={`lib-status ${tone}`}>{label}</span></span>
        <span className="history-main">{files ? <>{item.toCheck > 0 && <button type="button" data-history-prices-check onClick={() => setCheck(item)}>Vérifier ({item.toCheck})</button>}{item.prices > 0 && <button type="button" onClick={() => onOpenPrices(item.name)}>Voir les prix</button>}</> : <>
          {some && <button type="button" data-history-check onClick={() => setCheck(item)}>{items > 0 ? `Vérifier (${items})` : "Voir le détail"}</button>}
          {item.toCheck > 0 ? <button type="button" data-history-open-check onClick={() => onOpenWorks({ tab: "check", doc: item.id })}>{some ? "Ouvrages" : "Vérifier"} ({item.toCheck})</button> : item.saved > 0 && <button type="button" data-history-open-works onClick={() => onOpenWorks({ tab: "all", doc: item.id })}>Voir les ouvrages</button>}</>}</span>
        <span className="history-side">{!files && item.mine && <button type="button" className="lib-icon" aria-label={`Supprimer ${item.name}`} title="Supprimer" disabled={busy} onClick={() => remove(item)}><Trash2 size={16} /></button>}</span></li>; })}{!documents.length && <li className="lib-empty">{data.documents.length ? "Aucun document ne correspond." : "La lecture est en cours."}</li>}</ul>
      {documents.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite</button>}
    </>}
    {check && <HistoryDocumentCheck id={check.id} name={check.name} onClose={() => { setCheck(null); load(); }} onChanged={load} />}
  </section>;
}
