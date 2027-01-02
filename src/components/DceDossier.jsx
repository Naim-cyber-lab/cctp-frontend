import { useCallback, useEffect, useRef, useState } from "react";
import { Archive, Check, CircleAlert, CircleCheck, CircleDashed, CircleMinus, Eye, FileUp, LoaderCircle, Pencil, Plus, ShieldCheck, Trash2, TriangleAlert, X } from "lucide-react";
import { apiFetch } from "../api/client";
import { downloadDocument, openDocument } from "../utils/openDocument";
import "../dce-dossier.css";

const STATUS = { READY: ["Disponible", CircleCheck], TODO: ["À compléter", CircleAlert], MISSING: ["Non ajouté", CircleDashed], NA: ["Sans objet", CircleMinus] };
const TYPES = [["CCAP", "CCAP"], ["AE", "Acte d’engagement"], ["MEMOIRE", "Cadre de mémoire technique"], ["ADMIN", "Autre pièce administrative"], ["PLANS", "Plans architecturaux"], ["ANNEXES", "Diagnostics et annexes"]];
const LEVELS = { BLOCKING: ["Bloquant", CircleAlert], IMPORTANT: ["À confirmer", TriangleAlert], WARNING: ["À vérifier", TriangleAlert], OK: ["En ordre", Check] };
const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round((bytes || 0) / 1024))} Ko`);
const s = (n) => (n > 1 ? "s" : "");
const TypeSelect = ({ value, onChange, ...rest }) => <select value={value} onChange={(e) => onChange(e.target.value)} {...rest}>{TYPES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>;

/** Lots destinataires : tous, ou ceux qui sont cochés. Une entreprise ne voit que les pièces de ses lots. */
function LotChoice({ lots, value, onChange }) {
  if (lots.length < 2) return null;
  const chosen = value.length ? value : lots.map((l) => l.lotId);
  const toggle = (id) => { const next = chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]; if (next.length) onChange(next.length === lots.length ? [] : next); };
  return <fieldset className="dce-lots" data-dce-lots><legend>Destinée aux lots</legend>{lots.map((l) => <label key={l.lotId}><input type="checkbox" checked={chosen.includes(l.lotId)} data-dce-lot={l.lotId} onChange={() => toggle(l.lotId)} /> {l.lotId} · {l.title}</label>)}</fieldset>;
}

function Dialog({ title, label, onClose, children, wide }) {
  const ref = useRef(null);
  useEffect(() => { const before = document.activeElement; ref.current?.focus(); const key = (e) => e.key === "Escape" && onClose(); document.addEventListener("keydown", key); return () => { document.removeEventListener("keydown", key); before?.focus?.(); }; }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="consult-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className={`consult-modal dce-modal ${wide ? "is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} data-dce-dialog={label}>
      <header><h3>{title}</h3><button type="button" className="icon" aria-label="Fermer" onClick={onClose}><X size={18} /></button></header>{children}</div></div>;
}

function AddPiece({ id, data, category, act, busy, onClose }) {
  const models = data.models.filter((m) => m.category !== "CONDITIONS" && (!category || m.category === category));
  const [tab, setTab] = useState(data.available.length ? "project" : "file");
  const [picked, setPicked] = useState({}), [type, setType] = useState(category || "PLANS"), [lots, setLots] = useState([]), [files, setFiles] = useState([]), [asModel, setAsModel] = useState(false), [error, setError] = useState("");
  const chosen = Object.entries(picked);
  const go = async (fn) => { setError(""); try { await act(fn); onClose(); } catch (e) { setError(e.message); } };
  const upload = () => go(async () => {
    let result;
    for (const file of files) {
      const form = new FormData(); form.append("file", file); form.append("category", type); form.append("lots", lots.join(",")); form.append("as_model", String(asModel));
      result = await apiFetch(`/consultations/${id}/dossier/upload`, { method: "POST", body: form });
    }
    return result;
  });
  return <Dialog title="Ajouter une pièce" label="add" onClose={onClose}>
    <div className="dce-tabs" role="tablist">{[["project", "Documents du projet"], ["file", "Depuis mon ordinateur"], ["model", "Modèles de l’agence"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} data-dce-tab={key} onClick={() => setTab(key)}>{label}</button>)}</div>
    {tab === "project" && <>
      <p className="consult-hint">Cochez les documents à transmettre aux entreprises. Les autres restent internes.</p>
      {!data.available.length && <p className="consult-empty">Aucun autre document dans ce projet.</p>}
      <ul className="dce-pick">{data.available.map((doc) => <li key={doc.id} data-dce-available={doc.filename}>
        <label><input type="checkbox" checked={Boolean(picked[doc.id])} onChange={(e) => { const next = { ...picked }; if (e.target.checked) next[doc.id] = category || doc.category; else delete next[doc.id]; setPicked(next); }} /><span><b>{doc.filename}</b><small>{size(doc.size)}</small>{doc.internal && <small className="dce-warn"><TriangleAlert size={13} /> Peut être un document interne</small>}</span></label>
        {picked[doc.id] && <TypeSelect aria-label={`Type de ${doc.filename}`} value={picked[doc.id]} onChange={(value) => setPicked({ ...picked, [doc.id]: value })} />}</li>)}</ul>
      {chosen.length > 0 && <LotChoice lots={data.lots} value={lots} onChange={setLots} />}
    </>}
    {tab === "file" && <div className="dce-form">
      <label>Type de pièce<TypeSelect value={type} onChange={setType} data-dce-type /></label>
      <label className="upload"><FileUp size={16} /> {files.length ? `${files.length} fichier${s(files.length)} choisi${s(files.length)}` : "Choisir des fichiers"}<input type="file" multiple hidden data-dce-file onChange={(e) => setFiles([...e.target.files])} /></label>
      {files.length > 0 && <ul className="dce-files">{files.map((f) => <li key={f.name}>{f.name} <small>{size(f.size)}</small></li>)}</ul>}
      <LotChoice lots={data.lots} value={lots} onChange={setLots} />
      <label className="dce-check"><input type="checkbox" checked={asModel} data-dce-as-model onChange={(e) => setAsModel(e.target.checked)} /> Garder aussi comme modèle de l’agence</label>
      <p className="consult-hint">25 Mo par fichier. Un modèle Word peut contenir des repères remplis par le Calepin : {"{{projet}}, {{lot}}, {{maître d’ouvrage}}, {{maître d’œuvre}}, {{adresse}}, {{date limite}}"}.</p></div>}
    {tab === "model" && <>
      {!models.length && <p className="consult-empty">Aucun modèle. Ajoutez un fichier depuis votre ordinateur et cochez « Garder aussi comme modèle de l’agence ».</p>}
      <LotChoice lots={data.lots} value={lots} onChange={setLots} />
      <ul className="dce-pick">{models.map((m) => <li key={m.id} data-dce-model={m.name}><span><b>{m.name}</b><small>{TYPES.find(([key]) => key === m.category)?.[1]} · {m.filename}</small></span>
        <span className="dce-actions"><button type="button" className="primary" disabled={busy} onClick={() => go(() => apiFetch(`/consultations/${id}/dossier/models/${m.id}/use`, { method: "POST", body: JSON.stringify({ lots }) }))}>Utiliser</button>
          <button type="button" className="icon" aria-label={`Retirer le modèle ${m.name}`} onClick={() => confirm(`Retirer le modèle « ${m.name} » de l’agence ? Les dossiers déjà préparés gardent leur copie.`) && act(async () => { await apiFetch(`/dce-models/${m.id}`, { method: "DELETE" }); return apiFetch(`/consultations/${id}/dossier`); }).catch((e) => setError(e.message))}><Trash2 size={15} /></button></span></li>)}</ul></>}
    {error && <p className="portal-error" role="alert">{error}</p>}
    <footer>{tab !== "model" && <button type="button" className="primary" data-dce-add-confirm disabled={busy || (tab === "project" ? !chosen.length : !files.length)} onClick={() => (tab === "file" ? upload() : go(() => apiFetch(`/consultations/${id}/dossier/pieces`, { method: "POST", body: JSON.stringify({ items: chosen.map(([attachmentId, kind]) => ({ attachmentId, category: kind, lots })) }) })))}>
      {busy ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} Ajouter au dossier</button>}<button type="button" onClick={onClose}>Annuler</button></footer>
  </Dialog>;
}

const VISITS = [["", "À définir"], ["NONE", "Aucune visite"], ["OPTIONAL", "Facultative"], ["REQUIRED", "Obligatoire"]];
function Conditions({ id, data, act, busy, onClose }) {
  const source = data.conditions;
  const [mode, setMode] = useState(source.mode), [v, setV] = useState(source.values), [error, setError] = useState(""), [note, setNote] = useState(""), [modelName, setModelName] = useState(null);
  const set = (key, value) => { setNote(""); setV({ ...v, [key]: value }); };
  const models = data.models.filter((m) => m.category === "CONDITIONS");
  const empty = (key) => !(Array.isArray(v[key]) ? v[key].some((x) => (typeof x === "string" ? x.trim() : x.label?.trim())) : v[key]);
  const Flag = ({ k }) => (empty(k) ? <em className="dce-flag" data-dce-undefined={k}>À définir</em> : null);
  const field = (key, label, { area, type = "text", hint, flag = true } = {}) => <label className={area ? "is-full" : ""}><span>{label}{flag && Flag({ k: key })}</span>{area ? <textarea rows={2} value={v[key] || ""} data-dce-field={key} onChange={(e) => set(key, e.target.value)} /> : <input type={type} value={v[key] || ""} data-dce-field={key} onChange={(e) => set(key, e.target.value)} />}{hint && <small>{hint}</small>}</label>;
  const body = { mode, values: { ...v, expected: (v.expected || []).filter((x) => x.trim()) } };
  const send = async (extra, text) => { setError(""); setNote(""); try { const next = await act(() => apiFetch(`/consultations/${id}/dossier/conditions`, { method: "PUT", body: JSON.stringify({ ...body, ...extra }) })); setV(next.conditions.values); setNote(text); return next; } catch (e) { setError(e.message); return null; } };
  const total = (v.criteria || []).reduce((sum, c) => sum + (Number(String(c.weight ?? "").replace(",", ".")) || 0), 0), weighted = (v.criteria || []).some((c) => c.weight !== null && c.weight !== "" && c.weight !== undefined);
  return <Dialog title={mode === "PUBLIC" ? "Règlement de la consultation" : "Conditions de consultation"} label="conditions" onClose={onClose} wide>
    <div className="dce-form is-grid">
      <label><span>Type de consultation</span><select value={mode} data-dce-mode onChange={(e) => setMode(e.target.value)}><option value="PRIVATE">Consultation privée</option><option value="PUBLIC">Marché public (règlement de la consultation)</option></select></label>
      {models.length > 0 && <label><span>Partir d’un modèle de l’agence</span><select value="" data-dce-conditions-model onChange={async (e) => { const model = e.target.value; if (!model) return; setError(""); try { const next = await act(() => apiFetch(`/consultations/${id}/dossier/models/${model}/use`, { method: "POST", body: "{}" })); setV(next.conditions.values); setMode(next.conditions.mode); setNote("Modèle appliqué. Relisez avant de valider."); } catch (x) { setError(x.message); } }}><option value="">Choisir…</option>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      {field("operation", "Opération")}{field("address", "Adresse", { flag: false })}{field("moa", "Maître d’ouvrage")}{field("moe", "Maître d’œuvre")}{field("contact", "Contact", { flag: false })}
      {field("object", "Objet de la consultation", { area: true })}
      <p className="consult-hint is-full">Les lots, la date limite, les options à chiffrer et la période du planning sont ajoutés automatiquement au document.</p>
      {field("submission", "Modalités de remise", { area: true })}
      <div className="is-full dce-list"><span>Pièces attendues de l’entreprise{Flag({ k: "expected" })}</span>{(v.expected || []).map((item, i) => <div key={i}><input type="text" value={item} aria-label={`Pièce attendue ${i + 1}`} onChange={(e) => set("expected", v.expected.map((x, j) => (j === i ? e.target.value : x)))} /><button type="button" className="icon" aria-label="Retirer" onClick={() => set("expected", v.expected.filter((_, j) => j !== i))}><Trash2 size={15} /></button></div>)}
        <button type="button" data-dce-expected-add onClick={() => set("expected", [...(v.expected || []), ""])}><Plus size={14} /> Ajouter une pièce attendue</button></div>
      <label><span>Visite du site{Flag({ k: "visitMode" })}</span><select value={v.visitMode || ""} data-dce-field="visitMode" onChange={(e) => set("visitMode", e.target.value)}>{VISITS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      {["OPTIONAL", "REQUIRED"].includes(v.visitMode) && field("visit", "Organisation de la visite", { flag: false })}
      {field("questions", "Questions des entreprises", { area: true })}{field("questionsUntil", "Dernier jour pour poser une question", { flag: false })}{field("validity", "Durée de validité des offres")}
      {field("variants", "Variantes", { area: true })}
      <div className="is-full dce-list"><span>Critères d’analyse{Flag({ k: "criteria" })}</span>{(v.criteria || []).map((item, i) => <div key={i}><input type="text" value={item.label} placeholder="Critère" aria-label={`Critère ${i + 1}`} onChange={(e) => set("criteria", v.criteria.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /><input type="number" min="0" max="100" className="is-weight" value={item.weight ?? ""} placeholder="%" aria-label={`Pondération ${i + 1} en %`} onChange={(e) => set("criteria", v.criteria.map((x, j) => (j === i ? { ...x, weight: e.target.value } : x)))} /><button type="button" className="icon" aria-label="Retirer" onClick={() => set("criteria", v.criteria.filter((_, j) => j !== i))}><Trash2 size={15} /></button></div>)}
        <button type="button" data-dce-criteria-add onClick={() => set("criteria", [...(v.criteria || []), { label: "", weight: "" }])}><Plus size={14} /> Ajouter un critère</button>{weighted && <small className={Math.abs(total - 100) > 0.01 ? "dce-warn" : ""}>Total : {total.toLocaleString("fr-FR")} %</small>}</div>
      {field("other", "Autres informations", { area: true, flag: false })}
    </div>
    {error && <p className="portal-error" role="alert">{error}</p>}{note && <p className="dce-note" role="status" data-dce-note>{note}</p>}
    {modelName !== null && <div className="dce-inline"><input type="text" autoFocus value={modelName} placeholder="Nom du modèle" aria-label="Nom du modèle" data-dce-model-name onChange={(e) => setModelName(e.target.value)} /><button type="button" disabled={!modelName.trim() || busy} data-dce-model-save onClick={async () => { if (!(await send({}, ""))) return; try { await act(() => apiFetch(`/consultations/${id}/dossier/models`, { method: "POST", body: JSON.stringify({ name: modelName }) })); setModelName(null); setNote("Modèle gardé. Les informations propres à ce projet n’y figurent pas."); } catch (e) { setError(e.message); } }}>Garder</button><button type="button" onClick={() => setModelName(null)}>Annuler</button></div>}
    <footer>
      <button type="button" className="primary" disabled={busy} data-dce-validate onClick={async () => (await send({ validate: true }, "")) && onClose()}><Check size={15} /> Valider et joindre</button>
      <button type="button" disabled={busy} data-dce-save onClick={() => send({}, "Enregistré. Le document sera joint après validation.")}>Enregistrer</button>
      <button type="button" disabled={busy} onClick={async () => (await send({}, "Enregistré.")) && openDocument(`/consultations/${id}/dossier/conditions.pdf`, "conditions.pdf").catch((e) => setError(e.message))}><Eye size={15} /> Aperçu</button>
      {modelName === null && <button type="button" data-dce-model-new onClick={() => setModelName("")}>Garder comme modèle</button>}
    </footer>
  </Dialog>;
}

function Piece({ id, piece, lots, act, onError, locked }) {
  const [edit, setEdit] = useState(null);
  const url = `/consultations/${id}/dossier/pieces/${piece.id}`, aimed = piece.lots?.length ? `Lot ${piece.lots.join(", ")}` : "";
  return <li data-dce-piece={piece.filename}>
    <button type="button" className="doc-link" data-consult-doc={piece.attachmentId || piece.id} disabled={piece.missing} onClick={() => openDocument(`${url}/file`, piece.filename).catch((e) => onError(e.message))}><Eye size={14} /> {piece.label}{piece.size ? <small> ({size(piece.size)})</small> : null}</button>
    {aimed && <small className="dce-aim">{aimed}</small>}{piece.missing && <small className="dce-warn">Supprimé du projet</small>}
    {!locked && <span className="dce-actions"><button type="button" className="icon" aria-label={`Modifier ${piece.label}`} aria-expanded={Boolean(edit)} data-dce-edit onClick={() => setEdit(edit ? null : { label: piece.label, category: piece.category, lots: piece.lots || [] })}><Pencil size={15} /></button>
      <button type="button" className="icon" aria-label={`Retirer ${piece.label} du dossier`} data-dce-remove onClick={() => act(() => apiFetch(url, { method: "DELETE" })).catch((e) => onError(e.message))}><Trash2 size={15} /></button></span>}
    {edit && <div className="dce-form is-grid dce-edit"><label>Nom dans le dossier<input type="text" value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} /></label><label>Type<TypeSelect value={edit.category} onChange={(category) => setEdit({ ...edit, category })} /></label><LotChoice lots={lots} value={edit.lots} onChange={(next) => setEdit({ ...edit, lots: next })} />
      <div className="dce-actions"><button type="button" className="primary" data-dce-edit-save onClick={() => act(() => apiFetch(url, { method: "PATCH", body: JSON.stringify(edit) })).then(() => setEdit(null)).catch((e) => onError(e.message))}>Enregistrer</button><button type="button" onClick={() => setEdit(null)}>Annuler</button></div></div>}
  </li>;
}

export function DceChecks({ checks, onTarget }) {
  const open = checks.filter((c) => c.level !== "OK"), fine = checks.filter((c) => c.level === "OK");
  return <div data-dce-checks>
    <ul className="dce-checks">{open.map((c, i) => { const [label, Icon] = LEVELS[c.level]; return <li key={i} className={`l-${c.level}`} data-dce-check={c.key} data-level={c.level}><Icon size={16} /><div><b>{c.title}</b>{c.detail && <small>{c.detail}</small>}</div><em>{label}</em>{onTarget && ["pieces", "conditions"].includes(c.target) && <button type="button" onClick={() => onTarget(c)}>Corriger</button>}</li>; })}</ul>
    {fine.length > 0 && <details className="dce-fine"><summary>{fine.length} point{s(fine.length)} en ordre</summary><ul>{fine.map((c) => <li key={c.key}><Check size={14} /> {c.title}</li>)}</ul></details>}</div>;
}

/** Charge l'état du dossier ; `act` exécute une action puis garde l'état renvoyé par le serveur. */
export function useDossier(id, version) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const load = useCallback(() => apiFetch(`/consultations/${id}/dossier`).then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load, version]);
  const act = async (fn) => { setBusy(true); try { const next = await fn(); if (next?.rows) setData(next); return next; } finally { setBusy(false); } };
  return { data, error, setError, busy, act, load };
}

/** DCE-02 : toutes les pièces du dossier, une par ligne. Rien n'est transmis sans avoir été choisi ici. */
export function DceDossier({ id, lots, canWrite = true, version, onChange }) {
  const { data, error, setError, busy, act: run } = useDossier(id, version);
  const [adding, setAdding] = useState(null), [conditions, setConditions] = useState(false), [checking, setChecking] = useState(false), [zip, setZip] = useState(false);
  const act = async (fn) => { const next = await run(fn); onChange?.(); return next; };
  if (!data) return <div className="quotes-loading">{error || <><LoaderCircle className="spin" /> Chargement du dossier…</>}</div>;
  const counted = data.rows.filter((r) => r.status !== "NA" && !r.optional), ready = counted.filter((r) => r.status === "READY").length, points = data.checks.filter((c) => ["BLOCKING", "IMPORTANT"].includes(c.level)).length;
  const open = (path, name) => openDocument(path, name).catch((e) => setError(e.message));
  const off = (key, notApplicable) => act(() => apiFetch(`/consultations/${id}/dossier/rows/${key}`, { method: "PUT", body: JSON.stringify({ notApplicable }) })).catch((e) => setError(e.message));
  return <section className="dce" data-dce-dossier>
    <header><div><h3>Constitution du DCE</h3><p>{data.project} · Indice {data.index} · <span data-dce-progress>{ready} pièce{s(ready)} sur {counted.length} prête{s(ready)}</span></p></div>
      <div className="dce-actions">{canWrite && <button type="button" data-dce-add onClick={() => setAdding({})}><Plus size={15} /> Ajouter une pièce</button>}<button type="button" className="primary" data-dce-verify aria-expanded={checking} onClick={() => setChecking(!checking)}><ShieldCheck size={15} /> Vérifier le dossier{points ? ` (${points})` : ""}</button></div></header>
    {error && <p className="portal-error" role="alert">{error}</p>}
    {checking && <DceChecks checks={data.checks} onTarget={canWrite ? (c) => (c.target === "conditions" ? setConditions(true) : document.querySelector("[data-dce-row]")?.scrollIntoView({ block: "center" })) : null} />}
    <ul className="dce-rows" data-consult-docs>{data.rows.filter((r) => !r.optional || r.pieces.length).map((row) => {
      const [label, Icon] = STATUS[row.status], file = !row.auto;
      return <li key={row.key} data-dce-row={row.key} data-status={row.status} className={`is-${row.status}`}>
        <div className="dce-row"><Icon size={18} aria-hidden="true" /><div><b>{row.label}</b>{row.detail && <small>{row.detail}</small>}</div><em className="dce-badge">{label}</em>
          {canWrite && <span className="dce-actions">
            {row.key === "CONDITIONS" && row.status !== "NA" && <button type="button" data-dce-conditions onClick={() => setConditions(true)}>{row.status === "READY" ? "Modifier" : "Compléter"}</button>}
            {file && row.status !== "NA" && <button type="button" data-dce-add-type={row.key} onClick={() => setAdding({ category: row.key })}>Ajouter</button>}
            {!["CCTP", "DPGF"].includes(row.key) && !row.pieces.length && (row.status === "NA" ? <button type="button" data-dce-restore onClick={() => off(row.key, false)}>Rétablir</button> : <button type="button" className="is-quiet" data-dce-na onClick={() => off(row.key, true)}>{row.key === "PLANNING" && row.status === "READY" ? "Ne pas joindre" : "Sans objet"}</button>)}</span>}</div>
        <ul className="dce-pieces">
          {row.key === "CONDITIONS" && ["READY", "TODO"].includes(row.status) && <li><button type="button" className="doc-link" data-consult-doc="conditions" onClick={() => open(`/consultations/${id}/dossier/conditions.pdf`, "conditions.pdf")}><Eye size={14} /> {row.label}.pdf</button>{data.conditions.toRevalidate && <small className="dce-warn">Modifié depuis la validation : à valider de nouveau</small>}</li>}
          {row.key === "CCTP" && <>{lots.map((l) => <li key={l.lotId}><button type="button" className="doc-link" data-consult-doc={`cctp-${l.lotId}`} onClick={() => open(`/consultations/${id}/dossier/cctp.pdf?lot=${l.lotId}`, `CCTP-lot-${l.lotId}.pdf`)}><Eye size={14} /> CCTP — lot {l.lotId} · {l.title}</button></li>)}
            {lots.length > 1 && <li><button type="button" className="doc-link" data-consult-doc="CCTP.pdf" onClick={() => open(`/consultations/${id}/dossier/cctp.pdf`, "CCTP.pdf")}><Eye size={14} /> CCTP.pdf (tous les lots)</button></li>}</>}
          {row.key === "DPGF" && <li><button type="button" className="doc-link" data-consult-doc="DPGF.xlsx" onClick={() => open(`/consultations/${id}/dossier/dpgf.xlsx`, "DPGF.xlsx")}><Eye size={14} /> DPGF.xlsx</button></li>}
          {row.key === "PLANNING" && row.status === "READY" && <li><button type="button" className="doc-link" data-consult-doc="Planning prévisionnel des travaux.pdf" onClick={() => open(`/consultations/${id}/dossier/planning.pdf`, "planning.pdf")}><Eye size={14} /> Planning prévisionnel des travaux.pdf</button></li>}
          {row.pieces.map((piece) => <Piece key={piece.id} id={id} piece={piece} lots={data.lots} act={act} onError={setError} locked={!canWrite} />)}</ul></li>; })}</ul>
    <footer><button type="button" disabled={zip} data-dce-zip onClick={async () => { setZip(true); setError(""); try { await downloadDocument(`/consultations/${id}/dossier-complet.zip`, "DCE.zip"); } catch (e) { setError(e.message); } finally { setZip(false); } }}>{zip ? <LoaderCircle size={15} className="spin" /> : <Archive size={15} />} Aperçu du dossier complet (.zip)</button>
      <small>{data.available.length ? `${data.available.length} document${s(data.available.length)} du projet rest${data.available.length > 1 ? "ent" : "e"} interne${s(data.available.length)}.` : ""}</small></footer>
    {adding && <AddPiece id={id} data={data} category={adding.category} act={act} busy={busy} onClose={() => setAdding(null)} />}
    {conditions && <Conditions id={id} data={data} act={act} busy={busy} onClose={() => setConditions(false)} />}
  </section>;
}

/** Dernière question avant l'envoi, seulement s'il reste des points à confirmer. */
export function ConfirmSend({ checks, busy, label, onConfirm, onClose }) {
  const points = checks.filter((c) => c.level === "IMPORTANT"), blocked = checks.filter((c) => c.level === "BLOCKING");
  return <Dialog title={blocked.length ? "Le dossier ne peut pas partir" : `${points.length} point${s(points.length)} à confirmer`} label="confirm" onClose={onClose}>
    <DceChecks checks={blocked.length ? blocked : points} />
    <footer>{!blocked.length && <button type="button" className="primary" data-dce-send-anyway disabled={busy} onClick={onConfirm}>{label}</button>}<button type="button" onClick={onClose}>Revenir au dossier</button></footer></Dialog>;
}
