import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { cctpLiveSocketUrl } from "../api/client";

export const palette = ["#d83b78", "#276ef1", "#7b42d1", "#dc6b19", "#16856b", "#b13939"];
export const colorFor = (value = "") => palette[[...value].reduce((sum, char) => sum + char.charCodeAt(0), 0) % palette.length];
const toBase64 = (bytes) => { let value = ""; bytes.forEach((byte) => { value += String.fromCharCode(byte); }); return btoa(value); };
const fromBase64 = (value) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const operationId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
const textOffset = (root, selection) => { if (!selection?.rangeCount || !root.contains(selection.anchorNode)) return 0; const range = document.createRange(); range.selectNodeContents(root); range.setEnd(selection.anchorNode, selection.anchorOffset); return range.toString().length; };
const selectionOffsets = (root, selection) => { if (!selection?.rangeCount || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) return { cursor: 0, selectionStart: 0, selectionEnd: 0 }; const anchor = document.createRange(); anchor.selectNodeContents(root); anchor.setEnd(selection.anchorNode, selection.anchorOffset); const focus = document.createRange(); focus.selectNodeContents(root); focus.setEnd(selection.focusNode, selection.focusOffset); const a = anchor.toString().length, f = focus.toString().length; return { cursor: f, selectionStart: Math.min(a, f), selectionEnd: Math.max(a, f) }; };
const rangeAt = (root, offset) => { const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let node; let left = Math.max(0, offset || 0); while ((node = walker.nextNode())) { if (left <= node.data.length) { const range = document.createRange(); range.setStart(node, left); range.collapse(true); return range; } left -= node.data.length; } const range = document.createRange(); range.selectNodeContents(root); range.collapse(false); return range; };
// Où remettre le curseur quand le texte a changé autour de lui : il suit les mots qui l'entourent, pas son numéro de caractère.
export const movedOffset = (before, after, offset) => {
  if (before.slice(0, offset) === after.slice(0, offset)) return offset;
  const rest = before.length - offset;
  if (after.endsWith(before.slice(offset))) return after.length - rest;
  for (const size of [40, 20, 10]) {
    const context = before.slice(Math.max(0, offset - size), offset); if (!context) break;
    let best = -1; for (let at = after.indexOf(context); at >= 0; at = after.indexOf(context, at + 1)) if (best < 0 || Math.abs(at + context.length - offset) < Math.abs(best - offset)) best = at + context.length;
    if (best >= 0) return best;
  }
  return Math.min(offset, after.length);
};
const replaceText = (doc, ytext, next, origin) => { const previous = ytext.toString(); if (previous === next) return; let start = 0; while (start < previous.length && start < next.length && previous[start] === next[start]) start += 1; let oldEnd = previous.length, newEnd = next.length; while (oldEnd > start && newEnd > start && previous[oldEnd - 1] === next[newEnd - 1]) { oldEnd -= 1; newEnd -= 1; } doc.transact(() => { if (oldEnd > start) ytext.delete(start, oldEnd - start); if (newEnd > start) ytext.insert(start, next.slice(start, newEnd)); }, origin); };

// Texte de départ d'un bloc : tous les navigateurs fabriquent exactement la même opération, donc deux ouvertures simultanées ne doublent pas le texte.
const seedUpdate = (key, html) => {
  let id = 2166136261; for (const char of `${key}|${html}`) id = Math.imul(id ^ char.codePointAt(0), 16777619) >>> 0;
  const copy = new Y.Doc(); copy.clientID = id; copy.getText(`block:${key}`).insert(0, html);
  const update = Y.encodeStateAsUpdate(copy); copy.destroy(); return update;
};

// Repères qui n'existent que sur MON écran (paragraphe actif de l'aide à l'écriture) : jamais envoyés aux autres, jamais comparés au texte partagé.
const LOCAL_CLASS = "ai-active-paragraph";
// La mise en forme automatique des titres (profil) est elle aussi un repère d'affichage : classes « document-subheading » et styles « !important ».
const HEADING_CLASS = /^document-subheading(?:-\d)?$/;
const HEADING_STYLE = /\s*(?:font-size|font-weight|text-align)\s*:[^;"]*!important\s*;?/g;
export const stripLocalMarks = (html) => (html.includes(LOCAL_CLASS) || html.includes("data-ai-chapter-id") || html.includes("document-subheading") || html.includes("!important")
  ? html
    .replace(/\sdata-ai-chapter-id="[^"]*"/g, "")
    .replace(/\sclass="([^"]*)"/g, (_all, classes) => { const kept = classes.split(/\s+/).filter((name) => name && name !== LOCAL_CLASS && !HEADING_CLASS.test(name)); return kept.length ? ` class="${kept.join(" ")}"` : ""; })
    .replace(/\sstyle="([^"]*)"/g, (_all, style) => { const kept = style.replace(HEADING_STYLE, "").trim(); return kept ? ` style="${kept}"` : ""; })
  : html);

export function useLiveDocumentCollaboration(projectId, rootRef, readOnly = false) {
  const chatListeners = useRef(new Set()), [commentEvent, setCommentEvent] = useState(null), [connected, setConnected] = useState(false), [syncState, setSyncState] = useState("connecting");
  const [peers, setPeers] = useState([]), [conflict, setConflict] = useState(null), [restored, setRestored] = useState(null);
  const coverHandlerRef = useRef(null), undoRef = useRef(null), overlays = useRef(new Map()), pointerOverlays = useRef(new Map()), sharedRef = useRef(null), socketRef = useRef(null), pending = useRef(new Map());
  useEffect(() => {
    const root = rootRef.current; if (!projectId || !root) return;
    const doc = new Y.Doc(), texts = new Map();
    // L'auteur d'une opération connaissait-il déjà tout ce que j'ai ? Sinon sa copie du texte est en retard sur la mienne et ne doit pas la remplacer.
    const repairId = new Y.Doc().clientID;   // auteur fictif des remises à niveau purement locales, inconnues des autres
    const senderKnewAll = (vector) => { if (!vector) return true; const known = Y.decodeStateVector(fromBase64(vector)); return [...Y.decodeStateVector(Y.encodeStateVector(doc))].every(([client, clock]) => client === repairId || (known.get(client) || 0) >= clock); };
    const repair = (key, html) => { const own = doc.clientID; doc.clientID = repairId; replaceText(doc, ytextFor(key), html, { source: "remote", key }); doc.clientID = own; };
    // Frappes faites avant que le direct soit prêt (réseau lent) : bloc → texte affiché juste avant. Elles partent dès la connexion.
    const early = new Map(), opened = new Map([...root.querySelectorAll("[data-collab-key]")].map((node) => [node.dataset.collabKey, stripLocalMarks(node.innerHTML)]));
    const replayEarly = (key, before, target, untouched) => {
      const ytext = ytextFor(key), live = ytext.toString(), now = stripLocalMarks(target.innerHTML); if (before === now) return;
      LOCAL.key = key; LOCAL.offsets = {};
      let start = 0; while (start < before.length && start < now.length && before[start] === now[start]) start += 1;
      let oldEnd = before.length, newEnd = now.length; while (oldEnd > start && newEnd > start && before[oldEnd - 1] === now[newEnd - 1]) { oldEnd -= 1; newEnd -= 1; }
      // le texte partagé a pu changer entre-temps : la frappe est remise après les mêmes mots, sans toucher au reste
      const removed = before.slice(start, oldEnd), at = movedOffset(before, live, start);
      const fits = [40, 20, 10].some((size) => { const context = before.slice(Math.max(0, start - size), start); return live.slice(Math.max(0, at - context.length), at) === context; }) && live.slice(at, at + removed.length) === removed;
      if (fits) replaceText(doc, ytext, live.slice(0, at) + now.slice(start, newEnd) + live.slice(at + removed.length), LOCAL);
      else if (untouched || !live) replaceText(doc, ytext, now, LOCAL);   // personne n'a rien changé : comme une frappe ordinaire
    };
    // Annuler / rétablir PAR PERSONNE : seules mes propres frappes sont dans ma pile (jamais celles de l'autre), façon Google Docs.
    const LOCAL = { source: "local", key: null, offsets: {} };
    const undoManager = new Y.UndoManager([doc.getText("__undo-anchor")], { trackedOrigins: new Set([LOCAL]), captureTimeout: 500 });
    undoRef.current = { undo: () => undoManager.undo(), redo: () => undoManager.redo(), canUndo: () => undoManager.undoStack.length > 0, canRedo: () => undoManager.redoStack.length > 0 }; let socket, stopped = false, retry, initialized = false, materializeTimer;
    const storageKey = `cctp-crdt-pending:${projectId}`;
    try { JSON.parse(localStorage.getItem(storageKey) || "[]").forEach((value) => pending.current.set(value.operationId, value)); } catch { localStorage.removeItem(storageKey); }
    const savePending = () => pending.current.size ? localStorage.setItem(storageKey, JSON.stringify([...pending.current.values()])) : localStorage.removeItem(storageKey);
    const ytextFor = (key) => { if (!texts.has(key)) { const ytext = doc.getText(`block:${key}`); texts.set(key, ytext); undoManager.addToScope(ytext); } return texts.get(key); };
    const ensureOverlay = (userId, email) => { let marker = overlays.current.get(userId); if (!marker) { marker = document.createElement("div"); marker.className = "remote-caret"; marker.style.setProperty("--collab-color", colorFor(userId)); marker.innerHTML = `<b></b><i></i><span></span>`; document.body.appendChild(marker); overlays.current.set(userId, marker); } marker.querySelector("span").textContent = email?.split("@")[0] || "Collaborateur"; return marker; };
    // Souris des autres, comme dans Google Docs. Le pointeur utilise le repère de la fenêtre :
    // contrairement à la hauteur totale du document, ce repère ne change pas selon le zoom,
    // le contenu chargé ou le défilement et évite les blocages en haut/bas.
    const pointerState = new Map();
    const layoutPointer = (userId) => { const state = pointerState.get(userId), marker = pointerOverlays.current.get(userId); if (!state || !marker) return; marker.classList.remove("is-offscreen"); marker.style.left = `${Math.max(2, Math.min(innerWidth - 22, state.x * innerWidth))}px`; marker.style.top = `${Math.max(2, Math.min(innerHeight - 24, state.y * innerHeight))}px`; };
    const layoutAllPointers = () => pointerState.forEach((_, userId) => layoutPointer(userId));
    const placePointer = (userId, email, x, y, key, gone) => { let marker = pointerOverlays.current.get(userId); if (gone) { if (marker) marker.hidden = true; return; } if (!marker) { marker = document.createElement("div"); marker.className = "remote-pointer"; marker.style.setProperty("--collab-color", colorFor(userId)); marker.innerHTML = `<svg width="18" height="22" viewBox="0 0 18 22" aria-hidden="true"><path d="M1 1 L1 17 L5.2 13 L8.3 20.4 L11 19.2 L7.9 12 L13.5 12 Z" fill="currentColor" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg><span></span>`; document.body.appendChild(marker); pointerOverlays.current.set(userId, marker); } pointerState.set(userId, { x: Number(x) || 0, y: Number(y) || 0 }); if (!peerLoc.get(userId) || peerLoc.get(userId).kind === "pointer") peerLoc.set(userId, { userId, email, kind: "pointer", key, y: Number(y) || 0 }); const label = key ? ` · ${String(key).replace(/^body-/, "Lot ")}` : ""; marker.querySelector("span").textContent = `${email?.split("@")[0] || "Collaborateur"}${label}`; marker.hidden = false; marker.classList.remove("is-idle"); clearTimeout(marker._idle); marker._idle = setTimeout(() => marker.classList.add("is-idle"), 8000); layoutPointer(userId); };
    // Où travaille chacun (pour « Suivre ») et qui est en train d'écrire (pour « X écrit… »)
    const peerLoc = new Map(), typing = new Map(); let following = null, followAt = 0, selfId = null;
    const emitTyping = () => window.dispatchEvent(new CustomEvent("collab:typing", { detail: { emails: [...typing.values()].map((item) => item.email) } }));
    const markTyping = (userId, email) => { const previous = typing.get(userId); clearTimeout(previous?.timer); const timer = setTimeout(() => { typing.delete(userId); overlays.current.get(userId)?.classList.remove("is-typing"); emitTyping(); }, 2200); typing.set(userId, { email, timer }); overlays.current.get(userId)?.classList.add("is-typing"); emitTyping(); };
    const emitFollowing = () => window.dispatchEvent(new CustomEvent("collab:following", { detail: { email: following } }));
    const peerTop = (entry) => { if (!entry) return null; if (entry.kind === "caret") { const target = root.querySelector(`[data-collab-key="${CSS.escape(entry.key || "")}"]`); return target ? rangeAt(target, entry.cursor).getBoundingClientRect().top : null; } const rect = root.getBoundingClientRect(); return rect.top + entry.y * rect.height; };
    const scrollToPeer = (email, smooth = true) => { const entry = [...peerLoc.values()].find((item) => item.email === email); const top = peerTop(entry); if (top == null) return false; const delta = top - innerHeight * 0.42; if (Math.abs(delta) > 24) { followAt = performance.now(); window.scrollBy({ top: delta, behavior: smooth ? "smooth" : "auto" }); } const marker = overlays.current.get(entry.userId) || pointerOverlays.current.get(entry.userId); if (marker) { marker.classList.add("is-flash"); setTimeout(() => marker.classList.remove("is-flash"), 1400); } return true; };
    const maybeFollow = (email) => { if (following && following === email && performance.now() - followAt > 350) scrollToPeer(email); };
    const onFollowRequest = (event) => { const { email, mode } = event.detail || {}; if (mode === "stop" || (mode === "toggle" && following === email)) { following = null; emitFollowing(); return; } if (mode === "toggle") { following = email; emitFollowing(); } scrollToPeer(email); };
    const stopFollowing = () => { if (following && performance.now() - followAt > 600) { following = null; emitFollowing(); } };
    const place = (userId, email, key, cursor, selectionStart = cursor, selectionEnd = cursor) => { peerLoc.set(userId, { userId, email, kind: "caret", key, cursor }); const target = root.querySelector(`[data-collab-key="${CSS.escape(key || "")}"]`); if (!target) return; const rect = rangeAt(target, cursor).getBoundingClientRect(), marker = ensureOverlay(userId, email); maybeFollow(email); marker.style.left = `${rect.left}px`; marker.style.top = `${rect.top}px`; marker.style.height = `${Math.max(18, rect.height)}px`; marker.hidden = false; const selection = marker.querySelector("b"); if (selectionEnd > selectionStart) { const range = document.createRange(), start = rangeAt(target, selectionStart), end = rangeAt(target, selectionEnd); range.setStart(start.startContainer, start.startOffset); range.setEnd(end.startContainer, end.startOffset); const r = range.getBoundingClientRect(); selection.hidden = false; selection.style.left = `${r.left - rect.left}px`; selection.style.top = `${r.top - rect.top}px`; selection.style.width = `${r.width}px`; selection.style.height = `${Math.max(18, r.height)}px`; } else selection.hidden = true; };
    const renderBlock = (key, restoredBy) => { const target = root.querySelector(`[data-collab-key="${CSS.escape(key || "")}"]`), html = ytextFor(key).toString(); if (!target || stripLocalMarks(target.innerHTML) === html) return; /* les repères purement locaux (paragraphe actif de l'aide à l'écriture) ne comptent pas : sinon chaque écho du serveur réécrivait le texte et faisait perdre la sélection */ const anchor = window.getSelection()?.anchorNode, active = document.activeElement === target || (!!anchor && target.contains(anchor)), offset = active ? textOffset(target, window.getSelection()) : null, previousText = active ? target.textContent : ""; target.innerHTML = html; if (active) { const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(rangeAt(target, movedOffset(previousText, target.textContent, offset))); } target.dispatchEvent(new CustomEvent("collab:remote-edit", { bubbles: true })); if (restoredBy) setRestored({ email: restoredBy, key, at: Date.now() }); };
    const lastOp = new Map();   // dernière opération reçue par bloc : le serveur écarte un texte de contrôle déjà dépassé
    const materialize = (key) => { clearTimeout(materializeTimer); materializeTimer = setTimeout(() => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "crdt-materialize", key, after: lastOp.get(key) || "", html: ytextFor(key).toString() })); }, 180); };
    const queueOperation = (update, origin) => { const message = { type: "crdt-update", operationId: operationId(), key: origin.key, update: toBase64(update), html: ytextFor(origin.key).toString(), stateVector: toBase64(Y.encodeStateVector(doc)), ...(origin.seed ? { seed: true } : {}), ...origin.offsets }; pending.current.set(message.operationId, message); savePending(); setSyncState(socket?.readyState === WebSocket.OPEN ? "saving" : "offline"); if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message)); };
    const sendOperation = (update, origin, _doc, transaction) => {
      if (initialized && origin === undoManager && transaction) {
        // annuler / rétablir : les blocs touchés sont renvoyés aux autres et redessinés ici
        const keys = [...texts.entries()].filter(([, ytext]) => transaction.changed.has(ytext)).map(([key]) => key);
        keys.forEach((key) => { queueOperation(update, { key, offsets: {} }); renderBlock(key); });
        return;
      }
      if (!initialized || !origin?.key || origin.source !== "local") return; queueOperation(update, origin);
    };
    doc.on("update", sendOperation);
    // après l'accusé de réception de mes propres frappes : le serveur peut alors les réunir avec le texte à intégrer
    const askAdopt = (key) => { if (stopped || socket?.readyState !== WebSocket.OPEN) return; if (pending.current.size) { setTimeout(() => askAdopt(key), 150); return; } adoptFrom.set(key, Y.encodeStateAsUpdate(doc)); socket.send(JSON.stringify({ type: "adopt", key })); };
    // Le changement est calculé sur l'état du moment de la demande, puis fusionné : une lettre tapée pendant l'aller-retour n'est pas perdue.
    const adoptFrom = new Map(), adopt = (key, html) => { const copy = new Y.Doc(); Y.applyUpdate(copy, adoptFrom.get(key)); adoptFrom.delete(key); const before = Y.encodeStateVector(copy), text = copy.getText(`block:${key}`); if (text.toString() !== html) { replaceText(copy, text, html); ytextFor(key); Y.applyUpdate(doc, Y.encodeStateAsUpdate(copy, before), { source: "local", key, offsets: {} }); } copy.destroy(); renderBlock(key); socket.send(JSON.stringify({ type: "adopted", key })); };
    sharedRef.current = {
      active: () => initialized && !readOnly,
      // Projet relu : un texte différent du direct est soit déjà dépassé, soit changé hors du direct. Seul le serveur peut trancher.
      check: (sections) => { if (!initialized || readOnly || socket?.readyState !== WebSocket.OPEN) return; const keys = [...texts.keys()].filter((key) => key.startsWith("body-") && typeof sections?.[key.slice(5)]?.html === "string" && sections[key.slice(5)].html !== ytextFor(key).toString()); if (keys.length) socket.send(JSON.stringify({ type: "check", keys })); },
    };
    const connect = () => {
      socket = new WebSocket(cctpLiveSocketUrl(projectId)); socketRef.current = socket;
      socket.onopen = () => { setConnected(true); setSyncState(pending.current.size || early.size ? "saving" : "saved"); };
      socket.onclose = () => { setConnected(false); setSyncState("offline"); if (!stopped && navigator.onLine) retry = setTimeout(connect, 900); };
      socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.type === "ready") { selfId = data.userId; setPeers(data.peers || []); (data.crdtUpdates || []).forEach((item) => Y.applyUpdate(doc, fromBase64(item.update), { source: "remote", key: item.key })); initialized = true; Object.entries(data.snapshot || {}).forEach(([key, html]) => { const ytext = ytextFor(key); if (!ytext.length && html) Y.applyUpdate(doc, seedUpdate(key, html), { source: "local", key, offsets: {}, seed: true }); }); early.forEach((before, key) => { const target = root.querySelector(`[data-collab-key="${CSS.escape(key)}"]`); if (target) replayEarly(key, before, target, (data.snapshot?.[key] || "") === ytextFor(key).toString() && !(data.crdtUpdates || []).some((item) => item.key === key)); }); early.clear(); if (!pending.current.size) setSyncState("saved"); Object.keys(data.snapshot || {}).forEach((key) => renderBlock(key)); pending.current.forEach((value) => socket.send(JSON.stringify(value))); if (!readOnly) (data.external || []).forEach(askAdopt); return; }
        // Texte enregistré depuis l'écran d'un lot : un seul aperçu l'intègre au journal commun, les autres le reçoivent comme une frappe.
        if (data.type === "external") { if (!readOnly && initialized) askAdopt(data.key); return; }
        if (data.type === "adopt") { adopt(data.key, data.html); return; }
        if (data.type === "crdt-update") { const ownEcho = pending.current.has(data.operationId), ytext = ytextFor(data.key), had = ytext.toString(); if (data.streamId) lastOp.set(data.key, data.streamId); Y.applyUpdate(doc, fromBase64(data.update), { source: "remote", key: data.key }); /* L'accusé de réception de ma propre frappe ne doit jamais reconstruire le contenteditable : le DOM contient déjà la bonne version et le réécrire entre deux touches déplace le curseur. */ if (!ownEcho) { /* Les anciens CCTP peuvent avoir été initialisés par chaque navigateur avec des identifiants Yjs différents. Dans ce cas l'update seul ne sait pas supprimer le seed de l'autre onglet. La version matérialisée et validée par le serveur remet immédiatement toutes les répliques sur le même texte, sans réémettre une opération locale. */ /* Garde-fou : tant que j'ai des frappes pas encore acquittées, la version du serveur est forcément en retard sur mon écran : l'appliquer effacerait ce que je viens de taper. */ const newerLocalOps = pending.current.size > 0; if (typeof data.html === "string" && !newerLocalOps && ytext.toString() !== data.html && (data.seed ? ytext.toString() !== had : senderKnewAll(data.stateVector))) repair(data.key, data.html); renderBlock(data.key, data.restored ? data.email : null); } if (data.userId && data.userId !== selfId) { if (data.cursor != null) place(data.userId, data.email, data.key, data.cursor, data.selectionStart, data.selectionEnd); markTyping(data.userId, data.email); } if (pending.current.delete(data.operationId)) { savePending(); setSyncState(pending.current.size ? "saving" : "saved"); } else if (!data.seed) materialize(data.key); return; }
        if (data.type === "cover") { coverHandlerRef.current?.(data.changes || [], data); return; }
        if (data.type === "chat") { chatListeners.current.forEach((listener) => listener(data)); return; }
        if (data.type === "comment") { setCommentEvent({ ...data, at: Date.now() }); return; }
        if (data.type === "join") setPeers((items) => [...items.filter((item) => item.userId !== data.userId), data]);
        if (data.type === "leave") { peerLoc.delete(data.userId); typing.delete(data.userId); if (following && data.email === following) { following = null; emitFollowing(); } setPeers((items) => items.filter((item) => item.userId !== data.userId)); overlays.current.get(data.userId)?.remove(); overlays.current.delete(data.userId); pointerOverlays.current.get(data.userId)?.remove(); pointerOverlays.current.delete(data.userId); }
        if (data.type === "cursor") place(data.userId, data.email, data.key, data.cursor, data.selectionStart, data.selectionEnd);
        if (data.type === "pointer") placePointer(data.userId, data.email, data.x, data.y, data.key, data.gone);
        if (data.type === "edit") { const ytext = ytextFor(data.key); replaceText(doc, ytext, data.html, { source: "remote", key: data.key }); renderBlock(data.key, data.restored ? data.email : null); }
      };
    };
    const goOffline = () => { clearTimeout(retry); setConnected(false); setSyncState("offline"); socket?.close(); };
    const goOnline = () => { if (!stopped && socket?.readyState !== WebSocket.OPEN && socket?.readyState !== WebSocket.CONNECTING) connect(); };
    const sendCursor = (event) => { const target = event.target.closest?.("[data-collab-key]"); if (!target || socket?.readyState !== WebSocket.OPEN) return; socket.send(JSON.stringify({ type: "cursor", key: target.dataset.collabKey, ...selectionOffsets(target, window.getSelection()) })); };
    let pointerFrame = 0, latestPointer = null;
    const sendPointer = (event) => { latestPointer = { x: event.clientX / Math.max(1, innerWidth), y: event.clientY / Math.max(1, innerHeight), key: event.target.closest?.("[data-collab-key]")?.dataset.collabKey || "" }; if (pointerFrame || socket?.readyState !== WebSocket.OPEN) return; pointerFrame = requestAnimationFrame(() => { pointerFrame = 0; if (latestPointer && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "pointer", ...latestPointer })); }); };
    const sendPointerGone = () => { if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "pointer", x: 0, y: 0, gone: true })); };
    const sendEdit = (event) => { const target = event.target.closest?.("[data-collab-key]"); if (readOnly || !target) return; if (!initialized) { if (!early.has(target.dataset.collabKey)) early.set(target.dataset.collabKey, opened.get(target.dataset.collabKey) || ""); setSyncState("saving"); return; } const before = pending.current.size, key = target.dataset.collabKey; LOCAL.key = key; LOCAL.offsets = selectionOffsets(target, window.getSelection()); const origin = LOCAL; replaceText(doc, ytextFor(key), stripLocalMarks(target.innerHTML), origin); /* Certains navigateurs coupent le WebSocket avant de distribuer l'événement offline. On garantit alors une opération autonome dans la file locale. */ if (socket?.readyState !== WebSocket.OPEN && pending.current.size === before) queueOperation(Y.encodeStateAsUpdate(doc), origin); };
    const onUndoKey = (event) => { const sharedBlock = event.target?.closest?.("[data-collab-key]"); if (!(event.ctrlKey || event.metaKey) || event.altKey || !sharedBlock || !root.contains(sharedBlock)) return; const key = event.key.toLowerCase(); if (key === "z" && !event.shiftKey) { event.preventDefault(); undoManager.undo(); } else if (key === "y" || (key === "z" && event.shiftKey)) { event.preventDefault(); undoManager.redo(); } };
    // Les zones de texte de la page de garde n'utilisent pas Yjs : leur historique natif doit rester intact.
    const onBeforeInput = (event) => { const block = event.target?.closest?.("[data-collab-key]"); if (!block) return; if (!initialized && !readOnly && !early.has(block.dataset.collabKey)) early.set(block.dataset.collabKey, stripLocalMarks(block.innerHTML)); if (event.inputType === "historyUndo") { event.preventDefault(); undoManager.undo(); } else if (event.inputType === "historyRedo") { event.preventDefault(); undoManager.redo(); } };
    root.addEventListener("keydown", onUndoKey, true); root.addEventListener("beforeinput", onBeforeInput, true); root.addEventListener("input", sendEdit); root.addEventListener("keyup", sendCursor); root.addEventListener("mouseup", sendCursor); root.addEventListener("focusin", sendCursor); window.addEventListener("collab:follow", onFollowRequest); window.addEventListener("wheel", stopFollowing, { passive: true }); window.addEventListener("touchmove", stopFollowing, { passive: true }); window.addEventListener("pointermove", sendPointer, { passive: true }); document.documentElement.addEventListener("mouseleave", sendPointerGone); window.addEventListener("scroll", layoutAllPointers, true); window.addEventListener("resize", layoutAllPointers); window.addEventListener("offline", goOffline); window.addEventListener("online", goOnline); connect();
    return () => { sharedRef.current = null; stopped = true; initialized = false; clearTimeout(retry); clearTimeout(materializeTimer); cancelAnimationFrame(pointerFrame); doc.off("update", sendOperation); doc.destroy(); socket?.close(); root.removeEventListener("keydown", onUndoKey, true); root.removeEventListener("beforeinput", onBeforeInput, true); undoManager.destroy(); undoRef.current = null; root.removeEventListener("input", sendEdit); root.removeEventListener("keyup", sendCursor); root.removeEventListener("mouseup", sendCursor); root.removeEventListener("focusin", sendCursor); window.removeEventListener("collab:follow", onFollowRequest); window.removeEventListener("wheel", stopFollowing); window.removeEventListener("touchmove", stopFollowing); typing.forEach((item) => clearTimeout(item.timer)); window.removeEventListener("pointermove", sendPointer); document.documentElement.removeEventListener("mouseleave", sendPointerGone); window.removeEventListener("scroll", layoutAllPointers, true); window.removeEventListener("resize", layoutAllPointers); pointerOverlays.current.forEach((marker) => { clearTimeout(marker._idle); marker.remove(); }); pointerOverlays.current.clear(); window.removeEventListener("offline", goOffline); window.removeEventListener("online", goOnline); overlays.current.forEach((marker) => marker.remove()); overlays.current.clear(); pointerOverlays.current.forEach((marker) => marker.remove()); pointerOverlays.current.clear(); };
  }, [projectId, readOnly, rootRef]);
  const resolveConflict = () => setConflict(null);
  return { isShared: () => Boolean(sharedRef.current?.active()), checkSections: (sections) => sharedRef.current?.check(sections), subscribeChat: (listener) => { chatListeners.current.add(listener); return () => chatListeners.current.delete(listener); }, sendCover: (changes, batch = "") => { const socket = socketRef.current; if (socket?.readyState === WebSocket.OPEN && changes.length) { socket.send(JSON.stringify({ type: "cover", changes, batch })); return true; } return false; }, setCoverHandler: (handler) => { coverHandlerRef.current = handler; }, undo: () => undoRef.current?.undo(), redo: () => undoRef.current?.redo(), connected, syncState, pendingCount: pending.current.size, peers, conflict, resolveConflict, restored, commentEvent };
}
