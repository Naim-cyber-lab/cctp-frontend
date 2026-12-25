import {Pencil} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch, getQuestionnaireCatalog } from "../api/client";
import { StatusBadge } from "./FeasibilityImpactPanel";
import { DomainChip, RuleRows } from "./RuleForm";
import { UnitChips } from "./UnitChips";
import { liveAnswer, useQuestionnaireLive } from "../utils/questionnaireLive";
import { Changes, count } from "./Differences";
import { PROJECT_GLOBAL_QUESTION_IDS } from "./ProjectGeneralInfo";
import { questionEffects } from "../utils/questionnaireImpact";
import { openDeliverable } from "../utils/openDeliverable";
import { generateChapter, gotoPassage, parkModal, passageState } from "../utils/cctpPassage";

/** 1028 — Impact métier, Règles et Portée d'une question du questionnaire CCTP.
 *  UNE seule source pour les onglets : /cctps/{id}/question-impacts/{question}/consequences, qui fait tourner les vrais moteurs
 *  (rédacteur CCTP, DPGF, Planning) sur des copies des réponses — actuelle, testée, vide et chaque réponse possible. Rien n'est enregistré.
 *  Même mécanisme que la Faisabilité (1029) : statuts communs (StatusBadge), « À implémenter » quand le référentiel déclare un effet que le moteur ne produit pas. */

const MODULE_TITLE = { cctp: "CCTP", dpgf: "DPGF", planning: "Planning", control: "Contrôles et interfaces" };
const card = { border: "1px solid #eef0ec", borderRadius: 8, padding: "6px 8px", display: "grid", gap: 4, minWidth: 0, overflowWrap: "anywhere" };
const grid = { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10, minWidth: 0 };
/** Aperçu du CCTP : présenté comme un extrait du document (police du document, fond blanc, filet), distinct des textes explicatifs. */
const preview = { margin: 0, padding: "8px 10px", background: "#fff", border: "1px solid #d9ded6", borderLeft: "3px solid #17372e", borderRadius: 6, fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 13.5, lineHeight: 1.45, color: "#1d2b25", minWidth: 0, overflowWrap: "anywhere" };

/** Conséquences réelles d'une question, partagées par les onglets. La réponse actuelle vient du questionnaire ouvert (1044 : une seule source, suivie en direct) ;
 *  `candidate` = réponse testée, null quand on ne teste rien. `workId` = ouvrage d'où le crayon a été cliqué. */
export function useQuestionConsequences(projectId, questionId, workId = null) {
  const live = useQuestionnaireLive(projectId);
  const [target, setTarget] = useState(workId), [candidate, setCandidate] = useState(null);
  const [data, setData] = useState(null), [error, setError] = useState(""), [loading, setLoading] = useState(false), [askedFor, setAskedFor] = useState(null);
  const seq = useRef(0), activeWork = useRef(live?.activeWorkId);
  const [revision, refresh] = useState(0);
  const pick = (id) => { setTarget(id); setCandidate(null); };
  useEffect(() => { if (workId) pick(workId); }, [workId]);
  // changement d'ouvrage dans le questionnaire pendant que la fenêtre est ouverte
  useEffect(() => { if (activeWork.current === live?.activeWorkId) return; activeWork.current = live?.activeWorkId; if (live?.activeWorkId) pick(live.activeWorkId); }, [live?.activeWorkId]);
  const savedCount = live?.savedCount || 0;
  useEffect(() => {
    if (!projectId || !questionId) return undefined;
    const n = ++seq.current;
    const params = new URLSearchParams();
    if (target) params.set("target", target);
    if (candidate !== null) { if (candidate === "") params.set("current", "false"); else params.set("value", candidate); }
    setLoading(true);
    const timer = setTimeout(() => apiFetch(`/cctps/${projectId}/question-impacts/${encodeURIComponent(questionId)}/consequences?${params}`)
      .then((result) => { if (n !== seq.current) return; setData(result); setAskedFor(candidate); setError(""); })
      .catch((reason) => { if (n === seq.current) setError(reason?.detail?.message || reason?.detail || reason?.message || "Conséquences indisponibles."); })
      .finally(() => { if (n === seq.current) setLoading(false); }), candidate === null ? 0 : 350);
    return () => clearTimeout(timer);
  }, [projectId, questionId, target, candidate, revision, savedCount]);
  // 1082 : questionnaire effectif (questions et conditions de l'agence comprises), pour savoir quelles questions la réponse affiche ou masque
  const [manifest, setManifest] = useState(null);
  useEffect(() => { if (!projectId || !questionId) return undefined; let alive = true; getQuestionnaireCatalog().then((m) => alive && setManifest(m)).catch(() => {}); return () => { alive = false; }; }, [projectId, questionId, revision]);
  const stored = data?.info?.currentText ?? "", onScreen = liveAnswer(live, data?.scope === "project" ? "project" : data?.target, questionId);
  const current = onScreen === undefined ? stored : onScreen;
  const pending = Boolean(data) && current !== stored;   // réponse visible dans le questionnaire, pas encore prise en compte par les moteurs
  const value = candidate === null ? current : candidate;
  const effectsFor = (answer) => (manifest && data ? questionEffects({ manifest, state: live?.state || data.questionnaireState, target: data.target, targets: data.targets, scope: data.scope, questionId, answer, options: data.options, feeds: data.feeds, skip: PROJECT_GLOBAL_QUESTION_IDS }) : []);
  return { effectsFor, questionId, chapterText: live ? live.chapterText || "" : null, refresh:()=>refresh(n=>n+1), data, error, loading, value, current, pending, saveFailed: pending && Boolean(live?.failed), setValue: setCandidate, reset: () => setCandidate(null), isCurrent: candidate === null || candidate === current,
           settled: !loading && askedFor === candidate, target: data?.target || target, setTarget: pick };
}

const splitItems = (value) => String(value || "").split(" ; ").map((item) => item.trim()).filter(Boolean);
const isNone = (item) => /^aucune?( particularité)?$/i.test(item.trim());

/** Saisie de la réponse testée : mêmes contrôles que le questionnaire (pastilles de choix, champs texte), sans liste déroulante native.
 *  Une réponse « Oui » qui appelle une valeur (ex. contrainte d'épaisseur) se complète dans la simulation : « Oui — 140 mm », format lu par le rédacteur. */
export function AnswerInput({ type, options, value, onChange, example }) {
  const chips = (list, isOn, toggle) => <div className="pl-multi" style={{ minWidth: 0 }}><div className="pl-chips" role="group" aria-label="Réponse testée" style={{ marginTop: 0 }}>
    {list.map((option) => <button type="button" key={option} className={isOn(option) ? "on" : ""} aria-pressed={isOn(option)} data-q-sim-choice={option} onClick={() => toggle(option)} style={{ padding: "6px 10px" }}>{option}</button>)}</div></div>;
  if (type === "yes_no_value") {
    const base = options.length ? options : ["Non", "Oui", "À confirmer"];
    const yes = /^oui\b/i.test(value), detail = yes ? value.replace(/^oui\s*(?:[—-]\s*)?/i, "") : "";
    return <div style={{ display: "grid", gap: 6, minWidth: 0 }}>
      {chips(base, (o) => (o === "Oui" ? yes : value === o), (o) => onChange(value === o || (o === "Oui" && yes) ? "" : o))}
      {yes && <label style={{ display: "grid", gap: 2 }}><small className="muted">Valeur complémentaire (ex. 140 mm)</small>
        <input className="ds-input" data-q-sim-detail value={detail} placeholder="Ex. 140 mm" onChange={(e) => onChange(e.target.value.trim() ? `Oui — ${e.target.value}` : "Oui")} style={{ width: "100%", boxSizing: "border-box" }} /></label>}</div>;
  }
  if (options.length && ["multi", "multi_text"].includes(type)) {
    const items = splitItems(value);
    return chips(options, (o) => items.includes(o), (o) => { let next = items.includes(o) ? items.filter((i) => i !== o) : [...items, o]; if (!items.includes(o)) next = isNone(o) ? [o] : next.filter((i) => !isNone(i)); onChange(next.join(" ; ")); });
  }
  if (options.length && ["single", "single_text", "responsibility"].includes(type)) return chips(options, (o) => value === o, (o) => onChange(value === o ? "" : o));
  if (["textarea", "multi_text", "responsibility_matrix", "requirements"].includes(type)) return <textarea className="ds-input" data-q-sim-text rows={3} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Saisissez une réponse à tester…" style={{ width: "100%", boxSizing: "border-box" }} />;
  return <input className="ds-input" data-q-sim-text value={value} onChange={(e) => onChange(e.target.value)} placeholder={example ? `Ex. ${example}` : "Saisissez une réponse à tester…"} style={{ width: "100%", boxSizing: "border-box" }} />;
}

const PILL = { DIRECT: ["#2f6b4f", "#e8f3ec"], CONDITIONAL: ["#6b5a12", "#f7f3e1"], NONE: ["#5e655c", "#f1f3f0"], APPLIED: ["#1f5c99", "#e8f0fa"], WAITING: ["#5e655c", "#f1f3f0"], NOT_APPLICABLE: ["#5e655c", "#f1f3f0"], NO_EFFECT_FOR_ANSWER: ["#2f6b4f", "#eef5f0"] };
/** 1041 : deux informations séparées par module — la règle (Direct / Conditionnel / Aucun impact) et l'état dans ce projet (En attente / Appliqué / Non applicable). */
const ModuleState = ({ mod, passage }) => { const pill = (kind, text, attr) => { const [color, bg] = PILL[kind] || PILL.NONE; return <span {...attr} style={{ fontSize: 11, fontWeight: 600, color, background: bg, borderRadius: 999, padding: "1px 8px" }}>{text}</span>; };
  return <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>{pill(mod.applicability, mod.applicabilityText, { "data-q-applicability": mod.applicability })}
    {mod.execution && <><small className="muted">Dans ce projet :</small>{pill(mod.execution, mod.executionText, { "data-q-execution": mod.execution })}</>}
    {mod.executionReason && <small className="muted" data-q-execution-reason style={{ flexBasis: "100%" }}>{mod.executionReason}</small>}
    {mod.byAnswer?.length > 0 && <small className="muted" data-q-by-answer style={{ flexBasis: "100%" }}>Selon la réponse : {mod.byAnswer.join(" · ")}</small>}
    {passage && mod.execution === "APPLIED" && pill(passage === "ok" ? "APPLIED" : "WAITING", { ok: "Rédigé dans le CCTP", stale: "CCTP à actualiser", none: "CCTP à générer" }[passage], { "data-q-passage": passage })}</span>; };

const Section = ({ edit, title, module, mod, passage, children }) => <section className="qd-module" data-q-impact-module={module} data-q-module-status={mod?.status}>
  <div className="qd-module-head"><b>{title}</b>{mod && mod.status !== "TO_IMPLEMENT" ? <ModuleState mod={mod} passage={passage} /> : mod && <StatusBadge status={mod.status} />}
    {edit && <button className="qe-edit" type="button" aria-label={"Personnaliser " + title} onClick={() => edit(module)}><Pencil size={14} aria-hidden="true"/></button>}</div>{children}</section>;

const Extras = ({ rules }) => rules?.length ? <p className="qd-none" data-q-extra-changes>Règles personnalisées déclenchées, à appliquer à la main : {rules.map((r) => r.effect).join(" ; ")}</p> : null;

const EFFECT_GROUPS = [["SHOWN", "Questions affichées"], ["LATER", "Peuvent s’afficher ensuite"], ["HIDDEN", "Questions masquées"]];
/** 1082 : questions affichées, masquées ou rendues possibles par une réponse (moteur d'affichage du questionnaire). */
function QuestionEffects({ effects, link }) {
  return <div className="qd-qfx">{EFFECT_GROUPS.map(([kind, title]) => { const rows = effects.filter((e) => e.kind === kind); if (!rows.length) return null;
    const list = (items) => <ul>{items.map((e) => { const open = link?.(e); return <li key={e.id} data-q-effect={kind} data-q-effect-id={e.id}><span>{e.label}</span>{e.required && kind === "SHOWN" && <em className="qd-qfx-tag">Obligatoire</em>}
      {e.place && <small className="muted" data-q-effect-place>{e.place}</small>}
      <small className="muted">{kind === "HIDDEN" ? `Masquée : elle s’affiche si ${e.condition}.${e.answered ? " Sa réponse déjà saisie est conservée." : ""}` : kind === "LATER" ? `Elle dépend aussi d’une autre réponse : ${e.condition}.` : e.works ? `Pour : ${e.works.join(", ")}.` : ""}
        {kind !== "HIDDEN" && e.feeds.length > 0 && <span data-q-effect-indirect> Effet indirect : sa réponse peut alimenter {e.feeds.join(", ")}.</span>}</small>
      {open && <button type="button" className="qe-link" data-q-effect-open onClick={open.go}>Voir la question</button>}</li>; })}</ul>;
    const rest = rows.length > 5 ? rows.slice(3) : [];
    return <div key={kind} data-q-effect-group={kind}><b>{title}</b> ({rows.length}){list(rest.length ? rows.slice(0, 3) : rows)}{rest.length > 0 && <details><summary>Voir les {rest.length} autres</summary>{list(rest)}</details>}</div>; })}</div>;
}

/** Comparaison réponse par réponse (question fermée) : chaque colonne = ce que CETTE réponse produit, contre « sans réponse ». */
function CompareAnswers({ data, effectsFor }) {
  const all = data.byAnswer, [picked, setPicked] = useState(() => all.slice(0, 3).map((a) => a.answer));
  return <div data-q-compare-table className="qd-compare">
    {all.length > 3 && <div className="qe-pills" role="group" aria-label="Réponses à comparer">{all.map((a) => <button type="button" key={a.answer} className="qe-pill sm" aria-pressed={picked.includes(a.answer)} data-q-compare-pick={a.answer}
      onClick={() => setPicked((p) => (p.includes(a.answer) ? p.filter((x) => x !== a.answer) : [...p, a.answer]))}>{a.answer}</button>)}</div>}
    {all.filter((a) => picked.includes(a.answer)).map((a) => <article key={a.answer} className="qd-answer" data-q-compare-answer={a.answer}><h5>{a.answer}{a.current && <small> · réponse actuelle</small>}</h5>
      {a.modules.every((m) => !m.changes.length) ? <p className="qd-none">Aucun effet immédiat dans les livrables.</p>
        : a.modules.map((m) => <div key={m.module} data-q-compare-module={m.module}><b>{m.title}</b> {m.changes.length ? <><small className="muted">{count(m.changes)}</small><Changes changes={m.changes} module={m.module} /></> : <small className="muted">aucun changement</small>}</div>)}
      {effectsFor(a.answer).length > 0 && <div data-q-compare-questionnaire><b>Questionnaire</b><QuestionEffects effects={effectsFor(a.answer)} /></div>}
      <Extras rules={a.extra} /></article>)}
  </div>;
}

/** Onglet « Impact métier » : 1 réponse actuelle, 2 ses conséquences, 3 tester une autre réponse, 4 impacts personnalisés (`custom`). */
export function QuestionConsequencesPanel({ consequences, onClose, custom = null }) {
  const { data, error, loading, value, current, pending, saveFailed, setValue, reset, isCurrent, settled, target, setTarget } = consequences;
  const [testing, setTesting] = useState(false), [comparing, setComparing] = useState(false);
  if (error && !data) return <p className="err" role="alert" data-question-impact-metier data-impact-missing>{String(error)}</p>;
  if (!data) return <p className="muted" data-question-impact-metier>Chargement de l’impact…</p>;
  const mod = Object.fromEntries(data.modules.map((m) => [m.module, m]));
  const stop = () => { reset(); setTesting(false); };
  const measure = data.measure || {}, unitText = measure.unit ? `Unité attendue : ${measure.unit}` : measure.units?.length ? "Précisez l’unité dans la réponse" : "";
  const inTest = testing && !isCurrent;
  const written = consequences.chapterText;
  const openPassage = (change) => { parkModal("park"); setTimeout(() => gotoPassage({ text: change.fullAfter, where: change.where, back: { questionId: consequences.questionId, workId: target === "project" ? null : target } }), 30); };
  const link = (module, change) => (module === "cctp" ? (change.fullAfter && (written === null || passageState(written, change.fullAfter) === "ok") ? { label: "Voir le passage du CCTP", go: () => openPassage(change) } : null)
    : change.nature === "REMOVED" ? null : openDeliverable(module, { ...change, lotId: "06" }, onClose));
  const changed = data.differences.filter((m) => m.changes.length);
  // 1048 : le texte produit est-il réellement dans le CCTP rédigé ? (null = on ne le sait pas ici, la page du lot le dira)
  const texts = (data.now.find((m) => m.module === "cctp")?.changes || []).filter((c) => c.fullAfter), states = written === null ? [] : texts.map((c) => passageState(written, c.fullAfter));
  const passage = !states.length || data.probeWork || pending ? null : states.includes("none") ? "none" : states.includes("stale") ? "stale" : "ok";
  const generate = () => { const first = texts[Math.max(0, states.findIndex((s) => s !== "ok"))]; parkModal("park"); setTimeout(() => generateChapter({ text: first.fullAfter, where: first.where, back: { questionId: consequences.questionId, workId: target === "project" ? null : target } }), 30); };
  const effects = consequences.effectsFor(current), tested = inTest ? consequences.effectsFor(value) : [];
  const sameEffects = JSON.stringify(effects.map((e) => [e.id, e.kind])) === JSON.stringify(tested.map((e) => [e.id, e.kind]));
  const indirect = (title) => effects.some((e) => e.kind !== "HIDDEN" && e.feeds.includes(title));   // 1082 : le livrable dépend des questions que cette réponse ouvre
  const questionLink = (e) => (e.kind === "SHOWN" && !data.probeWork ? openDeliverable("question", { lotId: "06", workId: e.workId, questionId: e.id }, onClose) : null);
  return <div data-question-impact-metier data-q-impact-source="engine" data-q-loading={loading ? "1" : "0"} style={grid}>
    {error && <p className="err" role="alert">{String(error)}</p>}
    <section className="qd-current" data-q-current-answer data-q-answer-state={pending ? "unsaved" : current ? "saved" : "empty"}>
      <small className="qd-kicker">Réponse actuelle{data.scope !== "project" && !data.probeWork ? <> · <span data-q-sim-target-label>{data.targetLabel}</span></> : data.scope === "project" ? " · commune au projet" : ""}</small>
      <b data-q-sim-current>{current || "Non renseignée"}</b>
      {pending ? <small role="status" className="qd-unsaved" data-q-unsaved>{saveFailed ? "Réponse non enregistrée : l’enregistrement a échoué, nouvel essai en cours." : "Réponse pas encore enregistrée."} Les conséquences ci-dessous sont celles de la réponse précédente{data.info.currentText ? ` (« ${data.info.currentText} »)` : " (sans réponse)"} ; elles se mettent à jour dès l’enregistrement.</small>
        : current ? <small className="muted">Enregistrée dans ce projet</small> : null}
      {isCurrent && !pending && measure.message && <small role="status" data-q-measure-message style={{ color: "#8a2d2d" }}>{measure.message}</small>}
      {data.targets.length > 1 && <div className="qe-pills" role="group" aria-label="Ouvrage" data-q-sim-targets>{data.targets.map((t) => <button type="button" key={t.id} className={`qe-pill sm${t.id === target ? " on" : ""}`} aria-pressed={t.id === target} data-q-sim-target={t.id} onClick={() => setTarget(t.id)}>{t.label}</button>)}</div>}
      {data.probeWork && <small className="muted" data-q-probe-work>Ce projet n’a pas d’ouvrage concerné : les tests sont calculés sur un ouvrage d’essai.</small>}
    </section>

    {effects.length > 0 && <section style={grid} data-q-questionnaire-effects><h4 className="qe-title">Conséquences sur le questionnaire</h4>
      <small className="muted">{current ? `Avec la réponse « ${current} »` : "Tant que la question n’a pas de réponse"} :</small><QuestionEffects effects={effects} link={questionLink} /></section>}

    <section style={grid} data-q-now aria-busy={loading && !testing} className={pending ? "is-stale" : ""}><h4 className="qe-title">Conséquences dans les livrables{loading && !testing && <small className="muted" data-q-updating> · mise à jour…</small>}</h4>
      {data.waitingText && <p data-q-waiting className="qd-none">{data.waitingText}</p>}
      {data.now.map((m) => <Section key={m.module} edit={consequences.edit} title={m.title} module={m.module} mod={mod[m.module]} passage={m.module === "cctp" ? passage : null}>
        {m.changes.length ? <Changes changes={m.changes} module={m.module} link={!data.probeWork && !pending ? link : null} />
          : <p className="qd-none" data-q-empty={m.module}>{mod[m.module].status === "TO_IMPLEMENT" ? "Effet prévu, mais Calepin ne le produit pas encore." : indirect(m.title) ? "Aucun impact direct. Les éventuelles conséquences dépendent des réponses aux questions complémentaires." : mod[m.module].status === "NO_DIRECT" ? "Aucun impact direct." : current ? "Aucun effet immédiat avec cette réponse." : "Rien tant que la question n’a pas de réponse."}</p>}
        {m.module === "cctp" && ["none", "stale"].includes(passage) && <div className="qd-passage" data-q-passage-missing={passage}><p>{passage === "none" ? "Ce lot n’est pas encore rédigé : le texte ci-dessus est un aperçu. Il entrera dans le CCTP à la génération." : "Le CCTP rédigé ne contient pas encore ce texte. L’actualiser conserve vos modifications manuelles."}</p>
          <button type="button" className="secondary" data-q-cctp-generate onClick={generate}>{passage === "none" ? "Rédiger le CCTP de ce lot" : "Actualiser le CCTP de ce lot"}</button></div>}</Section>)}
      <Extras rules={data.extraNow} />
      {data.explanation?.effect && <details data-q-explanation><summary style={{ cursor: "pointer", fontSize: 13 }} className="muted">Explication métier (référentiel)</summary><p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>{data.explanation.effect}{data.explanation.section ? ` — Bloc : ${data.explanation.section}` : ""}</p></details>}
    </section>

    <section className="qd-test" data-q-simulation>
      <div className="qd-test-open"><button type="button" className="qe-pill" data-q-test-open aria-expanded={testing} onClick={() => (testing ? stop() : setTesting(true))}>{testing ? "Fermer le test" : "Tester une autre réponse"}</button>
        {data.byAnswer.length > 1 && <button type="button" className="qe-pill" data-q-compare aria-expanded={comparing} onClick={() => setComparing(!comparing)}>{comparing ? "Fermer la comparaison" : "Comparer les réponses"}</button>}</div>
      {testing && <>
        <small className="muted" data-q-sim-note>Simulation : rien n’est enregistré, votre réponse ne change pas.</small>
        <AnswerInput type={data.answerType} options={data.open ? [] : data.options} value={value} onChange={setValue} example={measure.example} />
        <UnitChips measure={measure} value={value} onChange={setValue} />
        {unitText && <small className="muted" data-q-unit>{unitText}{measure.example ? ` — exemple : ${measure.example}` : ""}</small>}
        {!isCurrent && settled && measure.message && <small role="status" data-q-measure-message style={{ color: "#8a2d2d" }}>{measure.message}</small>}
        {!isCurrent && <button type="button" className="secondary" style={{ justifySelf: "start" }} data-q-sim-reset onClick={reset}>Revenir à la réponse actuelle</button>}
        {inTest && !settled && <p className="qd-none" role="status" data-q-sim-pending>Calcul de la réponse testée…</p>}
        {inTest && settled && <div data-q-differences style={grid}><b>Ce qui change : « {data.info.currentText || "sans réponse"} » → « {value || "sans réponse"} »</b>
          {changed.length ? changed.map((m) => <div key={m.module} data-q-diff-module={m.module}><b>{m.title}</b> <small className="muted">{count(m.changes)}</small><Changes changes={m.changes} module={m.module} /></div>)
            : <p className="qd-none" data-q-no-difference>Rien ne change dans les livrables.</p>}
          {changed.length > 0 && changed.length < data.differences.length && <small className="muted">Sans changement : {data.differences.filter((m) => !m.changes.length).map((m) => m.title).join(", ")}.</small>}
          <Extras rules={data.extraEffects} /></div>}
        {inTest && tested.length > 0 && <div data-q-test-questionnaire style={grid}><b>Questionnaire avec « {value || "sans réponse"} »</b>{sameEffects ? <p className="qd-none">Mêmes questions affichées et masquées qu’avec la réponse actuelle.</p> : <QuestionEffects effects={tested} />}</div>}
      </>}
      {comparing && <CompareAnswers data={data} effectsFor={consequences.effectsFor} />}
    </section>
    {custom}
  </div>;
}

/** Badge d'une règle : mêmes mots et même forme partout (Conditionnel, Toujours applicable, À implémenter). */
const RULE_BADGE = { CONDITIONAL: ["conditional", "Conditionnel"], TO_IMPLEMENT: ["todo", "À implémenter"], APPLIED: ["conditional", "Conditionnel"], SIMULATED: ["conditional", "Conditionnel"] };
const RuleBadge = ({ rule }) => { const [tone, text] = rule.open && rule.kind === "DIRECT" && !rule.id.includes("#contexte") ? ["always", "Direct"] : RULE_BADGE[rule.status] || ["", rule.statusText || rule.status]; return <span className="qe-badge" data-tone={tone} data-q-rule-badge={rule.status}>{text}</span>; };
const MODULE_BY_TITLE = Object.fromEntries(Object.entries(MODULE_TITLE).map(([key, title]) => [title, key]));

/** Onglet « Règles » : lit la MÊME réponse que l'onglet Impact métier (aucune contradiction possible).
 *  1037 : chaque règle se lit en trois temps (SI / ALORS / Conséquences) ; tout le vocabulaire technique (moteurs, identifiants, références du référentiel) est replié dans « Détails techniques ». */
export function QuestionRulesPanel({ consequences }) {
  const { data, error, questionId } = consequences;
  if (error) return <p className="err" role="alert">{String(error)}</p>;
  if (!data) return <p className="muted">Chargement des règles…</p>;
  const { display, dependents, engine, gaps } = data.rules;
  const declared = data.modules.filter((m) => m.status !== "NO_DIRECT");
  return <div data-question-rules data-q-rules-source="engine" style={{ ...grid, gap: 12 }}>
    <section className="qe-card" data-q-rules-display><h4>Quand cette question est-elle posée ?</h4>
      <span data-question-display-rule>{display.text === "Toujours" ? "Toujours affichée" : `Affichée si ${display.text}`}</span><small className="qe-sub">Portée de la réponse : {display.scope}</small></section>
    <section className="qe-card" data-q-rules-dependents><h4>Questions dépendantes ({dependents.length})</h4>
      {dependents.length ? <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>{dependents.map((d) => <li key={d.id} data-q-dependent={d.id}>{d.label} <small className="qe-sub">— affichée si {d.condition}</small> <button type="button" className="qe-link" data-q-dependent-open onClick={openDeliverable("question", { lotId: "06", workId: data.target === "project" ? null : data.target, questionId: d.id }, consequences.close).go}>Voir la question</button></li>)}</ul> : <span className="qe-sub">Aucune question ne dépend de cette réponse.</span>}</section>
    <section style={{ display: "grid", gap: 10, minWidth: 0 }} data-q-rules-engine><h4 className="qe-title" style={{ margin: 0 }}>Règles du standard Calepin qui utilisent la réponse ({engine.length})</h4>
      {data.open && data.rules.directLink && <small className="qe-sub" data-q-rules-direct>Liaison rédactionnelle directe : la réponse est recopiée dans le bloc du CCTP, sans règle conditionnelle.</small>}
      {engine.length ? engine.map((r) => <article key={r.id} className="qe-rule" data-q-rule={r.id} data-q-rule-status={r.status} data-q-rule-kind={r.kind}>
        <div className="qe-rule-head"><span className="qe-origin" data-origin="standard">Standard Calepin</span><b>{r.open && r.kind === "DIRECT" ? (r.id.includes("#contexte") ? "Liaison selon le contexte" : "Liaison directe") : r.kind === "DIRECT" ? "Réponse reprise dans le texte" : "Règle conditionnelle"}</b><RuleBadge rule={r} /><span className="qe-spacer" />
          {consequences.edit && <button type="button" className="qe-edit" aria-label="Personnaliser cette règle" title="Personnaliser : le standard reste intact, votre règle s’y ajoute" onClick={() => consequences.edit(r.then[0]?.module, r)}><Pencil size={14} aria-hidden="true" /></button>}</div>
        <RuleRows cond={r.if}
          then={<ul>{r.then.map((e, i) => <li key={i}><span><DomainChip domain={e.module} /> {r.open && e.module === "cctp" ? "Intégrer automatiquement la réponse" : r.open && e.nature === "MODIFIED" ? "Préciser avec la réponse" : e.natureText}{e.module === "cctp" ? <> dans « {e.blockName} » <small className="qe-sub">({e.position})</small></> : <> : {e.label}</>}</span>
            {r.open && e.template?.length ? <div data-q-template style={{ ...preview, fontSize: 12.5 }}><small className="muted" style={{ display: "block", fontFamily: "'DM Sans',sans-serif" }}>Modèle rédactionnel</small>{e.template.slice(0, 2).map((t, j) => <p key={j} style={{ margin: 0 }}>{t}</p>)}</div>
              : e.module === "cctp" && e.text?.length ? <div style={{ ...preview, fontSize: 12.5 }}>{e.text.slice(0, 2).map((t, j) => <p key={j} style={{ margin: 0 }}>{t}</p>)}</div> : null}</li>)}</ul>}
          effects={[...new Set(r.then.map((e) => e.module))].map((m) => <DomainChip key={m} domain={m} />)} />
        {r.open && r.then.some((e) => e.text?.length) && <div data-q-rule-example style={{ marginTop: 8, padding: "8px 10px", border: "1px dashed #c9d2cb", borderRadius: 8, background: "#f8faf7", fontSize: 12.5 }}>
          <b>Exemple de résultat</b> <small className="qe-sub">(simulation, ce n’est pas une condition)</small><div>Pour « {r.example} » : {r.then.find((e) => e.text?.length).text.slice(0, 1).map((t) => <q key={t}>{t}</q>)}</div></div>}
      </article>)
        : <p className="qe-sub" style={{ margin: 0 }} data-q-rules-none>Aucune règle du standard ne produit d’effet avec cette question.</p>}</section>
    <section className="qe-card" data-q-rules-gaps><h4>Effets prévus, pas encore produits ({gaps.length})</h4>
      {gaps.length ? gaps.map((g) => <div key={g.module} data-q-gap={g.module} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><DomainChip domain={MODULE_BY_TITLE[g.module] || g.module} /><span className="qe-badge" data-tone="todo">À implémenter</span>
        <small className="qe-sub" style={{ flex: "1 1 200px" }}>Prévu pour cette question, mais Calepin ne le produit pas encore : ne le considérez pas comme actif.</small></div>)
        : <span className="qe-sub">Aucun : chaque effet prévu est produit par Calepin.</span>}</section>
    <small className="qe-sub" data-q-rules-summary>Même source que l’onglet Impact métier : {declared.map((m) => `${m.title} ${m.statusText.toLowerCase()}`).join(" · ") || "aucun impact"}.</small>
    <details className="qe-tech" data-q-technical><summary>Détails techniques</summary><div className="qe-tech-body">
      <p style={{ margin: 0 }}>Informations réservées à l’audit et au diagnostic. Elles ne sont pas nécessaires pour personnaliser la question.</p>
      <dl><dt>Question</dt><dd><code>{questionId}</code></dd></dl>
      {engine.length > 0 && <div><b>Règles du moteur</b>{engine.map((r) => <dl key={r.id} data-q-rule-trace><dt>Règle</dt><dd><code>{r.id}</code></dd><dt>Moteur</dt><dd>{r.engines.join(" ; ")}</dd><dt>Repères</dt><dd>{r.then.flatMap((e) => e.blockIds || [e.code]).filter(Boolean).slice(0, 4).join(", ") || "—"}</dd></dl>)}</div>}
      {gaps.length > 0 && <div><b>Écarts entre le référentiel et le moteur</b>{gaps.map((g) => <dl key={g.module}><dt>{g.module}</dt><dd>{g.declaredEffect} — {g.message}</dd></dl>)}
        <span>Ces écarts sont listés pour l’équipe technique (audit des questions) : ils ne sont jamais présentés comme fonctionnels.</span></div>}
      <div><b>Référentiel (effets déclarés)</b>{data.modules.map((m) => <dl key={m.module}><dt>{m.title}</dt><dd>{m.declared ? (m.declaredEffect || "déclaré") : "non déclaré"} — {m.statusText}</dd></dl>)}</div>
    </div></details>
  </div>;
}

/** Onglet « Portée » : conséquences de la personnalisation selon le périmètre choisi, comptées sur les vrais projets. */
export function QuestionScopePanel({ projectId, questionId, scope }) {
  const [data, setData] = useState(null), [error, setError] = useState("");
  useEffect(() => { let alive = true; apiFetch(`/cctps/${projectId}/question-impacts/${encodeURIComponent(questionId)}/scope`).then((r) => alive && setData(r)).catch((e) => alive && setError(e?.message || "Portée indisponible.")); return () => { alive = false; }; }, [projectId, questionId]);
  if (error) return <p className="err">{error}</p>;
  if (!data) return <p className="muted">Calcul de la portée…</p>;
  const part = scope === "project" ? data.project : data.agency;
  if (!part) return <p className="muted" data-question-impact>Vous n’êtes membre d’aucune agence : une personnalisation agence n’est pas possible.</p>;
  return <div data-question-impact data-q-scope={scope} style={card}><b>Portée : {part.title}</b><ul style={{ margin: "4px 0", paddingLeft: 18 }}>{part.lines.map((line, i) => <li key={i} data-q-scope-line>{line}</li>)}</ul></div>;
}
