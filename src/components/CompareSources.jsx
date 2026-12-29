import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

const AROUND = 260;
/** ING-UX-04 — passages d'origine côte à côte, avec le texte qui les entoure. */
function Passage({ cctpId, source, title, value }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let live = true; setState(null);
    const query = new URLSearchParams({ attachment_id: String(source.attachmentId), quote: source.quote || "" });
    if (source.page) query.set("page", String(source.page));
    apiFetch(`/cctps/${cctpId}/facts/source?${query}`).then((d) => live && setState(d)).catch(() => live && setState({ failed: true }));
    return () => { live = false; };
  }, [cctpId, source.attachmentId, source.page, source.quote]);
  const page = state?.match && state.pages.find((p) => p.page === state.match.page), m = state?.match;
  return <article className="cmp-item" data-compare-source><small>{title}</small><b>{value}</b>
    <span className="di-muted">{[source.filename || "Document", state?.sheet ? `feuille « ${state.sheet} »` : (state?.page || source.page) && `page ${state?.page || source.page}`].filter(Boolean).join(" · ")}</span>
    {!state ? <p className="di-muted">Chargement du passage…</p>
      : page ? <p className="cmp-text">{m.start > AROUND ? "…" : ""}{page.text.slice(Math.max(0, m.start - AROUND), m.start)}<mark>{page.text.slice(m.start, m.end)}</mark>{page.text.slice(m.end, m.end + AROUND)}{page.text.length > m.end + AROUND ? "…" : ""}</p>
      : <><p className="di-warn">{state.failed ? "Le document ne peut pas être affiché." : "Le passage exact n’a pas été retrouvé dans le document."}</p>{source.quote && <p className="cmp-text">{source.quote}</p>}</>}</article>;
}

export function CompareSources({ cctpId, items }) {
  return <div className="cmp" data-compare-sources>{items.map((item) => <Passage key={item.key} cctpId={cctpId} {...item} />)}</div>;
}
