import { forwardRef } from "react";
import { Check, X } from "lucide-react";
import "../writing-preview.css";

const plain = (line) => String(line).replace(/^[-•]\s+/, "");

/** Résultat du test d'un texte dans un projet : conditions, informations du projet, texte actuel et nouveau texte. */
export const WritingTest = forwardRef(function WritingTest({ result, ...rest }, ref) {
  const changes = result.hunks || [];
  return <section ref={ref} className="wt" aria-live="polite" data-writing-test={result.status} {...rest}>
    <p><b>{result.message}</b></p>
    {result.checks?.length > 0 && result.rendered && <ul>{result.checks.map((row) => <li key={row.text} className={row.ok ? "" : "is-off"} data-writing-check={row.ok ? "ok" : "off"}>{row.ok ? <Check size={16} aria-label="Oui" /> : <X size={16} aria-label="Non" />}<span>{row.text}</span></li>)}</ul>}
    {changes.slice(0, 4).map((change, index) => <div key={index} data-writing-change>
      {change.before.length > 0 && <><h5>Texte actuellement utilisé</h5><p>{change.before.map((line, i) => <del key={i}>{plain(line)}</del>)}</p></>}
      <h5 style={{ marginTop: 8 }}>Nouvelle rédaction générée</h5>{change.after.length > 0 ? <p>{change.after.map((line, i) => <ins key={i}>{plain(line)}</ins>)}</p> : <p>Rien n’est écrit à cet endroit.</p>}</div>)}
    {changes.length > 4 && <p>Et {changes.length - 4} autre{changes.length > 5 ? "s" : ""} passage{changes.length > 5 ? "s" : ""}.</p>}
    <small>Test effectué sans enregistrement définitif.</small>
  </section>;
});
