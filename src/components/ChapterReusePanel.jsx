import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, ChevronDown, Copy, FileText, GripVertical, Link2, Link2Off, Plus, Replace, Search, Undo2, X } from "lucide-react";
import { getChapterReuseSources, getReuseContent, getReuseLibrary } from "../api/client";
import { useCatalog } from "../catalog/CatalogContext";
import { alignBlocks, articleEnd, articleStart, cleanContent, commonShare, diffRanges, excerpt, naturalPlace, normalize, readBlocks, textOf, textToBlocksHtml } from "../utils/cctpCompare";
import "../compare-workspace.css";

const HIGHLIGHTS = ["compare-mine", "compare-source", "compare-found"];
const canHighlight = () => typeof Highlight !== "undefined" && typeof CSS !== "undefined" && Boolean(CSS.highlights);
const paint = (name, ranges) => {
  if (!canHighlight()) return;
  if (!ranges.length) { CSS.highlights.delete(name); return; }
  const highlight = new Highlight(...ranges);
  highlight.priority = 3;
  CSS.highlights.set(name, highlight);
};
const plural = (count, word) => `${count} ${word}${count > 1 ? "s" : ""}`;
const short = (text, size = 46) => (text.length > size ? `${text.slice(0, size).trim()}…` : text);
const dateOf = (value) => { const date = new Date(value); return value && !Number.isNaN(date.getTime()) ? date.toLocaleDateString("fr-FR") : ""; };
const LABELS = { same: "Identique", changed: "Différent", new: "Absent de votre CCTP" };
const ARTICLE_LABELS = { same: "Article identique", changed: "Article différent", new: "Article absent de votre CCTP" };
const INLINE_BREAKERS = "p,div,ul,ol,li,table,tr,td,th,h1,h2,h3,h4,h5,h6,figure,section,article,blockquote,pre";

// Un bloc de l'ancien CCTP. Il n'est redessiné que si son état change.
const SourceBlock = memo(function SourceBlock({ block, index, status, article, found, onInsert, onReplace, onPreview, onDragStart, onDragEnd }) {
  // pour un titre, `article` résume tout ce qui le suit : un article déjà repris en entier ne propose plus rien
  const heading = block.level > 0, state = heading ? article : status, label = (heading ? ARTICLE_LABELS : LABELS)[state];
  const hover = (action) => ({ onMouseEnter: () => onPreview(index, action), onMouseLeave: () => onPreview(-1), onFocus: () => onPreview(index, action), onBlur: () => onPreview(-1) });
  return (
    <article className={`cmp-block is-${status} ${heading ? "is-heading" : ""} ${found ? "is-found" : ""}`} data-cmp-block={index} data-cmp-status={status} data-cmp-article={heading ? article : undefined} aria-label={label}>
      <span className="cmp-grip" data-cmp-ui data-cmp-grip draggable title={heading ? "Glisser tout l’article dans votre CCTP" : "Glisser ce passage dans votre CCTP"} onDragStart={(event) => onDragStart(event, index)} onDragEnd={onDragEnd}><GripVertical size={16} aria-hidden="true" /></span>
      <div className="cmp-text" dangerouslySetInnerHTML={{ __html: block.html }} />
      <div className="cmp-actions" data-cmp-ui>
        <span className="cmp-state">{label}</span>
        {state !== "same" && <button type="button" data-cmp-insert {...hover("insert")} onClick={() => onInsert(index)}><Plus size={14} aria-hidden="true" /> {!heading ? "Insérer" : state === "new" ? "Reprendre l’article" : "Ajouter en plus"}</button>}
        {state === "changed" && <button type="button" data-cmp-replace {...hover("replace")} onClick={() => onReplace(index)}><Replace size={14} aria-hidden="true" /> {heading ? "Remplacer mon article" : "Remplacer le mien"}</button>}
      </div>
    </article>
  );
});

const kindOf = (item) => (item.type === "reference" ? "CCTP importé" : item.archived ? "CCTP archivé" : "CCTP du projet");
const SCOPES = [["lot", "Ce lot"], ["all", "Tous les lots"]];

function Excerpt({ hit }) { return hit ? <span className="cmp-excerpt" data-compare-excerpt>{hit.before}<mark>{hit.match}</mark>{hit.after}</span> : null; }

/** Choix de l'ancien CCTP : les plus récents avec le même lot, ou tous les lots de tous les CCTP accessibles (recherche faite par le serveur). */
function SourcePicker({ cctpId, chapterId, sources, chapterTitle, lotName, localNorms, scope, onScope, onPick }) {
  const [query, setQuery] = useState(""), [library, setLibrary] = useState({ key: "", documents: [] }), [failed, setFailed] = useState("");
  const shares = useMemo(() => new Map(sources.map((item) => [item.id, commonShare(item.content, localNorms)])), [sources, localNorms]);
  const needle = query.trim(), all = scope === "all", wanted = needle.length > 1 ? needle : "", key = `${scope}|${wanted}`;
  useEffect(() => {
    if (!all && !wanted) return undefined;
    let alive = true; setFailed("");
    const timer = setTimeout(() => getReuseLibrary(cctpId, { query: wanted, chapterId: all ? "" : chapterId })
      .then(({ documents }) => alive && setLibrary({ key, documents }))
      .catch((reason) => alive && setFailed(reason.message)), wanted ? 300 : 0);
    return () => { alive = false; clearTimeout(timer); };
  }, [cctpId, chapterId, all, wanted, key]);
  const ready = library.key === key, documents = ready ? library.documents : [];
  const near = all ? [] : sources.map((item) => ({ item, hit: needle ? excerpt(item.content, needle) : null })).filter(({ item, hit }) => !needle || hit || normalize(item.title).includes(normalize(needle)));
  // même lot, mais au-delà des plus récents : trouvés par le serveur
  const older = all ? [] : documents.filter((item) => !near.some((other) => other.item.id === item.id)).map((item) => ({ item, hit: excerpt(item.lots[0].excerpt, needle) }));
  const shown = [...near, ...older], waiting = !ready && !failed && (all || Boolean(wanted));
  return (
    <section className="cmp-picker" data-compare-picker>
      <h3>Quel ancien CCTP ouvrir à côté du vôtre ?</h3>
      <div className="cmp-scope" role="radiogroup" aria-label="Où chercher" data-compare-scope>
        {SCOPES.map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={scope === id} data-compare-scope-option={id} onClick={() => onScope(id)}>{label}</button>)}
      </div>
      <p>{all ? "Tous les lots de tous les CCTP auxquels vous avez accès." : `Les CCTP récents avec un lot ${chapterTitle}. La recherche remonte aussi dans les plus anciens.`}</p>
      <label className="cmp-search">
        <Search size={16} aria-hidden="true" />
        <input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Chercher un nom, un produit, une phrase…" aria-label="Chercher dans vos anciens CCTP" data-compare-source-search />
      </label>
      {all ? <ul data-compare-library>
        {documents.map((item) => (
          <li key={`${item.type}-${item.id}`} className="cmp-doc" data-compare-document={item.id}>
            <b>{item.title}</b>
            <small>{[kindOf(item), dateOf(item.updatedAt)].filter(Boolean).join(" · ")}</small>
            <div className={wanted ? "cmp-lots has-excerpts" : "cmp-lots"}>
              {item.lots.map((lot) => <button key={lot.chapterId} type="button" data-compare-source={item.id} data-compare-lot-option={lot.chapterId} onClick={() => onPick({ ...item, chapterId: lot.chapterId }, lot.excerpt ? wanted : "")}><b>{lotName(lot)}</b>{lot.excerpt && <Excerpt hit={excerpt(lot.excerpt, wanted)} />}</button>)}
            </div>
          </li>
        ))}
      </ul> : <ul>
        {shown.map(({ item, hit }) => (
          <li key={`${item.type}-${item.id}`}>
            <button type="button" data-compare-source={item.id} onClick={() => onPick({ ...item, chapterId }, hit ? needle : "")}>
              <b>{item.title}</b>
              <small>{[kindOf(item), dateOf(item.updatedAt), shares.get(item.id) ? `${shares.get(item.id)} % de texte en commun` : ""].filter(Boolean).join(" · ")}</small>
              <Excerpt hit={hit} />
            </button>
          </li>
        ))}
      </ul>}
      {failed ? <p className="cmp-empty" role="alert">{failed}</p>
        : waiting ? <p className="cmp-searching" role="status">Recherche…</p>
        : (all ? documents : shown).length ? null
        : needle ? <p className="cmp-empty" data-compare-no-result>Aucun ancien CCTP ne contient « {needle} »{all ? "." : " dans ce lot."}{!all && <button type="button" className="cmp-widen" data-compare-widen onClick={() => onScope("all")}>Chercher dans tous les lots</button>}</p>
        : <div className="cmp-empty"><FileText size={26} aria-hidden="true" /><b>{all ? "Aucun autre CCTP pour l’instant" : "Aucun autre CCTP ne contient ce lot"}</b><span>Rédigez ce lot dans un autre projet, ou importez un ancien CCTP dans la bibliothèque.</span></div>}
    </section>
  );
}

/**
 * Comparaison et reprise : la vraie page de rédaction reste à gauche (modifiable, avec sa barre d'outils), l'ancien CCTP s'affiche à droite.
 * `getRoot` renvoie la page de gauche ; `onChange` enregistre ce qui vient d'y être modifié (avec un pas d'annulation) ; `onUndo` annule le dernier pas.
 */
export function ChapterReusePanel({ cctpId, chapterId, chapterTitle, chapterNumber = 1, getRoot, onChange, onUndo, onClose }) {
  const [sources, setSources] = useState([]), [loading, setLoading] = useState(true), [error, setError] = useState("");
  const { chapters } = useCatalog(), [scope, setScope] = useState("lot"), [lots, setLots] = useState([]), [formatting, setFormatting] = useState(false);
  const lotName = (lot) => { const known = chapters.find((item) => item.id === lot.chapterId); return `${lot.chapterId} · ${known?.title || lot.title || "Lot"}`; };
  const [source, setSource] = useState(null), [blocks, setBlocks] = useState([]), [opening, setOpening] = useState(false);
  const [alignment, setAlignment] = useState([]), [localNorms, setLocalNorms] = useState(() => new Set());
  const [placeMode, setPlaceMode] = useState("auto"), [onlyDifferences, setOnlyDifferences] = useState(false), [synced, setSynced] = useState(true);
  const [query, setQuery] = useState(""), [found, setFound] = useState([]), [foundAt, setFoundAt] = useState(0);
  const [line, setLine] = useState(null), [toast, setToast] = useState(null), [selection, setSelection] = useState(null), [lotMenu, setLotMenu] = useState(false);
  const list = useRef(null), cursor = useRef(null), dragging = useRef(null), driver = useRef("right"), anchors = useRef(null), openId = useRef(0);
  const callbacks = useRef({}); callbacks.current = { onChange, onUndo, onClose, getRoot };
  const live = useRef({}); live.current = { blocks, source, placeMode, synced, toast, chapterNumber };

  const root = () => callbacks.current.getRoot();
  const scroller = () => root()?.closest(".chapter-preview-paper");
  const blockNode = (index) => list.current?.querySelector(`[data-cmp-block="${index}"]`);

  useEffect(() => {
    let alive = true;
    getChapterReuseSources(cctpId, chapterId)
      .then((items) => { if (!alive) return; setSources(items); if (!items.length) setScope("all"); })
      .catch((reason) => alive && setError(reason.message))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [cctpId, chapterId]);

  const open = useCallback(async (item, search = "") => {
    const id = ++openId.current;
    setOpening(true); setSource(item); setQuery(search); setOnlyDifferences(false); setSelection(null); setToast(null); setBlocks([]); setError("");
    let html = "", content = item.content || "", preparing = false;
    try {
      const found = await getReuseContent(cctpId, item);
      if (id !== openId.current) return;
      html = found.html; content = found.content || content; preparing = Boolean(found.preparing); setLots(found.lots);
    } catch (reason) {
      if (id !== openId.current) return;
      setLots([]);
      if (!content) { setError(reason.message); setSource(null); setOpening(false); return; }   // sinon le texte seul, déjà reçu avec la liste
    }
    let next = readBlocks(cleanContent(html));
    if (!next.length) next = readBlocks(cleanContent(textToBlocksHtml(content)));
    setBlocks(next.map((block) => ({ ...block, html: block.element.outerHTML })));
    setOpening(false);
    // gros PDF ouvert pour la première fois : le texte est déjà utilisable, sa mise en forme le remplace dès qu'elle est lue
    setFormatting(preparing);
    while (preparing) {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      if (id !== openId.current) return;
      try {
        const found = await getReuseContent(cctpId, item);
        if (id !== openId.current) return;
        preparing = Boolean(found.preparing);
        const formatted = found.html ? readBlocks(cleanContent(found.html)) : [];
        if (formatted.length) { setSelection(null); setBlocks(formatted.map((block) => ({ ...block, html: block.element.outerHTML }))); }
      } catch { preparing = false; }
    }
    if (id === openId.current) setFormatting(false);
  }, [cctpId]);

  // --- rapprochement des deux textes, mis à jour à chaque modification de la page de gauche ---
  const refresh = useCallback(() => {
    const page = root(), { blocks: current, toast: message } = live.current;
    const local = readBlocks(page), next = alignBlocks(current, local);
    anchors.current = null;
    setLocalNorms(new Set(local.map((block) => block.norm)));
    setAlignment((previous) => (previous.length === next.length && previous.every((item, i) => item.status === next[i].status && item.local === next[i].local) ? previous : next));
    if (message?.html && page && page.innerHTML !== message.html) setToast(null);   // le texte a changé depuis : « Annuler » ne porterait plus sur cette reprise
    const mine = [], theirs = [];
    next.forEach((item, index) => {
      if (item.status !== "changed") return;
      const target = blockNode(index)?.querySelector(".cmp-text");
      if (!target) return;
      const ranges = diffRanges(local[item.local].element, target);
      mine.push(...ranges.local); theirs.push(...ranges.source);
    });
    paint("compare-mine", mine); paint("compare-source", theirs);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { refresh(); }, [blocks, refresh]);
  useEffect(() => {
    const page = root();
    if (!page) return undefined;
    let timer;
    const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(refresh, 180); });
    observer.observe(page, { childList: true, subtree: true, characterData: true });
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [refresh]);
  useEffect(() => () => { if (canHighlight()) HIGHLIGHTS.forEach((name) => CSS.highlights.delete(name)); }, []);

  // --- endroit d'insertion ---
  const cursorPlace = (page) => {
    const range = cursor.current;
    if (!range || !page.contains(range.startContainer)) return null;
    let node = range.startContainer === page ? page.childNodes[Math.max(0, range.startOffset - 1)] : range.startContainer;
    if (!node) return null;
    const known = readBlocks(page).find((block) => block.element.contains(node));
    if (known) return { element: known.element, where: "after", range };
    while (node.parentNode !== page) node = node.parentNode;
    return { element: node, where: node.nodeType === 1 && !textOf(node) && !node.querySelector("img,table") ? "replace" : "after", range };
  };
  const placeFor = (index) => {
    const page = root(), { blocks: current, placeMode: mode } = live.current;
    if (mode === "cursor") { const place = cursorPlace(page); if (place) return place; }
    const local = readBlocks(page), place = naturalPlace(current, local, alignBlocks(current, local), index);
    if (place) return { element: local[place.index].element, where: place.where };
    return local.length ? { element: local[local.length - 1].element, where: "after" } : null;
  };
  const drawLine = (place) => {
    const page = root(), frame = scroller()?.getBoundingClientRect();
    if (!page || !frame) return;
    const box = page.getBoundingClientRect();
    if (place?.caret) {
      const rect = place.caret.getClientRects()[0] || place.caret.startContainer.parentElement?.getBoundingClientRect();
      if (rect) setLine({ caret: true, top: rect.top, left: rect.left, height: Math.min(rect.height, 26) });
      return;
    }
    const rect = place?.element.nodeType === 1 ? place.element.getBoundingClientRect() : place?.element.parentElement.getBoundingClientRect();
    const y = !rect ? box.top + 44 : place.where === "before" ? rect.top - 5 : rect.bottom + 5;
    const top = Math.min(Math.max(y, frame.top + 6), frame.bottom - 8);
    setLine({ top, left: box.left + 26, width: box.width - 52, text: y < frame.top ? "Arrivera ici, plus haut" : y > frame.bottom ? "Arrivera ici, plus bas" : "Arrivera ici" });
  };
  const sourceRange = (index) => (live.current.blocks[index]?.level ? [index, articleEnd(live.current.blocks, index)] : [index, index + 1]);
  // blocs du mien remplacés par « Remplacer » : le paragraphe équivalent, ou tout l'article qui porte ce titre
  const replacedBlocks = (index) => {
    const local = readBlocks(root()), match = alignBlocks(live.current.blocks, local)[index]?.local ?? -1;
    if (match < 0) return [];
    return local.slice(match, live.current.blocks[index].level ? articleEnd(local, match) : match + 1);
  };
  const preview = useCallback((index, action) => {
    if (index < 0) { setLine(null); return; }
    if (action !== "replace") { drawLine(placeFor(index)); return; }
    const targets = replacedBlocks(index), frame = scroller()?.getBoundingClientRect();
    if (!targets.length || !frame) return;
    const top = targets[0].element.getBoundingClientRect().top, bottom = targets[targets.length - 1].element.getBoundingClientRect().bottom, box = root().getBoundingClientRect();
    const from = Math.max(top - 4, frame.top), to = Math.min(bottom + 4, frame.bottom);
    if (to > from) setLine({ area: true, top: from, left: box.left + 26, width: box.width - 52, height: to - from });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // --- reprise ---
  useEffect(() => () => { openId.current += 1; }, []);   // écran fermé : on n'attend plus la mise en forme
  const provenance = (from) => `Repris de « ${from.title} »${from.chapterId === chapterId ? "" : `, lot ${lotName(from)},`} le ${new Date().toLocaleDateString("fr-FR")}`;
  const clone = (element) => {
    const copy = document.importNode(element, true), { source: from, chapterNumber: number } = live.current;
    copy.setAttribute("data-reuse-from", provenance(from));
    const block = readBlocks(Object.assign(document.createElement("div"), { innerHTML: copy.outerHTML }))[0];
    if (block?.level) setNumber(copy, (value) => value.replace(/^\d+(?=\.)/, String(Math.max(1, Number(number) || 1))));
    return copy;
  };
  const setNumber = (element, change) => {
    const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
    if (text) text.data = text.data.replace(/^(\s*)(\d+(?:\.\d+)*)/, (_, space, value) => space + change(value));
  };
  const put = (nodes, place) => {
    const page = root();
    if (!place || !readBlocks(page).length) { if (!place || !page.contains(place.element) || place.where === "replace") page.replaceChildren(...nodes); else place.element.after(...nodes); return; }
    if (place.where === "before") place.element.before(...nodes);
    else { place.element.after(...nodes); if (place.where === "replace") place.element.remove(); }
  };
  const finish = (nodes, text) => {
    const page = root(), frame = scroller();
    const first = nodes.find((node) => node.isConnected), last = [...nodes].reverse().find((node) => node.isConnected);
    // les reprises suivantes « à mon curseur » arrivent à la suite, dans l'ordre
    if (last) { const range = document.createRange(); range.selectNodeContents(last); range.collapse(false); cursor.current = range; }
    if (readSelection()) window.getSelection().removeAllRanges();   // passage repris : la petite barre « Insérer / Copier » ne doit pas revenir au clic suivant
    callbacks.current.onChange();
    setLine(null); setSelection(null); setLotMenu(false);
    setToast({ text, html: page.innerHTML, at: Date.now() });
    if (first && frame) {
      const box = frame.getBoundingClientRect(), rect = first.getBoundingClientRect();
      if (rect.top < box.top + 20 || rect.top > box.bottom - 80) { driver.current = ""; frame.scrollTop += rect.top - box.top - box.height / 3; }
      nodes.slice(0, 60).forEach((node) => node.isConnected && node.animate?.([{ backgroundColor: "#bfe9cc" }, { backgroundColor: "#bfe9cc", offset: 0.4 }, { backgroundColor: "transparent" }], { duration: 1800 }));
    }
    refresh();
  };
  const insertAt = (index, place) => {
    const { blocks: current } = live.current, [from, to] = sourceRange(index), nodes = current.slice(from, to).map((block) => clone(block.element));
    put(nodes, place);
    finish(nodes, current[index].level ? `Article « ${short(current[index].text)} » ajouté.` : "Passage ajouté.");
  };
  const insert = useCallback((index) => insertAt(index, placeFor(index)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const replace = useCallback((index) => {
    const targets = replacedBlocks(index);
    if (!targets.length) { insertAt(index, placeFor(index)); return; }
    const { blocks: current } = live.current, [from, to] = sourceRange(index), nodes = current.slice(from, to).map((block) => clone(block.element));
    const number = current[index].level ? targets[0].text.match(/^\d+(?:\.\d+)*/)?.[0] : "";
    if (number) setNumber(nodes[0], () => number);   // l'article garde le numéro qu'il a dans mon document
    targets[0].element.before(...nodes);
    targets.forEach((block) => block.element.remove());
    finish(nodes, current[index].level ? `Votre article « ${short(targets[0].text)} » a été remplacé.` : "Votre passage a été remplacé.");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const addMissing = () => {
    const { blocks: current } = live.current, local = readBlocks(root()), align = alignBlocks(current, local), nodes = [];
    if (!local.length) { replaceLot(); return; }
    // `at[i]` : position, dans ma page, du bloc source i ; chaque passage manquant suit le bloc qui le précède dans l'ancien CCTP
    const list_ = local.map((block) => ({ element: block.element, level: block.level }));
    const elementOf = align.map((item) => (item.local >= 0 ? local[item.local].element : null));
    current.forEach((block, index) => {
      if (align[index].status !== "new") return;
      const node = clone(block.element);
      let at = index > 0 ? list_.findIndex((item) => item.element === elementOf[index - 1]) : -1;
      if (index > 0 && block.level) { at += 1; while (at < list_.length && !(list_[at].level && list_[at].level <= block.level)) at += 1; at -= 1; }
      if (at >= 0) list_[at].element.after(node); else list_[0].element.before(node);
      list_.splice(at + 1, 0, { element: node, level: block.level });
      elementOf[index] = node; nodes.push(node);
    });
    if (nodes.length) finish(nodes, `${plural(nodes.length, "passage")} ajouté${nodes.length > 1 ? "s" : ""}. Rien n’a été supprimé.`);
  };
  const replaceLot = () => {
    const nodes = live.current.blocks.map((block) => clone(block.element)), empty = !readBlocks(root()).length;
    root().replaceChildren(...nodes);
    finish(nodes, empty ? "Tout le lot a été repris." : "Votre lot a été remplacé par celui de l’ancien CCTP.");
  };

  // --- phrase ou passage sélectionné à droite ---
  const readSelection = () => {
    const current = window.getSelection();
    if (!current?.rangeCount || current.isCollapsed) return null;
    const range = current.getRangeAt(0);
    if (!list.current?.contains(range.commonAncestorContainer) || !current.toString().trim()) return null;
    const fragment = range.cloneContents();
    fragment.querySelectorAll("[data-cmp-ui]").forEach((node) => node.remove());
    const host = (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement).closest("[data-cmp-block]");
    const index = Number(host?.dataset.cmpBlock ?? 0), whole = live.current.blocks[index];
    const common = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
    // puces ou lignes de tableau prises en partie : on leur rend leur liste ou leur tableau
    if ([...fragment.children].some((node) => ["LI", "TR", "TBODY", "THEAD"].includes(node.tagName))) {
      const parent = document.createElement(common.closest("table") ? "table" : common.closest("ol") ? "ol" : "ul");
      parent.append(...fragment.childNodes); fragment.append(parent);
    }
    const cleaned = cleanContent(fragment), inside = common.closest(".cmp-text");
    if (inside && whole && textOf(cleaned) === whole.text) return { index, elements: [whole.element], inline: false, text: whole.text, range };
    const inline = !cleaned.querySelector(INLINE_BREAKERS);
    if (inline) return { index, inline: true, content: cleaned, text: textOf(cleaned), range };
    return { index, inline: false, elements: readBlocks(cleaned).map((block) => block.element), text: textOf(cleaned), range };
  };
  const inlinePlace = (index) => {
    if (live.current.placeMode === "cursor") {
      const page = root(), range = cursor.current;
      if (range && page.contains(range.startContainer) && range.startContainer !== page && cursorPlace(page)?.where !== "replace") { const caret = range.cloneRange(); caret.collapse(false); return { caret }; }
    }
    return null;
  };
  const insertSelection = (data = readSelection(), forced = null) => {
    if (!data) return;
    const caret = data.inline ? forced?.caret || (!forced && inlinePlace(data.index)?.caret) : null;
    if (caret) {
      const span = document.createElement("span");
      span.setAttribute("data-reuse-from", provenance(live.current.source));
      span.append(...[...data.content.childNodes].map((node) => document.importNode(node, true)));
      const before = caret.startContainer.nodeType === 3 ? caret.startContainer.data[caret.startOffset - 1] : "", after = caret.startContainer.nodeType === 3 ? caret.startContainer.data[caret.startOffset] : "";
      caret.insertNode(span);
      if (before && !/[\s(«'’]/.test(before) && !/^[\s,.;)]/.test(span.textContent)) span.before(" ");
      if (after && !/[\s,.;:)»]/.test(after) && !/\s$/.test(span.textContent)) span.after(" ");
      finish([span], "Phrase insérée à votre curseur."); return;
    }
    let elements = data.elements;
    if (data.inline) { const paragraph = document.createElement("p"); paragraph.append(...[...data.content.cloneNode(true).childNodes].map((node) => document.importNode(node, true))); elements = [paragraph]; }
    const nodes = elements.map(clone);
    put(nodes, forced?.element ? forced : placeFor(data.index));
    finish(nodes, data.inline ? "Phrase ajoutée." : `${plural(nodes.length, "passage")} ajouté${nodes.length > 1 ? "s" : ""}.`);
  };
  const clipboard = (data) => {
    const box = document.createElement("div");
    if (data.inline) box.append(...[...data.content.cloneNode(true).childNodes].map((node) => document.importNode(node, true))); else box.append(...data.elements.map(clone));
    return { html: box.innerHTML, text: data.inline ? data.text : data.elements.map(textOf).join("\n") };
  };
  const onCopy = (event) => {
    const data = readSelection();
    if (!data) return;
    const { html, text } = clipboard(data);
    event.preventDefault(); event.clipboardData.setData("text/html", html); event.clipboardData.setData("text/plain", text);
  };
  useEffect(() => {
    const update = () => {
      const data = readSelection();
      if (!data) { setSelection(null); return; }
      const rects = data.range.getClientRects(), rect = rects[rects.length - 1];
      if (rect) setSelection({ top: Math.min(rect.bottom + 8, window.innerHeight - 60), left: Math.max(12, Math.min(rect.right - 90, window.innerWidth - 240)) });
    };
    const changed = () => { if (window.getSelection()?.isCollapsed) setSelection(null); };
    document.addEventListener("mouseup", update); document.addEventListener("keyup", update); document.addEventListener("selectionchange", changed);
    return () => { document.removeEventListener("mouseup", update); document.removeEventListener("keyup", update); document.removeEventListener("selectionchange", changed); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // --- curseur, glisser-déposer et défilement lié, côté page de gauche ---
  const pointPlace = (x, y) => {
    const page = root();
    if (dragging.current?.inline) {
      let caret = document.caretRangeFromPoint?.(x, y) || null;
      if (!caret && document.caretPositionFromPoint) { const at = document.caretPositionFromPoint(x, y); if (at) { caret = document.createRange(); caret.setStart(at.offsetNode, at.offset); } }
      if (caret && caret.startContainer.nodeType === 3 && page.contains(caret.startContainer)) return { caret };
    }
    let best = null, distance = Infinity;
    for (const { element } of readBlocks(page)) {
      const rect = element.getBoundingClientRect();
      for (const [where, edge] of [["before", rect.top], ["after", rect.bottom]]) if (Math.abs(edge - y) < distance) { distance = Math.abs(edge - y); best = { element, where }; }
    }
    return best;
  };
  useEffect(() => {
    const page = root(), frame = scroller();
    if (!page || !frame) return undefined;
    const remember = (event) => {
      const current = window.getSelection();
      if (!current?.rangeCount || !page.contains(current.anchorNode)) return;
      cursor.current = current.getRangeAt(0).cloneRange();
      if (event.type === "mouseup") setPlaceMode("cursor");
    };
    const over = (event) => {
      if (!dragging.current) return;
      event.preventDefault(); event.dataTransfer.dropEffect = "copy";
      const box = frame.getBoundingClientRect();
      if (event.clientY < box.top + 50) frame.scrollTop -= 14; else if (event.clientY > box.bottom - 50) frame.scrollTop += 14;
      drawLine(pointPlace(event.clientX, event.clientY));
    };
    const drop = (event) => {
      const data = dragging.current;
      if (!data) return;
      event.preventDefault(); event.stopPropagation();
      const place = pointPlace(event.clientX, event.clientY);
      dragging.current = null; setLine(null);
      if (data.block != null) insertAt(data.block, place); else insertSelection(data, place || {});
    };
    const leave = (event) => { if (!frame.contains(event.relatedTarget)) setLine(null); };
    const drive = () => { driver.current = "left"; };
    page.addEventListener("mouseup", remember); page.addEventListener("keyup", remember);
    frame.addEventListener("dragenter", over); frame.addEventListener("dragover", over); frame.addEventListener("drop", drop); frame.addEventListener("dragleave", leave);
    for (const name of ["pointerenter", "pointerdown", "wheel", "touchstart", "keydown"]) frame.addEventListener(name, drive, { passive: true });
    const follow = () => { setLine(null); if (driver.current === "left") align("left"); };
    frame.addEventListener("scroll", follow, { passive: true });
    return () => {
      page.removeEventListener("mouseup", remember); page.removeEventListener("keyup", remember);
      frame.removeEventListener("dragenter", over); frame.removeEventListener("dragover", over); frame.removeEventListener("drop", drop); frame.removeEventListener("dragleave", leave);
      for (const name of ["pointerenter", "pointerdown", "wheel", "touchstart", "keydown"]) frame.removeEventListener(name, drive);
      frame.removeEventListener("scroll", follow);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const startDrag = useCallback((event, index) => {
    dragging.current = { block: index };
    event.dataTransfer.effectAllowed = "copy"; event.dataTransfer.setData("text/plain", live.current.blocks[index].text);
    const card = event.currentTarget.closest("[data-cmp-block]"); if (card) event.dataTransfer.setDragImage(card, 12, 12);
  }, []);
  const endDrag = useCallback(() => { dragging.current = null; setLine(null); }, []);
  const dragSelection = (event) => {
    if (event.target.closest?.("[data-cmp-grip]")) return;
    const data = readSelection();
    if (!data) return;
    dragging.current = data; event.dataTransfer.effectAllowed = "copy"; event.dataTransfer.setData("text/plain", data.text);
  };

  // Défilement lié : les blocs rapprochés servent de repères, l'intervalle entre deux repères est réparti proportionnellement.
  const align = (from) => {
    const left = scroller(), right = list.current;
    if (!left || !right || !live.current.synced) return;
    if (!anchors.current || anchors.current.heights !== left.scrollHeight + right.scrollHeight) {
      const local = readBlocks(root()), leftTop = left.getBoundingClientRect().top - left.scrollTop, rightTop = right.getBoundingClientRect().top - right.scrollTop;
      const points = [[0, 0]];
      alignBlocks(live.current.blocks, local).forEach((item, index) => {
        const node = item.local >= 0 && blockNode(index);
        if (!node || !node.offsetParent) return;
        const point = [local[item.local].element.getBoundingClientRect().top - leftTop, node.getBoundingClientRect().top - rightTop], last = points[points.length - 1];
        if (point[0] > last[0] && point[1] > last[1]) points.push(point);
      });
      points.push([Math.max(left.scrollHeight, points[points.length - 1][0] + 1), Math.max(right.scrollHeight, points[points.length - 1][1] + 1)]);
      anchors.current = { points, heights: left.scrollHeight + right.scrollHeight };
    }
    const [driving, other, a, b] = from === "left" ? [left, right, 0, 1] : [right, left, 1, 0];
    const mark = driving.clientHeight * 0.3, y = driving.scrollTop + mark, { points } = anchors.current;
    let i = 1; while (i < points.length - 1 && points[i][a] < y) i += 1;
    const [p, q] = [points[i - 1], points[i]], ratio = Math.min(1, Math.max(0, (y - p[a]) / (q[a] - p[a])));
    other.scrollTop = driving.scrollTop <= 0 ? 0 : p[b] + ratio * (q[b] - p[b]) - mark;
  };
  useEffect(() => { anchors.current = null; if (synced && blocks.length) align("left"); }, [synced, blocks]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { anchors.current = null; }, [onlyDifferences, alignment]);

  // --- recherche dans l'ancien CCTP ouvert ---
  const reveal = useCallback((index) => {
    const node = blockNode(index), frame = list.current;
    if (!node || !frame) return;
    driver.current = "right";
    frame.scrollTop += node.getBoundingClientRect().top - frame.getBoundingClientRect().top - frame.clientHeight * 0.25;
    align("right");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const needle = normalize(query);
    const hits = needle.length < 2 ? [] : blocks.map((block, index) => (block.norm.includes(needle) ? index : -1)).filter((index) => index >= 0);
    setFound(hits); setFoundAt(0);
    const ranges = [];
    hits.forEach((index) => {
      const walker = document.createTreeWalker(blockNode(index)?.querySelector(".cmp-text") || document.createElement("div"), NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode, fold = [...node.data].map((c) => c.normalize("NFD")[0].toLowerCase().replace(/[’‘]/, "'")).join("");
        if (fold.length !== node.data.length) continue;
        for (let at = fold.indexOf(needle); at >= 0; at = fold.indexOf(needle, at + needle.length)) { const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at + needle.length); ranges.push(range); }
      }
    });
    paint("compare-found", ranges);
    if (hits.length) reveal(hits[0]);
  }, [query, blocks, reveal]);
  const nextFound = (step) => { if (!found.length) return; const at = (foundAt + step + found.length) % found.length; setFoundAt(at); reveal(found[at]); };

  // --- différences ---
  const counts = useMemo(() => alignment.reduce((sum, item) => ({ ...sum, [item.status]: sum[item.status] + 1 }), { same: 0, changed: 0, new: 0 }), [alignment]);
  // état de chaque article : absent si son titre n'est pas chez moi, identique si tout son texte y est
  const articles = useMemo(() => blocks.map((block, index) => {
    if (!block.level || !alignment[index]) return "new";
    const inside = alignment.slice(index, articleEnd(blocks, index));
    if (inside.every((item) => item.status === "same")) return "same";
    return alignment[index].local < 0 ? "new" : "changed";
  }), [blocks, alignment]);
  const hidden = useMemo(() => {
    if (!onlyDifferences) return new Set();
    const keep = new Set();
    alignment.forEach((item, index) => { if (item.status !== "same") { keep.add(index); const start = articleStart(blocks, index); if (start >= 0) keep.add(start); } });
    return new Set(blocks.map((_, index) => index).filter((index) => !keep.has(index)));
  }, [onlyDifferences, alignment, blocks]);
  const goToDifference = (step) => {
    const frame = list.current, line_ = frame.getBoundingClientRect().top + frame.clientHeight * 0.25;
    const all = alignment.map((item, index) => (item.status !== "same" ? { index, top: blockNode(index)?.getBoundingClientRect().top } : null)).filter((item) => item && item.top != null);
    const next = step > 0 ? all.find((item) => item.top > line_ + 6) : [...all].reverse().find((item) => item.top < line_ - 6);
    if (next) reveal(next.index);
  };

  const undo = () => { callbacks.current.onUndo(); cursor.current = null; setPlaceMode("auto"); setLine(null); setToast({ text: "Reprise annulée.", at: Date.now() }); };
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.html ? 15000 : 2500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const key = (event) => {
      const typing = event.target.closest?.("input,textarea,select,[contenteditable='true']");
      if (event.key === "Escape" && !document.querySelector("[role='dialog']")) { if (window.getSelection()?.toString()) window.getSelection().removeAllRanges(); else callbacks.current.onClose(); return; }
      if (!typing && (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "z") { event.preventDefault(); undo(); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const empty = !localNorms.size;
  return (
    <>
      <div className="cmp-stage" aria-hidden="true" />
      <aside className="cmp-pane" data-compare-pane aria-label="Comparer et reprendre un ancien CCTP" onPointerEnter={() => { driver.current = "right"; }} onPointerDown={() => { driver.current = "right"; }} onWheel={() => { driver.current = "right"; }} onKeyDown={() => { driver.current = "right"; }}>
        <header className="cmp-head">
          <div>
            <small>{source ? "Ancien CCTP" : "Comparer et reprendre"}</small>
            {source
              ? <button type="button" className="cmp-title" data-compare-change onClick={() => { openId.current += 1; setSource(null); setBlocks([]); setQuery(""); setSelection(null); }} title="Choisir un autre ancien CCTP"><b>{source.title}</b><ChevronDown size={16} aria-hidden="true" /></button>
              : <h2>{chapterTitle}</h2>}
          </div>
          {source && lots.length > 1 && <select className="cmp-lot-choice" aria-label="Lot affiché" title="Lot affiché" data-compare-lot-choice disabled={opening} value={source.chapterId} onChange={(event) => open({ ...source, content: "", chapterId: event.target.value })}>{lots.map((lot) => <option key={lot.chapterId} value={lot.chapterId}>{lotName(lot)}</option>)}</select>}
          {source && blocks.length > 0 && <div className="cmp-lot">
            <button type="button" className="cmp-primary" data-compare-lot aria-haspopup={empty ? undefined : "menu"} aria-expanded={empty ? undefined : lotMenu} onClick={() => (empty ? replaceLot() : setLotMenu((value) => !value))}>Reprendre tout le lot {!empty && <ChevronDown size={14} aria-hidden="true" />}</button>
            {lotMenu && !empty && <div className="cmp-menu" role="menu">
              <button type="button" role="menuitem" data-compare-add-missing disabled={!counts.new} onClick={addMissing}><b>Ajouter ce qui manque</b><small>{counts.new ? `${plural(counts.new, "passage")}, chacun à sa place. Rien n’est supprimé.` : "Votre lot contient déjà tout."}</small></button>
              <button type="button" role="menuitem" data-compare-replace-lot onClick={replaceLot}><b>Remplacer mon lot</b><small>Votre texte est remplacé en entier. Vous pourrez annuler.</small></button>
            </div>}
          </div>}
          <button type="button" className="cmp-close" data-compare-close onClick={onClose}><X size={16} aria-hidden="true" /> Fermer</button>
        </header>
        {loading || opening ? <p className="cmp-empty" role="status">Ouverture…</p>
          : error ? <p className="cmp-empty" role="alert">{error}</p>
          : !source ? <SourcePicker cctpId={cctpId} chapterId={chapterId} lotName={lotName} scope={scope} onScope={setScope} sources={sources} chapterTitle={chapterTitle} localNorms={localNorms} onPick={open} />
          : <>
            <div className="cmp-tools">
              <label className="cmp-search">
                <Search size={16} aria-hidden="true" />
                <input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") nextFound(event.shiftKey ? -1 : 1); }} placeholder="Chercher dans ce CCTP" aria-label="Chercher dans ce CCTP" data-compare-search />
                {query.trim().length > 1 && <em data-compare-found>{found.length ? `${foundAt + 1} sur ${found.length}` : "0 résultat"}</em>}
              </label>
              <div className="cmp-diff-nav" data-compare-summary>
                <button type="button" aria-pressed={onlyDifferences} data-compare-only-differences onClick={() => setOnlyDifferences((value) => !value)} title={`${counts.same} identiques, ${counts.changed} différents, ${counts.new} absents de votre CCTP`}>{onlyDifferences ? "Tout afficher" : `Voir les ${counts.changed + counts.new} écarts`}</button>
                <button type="button" aria-label="Écart précédent" title="Écart précédent" data-compare-previous onClick={() => goToDifference(-1)}><ArrowUp size={15} aria-hidden="true" /></button>
                <button type="button" aria-label="Écart suivant" title="Écart suivant" data-compare-next onClick={() => goToDifference(1)}><ArrowDown size={15} aria-hidden="true" /></button>
              </div>
              <button type="button" className="cmp-sync" aria-pressed={synced} data-compare-sync onClick={() => setSynced((value) => !value)} title={synced ? "Les deux textes défilent ensemble" : "Chaque texte défile séparément"}>{synced ? <Link2 size={15} aria-hidden="true" /> : <Link2Off size={15} aria-hidden="true" />} Défilement lié</button>
            </div>
            {formatting && <p className="cmp-searching" role="status" data-compare-formatting>Titres, listes et tableaux en cours de lecture. Vous pouvez déjà reprendre le texte.</p>}
            <div className="cmp-list" ref={list} data-compare-text onScroll={() => { if (driver.current === "right") align("right"); }} onCopy={onCopy} onDragStart={dragSelection} onDragEnd={endDrag}>
              {blocks.map((block, index) => hidden.has(index) ? null : <SourceBlock key={`${source.id}-${index}`} block={block} index={index} status={alignment[index]?.status || "new"} article={articles[index]} found={found[foundAt] === index} onInsert={insert} onReplace={replace} onPreview={preview} onDragStart={startDrag} onDragEnd={endDrag} />)}
              {onlyDifferences && hidden.size === blocks.length && <p className="cmp-empty">Aucun écart : votre lot contient tout ce texte.</p>}
            </div>
            <footer className="cmp-foot">
              <span id="cmp-place">Insérer</span>
              <div role="radiogroup" aria-labelledby="cmp-place" data-compare-place>
                {[["auto", "À sa place", "Après le passage qui le précède dans l’ancien CCTP"], ["cursor", "À mon curseur", "Là où vous avez cliqué dans votre CCTP"]].map(([id, label, hint]) => <button key={id} type="button" role="radio" aria-checked={placeMode === id} data-compare-place-option={id} title={hint} onClick={() => setPlaceMode(id)}>{label}</button>)}
              </div>
              <small>{placeMode === "cursor" ? "Cliquez dans votre CCTP pour choisir l’endroit." : "Vous pouvez aussi glisser un passage vers votre CCTP."}</small>
            </footer>
          </>}
      </aside>
      {line && <div className={`cmp-line ${line.caret ? "is-caret" : ""} ${line.area ? "is-area" : ""}`} data-compare-line aria-hidden="true" style={{ top: line.top, left: line.left, width: line.width, height: line.height }}>{line.text && <span>{line.text}</span>}</div>}
      {selection && <div className="cmp-selection" data-compare-selection style={{ top: selection.top, left: selection.left }} onMouseDown={(event) => event.preventDefault()}>
        <button type="button" data-compare-insert-selection onClick={() => insertSelection()} onMouseEnter={() => { const data = readSelection(); if (data) drawLine((data.inline && inlinePlace(data.index)) || placeFor(data.index)); }} onMouseLeave={() => setLine(null)}><Plus size={14} aria-hidden="true" /> Insérer</button>
        <button type="button" data-compare-copy-selection onClick={() => { document.execCommand("copy"); setSelection(null); setToast({ text: "Copié. Collez-le où vous voulez avec Ctrl+V.", at: Date.now() }); }}><Copy size={14} aria-hidden="true" /> Copier</button>
      </div>}
      {toast && <div className="cmp-toast" role="status" data-compare-toast><Check size={16} aria-hidden="true" /><span>{toast.text}</span>{toast.html && <button type="button" data-compare-undo onClick={undo}><Undo2 size={14} aria-hidden="true" /> Annuler</button>}</div>}
    </>
  );
}
