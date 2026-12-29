import { useEffect, useRef, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { revealField } from "./CategorySection";
import { openNoticeSection } from "./NoticeWorkspace";

/** 1047 — ouvre exactement l'élément demandé (module, onglet, lot, ouvrage), le déplie, le centre et le met en évidence. Un élément introuvable est dit clairement, jamais remplacé par la page du module. */
const q = (value) => CSS.escape(String(value));
const HP = (id) => `[data-planning-holdpoint="${q(id)}"],[data-planning-holdpoint^="${q(id)}@"]`;
const WHERE = {
  field: { section: "feasibility", view: "cadrage", find: (t) => [`[data-feas-field-key-anchor="${q(t.fieldKey)}"]`] },
  issues: { section: "feasibility", view: "points", find: (t) => [t.id && `[data-point-id="${q(t.id)}"]`, t.ruleId && `[data-point-rule="${q(t.ruleId)}"]`] },
  estimate: { section: "feasibility", view: "estimation", find: (t) => [t.id && `[data-canon-component="${q(t.id)}"]`, t.catalogId && `[data-feas-component="${q(t.catalogId)}"]`] },
  notice: { section: "feasibility", view: "notice", find: (t) => [`[data-canon-notice-section="${q(t.id)}"]`] },
  dpgf: { section: "estimate", find: (t) => [`[data-devis-line="${q(t.key)}"]`, `[data-devis-line-id="${q(t.key)}"]`, String(t.key).endsWith("::") && `[data-devis-line^="${q(t.key)}"]`] },
  general: { section: "cctp", find: () => ["[data-project-general-info]"] },
  planning: { section: "planning", find: (t) => [`[data-planning-row="${q(t.key)}"]`, `[data-planning-row^="${q(t.key)}::"]`, `[data-planning-row^="${q(t.key)}@"]`] },
  control: { section: "planning", find: (t) => [t.holdpointId && HP(t.holdpointId), t.taskId && `[data-planning-row="${q(t.taskId)}"]`] },
};
const MISSING = { general: "Les informations générales de ce projet ne sont pas affichées.", field: "Ce champ n’est pas affiché dans le cadrage de ce projet (section masquée ou question non posée).", issues: "Ce point à traiter n’existe plus dans le projet.", estimate: "Ce poste n’est pas dans l’estimation du projet.", notice: "Ce passage n’est pas dans la notice du projet.",
  dpgf: "Ce poste n’est pas dans la DPGF affichée : il a pu être masqué ou retiré.", planning: "Cette activité n’est pas dans le planning affiché : mettez le planning à jour pour l’y retrouver.", control: "Ce prérequis n’est pas dans le planning affiché : mettez le planning à jour pour l’y retrouver.",
  work: "Cet ouvrage n’est plus dans le lot.", question: "Cette question n’est pas affichée : elle n’est pas posée pour cet ouvrage avec les réponses actuelles.", cctp: "Ce lot ne s’est pas ouvert." };
const KEY = "calepin.docReturn";
const stored = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; } };

function highlight(el) {
  for (let node = el; node; node = node.parentElement) if (node.tagName === "DETAILS") node.open = true;
  const box = el.matches("[data-feas-field-key-anchor]") ? el.closest("label, .canon-field, [data-canon-field]") || el.parentElement : el;
  revealField(box); setTimeout(() => box.scrollIntoView({ block: "center", behavior: "instant" }), 60);   // le temps d'ouvrir la catégorie
  box.setAttribute("data-goto-hit", ""); setTimeout(() => box.removeAttribute("data-goto-hit"), 4500);
}

/** PROJ-NAV-01 : le champ visé reçoit le curseur, prêt à être modifié (sans déplacer la page). */
function focusField(anchor) {
  const box = anchor.closest("label, .canon-field, [data-canon-field]") || anchor.parentElement;
  setTimeout(() => box?.querySelector("select:not(:disabled), textarea:not(:disabled), input:not(:disabled)")?.focus({ preventScroll: true }), 760);
}

export function ExactNavigation({ projectId, view, navigate, openLot, onKeep }) {
  const [back, setBack] = useState(stored), [missing, setMissing] = useState(""), run = useRef(0);
  const act = useRef({}); act.current = { projectId, view, navigate, openLot, onKeep };
  const until = async (look, step, ms = 15000) => { const mine = run.current, end = Date.now() + ms; while (Date.now() < end) { if (mine !== run.current) return "stop"; const found = look(); if (found) return found; step?.(); await new Promise((r) => setTimeout(r, 200)); } return null; };
  useEffect(() => {
    const go = async (event) => {
      const t = event.detail || {}, now = act.current; run.current += 1; setMissing("");
      if (now.view === "project-documents") {
        const card = document.activeElement?.closest?.("[data-fact], [data-work-candidate], [data-report]"), next = { projectId: now.projectId, scroll: window.scrollY, top: card ? card.getBoundingClientRect().top : null, factId: card?.dataset.fact || card?.dataset.workFacts?.split(" ")[0] || null };
        setBack(next); try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* le retour marche sans mémoire de session */ }
        now.onKeep(now.projectId);
      }
      let found;
      if (t.module === "question") { now.openLot(t.lotId, { workId: t.workId, questionId: t.questionId, at: Date.now() }); found = await until(() => document.querySelector(`[data-to-confirm-row="${q(t.questionId)}"]`) || document.querySelector(`[data-question-id="${q(t.questionId)}"]`)); if (found?.dataset?.toConfirmRow) highlight(found); }
      else if (t.module === "work") { now.openLot(t.lotId, { workId: t.workId, sheet: "facts", at: Date.now() }); found = await until(() => document.querySelector(".pl-questionnaire, .editable-chapter-preview")); }
      else if (t.module === "cctp") {
        now.openLot(t.lotId, null); let empty = 0;
        found = await until(() => document.querySelector(".pl-questionnaire, .editable-chapter-preview") || (document.querySelector(".chapter-start") && ++empty > 8 ? "none" : null));
        if (found === "none") return setMissing("Ce lot n’est pas encore rédigé : ce passage y apparaîtra après la génération du CCTP.");
        if (found && found !== "stop") window.dispatchEvent(new CustomEvent("calepin:cctp-goto", { detail: { text: t.text, where: t.where } }));   // la page du lot surligne le passage, ou dit qu'il n'est pas encore rédigé
      } else {
        const where = WHERE[t.module]; if (!where) return;
        now.navigate(where.section);
        const selectors = where.find(t).filter(Boolean); let last = 0;
        found = await until(() => { if (where.view && document.querySelector("[data-feasibility-none]")) return "none"; if (where.section === "planning" && document.querySelector("[data-planning-generate]") && !document.querySelector("[data-planning-row]")) return "noplan"; for (const s of selectors) { const el = [...document.querySelectorAll(s)].find((n) => !n.closest("[data-kept-documents]")); if (el) return el; } return null; }, () => {
          if (Date.now() - last < 1000) return; last = Date.now();
          const canon = document.querySelector("[data-canon]");
          if (where.view && canon && canon.dataset.canon !== where.view) window.dispatchEvent(new CustomEvent("calepin:feas-goto", { detail: { view: where.view } }));
          if (t.module === "notice") openNoticeSection(t.id);
          if (t.lotId && t.module === "dpgf") document.querySelector(`[data-devis-lot="${q(t.lotId)}"]:not(.active)`)?.click();
        });
        if (found === "noplan") return setMissing("Le planning de ce projet n’est pas encore généré : cet élément y apparaîtra après sa génération.");
        if (found === "none") return setMissing("L’étude de faisabilité de ce projet n’est pas encore créée : cet élément y apparaîtra après sa création ou après la validation de l’information.");
        if (found && found !== "stop") { highlight(found); setTimeout(() => found.isConnected && highlight(found), 700); if (t.module === "general" && t.field) window.dispatchEvent(new CustomEvent("calepin:edit-general-info", { detail: { field: t.field } })); if (t.module === "field") focusField(found); }   // la page peut encore se compléter au-dessus
      }
      if (!found) setMissing(MISSING[t.module]);
    };
    window.addEventListener("calepin:goto", go); return () => window.removeEventListener("calepin:goto", go);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const forget = () => { run.current += 1; setBack(null); setMissing(""); try { sessionStorage.removeItem(KEY); } catch { /* rien à effacer */ } };
  useEffect(() => { if (view === "project-documents") { forget(); onKeep(null); } }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  const giveBack = () => {
    const to = back; navigate("documents");
    let tries = 0; const seek = () => { const card = to.factId && document.querySelector(`[data-fact="${q(to.factId)}"], [data-work-facts~="${q(to.factId)}"]`); if (to.factId && !card && ++tries < 150) { setTimeout(seek, 200); return; }
      window.scrollTo({ top: to.scroll, behavior: "instant" });
      if (card) { for (let node = card; node; node = node.parentElement) if (node.tagName === "DETAILS") node.open = true;
        if (to.top != null) window.scrollBy({ top: card.getBoundingClientRect().top - to.top, behavior: "instant" }); const r = card.getBoundingClientRect(); if (r.bottom < 80 || r.top > window.innerHeight - 40) card.scrollIntoView({ block: "center" }); card.setAttribute("data-goto-hit", ""); setTimeout(() => card.removeAttribute("data-goto-hit"), 4500); } };
    setTimeout(seek, 60);
  };
  const here = back && back.projectId === projectId && view !== "project-documents";
  if (!here && !missing) return null;
  return <div className="goto-bar">
    {missing && <p role="alert" data-goto-missing>{missing}</p>}
    {here && <button type="button" className="goto-back" data-goto-back onClick={giveBack}><ArrowLeft size={16} aria-hidden="true" /> Retour à l’information extraite</button>}
    <button type="button" className="goto-close" aria-label="Fermer" data-goto-close onClick={() => { forget(); onKeep(null); }}><X size={16} aria-hidden="true" /></button></div>;
}
