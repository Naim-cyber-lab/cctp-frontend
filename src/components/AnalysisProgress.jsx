import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import "../analysis-progress.css";

// 1011 : progression de l'analyse d'un document, fondée sur les VRAIS états de l'analyse (jamais de pourcentage inventé).
// Vocabulaire métier uniquement : aucun terme technique (OCR, embeddings, LLM…) dans l'écran.
const STEPS = [
  { id: "received", label: "Document reçu" },
  { id: "reading", label: "Lecture du document" },
  { id: "understanding", label: "Identification du contenu" },
  { id: "searching", label: "Recherche des informations utiles" },
  { id: "checking", label: "Vérification de la cohérence" },
  { id: "preparing", label: "Préparation des informations" },
];

// état réel de l'analyse → étape en cours (index dans STEPS)
const STAGE_OF_STATUS = {
  QUEUED: 1, DOCUMENT_CLASSIFICATION: 1, INDEXING: 1,
  FACT_EXTRACTION: 2, EMBEDDING_DOCUMENT: 2,
  EMBEDDING_QUESTIONS: 3, RANKING: 3, LLM_EXTRACTION: 3, EXTRACTION: 3,
  VALIDATION: 4, CONFLICT_RESOLUTION: 4,
  READY_FOR_REVIEW: 6,
};
export const stageOfStatus = (status) => STAGE_OF_STATUS[status] ?? 1;

// texte secondaire adapté au type de pièce (jamais « prescriptions » sur un plan)
const kindOf = (filename = "", documentType = "") => {
  const text = `${documentType} ${filename}`.toLowerCase();
  if (/\b(plan|plans)\b|plan[_\- ]|\.dwg|\.dxf/.test(text)) return "plan";
  if (/dpgf|bpu|dqe|bordereau|devis|estimat|\.xls/.test(text)) return "price";
  if (/notice|programme/.test(text)) return "notice";
  return "cctp";
};
const SEARCH_TEXT = {
  cctp: "Recherche des ouvrages, performances et prescriptions…",
  plan: "Identification des niveaux, pièces et zones…",
  price: "Lecture des postes, unités, quantités et prix…",
  notice: "Recherche des informations générales et des contraintes du projet…",
};
const READING_TEXT = { plan: "Lecture du plan…", price: "Lecture du bordereau…" };

/** `stage` : index de l'étape en cours (0..5), 6 = terminé. `failed` : l'analyse a échoué à cette étape (les étapes déjà faites restent affichées). */
export function AnalysisProgress({ stage = 1, filename = "", documentType = "", pages = null, page = null, found = null, failed = false, onRetry = null, compact = false }) {
  const kind = kindOf(filename, documentType);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => { if (failed || stage >= 6) return undefined; const timer = setInterval(() => setSeconds((value) => value + 1), 1000); return () => clearInterval(timer); }, [failed, stage]);
  const detail = (index) => {
    if (index === 1) return page && pages ? `Page ${page} sur ${pages}` : pages ? `${pages} page${pages > 1 ? "s" : ""}` : READING_TEXT[kind] || "Calepin parcourt les pages et repère leur contenu.";
    if (index === 2) return "Reconnaissance du type de pièce…";
    if (index === 3) return found ? `${found} information${found > 1 ? "s" : ""} détectée${found > 1 ? "s" : ""} — ${SEARCH_TEXT[kind]}` : SEARCH_TEXT[kind];
    if (index === 4) return "Recherche de valeurs contradictoires ou ambiguës…";
    if (index === 5) return "Les informations sont organisées pour votre validation.";
    return "";
  };
  const state = (index) => (stage >= 6 ? "done" : index < stage ? "done" : index === stage ? (failed ? "failed" : "active") : "todo");
  const complete = stage >= 6 && !failed;
  return <div className={`an-progress${compact ? " is-compact" : ""}${failed ? " is-failed" : ""}${complete ? " is-complete" : ""}`} data-analysis-progress data-analysis-stage={failed ? "failed" : complete ? "done" : STEPS[stage]?.id} role="status" aria-live="polite">
    <div className="an-head"><b>{failed ? "Analyse interrompue" : complete ? "Analyse terminée" : "Analyse du document"}</b>{filename ? <small title={filename}>{filename}</small> : null}</div>
    <ol className="an-steps">{STEPS.map((step, index) => { const s = state(index); return <li key={step.id} className={`an-step is-${s}`} data-an-step={step.id} data-an-state={s} aria-current={s === "active" ? "step" : undefined}>
      <span className="an-mark" aria-hidden="true">{s === "done" ? <Check size={13} strokeWidth={3} /> : s === "active" ? <i className="an-dot" /> : s === "failed" ? "!" : null}</span>
      <span className="an-text"><span className="an-label">{step.label}</span>{(s === "active" || s === "failed") && index > 0 ? <small>{s === "failed" ? "La lecture n’a pas pu être terminée." : detail(index)}</small> : null}</span>
    </li>; })}</ol>
    {!complete && !failed ? <div className="an-foot"><span className="an-bar" aria-hidden="true"><i /></span><small>Étape {Math.min(stage + 1, STEPS.length)} sur {STEPS.length} · {seconds} s</small></div> : null}
    {failed && onRetry ? <div className="an-actions"><button type="button" className="secondary" onClick={onRetry}>Réessayer</button></div> : null}
  </div>;
}

/** Quand le serveur ne remonte pas d'étapes (extraction en une seule requête) : on ne montre QUE ce qui est vrai — une analyse est en cours — sans fausses étapes ni pourcentage. */
export function AnalysisWorking({ filename = "", documentType = "" }) {
  const kind = kindOf(filename, documentType);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => { const timer = setInterval(() => setSeconds((value) => value + 1), 1000); return () => clearInterval(timer); }, []);
  return <div className="an-progress is-compact" data-analysis-progress data-analysis-stage="working" role="status" aria-live="polite">
    <div className="an-head"><b>Analyse du document</b>{filename ? <small title={filename}>{filename}</small> : null}</div>
    <ol className="an-steps"><li className="an-step is-done"><span className="an-mark" aria-hidden="true"><Check size={13} strokeWidth={3} /></span><span className="an-text"><span className="an-label">Document reçu</span></span></li>
      <li className="an-step is-active" aria-current="step"><span className="an-mark" aria-hidden="true"><i className="an-dot" /></span><span className="an-text"><span className="an-label">Lecture et recherche des informations utiles</span><small>{SEARCH_TEXT[kind]}</small></span></li></ol>
    <div className="an-foot"><span className="an-bar" aria-hidden="true"><i /></span><small><Loader2 size={12} className="an-spin" aria-hidden="true" /> Calepin travaille · {seconds} s. Vous pouvez continuer à consulter vos documents.</small></div>
  </div>;
}
