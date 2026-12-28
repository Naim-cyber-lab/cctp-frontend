import { useCallback, useEffect, useRef, useState } from "react";
import { stagePriceImport, listReferenceCctps, retryReferenceCctp, uploadReferenceCctp } from "../api/client";

const READABLE = /\.(pdf|docx)$/i, PRICES = /\.(xlsx|xlsm|csv)$/i;
const LEFT = new Set(["sending", "processing"]);

/** Fichiers déposés, dossiers compris (parcourus en entier). À appeler pendant l'événement : le navigateur vide ensuite la liste. */
export async function droppedFiles(transfer) {
  const entries = [...(transfer.items || [])].map((item) => item.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((entry) => entry.isDirectory)) return [...transfer.files];
  const out = [];
  const walk = async (entry) => {
    if (entry.isFile) { out.push(await new Promise((done, fail) => entry.file(done, fail))); return; }
    const reader = entry.createReader();
    for (;;) { const part = await new Promise((done, fail) => reader.readEntries(done, fail)); if (!part.length) break; for (const one of part) await walk(one); }
  };
  for (const entry of entries) await walk(entry).catch(() => {});
  return Object.assign(out, { folder: true });
}

/** Import en masse des anciens documents : envoi un par un, lecture sur le serveur (elle continue si la page est fermée), suivi unique, relance des seuls échecs.
 *  `onReady` : au moins un document vient d'être lu ; `onSettled` : tout le lot est terminé, avec { done, prices, known, failed }. */
export function useReferenceImport({ onReady, onSettled } = {}) {
  const [rows, setRows] = useState([]);
  const alive = useRef(true), calls = useRef({}), batch = useRef(false), current = useRef([]);
  calls.current = { onReady, onSettled };
  const change = useCallback((next) => { current.current = typeof next === "function" ? next(current.current) : next; if (alive.current) setRows(current.current); }, []);
  const patch = useCallback((key, values) => change((list) => list.map((row) => (row.key === key ? { ...row, ...values } : row))), [change]);
  const sync = useCallback((items) => {
    let ready = false;
    change((list) => list.map((row) => {
      const item = row.id && items.find((one) => one.id === row.id);
      if (!item || row.status !== "processing" || item.status === "processing") return row;
      if (item.status === "ready") ready = true;
      return { ...row, status: item.status, error: item.error };
    }));
    return ready;
  }, [change]);
  useEffect(() => {   // une lecture lancée avant de fermer la page est retrouvée
    alive.current = true;
    listReferenceCctps().then((items) => change((list) => {
      const found = items.filter((item) => item.mine !== false && ["processing", "failed"].includes(item.status) && !list.some((row) => row.id === item.id)).map((item) => ({ key: item.id, id: item.id, name: item.filename, status: item.status, error: item.error }));
      if (found.some((row) => row.status === "processing")) batch.current = true;
      return [...found, ...list];
    }), () => {});
    return () => { alive.current = false; };
  }, [change]);
  const busy = rows.some((row) => LEFT.has(row.status)), reading = rows.some((row) => row.status === "processing");
  useEffect(() => {
    if (!reading) return undefined;
    let live = true, timer;
    const poll = async () => {
      try { const items = await listReferenceCctps(); if (live && sync(items)) calls.current.onReady?.(); } catch { /* réseau coupé : on réessaie */ }
      if (live) timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 900);
    return () => { live = false; clearTimeout(timer); };
  }, [reading, sync]);
  useEffect(() => {
    if (busy || !batch.current) return;
    batch.current = false;
    const of = (status) => rows.filter((row) => row.fresh !== false && row.status === status);
    calls.current.onSettled?.({ done: of("ready").length, prices: of("prices"), known: of("known").length, failed: [...of("failed"), ...of("refused")] });
  }, [busy, rows]);
  const add = useCallback(async (selected) => {
    const files = [...(selected || [])].filter((file) => !/^[.~]/.test(file.name));
    const folder = Boolean(selected?.folder) || files.some((file) => file.webkitRelativePath);
    const wanted = folder ? files.filter((file) => READABLE.test(file.name) || PRICES.test(file.name)) : files;   // dans un dossier, les photos et les plans sont simplement laissés de côté
    if (!wanted.length) return folder ? "Ce dossier ne contient aucun PDF, Word (.docx) ou Excel." : "";
    const fresh = wanted.map((file) => ({ key: crypto.randomUUID(), name: file.name, status: "sending" }));
    batch.current = true;
    change((list) => [...fresh, ...list.filter((row) => LEFT.has(row.status) || row.status === "failed").map((row) => ({ ...row, fresh: LEFT.has(row.status) }))]);
    for (const [i, file] of wanted.entries()) {
      const { key } = fresh[i];
      try {
        if (PRICES.test(file.name)) { const result = await stagePriceImport(file); patch(key, { status: result.toCheck ? "prices" : "known", count: result.toCheck }); continue; }
        if (!READABLE.test(file.name)) throw new Error("ce n’est ni un PDF ni un Word (.docx).");
        const item = await uploadReferenceCctp(file, { background: true });
        patch(key, { id: item.id, status: item.duplicate && item.status === "ready" ? "known" : item.status, error: item.error });
        if (item.status === "ready") calls.current.onReady?.();
      } catch (reason) { patch(key, { status: "refused", error: reason.message }); }
    }
    return "";
  }, [change, patch]);
  const retry = useCallback(async (row) => {
    batch.current = true;
    patch(row.key, { status: "processing", error: null, fresh: true });
    try { await retryReferenceCctp(row.id); } catch (reason) { patch(row.key, { status: "failed", error: reason.message }); }
  }, [patch]);
  const clear = useCallback(() => change((list) => list.filter((row) => LEFT.has(row.status) || row.status === "failed")), [change]);
  return { rows, busy, add, retry, clear };
}
