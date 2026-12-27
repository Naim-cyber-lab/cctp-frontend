import { AlertTriangle, Check, Loader2 } from "lucide-react";
import "../import-progress.css";

const LABEL = { sending: "Envoi…", processing: "Lecture en cours…", ready: "Lu", known: "Déjà importé", prices: "Prix ajoutés à votre bibliothèque", failed: "Non lu", refused: "Refusé" };
const DONE = new Set(["ready", "known", "prices"]);

/** Suivi unique des documents importés : avancement, résultat de chacun, relance des seuls documents en échec. */
export function ImportProgress({ rows, busy, onRetry, quiet = false }) {
  if (!rows.length || (quiet && !busy && rows.every((row) => DONE.has(row.status)))) return null;
  const over = rows.filter((row) => !["sending", "processing"].includes(row.status)).length;
  return (
    <section className="ip" data-import-progress aria-label="Suivi des documents importés">
      <div className="ip-head"><b>{busy ? `Lecture de vos documents : ${over} sur ${rows.length}` : "Documents importés"}</b>{busy && !rows.some((row) => row.status === "sending") && <small>Vous pouvez fermer cette page, la lecture continue.</small>}</div>
      <div className="ip-bar" role="progressbar" aria-label="Documents traités" aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={over}><i style={{ width: `${(over / rows.length) * 100}%` }} /></div>
      <ul>{rows.map((row) => <li key={row.key} data-import-row={row.status} className={DONE.has(row.status) ? "is-done" : ["failed", "refused"].includes(row.status) ? "is-failed" : ""}>
        {DONE.has(row.status) ? <Check size={16} aria-hidden="true" /> : ["failed", "refused"].includes(row.status) ? <AlertTriangle size={16} aria-hidden="true" /> : <Loader2 size={16} className="spin" aria-hidden="true" />}
        <span><b>{row.name}</b><small>{row.error || LABEL[row.status]}</small></span>
        {row.status === "failed" && row.id && <button type="button" data-import-retry onClick={() => onRetry(row)}>Réessayer</button>}
      </li>)}</ul>
    </section>
  );
}
