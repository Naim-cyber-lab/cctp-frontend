import { useState } from "react";
import "./question-differences.css";

/** 1045 — différences entre deux réponses, présentées de la même façon dans le questionnaire et la Faisabilité. `link(module, change)` → { label, go } ou null. */
const NATURE = { ADDED: ["Ajout", "#2f6b4f", "#e8f3ec"], MODIFIED: ["Modification", "#1f5c99", "#e8f0fa"], REMOVED: ["Suppression", "#8a2d2d", "#fbeaea"] };
export const NatureBadge = ({ nature }) => { const [text, color, bg] = NATURE[nature] || [nature, "#5e655c", "#f1f3f0"]; return <span data-q-nature={nature} style={{ fontSize: 11, fontWeight: 600, color, background: bg, borderRadius: 999, padding: "1px 8px", whiteSpace: "nowrap" }}>{text}</span>; };

/** 1045 — un changement réel : signe + mot + couleur, résumé d'abord, texte complet à la demande. */
const SIGN = { ADDED: "+", REMOVED: "−", MODIFIED: "→" };
function Change({ change, module, link }) {
  const [open, setOpen] = useState(false);
  const full = [change.fullBefore, change.fullAfter].filter(Boolean);
  const more = full.length > 0, target = link?.(module, change);
  return <li className="qd-change" data-q-change={change.nature} data-q-change-module={module}>
    <span className="qd-sign" aria-hidden="true">{SIGN[change.nature]}</span>
    <div><div className="qd-line"><NatureBadge nature={change.nature} /><span className={change.nature === "REMOVED" ? "qd-struck" : ""} data-q-change-summary>{change.field ? `${change.title} — ${change.field}` : change.summary}</span></div>
      {change.nature === "MODIFIED" && <p className="qd-delta" data-q-change-delta><small>Avant :</small> <del>{change.before}</del> <small>Après :</small> <ins>{change.after}</ins></p>}
      {(change.where || change.unit) && <small className="muted"><span data-q-cctp-name={module === "cctp" ? "" : undefined}>{module === "cctp" ? change.title : change.where}</span>{module === "cctp" && change.where ? <> · <span data-q-cctp-position>{change.where}</span></> : null}{change.unit ? ` · unité ${change.unit}` : ""}</small>}
      {change.detail && <small className="muted">{change.detail}</small>}
      {more && open && <>{change.fullBefore && <div className="qd-text is-before" data-q-cctp-preview="before"><small>{change.fullAfter ? "Avant" : "Texte retiré"}</small><p>{change.fullBefore}</p></div>}
        {change.fullAfter && <div className="qd-text is-after" data-q-cctp-preview="after"><small>{change.fullBefore ? "Après" : module === "notice" ? "Texte de la notice" : "Texte du CCTP"}</small><p>{change.fullAfter}</p></div>}</>}
      <span className="qd-actions">{more && <button type="button" className="qe-link" data-q-change-detail aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Masquer le détail" : "Voir le détail rédactionnel"}</button>}
        {target && <button type="button" className="qe-link" data-q-change-link={module} data-q-cctp-goto={module === "cctp" ? "" : undefined} onClick={target.go}>{target.label}</button>}</span></div></li>;
}
const LIMIT = 6;
export function Changes({ changes, module, link }) {
  const [all, setAll] = useState(false), shown = all ? changes : changes.slice(0, LIMIT);
  return <><ul className="qd-changes">{shown.map((c, i) => <Change key={`${c.nature}${c.summary}${c.field || ""}${i}`} change={c} module={module} link={link} />)}</ul>
    {changes.length > LIMIT && <button type="button" className="qe-link" data-q-changes-more onClick={() => setAll(!all)}>{all ? "Réduire la liste" : `Voir les ${changes.length - LIMIT} autres`}</button>}</>;
}
export const count = (changes) => ["ADDED", "MODIFIED", "REMOVED"].map((n) => [n, changes.filter((c) => c.nature === n).length]).filter(([, k]) => k)
  .map(([n, k]) => `${k} ${{ ADDED: "ajout", MODIFIED: "modification", REMOVED: "suppression" }[n]}${k > 1 ? "s" : ""}`).join(", ");
