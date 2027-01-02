import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardList, Pencil, X } from "lucide-react";
import { getOrganization, getQuestionnaireCatalog, clearProjectWritingBlock, setProjectWritingBlock, getWritingBlocks, previewWritingBlockOverride, publishWritingBlockOverride, restoreWritingBlock, saveWritingBlockOverride } from "../api/client";
import { useWorkspaces } from "../hooks/useWorkspaces";
import { AgencyWritings } from "./AgencyWritings";
import { openLibraryAt } from "./InlinePersonalization";
import { WritingTest } from "./WritingTest";
import { usePanelGuard } from "../hooks/usePanelGuard";
import { technicalChanges } from "../utils/technicalChanges";
import { clearLivePreview, commitHunks, showLivePreview } from "../utils/blockLivePreview";

const norm = (value) => String(value || "").replace(/\s+/g, " ").trim();
// Le HTML reste une donnée technique : l'utilisateur voit et modifie des paragraphes, jamais des balises.
const hasHtml = (value) => /<\/?[a-z][^>]*>/i.test(String(value || ""));
const ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&nbsp;": " ", "&apos;": "'" };
const toPlain = (value) => hasHtml(value) ? String(value).replace(/<\s*br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6])\s*>/gi, "\n").replace(/<li[^>]*>/gi, "• ").replace(/<[^>]+>/g, "").replace(/&(amp|lt|gt|quot|#39|nbsp|apos);/g, (m) => ENTITIES[m]).replace(/\n{3,}/g, "\n\n").trim() : String(value || "");
const escapeHtml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const toStored = (plain, like) => hasHtml(like) ? String(plain || "").split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => `<p>${escapeHtml(line)}</p>`).join("") : plain;
const cut = (value, size = 70) => { const text = norm(toPlain(value)); return text.length > size ? `${text.slice(0, size)}…` : text; };
const MODES = [["REPLACE", "Remplacer le texte Standard"], ["COMPLETE", "Ajouter un texte complémentaire"], ["DISABLE", "Ne plus utiliser pour mon agence"]];

/** CCTP-INLINE-WRITING-BLOCK-PERSONALIZATION-V1 : un crayon discret à côté de chaque paragraphe du CCTP qui provient d'un bloc de rédaction traçable.
 *  Le bloc est retrouvé par correspondance EXACTE du texte avec le catalogue (jamais par similarité) ; les crayons sont dessinés dans une couche à part : ils ne sont jamais écrits dans le HTML du chapitre. */
export function WritingBlockPencils({ rootRef, projectId, signature, document = "cctp", onEditSource, live = null }) {
  const [turn, setTurn] = useState(0), [blocks, setBlocks] = useState([]), [marks, setMarks] = useState([]), [openId, setOpenId] = useState(null);
  // CCTP-GENERATED-TEXT-01 : gabarits dont les variables viennent du questionnaire (le serveur donne variable -> question) ; un paragraphe qui en est issu n'est pas éditable ici.
  const [generated, setGenerated] = useState([]), [labels, setLabels] = useState({}), [sourceOpen, setSourceOpen] = useState(null);
  useEffect(() => { let live = true; getWritingBlocks({ document, projectId }).then((result) => {
    if (!live) return;
    setBlocks((result.blocks || []).filter((block) => block.editable && (block.kind === "template" && document === "notice" || norm(block.standardText || block.text).length >= 30)).map((block) => (document === "notice" && block.kind === "template" ? { ...block, res: [block.text, block.standardText, block.project?.text].filter(Boolean).map((value) => new RegExp(`^${norm(value).split(/\{\w+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.*?)")}\\.?$`)), fixed: norm(block.text).replace(/\{\w+\}/g, "").length } : block)).sort((a, b) => (a.res ? 1 : 0) - (b.res ? 1 : 0) || (b.fixed || 0) - (a.fixed || 0)));
    setGenerated((result.blocks || []).filter((block) => block.kind === "template" && Object.keys(block.variableSources || {}).length).map((block) => {
      const parts = [block.standardText || block.text, block.project?.text].filter(Boolean).map((value) => norm(toPlain(value)).split(/\{[A-Za-z_]\w*\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("(.+?)"));
      return { id: block.id, re: new RegExp(`^(?:${parts.join("|")})$`), questions: [...new Set(Object.values(block.variableSources))] };
    }));
  }).catch(() => {}); return () => { live = false; }; }, [document, projectId, turn]);
  useEffect(() => { if (!generated.length) return; getQuestionnaireCatalog().then((catalog) => setLabels(Object.fromEntries((catalog.questions || []).map((q) => [q.id, q.label])))).catch(() => {}); }, [generated.length]);
  const timer = useRef(null);
  const compute = useCallback(() => {
    const root = rootRef.current;
    if (!root) { setMarks([]); return; }
    // Zone visible : le plus petit cadre défilant qui contient le chapitre (jamais la page entière), pour que les crayons ne passent pas sous/sur l'en-tête.
    let scroller = root.parentElement;
    const pageBody = window.document.body;
    while (scroller && scroller !== pageBody) { const { overflowY } = window.getComputedStyle(scroller); if (/(auto|scroll)/.test(overflowY) && scroller.scrollHeight > scroller.clientHeight + 1) break; scroller = scroller.parentElement; }
    const own = root.getBoundingClientRect(), box = scroller && scroller !== pageBody ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight, right: window.innerWidth };
    const frame = { top: Math.max(own.top, box.top, 0), bottom: Math.min(own.bottom, box.bottom, window.innerHeight) };
    const found = [], used = new Set();
    // PB9qbHD8 : tout passage issu du questionnaire (surligné par « Voir mes réponses ») reçoit le même petit cahier, jamais un crayon ni une surbrillance permanente.
    const traced = [];
    try { const ranges = window.CSS?.highlights?.get?.("answer-trace"); if (ranges) for (const range of ranges) { const node = range.startContainer; if (node && node.nodeType === 1 && root.contains(node)) traced.push(node); } } catch { /* API de surbrillance indisponible */ }
    traced.forEach((block) => {
      const rect = block.getBoundingClientRect();
      if (rect.top < frame.top || rect.top + 34 > frame.bottom || rect.height === 0) return;
      found.push({ id: null, source: ["trace"], el: block, traced: true, key: `trace:${found.length}`, top: rect.top + 2, left: Math.min(rect.right + 6, window.innerWidth - 34) });
    });
    // Paragraphes : p, li, et les div « feuilles » (le chapitre généré écrit souvent ses paragraphes en div).
    root.querySelectorAll("p, li, div").forEach((element) => {
      if (element.tagName === "DIV" && element.querySelector("p, li, div, table, ul, ol, h1, h2, h3, h4, h5, h6")) return;
      if (element.closest("table, [data-writing-block-pencils]")) return;
      if (traced.some((block) => block === element || block.contains(element))) return;   // déjà couvert par le cahier du passage tracé
      const isNotice = document === "notice";
      const text = isNotice ? norm(element.textContent).replace(/\.$/, "") : norm(element.textContent);   // Notice : une puce se termine par un point ajouté à l'assemblage
      if (text.length < 30) return;
      const block = blocks.find((item) => (isNotice || !used.has(item.id)) && (isNotice ? [text, norm(element.textContent)].some((candidate) => item.res ? item.res.some((re) => re.test(candidate)) : norm(item.text) === candidate || norm(item.standardText) === candidate || norm(toPlain(item.project?.text)).replace(/\.$/, "") === text) : (norm(item.text) === text || norm(item.standardText) === text || norm(toPlain(item.project?.text)) === text)));   // Notice : le même texte revient pour chaque ouvrage, chaque occurrence a son crayon
      const rect = element.getBoundingClientRect();
      const fromQuestionnaire = generated.find((item) => item.re.test(norm(element.textContent)));
      if (fromQuestionnaire && !(rect.top < frame.top || rect.top + 34 > frame.bottom || rect.height === 0)) { found.push({ id: null, source: fromQuestionnaire.questions, el: element, key: `source:${fromQuestionnaire.id}:${found.length}`, top: rect.top + 2, left: Math.min(rect.right + 6, window.innerWidth - 34) }); return; }
      if (fromQuestionnaire) return;
      if (rect.top < frame.top || rect.top + 34 > frame.bottom || rect.height === 0) return;   // le crayon (30 px + marge) doit tenir entièrement dans la zone visible
      // Sans bloc exact : le crayon reste visible et ouvre le volet « Pourquoi ce paragraphe ? » (le serveur retrouve le bloc par proximité, ou dit qu'il n'y en a pas).
      if (block) used.add(block.id);
      found.push({ id: block ? block.id : null, el: element, text: block ? "" : element.innerText.trim(), key: `${block ? block.id : "passage"}:${found.length}`, top: rect.top + 2, left: Math.min(rect.right + 6, window.innerWidth - 34) });
    });
    setMarks(found);
  }, [blocks, generated, rootRef, document]);
  const schedule = useCallback(() => { window.clearTimeout(timer.current); timer.current = window.setTimeout(compute, 250); }, [compute]);
  useEffect(() => {
    schedule();
    const root = rootRef.current;
    const observer = root && typeof MutationObserver !== "undefined" ? new MutationObserver(schedule) : null;
    observer?.observe(root, { childList: true, subtree: true, characterData: true });
    // Défilement : recalcul à chaque image (les crayons suivent leur paragraphe sans décalage) ; le reste est temporisé.
    let frameId = 0;
    const follow = () => { if (frameId) return; frameId = window.requestAnimationFrame(() => { frameId = 0; compute(); }); };
    window.addEventListener("scroll", follow, true); window.addEventListener("resize", schedule);
    return () => { observer?.disconnect(); window.removeEventListener("scroll", follow, true); window.removeEventListener("resize", schedule); window.clearTimeout(timer.current); if (frameId) window.cancelAnimationFrame(frameId); };
  }, [schedule, signature, rootRef]);
  // Un seul crayon à la fois : celui du paragraphe survolé, ou qui contient le curseur
  const layer = useRef(null), near = useRef(null), marksRef = useRef(marks); marksRef.current = marks;
  const showNear = () => layer.current?.querySelectorAll(".wb-pencil").forEach((button, index) => button.toggleAttribute("data-near", Boolean(near.current && marksRef.current[index]?.el === near.current)));
  useEffect(showNear, [marks]);
  useEffect(() => {
    const at = (node) => { if (!node || layer.current?.contains(node) || !rootRef.current?.contains(node)) return; const mark = marksRef.current.find((one) => one.el?.contains(node)); if ((mark?.el || null) !== near.current) { near.current = mark?.el || null; showNear(); } };
    const over = (event) => at(event.target), caret = () => { const node = window.getSelection()?.anchorNode; at(node?.nodeType === 3 ? node.parentElement : node); };
    window.document.addEventListener("mouseover", over); window.document.addEventListener("selectionchange", caret);
    return () => { window.document.removeEventListener("mouseover", over); window.document.removeEventListener("selectionchange", caret); };
  }, [rootRef]);
  // Le petit cahier ouvre la fenêtre « D'où vient ce passage ? » (celle de la surbrillance) : on rejoue le clic sur le paragraphe, sans seconde fenêtre.
  // Repli (traçabilité indisponible, aucune fenêtre ouverte) : l'ancien bloc « Généré depuis le questionnaire ».
  const openTrace = (mark) => {
    if (sourceOpen?.key === mark.key) { setSourceOpen(null); return; }
    window.getSelection()?.removeAllRanges();
    mark.el?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    window.setTimeout(() => { if (!mark.traced && !window.document.querySelector("[data-answer-trace-popover]")) setSourceOpen(mark); }, 80);
  };
  return <>
    <div ref={layer} className="wb-pencil-layer" data-writing-block-pencils aria-hidden={false}>{marks.map((mark) => mark.source ? <button key={mark.key} type="button" className="inline-pencil wb-pencil wb-source" data-writing-block-source={mark.source.join(",")} title={mark.traced ? "D’où vient ce passage ?" : `Généré depuis le questionnaire — ${mark.source.map((id) => labels[id] || id).join(" · ")}`} aria-label="Généré depuis le questionnaire : voir les réponses sources" style={{ position: "fixed", top: mark.top, left: mark.left, zIndex: 30 }} onMouseDown={(event) => event.preventDefault()} onPointerEnter={() => mark.el?.setAttribute("data-trace-hover", "")} onPointerLeave={() => mark.el?.removeAttribute("data-trace-hover")} onClick={() => openTrace(mark)}><ClipboardList size={14} /></button> : <button key={mark.key || mark.id} type="button" className="inline-pencil wb-pencil" data-writing-block-pencil={mark.id || "passage"} title={mark.id ? "Personnaliser ce texte pour mon agence" : "Voir d’où vient ce paragraphe"} aria-label={mark.id ? "Personnaliser ce texte pour mon agence" : "Voir d’où vient ce paragraphe"} style={{ position: "fixed", top: mark.top, left: mark.left, zIndex: 30 }} onMouseDown={(event) => event.preventDefault()} onPointerEnter={() => mark.el?.setAttribute("data-trace-hover", "")} onPointerLeave={() => mark.el?.removeAttribute("data-trace-hover")} onClick={() => { if (!mark.id) { window.dispatchEvent(new CustomEvent("calepin:passage-edit", { detail: { text: mark.text } })); return; } setOpenId(mark.id); window.dispatchEvent(new CustomEvent("calepin:writing-block", { detail: { id: mark.id } })); }}><Pencil size={14} /></button>)}</div>
    {sourceOpen && <div className="wb-source-popover" data-writing-block-source-popover role="dialog" aria-label="Texte généré depuis le questionnaire" style={{ position: "fixed", top: Math.min(sourceOpen.top + 34, window.innerHeight - 190), left: Math.max(12, Math.min(sourceOpen.left - 290, window.innerWidth - 310)), zIndex: 40 }}>
      <b>Généré depuis le questionnaire</b>
      <small>Ce texte se calcule à partir de vos réponses : pour le changer, modifiez la réponse source, le CCTP sera recalculé.</small>
      {sourceOpen.source.map((id) => <button key={id} type="button" className="secondary" data-writing-block-source-edit={id} onClick={() => { setSourceOpen(null); onEditSource?.(id); }}>Modifier la réponse source : {labels[id] || id}</button>)}
      <button type="button" className="link-button" onClick={() => setSourceOpen(null)}>Fermer</button></div>}
    {openId && <WritingBlockDrawer key={openId} blockId={openId} projectId={projectId} live={live} onClose={() => { setOpenId(null); setTurn((now) => now + 1); }} />}
  </>;
}

const savedOf = (target, block) => (target.savedFrom ? target.savedFrom(block) : target.saved);
const baseOf = (target, block) => { const saved = savedOf(target, block); return saved ? { mode: saved.mode, text: toPlain(saved.text) } : { mode: "REPLACE", text: toPlain(block.text) }; };
const condsOf = (saved) => ((saved?.condition?.items || []).length ? saved.condition.items : saved?.condition?.questionId ? [saved.condition] : []).map((item) => ({ q: item.questionId, values: item.values || [] }));

/** `targets` (LIB-UX-14) : portées en plus, propres à un ouvrage. [{ id, label, note, saved, save(mode, text), reset(), test(mode, text), done }] ; la première est choisie à l'ouverture. */
export function WritingBlockDrawer({ blockId, projectId, onClose, targets = null, testProjects = null, live = null }) {
  // `live` : { state, root(), onApplied() }. Le document ouvert à l'écran : aperçu dans la page pendant la saisie, puis mise à jour à l'enregistrement.
  const panel = useRef(null), resultRef = useRef(null), liveRef = useRef(live), [inPage, setInPage] = useState(null); liveRef.current = live;
  const isNotice = String(blockId).startsWith("NOTICE."), docs = isNotice ? "notices" : "CCTP", [testId, setTestId] = useState("");
  const { isAgency } = useWorkspaces();
  const [block, setBlock] = useState(null), [error, setError] = useState(""), [notice, setNotice] = useState(""), [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("REPLACE"), [text, setText] = useState(""), [preview, setPreview] = useState(null), [canPublish, setCanPublish] = useState(!isAgency), [readOnly, setReadOnly] = useState(false);
  const [writings, setWritings] = useState(false), [taken, setTaken] = useState(null);   // LIB-UX-08 : ancien texte de l'agence repris dans le champ
  const area = useRef(null);
  const insertVariable = (name) => { const field = area.current, at = field ? field.selectionStart : text.length, end = field ? field.selectionEnd : at; setText(`${text.slice(0, at)}{${name}}${text.slice(end)}`); setPreview(null); window.setTimeout(() => { field?.focus(); field?.setSelectionRange(at + name.length + 2, at + name.length + 2); }, 0); };
  const [whenOpen, setWhenOpen] = useState(null);
  const [sectionOnly, setSectionOnly] = useState(false);
  const [scope, setScope] = useState((targets?.find((one) => one.initial) || targets?.[0])?.id || "agency"), target = targets?.find((one) => one.id === scope) || null, targetNow = useRef(target), [tested, setTested] = useState(null), scopeNow = useRef(scope);
  scopeNow.current = scope; targetNow.current = target;   // NOTICE-DOC-002/003 : « Ce projet » (surcharge locale) ou « Mon agence » (brouillon puis publication)
  const [neighbours, setNeighbours] = useState({ before: null, after: null }), [questionSearch, setQuestionSearch] = useState("");
  const [questions, setQuestions] = useState([]), [conds, setConds] = useState([]), [condOp, setCondOp] = useState("AND"), [families, setFamilies] = useState([]);
  const condQ = conds[0]?.q || "", condValues = conds[0]?.values || [];   // première condition : lue et écrite comme avant ; les suivantes s'ajoutent avec « Ajouter une condition »
  const setCondQ = (q) => setConds((current) => (q ? [{ q, values: current[0]?.q === q ? current[0].values : [] }, ...current.slice(1)] : []));
  const setCondValues = (values) => setConds((current) => (current.length ? [{ ...current[0], values }, ...current.slice(1)] : current));
  useEffect(() => { getQuestionnaireCatalog().then((catalog) => setQuestions((catalog.questions || []).filter((q) => String(q.options || "").includes(";")))).catch(() => {}); }, []);
  const load = useCallback((keepScope = true) => getWritingBlocks({ document: String(blockId).startsWith("NOTICE.") ? "notice" : "cctp", projectId }).then((result) => { const found = (result.blocks || []).find((item) => item.id === blockId); if (!found) { setError(`Ce texte n’est pas modifiable depuis ${isNotice ? "la notice" : "le CCTP"}.`); return; } setBlock(found); const same = (result.blocks || []).filter((item) => item.sectionKey === found.sectionKey), at = same.findIndex((item) => item.id === blockId); setNeighbours({ before: at > 0 ? same[at - 1] : null, after: at >= 0 && at < same.length - 1 ? same[at + 1] : null }); const here = keepScope === true ? scopeNow.current : !targetNow.current && found.project && !found.project.agency && found.project.mode !== "STANDARD" ? "project" : scopeNow.current; if (here !== scopeNow.current) setScope(here); fill(found, here); if (targetNow.current) { const own = baseOf(targetNow.current, found); setMode(own.mode); setText(own.text); } }).catch((reason) => setError(reason?.message || "Texte indisponible")), [blockId, projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(false); }, [load]);
  useEffect(() => { if (isAgency) getOrganization().then((team) => { setCanPublish(Boolean(team?.canManageLibrary)); setReadOnly(team?.role === "viewer"); }).catch(() => {}); }, [isAgency]);
  // Texte de départ selon la portée : celui de ce projet, sinon celui de l'agence, sinon le Standard.
  const ownOf = (found, where) => (where === "project" && found?.project && found.project.mode !== "STANDARD" ? found.project : found?.draft || found?.override);
  const fill = (found, where) => { const own = ownOf(found, where); setConds(condsOf(own)); setCondOp(own?.condition?.operator === "OR" ? "OR" : "AND"); setFamilies(own?.scope?.families || []); setSectionOnly(Boolean(own?.scope?.sections?.length)); setMode(own?.mode || "REPLACE"); setText(toPlain(own ? (own.mode === "DISABLE" ? "" : own.text) : found.text)); };
  const act = async (fn, done, reread = true) => { setBusy(true); setError(""); setNotice(""); try { const said = await fn(); if (reread) await load(); setNotice(typeof said === "string" ? said : done); return true; } catch (reason) { setError(reason?.detail?.message || reason?.message || "Action impossible."); return false; } finally { setBusy(false); } };
  const agencyBase = () => { const own = block.draft || block.override; return { mode: own?.mode || "REPLACE", text: toPlain(block.draft ? block.draft.text : own && own.mode !== "REPLACE" ? "" : block.text) }; };
  const targetBase = target && block ? baseOf(target, block) : null, targetDirty = Boolean(targetBase) && (mode !== targetBase.mode || (mode !== "DISABLE" && text.trim() !== targetBase.text.trim()));
  const chooseScope = (value) => { if (!targets) { if (block && !diff.length) fill(block, value); setScope(value); setNotice(""); setPreview(null); return; } const next = targets.find((one) => one.id === value) || null, own = block ? next ? baseOf(next, block) : agencyBase() : null; if (own && !(target ? targetDirty : diff.length > 0)) { setMode(own.mode); setText(own.text); } setScope(value); setNotice(""); setTested(null); };
  const after = mode === "DISABLE" ? "Ce texte ne sera plus écrit pour votre agence." : mode === "COMPLETE" ? `${toPlain(block?.standardText)}\n${text}` : text;
  const FAMILY = { cloison: "Cloisons", doublage: "Doublages", plafond: "Plafonds" };
  const questionLabel = (id) => questions.find((q) => q.id === id)?.label || id;
  const saved = ownOf(block, scope);
  const describe = (list, op) => (list.length ? list.map((c) => `${questionLabel(c.q)} = ${c.values.join(" ou ") || "…"}`).join(op === "OR" ? " OU " : " ET ") : "Toujours");
  const savedConds = condsOf(saved);
  const conditionPayload = conds.length > 1 ? { operator: condOp, items: conds.map((c) => ({ questionId: c.q, values: c.values })) } : conds.length ? { questionId: conds[0].q, values: conds[0].values } : null;
  const prettyVar = (name) => { if (block?.variableLabels?.[name]) return block.variableLabels[name]; const known = { nature: "Nature de l’opération", dest: "Destination du bâtiment", article_title_text: "Nom de l’ouvrage" }[name]; if (known) return known; const s = String(name).replace(/_/g, " ").toLowerCase(); return s.charAt(0).toUpperCase() + s.slice(1); };
  const missingVars = block?.kind === "template" && mode === "REPLACE" ? (block.variables || []).filter((v) => !text.includes(`{${v}}`)) : [];
  const diff = block ? [
    mode !== "DISABLE" && text.trim() !== toPlain(saved?.text || block.text || "").trim() && "Texte modifié",
    mode !== (saved?.mode || "REPLACE") && mode !== "DISABLE" && (mode === "COMPLETE" ? "Texte ajouté après le paragraphe" : "Texte remplacé"),
    mode === "DISABLE" && saved?.mode !== "DISABLE" && "Ce paragraphe ne sera plus écrit pour votre agence",
    describe(conds, condOp) !== describe(savedConds, saved?.condition?.operator === "OR" ? "OR" : "AND") && `Condition : ${describe(conds, condOp)}`,
    JSON.stringify([...families].sort()) !== JSON.stringify([...(saved?.scope?.families || [])].sort()) && `Périmètre : ${families.length ? families.map((f) => FAMILY[f] || f).join(", ") : "tous les ouvrages"}`,
  ].filter(Boolean) : [];
  const valid = missingVars.length ? false : target ? block && targetDirty && (mode === "DISABLE" || text.trim().length >= (mode === "REPLACE" ? 20 : 5)) : block && conds.every((c) => c.values.length > 0) && (mode === "DISABLE" || (mode === "REPLACE" ? text.trim().length >= 20 && text.trim() !== toPlain(block.standardText || "").trim() : text.trim().length >= 5));
  // Fermeture par la croix, un clic à l'extérieur ou Échap ; une modification non enregistrée demande confirmation.
  const dirty = target ? targetDirty : diff.length > 0;
  const stored = mode === "DISABLE" ? "" : toStored(text, block?.standardText), ruleScope = families.length || sectionOnly ? { ...(families.length ? { families } : {}), ...(sectionOnly ? { sections: [block?.sectionKey] } : {}) } : null;
  const ask = (as = mode, where = projectId) => previewWritingBlockOverride(block.id, { project_id: where, mode: as, text: as === "STANDARD" ? "" : stored, ...(as === "STANDARD" ? {} : { condition: conditionPayload, scope: ruleScope }), ...(live?.state && where === projectId ? { state: { project: live.state.project || {}, works: live.state.works || [], workTexts: live.state.workTexts || {} } } : {}) });
  // Projet sans ouvrage décrit : le moteur ne peut rien rendre, mais un paragraphe fixe se remplace mot pour mot.
  const changesOf = (result, as = mode) => {
    if (result?.rendered) return result.hunks || [];
    if (!result || block.kind === "template" || conds.length || families.length) return [];
    const root = liveRef.current?.root?.(), now = toPlain(block.project && block.project.mode === "REPLACE" ? block.project.text : block.text), lines = (value) => String(value).split("\n").map((line) => line.trim()).filter(Boolean), same = (node) => norm(node.textContent).replace(/\.$/, "") === norm(now).replace(/\.$/, "");
    const count = root ? [...root.querySelectorAll("p, li")].filter(same).length : 0, next = as === "STANDARD" ? toPlain(block.standardText) : after;
    return Array.from({ length: count }, () => ({ before: lines(now), after: mode === "DISABLE" && as !== "STANDARD" ? [] : lines(next), previous: "", next: "" }));
  };
  const showTest = (result) => { setPreview(result); window.setTimeout(() => resultRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 60); };
  // Aperçu dans la page, pendant la saisie
  const signature = JSON.stringify([mode, stored, conditionPayload, ruleScope, scope]), wanted = useRef("");
  useEffect(() => {
    if (!live?.root || target || !block || readOnly) return undefined;
    wanted.current = signature;
    if (!dirty || !valid) { clearLivePreview(); setInPage(null); return undefined; }
    const timer = window.setTimeout(() => ask().then((result) => { if (wanted.current !== signature) return; const hunks = changesOf(result), root = liveRef.current?.root?.(); let shown = showLivePreview(root, hunks); if (!shown.done && result.standardHunks?.length) shown = showLivePreview(root, result.standardHunks); setInPage({ ...shown, status: result.status, message: result.message }); }).catch(() => {}), 500);
    return () => window.clearTimeout(timer);
  }, [signature, dirty, valid, block]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { wanted.current = ""; clearLivePreview(); }, []);
  /** Met à jour le document ouvert après un enregistrement. Un passage modifié à la main reste tel quel. */
  const writeInPage = (result, as) => {
    wanted.current = ""; clearLivePreview(); setInPage(null);
    const root = liveRef.current?.root?.(); if (!root?.isConnected || !root.isContentEditable || !result) return "";
    let made = commitHunks(root, changesOf(result, as)); if (!made.done && result.standardHunks?.length) made = commitHunks(root, result.standardHunks);
    if (made.done) liveRef.current.onApplied?.();
    const doc = isNotice ? "cette notice" : "ce CCTP";
    return `${made.done ? ` ${made.done} passage${made.done > 1 ? "s mis" : " mis"} à jour dans ${doc}.` : ""}${made.kept ? ` ${made.kept} passage${made.kept > 1 ? "s modifiés" : " modifié"} à la main ${made.kept > 1 ? "restent inchangés" : "reste inchangé"}.` : ""}`;
  };
  const measured = (as) => (live?.root ? ask(as).catch(() => null) : Promise.resolve(null));
  const saveProject = () => act(async () => { const result = await measured(); await setProjectWritingBlock(projectId, block.id, mode, stored, { condition: conditionPayload, scope: ruleScope }); return `Enregistré pour ce projet.${writeInPage(result) || (live?.root ? "" : " Utilisé à la prochaine rédaction du chapitre.")} Rien ne change pour les autres projets.`; }, "");
  const saveAgency = () => act(async () => {
    const result = projectId ? await measured() : null; await saveWritingBlockOverride(block.id, stored, mode, conditionPayload, ruleScope);
    if (!projectId) return "Brouillon enregistré. Relisez-le puis publiez-le pour votre agence.";
    try { await setProjectWritingBlock(projectId, block.id, mode, stored, { condition: conditionPayload, scope: ruleScope, agency: true }); } catch (reason) { wanted.current = ""; clearLivePreview(); return `Brouillon enregistré pour votre agence. Ce projet n’a pas été modifié : ${reason?.message || "action impossible."}`; }
    return `${isNotice ? "Appliqué à cette notice" : "Appliqué à ce CCTP"} et enregistré en brouillon pour votre agence.${writeInPage(result)} Publiez-le pour l’utiliser dans vos futurs projets.`;
  }, "");
  const backToStandard = (where) => act(async () => {
    const mine = where === "project" || Boolean(block.project?.agency), result = projectId && mine ? await measured("STANDARD") : projectId && !block.project ? await measured("STANDARD") : null;
    if (where === "project") await setProjectWritingBlock(projectId, block.id, "STANDARD", ""); else { await restoreWritingBlock(block.id); if (projectId && block.project?.agency) await clearProjectWritingBlock(projectId, block.id); }
    return `${where === "project" ? "Ce projet revient au Standard." : "Standard Calepin rétabli pour ce texte."}${writeInPage(result, "STANDARD")}`;
  }, "");
  const saveTarget = () => act(() => target.save(mode, stored, block), target?.done);
  const canSave = !readOnly && !busy && Boolean(valid);
  const { requestClose, dialog } = usePanelGuard({ node: panel, dirty, onClose, outside: false, onSave: canSave ? (target ? saveTarget : scope === "project" ? saveProject : saveAgency) : null });
  return <><div data-writing-block-backdrop aria-hidden="true" onClick={requestClose} style={{ position: "fixed", inset: 0, background: live?.root ? "transparent" : "rgba(20,30,25,.28)", zIndex: 1299 }} />{dialog}<aside ref={panel} className="inline-drawer" role="dialog" aria-label="Personnaliser ce bloc" data-writing-block-drawer style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(480px, 100vw)", boxSizing: "border-box", background: "var(--paper, #fff)", boxShadow: "-4px 0 24px rgba(0,0,0,.18)", padding: 16, overflowY: "auto", zIndex: 1300, display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 10, alignContent: "start" }}>
    <header style={{ position: "sticky", top: -16, background: "var(--paper, #fff)", margin: "-16px -16px 0", padding: "16px 16px 8px", zIndex: 2, display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}><div style={{ minWidth: 0 }}><small className="eyebrow">{readOnly ? "Voir le bloc" : "Modifier le bloc"}</small><h3 style={{ margin: "2px 0" }}>{block?.title || block?.section || (isNotice ? "Texte de la notice" : "Texte du CCTP")}</h3>{block && <span className={`canon-badge ${block.origin === "AGENCY" ? "agency" : ""}`} data-writing-block-origin style={{ fontSize: 11 }}>{block.project?.agency ? "Version agence, en brouillon" : block.project && block.project.mode !== "STANDARD" ? "Version de ce projet" : block.origin === "AGENCY" ? "Version agence" : block.origin === "PROJECT" ? "Version projet" : "Standard Calepin"}</span>}
      {block && !readOnly && projectId && !targets && <span role="radiogroup" aria-label="Portée de la modification" data-writing-block-scope style={{ display: "inline-flex", gap: 4, marginLeft: 8 }}>{[["project", isNotice ? "Cette notice" : "Ce projet"], ["agency", "Mon agence"]].map(([value, label]) => <label key={value} className={scope === value ? "primary" : "secondary"} style={{ cursor: "pointer", padding: "2px 10px", borderRadius: 8, border: "1px solid #cfd9d4" }}><input type="radio" name="wb-scope" data-writing-block-scope-option={value} checked={scope === value} onChange={() => chooseScope(value)} style={{ position: "absolute", opacity: 0, width: 1, height: 1 }} />{label}</label>)}</span>}</div>
      <button type="button" className="secondary" aria-label="Fermer" data-writing-block-drawer-close onClick={requestClose} style={{ flex: "0 0 auto", width: 34, height: 34, padding: 0, display: "grid", placeItems: "center" }}><X size={16} /></button></header>
    {error && <div className="err" role="alert" data-writing-block-drawer-error>{error}</div>}
    {notice && <p className="ok" role="status" data-writing-block-drawer-notice>{notice}</p>}
    {block && <>
      {targets && !readOnly && <fieldset data-writing-block-targets style={{ display: "grid", gap: 4, margin: 0, padding: "8px 12px 10px", border: "1px solid #cfd9d4", borderRadius: 10 }}><legend style={{ padding: "0 4px", fontWeight: 700 }}>Où appliquer ce texte ?</legend>
        {[...targets, ...(projectId ? [{ id: "project", label: "Tous les ouvrages de ce projet", note: "Votre bibliothèque ne change pas." }] : []), { id: "agency", label: "Tous les ouvrages de mon agence", note: "Tous les futurs CCTP qui utilisent ce texte. Un brouillon est créé, puis vous le publiez." }].map((one) => <label key={one.id} style={{ display: "flex", alignItems: "flex-start", gap: 9, padding: "5px 0", cursor: "pointer" }}><input type="radio" name="wb-target" data-writing-block-target={one.id} checked={scope === one.id} onChange={() => chooseScope(one.id)} style={{ width: 17, height: 17, margin: "2px 0 0", flex: "none" }} /><span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 14 }}>{one.label}</b><small style={{ display: "block", color: "#56645d", fontSize: 12.5 }}>{one.note}</small></span></label>)}</fieldset>}
      {target?.warn?.(block) && <p className="err" data-writing-block-target-warn>{target.warn(block)}</p>}
      {block.standardChanged && <p className="err" data-writing-block-standard-changed>Le texte Standard a évolué depuis votre adaptation : relisez-la.</p>}
      <details data-writing-block-details className="inline-details"><summary>Voir les détails</summary><div style={{ display: "grid", gap: 8, marginTop: 6 }}>
      <section data-writing-block-why><b>Pourquoi ce texte apparaît-il ?</b>
        <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px", margin: "4px 0" }}><dt className="muted">Section</dt><dd style={{ margin: 0 }}>{block.section}</dd><dt className="muted">Apparaît</dt><dd style={{ margin: 0 }}>{block.activationLabel}</dd><dt className="muted">Origine</dt><dd style={{ margin: 0 }}>{block.originLabel} · version {block.version}</dd></dl>{(block.blockData || []).length > 0 && <p className="muted" data-writing-block-sources style={{ margin: 0 }}>Alimenté par : {block.blockData.join(" ; ")}{(block.blockQids || []).length > 0 && <> · <small>{block.blockQids.join(", ")}</small></>}</p>}</section>
      <section><b>Standard Calepin</b><p className="muted" style={{ margin: "4px 0" }} data-writing-block-standard style={{ whiteSpace: "pre-line" }}>{toPlain(block.standardText)}</p></section>
      
      
      {!testProjects && <button type="button" className="link-button" data-writing-block-library onClick={() => { onClose(); openLibraryAt(projectId, { section: isNotice && isAgency ? "feasnotice" : "clauses", focus: block.id }); }}>Voir dans la Bibliothèque</button>}</div></details>
      <section data-writing-block-modebar style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><b>{mode === "DISABLE" ? "Bloc masqué" : mode === "COMPLETE" ? "Texte ajouté après le bloc" : "Modifier le texte"}</b>
        <details data-writing-block-more className="row-menu" style={{ position: "relative" }}><summary aria-label="Autres actions" style={{ cursor: "pointer", listStyle: "none", padding: "2px 10px" }}>…</summary>
          <fieldset data-writing-block-mode role="menu" style={{ position: "absolute", right: 0, zIndex: 5, background: "#fff", border: "1px solid #cfd9d4", borderRadius: 8, padding: 6, display: "grid", gap: 4, minWidth: 220 }}>{[["REPLACE", "Modifier le texte"], ["COMPLETE", "Ajouter un bloc après"], ["DISABLE", target ? "Ne pas écrire ce texte pour cet ouvrage" : scope === "project" ? "Masquer ce bloc dans ce projet" : "Masquer ce bloc pour mon agence"]].map(([value, label]) => <label key={value} className="inline-check"><input type="radio" name="wb-mode" data-writing-block-mode-option={value} checked={mode === value} disabled={readOnly} onChange={() => { setMode(value); setPreview(null); if (value === "REPLACE" && !text) setText(block.text); }} /> {label}</label>)}
            {scope === "agency" && block.origin === "AGENCY" && canPublish && <button type="button" className="link-button" data-writing-block-restore disabled={busy} onClick={() => backToStandard("agency")}>Restaurer le standard</button>}
            {scope === "project" && <button type="button" className="link-button" data-writing-block-project-restore disabled={busy} onClick={() => backToStandard("project")}>Revenir au Standard pour ce projet</button>}</fieldset></details></section>
      {mode === "DISABLE" && <p className="muted" data-writing-block-hide-note style={{ margin: 0 }}>{target ? "Ce texte ne sera pas écrit pour cet ouvrage." : scope === "project" ? "Ce bloc ne sera plus écrit dans ce projet." : `Ce bloc ne sera plus généré dans les ${isNotice ? "futures notices" : "futurs CCTP"} de l’agence.`}</p>}
      <section data-writing-block-position style={{ fontSize: 13, border: "1px solid #dde5df", borderRadius: 10, padding: "8px 12px", background: "#f8faf7" }}><b>Où apparaît ce bloc ?</b>
        <div data-writing-block-path style={{ margin: "4px 0" }}>Lot Plâtrerie › {block.section}{!families.length ? "" : ` › ${families.map((f) => FAMILY[f] || f).join(", ")}`}</div>
        {(neighbours.before || neighbours.after) && <div className="muted" data-writing-block-neighbours>{neighbours.before && <>Après « {cut(neighbours.before.text)} »<br /></>}{neighbours.after && <>Avant « {cut(neighbours.after.text)} »</>}</div>}
        {!targets && !testProjects && <button type="button" className="link-button" data-writing-block-view-cctp onClick={() => { const target = norm(toPlain(block.text)); onClose(); window.setTimeout(() => { const node = [...document.querySelectorAll("p, li")].find((el) => norm(el.textContent) === target); node?.scrollIntoView({ behavior: "smooth", block: "center" }); }, 120); }}>Voir dans {isNotice ? "la notice" : "le CCTP"}</button>}</section>
      {mode !== "DISABLE" && <label style={{ display: "grid", gap: 4 }}><b>{target ? target.field || "Texte pour cet ouvrage" : scope === "project" ? "Texte pour ce projet" : "Version de mon agence"}</b><textarea rows={6} style={{ minHeight: 140, whiteSpace: "pre-wrap", font: "inherit", lineHeight: 1.5 }} ref={area} data-writing-block-text readOnly={readOnly} value={text} onChange={(event) => { setText(event.target.value); setPreview(null); }} /></label>}
      {mode !== "DISABLE" && !readOnly && block.kind === "template" && (block.variables || []).length > 0 && <div data-writing-block-insert style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", fontSize: 13 }}><span>Insérer une information du projet :</span>{block.variables.map((name) => <button key={name} type="button" className="secondary" data-writing-block-insert-variable={name} onClick={() => insertVariable(name)}>{prettyVar(name)}</button>)}</div>}
      {missingVars.length > 0 && !readOnly && <p className="err" role="alert" data-writing-block-variables-missing style={{ margin: 0, fontSize: 13 }}>Il manque : {missingVars.map(prettyVar).join(", ")}. Remettez cette information avec le bouton ci-dessus pour pouvoir tester et enregistrer.</p>}
      {mode !== "DISABLE" && !readOnly && isAgency && (writings ? <AgencyWritings blockId={block.id} blockLabel={block.section} current={toPlain(text || block.text)} variables={block.kind === "template" && mode === "REPLACE" ? block.variables || [] : []} variableLabel={prettyVar} onClose={() => setWritings(false)} onUse={(row) => { setText(row.text); setTaken(row); setWritings(false); setPreview(null); }} /> : <button type="button" className="secondary" data-writing-block-reuse onClick={() => setWritings(true)} style={{ justifySelf: "start" }}>Reprendre une rédaction de mon agence</button>)}
      {taken && !writings && <p data-writing-block-taken className="muted" style={{ fontSize: 13, margin: 0 }}>Texte repris de « {taken.document} »{taken.page ? `, page ${taken.page}` : ""}. Relisez-le : il n’est pas encore enregistré.{taken.fixedValues.length > 0 && <> Valeurs de l’ancien projet à vérifier : <b>{taken.fixedValues.join(", ")}</b>.</>}</p>}
      <details data-writing-block-when hidden={Boolean(target)} open={whenOpen ?? (conds.length > 0 || families.length > 0)} onToggle={(event) => setWhenOpen(event.currentTarget.open)}><summary style={{ cursor: "pointer", padding: "6px 0" }}><b>Conditions et règles</b> <span className="muted">{conds.length ? describe(conds, condOp) : "Dans tous les cas"}, {families.length ? families.map((f) => (FAMILY[f] || f).toLowerCase()).join(", ") : "tous les ouvrages"}</span></summary>
      <section data-writing-block-condition style={{ display: "grid", gap: 4 }}><b>Dans quels cas ?</b>
        <label className="inline-check"><input type="radio" name="wb-cond" data-writing-block-always checked={!condQ} disabled={readOnly} onChange={() => { setCondQ(""); setCondValues([]); }} /> Dans tous les cas</label>
        <label className="inline-check"><input type="radio" name="wb-cond" data-writing-block-conditional checked={Boolean(condQ)} disabled={readOnly || !questions.length} onChange={() => setCondQ(condQ || questions[0]?.id || "")} /> Seulement selon une réponse du questionnaire</label>
        {condQ && <><input type="search" data-writing-block-question-search placeholder="🔍 Rechercher une question…" aria-label="Rechercher une question du questionnaire" value={questionSearch} disabled={readOnly} onChange={(event) => setQuestionSearch(event.target.value)} />
          <select data-writing-block-condition-question value={condQ} disabled={readOnly} onChange={(event) => { setCondQ(event.target.value); setCondValues([]); }}>{questions.filter((q) => q.id === condQ || !questionSearch.trim() || norm(`${q.label} ${q.id}`).toLowerCase().includes(norm(questionSearch).toLowerCase())).map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}</select>
          <div data-writing-block-condition-values style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{String(questions.find((q) => q.id === condQ)?.options || "").split(";").map((o) => o.trim()).filter(Boolean).map((option) => <label key={option} className="inline-check"><input type="checkbox" disabled={readOnly} checked={condValues.includes(option)} onChange={(event) => setCondValues(event.target.checked ? [...condValues, option] : condValues.filter((v) => v !== option))} /> {option}</label>)}</div>
          {!condValues.length && <small className="err">Cochez au moins une réponse.</small>}
          {conds.slice(1).map((cond, offset) => { const at = offset + 1; return <div key={at} data-writing-block-condition-extra={at} style={{ display: "grid", gap: 4, border: "1px solid #eef0ec", borderRadius: 8, padding: 8 }}>
            <span style={{ fontSize: 12 }}><b>{condOp === "OR" ? "OU" : "ET"}</b></span>
            <select aria-label="Question de la condition" value={cond.q} disabled={readOnly} onChange={(event) => setConds(conds.map((c, i) => (i === at ? { q: event.target.value, values: [] } : c)))}>{questions.filter((q) => q.id === cond.q || !conds.some((c) => c.q === q.id)).map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}</select>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{String(questions.find((q) => q.id === cond.q)?.options || "").split(";").map((o) => o.trim()).filter(Boolean).map((option) => <label key={option} className="inline-check"><input type="checkbox" disabled={readOnly} checked={cond.values.includes(option)} onChange={(event) => setConds(conds.map((c, i) => (i === at ? { ...c, values: event.target.checked ? [...c.values, option] : c.values.filter((v) => v !== option) } : c)))} /> {option}</label>)}</div>
            {!cond.values.length && <small className="err">Cochez au moins une réponse.</small>}
            {!readOnly && <button type="button" className="link-button" data-writing-block-condition-remove onClick={() => setConds(conds.filter((_, i) => i !== at))} style={{ justifySelf: "start" }}>Retirer cette condition</button>}</div>; })}
          {!readOnly && conds.length < 6 && questions.some((q) => !conds.some((c) => c.q === q.id)) && <button type="button" className="secondary" data-writing-block-condition-add onClick={() => setConds([...conds, { q: questions.find((q) => !conds.some((c) => c.q === q.id)).id, values: [] }])} style={{ justifySelf: "start" }}>+ Ajouter une condition</button>}
          {conds.length > 1 && <label>Les conditions sont liées par <select data-writing-block-condition-operator value={condOp} disabled={readOnly} onChange={(event) => setCondOp(event.target.value)}><option value="AND">ET (toutes)</option><option value="OR">OU (au moins une)</option></select></label>}</>}
        <b style={{ marginTop: 6 }}>Pour quels ouvrages ?</b>
        <div data-writing-block-families style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>{[["cloison", "Cloisons"], ["doublage", "Doublages"], ["plafond", "Plafonds"]].map(([value, label]) => <label key={value} className="inline-check"><input type="checkbox" disabled={readOnly} checked={families.includes(value)} onChange={(event) => setFamilies(event.target.checked ? [...families, value] : families.filter((v) => v !== value))} /> {label}</label>)}</div>
        <label className="inline-check"><input type="checkbox" data-writing-block-section-only disabled={readOnly} checked={sectionOnly} onChange={(event) => setSectionOnly(event.target.checked)} /> Uniquement dans la section « {block.section} »</label>
        <small className="muted">{families.length ? "Uniquement si le projet comporte ces ouvrages." : "Aucune case cochée : tous les ouvrages du projet."}</small></section>
      {block.kind === "template" && <p className="muted" data-writing-block-variables style={{ fontSize: 13, margin: 0 }}>Informations du projet insérées automatiquement : {(block.variables || []).map((v) => <b key={v} style={{ marginRight: 6 }}>{prettyVar(v)}</b>)}. Changez la formulation, gardez ces informations.</p>}
      <section data-writing-block-summary style={{ fontSize: 13, border: "1px solid #cfe0d5", borderRadius: 10, padding: "8px 12px", background: "#eef5f0" }}><b>Résumé de la règle</b>
        <p style={{ margin: "4px 0 0" }}>{mode === "DISABLE" ? "Ce paragraphe ne sera plus écrit" : mode === "COMPLETE" ? "Ce texte sera ajouté après le paragraphe" : "Ce texte remplacera le paragraphe Standard"} dans « {block.section} »{families.length ? ` pour ${families.map((f) => (FAMILY[f] || f).toLowerCase()).join(", ")}` : ""}{conds.length ? ` lorsque ${describe(conds, condOp)}` : " dans tous les cas"}{sectionOnly ? ", uniquement dans cette section" : ""}.</p></section>
      <section data-writing-block-rules style={{ fontSize: 13 }}><b>Règles associées</b>
        <ul style={{ margin: "4px 0", paddingLeft: 18 }}>
          <li>{savedConds.length ? <>{describe(savedConds, saved?.condition?.operator === "OR" ? "OR" : "AND")} → afficher ce texte</> : "Aucune condition : ce texte est proposé dans tous les cas où le Standard l’est."}</li>
          <li>{saved?.scope?.families?.length ? <>Ouvrages : {saved.scope.families.map((f) => FAMILY[f] || f).join(", ")}</> : "Tous les ouvrages du lot Plâtrerie."}</li></ul>
        {!readOnly && <small className="muted" data-writing-block-edit-hint style={{ display: "block" }}>Pour modifier cette règle, changez directement « Dans quels cas ? » et « Pour quels ouvrages ? » ci-dessus : le résumé se met à jour au fur et à mesure.</small>}</section></details>
      {!target && diff.length > 0 && <section data-writing-block-changes style={{ fontSize: 13 }}><b>Ce qui change par rapport à la version enregistrée</b><ul style={{ margin: "4px 0", paddingLeft: 18 }}>{diff.map((line) => <li key={line}>{line}</li>)}</ul></section>}
      {scope === "agency" && !target && mode !== "DISABLE" && (() => { const change = technicalChanges(block.standardText, mode === "COMPLETE" ? `${block.standardText} ${after}` : after); return change.removed.length + change.added.length > 0 ? <p role="alert" data-writing-block-technical style={{ margin: 0, padding: "9px 12px", borderRadius: 9, background: "#fff7e3", fontSize: 13 }}><b>Cette modification peut changer une prescription technique.</b>{change.removed.length > 0 && <> Valeurs retirées : {change.removed.join(", ")}.</>}{change.added.length > 0 && <> Valeurs ajoutées : {change.added.join(", ")}.</>}</p> : null; })()}
      <details data-writing-block-compare><summary>Voir les différences</summary><section data-writing-block-diff style={{ fontSize: 13, display: "grid", gap: 4 }}><div><b>AVANT</b><p style={{ margin: 0, whiteSpace: "pre-line" }} className="muted">{toPlain(block.text)}</p></div><div><b>APRÈS</b><p style={{ margin: 0, whiteSpace: "pre-line" }}>{after || "…"}</p></div></section></details>
      {inPage && !target && <p role="status" data-writing-block-live style={{ margin: 0, fontSize: 13, color: "#1f5f41" }}>{inPage.done ? "Aperçu provisoire affiché dans la page. Il n’est pas enregistré." : inPage.kept ? "Ce passage a été modifié à la main dans le document : il ne sera pas remplacé." : inPage.message}</p>}
      {projectId && preview && <WritingTest ref={resultRef} result={preview} data-writing-block-project-preview-result />}
      {tested && target && <section data-writing-block-tested aria-live="polite" style={{ fontSize: 13, border: "1px solid #cfe0d5", borderRadius: 10, padding: "8px 12px", background: "#eef5f0" }}><b>Dans le CCTP</b>{tested.length ? tested.map((line, index) => <p key={index} style={{ margin: "4px 0 0" }}>{line}</p>) : <p style={{ margin: "4px 0 0" }}>Ce texte n’est pas écrit.</p>}</section>}
      {!target && dirty && <div data-writing-block-effects style={{ fontSize: 13 }}>{projectId && scope === "agency" ? <><b>À l’enregistrement, ce texte sera :</b><ul style={{ margin: "4px 0 0", paddingLeft: 18 }}><li>appliqué {isNotice ? "à cette notice" : "au CCTP en cours"}</li><li>ajouté en brouillon à la bibliothèque de votre agence</li><li>réutilisé dans vos futurs projets après publication</li></ul></> : <p className="muted" style={{ margin: 0 }}>{projectId ? "Seul ce projet change. Votre bibliothèque et vos autres projets ne changent pas." : `S’applique aux chapitres que vous (re)générez. Les ${docs} déjà ${isNotice ? "rédigées" : "rédigés"} et les projets gelés ne changent pas.`}</p>}</div>}
      {testProjects && <section data-writing-block-tester style={{ display: "grid", gap: 6, fontSize: 13 }}><b>Aperçu dans un projet</b><div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}><select aria-label="Projet pour l’aperçu" data-writing-block-tester-project value={testId} onChange={(event) => { setTestId(event.target.value); setPreview(null); }} style={{ flex: "1 1 200px", minWidth: 0 }}><option value="">{testProjects.length ? "Choisir un projet" : "Aucun projet avec le lot Plâtrerie"}</option>{testProjects.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select>
        <button type="button" className="secondary" data-writing-block-tester-run disabled={busy || !testId || !valid} onClick={() => act(async () => setPreview(await ask(mode, testId)), "Aperçu calculé : rien n’est enregistré.", false)}>Voir l’aperçu</button></div>
        {preview && <WritingTest result={preview} data-writing-block-tester-result />}</section>}
      {block.draft && <p data-writing-block-draft><b>Brouillon en cours</b> (version {block.draft.version}) : pas encore appliqué.</p>}
      <footer style={{ display: "flex", gap: 8, flexWrap: "wrap", position: "sticky", bottom: 0, background: "var(--paper, #fff)", padding: "8px 0" }}>
        <button type="button" className="link-button" data-writing-block-cancel onClick={requestClose}>Annuler</button>
        {target && <>{target.test && <button type="button" className="secondary" data-writing-block-target-test disabled={busy || !valid} onClick={() => act(async () => setTested(await target.test(mode, stored)), "Aperçu calculé : rien n’est enregistré.", false)}>Tester</button>}
          {savedOf(target, block) && target.reset && !readOnly && <button type="button" className="secondary" data-writing-block-target-reset disabled={busy} onClick={() => act(target.reset, "Le texte habituel est rétabli pour cet ouvrage.")}>Rétablir le texte habituel</button>}
          {!readOnly && <button type="button" className="primary" data-writing-block-target-save disabled={busy || !valid} onClick={saveTarget}>Enregistrer</button>}</>}
        {projectId && !target && <button type="button" className="secondary" data-writing-block-project-preview disabled={busy || !valid} onClick={() => act(async () => showTest(await ask()), "", false)}>Tester les conditions</button>}
        {!readOnly && scope === "project" && <button type="button" className="primary" data-writing-block-project-save disabled={busy || !valid || !dirty} onClick={saveProject}>Enregistrer pour ce projet</button>}
        {!readOnly && scope === "agency" && <button type="button" className="primary" data-writing-block-save disabled={busy || !valid || (!dirty && (!projectId || Boolean(block.project)))} onClick={saveAgency}>{projectId ? "Appliquer et enregistrer pour mon agence" : "Enregistrer en brouillon"}</button>}
        {!readOnly && (scope === "agency" || target?.publishes) && block.draft && !dirty && canPublish && <button type="button" className="secondary" data-writing-block-publish disabled={busy} onClick={() => act(async () => { await publishWritingBlockOverride(block.id); }, `Publié pour votre agence. Les ${isNotice ? "notices déjà rédigées" : "CCTP déjà rédigés"} ne sont pas ${isNotice ? "modifiées" : "modifiés"}.`)}>Publier</button>}
        </footer>
    </>}
  </aside></>;
}
