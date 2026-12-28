import { useCallback, useEffect, useState } from "react";
import { ChevronDown, Eye, Pencil, Search } from "lucide-react";
import { getOrganization, getWritingBlocks, listProjectsForBlocks } from "../api/client";
import { useWorkspaces } from "../hooks/useWorkspaces";
import { LibDrawer } from "./LibDrawer";
import { WritingBlockDrawer } from "./WritingBlockInline";
import "../library.css";
import "../framing-library.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
/** Texte d'un paragraphe : chaque information du projet est montrée par son nom, jamais par son code. */
function NoticeText({ text, labels }) {
  return String(text).split(/(\{\w+\})/).map((part, index) => (/^\{\w+\}$/.test(part) ? <span key={index} className="notice-info">{labels[part.slice(1, -1)] || "Information du projet"}</span> : part));
}

/** Bibliothèque de rédaction — Notice : des paragraphes complets, rangés par chapitre ; les morceaux de phrase restent sous le paragraphe qui les utilise. */
export function NoticeLibrary({ canPublish = true, focusKey = "" }) {
  const { isAgency } = useWorkspaces();
  const [blocks, setBlocks] = useState(null), [projects, setProjects] = useState([]), [viewer, setViewer] = useState(false), [error, setError] = useState("");
  const [query, setQuery] = useState(""), [origin, setOrigin] = useState(""), [use, setUse] = useState(""), [open, setOpen] = useState({}), [seen, setSeen] = useState(null), [editing, setEditing] = useState(focusKey);
  const load = useCallback(() => getWritingBlocks({ document: "notice" }).then((result) => { setBlocks(result.blocks || []); setError(""); }, (reason) => setError(reason.message || "Textes indisponibles.")), []);
  useEffect(() => { load(); listProjectsForBlocks().then((list) => setProjects((list || []).filter((one) => (one.selected || []).includes("06")))).catch(() => {}); }, [load]);
  useEffect(() => { if (isAgency) getOrganization().then((team) => setViewer(team?.role === "viewer")).catch(() => {}); }, [isAgency]);
  if (!blocks) return <p className="lib" data-notice-loading>{error || "Chargement…"}</p>;
  const whole = blocks.filter((block) => block.editable), pieces = (id) => blocks.filter((block) => block.parents.includes(id)), info = (block) => block.variables.map((name) => block.variableLabels[name]);
  const words = fold(query).split(/\s+/).filter(Boolean), narrowed = words.length > 0 || Boolean(origin || use);
  const shown = whole.filter((block) => (!origin || block.origin === origin) && (!use || block.activation === use) && words.every((word) => fold([block.section, block.title, block.text, ...info(block), ...pieces(block.id).map((one) => one.text)].join(" ")).includes(word)));
  const chapters = [...new Map(whole.map((block) => [block.sectionKey, block])).values()].sort((a, b) => a.sectionKey.localeCompare(b.sectionKey));
  const agency = (block) => block.origin === "AGENCY";
  const row = (title, value, set, options, attribute) => <div className="notice-filter" role="group" aria-label={title}><span>{title}</span>{options.map(([id, label]) => <button key={id || "all"} type="button" className={value === id ? "lib-main" : ""} aria-pressed={value === id} {...{ [attribute]: id || "all" }} onClick={() => set(id)}>{label}</button>)}</div>;
  const card = (block) => { const parts = pieces(block.id), edit = agency(block) || block.draft ? "Modifier" : "Personnaliser pour mon agence";
    return <li key={block.id} className="notice-card" data-notice-block={block.id} data-origin={block.origin}>
      <header><b>{block.title}</b><span className="framing-tags"><span className={`lib-status ${agency(block) ? "is-ok" : ""}`} data-notice-origin>{agency(block) ? "Mon agence" : "Standard Calepin"}</span><span className="lib-status">{block.activation === "ALWAYS" ? "Toujours inclus" : "Conditionnel"}</span>{block.draft && <span className="lib-status is-warn">Brouillon à publier</span>}{block.override?.mode === "DISABLE" && <span className="lib-status is-warn">Masqué</span>}{block.standardChanged && <span className="lib-status is-warn">Le Standard a changé : à relire</span>}</span></header>
      <p className="notice-text"><NoticeText text={block.text} labels={block.variableLabels} /></p>
      <small>{info(block).length ? `Données associées : ${info(block).join(", ")}` : "Aucune donnée du projet dans ce texte"} · version {block.version}</small>
      <details data-notice-parts><summary>Données et conditions utilisées</summary><p>{block.blockActivation}</p>{block.blockData.length > 0 && <p>Réponses utilisées dans ce chapitre : {block.blockData.join(", ")}.</p>}
        {parts.length > 0 && <><p><b>Fragments de texte dynamiques</b> : intégrés automatiquement dans le paragraphe « {block.title} ». Ils peuvent être personnalisés en modifiant ce paragraphe complet.</p><ul>{parts.map((one) => <li key={one.id} data-notice-fragment={one.id}>{one.text.trim()}</li>)}</ul>{!viewer && <button type="button" data-notice-edit-parent onClick={() => setEditing(block.id)}>Modifier le paragraphe complet</button>}</>}</details>
      <div className="lib-actions"><button type="button" data-notice-see onClick={() => setSeen(block)}><Eye size={15} /> Aperçu</button>{!viewer && <button type="button" data-notice-edit onClick={() => setEditing(block.id)}><Pencil size={15} /> {edit}</button>}</div></li>; };
  return <section className="lib framing" data-notice-library>
    <header><h2>Bibliothèque de rédaction — Notice</h2><p className="lib-hint">Personnalisez les textes utilisés pour rédiger les notices de votre agence. Les notices déjà rédigées ne changent pas.</p></header>
    {(viewer || !canPublish) && <p className="lib-hint" data-notice-readonly>{viewer ? "Vous pouvez consulter ce texte. Seuls les membres autorisés à modifier la bibliothèque de l’agence peuvent le personnaliser." : "Vous pouvez préparer un brouillon. Un membre autorisé à modifier la bibliothèque de l’agence devra le publier."}</p>}
    <label className="framing-search"><Search size={16} aria-hidden="true" /><input type="search" data-notice-search aria-label="Rechercher un texte de la notice" placeholder="Rechercher un titre, un mot, une donnée" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
    <div className="notice-filters">{row("Origine", origin, setOrigin, [["", "Tous"], ["CALEPIN_STANDARD", "Standard Calepin"], ["AGENCY", "Mon agence"]], "data-notice-filter-origin")}{row("Utilisation", use, setUse, [["", "Tous"], ["ALWAYS", "Toujours inclus"], ["CONDITIONAL", "Conditionnels"]], "data-notice-filter-use")}</div>
    {error && <p className="lib-error" role="alert">{error}</p>}{!shown.length && <p className="lib-empty" data-notice-none>Aucun texte ne correspond.</p>}
    {chapters.map((chapter, index) => { const rows = shown.filter((block) => block.sectionKey === chapter.sectionKey), unfolded = narrowed || (open[chapter.sectionKey] ?? index === 0); if (!rows.length) return null;
      return <section key={chapter.sectionKey} className="framing-section" data-notice-chapter={chapter.section}><header><button type="button" className="framing-fold" data-notice-fold aria-expanded={unfolded} disabled={narrowed} onClick={() => setOpen({ ...open, [chapter.sectionKey]: !unfolded })}><ChevronDown size={18} aria-hidden="true" /><span><b>{chapter.section}</b><small>{plural(rows.length, "paragraphe")}</small></span></button></header>{unfolded && <ul>{rows.map(card)}</ul>}</section>; })}
    {seen && <LibDrawer title={seen.title} onClose={() => setSeen(null)} data-notice-preview><p className="lib-hint">Les zones vertes sont remplies avec les réponses du projet.</p><section><h3>{agency(seen) ? "Version de mon agence" : "Standard Calepin"}</h3><p className="notice-text"><NoticeText text={seen.text} labels={seen.variableLabels} /></p></section>
      {agency(seen) && <section><h3>Standard Calepin</h3><p className="notice-text"><NoticeText text={seen.standardText} labels={seen.variableLabels} /></p></section>}{seen.draft && <section><h3>Brouillon, pas encore appliqué</h3><p className="notice-text">{seen.draft.mode === "DISABLE" ? "Ce texte ne sera plus écrit." : <NoticeText text={seen.draft.text} labels={seen.variableLabels} />}</p></section>}
      <section><h3>Quand est-il écrit ?</h3><p>{seen.blockActivation}</p></section>{!viewer && <div className="lib-actions"><button type="button" className="lib-main" data-notice-see-edit onClick={() => { setEditing(seen.id); setSeen(null); }}>{agency(seen) || seen.draft ? "Modifier" : "Personnaliser pour mon agence"}</button></div>}</LibDrawer>}
    {editing && <WritingBlockDrawer key={editing} blockId={editing} testProjects={projects} onClose={() => { setEditing(""); load(); }} />}
  </section>;
}
