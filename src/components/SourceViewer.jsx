import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch, attachmentFileUrl } from "../api/client";
import "../source-viewer.css";

/** Visualiseur de source commun (ticket 1000) : ouvre le document à la bonne page, localise le passage cité, le surligne et le centre.
 *  Réutilisable partout où une provenance existe (faits extraits, CCTP, Faisabilité, DPGF, assistant) : il ne dépend que de { cctpId, source }.
 *  source = { attachmentId, page, quote, filename? } — jamais de position inventée : sans correspondance, la page citée s'affiche avec une note. */
export function SourceViewer({ cctpId, source, onClose, onPrev, onNext, position, header, children }) {
  const [data, setData] = useState(null), [error, setError] = useState("");
  const markRef = useRef(null), pageRef = useRef(null);
  useEffect(() => {
    let alive = true; setData(null); setError("");
    const query = new URLSearchParams({ attachment_id: String(source.attachmentId), quote: source.quote || "" });
    if (source.page) query.set("page", String(source.page));
    apiFetch(`/cctps/${cctpId}/facts/source?${query}`).then((result) => { if (alive) setData(result); }).catch(() => { if (alive) setError("Impossible d'afficher ce document."); });
    return () => { alive = false; };
  }, [cctpId, source.attachmentId, source.page, source.quote]);
  useEffect(() => { // centre le passage surligné (ou, à défaut, la page citée) sans action de l'utilisateur
    const target = markRef.current || pageRef.current;
    if (target) target.scrollIntoView({ block: markRef.current ? "center" : "start", behavior: "auto" });
  }, [data]);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") onClose(); else if (event.key === "ArrowRight" && onNext && !/INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) onNext(); else if (event.key === "ArrowLeft" && onPrev && !/INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) onPrev(); };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onNext, onPrev]);

  const name = data?.document?.filename || source.filename || "Document";
  const originalUrl = `${attachmentFileUrl(cctpId, source.attachmentId)}${(data?.document?.kind || "") === "pdf" && (data?.page || source.page) ? `#page=${data?.page || source.page}` : ""}`;
  const body = (page) => {
    if (!data?.match || data.match.page !== page.page) return page.text;
    const { start, end } = data.match;
    return <>{page.text.slice(0, start)}<mark ref={markRef} className="sv-mark" data-source-highlight>{page.text.slice(start, end)}</mark><span className="sv-beacon" aria-hidden="true">◀ Source utilisée par Calepin</span>{page.text.slice(end)}</>;
  };

  return <div className="sv" role="dialog" aria-modal="true" aria-label={`Source : ${name}`} data-source-viewer>
    <header className="sv-top">
      <button type="button" className="sv-back" onClick={onClose}><ArrowLeft size={16} /> Retour aux informations</button>
      <div className="sv-title"><b>{name}</b><span>{!data ? "Chargement…" : !data.page ? "Page non connue" : `Page ${data.page}${data.document?.page_count ? ` sur ${data.document.page_count}` : ""}${data.printed && data.printed !== data.page ? ` (numéro imprimé : ${data.printed})` : ""}`}</span></div>
      {position && <span className="sv-pos">{position}</span>}
      {onPrev && <button type="button" className="sv-nav" onClick={onPrev} aria-label="Fait précédent"><ChevronLeft size={16} /> Précédent</button>}
      {onNext && <button type="button" className="sv-nav" onClick={onNext} aria-label="Fait suivant">Suivant <ChevronRight size={16} /></button>}
      <a className="sv-original" href={originalUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Ouvrir l’original</a>
      <button type="button" className="sv-close" onClick={onClose} aria-label="Fermer"><X size={18} /></button>
    </header>
    <div className="sv-main">
      <div className="sv-doc">
        {error && <p className="sv-note is-error" role="alert">{error}</p>}
        {data?.note && <p className="sv-note" data-source-note>{data.note}</p>}
        {data && !data.pages.length && !data.note && <p className="sv-note">Aucun texte à afficher.</p>}
        {data?.pages.map((page) => <section key={page.page} ref={page.page === data.page ? pageRef : null} className={`sv-page${page.page === data.page ? " is-current" : ""}`}>
          <h4>{page.unpaged ? "Texte du document" : `Page ${page.page}`}</h4><pre>{body(page)}</pre></section>)}
      </div>
      <aside className="sv-side">{header}{children}</aside>
    </div>
  </div>;
}
