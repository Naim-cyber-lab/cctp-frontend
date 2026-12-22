import {Pencil} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import { StatusBadge } from "./FeasibilityImpactPanel";
import { DomainChip, RuleRows } from "./RuleForm";

/** 1028 — Impact métier, Règles et Portée d'une question du questionnaire CCTP.
 *  UNE seule source pour les onglets : /cctps/{id}/question-impacts/{question}/consequences, qui fait tourner les vrais moteurs
 *  (rédacteur CCTP, DPGF, Planning) sur des copies des réponses — actuelle, testée, vide et chaque réponse possible. Rien n'est enregistré.
 *  Même mécanisme que la Faisabilité (1029) : statuts communs (StatusBadge), « À implémenter » quand le référentiel déclare un effet que le moteur ne produit pas. */

const NATURE = { ADDED: ["Ajout", "#2f6b4f", "#e8f3ec"], MODIFIED: ["Modification", "#1f5c99", "#e8f0fa"], REMOVED: ["Suppression", "#8a2d2d", "#fbeaea"] };
const MODULE_TITLE = { cctp: "CCTP", dpgf: "DPGF", planning: "Planning", control: "Contrôles et interfaces" };
const NatureBadge = ({ nature }) => { const [text, color, bg] = NATURE[nature] || [nature, "#5e655c", "#f1f3f0"]; return <span data-q-nature={nature} style={{ fontSize: 11, fontWeight: 600, color, background: bg, borderRadius: 999, padding: "1px 8px", whiteSpace: "nowrap" }}>{text}</span>; };
const card = { border: "1px solid #eef0ec", borderRadius: 8, padding: "6px 8px", display: "grid", gap: 4, minWidth: 0, overflowWrap: "anywhere" };
const grid = { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10, minWidth: 0 };
/** Aperçu du CCTP : présenté comme un extrait du document (police du document, fond blanc, filet), distinct des textes explicatifs. */
const preview = { margin: 0, padding: "8px 10px", background: "#fff", border: "1px solid #d9ded6", borderLeft: "3px solid #17372e", borderRadius: 6, fontFamily: "Georgia, 'Times New Roman', serif", fontSize: 13.5, lineHeight: 1.45, color: "#1d2b25", minWidth: 0, overflowWrap: "anywhere" };

export const gotoCctp = (text, onClose) => { onClose?.(); setTimeout(() => window.dispatchEvent(new CustomEvent("calepin:cctp-goto", { detail: { text } })), 30); };

/** Conséquences réelles d'une question (actuel vs simulé), partagées par les onglets. `candidate === null` → réponse enregistrée (pré-remplissage). */
export function useQuestionConsequences(projectId, questionId) {
  const [target, setTarget] = useState(null), [candidate, setCandidate] = useState(null);
  const [data, setData] = useState(null), [error, setError] = useState(""), [loading, setLoading] = useState(false);
  const seq = useRef(0);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    if (!projectId || !questionId) return undefined;
    const n = ++seq.current;
    const params = new URLSearchParams();
    if (target) params.set("target", target);
    if (candidate !== null) { if (candidate === "") params.set("current", "false"); else params.set("value", candidate); }
    setLoading(true);
    const timer = setTimeout(() => apiFetch(`/cctps/${projectId}/question-impacts/${encodeURIComponent(questionId)}/consequences?${params}`)
      .then((result) => { if (n !== seq.current) return; setData(result); setError(""); })
      .catch((reason) => { if (n === seq.current) setError(reason?.detail?.message || reason?.detail || reason?.message || "Conséquences indisponibles."); })
      .finally(() => { if (n === seq.current) setLoading(false); }), candidate === null ? 0 : 350);
    return () => clearTimeout(timer);
  }, [projectId, questionId, target, candidate, revision]);
  const current = data?.info?.currentText ?? "";
  const value = candidate === null ? current : candidate;
  return { questionId, refresh:()=>refresh(n=>n+1), data, error, loading, value, setValue: setCandidate, reset: () => setCandidate(null), isCurrent: candidate === null || candidate === current,
           target: data?.target || target, setTarget: (id) => { setTarget(id); setCandidate(null); } };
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

const PILL = { DIRECT: ["#2f6b4f", "#e8f3ec"], CONDITIONAL: ["#6b5a12", "#f7f3e1"], NONE: ["#5e655c", "#f1f3f0"], APPLIED: ["#1f5c99", "#e8f0fa"], WAITING: ["#5e655c", "#f1f3f0"], NOT_APPLICABLE: ["#5e655c", "#f1f3f0"] };
/** 1041 : deux informations séparées par module — la règle (Direct / Conditionnel / Aucun impact) et l'état dans ce projet (En attente / Appliqué / Non applicable). */
const ModuleState = ({ mod }) => { const pill = (kind, text, attr) => { const [color, bg] = PILL[kind] || PILL.NONE; return <span {...attr} style={{ fontSize: 11, fontWeight: 600, color, background: bg, borderRadius: 999, padding: "1px 8px" }}>{text}</span>; };
  return <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>{pill(mod.applicability, mod.applicabilityText, { "data-q-applicability": mod.applicability })}
    {mod.execution && <><small className="muted">Dans ce projet :</small>{pill(mod.execution, mod.executionText, { "data-q-execution": mod.execution })}</>}</span>; };

const Section = ({ edit, title, module, mod, simulating, children, status = mod?.status }) => <section data-q-impact-module={module} data-q-module-status={status} style={{ borderLeft: `3px solid ${status === "APPLIED" ? "#2f6b4f" : status === "SIMULATED" ? "#1f5c99" : "#d6dbd4"}`, padding: "2px 0 2px 10px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 6, minWidth: 0 }}>
  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>{title}</b>{edit && <button className="qe-edit" type="button" aria-label={"Personnaliser " + title} onClick={()=>edit(module)}><Pencil size={14} aria-hidden="true"/></button>}{mod && status !== "TO_IMPLEMENT" ? <ModuleState mod={mod} /> : status && <StatusBadge status={status} />}{simulating && ["SIMULATED", "REMOVED_IN_SIMULATION"].includes(status) && <StatusBadge status={status} />}</div>{children}</section>;

function CctpEntry({ entry, onClose }) {
  const removed = entry.changed ? entry.simulatedRemoved : entry.currentRemoved;
  return <div style={card} data-q-cctp-block data-q-cctp-status={entry.status}>
    <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}><b data-q-cctp-name>{entry.blockName}</b><NatureBadge nature={entry.nature} /><StatusBadge status={entry.status} /></div>
    <small className="muted" data-q-cctp-position>Emplacement : {entry.position}</small>
    {entry.currentText.length > 0 && <div style={preview} data-q-cctp-preview="current">{entry.changed && <small className="muted" style={{ display: "block", fontFamily: "inherit" }}>Avec la réponse enregistrée :</small>}{entry.currentText.map((t, i) => <p key={i} style={{ margin: "0 0 4px" }}>{t}</p>)}</div>}
    {entry.changed && <div style={{ ...preview, borderLeftColor: "#1f5c99", background: "#f8fbff" }} data-q-cctp-preview="simulated"><small className="muted" style={{ display: "block" }}>Avec la réponse testée :</small>
      {entry.simulatedText.length ? entry.simulatedText.map((t, i) => <p key={i} style={{ margin: "0 0 4px" }}>{t}</p>) : <p className="muted" style={{ margin: 0 }}>(ce passage disparaît du CCTP)</p>}</div>}
    {removed.length > 0 && <div style={{ ...preview, borderLeftColor: "#8a2d2d" }} data-q-cctp-removed><small className="muted" style={{ display: "block" }}>Texte retiré par cette réponse :</small>{removed.map((t, i) => <p key={i} style={{ margin: "0 0 4px", textDecoration: "line-through" }}>{t}</p>)}</div>}
    {entry.direct && <small className="muted" data-q-cctp-direct>Liaison rédactionnelle directe : la réponse est reprise telle quelle dans ce bloc.</small>}
    {entry.currentText.length > 0 && <button type="button" className="link-button" data-q-cctp-goto style={{ justifySelf: "start", padding: 0 }} onClick={() => gotoCctp(entry.currentText[0], onClose)}>Voir dans le CCTP</button>}
  </div>;
}

const Output = ({ item, kind }) => <div style={card} data-q-output={kind} data-q-output-status={item.status}><span>{item.label} <StatusBadge status={item.status} /></span>
  <small className="muted">{item.change === "REMOVES" ? "Retiré par cette réponse" : item.change === "MODIFIES" ? `Précise la description du poste : « ${item.newDescription || ""} »` : "Créé par cette réponse"}{item.detail ? ` · ${item.detail}` : ""}{item.unit ? ` · unité ${item.unit}` : ""}</small>
  {item.reason && <small className="muted">{item.reason}</small>}</div>;

/** Onglet « Impact métier ». */
export function QuestionConsequencesPanel({ consequences, onClose }) {
  const { data, error, loading, value, setValue, reset, isCurrent, target, setTarget } = consequences;
  if (error) return <p className="err" role="alert" data-question-impact-metier data-impact-missing>{String(error)}</p>;
  if (!data) return <p className="muted" data-question-impact-metier>Chargement de l’impact…</p>;
  const mod = Object.fromEntries(data.modules.map((m) => [m.module, m]));
  const example = data.rules.engine.find((r) => r.then.some((e) => e.module === "cctp" && e.text?.length));
  return <div data-question-impact-metier data-q-impact-source="engine" data-q-loading={loading ? "1" : "0"} style={grid}>
    <section data-q-simulation style={{ border: "1px solid #dfe6df", borderRadius: 10, padding: 10, background: "#f8faf7", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8, minWidth: 0 }}>
      <b>Simulation : tester une réponse</b>
      {data.targets.length > 1 && <div className="pl-multi" data-q-sim-targets><small className="muted">Ouvrage</small><div className="pl-chips" style={{ marginTop: 2 }}>{data.targets.map((t) => <button type="button" key={t.id} className={t.id === target ? "on" : ""} aria-pressed={t.id === target} data-q-sim-target={t.id} onClick={() => setTarget(t.id)} style={{ padding: "5px 10px" }}>{t.label}</button>)}</div></div>}
      {data.targets.length === 1 && data.scope !== "project" && <small className="muted" data-q-sim-target-label>Ouvrage : {data.targetLabel}</small>}
      {data.probeWork && <small className="muted" data-q-probe-work>Ce projet n’a pas d’ouvrage concerné : l’aperçu est calculé sur un ouvrage d’essai.</small>}
      <AnswerInput type={data.answerType} options={data.open ? [] : data.options} value={value} onChange={setValue} example={data.measure?.example} />
      {data.measure?.message && <small role="status" data-q-measure-message style={{ color: "#8a2d2d" }}>{data.measure.message}</small>}
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <small className="muted" style={{ flex: "1 1 180px" }} data-q-sim-note>Réponse enregistrée : <b data-q-sim-current>{data.info.currentText || "non renseignée"}</b>. Rien n’est enregistré ici, le projet n’est pas modifié.</small>
        <button type="button" className="secondary" data-q-sim-reset disabled={isCurrent} onClick={reset}>Réinitialiser</button></div>
    </section>
    {data.waitingText && isCurrent && <p data-q-waiting style={{ margin: 0 }}>{data.waitingText}</p>}
    <Section edit={consequences.edit} title="CCTP" module="cctp" mod={mod.cctp} simulating={!isCurrent}>
      {data.cctp.length ? data.cctp.map((entry, i) => <CctpEntry key={i} entry={entry} onClose={onClose} />)
        : <>{<p className="muted" style={{ margin: 0 }} data-q-empty="cctp">{mod.cctp.status === "TO_IMPLEMENT" ? "Aucune réponse ne change le texte du CCTP : le rédacteur ne lit pas encore cette question." : mod.cctp.status === "CONDITIONAL" ? (data.waitingText && isCurrent ? mod.cctp.text : `Avec la réponse actuelle, le CCTP de ce projet ne change pas. ${mod.cctp.text}`) : "Aucun impact direct sur le CCTP."}</p>}
          {mod.cctp.status === "CONDITIONAL" && example && (() => { const e = example.then.find((x) => x.module === "cctp" && x.text?.length); return <div style={card} data-q-cctp-example><small className="muted">{example.open ? `Exemple (simulation, rien n’est enregistré) avec « ${example.example} »` : `Exemple calculé par le moteur — ${example.if}`}</small><b>{e.blockName} <NatureBadge nature={e.nature} /></b><small className="muted">Emplacement : {e.position}</small><div style={preview}>{e.text.map((t, i) => <p key={i} style={{ margin: "0 0 4px" }}>{t}</p>)}</div></div>; })()}</>}
      {data.explanation?.effect && <details data-q-explanation><summary style={{ cursor: "pointer", fontSize: 13 }} className="muted">Explication métier (référentiel)</summary><p className="muted" style={{ margin: "4px 0 0", fontSize: 13 }}>{data.explanation.effect}{data.explanation.section ? ` — Bloc : ${data.explanation.section}` : ""}</p></details>}
    </Section>
    {["dpgf", "planning", "control"].map((name) => <Section edit={consequences.edit} key={name} title={MODULE_TITLE[name]} module={name} mod={mod[name]} simulating={!isCurrent}>
      {data[name].length ? data[name].map((item) => <Output key={item.key} item={item} kind={name} />)
        : <p className="muted" style={{ margin: 0 }} data-q-empty={name}>{mod[name].status === "TO_IMPLEMENT" ? `${mod[name].text}${mod[name].declaredEffect ? ` (Déclaré : ${mod[name].declaredEffect})` : ""}` : mod[name].status === "CONDITIONAL" ? (data.waitingText && isCurrent ? mod[name].text : `Rien avec la réponse actuelle. ${mod[name].text}`) : "Aucun impact direct."}</p>}</Section>)}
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
      {dependents.length ? <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>{dependents.map((d) => <li key={d.id} data-q-dependent={d.id}>{d.label} <small className="qe-sub">— affichée si {d.condition}</small></li>)}</ul> : <span className="qe-sub">Aucune question ne dépend de cette réponse.</span>}</section>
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
