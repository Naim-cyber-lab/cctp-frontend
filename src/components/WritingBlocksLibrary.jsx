import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, getQuestionnaireCatalog, getWritingBlocks, listProjectsForBlocks, previewWritingBlockOverride, publishWritingBlockOverride, restoreWritingBlock, saveWritingBlockOverride } from "../api/client";
import { AgencyWritings } from "./AgencyWritings";

/** Bibliothèque › Ouvrages & rédaction › Blocs de rédaction : les textes Standard Calepin du CCTP Plâtrerie et les dérogations de l'agence.
 *  Le Standard n'est jamais modifié : une dérogation (brouillon → publiée) remplace le texte d'un paragraphe complet dans les chapitres que l'agence (re)génère. */
/** Différences mot à mot (plus longue sous-suite commune) : les mots absents de la nouvelle version sont barrés, les mots ajoutés surlignés. */
function diffWords(before, after) {
  const a = String(before || "").match(/\S+\s*/g) || [], b = String(after || "").match(/\S+\s*/g) || [];   // chaque mot garde son espace final : les barrés et les ajouts restent lisibles
  const t = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { out.push({ same: a[i] }); i += 1; j += 1; } else if (t[i + 1][j] >= t[i][j + 1]) { out.push({ del: a[i] }); i += 1; } else { out.push({ add: b[j] }); j += 1; } }
  while (i < a.length) { out.push({ del: a[i] }); i += 1; }
  while (j < b.length) { out.push({ add: b[j] }); j += 1; }
  return out;
}
const VARIABLES = { nature: "Nature de l’opération", dest: "Destination du bâtiment", article_title_text: "Nom de l’ouvrage" };
const prettyVar = (name) => { if (VARIABLES[name]) return VARIABLES[name]; const text = String(name).replace(/_/g, " ").toLowerCase(); return text.charAt(0).toUpperCase() + text.slice(1); };
/** Valeurs techniques (cotes, classements, normes) du Standard absentes du nouveau texte, et celles qui s'y ajoutent : à relire avant de publier. */
const TECHNICAL = /\b\d+(?:[.,]\d+)?\s*(?:mm|cm|m²|m2|ml|m|db|kg|h|jours?|%)(?![a-zà-ÿ])|\b(?:r?ei|cf|pf)\s*\d+|\b(?:dtu|nf(?:\s?en)?|ba)\s?[\d.]+/gi;
function technicalChanges(before, after) {
  const values = (text) => new Set((String(text || "").match(TECHNICAL) || []).map((one) => one.replace(/\s+/g, " ").toLowerCase()));
  const old = values(before), now = values(after);
  return { removed: [...old].filter((one) => !now.has(one)), added: [...now].filter((one) => !old.has(one)) };
}
const MODE_LABEL = { REPLACE: "Texte remplacé", COMPLETE: "Texte complété", DISABLE: "Bloc masqué" };
const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "");

export function WritingBlocksLibrary({ query = "", canPublish = true, focusKey = "", hideClauses = false, fixedDocument = "" }) {
  const [data, setData] = useState(null);
  const [section, setSection] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [open, setOpen] = useState({});
  const [editing, setEditing] = useState(null);   // { id, text }
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");
  const [activation, setActivation] = useState("");
  const [hist, setHist] = useState(null);   // LIB-008 : { id, data, diff: version affichée en différences }
  const [documentKind, setDocumentKind] = useState(fixedDocument || (String(focusKey || "").startsWith("NOTICE.") ? "notice" : "cctp"));   // NOTICE-LIB-001 : « Blocs CCTP » | « Blocs Notice travaux » (même bibliothèque, mêmes objets)
  const [projects, setProjects] = useState([]);
  const [test, setTest] = useState(null);       // { id, projectId, result } : « Tester sur un projet » (aperçu avant / après, rien n'est enregistré)
  const [review, setReview] = useState(null);   // { id } : revue d'impact avant publication
  useEffect(() => { listProjectsForBlocks().then((list) => setProjects((list || []).filter((p) => (p.selected || []).includes("06")))).catch(() => setProjects([])); }, []);
  const [questions, setQuestions] = useState([]), [writings, setWritings] = useState(false), [taken, setTaken] = useState(null), area = useRef(null);   // LIB-UX-07
  useEffect(() => { getQuestionnaireCatalog().then((catalog) => setQuestions((catalog.questions || []).filter((question) => /^Q-[PR]\d+$/.test(question.id) && String(question.options || "").includes(";")))).catch(() => {}); }, []);
  useEffect(() => { setWritings(false); setTaken(null); setTest(null); }, [editing?.id]);
  const insertVariable = (name) => { const field = area.current, text = editing.text || "", at = field ? field.selectionStart : text.length, end = field ? field.selectionEnd : at; setEditing({ ...editing, text: `${text.slice(0, at)}{${name}}${text.slice(end)}` }); window.setTimeout(() => { field?.focus(); field?.setSelectionRange(at + name.length + 2, at + name.length + 2); }, 0); };
  const load = useCallback(() => getWritingBlocks({ q: query.trim(), section, origin, activation, document: documentKind }).then((result) => { setData(result); setError(""); }).catch((e) => setError(e.message || "Blocs indisponibles.")), [query, section, origin, activation, documentKind]);
  useEffect(() => { load(); }, [load]);
  // Fermeture de l'éditeur (croix, clic à l'extérieur, Échap) : on prévient avant de perdre une modification non enregistrée.
  const closeEditor = useCallback(() => {
    if (editing && ((editing.text ?? "") !== (editing.baseText ?? "") || (editing.mode || "REPLACE") !== (editing.baseMode || "REPLACE")) && !window.confirm("Des modifications n’ont pas été enregistrées.\nQuitter sans enregistrer ?")) return;
    setEditing(null);
  }, [editing]);
  useEffect(() => {
    if (!editing) return undefined;
    const onKey = (event) => { if (event.key === "Escape") closeEditor(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [editing, closeEditor]);
  const act = async (fn, done) => { setBusy(true); setError(""); setMessage(""); try { await fn(); await load(); setMessage(done); } catch (e) { setError(e.message || "Action impossible."); } finally { setBusy(false); } };
  if (error && !data) return <p className="err" role="alert" data-writing-blocks-error>{error}</p>;
  if (!data) return <p className="pln-muted" data-writing-blocks-loading>Chargement des blocs de rédaction…</p>;
  const isNotice = documentKind === "notice";
  const shown = isNotice ? data.blocks.filter((block) => block.kind === "static") : data.blocks;   // Notice : les morceaux de phrases dynamiques ne se personnalisent pas seuls
  const hiddenPieces = isNotice ? data.blocks.length - shown.length : 0;
  const grouped = shown.reduce((acc, block) => ({ ...acc, [block.section]: [...(acc[block.section] || []), block] }), {});
  return <section data-writing-blocks data-writing-blocks-document={documentKind}>
    {!fixedDocument && <div role="tablist" data-writing-blocks-documents style={{ display: "flex", gap: 6, margin: "0 0 8px" }}>{[["cctp", "Blocs CCTP"], ["notice", "Blocs Notice travaux"]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={documentKind === id} className={documentKind === id ? "primary" : "secondary"} data-writing-blocks-document={id} onClick={() => { setDocumentKind(id); setSection(""); setEditing(null); setData(null); }}>{label}</button>)}</div>}
    <p className="pln-muted">Les textes que Calepin utilise pour rédiger {isNotice ? "la notice" : "le CCTP Plâtrerie"}. Le Standard Calepin n’est jamais modifié : vous pouvez adapter un paragraphe complet pour votre agence. Votre texte s’applique aux chapitres que vous (re)générez ; <b>les CCTP déjà rédigés ne changent pas</b>.</p>
    {error && <div className="err" role="alert" data-writing-blocks-error>{error}</div>}
    {message && <p className="ok" role="status" data-writing-blocks-message>{message}</p>}
    <div data-writing-blocks-filters style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "8px 0", alignItems: "center" }}><small className="muted">Mode d’utilisation :</small>
      {[["", "Tous"], ["CALEPIN_STANDARD", "Standard Calepin"], ["AGENCY", "Personnalisés par l’agence"]].map(([id, label]) => <button key={id || "all"} type="button" className={origin === id ? "primary" : "secondary"} data-writing-blocks-origin={id || "all"} onClick={() => setOrigin(id)}>{label}</button>)}
      <span className="muted" style={{ alignSelf: "center" }}>·</span>
      {[["", "Tous les modes"], ["ALWAYS", "Toujours inclus"], ["CONDITIONAL", "Ajoutés selon le projet"]].map(([id, label]) => <button key={id || "any"} type="button" className={activation === id ? "primary" : "secondary"} data-writing-blocks-activation={id || "any"} onClick={() => setActivation(id)}>{label}</button>)}
    </div>
    <label>Section <select data-writing-blocks-section value={section} onChange={(e) => setSection(e.target.value)}><option value="">Toutes les sections ({shown.length})</option>{(data.sections || []).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
    {!shown.length && <p className="pln-muted" data-writing-blocks-empty>Aucun bloc ne correspond à cette recherche.</p>}
    {isNotice && hiddenPieces > 0 && <p className="pln-muted" data-notice-pieces-note>{hiddenPieces} morceaux de phrases construites à partir de vos réponses ne sont pas listés : ils se personnalisent avec la phrase entière qui les contient.</p>}
    {!hideClauses && (data.clauses || []).length > 0 && <div data-writing-clauses style={{ marginTop: 12 }}>
      <h3>Clauses de l’agence <small className="muted">({data.clauses.length})</small></h3>
      <p className="pln-muted">Créées et validées dans « Clauses » ; présentées ici avec les blocs Calepin pour voir tout ce qui compose vos CCTP. Elles sont proposées au MOE, jamais insérées seules.</p>
      <ul className="plain-list" style={{ display: "grid", gap: 8 }}>{data.clauses.map((clause) => <li key={clause.id} className="card" data-agency-clause={clause.id} data-activation={clause.activation}>
        <b>{clause.label}</b>
        <p style={{ margin: "4px 0" }}>{clause.text.length > 220 ? `${clause.text.slice(0, 220)}…` : clause.text}</p>
        <small className="muted" data-clause-scope>{clause.originLabel} · {clause.lotLabel} · {clause.familyLabel} · {clause.section} · version {clause.version} · {clause.status === "validated" ? "validée" : clause.status === "rejected" ? "refusée" : "à valider"}</small>
        <small className="muted" data-clause-activation style={{ display: "block" }}>{clause.activationLabel}{clause.tags.length ? ` · étiquettes : ${clause.tags.join(", ")}` : ""}</small></li>)}</ul></div>}
    {Object.entries(grouped).map(([title, blocks]) => <div key={title} data-writing-blocks-group={title} style={{ marginTop: 12 }}>
      <h3>{title} <small className="muted">({blocks.length})</small></h3>
      {isNotice && <><p className="muted" data-notice-activation style={{ margin: "2px 0" }}>{blocks[0].blockActivation}</p>
        <details data-notice-data><summary>Voir les données utilisées</summary><p style={{ margin: "4px 0" }}>Alimenté par : {(blocks[0].blockData || []).length ? blocks[0].blockData.join(" ; ") : "aucune réponse (texte fixe)"}.</p>{(blocks[0].blockQids || []).length > 0 && <small className="muted" data-notice-qids>Questions : {blocks[0].blockQids.join(", ")}</small>}</details></>}
      <ul className="plain-list" style={{ display: "grid", gap: 8 }}>{blocks.map((block) => <li key={block.id} className="card" data-focused={focusKey && focusKey === block.id ? "true" : "false"} ref={focusKey && focusKey === block.id ? (node) => node?.scrollIntoView?.({ block: "center" }) : undefined} data-writing-block={block.id} data-origin={block.origin} data-reachable={block.reachable ? "true" : "false"} data-editable={block.editable ? "true" : "false"} style={{ padding: 10 }}>
        <span className={`canon-badge ${block.origin === "AGENCY" ? "agency" : ""}`} data-writing-kind-badge="block" style={{ fontSize: 11 }}>Bloc automatique · {block.origin === "AGENCY" ? "Personnalisé agence" : "Standard Calepin"}</span>
        <p style={{ margin: 0 }}>{open[block.id] || block.text.length <= 220 ? block.text : `${block.text.slice(0, 220)}…`}</p>
        <small className="muted" data-writing-block-meta>{block.originLabel} · version {block.version} · {block.status}</small>
        <small className="muted" data-writing-block-activation style={{ display: "block" }}>{block.activationLabel}</small>
        <small className="muted" data-writing-block-trace style={{ display: "block" }}>Utilisé dans : {title}</small>
        {block.draft && <small data-writing-block-draft style={{ display: "block" }}><b>Brouillon en cours</b> (version {block.draft.version}) : pas encore appliqué.</small>}
        {block.standardChanged && <small className="err" data-writing-block-standard-changed style={{ display: "block" }}>Le texte Standard a évolué depuis votre adaptation : relisez-la.</small>}
        {editing?.id === block.id
          ? <><div data-writing-block-backdrop aria-hidden="true" onClick={closeEditor} style={{ position: "fixed", inset: 0, background: "rgba(20,30,25,.28)", zIndex: 1299 }} /><div className="inline-drawer" role="dialog" aria-label="Modifier le bloc" data-writing-block-editor style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(520px, 100vw)", boxSizing: "border-box", background: "var(--paper, #fff)", boxShadow: "-4px 0 24px rgba(0,0,0,.18)", padding: 16, overflowY: "auto", zIndex: 1300, display: "grid", gap: 8, alignContent: "start" }}>
            <header style={{ position: "sticky", top: -16, background: "var(--paper, #fff)", margin: "-16px -16px 0", padding: "16px 16px 8px", zIndex: 2, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}><div style={{ minWidth: 0 }}><small className="eyebrow">Modifier le bloc</small><h3 style={{ margin: "2px 0" }}>{block.section}</h3><span className={`canon-badge ${block.origin === "AGENCY" ? "agency" : ""}`} style={{ fontSize: 11 }}>{block.originLabel}</span></div><button type="button" className="secondary" aria-label="Fermer" data-writing-block-editor-close onClick={closeEditor} style={{ flex: "0 0 auto", width: 34, height: 34, padding: 0, display: "grid", placeItems: "center", lineHeight: 1, fontSize: 20 }}>×</button></header>
            {block.kind === "template" && <small className="muted" data-writing-block-variables style={{ display: "block" }}>Ce paragraphe contient des informations du projet : {block.variables.map(prettyVar).join(", ")}. Gardez-les dans votre texte, leur valeur vient toujours du projet.</small>}
            <p className="muted" data-writing-block-when style={{ margin: 0, fontSize: 13 }}><b>Quand ce texte est-il écrit ?</b> {String(block.blockActivation || block.activationLabel).replace(" (présent dans tous les cas de test)", "").replace(/\.$/, "")}. Modifier le texte ne change pas cette règle.</p>
            <div data-writing-block-modebar style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><b>{(editing.mode || "REPLACE") === "DISABLE" ? "Bloc masqué" : editing.mode === "COMPLETE" ? "Texte ajouté après le bloc" : "Modifier le texte"}</b><details data-writing-block-more style={{ position: "relative" }}><summary aria-label="Autres actions" style={{ cursor: "pointer", listStyle: "none", padding: "2px 10px" }}>…</summary><fieldset data-writing-block-mode role="menu" style={{ position: "absolute", right: 0, zIndex: 5, background: "#fff", border: "1px solid #cfd9d4", borderRadius: 8, padding: 6, display: "grid", gap: 4, minWidth: 220 }}>
              {[["REPLACE", "Modifier le texte"], ["COMPLETE", "Ajouter un bloc après"], ["DISABLE", "Masquer ce bloc"]].map(([value, label]) => <label key={value} className="inline-check"><input type="radio" name={`mode-${block.id}`} data-writing-block-mode-option={value} checked={(editing.mode || "REPLACE") === value} onChange={() => setEditing({ ...editing, mode: value, text: value === "REPLACE" && !editing.text ? block.text : editing.text })} /> {label}</label>)}</fieldset></details></div>
            {(editing.mode || "REPLACE") !== "DISABLE" && <textarea ref={area} rows={6} style={{ boxSizing: "border-box", width: "100%", minHeight: 140, padding: 10, font: "inherit", lineHeight: 1.5 }} data-writing-block-text value={editing.text} onChange={(e) => setEditing({ ...editing, text: e.target.value })} aria-label="Texte de votre agence pour ce paragraphe" />}
            {(editing.mode || "REPLACE") !== "DISABLE" && block.kind === "template" && <div data-writing-block-insert style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", fontSize: 13 }}><span>Insérer une information du projet :</span>{block.variables.map((name) => <button key={name} type="button" className="secondary" data-writing-block-insert-variable={name} onClick={() => insertVariable(name)}>{prettyVar(name)}</button>)}</div>}
            {(editing.mode || "REPLACE") === "REPLACE" && block.kind === "template" && block.variables.some((name) => !editing.text.includes(`{${name}}`)) && <p className="err" role="alert" data-writing-block-variables-missing style={{ margin: 0 }}>Il manque : {block.variables.filter((name) => !editing.text.includes(`{${name}}`)).map(prettyVar).join(", ")}. Remettez cette information avant d’enregistrer.</p>}
            {(editing.mode || "REPLACE") !== "DISABLE" && (writings ? <AgencyWritings blockId={block.id} onClose={() => setWritings(false)} onUse={(row) => { if (editing.text.trim() && editing.text !== editing.baseText && !window.confirm("Votre texte actuel sera remplacé par l’ancien texte.\nContinuer ?")) return; setEditing({ ...editing, text: row.text }); setTaken(row); setWritings(false); }} /> : <button type="button" className="secondary" data-writing-block-reuse onClick={() => setWritings(true)} style={{ justifySelf: "start" }}>Reprendre une rédaction de mon agence</button>)}
            {taken && !writings && <p className="muted" data-writing-block-taken style={{ margin: 0, fontSize: 13 }}>Texte repris de « {taken.document} »{taken.page ? `, page ${taken.page}` : ""}. Relisez-le : il n’est pas encore enregistré.</p>}
            {(() => { if ((editing.mode || "REPLACE") === "DISABLE") return null; const change = technicalChanges(block.standardText, editing.mode === "COMPLETE" ? `${block.standardText} ${editing.text}` : editing.text); return change.removed.length + change.added.length ? <p role="alert" data-writing-block-technical style={{ margin: 0, padding: "9px 12px", borderRadius: 9, background: "#fff7e3", fontSize: 13 }}><b>Cette modification peut changer une prescription technique.</b>{change.removed.length > 0 && <> Valeurs retirées : {change.removed.join(", ")}.</>}{change.added.length > 0 && <> Valeurs ajoutées, qui s’appliqueront à tous les projets concernés : {change.added.join(", ")}.</>}</p> : null; })()}
            <details data-writing-block-compare><summary>Voir les différences</summary><section data-writing-block-diff style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <div><b>AVANT — Standard Calepin</b><p style={{ margin: 0 }} className="muted">{block.standardText}</p></div>
              <div><b>APRÈS — Version de votre agence</b><p style={{ margin: 0 }}>{(editing.mode || "REPLACE") === "DISABLE" ? "Ce paragraphe ne sera pas écrit." : (editing.mode === "COMPLETE" ? `${block.standardText} ${editing.text}` : editing.text) || "…"}</p></div>
            </section></details>
            <div data-writing-block-test style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <label>Tester sur un projet <select data-writing-block-test-project value={test?.id === block.id ? test.projectId : ""} onChange={(e) => setTest({ id: block.id, projectId: e.target.value, result: null })}><option value="">Choisir un projet</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
              <button type="button" className="secondary" data-writing-block-test-run disabled={busy || !(test?.id === block.id && test.projectId)} onClick={() => act(async () => { const result = await previewWritingBlockOverride(block.id, { project_id: test.projectId, mode: editing.mode || "REPLACE", text: editing.text || "", answers: test.question && test.value ? { [test.question]: test.value } : {} }); setTest({ ...test, result }); }, "Aperçu calculé : rien n’est enregistré.")}>Voir le résultat</button>
              {test?.id === block.id && test.projectId && questions.length > 0 && <label>Essayer une autre réponse <select data-writing-block-test-question value={test.question || ""} onChange={(e) => setTest({ ...test, question: e.target.value, value: "", result: null })} style={{ maxWidth: "100%" }}><option value="">Garder les réponses du projet</option>{questions.map((question) => <option key={question.id} value={question.id}>{question.label}</option>)}</select></label>}
              {test?.id === block.id && test.question && <label>Réponse <select data-writing-block-test-answer value={test.value || ""} onChange={(e) => setTest({ ...test, value: e.target.value, result: null })}><option value="">Choisir</option>{String(questions.find((question) => question.id === test.question)?.options || "").split(";").map((option) => option.trim()).filter(Boolean).map((option) => <option key={option}>{option}</option>)}</select></label>}
            </div>
            {test?.id === block.id && test.result && <section data-writing-block-test-result className="muted" style={{ fontSize: 13 }}>
              <p style={{ margin: 0 }}>{test.result.message}</p>
              {test.result.changed && <><p style={{ margin: "4px 0 0" }}><b>Avant :</b> {test.result.before.join(" / ") || "—"}</p><p style={{ margin: 0 }}><b>Après :</b> {test.result.after.join(" / ") || "—"}</p></>}
              <p style={{ margin: "4px 0 0" }}><b>Impact :</b> {test.result.impact.text}</p></section>}
            <div data-writing-block-footer style={{ position: "sticky", bottom: 0, background: "var(--paper, #fff)", padding: "8px 0", display: "flex", gap: 8, justifyContent: "flex-end" }}><button type="button" className="link-button" data-writing-block-cancel onClick={closeEditor}>Annuler</button> <button type="button" className="primary" data-writing-block-save disabled={busy || ((editing.mode || "REPLACE") === "REPLACE" && (editing.text.trim().length < 20 || editing.text.trim() === block.standardText.trim())) || (editing.mode === "COMPLETE" && editing.text.trim().length < 5)}
              onClick={() => act(async () => { await saveWritingBlockOverride(block.id, editing.text, editing.mode || "REPLACE"); setEditing(null); }, "Brouillon enregistré. Publiez-le pour l’appliquer aux prochains chapitres générés.")}>Enregistrer le brouillon</button></div></div></>
          : <span className="pln-inline" data-writing-block-actions style={{ marginTop: 8, paddingTop: 8, borderTop: "1px solid #eef0ec", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {block.editable
              ? <button type="button" className="primary" style={{ padding: "5px 12px", fontSize: 13 }} data-writing-block-edit onClick={() => { const mode = block.draft?.mode || block.override?.mode || "REPLACE"; const text = block.draft ? block.draft.text : (block.override && block.override.mode !== "REPLACE" ? "" : block.text); setEditing({ id: block.id, mode, text, baseMode: mode, baseText: text }); }}>{block.origin === "AGENCY" ? "Modifier la version de mon agence" : "Adapter pour mon agence"}</button>
              : <small className="muted" data-writing-block-not-editable title="Ce paragraphe est mêlé à une phrase qui contient des informations du projet, ou son effet n’a pas pu être vérifié : le remplacer seul casserait la phrase.">Non modifiable seul</small>}
            {block.text.length > 220 && <button type="button" className="secondary" style={{ padding: "5px 10px", fontSize: 13 }} data-writing-block-toggle aria-expanded={!!open[block.id]} onClick={() => setOpen({ ...open, [block.id]: !open[block.id] })}>{open[block.id] ? "Réduire le paragraphe" : "Voir le paragraphe complet"}</button>}
            {block.draft && canPublish && <button type="button" className="secondary" style={{ padding: "5px 10px", fontSize: 13 }} data-writing-block-publish disabled={busy} onClick={() => setReview({ id: block.id })}>Relire l’impact et publier</button>}
            {review?.id === block.id && <section data-writing-block-review className="card" style={{ flexBasis: "100%" }}>
              <p style={{ margin: 0 }}><b>Revue avant publication</b> — {({ REPLACE: "remplace", COMPLETE: "complète", DISABLE: "désactive" })[block.draft?.mode || "REPLACE"]} ce paragraphe pour votre agence.</p>
              <p className="muted" style={{ margin: "4px 0" }}>AVANT : {block.standardText}</p>
              <p style={{ margin: "4px 0" }}>APRÈS : {block.draft?.mode === "DISABLE" ? "paragraphe non écrit" : block.draft?.mode === "COMPLETE" ? `${block.standardText} ${block.draft.text}` : block.draft?.text}</p>
              <p className="muted" style={{ margin: "4px 0" }}>Impact : s’applique aux chapitres que vous (re)générez ; les CCTP déjà rédigés et les projets gelés ne changent pas.</p>
              <button type="button" className="secondary" onClick={() => setReview(null)}>Retour</button> <button type="button" className="primary" data-writing-block-publish-confirm disabled={busy} onClick={() => act(async () => { await publishWritingBlockOverride(block.id); setReview(null); }, "Publié pour votre agence. Les CCTP déjà rédigés ne sont pas modifiés.")}>Publier</button></section>}
            <details className="wb-more" data-writing-block-more-actions style={{ position: "relative" }}><summary aria-label="Autres actions" title="Autres actions" style={{ cursor: "pointer", listStyle: "none", padding: "3px 10px", border: "1px solid #cfd9d4", borderRadius: 8, fontSize: 15, lineHeight: 1.2 }}>…</summary>
              <div role="menu" style={{ position: "absolute", left: 0, top: "110%", zIndex: 5, background: "#fff", border: "1px solid #cfd9d4", borderRadius: 8, padding: 6, display: "grid", gap: 2, minWidth: 210, boxShadow: "0 6px 18px rgba(0,0,0,.12)", textAlign: "left" }}>
            {block.origin === "AGENCY" && canPublish && <button type="button" className="link-button" data-writing-block-restore disabled={busy} onClick={() => act(() => restoreWritingBlock(block.id), "Standard Calepin rétabli pour ce paragraphe.")}>Rétablir le Standard</button>}
            <button type="button" className="link-button" data-writing-block-history-toggle onClick={() => (hist?.id === block.id ? setHist(null) : apiFetch(`/writing-blocks/${encodeURIComponent(block.id)}/history`).then((data) => setHist({ id: block.id, data, diff: null })).catch((e) => setError(e.message || "Historique indisponible.")))}>{hist?.id === block.id ? "Masquer l’historique" : "Voir l’historique"}</button></div></details>
            {hist?.id === block.id && <section data-writing-block-history className="card" style={{ flexBasis: "100%", display: "grid", gap: 8 }}>
              <b>Historique des versions</b>
              <article data-history-standard style={{ borderTop: "1px solid #eef0ec", paddingTop: 6 }}><span className="canon-badge" style={{ fontSize: 11 }}>Standard Calepin · immuable</span><p style={{ margin: "4px 0" }} className="muted">{hist.data.standard.text}</p></article>
              {hist.data.versions.length === 0 && <p className="muted" data-history-empty>Aucune personnalisation de votre agence : le Standard Calepin s’applique.</p>}
              {hist.data.versions.map((v) => <article key={v.version} data-history-version={v.version} data-status={v.status} style={{ borderTop: "1px solid #eef0ec", paddingTop: 6 }}>
                <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}><b>Version {v.version}</b><span className={`canon-badge ${v.status === "PUBLISHED" ? "agency" : ""}`} style={{ fontSize: 11 }}>{v.statusLabel}</span><small className="muted">{MODE_LABEL[v.mode] || v.mode} · {v.publishedAt ? `publiée le ${fmtDate(v.publishedAt)}${v.publishedBy ? ` par ${v.publishedBy}` : ""}` : `créée le ${fmtDate(v.createdAt)}${v.createdBy ? ` par ${v.createdBy}` : ""}`}</small>{v.standardChanged && <small className="err">Le Standard a évolué depuis cette version.</small>}</span>
                <p style={{ margin: "4px 0" }}>{v.mode === "DISABLE" ? "Ce paragraphe n’est pas écrit." : v.effectiveText}</p>
                {hist.diff === v.version && <p data-history-diff style={{ margin: "4px 0", fontSize: 13 }}><small className="muted" style={{ display: "block" }}>Standard Calepin → version {v.version}</small>{diffWords(hist.data.standard.text, v.effectiveText).map((part, index) => part.del !== undefined ? <del key={index} style={{ background: "#fde8e8" }}>{part.del}</del> : part.add !== undefined ? <ins key={index} style={{ background: "#e3f4e8", textDecoration: "none" }}>{part.add}</ins> : <span key={index}>{part.same}</span>)}</p>}
                <span style={{ display: "flex", gap: 8 }}><button type="button" className="link-button" data-history-diff-toggle onClick={() => setHist({ ...hist, diff: hist.diff === v.version ? null : v.version })}>{hist.diff === v.version ? "Masquer les différences" : "Voir les différences"}</button>
                  {canPublish && v.status !== "DRAFT" && <button type="button" className="link-button" data-history-restore disabled={busy} onClick={() => act(async () => { await apiFetch(`/writing-blocks/${encodeURIComponent(block.id)}/history/${v.version}/draft`, { method: "POST", body: JSON.stringify({}) }); setHist(null); }, `La version ${v.version} est reprise en brouillon : publiez-la pour l’appliquer.`)}>Reprendre cette version en brouillon</button>}</span></article>)}
            </section>}
          </span>}
      </li>)}</ul>
    </div>)}
  </section>;
}
