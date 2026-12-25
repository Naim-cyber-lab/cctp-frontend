import { useCallback, useEffect, useState } from "react";
import { MessageCircle, Check, RotateCcw, ArrowLeft, ArrowRight } from "lucide-react";
import { getCctpPeople, listThreads, markThreadRead, openThread, readThread, replyThread, setThreadStatus, threadSummary } from "../api/client";

// COLLAB-01/02/03 : fils de discussion rattachés à un objet (module + type + identifiant stable). Un seul moteur : le panneau Discussion existant.
export const THREAD_MODULES = { PROJECT: "Discussion générale", FEASIBILITY: "Faisabilité", CCTP: "CCTP", DPGF: "DPGF", PLANNING: "Planning", CONSULTATION: "Consultation", DOCUMENTS: "Documents" };
const errorText = (error) => error?.detail?.message || error?.detail || error?.message || "Une erreur est survenue";
const dateFr = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const whenFr = (value) => {
  const date = new Date(value); if (Number.isNaN(date.getTime())) return "";
  const time = date.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return date.toDateString() === new Date().toDateString() ? `Aujourd’hui à ${time}` : `${dateFr.format(date)} à ${time}`;
};
const sameEntity =(item, thread) => item.module === thread.module && item.entityType === thread.entityType && item.entityId === thread.entityId;
const notifyChanged = () => window.dispatchEvent(new CustomEvent("calepin:threads-changed"));

/** Pastilles 💬 des objets : seuls les échanges ouverts comptent ; recharge quand un fil change. */
export function useThreadSummary(projectId) {
  const [summary, setSummary] = useState({ byEntity: {} });
  const load = useCallback(() => { if (projectId) threadSummary(projectId).then(setSummary).catch(() => {}); }, [projectId]);
  useEffect(() => { load(); window.addEventListener("calepin:threads-changed", load); return () => window.removeEventListener("calepin:threads-changed", load); }, [load]);
  return summary;
}

/** Bouton 💬 d'un objet : invisible tant qu'il n'y a rien (apparaît au survol de sa ligne), pastille permanente s'il existe un échange ouvert. Ouvre le panneau Discussion sur le fil. */
export function ThreadButton({ projectId, module, entityType, entityId, label, summary }) {
  const entry = summary?.byEntity?.[`${module}:${entityType}:${entityId}`];
  const open = entry?.open || 0;
  const hasAny = !!entry;
  const title = open ? `${open} discussion ouverte — ouvrir` : hasAny ? "Discussion résolue — rouvrir le fil" : "Ajouter un commentaire";
  return <button type="button" className={`thread-btn${hasAny ? " has-thread" : ""}`} data-thread-btn={`${module}:${entityType}:${entityId}`} data-thread-open={open} title={title} aria-label={title}
    onClick={(event) => { event.stopPropagation(); window.dispatchEvent(new CustomEvent("calepin:open-thread", { detail: { projectId, module, entityType, entityId, label } })); window.dispatchEvent(new Event("cctp:open-discussion")); }}>
    <MessageCircle size={14} />{open > 0 && <em>{entry.messages}</em>}</button>;
}

const SECTION_OF = { FEASIBILITY: "feasibility", CCTP: "cctp", DPGF: "estimate", PLANNING: "planning", CONSULTATION: "consultation", DOCUMENTS: "documents" };
/** COLLAB-04 : ouvre le module de l’objet, fait défiler jusqu’à son 💬 et le surligne quelques secondes. Le projet doit déjà être ouvert. */
export async function goToThreadObject({ module, entityType, entityId }) {
  const wait = async (find, ms = 12000) => { const end = Date.now() + ms; while (Date.now() < end) { const found = find(); if (found) return found; await new Promise((r) => setTimeout(r, 200)); } return null; };
  const section = SECTION_OF[module];
  if (section) { const nav = await wait(() => document.querySelector(`[data-project-section="${section}"]`)); nav?.click(); }
  const button = await wait(() => document.querySelector(`[data-thread-btn="${module}:${entityType}:${entityId}"]`));
  if (!button) return false;
  const target = button.closest("[data-point], tr, li, article, [data-gantt-row]") || button;
  target.scrollIntoView({ block: "center", behavior: "smooth" });
  target.setAttribute("data-thread-highlight", "");
  setTimeout(() => target.removeAttribute("data-thread-highlight"), 4000);
  return true;
}

/** Un fil : messages, réponse (le premier message crée le fil), résoudre / rouvrir. */
export function ThreadView({ target, onBack, onOpenProject, inline = false }) {   // 1073 : inline = intégré dans la carte d'un point à traiter (sans en-tête de navigation)
  const { projectId } = target;
  const [thread, setThread] = useState(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [people, setPeople] = useState([]);
  useEffect(() => { let alive = true; getCctpPeople(projectId).then((data) => { if (alive) setPeople(Array.isArray(data) ? data : data.people || []); }).catch(() => {}); return () => { alive = false; }; }, [projectId]);
  const mention = /(^|\s)@([\w.-]*)$/.exec(body);
  const suggestions = mention ? people.filter((p) => p.name.toLowerCase().startsWith(mention[2].toLowerCase())).slice(0, 5) : [];
  useEffect(() => {
    let alive = true;
    setThread(null); setError("");
    const load = async () => {
      try {
        if (target.threadId) { const data = await readThread(projectId, target.threadId); if (alive) { setThread(data); markThreadRead(projectId, data.id).then(notifyChanged).catch(() => {}); } return; }
        const known = (await listThreads(projectId)).threads.find((item) => sameEntity(item, target));
        if (!known) { if (alive) setThread({ id: null, module: target.module, entityType: target.entityType, entityId: target.entityId, label: target.label || "", status: "OPEN", messages: [] }); return; }
        const data = await readThread(projectId, known.id); if (alive) { setThread(data); markThreadRead(projectId, data.id).then(notifyChanged).catch(() => {}); }
      } catch (e) { if (alive) setError(errorText(e)); }
    };
    load();
    return () => { alive = false; };
  }, [projectId, target.threadId, target.module, target.entityType, target.entityId]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async (event) => {
    event.preventDefault(); if (!body.trim() || busy) return;
    setBusy(true); setError("");
    try {
      const next = thread?.id ? await replyThread(projectId, thread.id, body) : await openThread(projectId, { module: thread.module, entityType: thread.entityType, entityId: thread.entityId, label: thread.label, body });
      setThread(next); setBody(""); notifyChanged();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const status = async (action) => { setBusy(true); try { setThread(await setThreadStatus(projectId, thread.id, action)); notifyChanged(); } catch (e) { setError(errorText(e)); } finally { setBusy(false); } };
  if (!thread) return <div data-thread-view>{error ? <p className="err" role="alert">{error}</p> : <p className="panel-empty">Chargement…</p>}</div>;
  const moduleLabel = THREAD_MODULES[thread.module] || thread.module;
  const canLocate = thread.module !== "PROJECT" && thread.status !== "ARCHIVED";
  return <div className="disc-thread" data-thread-view data-thread-status={thread.status}>
    {!inline && <div className="disc-thread-head">
      <button type="button" className="disc-back" data-thread-back onClick={onBack}><ArrowLeft size={14} /> Retour aux discussions</button>
      <div className="disc-context" data-thread-context>
        <span className="disc-badge">{moduleLabel}</span>
        {thread.label && <strong>{thread.label}</strong>}
        {thread.status === "ARCHIVED" && <em>Élément supprimé</em>}
        {canLocate && <button type="button" className="disc-link" data-thread-locate onClick={() => window.dispatchEvent(new CustomEvent("calepin:goto-thread-object", { detail: { projectId, module: thread.module, entityType: thread.entityType, entityId: thread.entityId } }))}>Voir l’élément <ArrowRight size={13} /></button>}
      </div>
      {thread.status === "RESOLVED" && <small data-thread-resolved>Résolu par {thread.resolvedBy || "—"}{thread.resolvedAt ? ` · ${dateFr.format(new Date(thread.resolvedAt))}` : ""}</small>}
      {thread.reopenedAt && thread.status === "OPEN" && <small data-thread-reopened>Rouvert par {thread.reopenedBy || "—"} · {dateFr.format(new Date(thread.reopenedAt))}</small>}
    </div>}
    <ul className="disc-messages project-comments" data-thread-messages>
      {thread.messages.length === 0 ? <li className="disc-empty"><MessageCircle size={22} /><b>Aucun message pour le moment</b><span>Démarrez la discussion avec votre équipe.</span></li>
        : thread.messages.map((m) => <li key={m.id} data-thread-message><div><b>{m.author}</b>{(m.createdAt || m.created_at) && <time>{whenFr(m.createdAt || m.created_at)}</time>}</div><p>{m.body}</p></li>)}
    </ul>
    {error && <p className="err" role="alert">{error}</p>}
    {thread.entityType === "CCTP_COMMENT" && <div className="disc-mirror" data-thread-mirror><small>Commentaire ancré au texte du CCTP : on y répond directement dans le document, cette vue est en lecture seule.</small>{!target.fromProject && <button type="button" className="disc-link" data-thread-goto onClick={() => onOpenProject?.(projectId)}>Ouvrir le projet</button>}</div>}
    {thread.status !== "ARCHIVED" && thread.entityType !== "CCTP_COMMENT" && <form className="disc-composer" onSubmit={send}>
      {suggestions.length > 0 && <ul className="disc-mentions" data-mention-list>{suggestions.map((p) => <li key={p.userId}><button type="button" data-mention-option={p.name} onClick={() => setBody(body.replace(/@([\w.-]*)$/, `@${p.name} `))}>@{p.name}</button></li>)}</ul>}
      <textarea rows={3} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Écrire un message…" aria-label="Votre message" data-thread-input />
      <small>@ pour mentionner</small>
      <div className="disc-actions">
        {thread.id && thread.status === "OPEN" && <button type="button" className="disc-ghost" disabled={busy} data-thread-resolve onClick={() => status("resolve")}><Check size={13} /> Résoudre</button>}
        {thread.id && thread.status !== "OPEN" && <button type="button" className="disc-ghost" disabled={busy} data-thread-reopen onClick={() => status("reopen")}><RotateCcw size={13} /> Réouvrir</button>}
        {onOpenProject && !target.fromProject && <button type="button" className="disc-ghost" data-thread-goto onClick={() => onOpenProject(projectId)}>Ouvrir le projet</button>}
        <button type="submit" className="disc-send" disabled={busy || !body.trim()} data-thread-send>Envoyer</button>
      </div></form>}
  </div>;
}

/** Liste des fils d'un projet : « Tout le projet » avec filtre de module, et Tout / À traiter / Résolus. */
export function ProjectThreadsList({ projectId, onOpen }) {
  const [module, setModule] = useState("");
  const [view, setView] = useState("all");
  const [threads, setThreads] = useState(null);
  const load = useCallback(() => {
    listThreads(projectId, { module, status: view === "resolved" ? "RESOLVED" : "", mine: view === "todo" }).then((data) => setThreads(data.threads)).catch(() => setThreads([]));
  }, [projectId, module, view]);
  useEffect(() => { load(); window.addEventListener("calepin:threads-changed", load); return () => window.removeEventListener("calepin:threads-changed", load); }, [load]);
  const visible = threads || [];
  return <div data-project-threads={projectId} onClick={(event) => event.stopPropagation()} style={{ display: "grid", gap: 6 }}>
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }} role="group" aria-label="Vue">
      {[["all", "Tout"], ["todo", "À traiter"], ["resolved", "Résolus"]].map(([key, label]) => <button key={key} type="button" className={view === key ? "primary" : "secondary"} data-threads-view={key} onClick={() => setView(key)}>{label}</button>)}
    </div>
    <select value={module} onChange={(event) => setModule(event.target.value)} aria-label="Module" data-threads-module>
      <option value="">Tout le projet</option>{Object.entries(THREAD_MODULES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
    {threads === null ? <p className="panel-empty">Chargement…</p> : visible.length === 0 ? <p className="panel-empty" data-threads-empty>{view === "todo" ? "Rien à traiter." : "Aucun échange pour ce filtre."}</p>
      : <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>{visible.map((item) => <li key={item.id}><button type="button" className="secondary" data-thread-item={item.id} data-thread-item-status={item.status} style={{ width: "100%", textAlign: "left" }} onClick={() => onOpen({ projectId, threadId: item.id, module: item.module, entityType: item.entityType, entityId: item.entityId, label: item.label })}>
        <b>{THREAD_MODULES[item.module] || item.module}{item.label ? ` · ${item.label}` : ""}</b> <small>{item.messageCount} message{item.messageCount > 1 ? "s" : ""}{item.unread > 0 ? ` · ${item.unread} non lu${item.unread > 1 ? "s" : ""}` : ""}{item.status === "RESOLVED" ? " · résolu" : item.status === "ARCHIVED" ? " · élément supprimé" : ""}</small></button></li>)}</ul>}
  </div>;
}
