import { useEffect, useRef, useState } from "react";
import { PickBar } from "./PickBar";
import { Copy, Ellipsis, FileSearch, Info, Layers3, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "../api/client";
import { InlinePersonalizationTrigger } from "./InlinePersonalization";
import { PanelResizer, usePanelOpen, usePanelWidth } from "./SidePanel";
import "../work-configurator.css";

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const text = (value) => (Array.isArray(value) ? value.join(" ; ") : String(value ?? "")).trim();
const fromDocument = (prov) => prov && (prov.origin === "DOCUMENT_INGESTION" || prov.level === "PUBLIC_DCE" || ["DOCUMENT_CONFIRMED", "DOCUMENT_INFERRED"].includes(prov.status)) && !prov.past;

/** D'où vient l'ouvrage. */
export function sourceOfWork(work, state) {
  const origin = state.templateOrigin?.[work.id];
  if (origin?.past) return "Historique";
  if (origin?.templateId || origin?.templateName) return "Modèle agence";
  return work.creationSource === "DOCUMENT_INGESTION" || fromDocument(state.provenance?.[work.id]?.["Q-W01"]) ? "Document projet" : "Création manuelle";
}

/** Dans un ouvrage repris, ce qui appartient à chaque projet : localisation, dimensions, performances, interfaces, cas particuliers. Le système, la composition et les matériaux restent réutilisables. */
const ownToProject = (id, step) => /^0[456]/.test(step || "") || /^Q-(W02|W03|G0[123])$/.test(id);

/** Un seul badge par réponse. Rend null quand il n'y a rien à signaler (réponse saisie à la main, question facultative vide). */
export function answerBadge({ id, step, value, status, prov, origin }) {
  if (status === "conflict") return { code: "conflict", label: "Conflit", tone: "bad" };
  if (status === "confirm") return { code: "confirm", label: "À confirmer", tone: "todo" };
  const filled = text(value) !== "";
  if (!filled) return origin?.values && ["Q-W02", "Q-W03"].includes(id) ? { code: "adapt", label: "À adapter", tone: "todo" } : null;
  if (prov?.validation === "CONFIRMED_BY_USER" && !(prov.origin === "DOCUMENT_INGESTION" && prov.status === "DOCUMENT_CONFIRMED")) return { code: "confirmed", label: "Confirmée", tone: "done" };
  if (prov?.validation === "EDITED_BY_USER") return { code: "edited", label: "Modifiée ici", tone: "" };
  if (fromDocument(prov)) return { code: "document", label: "Document projet", tone: "doc" };
  if (origin?.values && text(origin.values[id]) !== "" && text(origin.values[id]) === text(value)) {
    if (ownToProject(id, step) && !origin.validated) return { code: "adapt", label: "À adapter", tone: "todo", reused: true };
    return origin.past ? { code: "past", label: "Historique", tone: "doc", reused: true } : { code: "model", label: "Modèle agence", tone: "done", reused: true };
  }
  return null;
}

/** Badge d'une réponse : le détail (source, passage, date) s'ouvre au clic. Ce qui demande une décision reste affiché. */
export function AnswerOrigin({ badge, origin, onConfirm, children }) {
  if (!badge) return children;
  const name = origin?.past || origin?.templateName || "";
  if (["conflict", "confirm"].includes(badge.code)) return <div className="pl-origin" data-answer-badge={badge.code}><span className={`pl-badge is-${badge.tone}`}>{badge.label}</span>{children}</div>;
  return <details className="pl-origin" data-answer-badge={badge.code}><summary title="Voir d’où vient cette réponse"><span className={`pl-badge is-${badge.tone}`}>{badge.label}</span></summary>
    {badge.code === "adapt" && <p>{badge.reused ? `Valeur reprise de « ${name} ». Elle dépend du projet : gardez-la seulement si elle convient ici.` : "Cette information est propre à chaque projet : elle n’a pas été reprise."}{badge.reused && <button type="button" data-answer-keep onClick={onConfirm}>Garder pour ce projet</button>}</p>}
    {["past", "model"].includes(badge.code) && <p>Réponse reprise de « {name} »{origin?.versionNumber ? `, version ${origin.versionNumber}` : ""}. La modifier ici ne change pas l’original.</p>}
    {children}</details>;
}

/** Référence technique de la question : utile au support, jamais affichée d'office. */
export function QuestionRef({ id }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className="pl-ref" data-question-ref aria-expanded={open} aria-label="Détails techniques de la question" title="Détails techniques" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setOpen(!open); }}><Info size={14} aria-hidden="true" /></button>{open && <small data-question-code>Référence {id}</small>}</>;
}

/** Sommaire latéral : tous les ouvrages du lot, leur origine et ce qu'il reste à faire. */
export function WorkSummary({ works, all, nameOf, state, countOf, adaptOf, alertOf, activeId, creating, onOpen, onAdd, onEdit, onPersonalize, onDuplicate, onRemove, tools }) {
  const narrow = window.innerWidth < 900, [kept, setKept] = usePanelOpen("calepin.ouvrages"), [openSmall, setOpenSmall] = useState(false), closed = narrow ? !openSmall : !kept, setClosed = (next) => (narrow ? setOpenSmall(!next) : setKept(!next));
  const size = usePanelWidth("calepin.ouvrages.largeur", { initial: 340, min: 240, max: 560 }), list = useRef(null);
  useEffect(() => { const row = list.current?.querySelector("article.active"), box = row?.closest(".pl-side-body"); if (row && box && box.scrollHeight > box.clientHeight) row.scrollIntoView({ block: "nearest" }); }, [activeId, closed]);
  const Toggle = closed ? PanelLeftOpen : PanelLeftClose, active = all.find((work) => work.id === activeId);
  return <aside className={`pl-side${closed ? " is-closed" : ""}`} data-work-summary aria-label="Ouvrages du lot" style={{ "--works-width": `${size.width}px` }}>
    <header><b>Ouvrages du lot</b><em data-summary-count>{all.length}</em><button type="button" data-summary-toggle aria-expanded={!closed} aria-label={closed ? "Afficher la liste des ouvrages" : "Réduire la liste des ouvrages"} title={closed ? "Afficher la liste" : "Réduire la liste"} onClick={() => setClosed(!closed)}><Toggle size={17} aria-hidden="true" /></button></header>
    {closed && active && !creating && <button type="button" className="pl-side-current" onClick={() => setClosed(false)}>{nameOf(active)}</button>}
    <div className="pl-side-body" hidden={closed}>
      {tools}
      <div className="pl-work-list" ref={list}>{works.length === 0 && <p className="pl-works-intro">Aucun ouvrage ne correspond à cette recherche.</p>}{works.map((work) => {
        const own = countOf(work.id), adapt = adaptOf(work.id), close = (event) => { event.currentTarget.closest("details").open = false; };
        return <article key={work.id} className={work.id === activeId && !creating ? "active" : ""} data-work-open data-work-id={work.id} onClick={() => onOpen(work)}>
          <button type="button" className="pl-side-name" aria-current={work.id === activeId && !creating ? "true" : undefined}><b>{nameOf(work)}</b></button>
          <span className="pl-side-state">{alertOf(work.id) && <span className="pl-badge is-bad" data-work-conflict>Point à corriger</span>}
            {own.todo > 0 ? <span className="pl-badge is-todo" data-work-todo>{own.todo} à traiter</span> : adapt > 0 ? <span className="pl-badge is-todo" data-work-adapt>{adapt} à adapter</span> : <span className="pl-badge is-done" data-work-done>Renseigné</span>}</span>
          <details className="pl-work-more" data-work-more onClick={(event) => event.stopPropagation()}><summary aria-label={`Autres actions pour ${nameOf(work)}`}><Ellipsis size={16} /></summary><div className="pl-work-actions"><small data-summary-source title="Origine de l’ouvrage">{sourceOfWork(work, state)}</small>
            <button type="button" className="pl-work-edit" data-work-edit title="Modifier cet ouvrage dans ce projet" onClick={(event) => { close(event); onEdit(work); }}><Pencil size={14} /><span>Modifier</span></button>
            {onPersonalize && <span onClick={close}><InlinePersonalizationTrigger icon="settings" label="Personnaliser le modèle d’ouvrage de mon agence" onOpen={() => onPersonalize(work)} /></span>}
            <button type="button" title="Dupliquer cet ouvrage" onClick={(event) => { close(event); onDuplicate(work); }}><Copy size={14} /> Dupliquer</button>
            <button type="button" title="Supprimer cet ouvrage" onClick={(event) => { close(event); onRemove(work); }}><Trash2 size={14} /> Supprimer</button></div></details>
        </article>;
      })}</div>
      <button type="button" className="pl-add-work" onClick={onAdd}><Plus size={15} /> Ajouter un ouvrage</button>
    </div>
    {!closed && <PanelResizer {...size} label="Largeur de la liste des ouvrages" />}
  </aside>;
}

/** Trois façons d'ajouter un ouvrage. Celle qui évite de ressaisir est mise en avant dès qu'elle a quelque chose à proposer. */
export function WaysToAdd({ mode, onPick, library, detected, agency }) {
  const best = library > 0 ? "past" : detected > 0 ? "detected" : "";
  const ways = [["past", Layers3, "Reprendre mes ouvrages", agency ? "Modèles d’agence ou ouvrages de vos anciens CCTP" : "Ouvrages de vos anciens CCTP", library, "data-create-from-past"],
    ["detected", FileSearch, "Reprendre les ouvrages détectés", "Ouvrages lus dans les documents de ce projet", detected, "data-create-detected"],
    ["new", Plus, "Créer un ouvrage", "À partir du questionnaire standard", null, "data-create-new"]];
  return <div className="pl-ways" data-create-mode role="group" aria-label="Comment ajouter un ouvrage ?">{ways.map(([id, Icon, title, hint, count, mark]) => <button type="button" key={id} className={`${mode === id ? "on" : ""}${best === id ? " is-best" : ""}`} aria-pressed={mode === id} data-way={id} {...{ [mark]: "" }} onClick={() => onPick(id)}>
    <Icon size={18} aria-hidden="true" /><span><b>{title}</b><small>{hint}</small></span>{count > 0 && <em data-way-count>{count}</em>}</button>)}</div>;
}

/** Ouvrages lus dans les documents du projet, créés ici avec leurs réponses et leur source. */
export function DetectedWorks({ data, onCreate, onDone }) {
  const works = data?.works || [], ready = works.filter((one) => one.ready);
  const [picked, setPicked] = useState([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), [skipped, setSkipped] = useState([]);
  const chosen = ready.filter((one) => picked.includes(one.id));
  const create = async () => {
    setBusy(true); setError(""); setSkipped([]);
    try { const result = await onCreate(chosen.map((one) => one.body)); setPicked([]); setSkipped(result.skipped || []); if (result.created?.length && !result.skipped?.length) onDone(result.created); }
    catch (reason) { setError(reason.message || "Les ouvrages n’ont pas pu être créés."); } finally { setBusy(false); }
  };
  if (!data) return <p className="pl-works-intro" role="status">Recherche des ouvrages lus dans vos documents…</p>;
  if (data.error) return <p className="pl-works-intro" role="alert">La liste des ouvrages détectés n’a pas pu être chargée. Réessayez dans un instant.</p>;
  if (!works.length) return <p className="pl-works-intro" data-detected-empty>Aucun ouvrage à reprendre : soit les documents de ce projet n’ont pas encore été analysés, soit leurs ouvrages sont déjà créés. L’analyse se lance dans l’onglet « Documents ».</p>;
  return <div className="pw" data-detected-works>
    <span className="pl-works-intro">Les réponses lues sont reprises avec leur source. Celles qui sont incertaines resteront à confirmer.</span>
    <PickBar count={chosen.length} total={works.length} onAll={ready.length ? () => setPicked(ready.map((one) => one.id)) : null} onClear={() => setPicked([])}><button type="button" className="pw-use" data-detected-take disabled={busy} onClick={create}><Plus size={15} /> {busy ? "Création…" : "Ajouter au CCTP"}</button></PickBar>
    <ul>{works.map((one) => <li key={one.id} className={picked.includes(one.id) ? "is-picked" : undefined} data-detected-work={one.id}><label className="pw-head"><span className="pw-check"><input type="checkbox" disabled={!one.ready || busy} checked={picked.includes(one.id)} onChange={() => setPicked(picked.includes(one.id) ? picked.filter((id) => id !== one.id) : [...picked, one.id])} /></span>
      <span className="pw-name"><b>{one.name}</b><small>{[one.familyLabel, one.phase, one.location, one.page && `page ${one.page}`, plural(one.answers, "réponse lue", "réponses lues")].filter(Boolean).join(" · ")}</small>{!one.ready && <small className="pl-detected-why">{one.why}</small>}</span></label>
      {!one.ready && <button type="button" className="link-button" onClick={() => window.dispatchEvent(new CustomEvent("calepin:open-fact", { detail: { factId: one.factId } }))}>Régler dans Documents</button>}</li>)}</ul>
    {error && <p role="alert" className="pl-detected-why">{error}</p>}
    {skipped.length > 0 && <p role="alert" className="pl-detected-why" data-detected-skipped>Non créé : {skipped.map((one) => `${one.name} (${one.reason})`).join(" ; ")}</p>}
  </div>;
}

/** Ouvrages proposés par l'ingestion. Un projet sans ingestion n'a simplement rien à proposer. */
export function useDetectedWorks(projectId, active, again) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!projectId || !active) return undefined;
    let live = true;
    apiFetch(`/cctps/${projectId}/facts/work-proposals`).then((found) => live && setData({ works: (found.proposals || []).filter((one) => one.nature?.code === "AUTONOMOUS").map((one) => {
      const why = !one.family ? "Type d’ouvrage à préciser." : one.inConflict ? "Valeurs contradictoires à trancher." : one.same?.length ? `Un ouvrage au nom proche existe déjà : « ${one.same[0].label} ».` : "";
      return { id: one.id, name: one.name, familyLabel: one.familyLabel, phase: one.phase, location: one.location, page: one.source?.page, answers: (one.items || []).filter((item) => item.questionId && !item.identity).length, factId: one.sourceFactId || one.factIds[0], ready: !why, why,
        body: { fact_ids: one.factIds, name: one.name, family: one.family, location: one.location || null, lot_id: found.lotId, validate_facts: true, decisions: {}, prescriptions: (one.prescriptions || []).map((row) => row.text) } };
    }) }), (reason) => live && setData([403, 404].includes(reason.status) ? { works: [] } : { works: [], error: true }));
    return () => { live = false; };
  }, [projectId, active, again]);
  return data;
}
