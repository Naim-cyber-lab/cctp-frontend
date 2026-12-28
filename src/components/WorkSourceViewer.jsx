import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";
import { locateInReference, referenceFileUrl, referencePageUrl } from "../api/client";
import "../source-viewer.css";
import "../work-fidelity.css";

/** LIB-UX-13 : document d'origine d'un ouvrage. PDF : la vraie page, l'article surligné. Word : le texte du document autour de l'article.
 *  `facts` : caractéristiques lues, avec leur preuve ; un clic montre la phrase d'où vient chacune. */
export function WorkSourceViewer({ source, name, text, facts = [], onClose }) {
  const [target, setTarget] = useState({ text, page: source.page, key: "" }), [data, setData] = useState(null), [page, setPage] = useState(null), [error, setError] = useState(""), [loaded, setLoaded] = useState(null);
  const box = useRef(null), mark = useRef(null);
  useEffect(() => {
    let live = true; setError("");
    locateInReference(source.id, { text: target.text || "", page: target.page || null }).then((value) => { if (!live) return; setData(value); setPage(value.page); }, (reason) => live && setError(reason.message || "Le document n’a pas pu être ouvert."));
    return () => { live = false; };
  }, [source.id, target]);
  useEffect(() => { mark.current?.scrollIntoView({ block: "center" }); }, [data, page, loaded]);
  useEffect(() => {
    const before = document.activeElement;
    box.current?.focus();
    return () => before?.focus?.();
  }, []);
  const total = data?.pageCount || 0, pdf = data?.kind === "pdf", marks = data?.marks?.[page] || [], ready = loaded === page;
  const turn = (step) => { const next = page + step; if (pdf && next >= 1 && next <= total) setPage(next) };
  const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } else if (event.key === "ArrowRight") turn(1); else if (event.key === "ArrowLeft") turn(-1); };
  const title = data?.document?.filename || source.title || "Document";
  const first = data?.lines?.findIndex((line) => line.on);
  return createPortal(<div ref={box} tabIndex={-1} className="sv ws" role="dialog" aria-modal="true" aria-label={`Source : ${title}`} data-work-source onKeyDown={onKey}>
    <header className="sv-top">
      <button type="button" className="sv-back" data-work-source-close onClick={onClose}><ArrowLeft size={16} /> Retour à l’ouvrage</button>
      <div className="sv-title"><b>{title}</b><span data-work-source-page>{!data ? error ? "" : "Ouverture…" : pdf ? `Page ${page} sur ${total}` : "Document Word, sans numéro de page"}</span></div>
      {pdf && <><button type="button" className="sv-nav" data-work-source-prev disabled={page <= 1} onClick={() => turn(-1)}><ChevronLeft size={16} /> Page précédente</button><button type="button" className="sv-nav" data-work-source-next disabled={page >= total} onClick={() => turn(1)}>Page suivante <ChevronRight size={16} /></button></>}
      {data && <a className="sv-original" href={`${referenceFileUrl(source.id)}${pdf ? `#page=${page}` : ""}`} target="_blank" rel="noreferrer"><ExternalLink size={14} /> {pdf ? "Ouvrir le PDF" : "Télécharger le Word"}</a>}
      <button type="button" className="sv-close" onClick={onClose} aria-label="Fermer"><X size={18} /></button>
    </header>
    <div className="sv-main">
      <div className="sv-doc">
        {error && <><p className="sv-note is-error" role="alert">{error}</p>{text && <section className="sv-page"><h4>Texte gardé avec l’ouvrage</h4><pre>{text}</pre></section>}</>}
        {data && !data.found && <p className="sv-note" data-work-source-note>Ce passage n’a pas été retrouvé à l’identique dans le document. {pdf ? data.known ? "La page indiquée est affichée, sans surlignage." : "Le document s’ouvre à sa première page." : "Téléchargez le Word pour vérifier."}</p>}
        {pdf && page && <figure className="ws-page"><img key={page} src={referencePageUrl(source.id, page)} alt={`Page ${page} de ${title}`} data-work-source-image onLoad={() => setLoaded(page)} onError={() => setError("Cette page n’a pas pu être affichée.")} />{ready && marks.map(([x, y, w, h], index) => <i key={index} ref={index === 0 ? mark : null} data-work-source-mark style={{ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` }} />)}{!ready && <figcaption>Affichage de la page…</figcaption>}</figure>}
        {data?.lines?.length > 0 && <section className="sv-page is-current" data-work-source-text>{data.lines.map((line, index) => <p key={index} ref={index === first ? mark : null}>{line.on ? <mark className="sv-mark" data-work-source-mark>{line.text}</mark> : line.text}</p>)}</section>}
      </div>
      <aside className="sv-side"><h3>Ouvrage</h3><button type="button" className="ws-fact" aria-pressed={!target.key} data-work-source-article onClick={() => setTarget({ text, page: source.page, key: "" })}><b>{name}</b><span>{source.article ? `Article ${source.article}` : "Article complet"}</span></button>
        {facts.length > 0 && <><h3>Caractéristiques lues</h3>{facts.map((fact) => <button key={fact.id} type="button" className="ws-fact" aria-pressed={target.key === fact.id} data-work-source-fact={fact.id} onClick={() => setTarget({ text: fact.proof.excerpt, page: fact.proof.page, key: fact.id })}><span>{fact.label}</span><b>{fact.text}</b></button>)}</>}</aside>
    </div></div>, document.body);
}
