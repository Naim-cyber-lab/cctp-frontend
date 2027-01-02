import { Archive, Check, ChevronDown, Clock, Pencil, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AgencyMatch } from "./AgencyMatch";
import { ChangesList, useChanges } from "./DocumentChanges";
import { AnswerRow, Comparison, Fold, TargetPicker, incoherent, many, shortName, useKept, useReview } from "./ReviewParts";
import { ExistingRow, ProposalRow } from "./WorkResults";
import { CategorySection } from "./CategorySection";
import { SourceRef } from "./SourceRef";

// 1042, 1051 à 1054 — ouvrages et prestations lus dans les documents. Carte courte : nom, type, localisation, ce qui bloque, actions ; le détail est dans trois sections fermées.
// Une réponse déduite n'est jamais enregistrée sans accord ; une prestation complémentaire n'est jamais présentée comme un ouvrage.
const SourceFold = ({ proposal, names, onSource }) => <Fold id="source" title="Source documentaire" count={proposal.source?.page ? `page ${proposal.source.page}` : proposal.article ? `article ${String(proposal.article).split("§")[0]}` : null}>
  <SourceRef source={proposal.source} names={names} article={proposal.article} onOpen={() => onSource(proposal.sourceFactId || proposal.factIds[0])} data-work-source />
  {proposal.nature.ratingReference && <p className="di-warn" data-rating-reference>Le document renvoie à la performance d’un autre ouvrage : « {proposal.nature.ratingReference} ». Calepin n’en déduit aucune valeur.</p>}
  {proposal.body && proposal.body !== proposal.source?.excerpt && <div className="wr-body" data-work-body tabIndex={0}>{proposal.body}</div>}</Fold>;

const changesCount = (state) => (state.loading ? "calcul…" : state.data?.changes?.length ? many(state.data.changes.length, "modification", "modifications") : "aucune");
const Need = ({ children, action, ...marks }) => <p className="wr-need" {...marks}><span>{children}</span>{action}</p>;
const inScreen = (node) => setTimeout(() => node?.scrollIntoView({ block: "center", behavior: "smooth" }), 60);

/** Ouvre la section des réponses et amène à la première réponse à confirmer. */
function useAnswers(ref) {
  const [open, setOpen] = useState(false);
  return [open, setOpen, () => { setOpen(true); setTimeout(() => inScreen(ref.current?.querySelector('[data-answer-state="OPEN"], [data-answer-state="LATER"], [data-answer-conflict]')), 30); }];
}

/** ING-UX-02 : la carte reste courte ; tout le reste est ici, à la demande. */
const More = ({ open, onClick }) => <button type="button" className="di-btn is-quiet di-more-btn" data-card-details aria-expanded={open} onClick={onClick}>{open ? "Réduire" : "Détails"}<ChevronDown size={15} aria-hidden="true" /></button>;
const SourceLink = ({ proposal, onSource }) => proposal.source ? <button type="button" className="link-button" data-card-source onClick={() => onSource(proposal.sourceFactId || proposal.factIds[0])}>Voir la source{proposal.source.page ? ` · page ${proposal.source.page}` : ""}</button> : null;

/** Prestations déduites de l'article : proposées, jamais cochées d'avance. */
function Suggestions({ list, chosen, setChosen }) {
  if (!list.length) return null;
  const written = list.filter((s) => s.state === "found").map((s) => `${s.questionId}|${s.answer}`);
  return <div className="wr-suggest" data-suggestions><h5>Réponses que Calepin peut ajouter (à confirmer)</h5>
    {written.length > 1 && <button type="button" className="di-btn" data-suggest-written onClick={() => setChosen((c) => [...new Set([...c, ...written])])}>Cocher les {written.length} réponses trouvées dans l’article</button>}
    {list.map((s) => { const key = `${s.questionId}|${s.answer}`; return <label key={key} data-suggestion={s.questionId}><input type="checkbox" checked={chosen.includes(key)} onChange={() => setChosen((c) => (c.includes(key) ? c.filter((x) => x !== key) : [...c.filter((x) => !x.startsWith(`${s.questionId}|`)), key]))} /><span>{s.label} <b>{s.answer}</b>{s.passage && <><q>{s.passage}</q><small>{[s.page && `Page ${s.page}`, s.article, s.state !== "found" && s.reason].filter(Boolean).join(". ")}</small></>}</span></label>; })}</div>;
}
const suggestionBody = (list, chosen, rows) => list.filter((s) => chosen.includes(`${s.questionId}|${s.answer}`)).map((s) => ({ question_id: s.questionId, answer: s.answer, open_with: s.with || {}, replace: Boolean(s.replace || rows?.[s.questionId]) }));

const complementOf = (p, apart) => ({ title: p.name, text: p.body && p.body !== p.name ? p.body.replace(/\s*([.;:,]?)\s*\n\s*(?=\p{Lu}|[•\-–])/gu, (_, end) => (end ? `${end} ` : " – ")).replace(/\s*\n\s*/g, " ").replace(/– [•–-]\s*/g, "– ").slice(0, 11900) : "", separate_price: apart });

/** Ce que l'article prescrit et qu'aucune question ne reçoit : gardé tel quel dans l'ouvrage, sauf si on le décoche. */
function Prescriptions({ list, left, setLeft }) {
  if (!list.length) return null;
  return <div className="wr-suggest" data-prescriptions><h5>Prescriptions gardées telles quelles dans le CCTP</h5>
    {list.map((p) => <label key={p.text} data-prescription><input type="checkbox" checked={!left.includes(p.text)} onChange={() => setLeft((c) => (c.includes(p.text) ? c.filter((x) => x !== p.text) : [...c, p.text]))} /><span><b>{p.section}</b> {p.text}{p.conditional ? " (sous condition)" : ""}</span></label>)}</div>;
}

/** Brouillon d'un ouvrage proposé : un seul état pour la fiche « Par ouvrage » et la carte « Par statut ». */
function useDraft({ proposal, merged, onUnmerge, lotId, base, act, revision, onForm, onTarget, store }) {
  const extra = merged.flatMap((m) => m.proposal.items.filter((i) => !i.identity));
  const factIds = [...proposal.factIds, ...merged.flatMap((m) => m.proposal.factIds)];
  const items = [...proposal.items, ...extra];
  const key = proposal.id, review = useReview(items, store, key);
  const [form, setForm] = useKept(store, `${key}:form`, { name: proposal.name, family: proposal.family || "", location: proposal.location || "" });
  const [target, setTarget] = useKept(store, `${key}:target`, proposal.same[0]?.workId || "");
  const [edits, setEdits] = useKept(store, `${key}:edits`, {}), [picks, setPicks] = useKept(store, `${key}:picks`, {});
  const idOf = (s) => `${s.questionId}|${s.answer}`, ids = proposal.suggestions.map(idOf), suggestions = proposal.suggestions.map((s, n) => ({ ...s, ...edits[ids[n]] }));
  // une réponse écrite noir sur blanc dans l'article est cochée d'avance ; déduite, contradictoire ou mal rangée, elle attend votre accord
  const auto = (s, n) => proposal.suggestions[n].state === "found" && !proposal.suggestions[n].association && proposal.suggestions.findIndex((o) => o.questionId === proposal.suggestions[n].questionId) === n;
  const isOn = (n) => picks[ids[n]] ?? auto(suggestions[n], n), chosen = suggestions.filter((_, n) => isOn(n)).map(idOf);
  const put = (n, on, q = suggestions[n].questionId) => setPicks((p) => ({ ...p, ...(on ? Object.fromEntries(suggestions.map((s, i) => [s, i]).filter(([s, i]) => i !== n && s.questionId === q).map(([, i]) => [ids[i], false])) : {}), [ids[n]]: on }));
  const toggleSuggestion = (n) => put(n, !isOn(n));
  const editSuggestion = (n, patch, select) => { setEdits((e) => ({ ...e, [ids[n]]: { ...e[ids[n]], ...patch } })); if (select) put(n, true, patch.questionId); };
  const setChosen = (next) => { const list = typeof next === "function" ? next(chosen) : next; setPicks((p) => ({ ...p, ...Object.fromEntries(suggestions.map((s, n) => [ids[n], list.includes(idOf(s))])) })); };
  const [agency, setAgency] = useKept(store, `${key}:agency`, null);   // BIB-06 : ouvrage de l'agence choisi pour compléter ce que les documents ne disent pas
  const [left, setLeft] = useKept(store, `${key}:left`, []), offered = (proposal.prescriptions || []).filter((p) => !p.unless?.some((q) => chosen.some((key) => key.startsWith(`${q}|`)))), prescriptions = offered.filter((p) => !left.includes(p.text)).map((p) => p.text);   // une ligne dont la réponse est acceptée n'est pas répétée
  const existing = proposal.matches.find((w) => w.workId === target);
  const body = { fact_ids: factIds, name: form.name || proposal.name, family: form.family || null, location: form.location || null, lot_id: existing?.lotId || lotId, work_id: existing?.workId || null,
    decisions: review.payload, suggestions: suggestionBody(suggestions, chosen), complements: merged.filter((m) => m.keepText).map((m) => complementOf(m.proposal, m.apart)), prescriptions,
    agency: agency ? { ...agency.origin, answers: Object.fromEntries(agency.answers.map((row) => [row.questionId, row.value])) } : undefined };
  const [changesRef, state] = useChanges(form.family ? { url: `${base}/work-proposals/changes`, body } : null, JSON.stringify([body, revision]));
  const ready = Boolean(form.family && form.name.trim()) && !existing && !proposal.same.length && !proposal.inConflict;   // créable avec d'autres ; ses réponses incertaines resteront à confirmer
  useEffect(() => { onForm(proposal.id, ready ? { ...body, work_id: undefined, validate_facts: true, confirm_duplicate: false } : null); }, [ready, JSON.stringify(body)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onTarget(proposal.id, target); }, [proposal.id, target]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = Object.fromEntries((state.data?.comparison || []).map((r) => [r.questionId, r]));
  const submit = (confirm = false) => act(existing
    ? { url: "/work-proposals/attach-to", body: { ...body, name: undefined, family: undefined, lot_id: existing.lotId, work_id: existing.workId }, kind: "attach" }
    : { url: "/work-candidates/create", body: { ...body, work_id: undefined, validate_facts: true, confirm_duplicate: confirm }, kind: "create" }, state.data?.changes?.length || 0, state.data);
  return { form, setForm, review, suggestions, chosen, setChosen, toggleSuggestion, editSuggestion, offered, left, setLeft, prescriptions, existing, target, setTarget, rows, ready, agency, setAgency, state, changesRef, items, factIds, merged, onUnmerge, submit };
}

/** Un ouvrage proposé, montré selon la vue choisie. */
function WorkItem({ mode, ...p }) {
  const d = useDraft(p);
  return mode === "work" ? <ProposalRow d={d} {...p} /> : <WorkCard d={d} {...p} />;
}

function WorkCard({ d, proposal, lotLabel, families, questions, names, onSource, busy, act, selected, onSelect, matches, hidden }) {
  const { form, setForm, review, suggestions, chosen, setChosen, offered, left, setLeft, prescriptions, existing, target, setTarget, rows, ready, agency, setAgency, state, changesRef: ref, items, factIds, merged, onUnmerge, submit } = d;
  const card = useRef(null), [editing, setEditing] = useState(!proposal.family), [open, setOpen, goAnswers] = useAnswers(card);
  const [more, setMore] = useState(false), details = (go) => { setMore(true); go?.(); };
  const doubts = (proposal.doubts || []).filter((d) => !(d.startsWith("Type") && form.family) && !(d.startsWith("Localisation") && form.location));
  const family = families.find((f) => f.id === form.family)?.label;
  const wait = review.waiting.length, unmapped = items.filter((i) => !i.identity && !i.questionId && review.stateOf(i) !== "CORRECT");
  const shownQuestions = items.map((i) => review.decisions[i.factId]?.question_id || i.questionId);
  return <li ref={(n) => { card.current = n; if (existing) ref.current = n; }} hidden={hidden} className="di-card di-work" data-work-candidate={proposal.id} data-work-kind="WORK" data-work-nature={proposal.nature.code} data-work-facts={factIds.join(" ")} data-work-article={proposal.article || ""}>
    <div className="di-head">{ready && <input type="checkbox" checked={selected} aria-label={`Sélectionner ${form.name}`} data-work-select onChange={onSelect} />}<div><h4 data-work-title>{form.name}</h4>
      <p className="di-sub">{[lotLabel, family || "type à préciser", proposal.phase, proposal.article && !proposal.article.includes("§") && `article ${proposal.article}`, form.location].filter(Boolean).join(" · ")}</p>
      <p className="di-sub" data-work-prefilled>{many(review.kept.length, "réponse prête", "réponses prêtes")}{wait ? `, ${wait} à confirmer` : ""}{prescriptions.length ? `, ${many(prescriptions.length, "prescription gardée", "prescriptions gardées")}` : ""}{agency ? `, ${many(agency.answers.length, "réponse de votre agence", "réponses de votre agence")}` : ""}</p><SourceLink proposal={proposal} onSource={onSource} /></div>
      <em className={`di-chip ${ready && !wait ? "is-applied" : "is-check"}`} data-card-status>{existing ? "À compléter" : !form.family ? "Type à préciser" : proposal.same.length ? "Doublon possible" : wait ? "À confirmer" : "Prêt à créer"}</em></div>
    {state.data?.conflicts > 0 && <Need data-work-conflicts action={<button type="button" className="link-button" onClick={() => details(goAnswers)}>Choisir</button>}>{many(state.data.conflicts, "réponse différente déjà saisie", "réponses différentes déjà saisies")} dans cet ouvrage : rien n’est écrasé sans votre accord.</Need>}
    {!existing && proposal.same.length > 0 && <Need data-work-duplicate>Un ouvrage au nom proche existe déjà : créez un second ouvrage seulement si c’en est bien un autre.</Need>}
    {merged.map((m) => <p key={m.proposal.id} className="di-muted" data-work-merged>Inclut « {m.proposal.name} ». <button type="button" className="link-button" onClick={() => onUnmerge(m.proposal.id)}>Retirer</button></p>)}
    <div className="di-details" hidden={!more} ref={(n) => { if (!existing) ref.current = n; }}>
    {wait > 0 && <Need data-work-waiting action={<button type="button" className="link-button" data-work-waiting-open onClick={goAnswers}>Voir {wait > 1 ? "ces réponses" : "cette réponse"}</button>}>{wait > 1 ? `${wait} réponses restent à confirmer.` : "1 réponse reste à confirmer."}</Need>}
    {doubts.length > 0 && <Need data-work-doubts action={!editing && <button type="button" className="link-button" onClick={() => setEditing(true)}>Préciser</button>}><b>À préciser :</b> {doubts.join(" ; ")}</Need>}
    {editing && <div className="di-form" data-work-form>
      <label>Nom de l’ouvrage<input value={form.name} maxLength={160} data-work-name onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Type d’ouvrage<select value={form.family} data-work-family onChange={(e) => setForm({ ...form, family: e.target.value })}><option value="">Choisir…</option>{families.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
      <label>Localisation<input value={form.location} placeholder="Non connue" data-work-location onChange={(e) => setForm({ ...form, location: e.target.value })} /></label></div>}
    <AgencyMatch matches={matches} chosen={agency} onChoose={setAgency} />
    {proposal.matches.length > 0 && <div className="di-choice" role="group" aria-label="Destination" data-work-destination>
      <label><input type="radio" name={proposal.id} checked={!target} data-work-new onChange={() => setTarget("")} /> Créer un nouvel ouvrage</label>
      {proposal.matches.map((w) => <label key={w.workId}><input type="radio" name={proposal.id} checked={target === w.workId} data-work-attach={w.workId} onChange={() => setTarget(w.workId)} /> Compléter « {shortName(w.label)} »{proposal.same.some((s) => s.workId === w.workId) ? " (nom proche)" : ""}</label>)}</div>}
    <div>
      <Fold id="answers" title="Réponses à préremplir" open={open} onToggle={setOpen} count={[many(review.kept.length, "prête", "prêtes"), wait ? `${wait} à confirmer` : "", unmapped.length ? `${unmapped.length} sans question` : ""].filter(Boolean).join(", ")}>
        <ul className="wr-answers">{items.filter((i) => !i.identity).sort((a, b) => ["OPEN", "LATER"].includes(review.stateOf(b)) - ["OPEN", "LATER"].includes(review.stateOf(a))).map((i) => <AnswerRow key={i.factId} item={i} review={review} questions={questions} family={form.family} names={names} onSource={onSource} row={rows[review.decisions[i.factId]?.question_id || i.questionId]} />)}</ul>
        <Suggestions list={suggestions} chosen={chosen} setChosen={setChosen} />
        <Prescriptions list={offered} left={left} setLeft={setLeft} />
        <Comparison rows={(state.data?.comparison || []).filter((r) => existing || r.state === "NEW")} skip={existing ? [] : [...shownQuestions, "Q-W01", "Q-W02"]} />
        {state.data?.progress && <p className="di-muted" data-work-progress>Après validation : {state.data.progress.answered} questions renseignées sur {state.data.progress.total}.</p>}</Fold>
      <Fold id="impacts" title="Utilité et conséquences métier" count={form.family ? changesCount(state) : "type à préciser"}>{form.family ? <ChangesList state={state} limit={3} /> : <p className="di-muted">Choisissez le type d’ouvrage pour calculer les modifications.</p>}</Fold>
      <SourceFold proposal={proposal} names={names} onSource={onSource} /></div></div>
    <div className="di-actions">
      <button type="button" className="di-btn is-primary" data-work-confirm disabled={busy || !form.family || !form.name.trim()} onClick={() => submit(proposal.same.length > 0)}><Check size={15} />{existing ? (wait ? "Compléter avec les réponses confirmées" : "Compléter l’ouvrage") : wait ? "Créer l’ouvrage avec les réponses confirmées" : "Valider et créer l’ouvrage"}</button>
      <button type="button" className="di-btn" data-work-edit aria-expanded={editing && more} onClick={() => { setEditing(!(editing && more)); setMore(true); }}><Pencil size={14} />Modifier</button>
      <button type="button" className="di-btn is-quiet" data-work-reject disabled={busy} onClick={() => act({ url: "/work-proposals/reject", body: { fact_ids: proposal.factIds }, kind: "reject", label: proposal.name })}><X size={14} />Rejeter</button><More open={more} onClick={() => setMore(!more)} /></div>
  </li>;
}

/** Prestation complémentaire, caractéristique, mise en œuvre, interface, prestation non couverte : à rattacher, à garder ou à rejeter. */
function LooseCard({ proposal, works, natures, questions, families, base, names, onSource, busy, act, onMerge, onPromote, revision, hidden, picker }) {
  const card = useRef(null), review = useReview(proposal.items);
  const nature = proposal.nature, uncovered = nature.code === "UNCOVERED";
  const [mode, setMode] = useState(""), [targets, setTargets] = useState([]), [near, setNear] = useState("");
  const [chosen, setChosen] = useState([]), [keepText, setKeepText] = useState(["COMPLEMENTARY", "INTERFACE", "IMPLEMENTATION", "UNCOVERED"].includes(nature.code)), [apart, setApart] = useState(false), [shown, setShown] = useState(0);
  const [open, setOpen, goAnswers] = useAnswers(card), [more, setMore] = useState(false);
  const first = targets[Math.min(shown, Math.max(0, targets.length - 1))];
  const body = { fact_ids: proposal.factIds, accept_incoherence: targets.some(incoherent), decisions: review.payload, suggestions: suggestionBody(proposal.suggestions, chosen), complements: keepText ? [complementOf(proposal, apart)] : [] };
  const [ref, state] = useChanges(mode === "attach" && first ? { url: `${base}/work-proposals/changes`, body: { ...body, name: proposal.name, family: first.family, location: null, lot_id: first.lotId, work_id: first.workId } } : null, JSON.stringify([body, first?.workId, mode, revision]));
  const rows = Object.fromEntries((state.data?.comparison || []).map((r) => [r.questionId, r])), wait = review.waiting.length;
  const suggestionConflict = Object.fromEntries(Object.entries(rows).filter(([q, r]) => r.state === "CONFLICT" && proposal.suggestions.some((s) => s.questionId === q)));
  const simple = (url, extra, kind) => act({ url, body: { id: proposal.id, ...extra }, kind, label: proposal.name });
  // 1065 : prestation personnalisée — un ouvrage sans questionnaire, dont la prescription reprend le texte du document
  const sourceLabel = [names?.[proposal.source?.documentId] || "", proposal.source?.page ? `p. ${proposal.source.page}` : ""].filter(Boolean).join(", ");
  const [custom, setCustom] = useState({ name: proposal.name || "", location: proposal.location || "", text: proposal.body || proposal.source?.excerpt || "", unit: "forfait" });
  const createCustom = () => act({ url: "/work-candidates/create", body: { fact_ids: proposal.factIds, name: custom.name.trim(), family: "prestation_perso", location: custom.location.trim() || null, custom_text: custom.text.trim(), custom_unit: custom.unit, custom_source: sourceLabel || null, validate_facts: true, decisions: review.payload }, kind: "create", label: custom.name.trim() });
  const confirm = () => {
    if (mode === "own") return onPromote(proposal.id);
    if (mode === "near") return onMerge(proposal, near, { keepText, apart });
    return act({ url: "/work-proposals/attach-to", body: { ...body, lot_id: targets[0].lotId, work_id: targets[0].workId, also: targets.slice(1).map((t) => ({ lot_id: t.lotId, work_id: t.workId })) }, kind: "attach" }, state.data?.changes?.length || 0, state.data);
  };
  const can = mode === "own" || (mode === "near" && near) || (mode === "attach" && targets.length);
  const answerCount = proposal.items.filter((i) => !i.identity).length;
  const option = (value, label) => <label><input type="radio" name={`m-${proposal.id}`} checked={mode === value} data-loose-mode={value} onChange={() => setMode(value)} /><span>{label}</span></label>;
  return <li ref={(n) => { ref.current = n; card.current = n; }} hidden={hidden} className="di-card is-loose" data-work-candidate={proposal.id} data-work-kind={proposal.kind} data-work-nature={nature.code} data-work-facts={proposal.factIds.join(" ")} data-work-article={proposal.article || ""} data-deferred={proposal.deferred || undefined}>
    <div className="di-head">{picker}<div><h4 data-work-title>{proposal.name}</h4><p className="di-sub" data-nature-label>{[nature.label, proposal.phase, proposal.article && !proposal.article.includes("§") && `article ${proposal.article}`, proposal.location].filter(Boolean).join(" · ")}</p><SourceLink proposal={proposal} onSource={onSource} /></div><em className="di-chip is-check" data-card-status>{proposal.deferred ? "Gardée pour plus tard" : "À rattacher"}</em></div>
    {proposal.concerned?.length > 0 && <p className="di-muted" data-loose-concerned>Concerne : {proposal.concerned.map((w) => w.label).join(", ")}</p>}
    <div className="di-details" hidden={!more}>
    <p className="di-muted" data-nature-reason>{nature.reason}{uncovered ? " Son contenu peut être conservé dans le projet, avec sa source." : ""}</p>
    {wait > 0 && <Need data-work-waiting action={<button type="button" className="link-button" data-work-waiting-open onClick={goAnswers}>Voir</button>}>{wait > 1 ? `${wait} réponses restent à confirmer.` : "1 réponse reste à confirmer."}</Need>}
    <div className="wr-treat" role="group" aria-label="Que faire de cette information ?" data-loose-treatment>
      {option("attach", "Compléter un ouvrage existant")}
      {proposal.targets.length > 0 && option("near", "L’ajouter à un ouvrage proposé plus haut, pas encore créé")}
      {!uncovered && nature.code !== "IMPLEMENTATION" && option("own", "C’est un ouvrage à part entière")}
      {option("custom", "Créer une prestation personnalisée")}</div>
    {mode === "custom" && <div className="di-create" data-custom-work-form>
      <label>Nom de la prestation<input data-custom-work-name value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} /></label>
      <label>Localisation <small className="di-muted">(facultative)</small><input data-custom-work-location value={custom.location} onChange={(e) => setCustom({ ...custom, location: e.target.value })} /></label>
      <label>Prescription reprise du document<textarea rows={5} data-custom-work-text value={custom.text} onChange={(e) => setCustom({ ...custom, text: e.target.value })} /></label>
      <label>Unité de chiffrage<select data-custom-work-unit value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: e.target.value })}>{["forfait", "u", "m²", "ml", "ens"].map((u) => <option key={u}>{u}</option>)}</select></label>
      {sourceLabel && <small className="di-muted" data-custom-work-source>Source : {sourceLabel}</small>}
      <p className="di-muted" data-custom-work-effects>Conséquences : la prestation apparaît dans la liste des ouvrages du lot, avec un article CCTP qui reprend cette prescription et sa source (à vérifier), et un poste à chiffrer dans la DPGF. Elle n’a pas de questionnaire Calepin.</p>
      <div className="di-actions"><button type="button" className="di-btn is-primary" data-custom-work-confirm disabled={busy || !custom.name.trim() || !custom.text.trim()} onClick={createCustom}><Check size={15} />Créer la prestation</button></div></div>}
    {mode === "attach" && <TargetPicker base={base} factIds={proposal.factIds} value={targets} onChange={setTargets} multiple revision={revision} />}
    {mode === "near" && <label className="di-ask">Ouvrage proposé<select value={near} data-loose-target onChange={(e) => setNear(e.target.value)}><option value="">Choisir…</option>
      {proposal.targets.some((t) => t.near) && <optgroup label="Même chapitre du document">{proposal.targets.filter((t) => t.near).map((t) => <option key={t.proposalId} value={t.proposalId}>{t.label}</option>)}</optgroup>}
      {proposal.targets.some((t) => !t.near) && <optgroup label="Autres ouvrages proposés">{proposal.targets.filter((t) => !t.near).map((t) => <option key={t.proposalId} value={t.proposalId}>{t.label}</option>)}</optgroup>}</select></label>}
    {mode === "attach" && targets.length > 0 && <div className="wr-suggest" data-loose-preview>
      <label><input type="checkbox" checked={keepText} data-loose-keep-text onChange={() => setKeepText(!keepText)} /><span>Écrire cette prestation dans l’article de l’ouvrage</span></label>
      {keepText && <label><input type="checkbox" checked={apart} data-loose-apart onChange={() => setApart(!apart)} /><span>La chiffrer à part : un poste séparé dans la DPGF</span></label>}
      <Suggestions list={proposal.suggestions} chosen={chosen} setChosen={setChosen} />
      {targets.length > 1 && <p>Aperçu pour {targets.map((t, i) => <button type="button" key={t.workId} className="link-button" aria-pressed={i === shown} onClick={() => setShown(i)}>{t.label}</button>)}</p>}
      {Object.values(suggestionConflict).map((r) => <Need key={r.questionId}>« {r.label} » : réponse actuelle « {r.current} » conservée. Décochez la proposition, ou modifiez la réponse dans le questionnaire.</Need>)}
      {state.error ? <p className="di-warn" role="alert">{state.error}</p> : <Comparison rows={state.data?.comparison} />}
      {state.data?.progress && <p className="di-muted">Après validation : {state.data.progress.answered} questions renseignées sur {state.data.progress.total}.</p>}
      {state.data?.newQuestions?.length > 0 && <p className="di-muted" data-new-questions>Nouvelles questions à renseigner : {state.data.newQuestions.join(" ; ")}</p>}</div>}
    <div>
      {answerCount > 0 && <Fold id="answers" title="Réponses à préremplir" count={many(answerCount, "information lue", "informations lues")} open={open} onToggle={setOpen}>
        <ul className="wr-answers">{proposal.items.filter((i) => !i.identity).map((i) => <AnswerRow key={i.factId} item={i} review={review} questions={questions} family={first?.family} names={names} onSource={onSource} row={rows[i.questionId]} />)}</ul></Fold>}
      <Fold id="impacts" title="Utilité et conséquences métier" count={mode === "attach" && first ? changesCount(state) : "selon l’ouvrage choisi"}>{mode === "attach" && first ? <ChangesList state={state} limit={3} /> : <p className="di-muted">Choisissez d’abord l’ouvrage concerné.</p>}</Fold>
      <SourceFold proposal={proposal} names={names} onSource={onSource} /></div>
    <div className="wr-nature">Ce n’est pas la bonne nature ? <select value={nature.code} aria-label="Nature de la prestation" data-nature-select disabled={busy} onChange={(e) => simple("/work-proposals/mark", { nature: e.target.value }, "mark")}>{natures.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}</select></div>
    {["UNCOVERED", "TO_ARBITRATE"].includes(nature.code) && !mode && <p className="di-muted" data-loose-keep-effect>« Conserver comme référence uniquement » : aucun effet sur le CCTP, la DPGF ni le Planning ; l’information et sa source restent consultables dans Documents.</p>}
    </div>
    <div className="di-actions">
      {!more && <button type="button" className="di-btn is-primary" data-loose-open onClick={() => setMore(true)}>Rattacher…</button>}
      {more && mode !== "custom" && (mode || !uncovered) && <button type="button" className="di-btn is-primary" data-loose-confirm disabled={busy || !can || Boolean(mode === "attach" && state.error)} onClick={confirm}><Check size={15} />{mode === "own" ? "Préparer cet ouvrage" : "Rattacher"}</button>}
      {["UNCOVERED", "TO_ARBITRATE"].includes(nature.code) && <button type="button" className={`di-btn${uncovered && !mode && more ? " is-primary" : ""}`} data-loose-keep disabled={busy} onClick={() => simple("/work-proposals/keep", { fact_ids: proposal.factIds }, "keep")}><Archive size={14} />Conserver comme référence uniquement</button>}
      <button type="button" className="di-btn" data-loose-later disabled={busy} onClick={() => simple("/work-proposals/mark", { deferred: !proposal.deferred }, proposal.deferred ? "mark" : "defer")}><Clock size={14} />{proposal.deferred ? "Traiter maintenant" : "Traiter plus tard"}</button>
      <button type="button" className="di-btn is-quiet" data-work-reject disabled={busy} onClick={() => act({ url: "/work-proposals/reject", body: { fact_ids: proposal.factIds }, kind: "reject", label: proposal.name })}><X size={14} />Rejeter</button><More open={more} onClick={() => setMore(!more)} /></div>
  </li>;
}

/** Répartition unique des propositions : les compteurs de l'écran et les listes viennent d'ici. */
export function splitProposals(proposals, merged, promoted) {
  const list = (proposals?.proposals || []).filter((p) => !merged[p.id]), isWork = (p) => promoted.includes(p.id) || p.nature.code === "AUTONOMOUS";
  return { works: list.filter(isWork), loose: list.filter((p) => !isWork(p) && !p.deferred), later: list.filter((p) => !isWork(p) && p.deferred), kept: proposals?.kept || [] };
}

export function WorkCandidates({ linkedTo = () => [], isLinked = () => false, onTarget = () => {}, mode = "status", existing = [], ready = null, cardsOf = () => null, countOf = () => 0, conflictsOf = () => null, between = null, openSource, error, store, section, extra = null, extraCount = 0, shows = () => true, agencyMatches = {}, proposals, promoted, onPromote, merged, setMerged, base, names, onSource, busy, act, revision }) {
  const all = proposals?.proposals || [];
  const { works, loose, later, kept } = splitProposals(proposals, merged, promoted), seen = (list) => list.filter(shows).length;
  const extrasOf = (id) => all.filter((p) => merged[p.id]?.to === id).map((p) => ({ proposal: p, ...merged[p.id] }));
  const [forms, setForms] = useState({}), [selection, setSelection] = useState([]), [group, setGroup] = useState(false);
  const onForm = (id, body) => setForms((f) => ({ ...f, [id]: body }));
  const eligible = works.filter((p) => forms[p.id] && shows(p)).map((p) => p.id), chosen = selection.filter((id) => eligible.includes(id));
  const toggle = (id) => setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  // SCAN-13 : article recopié d'une phase à l'autre. Une carte corrigée à la main reste à part, comme sur le serveur.
  const twinOf = (id) => { const { twin } = works.find((p) => p.id === id), f = forms[id]; return !twin || f.agency || Object.keys(f.decisions || {}).length ? id : JSON.stringify([twin, f.name, f.family, f.suggestions.map((s) => [s.question_id, s.answer]).sort(), [...f.prescriptions].sort(), f.complements]); };
  const distinct = new Set(chosen.map(twinOf)).size, copies = chosen.length - distinct, total = group && copies ? distinct : chosen.length;
  const createMany = async () => { if (await act({ url: "/work-candidates/create-many", body: { works: chosen.map((id) => forms[id]), group: group && copies > 0 }, kind: "createMany" })) setSelection([]); };
  // SCAN-16 : prestations sans questionnaire, reprises à plusieurs. Une plus-value va aux ouvrages qu'elle nomme ; les autres gardent le texte entier de leur article.
  const [looseIds, setLooseIds] = useState([]), [looseGroup, setLooseGroup] = useState(true);
  const pickable = loose.filter((p) => shows(p) && (p.custom || p.concerned?.length)), picked = pickable.filter((p) => looseIds.includes(p.id));
  const plus = picked.filter((p) => p.concerned?.length), alone = picked.filter((p) => !p.concerned?.length && p.custom);
  const aloneCount = looseGroup ? new Set(alone.map((p) => p.customTwin || p.id)).size : alone.length, aloneCopies = alone.length - new Set(alone.map((p) => p.customTwin || p.id)).size;
  const attachPlus = async () => { if (await act({ url: "/work-proposals/attach-many", kind: "attachMany", body: { items: plus.map((p) => ({ fact_ids: p.factIds, lot_id: p.concerned[0].lotId, work_id: p.concerned[0].workId, also: p.concerned.slice(1).map((w) => ({ lot_id: w.lotId, work_id: w.workId })), complements: [complementOf(p, true)] })) } })) setLooseIds([]); };
  const createAlone = async () => { if (await act({ url: "/work-candidates/create-many", kind: "createMany", body: { group: looseGroup && aloneCopies > 0, works: alone.map((p) => ({ fact_ids: p.factIds, name: p.name, family: "prestation_perso", location: p.location || null, custom_text: p.body, custom_unit: "forfait", custom_source: [names?.[p.source?.documentId] || "", p.article && !p.article.includes("§") ? `article ${p.article}` : "", p.source?.page ? `p. ${p.source.page}` : ""].filter(Boolean).join(", ") || null, validate_facts: true })) } })) setLooseIds([]); };
  const byWork = mode === "work";
  const [openId, setOpenId] = useState(""), [existingIds, setExistingIds] = useState([]);
  const fillable = existing.filter((p) => p.visible && ready?.chosenOf(p).length), fill = fillable.filter((p) => existingIds.includes(p.workId));
  const fillMany = async () => { if (await ready.apply(fill.flatMap((p) => ready.chosenOf(p)))) setExistingIds([]); };
  const everything = eligible.length + fillable.length, picks = chosen.length + fill.length;
  const lots = [...new Set([...(works.length ? [proposals.lotId] : []), ...existing.map((p) => p.lotId)])];
  const lotName = (id) => (id === proposals?.lotId && proposals?.lotLabel) || existing.find((p) => p.lotId === id)?.lotLabel || "Ouvrages";
  const workItem = (p) => <WorkItem key={p.id} mode={mode} store={store} onTarget={onTarget} hidden={!shows(p) || (byWork && isLinked(p))} proposal={p} matches={agencyMatches[p.id]} selected={chosen.includes(p.id)} onSelect={() => toggle(p.id)} onForm={onForm} merged={extrasOf(p.id)} onUnmerge={(id) => setMerged((m) => { const n = { ...m }; delete n[id]; return n; })} lotLabel={proposals.lotLabel} lotId={proposals.lotId} conflict={byWork ? conflictsOf(p) : null} open={openId === p.id} setOpen={setOpenId} openSource={openSource} error={error} {...shared} />;
  const twins = copies > 0 && <fieldset className="di-twins" data-work-twins><legend>{many(copies, "ouvrage est recopié à l’identique", "ouvrages sont recopiés à l’identique")} dans une autre phase ou un autre chapitre :</legend>
    <label><input type="radio" name="work-twins" checked={!group} data-twins-apart onChange={() => setGroup(false)} /><span><b>Un ouvrage par phase</b> ({chosen.length} ouvrages) : quantités et réponses propres à chaque phase</span></label>
    <label><input type="radio" name="work-twins" checked={group} data-twins-group onChange={() => setGroup(true)} /><span><b>Regrouper les identiques</b> ({many(distinct, "ouvrage", "ouvrages")}) : un seul questionnaire, avec les lieux de toutes les phases</span></label></fieldset>;
  const createButton = chosen.length > 0 && <button type="button" className="di-btn is-primary" data-work-create-many disabled={busy} onClick={createMany}><Check size={15} />{total > 1 ? `Créer les ${total} ouvrages` : "Créer l’ouvrage sélectionné"}</button>;
  const shared = { base, names, onSource, busy, act, revision, questions: proposals?.questions, families: proposals?.families || [] };
  // seuls les ouvrages réellement proposés peuvent recevoir une prestation
  const near = (p) => ({ ...p, targets: (p.targets || []).filter((t) => works.some((w) => w.id === t.proposalId)) });
  const looseCard = (p) => <LooseCard key={p.id} picker={pickable.length > 1 && pickable.includes(p) ? <input type="checkbox" checked={looseIds.includes(p.id)} aria-label={`Sélectionner ${p.name}`} data-loose-select onChange={() => setLooseIds((l) => (l.includes(p.id) ? l.filter((x) => x !== p.id) : [...l, p.id]))} /> : null} hidden={!shows(p)} proposal={near(p)} natures={proposals.natures} onPromote={onPromote} onMerge={(from, to, how) => { setMerged((m) => ({ ...m, [from.id]: { to, ...how } })); inScreen(document.querySelector(`[data-work-candidate="${to}"]`)); }} {...shared} />;
  return <>
    {byWork && lots.map((lot) => { const mine = lot === proposals?.lotId ? works : [], own = existing.filter((p) => p.lotId === lot), count = seen(mine.filter((p) => !isLinked(p))) + own.filter((p) => p.visible).length; return <CategorySection key={lot} {...section(`lot-${lot}`, count)} title={lotName(lot)} tone="info" summary={<small>{many(count, "ouvrage identifié", "ouvrages identifiés")}</small>} data-work-lot={lot}>
      {lot === lots[0] && everything > 1 && <div className={`di-bulk${picks ? " is-active" : ""}`} data-work-bulk><label><input type="checkbox" data-work-select-all checked={picks === everything} onChange={() => { const all = picks !== everything; setSelection(all ? eligible : []); setExistingIds(all ? fillable.map((p) => p.workId) : []); }} /> Tout sélectionner ({everything})</label>
        {createButton}{fill.length > 0 && <button type="button" className={`di-btn${chosen.length ? "" : " is-primary"}`} data-work-fill-many disabled={ready.busy} onClick={fillMany}>Compléter {many(fill.length, "ouvrage existant", "ouvrages existants")}</button>}
        {twins}{picks > 0 && <small>Seules les réponses cochées dans chaque fiche sont reprises.</small>}</div>}
      <ul className="wo-list">{own.map((p) => <ExistingRow key={p.workId} part={p} articles={linkedTo(p.workId)} ready={ready} cards={openId === p.workId ? cardsOf(p.workId) : null} cardCount={countOf(p.workId)} hidden={!p.visible} lotLabel={lotName(lot)} questions={proposals?.questions} openSource={openSource} selected={existingIds.includes(p.workId)} onSelect={() => setExistingIds((l) => (l.includes(p.workId) ? l.filter((x) => x !== p.workId) : [...l, p.workId]))} open={openId === p.workId} setOpen={setOpenId} error={error} />)}{mine.map(workItem)}</ul></CategorySection>; })}
    {byWork && between}
    {!byWork && works.length > 0 && <CategorySection {...section("works", seen(works))} title="Ouvrages identifiés" tone="info" hint="Rien n’est créé sans votre accord. Les réponses déduites restent à confirmer." data-work-candidates>
      {eligible.length > 1 && <div className={`di-bulk${chosen.length ? " is-active" : ""}`} data-work-bulk><label><input type="checkbox" data-work-select-all checked={chosen.length === eligible.length} onChange={() => setSelection(chosen.length === eligible.length ? [] : eligible)} /> Sélectionner les ouvrages prêts ({eligible.length})</label>
        {createButton}{twins}
        {eligible.length < works.length && <small>Les autres attendent une précision : type d’ouvrage, conflit ou ouvrage déjà présent dans le projet.</small>}</div>}
      <ul className="di-list">{works.map(workItem)}</ul></CategorySection>}
    {loose.length + extraCount > 0 && <CategorySection {...section("loose", seen(loose) + extraCount)} title="Prestations et informations à rattacher" tone="warn" hint="Ce ne sont pas des ouvrages à part entière, ou Calepin ne sait pas encore à quel ouvrage elles appartiennent." data-loose-group>
      {pickable.length > 1 && <div className={`di-bulk${picked.length ? " is-active" : ""}`} data-loose-bulk><label><input type="checkbox" data-loose-select-all checked={picked.length === pickable.length} onChange={() => setLooseIds(picked.length === pickable.length ? [] : pickable.map((p) => p.id))} /> Tout sélectionner ({pickable.length})</label>
        {plus.length > 0 && <button type="button" className="di-btn is-primary" data-loose-attach-many disabled={busy} onClick={attachPlus}><Check size={15} />Rattacher {many(plus.length, "plus-value", "plus-values")} aux ouvrages concernés</button>}
        {alone.length > 0 && <button type="button" className={`di-btn${plus.length ? "" : " is-primary"}`} data-loose-create-many disabled={busy} onClick={createAlone}>Créer {many(aloneCount, "prestation personnalisée", "prestations personnalisées")}</button>}
        {alone.length > 0 && aloneCopies > 0 && <label><input type="checkbox" checked={looseGroup} data-loose-group-twins onChange={() => setLooseGroup(!looseGroup)} /> Regrouper les textes identiques des différentes phases</label>}
        {alone.length > 0 && <small>Une prestation personnalisée garde tout le texte de son article, sa localisation et sa source. Elle a son article CCTP et son poste DPGF, sans questionnaire.</small>}
        {alone.some((p) => /plus[- ]?value/i.test(p.name)) && <small data-loose-plus-hint>Pour rattacher une plus-value, créez d’abord les ouvrages de son chapitre.</small>}</div>}
      {extra}{loose.length > 0 && <ul className="di-list">{loose.map(looseCard)}</ul>}</CategorySection>}
    {later.length > 0 && <CategorySection {...section("later", seen(later))} title="Gardées pour plus tard" tone="ref" data-later-group><ul className="di-list">{later.map(looseCard)}</ul></CategorySection>}
    {kept.length > 0 && <CategorySection {...section("kept", seen(kept))} title="Prestations conservées sans questionnaire" tone="ref" hint="Calepin n’a pas encore de questionnaire pour elles : elles n’apparaissent ni dans le CCTP ni dans la DPGF." data-kept-group>
      <ul className="di-list">{kept.map((k) => <li key={k.id} hidden={!shows(k)} className="di-card" data-kept={k.id}><div className="di-head"><div><h4>{k.name}</h4><p className="di-sub">{k.natureLabel}</p></div></div>
        {k.characteristics.length > 0 && <table className="di-table"><tbody>{k.characteristics.map((c, i) => <tr key={i}><th>{c.label}</th><td>{c.value}</td></tr>)}</tbody></table>}
        <Fold id="source" title="Source documentaire" count={k.source?.page ? `page ${k.source.page}` : null}><SourceRef source={k.source} names={names} article={k.article} onOpen={() => onSource(k.factIds[0])} />{k.text && <div className="wr-body" tabIndex={0}>{k.text}</div>}</Fold>
        <div className="di-actions"><button type="button" className="di-btn" data-kept-restore disabled={busy} onClick={() => act({ url: "/work-proposals/keep", body: { id: k.id, restore: true }, kind: "mark", label: k.name })}>Reprendre cette prestation</button></div></li>)}</ul></CategorySection>}
  </>;
}
