import { useCallback, useEffect, useRef, useState } from "react";
import { layoutWith } from "../utils/dpgfGrid";
import { getDevis, getPriceReferences, getPriceSuggestions, saveDevis, setDpgfRuleOverride, validateDevisPrices } from "../api/client";

const joined = (a, b) => (a && b ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((name) => [name, { ...a[name], ...b[name] }])) : a || b || null);
const toNumber = (value) => (value === "" || value === null || value === undefined ? null : Number(String(value).replace(",", ".")));
const quantityOf = (row) => (row.quantity && typeof row.quantity === "object" ? row.quantity.value ?? null : row.quantity ?? null);   // quantité vide : rien, jamais « NaN »
const amountOf = (quantity, price) => (quantity === null || quantity === undefined || price === null || price === undefined ? null : Math.round(quantity * price * 100) / 100);

/** État du Devis d'un CCTP : lignes générées par le moteur (lot Plâtrerie), lignes libres de chaque lot, politique agence. Les saisies sont
 *  enregistrées automatiquement, regroupées ; elles ne modifient jamais les réponses du CCTP. */
export function useDevis(cctpId) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [suggestions, setSuggestions] = useState({});
  const [summaries, setSummaries] = useState({});
  const [references, setReferences] = useState({});
  const [saving, setSaving] = useState(false);
  const empty = () => ({ lines: {}, acknowledge: new Set(), manual: null, policy: null, customItems: null, layout: null });   // manual : { upsert, remove, order }
  const pending = useRef(null); if (!pending.current) pending.current = empty();
  const latest = useRef(null), running = useRef(Promise.resolve()), [savedAt, setSavedAt] = useState(0);
  // toujours la dernière valeur, même entre deux affichages : plusieurs saisies de suite ne s'écrasent pas
  const update = useCallback((change) => { const next = typeof change === "function" ? change(latest.current) : change; latest.current = next; setData(next); }, []);
  const waiting = () => { const batch = pending.current; return Boolean(Object.keys(batch.lines).length || batch.acknowledge.size || batch.manual || batch.policy || batch.customItems || batch.layout); };
  const priceOrigins = useRef({}); // d'où vient le prix posé sur un élément : bibliothèque importée, marché attribué ; sinon saisi à la main
  const timer = useRef(null);

  const load = useCallback(() => (!cctpId ? Promise.resolve() : getDevis(cctpId)).then((next) => { if (next) { update(next); setError(""); } }).catch((reason) => setError(reason.message || "Le Devis n'a pas pu être chargé.")), [cctpId, update]);
  // relire ce qui est enregistré, sans effacer ce qui vient d’être saisi et n’est pas encore parti
  const reload = useCallback(async () => { if (!cctpId) return; try { const next = await getDevis(cctpId); if (!waiting()) update(next); setError(""); } catch (reason) { setError(reason.message || "Le Devis n'a pas pu être chargé."); } }, [cctpId, update]);
  const leave = useRef(null);
  useEffect(() => { update(null); load(); return () => { clearTimeout(timer.current); leave.current?.(); }; }, [load, update]);   // quitter la page n'oublie pas la dernière saisie
  // mémoire de prix de l'agence : propositions sourcées, jamais appliquées sans clic
  useEffect(() => { setReferences({}); if (cctpId) getPriceReferences(cctpId).then((result) => setReferences(result.references || {})).catch(() => {}); }, [cctpId]);
  const refreshSuggestions = useCallback(() => { if (cctpId) getPriceSuggestions(cctpId).then((result) => { setSuggestions(result.suggestions || {}); setSummaries(result.summaries || {}); }).catch(() => {}); }, [cctpId]);
  useEffect(() => { setSuggestions({}); setSummaries({}); refreshSuggestions(); }, [cctpId, refreshSuggestions]);

  const flush = useCallback(() => {
    const send = async () => {
      if (!waiting() || !cctpId) return;
      const batch = pending.current; pending.current = empty();
      setSaving(true);
      try {
        const payload = { lines: batch.lines, acknowledge: [...batch.acknowledge] };
        if (batch.manual) payload.manualPatch = { upsert: batch.manual.upsert, remove: [...batch.manual.remove], ...(batch.manual.order ? { order: batch.manual.order } : {}) };
        if (batch.policy) payload.policy = batch.policy;
        if (batch.customItems) payload.customItems = batch.customItems;
        if (batch.layout) payload.layout = batch.layout;
        const next = await saveDevis(cctpId, payload);
        // ce qui a été saisi pendant l'envoi reste à l'écran : la réponse décrit un état plus ancien
        update((current) => {
          if (!current || current.cctpId !== next.cctpId) return current;
          const busy = pending.current, mine = new Map(current.lines.map((line) => [line.stableKey, line]));
          return { ...current, ...next, lines: next.lines.map((line) => (busy.lines[line.stableKey] && mine.get(line.stableKey)) || line), manualLines: busy.manual ? current.manualLines : next.manualLines, layout: busy.layout ? current.layout : next.layout };
        });
        setError(""); setSavedAt(Date.now());
      } catch (reason) {
        if (reason?.status >= 400 && reason.status < 500) { await load(); setError(reason.message || "Enregistrement impossible."); return; }   // refusé (droits, gel) : on réaffiche ce qui est vraiment enregistré
        const late = pending.current, manual = batch.manual && late.manual ? { upsert: { ...batch.manual.upsert }, remove: new Set([...batch.manual.remove, ...late.manual.remove]), order: late.manual.order || batch.manual.order } : late.manual || batch.manual;
        if (batch.manual && late.manual) for (const [id, change] of Object.entries(late.manual.upsert)) manual.upsert[id] = { ...manual.upsert[id], ...change };
        const lines = { ...batch.lines }; for (const [key, change] of Object.entries(late.lines)) lines[key] = { ...lines[key], ...change };
        pending.current = { lines, acknowledge: new Set([...batch.acknowledge, ...late.acknowledge]), manual, policy: late.policy || batch.policy ? { ...batch.policy, ...late.policy } : null, customItems: late.customItems || batch.customItems, layout: joined(batch.layout, late.layout) };
        setError("La connexion a échoué : vos saisies sont gardées et seront renvoyées."); clearTimeout(timer.current); timer.current = setTimeout(() => leave.current?.(), 5000);
      } finally { setSaving(false); }
    };
    running.current = running.current.then(send, send);   // un seul envoi à la fois, dans l'ordre
    return running.current;
  }, [cctpId, load, update]);
  leave.current = () => { if (waiting()) flush(); };
  // avant une action du serveur sur la même DPGF : la dernière saisie est d'abord enregistrée
  const settle = useCallback(() => { clearTimeout(timer.current); return flush(); }, [flush]);
  const schedule = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(flush, 700); }, [flush]);

  const patchLine = useCallback((line, change) => {
    const key = line.stableKey;
    if ("unitPrice" in change) { if (change._origin) priceOrigins.current[key] = change._origin; else delete priceOrigins.current[key]; }
    update((current) => ({
      ...current,
      lines: current.lines.map((item) => {
        if (item.stableKey !== key) return item;
        const quantity = "quantity" in change ? { ...item.quantity, value: toNumber(change.quantity), unit: item.quantity?.unit || item.unit, source: "MANUAL" } : item.quantity;
        const unitPrice = "unitPrice" in change ? toNumber(change.unitPrice) : item.unitPrice;
        const unit = change.resetUnit ? item.ruleUnit : change.unit || item.unit;
        const unitSource = change.resetUnit ? "RULE" : change.unit ? "MANUAL" : item.unitSource;
        const noQuantity = quantity?.value === null || quantity?.value === undefined;
        const noPrice = unitPrice === null || unitPrice === undefined;
        const status = item.status === "TECHNIQUE_MODIFIE" && (!("unitPrice" in change) || change._keepCheck) ? item.status : noQuantity ? "A_COMPLETER" : noPrice ? "PRET" : "COMPLET";
        const priceSource = "unitPrice" in change ? (noPrice ? (item.standardPrice !== null && item.standardPrice !== undefined ? "STANDARD" : "NONE") : "CUSTOM") : item.priceSource;
        const shown = "unitPrice" in change && noPrice && item.standardPrice !== null && item.standardPrice !== undefined ? item.standardPrice : unitPrice;
        const infoSource = "unitPrice" in change ? (noPrice ? (shown !== null && shown !== undefined ? "AGENCY_STANDARD" : "NONE") : "MANUAL") : item.unitPriceInfo?.source;
        return { ...item, quantity: quantity && { ...quantity, source: noQuantity ? "NONE" : "MANUAL" }, unitPrice: shown, unitPriceInfo: { value: shown, source: infoSource }, unit, unitSource, status, priceSource, amount: amountOf(quantity?.value, shown), ...("unitPrice" in change ? { priceProvenance: change._provenance || null } : {}) };
      }),
    }));
    const entry = (pending.current.lines[key] ||= {});
    if ("quantity" in change) entry.quantity = { value: toNumber(change.quantity), unit: line.quantity?.unit || line.unit, source: "MANUAL" };
    if ("unitPrice" in change) { entry.unitPrice = toNumber(change.unitPrice); entry.provenance = change._provenance || null; if (change._keepCheck) entry.keepCheck = true; else delete entry.keepCheck; }
    if (change.unit) { entry.unit = change.unit; entry.unitSource = "MANUAL"; }
    if (change.resetUnit) entry.resetUnit = true;
    schedule();
  }, [schedule]);

  // « Utiliser N € » : le prix retenu devient la proposition ; le serveur recalcule la proposition (jamais crue sur parole) et conserve proposé + références
  const acceptPrice = useCallback((line) => {
    const proposed = line.priceProposal?.proposedUnitPriceHT;
    if (proposed === null || proposed === undefined) return;
    patchLine(line, { unitPrice: proposed });
    (pending.current.lines[line.stableKey] ||= {}).priceAction = "ACCEPT";
  }, [patchLine]);

  // « Ne pas utiliser » : la proposition est écartée (journalisée), le PU retenu n'est pas touché
  const declinePrice = useCallback((line) => { (pending.current.lines[line.stableKey] ||= {}).priceAction = "REJECT"; schedule(); }, [schedule]);
  // « Utiliser ce prix » sur un standard régional publié (recalculé côté serveur)
  const acceptStandard = useCallback((line) => {
    const proposed = line.priceResolution?.unitPriceHT;
    if (proposed === null || proposed === undefined) return;
    patchLine(line, { unitPrice: proposed });
    const entry = (pending.current.lines[line.stableKey] ||= {});
    delete entry.unitPrice; entry.priceAction = "ACCEPT_STANDARD";
  }, [patchLine]);

  // « Utiliser la référence agence » (recalculée côté serveur par le résolveur partagé)
  const acceptAgency = useCallback((line) => {
    const proposed = line.priceResolution?.unitPriceHT;
    if (proposed === null || proposed === undefined) return;
    patchLine(line, { unitPrice: proposed });
    const entry = (pending.current.lines[line.stableKey] ||= {});
    delete entry.unitPrice; entry.priceAction = "ACCEPT_AGENCY";
  }, [patchLine]);
  // DPGF_VALIDATED : les lignes complètes alimentent l'historique de prix
  const validatePrices = useCallback(async (keys) => {
    try { await flush(); const result = await validateDevisPrices(cctpId, keys); update((current) => ({ ...current, validation: result.validation })); return result.validation; } catch (reason) { setError(reason.message || "Validation impossible."); return null; }
  }, [flush, cctpId]);

  const acknowledge = useCallback((line) => {
    pending.current.acknowledge.add(line.stableKey);
    update((current) => ({ ...current, lines: current.lines.map((item) => (item.stableKey === line.stableKey ? { ...item, status: item.quantity?.value === null || item.quantity?.value === undefined ? "A_COMPLETER" : "COMPLET" } : item)) }));
    schedule();
  }, [schedule]);

  const setPolicy = useCallback((key, value) => {
    update((current) => ({ ...current, policy: { ...current.policy, [key]: value } }));
    pending.current.policy = { ...(pending.current.policy || {}), [key]: value };
    schedule();
  }, [schedule]);

  // lignes libres (tous lots confondus, chacune rattachée à son lot) : seules les différences partent au serveur, le travail d'un collègue n'est pas écrasé
  const sent = (row) => ({ lotId: row.lotId || "LIBRE", designation: row.designation, description: row.shortDescription ?? row.description ?? "", unit: row.unit, quantity: { value: toNumber(quantityOf(row)), unit: row.unit, source: "MANUAL" }, unitPrice: toNumber(row.unitPrice), policyId: row.policyId || "", itemKey: row.itemKey || "", sourceDocumentId: row.sourceDocumentId || "", sourceRow: row.sourceRow, sourceSheet: row.sourceSheet || "", sourceCell: row.sourceCell || "", externalCode: row.externalCode || "", priceProvenance: row.priceProvenance || null });
  const writeManual = useCallback((change) => {
    const before = latest.current?.manualLines || [], list = typeof change === "function" ? change(before) : change;
    const batch = (pending.current.manual ||= { upsert: {}, remove: new Set(), order: null }), old = new Map(before.map((row) => [row.id, row])), ids = new Set(list.map((row) => row.id));
    for (const row of list) {
      const now = sent(row), was = old.get(row.id) && sent(old.get(row.id));
      if (!was) { batch.remove.delete(row.id); batch.upsert[row.id] = { ...now, isNew: true }; continue; }
      const fields = Object.keys(now).filter((key) => JSON.stringify(now[key]) !== JSON.stringify(was[key]));
      if (fields.length) batch.upsert[row.id] = { ...batch.upsert[row.id], ...Object.fromEntries(fields.map((key) => [key, now[key]])), ...(fields.includes("unitPrice") ? { priceProvenance: now.priceProvenance } : {}) };
    }
    for (const row of before) if (!ids.has(row.id)) { delete batch.upsert[row.id]; batch.remove.add(row.id); }
    const kept = list.filter((row) => old.has(row.id)).map((row) => row.id), was = before.filter((row) => ids.has(row.id)).map((row) => row.id);
    if (kept.join() !== was.join() || list.some((row, index) => !old.has(row.id) && index < list.length - 1)) batch.order = list.map((row) => row.id); else if (batch.order) batch.order = list.map((row) => row.id);
    update((current) => ({ ...current, manualLines: list.map((row) => (old.get(row.id) === row ? row : { ...row, stableKey: row.id, quantity: { ...(typeof row.quantity === "object" ? row.quantity : {}), value: toNumber(quantityOf(row)) }, unitPrice: toNumber(row.unitPrice), amount: amountOf(toNumber(quantityOf(row)), toNumber(row.unitPrice)), status: "MANUEL" })) }));
    schedule();
  }, [schedule, update]);
  // rangement choisi dans le tableur : seules les parties changées partent, le rangement d’un collègue ailleurs est gardé
  const writeLayout = useCallback((patch) => { pending.current.layout = joined(pending.current.layout, patch); update((current) => ({ ...current, layout: layoutWith(current.layout, patch) })); schedule(); }, [schedule, update]);
  const addManual = useCallback((lotId) => writeManual((rows) => [...rows, { id: crypto.randomUUID(), lotId, designation: "", shortDescription: "", unit: "u", quantity: { value: null }, unitPrice: null }]), [writeManual]);
  // FEAS-MODULES-USE-001 : reprend un point de la faisabilité comme ligne libre à chiffrer (sans quantité ni prix : le MOE les renseigne)
  const addFeasibilityLine = useCallback((item) => writeManual((rows_) => [...rows_, { id: crypto.randomUUID(), lotId: latest.current?.commercialLot?.id || "06", designation: item.label, shortDescription: item.summary || "Point de la faisabilité à chiffrer", unit: "u", quantity: { value: null }, unitPrice: null }]), [writeManual]);
  const updateManual = useCallback((id, change) => writeManual((rows) => rows.map((row) => (row.id === id ? { ...row, ...change, ...("unitPrice" in change && !("priceProvenance" in change) ? { priceProvenance: null } : {}) } : row))), [writeManual]);   // prix corrigé à la main : il n'est plus celui de la référence
  // ligne générée par le CCTP : « retirer du DPGF » = exclusion manuelle explicite (jamais confondue avec un retrait automatique), restaurable
  const setExcluded = useCallback((key, excluded) => {
    for (const one of [].concat(key)) (pending.current.lines[one] ||= {}).exclude = excluded;
    if (excluded) { const gone = new Set([].concat(key)); update((current) => ({ ...current, lines: current.lines.filter((line) => !gone.has(line.stableKey)) })); }   // la ligne quitte l'écran tout de suite
    clearTimeout(timer.current); return flush();
  }, [flush, update]);
  const removeManual = useCallback((id) => writeManual((rows) => rows.filter((row) => ![].concat(id).includes(row.id))), [writeManual]);
  // « Ajouter depuis la bibliothèque » : crée une ligne libre depuis un poste du catalogue (et, au choix, le prix d'une référence d'agence)
  const addFromLibrary = useCallback((lotId, item, reference) => {
    writeManual((rows_) => [...rows_, { id: crypto.randomUUID(), lotId, designation: item.label, shortDescription: reference ? `${reference.provenance || "Référence agence"}${reference.note ? ` — ${reference.note}` : ""}` : "", unit: item.unit || "u",
    quantity: { value: null }, unitPrice: reference ? reference.unit_price_eur : null, itemKey: item.itemKey || "", origin: "LIBRARY" }]);
    // une vraie ligne DPGF canonique : écrite tout de suite côté serveur (pas d'attente de la saisie différée), qui synchronise aussi le Planning
    clearTimeout(timer.current); flush();
  }, [writeManual, flush]);

  // ECO-ADD : une ou plusieurs prestations choisies dans la fenêtre commune, écrites tout de suite
  const addPrestations = useCallback((lotId, rows) => {
    const added = rows.map((row) => ({ id: crypto.randomUUID(), lotId, designation: row.label, shortDescription: "", unit: row.unit || "u", quantity: { value: row.quantity }, unitPrice: row.price, itemKey: (row.itemKey || "").slice(0, 60), origin: row.itemKey ? "LIBRARY" : "MANUAL", priceProvenance: row.provenance }));
    writeManual((rows_) => [...rows_, ...added]);
    clearTimeout(timer.current); flush();
    return added.map((row) => row.id);
  }, [writeManual, flush]);

  // éléments que l'agence veut chiffrer à part : « ajouter » crée aussi l'élément libre correspondant dans le lot ; « compris » ou « retirer » le retire
  const saveCustomItems = useCallback((items, manualLines) => {
    update((current) => ({ ...current, customItems: items }));
    pending.current.customItems = items;
    if (manualLines) writeManual(manualLines); else schedule();
  }, [schedule, writeManual]);

  // adopter explicitement les règles de chiffrage actuelles de l'agence (jamais rétroactif sinon)
  const setRuleOverride = useCallback(async (ruleKey, skip) => {
    try { await flush(); const next = await setDpgfRuleOverride(cctpId, ruleKey, skip); update(next); } catch (reason) { setError(reason.message || "Modification impossible."); }
  }, [cctpId, flush]);
  const syncAgencyRules = useCallback(async () => {
    try { await flush(); const next = await saveDevis(cctpId, { syncAgencyPolicy: true }); update(next); } catch (reason) { setError(reason.message || "Mise à jour impossible."); }
  }, [flush, cctpId]);

  return { cctpId, data, error, saving, savedAt, latest, writeManual, writeLayout, suggestions, summaries, refreshSuggestions, syncAgencyRules, setRuleOverride, references, reload, settle, patchLine, acceptPrice, declinePrice, acceptStandard, acceptAgency, addFromLibrary, addPrestations, validatePrices, acknowledge, setPolicy, addManual, addFeasibilityLine, updateManual, removeManual, setExcluded, saveCustomItems };
}
