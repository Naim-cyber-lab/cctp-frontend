import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { getHistorySheet, locateInReference, referenceFileUrl, referencePageUrl } from "../api/client";

/** Source d'un élément, à côté de la liste : la page du PDF surlignée, le passage du Word, ou la ligne de la feuille Excel. On peut corriger sans la fermer. */
export function HistorySource({ item, onClose }) {
  const [data, setData] = useState(null), [page, setPage] = useState(null), [loaded, setLoaded] = useState(null), [error, setError] = useState(""), mark = useRef(null);
  const sheet = !item.document.id;
  useEffect(() => {
    let live = true; setData(null); setError(""); setLoaded(null);
    (sheet ? getHistorySheet(item.id) : locateInReference(item.document.id, { text: item.source.excerpt || "", page: item.source.page || null }))
      .then((value) => { if (!live) return; setData(value); setPage(value.page || null); }, (reason) => live && setError(reason.message || "La source n’a pas pu être ouverte."));
    return () => { live = false; };
  }, [item.id, item.document.id, item.source.excerpt, item.source.page, sheet]);
  useEffect(() => { mark.current?.scrollIntoView({ block: "center", inline: "nearest" }); }, [data, page, loaded]);
  const pdf = data?.kind === "pdf", first = data?.lines?.findIndex((line) => line.on);
  const where = !data ? "" : sheet ? `Feuille ${data.sheet || "1"}, ligne ${data.row}` : pdf ? `Page ${page} sur ${data.pageCount}` : "Document Word, sans numéro de page";
  return <aside className="hs" data-history-source-pane aria-label={`Source : ${item.document.name}`}>
    <header><div><b>{item.document.name}</b><small data-history-source-where>{where || (error ? "" : "Ouverture…")}</small></div><button type="button" className="lib-icon" aria-label="Fermer la source" data-history-source-close onClick={onClose}><X size={18} /></button></header>
    {pdf && <div className="lib-pair"><button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft size={15} /> Précédente</button><button type="button" disabled={page >= data.pageCount} onClick={() => setPage(page + 1)}>Suivante <ChevronRight size={15} /></button><a href={`${referenceFileUrl(item.document.id)}#page=${page}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Ouvrir le PDF</a></div>}
    {error && <p className="lib-error" role="alert">{error}</p>}
    {error && item.source.excerpt && <p className="lib-text is-old">{item.source.excerpt}</p>}
    {data && !sheet && !data.found && <p className="lib-hint" data-history-source-note>{data.known ? "La page est la bonne, mais le passage exact n’a pas pu être surligné." : "Ce passage n’a pas été retrouvé à l’identique."} Texte lu : « {item.source.excerpt} »</p>}
    <div className="hs-view">
      {pdf && page && <figure><img key={page} src={referencePageUrl(item.document.id, page)} alt={`Page ${page} de ${item.document.name}`} onLoad={() => setLoaded(page)} onError={() => setError("Cette page n’a pas pu être affichée.")} />{loaded === page && (data.marks?.[page] || []).map(([x, y, w, h], index) => <i key={index} ref={index === 0 ? mark : null} data-history-source-mark style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }} />)}</figure>}
      {data?.lines?.length > 0 && <div className="hs-text">{data.lines.map((line, index) => <p key={index} ref={index === first ? mark : null}>{line.on ? <mark data-history-source-mark>{line.text}</mark> : line.text}</p>)}</div>}
      {sheet && data && <table data-history-sheet><tbody>{data.rows.map((row) => <tr key={row.number} ref={row.number === data.row ? mark : null} className={row.number === data.row ? "is-row" : row.number === data.header ? "is-head" : ""} data-history-sheet-row={row.number === data.row ? "source" : undefined}><th scope="row">{row.number}</th>{row.cells[0] && row.cells.length > 1 && row.cells.slice(1).every((cell) => !cell) ? <td colSpan={row.cells.length}>{row.cells[0]}</td> : row.cells.map((cell, index) => <td key={index} className={row.number === data.row && data.columns.includes(index) ? "is-cell" : ""}>{cell}</td>)}</tr>)}</tbody></table>}
    </div>
  </aside>;
}
