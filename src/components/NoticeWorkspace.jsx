import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Download, Eye, Info, X } from "lucide-react";
import { apiFetch, downloadCanonicalNotice } from "../api/client";
import "../notice-workspace.css";

const SECTION_STATE = { TO_REVIEW: "À relire", EDITED: "Modifié, à valider", VALIDATED: "Relu", SOURCE_CHANGED: "À relire de nouveau", EMPTY: "Sans contenu" };
const errorText = (e) => e?.detail?.message || e?.message || "Une erreur est survenue";
const PENDING = "calepin.noticeSection";

/** Ouvre le chapitre qui contient un bloc de la notice, même si l'écran n'est pas encore affiché. */
export function openNoticeSection(id) {
  try { sessionStorage.setItem(PENDING, id); } catch { /* la navigation marche sans mémoire de session */ }
  window.dispatchEvent(new CustomEvent("calepin:notice-section", { detail: { id } }));
}

function NoticeBlocks({ blocks }) {
  return blocks.map((b, n) => b.type === "heading" ? <h5 key={n}>{b.text}</h5>
    : b.type === "table" ? <div key={n} className="notice-table-wrap" data-notice-table>{b.title && <b>{b.title}</b>}<table className="notice-table"><thead><tr>{b.columns.map((c, k) => <th key={k}>{c}</th>)}</tr></thead><tbody>{b.rows.map((row, r) => <tr key={r}>{row.map((cell, k) => (k === 0 ? <th key={k} scope="row">{cell}</th> : <td key={k}>{cell}</td>))}</tr>)}</tbody></table></div>
      : b.type === "list" ? <div key={n}>{b.title && <b>{b.title}</b>}<ul>{b.items.map((x, k) => <li key={k}>{x}</li>)}</ul></div> : <p key={n}>{b.text}</p>);
}
const flat = (section) => section.blocks.flatMap((block) => (block.type === "table" ? [...(block.title ? [block.title] : []), ...block.rows.map((row) => `• ${row.join(" — ")}`)] : block.type === "list" ? [...(block.title ? [block.title] : []), ...block.items.map((item) => `• ${item}`)] : [block.text || ""])).join("\n");

/** Tout ce qui reste avant de valider le livrable, au même endroit. */
function Preparation({ value, open, onChapter, goTab, onClose }) {
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const down = (event) => { if (!box.current?.contains(event.target) && !event.target.closest?.("[data-notice-readiness]")) onClose(); };
    const key = (event) => { if (event.key === "Escape") onClose(); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null;
  const go = (item) => { if (item.view === "notice") onChapter("conclusion"); else goTab?.(item.view); };
  const Group = ({ title, name, items }) => items.length > 0 && <section data-preparation-group={name}><h4>{title}</h4><ul>{items.map((item, k) => <li key={k}><span>{item.text}{item.changed ? " (le contenu a changé)" : ""}</span>{(item.id || item.view) && <button type="button" className="link-button" onClick={() => { onClose(); if (item.id) onChapter(item.id); else go(item); }}>{item.id ? "Relire" : "Ouvrir"}</button>}</li>)}</ul></section>;
  return <div className="nw-prep" ref={box} role="dialog" aria-label="Préparation de la notice" data-notice-preparation>
    <header><b>{value.ready ? "La notice est prête" : "Avant de valider et d’exporter"}</b><button type="button" className="icon-button" aria-label="Fermer" onClick={onClose}><X size={16} /></button></header>
    <Group title="Chapitres à relire" name="chapters" items={value.chapters} />
    <Group title="Informations nécessaires" name="info" items={value.info} />
    <Group title="Contrôles à corriger" name="controls" items={value.controls} />
    <Group title="Informations qui se contredisent" name="incoherences" items={value.incoherences} />
    <section data-preparation-group="decision"><h4>Décision du maître d’œuvre</h4><ul><li><span>{value.decision.text}</span>{value.decision.state !== "VALIDATED" && <button type="button" className="link-button" onClick={() => { onClose(); onChapter("conclusion"); }}>Ouvrir</button>}</li></ul></section>
    <p className="muted">Un brouillon peut être exporté à tout moment.</p>
  </div>;
}

/** Choix du scénario : complète l'avis, sans seconde validation. */
function ChosenScenario({ state, update, editable, enums, labels, locked }) {
  const d = state.decision || {}, off = !editable || locked;
  const set = (key) => (e) => update((s) => { s.decision[key] = e.target.value || null; s.decision.status = s.decision.scenario_id || s.decision.decision_type ? "PROPOSED" : "UNDECIDED"; s.decision.validated_by_moe = false; });
  return <div className="nw-scenario" data-canon-decision>
    <label>Décision<select disabled={off} data-canon-decision-type value={d.decision_type || ""} onChange={set("decision_type")}><option value="">Non précisée</option>{enums.decisionType.map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select></label>
    {state.scenarios.length > 0 && <label>Scénario retenu<select disabled={off} data-canon-decision-scenario value={d.scenario_id || ""} onChange={set("scenario_id")}><option value="">Aucun pour l’instant</option>{state.scenarios.map((sc) => <option key={sc.id} value={sc.id}>{sc.label}</option>)}</select></label>}
  </div>;
}

/** FEAS-NOT-01 à 08 — espace de travail du MOE : sommaire, un chapitre à la fois, conclusion unique. « Aperçu MOA » montre exactement ce qui est exporté. */
export function NoticeScreen({ id, state, update, editable, enums, labels, legacy, goTab }) {
  const memory = `calepin.noticeChapter.${id}`;
  const [result, setResult] = useState(null), [error, setError] = useState(""), [sources, setSources] = useState(false), [active, setActive] = useState(null), [saveState, setSaveState] = useState("");
  const [chapter, setChapter] = useState(() => { try { return sessionStorage.getItem(memory) || "summary"; } catch { return "summary"; } });
  const [moa, setMoa] = useState(false), [prep, setPrep] = useState(false), [annexes, setAnnexes] = useState(false), [exporting, setExporting] = useState(false), [busy, setBusy] = useState(false);
  const activeRef = useRef(null); activeRef.current = active;
  const doc = useRef(null), menu = useRef(null), saveTimer = useRef(null), turn = useRef(0);
  const load = async () => { const mine = ++turn.current; try { const next = await apiFetch(`/cctps/${id}/feasibility/canonical/notice`, { method: "POST", body: JSON.stringify({ mode: "DRAFT", state: null }) }); if (mine === turn.current) setResult(next); } catch (e) { setError(errorText(e)); } };
  useEffect(() => { const timer = setTimeout(load, 250); return () => clearTimeout(timer); }, [id, legacy?.decisionKey, JSON.stringify(state)]); // eslint-disable-line react-hooks/exhaustive-deps
  const notice = result?.notice, chapters = notice?.chapters || [], ready = notice?.preparation;
  const go = (next, scroll = true) => { setChapter(next); setMoa(false); setActive(null); try { sessionStorage.setItem(memory, next); } catch { /* sans mémoire */ } if (scroll) doc.current?.scrollIntoView({ block: "start" }); };
  // lien exact vers un bloc (conséquences d'une réponse, points, tutoriel) : ouvre son chapitre
  useEffect(() => {
    if (!notice) return undefined;
    const open = () => { let wanted = null; try { wanted = sessionStorage.getItem(PENDING); sessionStorage.removeItem(PENDING); } catch { /* sans mémoire */ }
      const found = wanted && (chapters.find((one) => one.sections.includes(wanted))?.id || (notice.annexes.some((one) => one.id === wanted) ? "annexes" : null)); if (found) go(found, wanted === "conclusion"); };
    open(); window.addEventListener("calepin:notice-section", open); return () => window.removeEventListener("calepin:notice-section", open);
  }, [notice]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeMenu = () => { if (menu.current) menu.current.open = false; };
  useEffect(() => {
    const down = (event) => { if (menu.current?.open && !menu.current.contains(event.target)) closeMenu(); }, key = (event) => { if (event.key === "Escape") closeMenu(); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, []);
  const exportAs = async (format, final) => {
    closeMenu(); if (exporting) return;
    if (final && !ready?.ready) { setPrep(true); return; }
    setExporting(true); setError("");
    try { await leave(); await downloadCanonicalNotice(id, format, final ? "notice-de-faisabilite" : "notice-de-faisabilite-brouillon", { final, annexes }); } catch (e) { setError(errorText(e)); await load(); } finally { setExporting(false); }
  };

  // Édition directe : enregistrement après une courte pause et à la sortie du champ ; le chapitre affiché ne bouge pas.
  const canEdit = editable && !moa;
  const base = `/cctps/${id}/feasibility/canonical/notice`;
  const persist = async (sectionId, text) => {
    setSaveState("saving");
    try { await apiFetch(`${base}/sections/${sectionId}`, { method: "PUT", body: JSON.stringify({ text }) }); if (activeRef.current?.id === sectionId) setActive((now) => (now?.id === sectionId ? { ...now, base: text } : now)); await load(); setSaveState("saved"); setError(""); }
    catch (e) { setSaveState("error"); setError(`${errorText(e)} Votre texte est conservé : modifiez-le à nouveau pour réessayer.`); }
  };
  const type = (sectionId, text) => { setActive((now) => ({ ...now, text })); clearTimeout(saveTimer.current); setSaveState("pending"); saveTimer.current = setTimeout(() => persist(sectionId, text), 1200); };
  const leave = async () => { clearTimeout(saveTimer.current); const now = activeRef.current; if (now && now.text !== now.base) await persist(now.id, now.text); setActive((value) => (value?.id === now?.id ? null : value)); };
  const review = async (path, action) => { setBusy(true); setError(""); try { await leave(); await apiFetch(`${base}/${path}/review`, { method: "POST", body: JSON.stringify({ action }) }); await load(); } catch (e) { setError(errorText(e)); } setBusy(false); };
  const reexamined = async () => { setBusy(true); try { await apiFetch(`${base}/decision-reviewed`, { method: "POST", body: "{}" }); await load(); } catch (e) { setError(errorText(e)); } setBusy(false); };

  const renderSection = (section, title) => <section key={section.id} className="notice-section" data-canon-notice-section={section.id} data-notice-edited={section.edited ? "true" : undefined}>
    {title && <h4 className="nw-part">{title}</h4>}
    {!moa && section.source_changed && <div className="notice-source-changed" role="alert" data-notice-source-changed><b><AlertTriangle size={15} aria-hidden="true" /> Les informations utilisées ici ont changé depuis votre relecture.</b>
      {section.edited && section.proposal && <div className="notice-compare" data-notice-compare><div><small>Votre texte</small><pre>{section.override}</pre></div><div><small>Nouvelle proposition de Calepin</small><pre>{section.proposal}</pre></div></div>}
      {editable && section.edited && <div className="notice-source-actions"><button type="button" className="secondary" data-notice-keep onClick={() => review(`sections/${section.id}`, "keep")}>Conserver mon texte</button><button type="button" className="secondary" data-notice-update onClick={() => persist(section.id, "")}>Prendre la proposition</button></div>}</div>}
    {active?.id === section.id ? <div className="notice-edit" data-notice-inline-edit><textarea autoFocus className="notice-inline-textarea" rows={Math.max(4, active.text.split("\n").length + 1)} value={active.text} aria-label={`Texte : ${section.title}`} onChange={(e) => type(section.id, e.target.value)} onBlur={leave} /></div>
      : <div className={canEdit ? "notice-live" : undefined} data-notice-live={canEdit ? "true" : undefined} title={canEdit ? "Cliquez pour modifier ce texte" : undefined} onClick={canEdit && !window.getSelection()?.toString() ? () => { const text = section.override ?? (section.empty ? "" : flat(section)); setActive({ id: section.id, text, base: text }); } : undefined}>
        {section.edited ? <p className="notice-override" data-notice-override>{section.override}</p> : section.empty ? <p className="muted" data-notice-empty-section>Aucune information à ce stade : ce passage n’apparaîtra pas dans la notice.</p> : <NoticeBlocks blocks={section.blocks} />}</div>}
    {!moa && <div className="nw-tools">
      {canEdit && active?.id !== section.id && <button type="button" className="link-button" data-notice-edit-section onClick={() => { const text = section.override ?? (section.empty ? "" : flat(section)); setActive({ id: section.id, text, base: text }); }}>Modifier le texte</button>}
      {section.edited && canEdit && <button type="button" className="link-button" data-notice-restore data-notice-reset-section onClick={() => persist(section.id, "")}>Reprendre la proposition de Calepin</button>}</div>}
    {sources && !moa && (section.sources || []).length > 0 && <aside className="notice-sources" data-notice-section-sources><b>D’où viennent ces informations</b><ul>{section.sources.map((s, k) => <li key={k}>{s}</li>)}</ul></aside>}
    {canEdit && (section.history || []).length > 0 && <details className="notice-history" data-notice-history><summary>Versions précédentes ({section.history.length})</summary><ul>{[...section.history].reverse().map((h, k) => <li key={k}><small>{h.by} · {String(h.at).slice(0, 16).replace("T", " ")}</small><pre>{h.text}</pre><button type="button" className="link-button" onClick={() => persist(section.id, h.text)}>Restaurer cette version</button></li>)}</ul></details>}
  </section>;

  const byId = Object.fromEntries((notice?.sections || []).map((one) => [one.id, one]));
  const shown = chapters.filter((one) => one.status !== "EMPTY" || one.id === "conclusion");   // un chapitre sans objet n'encombre pas le sommaire
  const index = Math.max(0, shown.findIndex((one) => one.id === chapter)), current = chapter === "annexes" ? null : shown[index];
  const hidden = chapters.filter((one) => !shown.includes(one));
  const parts = (one) => one.sections.map((key) => byId[key]).filter((section) => section && (!moa || !section.empty));
  const figures = (notice?.key_figures || []).length > 0 && <dl className="feas-keyfigures notice-figures" data-notice-keyfigures>{notice.key_figures.map((f) => <div key={f.label}><dd>{f.value}</dd><dt>{f.label}</dt></div>)}</dl>;
  const decisionState = ready?.decision?.state;

  return <div className="notice-screen nw" data-notice-screen data-notice-view={moa ? "moa" : "moe"}>
    <header className="notice-head"><div><h2>Notice de faisabilité</h2></div>
      <div className="notice-actions" data-notice-actions>
        {ready && <div className="nw-ready-wrap"><button type="button" className={`nw-ready ${ready.ready ? "is-ready" : ""}`} data-notice-readiness aria-expanded={prep} onClick={() => setPrep(!prep)}>{ready.ready ? <><Check size={15} aria-hidden="true" /> Prête à être envoyée</> : <>{ready.reviewed}/{ready.total} chapitres relus · {ready.count} à finaliser</>}</button>
          <Preparation value={ready} open={prep} onClose={() => setPrep(false)} onChapter={go} goTab={goTab} /></div>}
        <button type="button" className="secondary notice-btn" data-notice-preview aria-pressed={moa} onClick={() => { leave(); setMoa(!moa); }}><Eye size={16} aria-hidden="true" /> {moa ? "Retour à la rédaction" : "Aperçu MOA"}</button>
        <details className="row-menu notice-export" data-notice-export-menu ref={menu}><summary className="primary notice-btn" role="button" aria-haspopup="menu"><Download size={16} aria-hidden="true" /> Exporter <span aria-hidden="true">▾</span></summary><div className="row-menu-list nw-export">
          <b>Exporter un brouillon</b>
          <button type="button" data-notice-export="docx" onClick={() => exportAs("docx", false)}>Brouillon Word</button>
          <button type="button" data-notice-export="pdf" onClick={() => exportAs("pdf", false)}>Brouillon PDF</button>
          <b>Valider et exporter la notice</b>
          {!ready?.ready && <small className="muted">Encore {ready?.count || 0} élément{ready?.count > 1 ? "s" : ""} à finaliser.</small>}
          <button type="button" data-notice-export-final="docx" onClick={() => exportAs("docx", true)}>{ready?.ready ? "Notice Word" : "Voir ce qui manque"}</button>
          {ready?.ready && <button type="button" data-notice-export-final="pdf" onClick={() => exportAs("pdf", true)}>Notice PDF</button>}
          <label className="inline-check"><input type="checkbox" data-notice-with-annexes checked={annexes} onChange={(e) => setAnnexes(e.target.checked)} /> Joindre les annexes</label></div></details>
        {exporting && <small className="muted" role="status" data-notice-exporting>Préparation du fichier…</small>}</div></header>
    {error && <div className="err" role="alert">{error}</div>}
    <div ref={doc} className="nw-body" data-feasibility-panel="notice" data-notice-status={notice ? "UP_TO_DATE" : "LOADING"}>
      {!notice ? <p className="muted" data-notice-loading>Préparation de la notice…</p> : moa ? <article className="canon-notice nw-moa" data-canon-notice-document data-canon-notice data-mode={ready.ready ? "VALIDATED" : "DRAFT"}>
        <h3>{notice.title}</h3><p className="muted">{ready.ready ? "Version validée" : "Version brouillon"}</p>{figures}
        {chapters.filter((one) => parts(one).length).map((one, n) => <section key={one.id} data-notice-chapter-preview={one.id}><h3>{n + 1}. {one.title}</h3>{parts(one).map((section) => renderSection(section, parts(one).length > 1 ? section.title : null))}</section>)}
        {annexes && notice.annexes.map((section, n) => <section key={section.id}><h3>Annexe {"ABCDEFGHIJ"[n]}. {section.title}</h3>{renderSection(section, null)}</section>)}</article>
      : <>
        <nav className="nw-nav" aria-label="Chapitres de la notice" data-notice-summary><ol>{shown.map((one, n) => <li key={one.id}><button type="button" data-notice-chapter={one.id} data-chapter-status={one.status} aria-current={current?.id === one.id ? "true" : undefined} onClick={() => { leave(); go(one.id, false); }}><span className="nw-num">{one.status === "VALIDATED" ? <Check size={14} aria-hidden="true" /> : n + 1}</span><span>{one.title}<small>{SECTION_STATE[one.status]}</small></span></button></li>)}</ol>
          {notice.annexes.length > 0 && <button type="button" className="nw-annex" data-notice-chapter="annexes" aria-current={chapter === "annexes" ? "true" : undefined} onClick={() => { leave(); go("annexes", false); }}>Annexes et traçabilité</button>}
          {hidden.length > 0 && <p className="muted" data-notice-hidden-chapters>Sans contenu pour ce projet : {hidden.map((one) => one.title.toLowerCase()).join(", ")}.</p>}</nav>
        <article className="canon-notice nw-doc" data-canon-notice-document data-canon-notice data-mode="DRAFT" data-notice-current={current?.id || "annexes"}>
          <div className="nw-head"><h3 tabIndex={-1}>{current ? `${index + 1}. ${current.title}` : "Annexes et traçabilité"}</h3>
            <span className="notice-tools">{canEdit && saveState && <span className="notice-savestate" role="status" data-notice-save-state={saveState}>{saveState === "saved" ? "✓ Enregistré" : saveState === "error" ? "Non enregistré" : "Enregistrement…"}</span>}
              <button type="button" className="secondary notice-btn" data-notice-sources-toggle aria-pressed={sources} onClick={() => setSources(!sources)}><Info size={15} aria-hidden="true" /> {sources ? "Masquer les sources" : "Voir les sources"}</button></span></div>
          {current?.id === "summary" && figures}
          {current?.id === "conclusion" && <section className="nw-decision" data-notice-decision>
            {decisionState === "TO_REEXAMINE" && <div className="notice-source-changed" role="alert" data-decision-reexamine><b><AlertTriangle size={15} aria-hidden="true" /> Décision à réexaminer</b><p>{ready.decision.text}</p>{editable && <button type="button" className="secondary" disabled={busy} data-decision-reexamined onClick={reexamined}>Je maintiens mon avis</button>}</div>}
            {legacy?.renderDecision?.({ update, extra: (locked) => <ChosenScenario state={state} update={update} editable={editable} enums={enums} labels={labels} locked={locked} /> })}
            <h4 className="nw-part">Texte repris dans la notice</h4></section>}
          {current ? parts(current).map((section) => renderSection(section, parts(current).length > 1 ? section.title : null)) : <div data-canon-notice-annexes>{notice.annexes.map((section, n) => renderSection(section, `Annexe ${"ABCDEFGHIJ"[n]}. ${section.title}`))}</div>}
          {current && <footer className="nw-foot">
            <button type="button" className="secondary notice-btn" data-notice-previous disabled={index === 0} onClick={() => { leave(); go(shown[index - 1].id); }}><ArrowLeft size={15} aria-hidden="true" /> Précédent</button>
            {editable && current.status !== "EMPTY" && <button type="button" className={current.status === "VALIDATED" ? "link-button" : "primary"} disabled={busy} data-notice-validate onClick={() => review(`chapters/${current.id}`, current.status === "VALIDATED" ? "unvalidate" : "validate")}>{current.status === "VALIDATED" ? "Remettre à relire" : "Valider le chapitre"}</button>}
            <button type="button" className="secondary notice-btn" data-notice-next disabled={index === shown.length - 1} onClick={() => { leave(); go(shown[index + 1].id); }}>Suivant <ArrowRight size={15} aria-hidden="true" /></button></footer>}
        </article></>}
    </div>
  </div>;
}
