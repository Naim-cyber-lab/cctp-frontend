import { FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { apiFetch, listAttachments } from "../api/client";
import { SourceViewer } from "./SourceViewer";

/** 1058 : origine documentaire réelle d'une réponse (champ de Faisabilité / Informations générales), lue dans les informations validées du projet.
 *  Rien n'est affiché si aucune information validée n'alimente ce champ : une réponse saisie à la main n'est jamais attribuée à un document. */
export function DocumentOrigin({ projectId, fieldKey, current }) {
  const [origin, setOrigin] = useState(null), [open, setOpen] = useState(false);
  useEffect(() => {
    if (!projectId || !fieldKey) return undefined;
    let live = true;
    Promise.all([apiFetch(`/cctps/${projectId}/facts`), listAttachments(projectId).catch(() => [])]).then(([data, docs]) => {
      if (!live) return;
      const fact = (data?.facts || []).find((f) => f.review?.application?.code === "APPLIED" && (f.review.fields || []).some((x) => x.feasibilityKey === fieldKey));
      const source = fact?.sources?.find((s) => s.document_id);
      if (!fact || !source) return setOrigin(null);
      const doc = (Array.isArray(docs) ? docs : docs?.attachments || docs?.items || []).find((d) => String(d.id) === String(source.document_id));
      setOrigin({ fact, source, filename: doc?.filename || source.filename || "Document du projet", inferred: fact.extraction_mode === "INFERRED" || fact.status === "INFERRED" || fact.derived === true });
    }).catch(() => live && setOrigin(null));
    return () => { live = false; };
  }, [projectId, fieldKey]);
  if (!origin) return null;
  const { fact, source, filename, inferred } = origin;
  const docValue = fact.value_label ?? fact.value;
  const edited = current !== undefined && current !== null && current !== "" && docValue != null && String(docValue) !== "" && !String(docValue).toLowerCase().includes(String(current).toLowerCase()) && !String(current).toLowerCase().includes(String(docValue).toLowerCase());
  return <div className="doc-origin" data-doc-origin={fact.fact_id}>
    <small className="qd-kicker">{edited ? "Modifiée manuellement" : "Origine documentaire"}</small>
    {edited && <span data-doc-origin-initial>Valeur documentaire initiale : <b>{String(docValue)}</b></span>}
    <span><FileText size={14} aria-hidden="true" /> {filename}{source.page ? ` · page ${source.page}` : ""}</span>
    <small className="muted">{inferred ? "Déduit d’un document" : "Issu d’un document"} · information validée par l’utilisateur</small>
    <button type="button" className="qe-link" data-doc-origin-open onClick={() => setOpen(true)}>{edited ? "Voir la source initiale" : "Voir le passage source"} →</button>
    {open && <SourceViewer cctpId={projectId} source={{ attachmentId: source.document_id, page: source.page || null, quote: source.excerpt || "", filename }} info={{ label: fact.label || "Information lue", value: String(docValue ?? ""), reading: inferred ? "Déduite du document" : "Lue dans le document", article: String(fact.context?.article || "").split("§")[0] || null, destination: (fact.review?.fields || []).filter((x) => x.feasibilityKey === fieldKey).map((x) => [x.module, x.label].filter(Boolean).join(" → "))[0] }} onClose={() => setOpen(false)} />}
  </div>;
}
