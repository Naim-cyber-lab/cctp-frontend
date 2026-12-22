import { Check, Pencil, X } from "lucide-react";
import { useState } from "react";
import { ChangesList, useChanges } from "./DocumentChanges";

// 1042 §10-11 — ouvrages identifiés dans les documents : créer, compléter un ouvrage existant, corriger ou rejeter. Un matériau ou un titre général n'est jamais
// présenté comme un ouvrage : on demande à quel ouvrage il appartient. L'ouvrage est créé dans le vrai questionnaire, comme une création manuelle.
const Source = ({ source, names, onSource, factId }) => source?.documentId
  ? <button type="button" className="di-source" data-work-source onClick={() => onSource(factId)}>{names[String(source.documentId)] || "Document"}{source.page ? ` · page ${source.page}` : ""}</button> : null;

function WorkCard({ proposal, merged, onUnmerge, lotLabel, lotId, families, base, names, onSource, busy, act, onNavigate, revision }) {
  const extra = merged.flatMap((m) => m.items);
  const factIds = [...proposal.factIds, ...merged.flatMap((m) => m.factIds)];
  const items = [...proposal.items, ...extra];
  const [form, setForm] = useState({ name: proposal.name, family: proposal.family || "", location: proposal.location || "" });
  const [editing, setEditing] = useState(!proposal.family);
  const [target, setTarget] = useState(proposal.same[0]?.workId || "");
  const existing = proposal.matches.find((w) => w.workId === target);
  const body = { fact_ids: factIds, name: form.name || proposal.name, family: form.family || null, location: form.location || null, lot_id: existing?.lotId || lotId, work_id: existing?.workId || null };
  const [ref, state] = useChanges(form.family ? { url: `${base}/work-proposals/changes`, body } : null, JSON.stringify([body, revision]));
  const mapped = items.filter((i) => i.questionId), other = items.filter((i) => !i.questionId);
  const family = families.find((f) => f.id === form.family)?.label;
  const submit = (confirm = false) => act(existing
    ? { url: "/work-proposals/attach-to", body: { fact_ids: factIds, lot_id: existing.lotId, work_id: existing.workId }, kind: "attach" }
    : { url: "/work-candidates/create", body: { ...body, work_id: undefined, validate_facts: true, confirm_duplicate: confirm }, kind: "create" }, state.data?.changes?.length || 0);
  return <li ref={ref} className="di-card di-work" data-work-candidate={proposal.id} data-work-kind="WORK">
    <div className="di-head"><div><h4 data-work-title>{form.name}</h4><p className="di-sub">{[lotLabel, family || "type à préciser", form.location].filter(Boolean).join(" · ")}</p></div><Source source={proposal.source} names={names} onSource={onSource} factId={proposal.factIds[0]} /></div>
    {editing && <div className="di-form" data-work-form>
      <label>Nom de l’ouvrage<input value={form.name} maxLength={160} data-work-name onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Type d’ouvrage<select value={form.family} data-work-family onChange={(e) => setForm({ ...form, family: e.target.value })}><option value="">Choisir…</option>{families.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
      <label>Localisation<input value={form.location} placeholder="Non connue" data-work-location onChange={(e) => setForm({ ...form, location: e.target.value })} /></label></div>}
    <div className="di-block"><h5>Questions qui seront renseignées</h5>
      <table className="di-table"><tbody>
        <tr data-work-answer="Q-W01"><th>Nom de l’ouvrage</th><td>{existing ? existing.label.split("›").pop().trim() : form.name}</td></tr>
        {mapped.map((i) => <tr key={i.factId} data-work-answer={i.questionId}><th>{i.label}</th><td>{i.answer}{i.reliability.code !== "EXPLICIT" && <em className="di-flag" title={i.reliability.reason || ""}>{i.reliability.label}</em>}</td></tr>)}
        {[proposal, ...merged].flatMap((m) => m.opened || []).filter((o, i, all) => all.findIndex((x) => x.questionId === o.questionId && x.answer === o.answer) === i).map((o) => <tr key={o.questionId + o.answer} data-work-opened={o.questionId}><th>{o.label}</th><td>{o.answer}</td></tr>)}
      </tbody></table>
      {other.length > 0 && <p className="di-muted" data-work-unmapped>Gardé comme référence, sans question correspondante : {other.map((i) => `${i.label} (${i.answer})`).join(", ")}.</p>}
      {merged.map((m) => <p key={m.id} className="di-muted" data-work-merged>Inclut « {m.name} ». <button type="button" className="link-button" onClick={() => onUnmerge(m.id)}>Retirer</button></p>)}</div>
    {form.family && <div className="di-block"><h5>Modifications dans les livrables</h5><ChangesList state={state} onNavigate={onNavigate} /></div>}
    {proposal.matches.length > 0 && <div className="di-choice" role="group" aria-label="Destination" data-work-destination>
      <label><input type="radio" name={proposal.id} checked={!target} data-work-new onChange={() => setTarget("")} /> Créer un nouvel ouvrage</label>
      {proposal.matches.map((w) => <label key={w.workId}><input type="radio" name={proposal.id} checked={target === w.workId} data-work-attach={w.workId} onChange={() => setTarget(w.workId)} /> Compléter « {w.label.split("›").pop().trim()} »{proposal.same.some((s) => s.workId === w.workId) ? " (nom proche)" : ""}</label>)}</div>}
    {state.data?.conflicts > 0 && <p className="di-warn" data-work-conflicts>{state.data.conflicts} réponse{state.data.conflicts > 1 ? "s" : ""} différente{state.data.conflicts > 1 ? "s" : ""} déjà saisie{state.data.conflicts > 1 ? "s" : ""} dans cet ouvrage : elle{state.data.conflicts > 1 ? "s" : ""} ne sera pas écrasée, vous choisirez ensuite.</p>}
    {!existing && proposal.same.length > 0 && <p className="di-warn" data-work-duplicate>Un ouvrage au nom proche existe déjà : créez un second ouvrage seulement si c’en est bien un autre.</p>}
    <div className="di-actions">
      <button type="button" className="di-btn is-primary" data-work-confirm disabled={busy || !form.family || !form.name.trim()} onClick={() => submit(proposal.same.length > 0)}><Check size={15} />{existing ? "Compléter l’ouvrage" : "Créer l’ouvrage"}</button>
      <button type="button" className="di-btn" data-work-edit aria-expanded={editing} onClick={() => setEditing(!editing)}><Pencil size={14} />Corriger</button>
      <button type="button" className="di-btn is-quiet" data-work-reject disabled={busy} onClick={() => act({ url: "/work-proposals/reject", body: { fact_ids: proposal.factIds }, kind: "reject", label: proposal.name })}><X size={14} />Rejeter</button></div>
  </li>;
}

function LooseCard({ proposal, works, names, onSource, busy, act, onMerge, onPromote }) {
  const [choice, setChoice] = useState("");
  const characteristic = proposal.kind === "CHARACTERISTIC";
  const near = proposal.targets.filter((t) => t.near), far = proposal.targets.filter((t) => !t.near);
  const confirm = () => {
    if (choice === "own") return onPromote(proposal.id);
    const [kind, a, b] = choice.split("|");
    if (kind === "p") return onMerge(proposal, a);
    return act({ url: "/work-proposals/attach-to", body: { fact_ids: proposal.factIds, lot_id: a, work_id: b }, kind: "attach" }, 0);
  };
  return <li className="di-card is-loose" data-work-candidate={proposal.id} data-work-kind={proposal.kind}>
    <div className="di-head"><div><h4>{proposal.name}</h4><p className="di-sub">{characteristic ? "Caractéristique d’un ouvrage, pas un ouvrage à elle seule" : "Titre général du document, pas un ouvrage précis"}</p></div><Source source={proposal.source} names={names} onSource={onSource} factId={proposal.factIds[0]} /></div>
    {proposal.items.length > 0 && <table className="di-table"><tbody>{proposal.items.map((i) => <tr key={i.factId}><th>{i.label}</th><td>{i.answer}</td></tr>)}</tbody></table>}
    <label className="di-ask">À quel ouvrage appartient cette information ?
      <select value={choice} data-loose-target onChange={(e) => setChoice(e.target.value)}><option value="">Choisir…</option>
        {works.length > 0 && <optgroup label="Ouvrages du projet">{works.map((w) => <option key={w.workId} value={`w|${w.lotId}|${w.workId}`}>{w.label.split("›").pop().trim()}</option>)}</optgroup>}
        {near.length > 0 && <optgroup label="Même chapitre du document">{near.map((t) => <option key={t.proposalId} value={`p|${t.proposalId}`}>{t.label}</option>)}</optgroup>}
        {far.length > 0 && <optgroup label="Autres ouvrages proposés">{far.map((t) => <option key={t.proposalId} value={`p|${t.proposalId}`}>{t.label}</option>)}</optgroup>}
        <option value="own">C’est un ouvrage à part entière</option></select></label>
    <div className="di-actions"><button type="button" className="di-btn is-primary" data-loose-confirm disabled={busy || !choice} onClick={confirm}><Check size={15} />Confirmer</button>
      <button type="button" className="di-btn is-quiet" data-work-reject disabled={busy} onClick={() => act({ url: "/work-proposals/reject", body: { fact_ids: proposal.factIds }, kind: "reject", label: proposal.name })}><X size={14} />Rejeter</button></div>
  </li>;
}

export function WorkCandidates({ proposals, promoted, onPromote, merged, setMerged, base, names, onSource, busy, act, onNavigate, revision }) {
  const taken = new Set(Object.keys(merged));
  const list = (proposals?.proposals || []).filter((p) => !taken.has(p.id));
  const works = list.filter((p) => p.kind === "WORK" || promoted.includes(p.id)), loose = list.filter((p) => !works.includes(p));
  const extrasOf = (id) => (proposals?.proposals || []).filter((p) => merged[p.id] === id);
  const shared = { base, names, onSource, busy, act, onNavigate, revision };
  return <>
    {works.length > 0 && <section className="di-group" data-work-candidates><h3>Ouvrages à valider <span className="di-count">{works.length}</span></h3>
      <p className="di-muted">Rien n’est créé sans votre accord. Un ouvrage validé apparaît aussitôt dans le questionnaire du lot.</p>
      <ul className="di-list">{works.map((p) => <WorkCard key={p.id} proposal={p} merged={extrasOf(p.id)} onUnmerge={(id) => setMerged((m) => { const n = { ...m }; delete n[id]; return n; })} lotLabel={proposals.lotLabel} lotId={proposals.lotId} families={proposals.families} {...shared} />)}</ul></section>}
    {loose.length > 0 && <section className="di-group" data-loose-group><h3>À rattacher à un ouvrage <span className="di-count">{loose.length}</span></h3>
      <ul className="di-list">{loose.map((p) => <LooseCard key={p.id} proposal={p} works={proposals.works || []} onPromote={onPromote} onMerge={(from, to) => { setMerged((m) => ({ ...m, [from.id]: to })); setTimeout(() => document.querySelector(`[data-work-candidate="${to}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }), 80); }} {...shared} />)}</ul></section>}
  </>;
}
