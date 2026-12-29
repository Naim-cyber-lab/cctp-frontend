import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Download, Info } from "lucide-react";
import { apiFetch, downloadCanonicalNotice } from "../api/client";
import { NoticeEditor, RichBlocks } from "./NoticeEditor";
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

/** Tout ce qui reste avant de valider le livrable, au même endroit. */
function Preparation({ value, onChapter, goTab }) {
  const go = (item) => { if (item.id) onChapter(item.id); else if (item.view === "notice") onChapter("conclusion"); else goTab?.(item.view); };
  const Group = ({ title, name, items }) => items.length > 0 && <section data-preparation-group={name}><h4>{title}</h4><ul>{items.map((item, k) => <li key={k}><span>{item.text}{item.changed ? " (le contenu a changé)" : ""}</span>{(item.id || item.view) && <button type="button" className="link-button" onClick={() => go(item)}>{item.id ? "Relire" : "Ouvrir"}</button>}</li>)}</ul></section>;
  return <section className="nw-prep" aria-label="Contrôles avant envoi" data-notice-preparation>
    <h4 className="nw-part">Contrôles avant envoi</h4>
    {value.ready ? <p className="nw-allgood"><Check size={16} aria-hidden="true" /> Tous les chapitres sont relus et l’avis est validé.</p> : <>
      <Group title="Chapitres à relire" name="chapters" items={value.chapters} />
      <Group title="Informations nécessaires" name="info" items={value.info} />
      <Group title="Contrôles à corriger" name="controls" items={value.controls} />
      <Group title="Informations qui se contredisent" name="incoherences" items={value.incoherences} />
      {value.decision.state !== "VALIDATED" && <Group title="Décision du maître d’œuvre" name="decision" items={[{ text: value.decision.text, view: "notice" }]} />}</>}
  </section>;
}

/** Valeurs du projet qui ont changé là où le MOE avait écrit la sienne : il choisit, rien n'est remplacé sans lui. */
function Conflicts({ rows, onChoose, busy }) {
  return <div className="nw-conflicts" role="alert" data-notice-conflicts><b>{rows.length > 1 ? `${rows.length} valeurs ont changé` : "Une valeur a changé"} dans le projet, là où vous aviez écrit la vôtre</b>
    <ul>{rows.map((row) => <li key={row.id} data-notice-conflict={row.id}><span><b>{[row.block, row.row, row.column].filter(Boolean).join(" · ")}</b><span>Votre texte : {row.mine}</span><span>Nouvelle valeur : {row.now}</span></span>
      <span className="nw-tools"><button type="button" className="secondary" disabled={busy} data-notice-conflict-keep onClick={() => onChoose(row, false)}>Garder mon texte</button><button type="button" className="secondary" disabled={busy} data-notice-conflict-take onClick={() => onChoose(row, true)}>Prendre la nouvelle valeur</button></span></li>)}</ul></div>;
}
const escaped = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const words = (value) => new DOMParser().parseFromString(String(value || "").replace(/<br>/g, " "), "text/html").body.textContent.trim();
/** Blocs du MOE une fois la nouvelle valeur du projet reprise. */
function taken(blocks, row) {
  const [src, ...rest] = row.id.split("|"), column = rest.length ? rest.pop() : null, key = rest.join("|");
  return blocks.flatMap((block) => {
    if (block.src !== src) return [block];
    if (column === null) return row.now === "Passage retiré" ? [] : [{ ...block, h: escaped(row.now) }];
    if (!column) return [{ ...block, rows: block.rows.filter((one) => one.src !== key), merges: [] }];
    const at = block.columns.findIndex((one) => one.src === column);
    return [{ ...block, rows: block.rows.map((one) => (one.src === key ? { ...one, cells: one.cells.map((cell, n) => (n === at ? { ...cell, h: escaped(row.now) } : cell)) } : one)) }];
  });
}
/** Changements du plan d'action qui concernent aussi « Points à traiter » : priorité modifiée, ligne ajoutée. */
function planLinks(blocks, plan, state) {
  const table = (blocks || []).find((block) => block.type === "table" && block.columns.some((one) => one.src === "Sujet")); if (!table || !plan) return [];
  const at = (name) => table.columns.findIndex((one) => one.src === name), cell = (row, name) => (at(name) < 0 ? "" : words(row.cells[at(name)].h)), code = (label) => Object.keys(plan.priorities).find((one) => plan.priorities[one].toLowerCase() === label.toLowerCase());
  return table.rows.flatMap((row, n) => {
    const priority = code(cell(row, "Priorité")), subject = cell(row, "Sujet");
    if (row.src) { const known = plan.subjects[row.src]; return known && priority && known.priority !== priority ? [{ key: `p${n}`, kind: "priority", subject, priority, label: plan.priorities[priority], ids: known.ids }] : []; }
    return subject && !state.investigations.some((one) => one.label === subject) ? [{ key: `a${n}`, kind: "add", subject, priority: priority || null, action: cell(row, "Action") }] : [];
  });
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

/** FEAS-NOT-01 à 08 — espace de travail du MOE : sommaire, un chapitre à la fois, conclusion unique. L'étape 8, « Finalisation et aperçu MOA », montre exactement ce qui est exporté. */
export function NoticeScreen({ id, state, update, editable, enums, labels, legacy, goTab }) {
  const memory = `calepin.noticeChapter.${id}`;
  const [result, setResult] = useState(null), [error, setError] = useState(""), [sources, setSources] = useState(false), [active, setActive] = useState(null), [saveState, setSaveState] = useState("");
  const [chapter, setChapter] = useState(() => { try { return sessionStorage.getItem(memory) || "summary"; } catch { return "summary"; } });
  const [review8, setReview8] = useState(false), [annexes, setAnnexes] = useState(false), [exporting, setExporting] = useState(false), [busy, setBusy] = useState(false), [links, setLinks] = useState({});
  const activeRef = useRef(null); activeRef.current = active;
  const doc = useRef(null), saveTimer = useRef(null), turn = useRef(0);
  const load = async () => { const mine = ++turn.current; try { const next = await apiFetch(`/cctps/${id}/feasibility/canonical/notice`, { method: "POST", body: JSON.stringify({ mode: "DRAFT", state: null }) }); if (mine === turn.current) setResult(next); } catch (e) { setError(errorText(e)); } };
  useEffect(() => { const timer = setTimeout(load, 250); return () => clearTimeout(timer); }, [id, legacy?.decisionKey, JSON.stringify(state)]); // eslint-disable-line react-hooks/exhaustive-deps
  const notice = result?.notice, chapters = notice?.chapters || [], ready = notice?.preparation, final = chapter === "final", moa = final;
  const go = (next, scroll = true) => { setChapter(next); if (next === "final") setReview8(false); setActive(null); try { sessionStorage.setItem(memory, next); } catch { /* sans mémoire */ } if (scroll) doc.current?.scrollIntoView({ block: "start" }); };
  // lien exact vers un bloc (conséquences d'une réponse, points, tutoriel) : ouvre son chapitre
  useEffect(() => {
    if (!notice) return undefined;
    const open = () => { let wanted = null; try { wanted = sessionStorage.getItem(PENDING); sessionStorage.removeItem(PENDING); } catch { /* sans mémoire */ }
      const found = wanted && (chapters.find((one) => one.sections.includes(wanted))?.id || (notice.annexes.some((one) => one.id === wanted) ? "annexes" : null)); if (found) go(found, wanted === "conclusion"); };
    open(); window.addEventListener("calepin:notice-section", open); return () => window.removeEventListener("calepin:notice-section", open);
  }, [notice]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportAs = async (format, final) => {
    if (exporting || (final && !ready?.ready)) return;
    setExporting(true); setError("");
    try { await leave(); await downloadCanonicalNotice(id, format, final ? "notice-de-faisabilite" : "notice-de-faisabilite-brouillon", { final, annexes }); } catch (e) { setError(errorText(e)); await load(); } finally { setExporting(false); }
  };

  // Édition directe : enregistrement après une courte pause et à la sortie du champ ; le chapitre affiché ne bouge pas.
  const canEdit = editable && !moa;
  const base = `/cctps/${id}/feasibility/canonical/notice`;
  const persist = async (sectionId, blocks, extra = {}) => {   // blocks à null : la proposition de Calepin revient
    setSaveState("saving");
    try { await apiFetch(`${base}/sections/${sectionId}`, { method: "PUT", body: JSON.stringify({ blocks, ...extra }) }); if (activeRef.current?.id === sectionId) setActive((now) => (now?.id === sectionId ? { ...now, saved: blocks } : now)); await load(); setSaveState("saved"); setError(""); }
    catch (e) { setSaveState("error"); setError(`${errorText(e)} Votre texte est conservé : modifiez-le à nouveau pour réessayer.`); }
  };
  const type = (sectionId, blocks) => { setActive((now) => ({ ...now, blocks })); clearTimeout(saveTimer.current); setSaveState("pending"); saveTimer.current = setTimeout(() => persist(sectionId, blocks), 1200); };
  const edit = (section) => { const blocks = section.edited ? section.rich : section.empty ? [] : section.editable; setActive({ id: section.id, start: blocks, blocks, saved: blocks }); };
  const leave = async () => { clearTimeout(saveTimer.current); const now = activeRef.current; if (now && now.blocks !== now.saved) await persist(now.id, now.blocks); setActive((value) => (value?.id === now?.id ? null : value)); };
  const review = async (path, action) => { setBusy(true); setError(""); try { await leave(); await apiFetch(`${base}/${path}/review`, { method: "POST", body: JSON.stringify({ action }) }); await load(); } catch (e) { setError(errorText(e)); } setBusy(false); };
  const reexamined = async () => { setBusy(true); try { await apiFetch(`${base}/decision-reviewed`, { method: "POST", body: "{}" }); await load(); } catch (e) { setError(errorText(e)); } setBusy(false); };

  const choose = async (section, row, take) => { setBusy(true); await persist(section.id, take ? taken(section.rich, row) : section.rich, { resolved: [row.id] }); setBusy(false); };
  // plan d'action : la notice ne modifie jamais « Points à traiter » sans l'accord du MOE
  const follow = (link) => { setLinks((now) => ({ ...now, [link.subject + link.kind + link.priority]: true })); update((s) => {
    if (link.kind === "priority") s.investigations.forEach((one) => { if (link.ids.includes(one.id)) { one.user_priority = link.priority; one.user_confirmed = true; } });
    else s.investigations.push({ id: `INV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, status: "TO_DO", item_type: "OTHER", origin: "USER", label: link.subject, category: "PROGRAM", purpose: link.action || null, user_priority: link.priority, result_summary: null, source_refs: [], blocking_for: [], trigger_refs: [], auto_generated: false, user_confirmed: true });
  }); };
  const renderLinks = (section) => { const rows = section.edited && editable ? planLinks(section.rich, notice.plan_points, state).filter((one) => !links[one.subject + one.kind + one.priority]) : [];
    return rows.length > 0 && <div className="nw-links" data-notice-plan-links><b>Reporter aussi dans « Points à traiter » ?</b><ul>{rows.map((one) => <li key={one.key}><span>{one.kind === "add" ? <>Nouvelle ligne : « {one.subject} »</> : <>« {one.subject} » : priorité {one.label.toLowerCase()}</>}</span><span className="nw-tools"><button type="button" className="secondary" data-notice-plan-link={one.kind} onClick={() => follow(one)}>{one.kind === "add" ? "Créer le point" : "Changer la priorité"}</button><button type="button" className="link-button" onClick={() => setLinks((now) => ({ ...now, [one.subject + one.kind + one.priority]: true }))}>Non</button></span></li>)}</ul></div>; };

  const renderSection = (section, title) => <section key={section.id} className="notice-section" data-canon-notice-section={section.id} data-notice-edited={section.edited ? "true" : undefined}>
    {title && <h4 className="nw-part">{title}</h4>}
    {!moa && section.source_changed && <div className="notice-source-changed" role="alert" data-notice-source-changed><b><AlertTriangle size={15} aria-hidden="true" /> Les informations utilisées ici ont changé depuis votre relecture.</b>
      {section.edited && <p>{(section.history || []).length || section.rich?.some((one) => one.src) ? "Ce que vous n’aviez pas modifié a été mis à jour. Vos ajouts et vos textes sont gardés." : "Votre texte est gardé."}</p>}
      {section.edited && section.proposal && <div className="notice-compare" data-notice-compare><div><small>Votre texte</small><pre>{section.override}</pre></div><div><small>Nouvelle proposition de Calepin</small><pre>{section.proposal}</pre></div></div>}
      {editable && section.edited && <div className="notice-source-actions"><button type="button" className="secondary" data-notice-keep onClick={() => review(`sections/${section.id}`, "keep")}>Conserver mon texte</button><button type="button" className="secondary" data-notice-update onClick={() => persist(section.id, null)}>Prendre la proposition</button></div>}</div>}
    {!moa && editable && (section.conflicts || []).length > 0 && active?.id !== section.id && <Conflicts rows={section.conflicts} busy={busy} onChoose={(row, take) => choose(section, row, take)} />}
    {active?.id === section.id ? <NoticeEditor title={section.title} start={active.start} onChange={(blocks) => type(section.id, blocks)} onLeave={leave} />
      : <div className={canEdit ? "notice-live" : undefined} data-notice-live={canEdit ? "true" : undefined} title={canEdit ? "Cliquez pour modifier ce texte" : undefined} onClick={canEdit && !window.getSelection()?.toString() ? () => edit(section) : undefined}>
        {section.edited ? <div data-notice-override><RichBlocks blocks={section.rich} /></div> : section.empty ? <p className="muted" data-notice-empty-section>Aucune information à ce stade : ce passage n’apparaîtra pas dans la notice.</p> : <NoticeBlocks blocks={section.blocks} />}</div>}
    {!moa && active?.id !== section.id && renderLinks(section)}
    {!moa && <div className="nw-tools">
      {canEdit && active?.id !== section.id && <button type="button" className="link-button" data-notice-edit-section onClick={() => edit(section)}>Modifier le texte</button>}
      {section.edited && canEdit && <button type="button" className="link-button" data-notice-restore data-notice-reset-section onClick={() => persist(section.id, null)}>Reprendre la proposition de Calepin</button>}</div>}
    {sources && !moa && (section.sources || []).length > 0 && <aside className="notice-sources" data-notice-section-sources><b>D’où viennent ces informations</b><ul>{section.sources.map((s, k) => <li key={k}>{s}</li>)}</ul></aside>}
    {canEdit && (section.history || []).length > 0 && <details className="notice-history" data-notice-history><summary>Versions précédentes ({section.history.length})</summary><ul>{[...section.history].reverse().map((h, k) => <li key={k}><small>{h.by} · {String(h.at).slice(0, 16).replace("T", " ")}</small><pre>{h.text}</pre><button type="button" className="link-button" onClick={() => persist(section.id, h.blocks || null, h.blocks ? {} : { text: h.text })}>Restaurer cette version</button></li>)}</ul></details>}
  </section>;

  const byId = Object.fromEntries((notice?.sections || []).map((one) => [one.id, one]));
  const shown = chapters.filter((one) => one.status !== "EMPTY" || one.id === "conclusion");   // un chapitre sans objet n'encombre pas le sommaire
  const index = Math.max(0, shown.findIndex((one) => one.id === chapter)), current = chapter === "annexes" || final ? null : shown[index];
  const hidden = chapters.filter((one) => !shown.includes(one));
  const preview = (one) => one.sections.map((key) => byId[key]).filter((section) => section && !section.empty);
  const parts = (one) => one.sections.map((key) => byId[key]).filter(Boolean);
  const figures = (notice?.key_figures || []).length > 0 && <dl className="feas-keyfigures notice-figures" data-notice-keyfigures>{notice.key_figures.map((f) => <div key={f.label}><dd>{f.value}</dd><dt>{f.label}</dt></div>)}</dl>;
  const decisionState = ready?.decision?.state;

  return <div className="notice-screen nw" data-notice-screen data-notice-view={moa ? "moa" : "moe"}>
    <header className="notice-head"><div><h2>Notice de faisabilité</h2></div>
      <div className="notice-actions" data-notice-actions>
        {ready && !final && <button type="button" className={`nw-ready ${ready.ready ? "is-ready" : ""}`} data-notice-readiness onClick={() => { leave(); go("final", false); }}>{ready.ready ? <><Check size={15} aria-hidden="true" /> Prête à être envoyée</> : <>{ready.reviewed}/{ready.total} chapitres relus · {ready.count} à finaliser</>}</button>}
        {exporting && <small className="muted" role="status" data-notice-exporting>Préparation du fichier…</small>}</div></header>
    {error && <div className="err" role="alert">{error}</div>}
    <div ref={doc} className="nw-body" data-feasibility-panel="notice" data-notice-status={notice ? "UP_TO_DATE" : "LOADING"}>
      {!notice ? <p className="muted" data-notice-loading>Préparation de la notice…</p> : <>
        <nav className="nw-nav" aria-label="Chapitres de la notice" data-notice-summary><ol>{shown.map((one, n) => <li key={one.id}><button type="button" data-notice-chapter={one.id} data-chapter-status={one.status} aria-current={current?.id === one.id ? "true" : undefined} onClick={() => { leave(); go(one.id, false); }}><span className="nw-num">{one.status === "VALIDATED" ? <Check size={14} aria-hidden="true" /> : n + 1}</span><span>{one.title}<small>{SECTION_STATE[one.status]}</small></span></button></li>)}
          <li><button type="button" data-notice-chapter="final" data-chapter-status={ready.ready ? "VALIDATED" : "TO_REVIEW"} aria-current={final ? "true" : undefined} onClick={() => { leave(); go("final", false); }}><span className="nw-num">{ready.ready ? <Check size={14} aria-hidden="true" /> : shown.length + 1}</span><span>Finalisation et aperçu MOA<small>Relire et exporter la notice complète</small></span></button></li></ol>
          {notice.annexes.length > 0 && <button type="button" className="nw-annex" data-notice-chapter="annexes" aria-current={chapter === "annexes" ? "true" : undefined} onClick={() => { leave(); go("annexes", false); }}>Annexes et traçabilité</button>}
          {hidden.length > 0 && <p className="muted" data-notice-hidden-chapters>Sans contenu pour ce projet : {hidden.map((one) => one.title.toLowerCase()).join(", ")}.</p>}</nav>
        {final ? <article className="canon-notice nw-doc" data-canon-notice-document data-canon-notice data-mode={ready.ready ? "VALIDATED" : "DRAFT"} data-notice-current="final" data-notice-final>
          <div className="nw-head"><h3 tabIndex={-1}>{shown.length + 1}. Finalisation et aperçu MOA</h3><span className={`nw-ready ${ready.ready ? "is-ready" : ""}`} data-notice-final-state>{ready.ready ? "Prête à être envoyée" : "Notice à finaliser"} · {ready.reviewed}/{ready.total} relus</span></div>
          <Preparation value={ready} onChapter={(next) => { go(next); setReview8(true); }} goTab={goTab} />
          <section className="nw-export" data-notice-export-menu><h4 className="nw-part">Exporter</h4>
            <div><button type="button" className="secondary notice-btn" disabled={exporting} data-notice-export="docx" onClick={() => exportAs("docx", false)}><Download size={15} aria-hidden="true" /> Brouillon Word</button><button type="button" className="secondary notice-btn" disabled={exporting} data-notice-export="pdf" onClick={() => exportAs("pdf", false)}><Download size={15} aria-hidden="true" /> Brouillon PDF</button>
              <button type="button" className="primary notice-btn" disabled={exporting || !ready.ready} data-notice-export-final="docx" onClick={() => exportAs("docx", true)}>Valider et exporter en Word</button><button type="button" className="primary notice-btn" disabled={exporting || !ready.ready} data-notice-export-final="pdf" onClick={() => exportAs("pdf", true)}>Valider et exporter en PDF</button></div>
            {!ready.ready && <p className="muted">La version définitive sera disponible quand les contrôles ci-dessus seront traités.</p>}
            <label className="inline-check"><input type="checkbox" data-notice-with-annexes checked={annexes} onChange={(e) => setAnnexes(e.target.checked)} /> Joindre les annexes</label></section>
          <h4 className="nw-part">Aperçu du document remis au maître d’ouvrage</h4>
          <div className="nw-moa" data-notice-moa><h3>{notice.title}</h3><p className="muted">{ready.ready ? "Version validée" : "Version brouillon"}</p>{figures}
            {chapters.filter((one) => preview(one).length).map((one, n) => <section key={one.id} data-notice-chapter-preview={one.id}><div className="nw-head"><h3>{n + 1}. {one.title}</h3><button type="button" className="link-button" data-notice-preview-edit={one.id} onClick={() => { go(one.id); setReview8(true); }}>Modifier</button></div>{preview(one).map((section) => renderSection(section, preview(one).length > 1 ? section.title : null))}</section>)}
            {annexes && notice.annexes.map((section, n) => <section key={section.id}><h3>Annexe {"ABCDEFGHIJ"[n]}. {section.title}</h3>{renderSection(section, null)}</section>)}</div>
        </article> : <article className="canon-notice nw-doc" data-canon-notice-document data-canon-notice data-mode="DRAFT" data-notice-current={current?.id || "annexes"}>
          {review8 && <button type="button" className="link-button nw-back" data-notice-back-final onClick={() => { leave(); go("final"); }}><ArrowLeft size={15} aria-hidden="true" /> Revenir à la finalisation</button>}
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
            <button type="button" className="secondary notice-btn" data-notice-next onClick={() => { leave(); go(shown[index + 1]?.id || "final"); }}>{index === shown.length - 1 ? "Suivant : Finalisation" : "Suivant"} <ArrowRight size={15} aria-hidden="true" /></button></footer>}
        </article>}</>}
    </div>
  </div>;
}
