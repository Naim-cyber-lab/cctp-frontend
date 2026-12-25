import { FileSearch } from "lucide-react";

export const isUnknownWork = (id) => ["", "UNKNOWN", "UNKNOWN_SCOPE", "OUVRAGE", "NONE"].includes(String(id ?? "").trim().toUpperCase());

// 1046 §12 — accès à la source : un vrai bouton, puis le document, la page exacte, l'article et un court extrait. Une page inconnue est annoncée, jamais remplacée par « page 1 ».
const short = (text, max = 110) => { const t = String(text || "").replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t; };

export function SourceRef({ source, names, article, onOpen, compact = false, ...marks }) {
  const id = source?.document_id || source?.documentId;
  if (!id) return null;
  const known = String(article || "").split("§")[0] || null;
  return <div className={`di-ref${compact ? " is-compact" : ""}`} data-source-ref>
    <button type="button" className="di-source" onClick={onOpen} {...marks}><FileSearch size={15} aria-hidden="true" />Voir la source</button>
    <span className="di-ref-where"><b data-source-page>{source.page ? `Page ${source.page}` : "Page non indiquée"}</b>{known && <> · article {known}</>} · <span data-source-doc>{names[String(id)] || "Document"}</span></span>
    {!compact && source.excerpt && <q data-source-excerpt>{short(source.excerpt)}</q>}
  </div>;
}
