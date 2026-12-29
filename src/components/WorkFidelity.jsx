import { useCallback, useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { WritingBlockDrawer } from "./WritingBlockInline";
import "../library.css";
import "../work-fidelity.css";

const STATUS = { TAKEN: ["Reprise dans le CCTP", "is-ok"], TO_ADD: ["À intégrer", "is-warn"], HISTORICAL: ["Référence historique", ""] };
export const joinPrescription = (value, line) => [...String(value || "").split("\n").map((one) => one.trim()).filter(Boolean), line.trim()].join("\n");

/** Lignes de l'aperçu écrites par ce bloc. */
export const blockLines = (data, block) => (data.lines || []).filter((line) => line.blockId === block).map((line) => line.text);

/** Aperçu calculé par le vrai moteur. Relancé quand `signature` change ; l'ancien aperçu reste affiché pendant le calcul. */
export function useWorkPreview(load, signature, active) {
  const [state, setState] = useState({ data: null, error: "", busy: false }), [turn, setTurn] = useState(0), latest = useRef(load), seen = useRef("");
  latest.current = load;
  useEffect(() => {
    const wanted = `${signature}#${turn}`;
    if (!active || seen.current === wanted) return undefined;
    let live = true; setState((now) => ({ ...now, busy: true, error: "" }));
    const timer = setTimeout(() => latest.current().then((data) => { if (live) { seen.current = wanted; setState({ data, error: "", busy: false }); } }, (reason) => live && setState((now) => ({ ...now, busy: false, error: reason.message || "L’aperçu n’est pas disponible." }))), seen.current ? 400 : 0);
    return () => { live = false; clearTimeout(timer); };
  }, [signature, turn, active]);
  return { ...state, refresh: useCallback(() => setTurn((now) => now + 1), []) };
}

export function WorkTabs({ tab, onTab, tabs, label }) {
  return <div className="lib-tabs" role="tablist" aria-label={label}>{tabs.map(([key, title]) => <button key={key} type="button" role="tab" aria-selected={tab === key} data-work-tab={key} onClick={() => onTab(key)}>{title}</button>)}</div>;
}

const Waiting = ({ state }) => (state.error ? <p className="lib-error" role="alert">{state.error} <button type="button" onClick={state.refresh}>Réessayer</button></p> : !state.data ? <p>Rédaction de l’aperçu…</p> : null);

/** Aperçu de l'article, seul ou à côté de l'ancien texte. Le crayon ouvre la fenêtre habituelle du bloc. */
export function WorkWriting({ state, questions, original, onSource, texts = {}, targets, onReset, projectId, onStandard, open = "", onOpened }) {
  const { data, busy, refresh } = state, [compare, setCompare] = useState(false), [block, setBlock] = useState(""), [standard, setStandard] = useState(null);
  useEffect(() => { if (open && data) { setBlock(open); onOpened?.(); } }, [open, data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setStandard(null); }, [data]);
  const own = Object.keys(texts).length > 0 || data?.customized, shown = new Set((data?.lines || []).map((line) => line.text)), usual = new Set((standard?.lines || []).map((line) => line.text));
  const rows = data?.coverage?.lines || [], left = rows.filter((row) => row.status === "TO_ADD").length, missing = (data?.missing || []).map((id) => questions.get(id)?.label).filter(Boolean);
  if (!data) return <Waiting state={state} />;
  return <div className="wf" data-work-writing aria-busy={busy}>
    <Waiting state={state} />
    <div className="wf-bar">{(original || onStandard && own) && data.text && <div className="lib-pair" role="group" aria-label="Affichage"><button type="button" aria-pressed={!compare && !standard} onClick={() => { setCompare(false); setStandard(null); }}>CCTP généré</button>{original && <button type="button" aria-pressed={compare} data-work-compare onClick={() => { setStandard(null); setCompare(true); }}>Comparer avec l’ancien texte</button>}{onStandard && own && <button type="button" aria-pressed={Boolean(standard)} data-work-standard onClick={() => { setCompare(false); onStandard().then(setStandard, () => setStandard({ lines: [], reason: "Le texte Standard n’est pas disponible." })); }}>Comparer avec le Standard</button>}</div>}{data.text && <span className="lib-status" data-work-wording>{Object.keys(texts).length ? "Rédaction adaptée à cet ouvrage" : data.customized ? "Rédaction de votre agence" : "Rédaction standard Calepin"}</span>}<small aria-live="polite">{busy ? "Mise à jour de l’aperçu…" : "Aperçu à jour."}</small></div>
    {missing.length > 0 && <details className="lib-later" data-work-missing><summary>{missing.length} {missing.length > 1 ? "informations manquent" : "information manque"} pour un article complet</summary><p>{missing.join(", ")}</p><p className="lib-hint">Calepin les demandera dans chaque projet si vous ne les renseignez pas ici.</p></details>}
    {compare && data.coverage?.lost.length > 0 && <p className="wf-lost" data-work-lost><b>Valeurs de l’ancien texte absentes du nouveau :</b> {data.coverage.lost.join(", ")}</p>}
    <div className={compare || standard ? "wf-sides" : ""}>
      {standard && <section data-work-standard-text><h4>Standard Calepin</h4><div className="wf-article">{standard.lines?.length ? standard.lines.map((line, index) => <div key={index} className={line.bullet ? "is-bullet" : ""}><p className={shown.has(line.text) ? "" : "is-left"}>{line.text}</p></div>) : <p>{standard.reason}</p>}</div></section>}
      {compare && <section data-work-original><h4>Rédaction d’origine</h4>{rows.length ? rows.map((row, index) => <p key={index} className={row.status === "TO_ADD" ? "is-left" : ""}>{row.text}{row.status === "TO_ADD" && <em>Pas dans le nouveau texte</em>}</p>) : <p className="lib-text">{original}</p>}{onSource && <button type="button" onClick={onSource}>Voir dans le document</button>}</section>}
      <section>{compare && <h4>Rédaction Calepin</h4>}{standard && <h4>Votre rédaction</h4>}<div data-sheet-preview className="wf-article">{data.text ? data.lines.map((line, index) => <div key={index} className={`${line.bullet ? "is-bullet" : ""}${line.blockId ? " is-block" : ""}`}><p className={standard && !usual.has(line.text) ? "is-left" : undefined}>{line.text}</p>{line.blockId && <button type="button" className="lib-icon" data-work-block={line.blockId} aria-label={`Personnaliser : ${line.text.slice(0, 60)}`} title="Personnaliser ce texte" onClick={() => setBlock(line.blockId)}><Pencil size={14} /></button>}</div>) : <p>{data.reason}</p>}</div></section>
    </div>
    {Object.keys(texts).length > 0 && <details className="lib-later" data-work-own-texts><summary>{Object.keys(texts).length} {Object.keys(texts).length > 1 ? "textes propres" : "texte propre"} à cet ouvrage</summary><ul className="lib-list">{Object.entries(texts).map(([id, own]) => <li key={id}><div><p>{own.mode === "DISABLE" ? "Texte retiré du CCTP" : String(own.text).replace(/<[^>]+>/g, " ").trim()}</p></div><button type="button" data-work-own-edit onClick={() => setBlock(id)}>Modifier</button>{onReset && <button type="button" data-work-own-reset onClick={() => onReset(id)}>Rétablir</button>}</li>)}</ul></details>}
    {data.text && <p className="lib-hint">{targets ? "Le crayon ouvre le texte. Vous choisissez ensuite s’il change pour cet ouvrage seulement ou pour tous." : "Le crayon modifie le texte pour tous les ouvrages de votre agence."} Les lignes sans crayon viennent de vos réponses ou du texte standard de Calepin.{left > 0 && ` ${left} ${left > 1 ? "phrases" : "phrase"} de l’ancien texte ${left > 1 ? "restent" : "reste"} à examiner dans « Prescriptions ».`}</p>}
    {block && <WritingBlockDrawer blockId={block} projectId={projectId} targets={targets?.(block)} onClose={() => { setBlock(""); refresh(); }} />}
  </div>;
}

/** Devenir de chaque phrase de l'ancien texte. Une phrase ajoutée devient une prescription de cet ouvrage seulement. */
export function WorkCoverage({ state, onAdd, busy }) {
  const [draft, setDraft] = useState(null), [all, setAll] = useState(false), rows = state.data?.coverage?.lines || [];
  if (!state.data) return <Waiting state={state} />;
  if (!rows.length) return <Waiting state={state} />;
  const left = rows.filter((row) => row.status === "TO_ADD"), shown = all || !left.length ? rows : left, count = (status) => rows.filter((row) => row.status === status).length;
  return <section className="wf" data-work-coverage><Waiting state={state} />
    <h4>Ce que devient l’ancien texte</h4>
    <p data-work-coverage-count>{count("TAKEN")} {count("TAKEN") > 1 ? "phrases reprises" : "phrase reprise"}, {left.length} à intégrer, {count("HISTORICAL")} de référence historique.</p>
    <ul className="wf-rows">{shown.map((row, index) => <li key={`${row.text}:${index}`} data-work-line={row.status}><span className={`lib-status ${STATUS[row.status][1]}`}>{STATUS[row.status][0]}</span>
      {draft?.of === row.text ? <div className="lib-editing"><textarea autoFocus rows={3} maxLength={1500} aria-label="Prescription à ajouter" data-work-line-text value={draft.text} onChange={(event) => setDraft({ ...draft, text: event.target.value })} />{row.conditional && <p className="lib-hint">Cette phrase semble valoir seulement dans certains cas. Vérifiez qu’elle convient à cet ouvrage.</p>}<span><button type="button" className="lib-main" data-work-line-confirm disabled={busy || !draft.text.trim()} onClick={async () => { if (await onAdd(draft.text.replace(/\s+/g, " ").trim()) !== false) setDraft(null); }}>Ajouter à cet ouvrage</button><button type="button" onClick={() => setDraft(null)}>Annuler</button></span></div>
        : <><p>{row.text}{row.absent.length > 0 && <small>Valeurs absentes : {row.absent.join(", ")}</small>}</p>{row.status === "TO_ADD" && onAdd && <button type="button" data-work-line-add disabled={busy} onClick={() => setDraft({ of: row.text, text: row.text })}>Ajouter</button>}</>}</li>)}</ul>
    {left.length > 0 && left.length < rows.length && <button type="button" data-work-coverage-all onClick={() => setAll(!all)}>{all ? "Voir seulement les phrases à intégrer" : "Voir toutes les phrases"}</button>}
    <p className="lib-hint">Une phrase ajoutée est écrite dans les prescriptions de cet ouvrage. Vos autres ouvrages ne changent pas.</p></section>;
}
