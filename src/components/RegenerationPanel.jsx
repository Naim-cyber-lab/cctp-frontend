import { useState } from "react";
import { X } from "lucide-react";
import { plain } from "../utils/regenerationMerge";

/** NOTICE-DOC-006/007 : après une régénération, ce qui a été protégé et ce qui demande une décision. Un texte modifié à la main n'est jamais écrasé en silence :
 *  quand les données d'un bloc ont changé, le MOE voit « Texte actuel » et « Nouvelle proposition » et choisit : conserver son texte, mettre à jour, ou reprendre la proposition pour la retoucher. */
export function RegenerationPanel({ report, rootRef, onChange, onClose }) {
  const [resolved, setResolved] = useState({});   // id -> "kept" | "updated"
  const [open, setOpen] = useState({});
  const pending = report.conflicts.filter((conflict) => !resolved[conflict.id]);
  const locate = (text) => [...(rootRef.current?.querySelectorAll("h1, h2, h3, h4, h5, h6, p, li, div") || [])].find((node) => !node.querySelector("p, li, div, h1, h2, h3, h4") && plain(node.innerHTML) === plain(text));
  const update = (conflict, edit) => {
    const node = locate(conflict.mine);
    if (node && conflict.proposalHtml) {
      node.outerHTML = conflict.proposalHtml;
      onChange?.();
      if (edit) { const fresh = locate(conflict.proposal); fresh?.scrollIntoView?.({ block: "center" }); fresh?.focus?.(); }
    }
    setResolved((current) => ({ ...current, [conflict.id]: "updated" }));
  };
  const nothingLeft = !pending.length && !report.unplaced.length;
  return <section className="regen-panel" data-regen-panel role="status" aria-live="polite" style={{ border: "1px solid #e0a73a", background: "#fffaf0", borderRadius: 12, padding: "10px 14px", margin: "8px 0", display: "grid", gap: 8 }}>
    <header style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "start" }}>
      <div><b data-regen-title>{nothingLeft ? "Vos modifications manuelles ont été conservées." : "La rédaction a été régénérée : vos modifications manuelles ne sont pas écrasées."}</b>
        <small className="muted" style={{ display: "block" }} data-regen-summary>{report.protectedCount} bloc{report.protectedCount > 1 ? "s" : ""} modifié{report.protectedCount > 1 ? "s" : ""} à la main conservé{report.protectedCount > 1 ? "s" : ""}{pending.length ? ` · ${pending.length} à relire` : ""}</small></div>
      <button type="button" className="secondary" aria-label="Fermer" data-regen-close onClick={onClose}><X size={14} /></button></header>
    {pending.map((conflict) => <article key={conflict.id} data-regen-conflict style={{ borderTop: "1px solid #f0e2c0", paddingTop: 6, display: "grid", gap: 6 }}>
      <b>Les données utilisées pour ce bloc ont changé.</b>
      <span className="muted" style={{ fontSize: 13 }}>Votre texte est conservé : « {conflict.mine.slice(0, 140)}{conflict.mine.length > 140 ? "…" : ""} »</span>
      {open[conflict.id] && <div data-regen-diff style={{ display: "grid", gap: 6, gridTemplateColumns: "1fr 1fr", fontSize: 13 }}>
        <div><small className="muted">Texte actuel (le vôtre)</small><p style={{ margin: "2px 0" }} data-regen-mine>{conflict.mine}</p></div>
        <div><small className="muted">Nouvelle proposition</small><p style={{ margin: "2px 0" }} data-regen-proposal>{conflict.proposal}</p></div></div>}
      <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="secondary" data-regen-diff-toggle onClick={() => setOpen((current) => ({ ...current, [conflict.id]: !current[conflict.id] }))}>{open[conflict.id] ? "Masquer les changements" : "Voir les changements"}</button>
        <button type="button" className="secondary" data-regen-keep onClick={() => setResolved((current) => ({ ...current, [conflict.id]: "kept" }))}>Conserver mon texte</button>
        <button type="button" className="primary" data-regen-update onClick={() => update(conflict, false)}>Mettre à jour</button>
        <button type="button" className="link-button" data-regen-edit onClick={() => update(conflict, true)}>Modifier la nouvelle version</button></span></article>)}
    {report.unplaced.length > 0 && <div data-regen-unplaced style={{ borderTop: "1px solid #f0e2c0", paddingTop: 6, fontSize: 13 }}><b>{report.unplaced.length} ajout{report.unplaced.length > 1 ? "s" : ""} manuel{report.unplaced.length > 1 ? "s" : ""} n’ont pas pu être replacé{report.unplaced.length > 1 ? "s" : ""}</b> (leur paragraphe voisin a changé) :
      <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{report.unplaced.map((text, index) => <li key={index}>{text}</li>)}</ul></div>}
  </section>;
}
