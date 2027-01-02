import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bold, Italic, List, MoveDown, MoveUp, Redo2, Table2, Trash2, Underline, Undo2 } from "lucide-react";
import * as grid from "../utils/noticeTable";
import "./notice-editor.css";

const KEEP = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u" }, BLOCK = /^(DIV|P|LI|TR|H[1-6])$/;
const safe = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Contenu d'une zone de saisie : du texte, du gras, de l'italique, du souligné et des sauts de ligne. */
export function inline(node) {
  let out = "";
  for (const child of node.childNodes) {
    if (child.nodeType === 3) out += safe(child.nodeValue.replace(/[\u00a0\s]+/g, " "));
    else if (child.nodeName === "BR") out += "<br>";
    else if (child.nodeType === 1 && !/^(SCRIPT|STYLE)$/.test(child.nodeName)) { const inner = inline(child), tag = KEEP[child.nodeName]; out += tag && inner ? `<${tag}>${inner}</${tag}>` : BLOCK.test(child.nodeName) && out && inner ? `<br>${inner}` : inner; }
  }
  return out;
}
const tidy = (html) => html.replace(/(<br>)+$/, "").trim();
const blank = (html) => !String(html || "").replace(/<[^>]+>|&nbsp;|\s/g, "");

/** Zone de saisie : React n'y touche que si le texte change ailleurs (annuler, coller, fusionner). */
function Field({ as: Tag = "div", value, onText, onKey, focusKey, wanted, ...rest }) {
  const node = useRef(null), known = useRef(null);
  useLayoutEffect(() => { if (known.current !== value) { node.current.innerHTML = value || ""; known.current = value; } }, [value]);
  useLayoutEffect(() => { if (wanted.current !== focusKey) return; wanted.current = null; node.current.focus(); const range = document.createRange(); range.selectNodeContents(node.current); range.collapse(false); const now = getSelection(); now.removeAllRanges(); now.addRange(range); });
  return <Tag ref={node} contentEditable suppressContentEditableWarning role="textbox" spellCheck data-field={focusKey} {...rest} onInput={() => { const next = tidy(inline(node.current)); known.current = next; onText(next); }} onKeyDown={onKey} />;
}

/** Texte de la notice, en lecture. Le HTML vient du serveur, qui n'y laisse que b, i, u et br. */
export function RichBlocks({ blocks }) {
  const html = (value) => ({ dangerouslySetInnerHTML: { __html: value || "" } });
  return blocks.map((block, n) => {
    if (block.type === "heading") return <h5 key={n} style={{ textAlign: block.al }} {...html(block.h)} />;
    if (block.type === "list") return <div key={n}>{block.title && <b {...html(block.title)} />}<ul>{block.items.map((item, k) => <li key={k} {...html(item)} />)}</ul></div>;
    if (block.type !== "table") return <p key={n} style={{ textAlign: block.al }} {...html(block.h)} />;
    const hidden = grid.hiddenCells(block), sized = block.columns.some((one) => one.w), all = grid.widths(block);
    return <div key={n} className="notice-table-wrap" data-notice-table>{block.title && <b {...html(block.title)} />}<table className="notice-table" style={sized ? { tableLayout: "fixed" } : undefined}>{sized && <colgroup>{all.map((one, k) => <col key={k} style={{ width: `${one}%` }} />)}</colgroup>}
      <thead><tr>{block.columns.map((one, k) => <th key={k} {...html(one.h)} />)}</tr></thead>
      <tbody>{block.rows.map((row, r) => <tr key={r}>{row.cells.map((cell, c) => { if (hidden.has(`${r}:${c}`)) return null; const span = (block.merges || []).find((one) => one[0] === r && one[1] === c); return <td key={c} rowSpan={span?.[2]} colSpan={span?.[3]} style={{ textAlign: cell.al }} {...html(cell.h)} />; })}</tr>)}</tbody></table></div>;
  });
}

const TABLE = "application/x-calepin-tableau";   // copie fidèle entre deux passages : titre, largeurs, alignements et fusions
let serial = 0;
const named = (blocks) => blocks.map((block) => ({ ...block, id: block.id || `b${(serial += 1)}` }));
const bare = (blocks) => blocks.map(({ id, ...block }) => block); // eslint-disable-line no-unused-vars

/** Bouton de la barre : le curseur reste dans le texte. */
const Tool = ({ label, name, icon: Icon, onRun, off, children }) => <button type="button" title={label} aria-label={children ? undefined : label} disabled={off} data-tool={name} onMouseDown={(event) => event.preventDefault()} onClick={onRun}>{Icon && <Icon size={16} aria-hidden="true" />}{children}</button>;

/** FEAS-NOT-10 : édition d'un passage de la notice, tableaux compris. `onChange` reçoit les blocs à chaque modification. */
export function NoticeEditor({ start, title, onChange, onLeave }) {
  const [blocks, setBlocks] = useState(() => named(start.length ? start : [{ type: "paragraph", h: "" }])), [at, setAt] = useState(null), [end, setEnd] = useState(null), [size, setSize] = useState(false);
  const box = useRef(null), wanted = useRef(null), past = useRef([]), future = useRef([]), typed = useRef(0), live = useRef(blocks), pick = useRef(null), leaving = useRef(onLeave);
  leaving.current = onLeave;
  const ready = useRef(false);
  if (!ready.current) { ready.current = true; const [first] = blocks; wanted.current = `${first.id}${first.type === "table" ? ":0:0" : first.type === "list" ? ":0" : ""}`; }   // le curseur est placé dès l'ouverture, avant la première frappe
  useEffect(() => { const away = (event) => { if (!box.current?.contains(event.target)) leaving.current(); }; document.addEventListener("mousedown", away); return () => document.removeEventListener("mousedown", away); }, []);
  const put = (next, { typing = false } = {}) => {
    const now = Date.now();
    if (!typing || now - typed.current > 900) { past.current = [...past.current.slice(-99), live.current]; future.current = []; }
    typed.current = typing ? now : 0; live.current = next; setBlocks(next); onChange(bare(next));
  };
  const travel = (from, to) => { if (!from.current.length) return; to.current.push(live.current); const next = from.current.pop(); typed.current = 0; live.current = next; setBlocks(next); setAt((now) => { const block = now && next.find((one) => one.id === now.id); return block && (block.type !== "table" || now.c === undefined || (now.r < block.rows.length && now.c < block.columns.length)) ? now : null; }); setEnd(null); onChange(bare(next)); };
  const undo = () => travel(past, future), redo = () => travel(future, past);
  const change = (id, patch, options) => put(live.current.map((block) => (block.id === id ? { ...block, ...(typeof patch === "function" ? patch(block) : patch) } : block)), options);
  const insertAfter = (id, block) => { const list = [...live.current], [fresh] = named([block]); list.splice(list.findIndex((one) => one.id === id) + 1, 0, fresh); put(list); return fresh.id; };
  const drop = (id) => { const list = live.current.filter((block) => block.id !== id); put(list.length ? list : named([{ type: "paragraph", h: "" }])); setAt(null); setEnd(null); };
  /** Tableau entier : choisi par sa poignée, comme dans Word. Le titre fait partie du tableau. */
  const takeWhole = (id) => { getSelection().removeAllRanges(); setAt({ id, whole: true }); setEnd(null); };
  const dropWhole = (id) => { drop(id); box.current.focus({ preventScroll: true }); };
  const shift = (id, step) => { const list = [...live.current], n = list.findIndex((one) => one.id === id), to = n + step; if (to < 0 || to >= list.length) return; [list[n], list[to]] = [list[to], list[n]]; put(list); };
  const mark = (name) => { document.execCommand("styleWithCSS", false, false); document.execCommand(name); };
  const current = blocks.find((block) => block.id === at?.id), whole = at?.whole && current?.type === "table" ? current : null, table = current?.type === "table" ? current : null, other = end || at;

  const act = (next, focus) => { if (next === table) return; if (focus) { wanted.current = `${table.id}:${focus.r}:${focus.c}`; setAt({ id: table.id, ...focus }); } setEnd(null); change(table.id, next); };
  const selected = (id, r, c) => { if (at?.id !== id || !end) return false; const zone = grid.area(blocks.find((one) => one.id === id), at, end); return r >= zone.top && r <= zone.bottom && c >= zone.left && c <= zone.right; };

  useEffect(() => { if (at?.whole) box.current.querySelector(`[data-table="${at.id}"]`)?.focus({ preventScroll: true }); }, [at?.id, at?.whole]);
  const keys = (event) => {
    if (whole && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setAt(null); box.current.focus({ preventScroll: true }); return; }
    if (whole && ["Delete", "Backspace"].includes(event.key)) { event.preventDefault(); dropWhole(whole.id); return; }
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onLeave(); return; }
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === "z" || key === "y") { event.preventDefault(); if (key === "y" || event.shiftKey) redo(); else undo(); }
    else if (["b", "i", "u"].includes(key)) { event.preventDefault(); mark({ b: "bold", i: "italic", u: "underline" }[key]); }
  };
  /** Coupe la zone au curseur : [avant, après]. */
  const cut = (node) => { const range = getSelection().getRangeAt(0); range.deleteContents(); const rest = document.createRange(); rest.selectNodeContents(node); rest.setStart(range.endContainer, range.endOffset); const tail = document.createElement("div"); tail.append(rest.cloneContents()); const head = document.createElement("div"); const lead = document.createRange(); lead.selectNodeContents(node); lead.setEnd(range.startContainer, range.startOffset); head.append(lead.cloneContents()); return [tidy(inline(head)), tidy(inline(tail))]; };
  const paragraphKey = (block) => (event) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); const [head, tail] = cut(event.currentTarget), list = [...live.current], [fresh] = named([{ type: "paragraph", h: tail }]), n = list.findIndex((one) => one.id === block.id); list.splice(n, 1, { ...list[n], h: head }, fresh); wanted.current = fresh.id; put(list); }
    if (event.key === "Backspace" && blank(event.currentTarget.innerHTML) && live.current.length > 1) { event.preventDefault(); const n = live.current.findIndex((one) => one.id === block.id), before = live.current[n - 1]; wanted.current = before ? (before.type === "list" ? `${before.id}:${before.items.length - 1}` : before.type === "table" ? null : before.id) : null; drop(block.id); }
  };
  const itemKey = (block, k) => (event) => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (blank(event.currentTarget.innerHTML) && k === block.items.length - 1 && k) { change(block.id, { items: block.items.slice(0, -1) }); wanted.current = insertAfter(block.id, { type: "paragraph", h: "" }); return; } const [head, tail] = cut(event.currentTarget); wanted.current = `${block.id}:${k + 1}`; change(block.id, (now) => ({ items: [...now.items.slice(0, k), head, tail, ...now.items.slice(k + 1)] })); }
    if (event.key === "Backspace" && blank(event.currentTarget.innerHTML)) { event.preventDefault(); if (block.items.length === 1) drop(block.id); else { wanted.current = `${block.id}:${Math.max(0, k - 1)}`; change(block.id, (now) => ({ items: now.items.filter((_, n) => n !== k) })); } }
  };
  const cellKey = (block, r, c) => (event) => {
    if (event.key === "Enter") { event.preventDefault(); document.execCommand("insertLineBreak"); return; }
    if (event.key !== "Tab") return;
    const stops = [...box.current.querySelectorAll(`[data-table="${block.id}"] [data-cell]`)], next = stops.indexOf(event.currentTarget) + (event.shiftKey ? -1 : 1);
    if (stops[next]) { event.preventDefault(); stops[next].focus(); } else if (!event.shiftKey) { event.preventDefault(); wanted.current = `${block.id}:${block.rows.length}:0`; change(block.id, (now) => grid.insertRow(now, now.rows.length)); }
  };
  const paste = (event) => {
    event.preventDefault();
    const moved = event.clipboardData.getData(TABLE);
    if (moved) { try { const fresh = insertAfter(at?.id || live.current.at(-1).id, JSON.parse(moved)); takeWhole(fresh); return; } catch { /* contenu illisible : collage ordinaire */ } }
    const html = event.clipboardData.getData("text/html"), text = event.clipboardData.getData("text/plain"), page = html ? new DOMParser().parseFromString(html, "text/html") : null, found = page?.querySelector("table");
    const cells = found ? [...found.rows].map((row) => [...row.cells].flatMap((cell) => [tidy(inline(cell)), ...Array(Math.max(0, cell.colSpan - 1)).fill("")])) : text.includes("\t") ? text.replace(/\r?\n$/, "").split(/\r?\n/).map((line) => line.split("\t").map((one) => safe(one.trim()))) : null;
    if (cells?.length && table && at.c !== undefined) { change(table.id, (now) => grid.pasteCells(now, at.r < 0 ? { r: 0, c: at.c } : at, cells)); return; }
    if (cells?.length > 1 && at) { const width = Math.min(24, Math.max(...cells.map((row) => row.length))), [head, ...rows] = cells; insertAfter(at.id, grid.pasteCells({ ...grid.newTable(rows.length, width), columns: Array.from({ length: width }, (_, n) => ({ h: head[n] || "" })) }, { r: 0, c: 0 }, rows)); return; }
    if (page) { document.execCommand("insertHTML", false, tidy(inline(page.body))); return; }
    document.execCommand("insertHTML", false, safe(text.trim()).replace(/\r?\n/g, "<br>"));
  };
  /** Plusieurs cellules choisies : la copie garde le tableau, y compris vers Word ou Excel. */
  const copy = (event) => {
    if (whole) {
      event.preventDefault(); const { id, ...data } = whole, plain = (html) => new DOMParser().parseFromString(String(html || "").replace(/<br>/g, " "), "text/html").body.textContent; // eslint-disable-line no-unused-vars
      const hidden = grid.hiddenCells(whole);
      event.clipboardData.setData(TABLE, JSON.stringify(data));
      event.clipboardData.setData("text/html", `${whole.title ? `<p><b>${whole.title}</b></p>` : ""}<table><tr>${whole.columns.map((one) => `<th>${one.h}</th>`).join("")}</tr>${whole.rows.map((row, r) => `<tr>${row.cells.map((cell, c) => { if (hidden.has(`${r}:${c}`)) return ""; const span = (whole.merges || []).find((one) => one[0] === r && one[1] === c); return `<td${span ? ` rowspan="${span[2]}" colspan="${span[3]}"` : ""}>${cell.h}</td>`; }).join("")}</tr>`).join("")}</table>`);
      event.clipboardData.setData("text/plain", [whole.columns, ...whole.rows.map((row) => row.cells)].map((row) => row.map((cell) => plain(cell.h)).join("\t")).join("\n"));
      if (event.type === "cut") dropWhole(whole.id);
      return;
    }
    if (!table || !end || event.type === "cut") return; event.preventDefault();
    const zone = grid.area(table, at, end), rows = table.rows.slice(Math.max(0, zone.top), zone.bottom + 1).map((row) => row.cells.slice(zone.left, zone.right + 1).map((cell) => cell.h));
    event.clipboardData.setData("text/html", `<table>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</table>`);
    event.clipboardData.setData("text/plain", rows.map((row) => row.map((cell) => new DOMParser().parseFromString(cell.replace(/<br>/g, " "), "text/html").body.textContent).join("\t")).join("\n"));
  };
  const drag = (event, block, c) => {
    event.preventDefault(); const from = event.clientX, width = event.currentTarget.closest("table").offsetWidth, original = live.current.find((one) => one.id === block.id); let next = original;
    const move = (now) => { next = grid.resizeColumn(original, c, ((now.clientX - from) * 100) / width); setBlocks(live.current.map((one) => (one.id === block.id ? next : one))); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); if (next !== original) change(block.id, next); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  };
  const cellProps = (block, r, c) => ({
    "data-cell": `${r}:${c}`, onFocus: () => { setAt({ id: block.id, r, c }); setEnd(null); }, onKey: cellKey(block, r, c),
    onMouseDown: (event) => { if (event.shiftKey && at?.id === block.id && r >= 0 && at.r >= 0) { event.preventDefault(); setEnd({ r, c }); } else pick.current = { id: block.id, r, c }; },
    onMouseEnter: (event) => { if (event.buttons === 1 && pick.current?.id === block.id && r >= 0 && pick.current.r >= 0 && (pick.current.r !== r || pick.current.c !== c)) { getSelection().removeAllRanges(); setEnd({ r, c }); } },
  });

  const seen = (block) => {
    const place = (id) => ({ focusKey: id, wanted, onFocus: () => { setAt({ id: block.id }); setEnd(null); } });
    if (block.type === "list") return <div>{block.title && <Field className="ne-label" value={block.title} aria-label="Titre de la liste" {...place(`${block.id}:t`)} onText={(h) => change(block.id, { title: h }, { typing: true })} />}<ul>{block.items.map((item, k) => <Field as="li" key={k} value={item} aria-label={`Élément ${k + 1}`} {...place(`${block.id}:${k}`)} onKey={itemKey(block, k)} onText={(h) => change(block.id, (now) => ({ items: now.items.map((one, n) => (n === k ? h : one)) }), { typing: true })} />)}</ul></div>;
    if (block.type !== "table") return <Field as={block.type === "heading" ? "h5" : "p"} className={blank(block.h) ? "is-blank" : undefined} value={block.h} style={{ textAlign: block.al }} aria-label="Paragraphe" {...place(block.id)} onKey={paragraphKey(block)} onText={(h) => change(block.id, { h }, { typing: true })} />;
    const hidden = grid.hiddenCells(block), all = grid.widths(block), sized = block.columns.some((one) => one.w);
    return <div className={`notice-table-wrap ne-whole${whole?.id === block.id ? " is-whole" : ""}`} data-table={block.id} data-table-whole={whole?.id === block.id ? "" : undefined} tabIndex={-1}><button type="button" className="ne-handle" data-table-handle tabIndex={-1} title="Sélectionner tout le tableau" aria-label={`Sélectionner tout le tableau${blank(block.title) ? "" : ` : ${block.title.replace(/<[^>]+>/g, "")}`}`} aria-pressed={whole?.id === block.id} onMouseDown={(event) => event.preventDefault()} onClick={() => takeWhole(block.id)}><Table2 size={14} aria-hidden="true" /></button><Field className="ne-label" data-placeholder="Titre du tableau (facultatif)" value={block.title || ""} aria-label="Titre du tableau" {...place(`${block.id}:t`)} onText={(h) => change(block.id, { title: h }, { typing: true })} />
      <table className="notice-table" style={sized ? { tableLayout: "fixed" } : undefined}><colgroup>{all.map((one, k) => <col key={k} style={sized ? { width: `${one}%` } : undefined} />)}</colgroup>
        <thead><tr>{block.columns.map((one, c) => <th key={c}><Field value={one.h} wanted={wanted} focusKey={`${block.id}:-1:${c}`} aria-label={`Titre de la colonne ${c + 1}`} {...cellProps(block, -1, c)} onText={(h) => change(block.id, (now) => ({ columns: now.columns.map((col, n) => (n === c ? { ...col, h } : col)) }), { typing: true })} />{c < block.columns.length - 1 && <i className="ne-grip" aria-hidden="true" onPointerDown={(event) => drag(event, block, c)} />}</th>)}</tr></thead>
        <tbody>{block.rows.map((row, r) => <tr key={r}>{row.cells.map((cell, c) => { if (hidden.has(`${r}:${c}`)) return null; const span = (block.merges || []).find((one) => one[0] === r && one[1] === c); return <td key={c} rowSpan={span?.[2]} colSpan={span?.[3]} className={selected(block.id, r, c) ? "is-picked" : undefined} style={{ textAlign: cell.al }}><Field value={cell.h} wanted={wanted} focusKey={`${block.id}:${r}:${c}`} aria-label={`Ligne ${r + 1}, colonne ${c + 1}`} {...cellProps(block, r, c)} onText={(h) => change(block.id, (now) => ({ rows: now.rows.map((line, y) => (y === r ? { ...line, cells: line.cells.map((one, x) => (x === c ? { ...one, h } : one)) } : line)) }), { typing: true })} /></td>; })}</tr>)}</tbody></table></div>;
  };
  const body = table && at.r >= 0 ? at : null, joined = body && (table.merges || []).some((one) => one[0] === at.r && one[1] === at.c);
  return <div className="ne" ref={box} role="group" aria-label={`Modifier : ${title}`} data-notice-inline-edit onKeyDown={keys} onPaste={paste} onCopy={copy} onCut={copy} tabIndex={-1} onBlur={(event) => { if (event.relatedTarget && !box.current.contains(event.relatedTarget)) onLeave(); }}>
    <div className="ne-head"><div className="ne-bar" role="toolbar" aria-label="Mise en forme">
      <Tool label="Annuler (Ctrl+Z)" name="undo" icon={Undo2} off={!past.current.length} onRun={undo} /><Tool label="Rétablir (Ctrl+Y)" name="redo" icon={Redo2} off={!future.current.length} onRun={redo} /><hr />
      <Tool label="Gras" name="bold" icon={Bold} onRun={() => mark("bold")} /><Tool label="Italique" name="italic" icon={Italic} onRun={() => mark("italic")} /><Tool label="Souligné" name="underline" icon={Underline} onRun={() => mark("underline")} /><hr />
      <Tool label="Ajouter une liste" name="list" icon={List} onRun={() => { wanted.current = `${insertAfter(at?.id || live.current.at(-1).id, { type: "list", title: "", items: [""] })}:0`; }} />
      <span className="ne-insert"><Tool label="Insérer un tableau" name="table" icon={Table2} onRun={() => setSize(!size)}>Tableau</Tool>
        {size && <span className="ne-sizes" role="group" aria-label="Taille du tableau">{[[2, 2], [3, 3], [4, 4], [6, 5]].map(([r, c]) => <Tool key={r} label={`${r} lignes, ${c} colonnes`} name={`table-${r}x${c}`} onRun={() => { setSize(false); wanted.current = `${insertAfter(at?.id || live.current.at(-1).id, grid.newTable(r, c))}:0:0`; }}>{r} × {c}</Tool>)}</span>}</span>
      <button type="button" className="ne-done" data-notice-edit-done onClick={onLeave}>Terminer</button></div>
    {whole && <div className="ne-bar ne-table" role="toolbar" aria-label="Tableau entier" data-table-whole-tools><b>Tableau entier</b>
      <Tool label="Monter le tableau" name="table-up" icon={MoveUp} off={blocks[0].id === whole.id} onRun={() => shift(whole.id, -1)}>Monter</Tool><Tool label="Descendre le tableau" name="table-down" icon={MoveDown} off={blocks.at(-1).id === whole.id} onRun={() => shift(whole.id, 1)}>Descendre</Tool>
      <Tool label="Supprimer le tableau" name="table-remove" icon={Trash2} onRun={() => dropWhole(whole.id)}>Supprimer le tableau</Tool>
      <small>Suppr pour supprimer, Ctrl+C pour copier, Ctrl+X pour couper.</small></div>}
    {table && at.c !== undefined && <div className="ne-bar ne-table" role="toolbar" aria-label="Tableau" data-table-tools>
      <span><b>Ligne</b><Tool label="Ajouter une ligne au-dessous" name="row-add" onRun={() => act(grid.insertRow(table, at.r + 1), { r: at.r + 1, c: at.c })}>Ajouter</Tool><Tool label="Ajouter une ligne au-dessus" name="row-before" off={!body} onRun={() => act(grid.insertRow(table, at.r), { r: at.r, c: at.c })}>Au-dessus</Tool><Tool label="Monter la ligne" name="row-up" icon={ArrowUp} off={!body || at.r === 0} onRun={() => act(grid.moveRow(table, at.r, -1), { r: at.r - 1, c: at.c })} /><Tool label="Descendre la ligne" name="row-down" icon={ArrowDown} off={!body || at.r === table.rows.length - 1} onRun={() => act(grid.moveRow(table, at.r, 1), { r: at.r + 1, c: at.c })} /><Tool label="Supprimer la ligne" name="row-remove" icon={Trash2} off={!body} onRun={() => act(grid.removeRow(table, at.r), { r: Math.min(at.r, table.rows.length - 2), c: at.c })} /></span>
      <span><b>Colonne</b><Tool label="Ajouter une colonne à droite" name="col-add" off={table.columns.length >= 24} onRun={() => act(grid.insertColumn(table, at.c + 1), { r: -1, c: at.c + 1 })}>Ajouter</Tool><Tool label="Déplacer la colonne à gauche" name="col-left" icon={ArrowLeft} off={at.c === 0} onRun={() => act(grid.moveColumn(table, at.c, -1), { r: at.r, c: at.c - 1 })} /><Tool label="Déplacer la colonne à droite" name="col-right" icon={ArrowRight} off={at.c === table.columns.length - 1} onRun={() => act(grid.moveColumn(table, at.c, 1), { r: at.r, c: at.c + 1 })} /><Tool label="Réduire la colonne" name="col-narrow" off={table.columns.length < 2} onRun={() => act(grid.resizeColumn(table, at.c, -5))}>−</Tool><Tool label="Élargir la colonne" name="col-widen" off={table.columns.length < 2} onRun={() => act(grid.resizeColumn(table, at.c, 5))}>+</Tool><Tool label="Supprimer la colonne" name="col-remove" icon={Trash2} off={table.columns.length < 2} onRun={() => act(grid.removeColumn(table, at.c), { r: at.r, c: Math.max(0, at.c - 1) })} /></span>
      <span><b>Cellule</b>{[["left", "Aligner à gauche", AlignLeft], ["center", "Centrer", AlignCenter], ["right", "Aligner à droite", AlignRight]].map(([side, label, icon]) => <Tool key={side} label={label} name={`align-${side}`} icon={icon} off={!body} onRun={() => act(grid.alignCells(table, at, other, side))} />)}<Tool label="Fusionner les cellules choisies" name="merge" off={!body || !end} onRun={() => { const zone = grid.area(table, at, end); act(grid.mergeCells(table, at, end), { r: zone.top, c: zone.left }); }}>Fusionner</Tool><Tool label="Séparer la cellule" name="split" off={!joined} onRun={() => act(grid.splitCell(table, at))}>Séparer</Tool></span>
      <Tool label="Supprimer le tableau" name="table-remove" icon={Trash2} onRun={() => drop(table.id)}>Supprimer le tableau</Tool>
      {!end && <small>Pour fusionner, faites glisser la souris sur plusieurs cellules.</small>}</div>}</div>
    <div className="ne-page">{blocks.map((block) => <div key={block.id} data-edit-block={block.type}>{seen(block)}</div>)}</div>
  </div>;
}
