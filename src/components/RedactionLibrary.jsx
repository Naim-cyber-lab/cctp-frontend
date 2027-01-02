import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Pencil, Search } from "lucide-react";
import { apiFetch, getOrganization, getQuestionnaireCatalog, getWritingBlocks, listProjectsForBlocks, previewWritingBlockOverride, publishWritingBlockOverride, restoreWritingBlock } from "../api/client";
import { useWorkspaces } from "../hooks/useWorkspaces";
import { conditionRows, effectsOf, expected, familyNames } from "../utils/blockConditions";
import { Diff } from "./WordDiff";
import { LibDrawer } from "./LibDrawer";
import { WritingTest } from "./WritingTest";
import { WritingBlockDrawer } from "./WritingBlockInline";
import "../library.css";
import "../framing-library.css";
import "../redaction-library.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plain = (html) => String(html || "").replace(/<(style|title)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const pretty = (name) => ({ nature: "Nature de l’opération", dest: "Destination du bâtiment", article_title_text: "Nom de l’ouvrage", detail: "Précision donnée" })[name] || "Information du projet";
const day = (iso) => (iso ? new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" }) : "");
const isAgencyText = (block) => block.origin === "AGENCY";

/** Texte d'un paragraphe : chaque information du projet est montrée par son nom, jamais par son code. */
function BlockText({ text, labels = {} }) {
  return plain(text).split(/(\{\w+\})/).map((part, index) => (/^\{\w+\}$/.test(part) ? <span key={index} className="notice-info">{labels[part.slice(1, -1)] || pretty(part.slice(1, -1))}</span> : part));
}

/** Une réponse attendue : la question, puis la ou les réponses qui déclenchent le texte. */
function Answer({ item, questions, off = false, onSee }) {
  const question = questions[item.questionId];
  return <li className="rl-answer" data-block-condition={item.questionId}><span><small>{item.level === "project" ? "Question du projet" : "Question de l’ouvrage"}</small>{question?.label || item.questionId}</span>
    <span className={`rl-chip ${off ? "is-off" : ""}`}>{expected(item)}</span>{question?.options.length > 0 && <button type="button" className="rl-link" data-block-question onClick={() => onSee(item.questionId)}>Voir la question et la règle associée</button>}</li>;
}

/** Quand ce texte est-il généré ? Réponses lues dans le moteur de rédaction. */
function Conditions({ block, questions, onSee }) {
  const { condition } = block, own = block.override?.condition, scope = block.override?.scope?.families || [];
  const items = own?.items?.length ? own.items : own?.questionId ? [own] : [];
  return <section data-block-conditions><h3>Quand ce texte est-il généré ?</h3>
    {!condition && <p>Aucune réponse du questionnaire ne le déclenche seule : il dépend de la fiche technique rattachée au projet.</p>}
    {condition?.always && <p className="rl-always"><Check size={17} aria-hidden="true" /> Toujours inclus, quelles que soient les réponses.</p>}
    {condition && !condition.always && condition.options.map((option, index) => <div key={index} className="rl-case" data-block-case>
      {index > 0 && <b className="rl-or">OU</b>}
      {option.families.length > 0 && <p>Ouvrages concernés : {familyNames(option.families)}.</p>}
      {option.all.length > 1 && <p><b>Toutes ces réponses sont nécessaires :</b></p>}
      {option.all.length === 0 && option.families.length > 0 && <p>Aucune réponse particulière n’est nécessaire.</p>}
      {option.all.length > 0 && <ul>{option.all.map((item) => <Answer key={`${item.level}${item.questionId}`} item={item} questions={questions} onSee={onSee} />)}</ul>}
      {option.unless.map((group, at) => <div key={at} className="rl-unless" data-block-unless><p><b>Sauf si</b>{group.families.length > 0 && ` (${familyNames(group.families)})`}</p><ul>{group.all.map((item) => <Answer key={item.questionId} off item={item} questions={questions} onSee={onSee} />)}</ul>
        {group.except.map((lifted, n) => <div key={n}><p>Cette exception ne joue pas si :</p><ul>{lifted.map((item) => <Answer key={item.questionId} item={item} questions={questions} onSee={onSee} />)}</ul></div>)}</div>)}
    </div>)}
    {condition && !condition.exact && <p className="lib-hint" data-block-inexact>Des cas rares peuvent échapper à cette description. Le test sur un projet donne toujours le résultat réel.</p>}
    {(items.length > 0 || scope.length > 0) && <div className="rl-case" data-block-agency-rule><p><b>Règle de mon agence</b> : votre version s’applique seulement {scope.length > 0 && `pour les ${familyNames(scope)}`}{scope.length > 0 && items.length > 0 && ", "}{items.length > 0 && "avec ces réponses"}. Sinon, le texte Standard est utilisé.</p>
      {items.length > 0 && <ul>{items.map((item, index) => <li key={index} className="rl-answer"><span>{index > 0 && <small>{own.operator === "OR" ? "ou" : "et"}</small>}{questions[item.questionId]?.label || "Question du questionnaire"}</span><span className="rl-chip">{item.values.join(" ou ")}</span></li>)}</ul>}</div>}
  </section>;
}

/** La question d'origine, ses réponses, et les textes que chacune déclenche ou écarte. */
function QuestionRule({ id, questions, blocks, onBack, onEdit }) {
  const question = questions[id];
  return <><button type="button" className="lib-back" data-block-question-back onClick={onBack}>Retour aux conditions</button>
    <section data-block-question-rule><h3>{question.label}</h3><p className="lib-hint">Conséquences de chaque réponse sur les textes de ce document. Les autres conditions du texte doivent aussi être remplies.</p>
      <ul className="rl-effects">{effectsOf(id, question.options, blocks).map(({ answer, on, off }) => <li key={answer} data-block-question-answer={answer}><b>{answer}</b>
        {on.length > 0 && <details open={on.length < 5}><summary>{plural(on.length, "texte")} déclenché{on.length > 1 ? "s" : ""}</summary><ul>{on.map((one) => <li key={one.id}>{one.title}</li>)}</ul></details>}
        {off.length > 0 && <details open={off.length < 5}><summary>{plural(off.length, "texte")} écarté{off.length > 1 ? "s" : ""}</summary><ul>{off.map((one) => <li key={one.id}>{one.title}</li>)}</ul></details>}
        {!on.length && !off.length && <p>Aucun effet sur ces textes.</p>}</li>)}</ul>
      {onEdit && <button type="button" data-block-question-edit onClick={onEdit}>Adapter la condition pour mon agence</button>}</section></>;
}

/** Versions du texte : en vigueur, brouillon, archivées, et le Standard qui ne change jamais. */
function History({ block, canPublish, onDone }) {
  const [data, setData] = useState(null), [diff, setDiff] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { apiFetch(`/writing-blocks/${encodeURIComponent(block.id)}/history`).then(setData).catch((reason) => setError(reason.message || "Historique indisponible.")); }, [block.id, block.version]);
  if (!data) return <p>{error || "Chargement…"}</p>;
  const back = async (version) => { setBusy(true); setError(""); try { await apiFetch(`/writing-blocks/${encodeURIComponent(block.id)}/history/${version}/draft`, { method: "POST", body: "{}" }); await onDone(`La version ${version} est reprise en brouillon : publiez-la pour l’appliquer.`); } catch (reason) { setError(reason.message || "Action impossible."); } finally { setBusy(false); } };
  return <section data-writing-block-history>{error && <p className="lib-error" role="alert">{error}</p>}
    {!data.versions.length && <p data-history-empty>Aucune personnalisation : le Standard Calepin s’applique.</p>}
    {data.versions.map((one) => <article key={one.version} className="rl-version" data-history-version={one.version} data-status={one.status}>
      <header><b>Version {one.version}</b><span className={`lib-status ${one.status === "PUBLISHED" ? "is-ok" : ""}`}>{one.statusLabel}</span></header>
      <small>{one.publishedAt ? `Publiée le ${day(one.publishedAt)}${one.publishedBy ? ` par ${one.publishedBy}` : ""}` : `Créée le ${day(one.createdAt)}${one.createdBy ? ` par ${one.createdBy}` : ""}`}</small>
      <p>{one.mode === "DISABLE" ? "Ce paragraphe n’est pas écrit." : diff === one.version ? <span data-history-diff><Diff before={plain(data.standard.text)} after={plain(one.effectiveText)} /></span> : <BlockText text={one.effectiveText} labels={block.variableLabels} />}</p>
      <div className="lib-actions">{one.mode !== "DISABLE" && <button type="button" data-history-diff-toggle onClick={() => setDiff(diff === one.version ? null : one.version)}>{diff === one.version ? "Masquer les différences" : "Comparer au Standard"}</button>}{canPublish && one.status !== "DRAFT" && <button type="button" data-history-restore disabled={busy} onClick={() => back(one.version)}>Reprendre en brouillon</button>}</div></article>)}
    <article className="rl-version" data-history-standard><header><b>Standard Calepin</b><span className="lib-status">Ne change jamais</span></header><p><BlockText text={data.standard.text} labels={block.variableLabels} /></p></article></section>;
}

/** « Tester sur un projet » : le vrai moteur dit si le bloc est inclus, et pourquoi. Rien n'est enregistré. */
function ProjectTest({ block, projects }) {
  const [project, setProject] = useState(""), [result, setResult] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState([]), [question, setQuestion] = useState(""), [value, setValue] = useState("");
  const name = projects.find((one) => one.id === project)?.name;
  useEffect(() => { getQuestionnaireCatalog().then((catalog) => setAsked((catalog.questions || []).filter((one) => /^Q-[PR]\d+$/.test(one.id) && String(one.options || "").includes(";")))).catch(() => {}); }, []);
  const run = async (answers = {}, id = project) => { setBusy(true); setError(""); setResult(null);
    const own = block.override;
    try { setResult(await previewWritingBlockOverride(block.id, { project_id: id, mode: own?.mode || "STANDARD", text: own?.text || "", condition: own?.condition || null, scope: own?.scope || null, answers })); } catch (reason) { setError(reason.message || "Test impossible."); } finally { setBusy(false); } };
  const choose = (id) => { setProject(id); setResult(null); setQuestion(""); setValue(""); if (id) run({}, id); };
  const included = result?.used && block.override?.mode !== "DISABLE";
  return <section className="rl-test" data-block-test><h3>Tester sur un projet</h3>
    <select aria-label="Projet à tester" data-block-test-project value={project} onChange={(event) => choose(event.target.value)}><option value="">{projects.length ? "Choisir un projet" : "Aucun projet avec le lot Plâtrerie"}</option>{projects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select>
    {busy && <p role="status">Test en cours…</p>}{error && <p className="lib-error" role="alert">{error}</p>}
    {result && <div className="rl-result" data-block-test-result={included ? "included" : "excluded"} aria-live="polite"><header><b>{name}</b><span className={`lib-status ${included ? "is-ok" : "is-warn"}`}>{included ? "Bloc inclus" : "Bloc non inclus"}</span></header>
      {result.used && block.override?.mode === "DISABLE" ? <p>Ce texte est masqué par votre agence.</p> : <WritingTest result={{ ...result, hunks: [], message: included ? "Conditions remplies dans ce projet" : "Ce qui manque dans ce projet" }} />}
      {included && result.after.length > 0 && <p className="notice-text">{result.after.join(" ")}</p>}</div>}
    {project && asked.length > 0 && <details data-block-test-other><summary>Essayer une autre réponse</summary><div className="lib-form"><label>Question <select data-block-test-question value={question} onChange={(event) => { setQuestion(event.target.value); setValue(""); }}><option value="">Choisir une question</option>{asked.map((one) => <option key={one.id} value={one.id}>{one.label}</option>)}</select></label>
      {question && <label>Réponse <select data-block-test-answer value={value} onChange={(event) => { setValue(event.target.value); if (event.target.value) run({ [question]: event.target.value }); }}><option value="">Choisir une réponse</option>{String(asked.find((one) => one.id === question).options).split(";").map((one) => one.trim()).filter(Boolean).map((one) => <option key={one}>{one}</option>)}</select></label>}</div></details>}</section>;
}

function BlockPanel({ block, blocks, questions, projects, parts, viewer, canPublish, note, onNote, onReload, onEdit, onClose }) {
  const [tab, setTab] = useState("text"), [asked, setAsked] = useState(""), [review, setReview] = useState(false), [compare, setCompare] = useState(false), [long, setLong] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const own = isAgencyText(block), edit = own || block.draft ? "Modifier le texte" : "Personnaliser pour mon agence", body = block.override?.mode === "COMPLETE" ? `${block.standardText} ${block.text === block.override.text ? block.text : block.override.text}` : block.text;
  const act = async (work, done) => { setBusy(true); setError(""); try { await work(); setReview(false); await onReload(); onNote(done); } catch (reason) { setError(reason.message || "Action impossible."); } finally { setBusy(false); } };
  const hidden = block.override?.mode === "DISABLE", draft = block.draft, after = draft && (draft.mode === "DISABLE" ? "Ce paragraphe ne sera plus écrit." : draft.mode === "COMPLETE" ? `${block.standardText} ${draft.text}` : draft.text);
  return <LibDrawer title={block.title} onClose={onClose} data-block-panel={block.id}>
    <p className="lib-hint" data-block-meta>{block.section} · {own ? "Mon agence" : "Standard Calepin"} · version {block.version}</p>
    <nav className="lib-tabs" role="tablist">{[["text", "Texte"], ["conditions", "Conditions"], ["history", "Historique"]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} data-block-tab={id} onClick={() => { setTab(id); setAsked(""); }}>{label}</button>)}</nav>
    {note && <p className="lib-done" role="status" data-writing-blocks-message>{note}</p>}{error && <p className="lib-error" role="alert">{error}</p>}
    {tab === "text" && <><section><h3>Texte généré</h3>{hidden ? <p>Ce paragraphe est masqué par votre agence.</p> : <p className={`notice-text ${long ? "" : "rl-clamp"}`} data-block-text><BlockText text={body} labels={block.variableLabels} /></p>}
      {!hidden && plain(body).length > 420 && <button type="button" className="rl-link" aria-expanded={long} data-writing-block-toggle onClick={() => setLong(!long)}>{long ? "Réduire le paragraphe" : "Voir le paragraphe complet"}</button>}
      {block.standardChanged && <p className="lib-status is-warn">Le Standard a changé depuis votre adaptation : relisez-la.</p>}
      {own && !hidden && <button type="button" className="rl-link" data-block-compare onClick={() => setCompare(!compare)}>{compare ? "Masquer la comparaison" : "Comparer au Standard Calepin"}</button>}{compare && own && <p className="notice-text" data-block-diff><Diff before={plain(block.standardText)} after={plain(body)} /></p>}</section>
      {draft && <section data-writing-block-draft><h3>Brouillon, pas encore appliqué</h3><p className="notice-text"><BlockText text={after} labels={block.variableLabels} /></p>
        {canPublish && !viewer && !review && <button type="button" data-writing-block-publish onClick={() => setReview(true)}>Relire et publier</button>}
        {review && <div className="rl-case" data-writing-block-review><p><b>Avant</b></p><p className="notice-text"><BlockText text={body} labels={block.variableLabels} /></p><p><b>Après</b></p><p className="notice-text"><BlockText text={after} labels={block.variableLabels} /></p><p>S’applique aux textes que vous (re)générez. Les documents déjà rédigés et les projets figés ne changent pas.</p>
          <div className="lib-actions"><button type="button" onClick={() => setReview(false)}>Retour</button><button type="button" className="lib-main" data-writing-block-publish-confirm disabled={busy} onClick={() => act(() => publishWritingBlockOverride(block.id), "Publié pour votre agence. Les documents déjà rédigés ne sont pas modifiés.")}>Publier</button></div></div>}</section>}
      {parts.length > 0 && <details data-notice-parts><summary>Morceaux de phrase ajoutés selon le projet ({parts.length})</summary><ul className="rl-parts">{parts.map((one) => <li key={one.id} data-notice-fragment={one.id}>{plain(one.text)}</li>)}</ul></details>}
      {!block.editable && <p className="lib-hint" data-writing-block-not-editable>Ce texte fait partie d’une phrase ou d’un chapitre composé par Calepin : il ne se modifie pas seul.</p>}
      {!viewer && block.editable && <div className="lib-actions"><button type="button" className="lib-main" data-block-edit onClick={onEdit}><Pencil size={15} /> {edit}</button>{own && canPublish && <button type="button" data-writing-block-restore disabled={busy} onClick={() => act(() => restoreWritingBlock(block.id), "Standard Calepin rétabli pour ce paragraphe.")}>Rétablir le Standard</button>}</div>}
      <p className="lib-hint">Modifier le texte ne change pas sa condition de déclenchement.</p></>}
    {tab === "conditions" && (asked ? <QuestionRule id={asked} questions={questions} blocks={blocks} onBack={() => setAsked("")} onEdit={!viewer && block.editable ? onEdit : null} /> : <Conditions block={block} questions={questions} onSee={setAsked} />)}
    {tab === "history" && <History block={block} canPublish={canPublish && !viewer} onDone={async (text) => { await onReload(); onNote(text); setTab("text"); }} />}
    {tab !== "history" && !asked && <ProjectTest block={block} projects={projects} />}
  </LibDrawer>;
}

/** Bibliothèque › textes automatiques du CCTP et de la Notice : une seule interface. `only` : un seul document (Faisabilité › Notice) ; `search` : recherche déjà saisie dans la page. */
export function RedactionLibrary({ canPublish = true, focusKey = "", only = "", search = null }) {
  const { isAgency } = useWorkspaces();
  const [documentKind, setDocument] = useState(only || (String(focusKey).startsWith("NOTICE.") ? "notice" : "cctp"));
  const [data, setData] = useState(null), [projects, setProjects] = useState([]), [viewer, setViewer] = useState(false), [error, setError] = useState(""), [note, setNote] = useState("");
  const [typed, setTyped] = useState(""), [origin, setOrigin] = useState(""), [use, setUse] = useState(""), [open, setOpen] = useState({}), [seen, setSeen] = useState(focusKey), [editing, setEditing] = useState("");
  // une réponse arrivée après un changement de document ne remplace jamais le document affiché
  const wanted = useRef(documentKind); wanted.current = documentKind;
  const load = useCallback(() => getWritingBlocks({ document: documentKind }).then((result) => { if (wanted.current !== documentKind) return; setData({ ...result, kind: documentKind }); setError(""); }, (reason) => { if (wanted.current === documentKind) setError(reason.message || "Textes indisponibles."); }), [documentKind]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { listProjectsForBlocks().then((list) => setProjects((list || []).filter((one) => (one.selected || []).includes("06")))).catch(() => {}); }, []);
  useEffect(() => { if (isAgency) getOrganization().then((team) => setViewer(team?.role === "viewer")).catch(() => {}); }, [isAgency]);
  const query = search ?? typed, notice = documentKind === "notice", ready = data?.kind === documentKind;
  const blocks = ready ? data.blocks.filter((block) => !/^\s*<!doctype/i.test(block.standardText)).map((block) => ({ ...block, title: block.title || plain(block.text).slice(0, 60) })) : [], questions = data?.questions || {};
  // Notice : un morceau de phrase se lit sous le paragraphe qui l'utilise. CCTP : chaque texte a sa ligne.
  const rows = notice ? blocks.filter((block) => block.editable) : blocks, pieces = (id) => (notice ? blocks.filter((block) => block.parents.includes(id)) : []);
  const words = fold(query).split(/\s+/).filter(Boolean), narrowed = words.length > 0 || Boolean(origin || use);
  const inside = (block) => fold([block.section, block.title, plain(block.text), plain(block.standardText), ...Object.values(block.variableLabels), ...pieces(block.id).map((one) => one.text), ...conditionRows(block.condition).flatMap((item) => [questions[item.questionId]?.label, ...item.values])].join(" "));
  const shown = rows.filter((block) => (!origin || block.origin === origin) && (!use || block.activation === use) && (!words.length || words.every((word) => inside(block).includes(word))));
  const sections = [...new Map(rows.map((block) => [block.sectionKey, block.section])).entries()];
  const current = blocks.find((block) => block.id === seen);
  const line = (block) => <li key={block.id} data-writing-block={block.id} data-origin={block.origin} data-reachable={block.reachable} data-editable={block.editable}>
    <button type="button" className="rl-row" data-block-open onClick={() => { setNote(""); setSeen(block.id); }}><span className="rl-main"><b>{block.title}</b><span className="rl-extract">{plain(block.text.replace(/\{(\w+)\}/g, (_, name) => `[${block.variableLabels[name] || pretty(name)}]`))}</span></span>
      <span className="rl-side"><span className={`lib-status ${block.activation === "ALWAYS" ? "is-ok" : "is-new"}`} data-block-use={block.activation}>{block.activation === "ALWAYS" ? "Toujours inclus" : "Conditionnel"}</span>{block.draft && <span className="lib-status is-warn">Brouillon</span>}<small>{block.override?.mode === "DISABLE" ? "Masqué par mon agence" : isAgencyText(block) ? "Mon agence" : "Standard Calepin"}</small></span><ChevronRight size={17} aria-hidden="true" /></button></li>;
  return <section className="lib framing rl" data-writing-blocks data-writing-blocks-document={documentKind}>
    {only && <header><h2>Textes de la notice</h2></header>}
    {(viewer || !canPublish) && <p className="lib-hint" data-notice-readonly>{viewer ? "Vous pouvez consulter ces textes. Seuls les membres autorisés peuvent les personnaliser." : "Vous pouvez préparer un brouillon. Un membre autorisé devra le publier."}</p>}
    <div className="rl-bar" data-writing-blocks-filters>
      {!only && <label>Document<select data-writing-blocks-kind value={documentKind} onChange={(event) => { setDocument(event.target.value); setOpen({}); setSeen(""); }}><option value="cctp">CCTP détaillé</option><option value="notice">Notice descriptive</option></select></label>}
      {search === null && <label className="rl-search">Recherche<span className="framing-search"><Search size={16} aria-hidden="true" /><input type="search" data-writing-blocks-search placeholder="Titre, texte, question, condition" value={typed} onChange={(event) => setTyped(event.target.value)} /></span></label>}
      <label>Origine<select data-writing-blocks-origin value={origin} onChange={(event) => setOrigin(event.target.value)}><option value="">Toutes</option><option value="CALEPIN_STANDARD">Standard Calepin</option><option value="AGENCY">Mon agence</option></select></label>
      <label>Utilisation<select data-writing-blocks-use value={use} onChange={(event) => setUse(event.target.value)}><option value="">Tous</option><option value="ALWAYS">Toujours inclus</option><option value="CONDITIONAL">Conditionnels</option></select></label></div>
    {error && <p className="lib-error" role="alert" data-writing-blocks-error>{error}</p>}{!ready && !error && <p data-writing-blocks-loading>Chargement…</p>}
    {ready && !shown.length && <p className="lib-empty" data-writing-blocks-empty>Aucun texte ne correspond.</p>}
    {ready && sections.map(([key, label]) => { const list = shown.filter((block) => block.sectionKey === key), unfolded = narrowed || Boolean(open[key]); if (!list.length) return null;
      return <section key={key} className="framing-section" data-writing-blocks-group={label}><header><button type="button" className="framing-fold" data-writing-blocks-fold aria-expanded={unfolded} disabled={narrowed} onClick={() => setOpen((now) => ({ ...now, [key]: !unfolded }))}><ChevronDown size={18} aria-hidden="true" /><span><b>{label}</b><small>{plural(list.length, "bloc")}</small></span></button></header>{unfolded && <ul>{list.map(line)}</ul>}</section>; })}
    {current && !editing && <BlockPanel key={current.id} block={current} blocks={blocks} questions={questions} projects={projects} parts={pieces(current.id)} viewer={viewer} canPublish={canPublish} note={note} onNote={setNote} onReload={load} onEdit={() => { setNote(""); setEditing(current.id); }} onClose={() => { setSeen(""); setNote(""); }} />}
    {editing && <WritingBlockDrawer key={editing} blockId={editing} testProjects={projects} onClose={() => { setEditing(""); load(); }} />}
  </section>;
}
