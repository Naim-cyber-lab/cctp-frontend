import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, attachmentFileUrl } from "../api/client";
import { ReadingAnswers } from "./ReadingAnswers";
import { Fold } from "./ReviewParts";
import { ReadingFindings } from "./ReadingFindings";
import "../long-reading.css";

// SCAN-01 : lecture longue côté serveur. L'écran ne fait que montrer l'avancement réel : il peut être fermé sans rien arrêter.
const ACTIVE = ["queued", "reading", "searching", "saving", "answering"];
const many = (n, one, more) => `${n} ${n > 1 ? more : one}`;
const busyPages = (r) => r?.pages?.state === "reading";
export const isReading = (r) => ACTIVE.includes(r?.status);
export const isShown = (r) => isReading(r) || (busyPages(r) && r.status !== "cancelled");

export function useReadings(base, onDone, onAnswers) {
  const [readings, setReadings] = useState({});
  const before = useRef({}), done = useRef(onDone), news = useRef(onAnswers);
  done.current = onDone; news.current = onAnswers;
  const refresh = useCallback(async () => {
    try {
      const next = await apiFetch(`${base}/reading`);
      for (const [id, r] of Object.entries(next)) if (isReading(before.current[id]) && ((r.status === "done" && before.current[id].status !== "answering") || (r.status === "answering" && before.current[id].status !== "answering"))) done.current(id, r);
      if (Object.entries(next).some(([id, r]) => (r.local?.works?.done || 0) !== (before.current[id]?.local?.works?.done || 0) && before.current[id])) news.current?.();   // réponses d'un ouvrage de plus
      before.current = next;
      setReadings(next);
    } catch { /* coupure passagère : le prochain passage remettra l'état à jour */ }
  }, [base]);
  const act = useCallback(async (path, body) => { await apiFetch(`${base}/reading${path}`, { method: "POST", body: JSON.stringify(body || {}) }); await refresh(); }, [base, refresh]);
  const live = Object.values(readings).some((r) => isReading(r) || busyPages(r));
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!live) return undefined;
    const timer = setInterval(refresh, 2000);
    return () => clearInterval(timer);
  }, [live, refresh]);
  return { readings, act, refresh };
}

const left = (seconds) => { const m = Math.round(seconds / 60); return m < 1 ? "moins d’une minute" : m < 60 ? `environ ${many(m, "minute", "minutes")}` : `environ ${Math.floor(m / 60)} h${m % 60 >= 5 ? ` ${String(Math.round((m % 60) / 5) * 5 % 60).padStart(2, "0")}` : ""}`; };

function describe(r) {
  const { pages, parts, status } = r;
  if (status === "queued") return { text: "En attente de lecture" };
  if (status === "searching" && parts) { const n = parts.done + parts.failed; return { text: `Recherche des informations : partie ${Math.min(n + 1, parts.total)} sur ${parts.total}`, ratio: n / parts.total }; }
  if (status === "saving") return { text: "Préparation des propositions…" };
  if (status === "answering") {
    const l = r.local || {}, w = l.works, p = l.pages;
    if (l.state === "questions" && w) return { text: l.questions?.total ? `Recherche des réponses : ${l.questions.done} questions sur ${l.questions.total}` : `Recherche des réponses du questionnaire : ${w.done} ${w.done > 1 ? "parties lues" : "partie lue"} sur ${w.total}`, ratio: w.done / w.total };
    if (l.state === "pages" && p) return { text: `Fiches des pages : ${p.done} sur ${p.total}`, ratio: p.total ? p.done / p.total : 1 };
    return { text: l.state === "waiting" && r.seconds > 20 ? "En attente : un autre document est en cours de lecture" : "Préparation de la recherche des réponses…" };
  }
  if (pages.total) return { text: `Lecture des pages : ${pages.read} sur ${pages.total}`, ratio: pages.read / pages.total };
  return { text: "Lecture du document…" };
}

function problems(r) {
  const out = [];
  if (r.error) out.push(r.error);
  if (r.pages.error && r.pages.error !== r.error) out.push(r.pages.error);
  if (r.pages.failed.length) out.push(`${many(r.pages.failed.length, "page n’a pas pu être lue", "pages n’ont pas pu être lues")} : p. ${r.pages.failed.join(", ")}.`);
  if (r.pages.unreadable.length) out.push(`Aucun texte lisible p. ${r.pages.unreadable.join(", ")} : vérifiez si ces pages sont utiles.`);
  const doubts = Object.entries(r.pages.doubts || {});
  if (doubts.length) out.push(`Valeurs à comparer avec le document, deux lectures ne donnent pas la même : ${doubts.map(([n, v]) => `p. ${n} (${v.join(", ")})`).join(" ; ")}.`);
  if (r.budget?.startsWith?.("near-")) out.push(`Attention : le plafond ${r.budget.endsWith("month") ? "du mois" : "de ce document"} pour l’IA en ligne est presque atteint.`);
  if (r.status === "done" && r.local?.state === "unavailable") out.push("Le modèle local ne répond pas : la recherche des réponses n’est pas terminée. Ce qui est déjà lu est gardé.");
  if (r.status === "done" && r.local?.failed > 0) out.push(`${many(r.local.failed, "question n’a pas pu être cherchée", "questions n’ont pas pu être cherchées")} par le modèle local : relancez ce qui manque.`);
  if (r.status === "done" && r.ai === "budget") out.push(`Le plafond ${r.budget === "month" ? "du mois" : "de ce document"} pour l’IA en ligne est atteint : la recherche complémentaire est arrêtée et tout ce qui est lu est gardé. L’administrateur de l’agence peut changer ce plafond, puis « Relancer ce qui manque ».`);
  else if (r.status === "done" && r.ai) out.push(r.local && r.local.state !== "unavailable"
    ? "La recherche complémentaire par l’IA en ligne est indisponible pour le moment. Les réponses ci-dessous viennent de la lecture faite sur le serveur de Calepin."
    : "La recherche par l’IA est indisponible pour le moment : Calepin a seulement lu les articles du document. Ce qui est déjà lu est gardé.");
  else if (r.status === "done" && r.parts?.failed) out.push(`${many(r.parts.failed, "partie du document n’a pas pu être analysée", "parties du document n’ont pas pu être analysées")}.`);
  return out;
}

/** Pages scannées mal lues : chacune peut être relue seule, en plus haute résolution. */
function WeakPages({ r, base, id, onError, refresh }) {
  const [busy, setBusy] = useState(0);
  const rows = Object.entries(r.pages.levels || {}).filter(([n, level]) => level !== "bonne" || r.pages.failed.includes(Number(n)));
  if (!rows.length) return null;
  const again = async (n) => { setBusy(n); try { await apiFetch(`${base}/reading/${id}/page/${n}`, { method: "POST" }); await refresh(); } catch (e) { onError(e); } finally { setBusy(0); } };
  return <Fold id={`reading-weak-${id}`} title="Pages scannées à relire" count={many(rows.length, "page", "pages")}><ul className="lr-weak">{rows.map(([n, level]) => <li key={n} data-weak-page={n}>
    <span>Page {n} : lisibilité {level}</span>
    <a className="di-btn" href={`${attachmentFileUrl(base.split("/")[2], id)}#page=${n}`} target="_blank" rel="noreferrer">Ouvrir la page</a>
    <button type="button" className="di-btn" data-reread-page={n} disabled={Boolean(busy)} onClick={() => again(Number(n))}>Relire cette page</button></li>)}</ul></Fold>;
}

/** SCAN-19 : documents analysés par une version plus ancienne de Calepin. */
function BetterReadings({ readings, names, onStart, sending }) {
  const rows = Object.entries(readings).filter(([id, r]) => names[id] && r.better);
  if (!rows.length) return null;
  return <div className="lr" data-better-readings><p>Calepin lit mieux les documents qu’au moment de {rows.length > 1 ? "ces analyses" : "cette analyse"}. Une nouvelle lecture peut trouver plus de réponses. Vos réponses et vos validations sont gardées.</p>
    <ul>{rows.map(([id, r]) => <li key={id} data-better={id}><div className="lr-text"><b title={names[id]}>{names[id]}</b>
      <span>{r.better.seconds ? `Durée estimée : ${left(r.better.seconds)}. Vous pouvez continuer à travailler pendant ce temps.` : "Vous pouvez continuer à travailler pendant la lecture."}</span></div>
      <div className="lr-actions"><button type="button" className="di-btn" data-better-start disabled={sending === id} onClick={() => onStart(id)}>Relire ce document</button></div></li>)}</ul></div>;
}

export function LongReadings({ readings, names, act, onError, base, refresh, onApplied }) {
  const [sending, setSending] = useState("");
  const rows = Object.entries(readings).filter(([id, r]) => names[id] && (isShown(r) || r.status === "paused" || (r.status !== "cancelled" && problems(r).length) || r.local?.works?.done));
  const read = Object.values(readings).some((r) => r.local);
  const again = async (id) => { setSending(id); try { await act("", { attachment_id: id, document_type: "OTHER", domains: ["PROJECT", "BUILDING", "OUVRAGE", "PERFORMANCE"] }); } catch (e) { onError(e); } finally { setSending(""); } };
  const older = <BetterReadings readings={readings} names={names} onStart={again} sending={sending} />;
  if (!rows.length) return older;
  const send = async (id, action) => { setSending(id); try { await act(`/${id}/${action}`); } catch (e) { onError(e); } finally { setSending(""); } };
  const button = (id, action, label) => <button type="button" className="di-btn" data-reading-action={action} disabled={sending === id} onClick={() => send(id, action)}>{label}</button>;
  return <>{older}<div className="lr" data-long-readings>
    <ul>{rows.map(([id, r]) => {
      const active = isReading(r), paused = r.status === "paused", now = active || paused || busyPages(r), { text, ratio } = describe(r), notes = problems(r);
      return <li key={id} data-reading={id} data-reading-status={r.status || "pages"}>
        <div className="lr-text"><b title={names[id]}>{names[id]}</b>
          {now && <span role="status">{paused ? `En pause${r.pages.total ? ` : ${r.pages.read} pages lues sur ${r.pages.total}` : ""}` : text}</span>}
          {now && !paused && r.remaining > 0 && <small data-reading-left>Il reste {left(r.remaining)} pour cette étape</small>}
          {now && ratio !== undefined && <progress max="1" value={ratio} aria-label={text} />}
          {!now && r.status === "done" && r.pages.total > 0 && <span data-reading-time>{`${r.pages.read} pages lues sur ${r.pages.total}${r.seconds > 60 ? `, en ${left(r.seconds).replace("environ ", "")}` : ""}`}</span>}
          {notes.map((note) => <small key={note} className="lr-note">{note}</small>)}</div>
        <div className="lr-actions">
          {active && button(id, "pause", "Mettre en pause")}
          {paused && button(id, "resume", "Reprendre")}
          {(active || paused) && button(id, "cancel", "Annuler")}
          {!now && (r.status === "failed" || (r.status === "done" && (r.ai || r.local?.state === "unavailable" || r.local?.failed > 0 || r.parts?.failed > 0 || r.pages.failed.length > 0))) && button(id, "retry", "Relancer ce qui manque")}
        </div>
        {!active && !busyPages(r) && <WeakPages r={r} base={base} id={id} onError={onError} refresh={refresh} />}
        {r.local?.works?.done > 0 && <ReadingFindings base={base} docId={id} stamp={`${r.local.works.done}-${r.local.pages.done}`} onApplied={onApplied} />}</li>;
    })}</ul>
    {rows.some(([, r]) => isShown(r)) && <p>Un long document peut demander plusieurs heures. Vous pouvez fermer cette page : la lecture continue, et une notification vous prévient à la fin.</p>}
  </div>
  {read && <ReadingAnswers base={base} stamp={Object.values(readings).map((r) => `${r.local?.state || ""}${r.local?.works?.done || 0}`).join("-")} onApplied={onApplied} />}</>;
}
