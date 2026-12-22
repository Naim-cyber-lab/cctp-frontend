import { Pencil, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import "./rule-form.css";

/** 1037 — Personnalisation des impacts métier et des règles d'une question, directement depuis la modale.
 *  Une seule source (les règles personnalisées du périmètre « Ce projet » ou « Mon agence ») alimente les onglets Impact métier et Règles.
 *  Le standard Calepin n'est jamais modifié : une règle personnalisée est une PROPOSITION À VÉRIFIER, jamais présentée comme exécutée par un moteur. */

export const DOMAINS = [["cctp", "CCTP"], ["dpgf", "DPGF"], ["planning", "Planning"], ["control", "Contrôles et interfaces"]];
const SCOPE_NAME = { project: "Ce projet", agency: "Mon agence" };
const domainKey = (key) => (key === "interfaces" ? "control" : key);
export const domainName = (key) => (DOMAINS.find(([k]) => k === domainKey(key)) || [null, key])[1];
export const DomainChip = ({ domain }) => <span className="qe-domain" data-domain={domainKey(domain)}>{domainName(domain)}</span>;
const split = (value) => String(value || "").split(";").map((item) => item.trim()).filter(Boolean);
const join = (items) => items.join(" ; ");
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Conditions supplémentaires d'une règle enregistrée (ancien format other/expected + liste more). */
export const conditionsOf = (rule) => [...(rule.other ? [{ other: rule.other, expected: rule.expected || "" }] : []), ...(rule.more || [])];

/** SI … : phrase lisible d'une règle personnalisée. */
const ifText = (rule, labels, questionId) => {
  const answers = split(rule.answer);
  const base = `« ${labels[questionId] || questionId} » ${answers.length ? `= ${answers.map((a) => `« ${a} »`).join(" ou ")}` : "est renseignée"}`;
  return [base, ...conditionsOf(rule).map((c) => `« ${labels[c.other] || c.other} » = ${split(c.expected).map((a) => `« ${a} »`).join(" ou ")}`)].join(" et ");
};

/** Les trois parties d'une règle : condition (SI), action déclenchée (ALORS), conséquences métier. Partagé par les règles Standard et personnalisées. */
export function RuleRows({ cond, then, effects }) {
  return <>
    <div className="qe-row" data-part="if"><span className="qe-key">SI</span><div data-rule-if>{cond}</div></div>
    <div className="qe-row" data-part="then"><span className="qe-key">ALORS</span><div data-rule-then>{then}</div></div>
    <div className="qe-row" data-part="effects"><span className="qe-key">Conséquences</span><div className="qe-domains" data-rule-effects>{effects}</div></div>
  </>;
}

/** État initial du formulaire à partir de ce que la modale demande d'ouvrir : nouvelle règle, domaine seul, variante d'une règle standard ou règle personnalisée existante. */
function toForm(draft) {
  const stored = typeof draft.effect === "string" ? draft : null;
  const standard = draft.rule && !stored ? draft.rule : null;
  const first = standard?.then?.[0];
  const text = stored ? stored.effect : first ? (first.text?.join?.(" ") || first.label || "") : "";
  const conditions = stored ? conditionsOf(stored).map((c) => ({ ...c })) : [];
  return {
    index: stored && draft.index != null ? draft.index : null,
    answers: stored ? split(stored.answer) : standard?.answer ? [standard.answer] : [],
    conditions,
    domains: [domainKey(stored ? stored.module : draft.module || first?.module || "cctp")],
    effect: text,
    fromStandard: Boolean(standard),
  };
}

export function RuleForm({ scope, questionId, projectId, draftRule, setDraftRule, consequences, mode = "rules" }) {
  const { data, loading, refresh } = consequences;
  const [form, setForm] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const [preview, setPreview] = useState(null);
  const seq = useRef(0);
  useEffect(() => { setForm(draftRule ? toForm(draftRule) : null); setPreview(null); }, [draftRule]);
  useEffect(() => { setNotice(""); setError(""); }, [scope]);

  const source = data?.extensions?.[scope] || { revision: 0, rules: [] };
  const rules = source.rules;
  const labels = data?.conditionLabels || {}, optionsOf = (id) => data?.conditionOptions?.[id] || [];
  const ownOptions = data?.options || optionsOf(questionId);
  const perm = data?.permissions || {};
  const canEdit = scope === "project" || Boolean(perm.agency);
  const denied = scope === "agency" && !canEdit ? (perm.hasAgency ? "Seul un administrateur de l’agence peut modifier les règles de l’agence." : "Vous n’êtes membre d’aucune agence : une personnalisation agence n’est pas possible.") : "";
  const endpoint = `/cctps/${projectId}/question-impacts/${encodeURIComponent(questionId)}/extensions`;

  /** Règles enregistrables issues du formulaire : une règle par domaine choisi (à la création). */
  const entries = useMemo(() => !form ? [] : form.domains.map((module) => {
    const [first, ...rest] = form.conditions;
    return { answer: join(form.answers), other: first?.other || "", expected: first?.expected || "", more: rest.map((c) => ({ other: c.other, expected: c.expected })), module, effect: form.effect.trim() };
  }), [form]);
  const incomplete = !form || !form.effect.trim() || !form.domains.length || form.conditions.some((c) => !c.other || !String(c.expected).trim());
  const nextRules = form && (form.index == null ? [...rules, ...entries] : rules.map((r, i) => (i === form.index ? entries[0] : r)));
  const mine = form ? (form.index == null ? entries.map((_, i) => rules.length + i) : [form.index]) : [];

  // Aperçu avant enregistrement : ce que ces règles proposeraient sur CE projet (rien n'est enregistré).
  useEffect(() => {
    if (!form || incomplete || !data) { setPreview(null); return undefined; }
    const n = ++seq.current;
    const timer = setTimeout(() => apiFetch(`${endpoint}/preview`, { method: "POST", body: JSON.stringify({ scope, revision: source.revision, rules: nextRules }) })
      .then((r) => { if (n === seq.current) setPreview({ effects: (r.effects || []).filter((e) => mine.includes(e.index)) }); })
      .catch(() => { if (n === seq.current) setPreview({ error: true }); }), 350);
    return () => clearTimeout(timer);
  }, [JSON.stringify(entries), form?.index, scope, data?.extensions]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!data?.extensions) return null;
  // mises à jour fonctionnelles : plusieurs clics rapprochés ne s’écrasent jamais
  const change = (patch) => setForm((current) => ({ ...current, ...(typeof patch === "function" ? patch(current) : patch) }));
  const toggle = (list, value) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const save = async (next, message) => {
    setBusy(true); setError(""); setNotice("");
    try {
      await apiFetch(endpoint, { method: "PUT", body: JSON.stringify({ scope, revision: source.revision, rules: next }) });
      setDraftRule(null); setForm(null); refresh();
      setNotice(message);
      window.dispatchEvent(new CustomEvent("calepin:impact-changed"));
    } catch (e) { setError(typeof e.detail === "string" ? e.detail : e?.detail?.message || "Enregistrement impossible. Vérifiez vos droits et les conditions."); }
    finally { setBusy(false); }
  };
  const removeAt = (index) => { if (window.confirm("Supprimer cette règle personnalisée ?\n\nLe comportement standard de Calepin n’est pas modifié.")) save(rules.filter((_, i) => i !== index), "Règle supprimée. Les impacts sont recalculés."); };
  const openEditor = (base) => { if (canEdit) setDraftRule(base); };
  const modeWord = mode === "impact" ? ["Impacts personnalisés", "Ajouter un impact"] : ["Règles personnalisées", "Ajouter une règle"];
  const editing = form?.index != null;

  const choices = (options, selected, onToggle, label) => <div className="qe-pills" role="group" aria-label={label}>
    {options.map((option) => <button type="button" key={option} className={`qe-pill sm ${selected.includes(option) ? "on" : ""}`} aria-pressed={selected.includes(option)} data-rule-answer={option} onClick={() => onToggle(option)}>{option}</button>)}</div>;

  return <section className="qe-form" data-qe-mode={mode} data-qe-scope={scope}>
    <header>
      <div className="qe-head-title"><b>{modeWord[0]}</b><span className="qe-count">{SCOPE_NAME[scope]} · {plural(rules.length, "règle")}</span></div>
      <button type="button" className="qe-add" data-rule-add disabled={!canEdit || busy} onClick={() => openEditor({})}>+ {modeWord[1]}</button>
    </header>
    <p className="qe-note">Le standard Calepin reste intact : {scope === "agency" ? "vos règles s’appliquent à tous les projets de l’agence" : "vos règles ne concernent que ce projet"} et s’ajoutent sous forme de propositions à vérifier.</p>
    {denied && <p className="qe-warn" role="note" data-rule-denied>{denied}</p>}
    {rules.map((rule, index) => <article key={index} className="qe-rule" data-edit-rule data-origin={scope} data-custom-rule={index} role="group" aria-label={`Règle personnalisée ${index + 1}`} onClick={() => openEditor({ ...rule, index })}>
      <div className="qe-rule-head"><span className="qe-origin" data-origin={scope}>{SCOPE_NAME[scope]}</span><span className="qe-badge" data-tone="proposed">Proposition à vérifier</span><span className="qe-spacer" />
        {canEdit && <><button type="button" className="qe-edit" data-rule-edit aria-label="Modifier cette règle" title="Modifier" onClick={(e) => { e.stopPropagation(); openEditor({ ...rule, index }); }}><Pencil size={14} aria-hidden="true" /></button>
          <button type="button" className="qe-edit danger" data-rule-delete aria-label="Supprimer cette règle" title="Supprimer" onClick={(e) => { e.stopPropagation(); removeAt(index); }}><Trash2 size={14} aria-hidden="true" /></button></>}</div>
      <RuleRows cond={ifText(rule, labels, questionId)} then={<span><DomainChip domain={rule.module} /> Proposer : {rule.effect}</span>} effects={<DomainChip domain={rule.module} />} />
    </article>)}
    {data.extraEffects?.map((r, i) => <div key={i} className="qe-extra" data-extra-effect>
      <span><span className="qe-origin" data-origin={r.scope}>{r.scope === "agency" ? "Agence" : "Projet"}</span> <span className="qe-badge" data-tone="proposed">Proposition</span> <DomainChip domain={r.module} /></span>
      <span>{r.effect}</span><small className="qe-note">Proposition à vérifier : aucun prix, quantité ou durée n’est créé automatiquement.</small></div>)}
    {!!rules.length && canEdit && <button type="button" className="qe-link danger" data-restore-standard disabled={busy || loading}
      onClick={() => { if (window.confirm(`Retirer toutes les règles personnalisées de cette question pour « ${SCOPE_NAME[scope]} » ?\n\nLe comportement standard de Calepin est rétabli.`)) save([], "Standard Calepin rétabli pour cette question. Les impacts sont recalculés."); }}>Restaurer le standard Calepin</button>}
    {notice && <p className="qe-ok" role="status" data-rule-saved>{notice}</p>}
    {form && <div className="qe-editor" data-rule-editor>
      <b className="qe-title">{editing ? "Modifier la règle" : mode === "impact" ? "Nouvel impact personnalisé" : "Nouvelle règle personnalisée"}</b>
      {form.fromStandard && <p className="qe-note">Variante d’une règle Standard Calepin : le standard n’est pas modifié, votre règle s’y ajoute.</p>}
      <fieldset data-part="if"><legend><span className="qe-key">SI</span> la réponse à cette question est…</legend>
        {ownOptions.length ? choices(ownOptions, form.answers, (o) => change((f) => ({ answers: toggle(f.answers, o) })), "Réponses déclenchantes")
          : <input aria-label="Réponse déclenchante" data-rule-answer-text placeholder="Toute réponse renseignée" value={join(form.answers)} onChange={(e) => change({ answers: split(e.target.value) })} />}
        <small className="qe-note">{form.answers.length ? "La règle se déclenche pour chacune de ces réponses." : "Aucune réponse choisie : la règle se déclenche dès que la question est renseignée."}</small></fieldset>
      <fieldset data-part="and"><legend><span className="qe-key">ET SI</span> une autre réponse correspond (facultatif)</legend>
        {form.conditions.map((c, i) => <div key={i} className="qe-cond" data-rule-condition>
          <div className="qe-cond-head"><select aria-label="Autre question" value={c.other} onChange={(e) => { const other = e.target.value; change((f) => ({ conditions: f.conditions.map((x, j) => (j === i ? { other, expected: "" } : x)) })); }}>
            <option value="">Choisir une question…</option>{Object.entries(labels).filter(([id]) => id !== questionId).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
            <button type="button" className="qe-edit danger" aria-label="Retirer cette condition" title="Retirer cette condition" onClick={() => change((f) => ({ conditions: f.conditions.filter((_, j) => j !== i) }))}><Trash2 size={14} aria-hidden="true" /></button></div>
          {c.other && (optionsOf(c.other).length ? choices(optionsOf(c.other), split(c.expected), (o) => change((f) => ({ conditions: f.conditions.map((x, j) => (j === i ? { ...x, expected: join(toggle(split(x.expected), o)) } : x)) })), "Réponses attendues")
            : <input aria-label="Valeur attendue" placeholder="Valeur attendue" value={c.expected} onChange={(e) => { const value = e.target.value; change((f) => ({ conditions: f.conditions.map((x, j) => (j === i ? { ...x, expected: value } : x)) })); }} />)}</div>)}
        {form.conditions.length < 5 && <button type="button" className="qe-link" data-rule-add-condition onClick={() => change((f) => ({ conditions: [...f.conditions, { other: "", expected: "" }] }))}>+ Ajouter une condition</button>}</fieldset>
      <fieldset data-part="then"><legend><span className="qe-key">ALORS</span> proposer dans {editing ? "le domaine" : "les domaines"}…</legend>
        <div className="qe-pills" role="group" aria-label="Domaines concernés">{DOMAINS.map(([key, name]) => <button type="button" key={key} className={`qe-pill sm ${form.domains.includes(key) ? "on" : ""}`} aria-pressed={form.domains.includes(key)} data-rule-domain={key}
          onClick={() => change((f) => ({ domains: editing ? [key] : (f.domains.includes(key) ? f.domains.filter((d) => d !== key) : [...f.domains, key]) }))}>{name}</button>)}</div>
        <label>Conséquence<textarea aria-label="Conséquence" maxLength={2000} placeholder="Ex. Vérifier la compatibilité du support avant la pose" value={form.effect} onChange={(e) => change({ effect: e.target.value })} /></label></fieldset>
      <section className="qe-preview" data-rule-preview data-state={preview?.effects?.length ? "some" : "none"} aria-live="polite">
        <b>Aperçu avant enregistrement</b>
        <span data-rule-preview-line><span className="qe-key" style={{ marginRight: 6 }}>SI</span>{ifText({ answer: join(form.answers), more: form.conditions.slice(1), other: form.conditions[0]?.other, expected: form.conditions[0]?.expected }, labels, questionId)}</span>
        <span>{form.domains.map((d) => <DomainChip key={d} domain={d} />)} {form.effect.trim() ? `→ ${form.effect.trim()}` : ""}</span>
        {incomplete ? <small className="qe-note">Complétez la conséquence (et les conditions choisies) pour voir ce que la règle proposerait sur ce projet.</small>
          : !preview ? <small className="qe-note">Calcul de l’aperçu…</small>
          : preview.error ? <small className="qe-note">Aperçu indisponible. Vous pouvez tout de même enregistrer.</small>
          : preview.effects.length ? <><small data-rule-preview-count>Avec les réponses actuelles, cette règle proposerait {plural(preview.effects.length, "proposition")} sur ce projet :</small>
              <ul style={{ margin: 0, paddingLeft: 18 }}>{preview.effects.map((e, i) => <li key={i} data-rule-preview-effect>{e.targetLabel} · <DomainChip domain={e.module} /> {e.effect}</li>)}</ul></>
          : <small className="qe-note" data-rule-preview-none>Avec les réponses actuelles, cette règle ne se déclenche nulle part sur ce projet. Elle proposera dès qu’une réponse correspondra.</small>}
        <small className="qe-note">Ce sont des propositions à vérifier : aucun prix, quantité ni durée n’est créé automatiquement.</small>
      </section>
      <footer>
        {editing && canEdit && <button type="button" className="danger" disabled={busy || loading} onClick={() => removeAt(form.index)}>Supprimer</button>}
        <span className="qe-spacer" />
        <button type="button" className="secondary" disabled={busy} onClick={() => setDraftRule(null)}>Annuler</button>
        <button type="button" className="primary" data-save-extension disabled={loading || busy || incomplete || !canEdit}
          onClick={() => save(nextRules, editing ? "Règle modifiée. Les impacts sont recalculés." : form.domains.length > 1 ? `${form.domains.length} règles enregistrées. Les impacts sont recalculés.` : "Règle enregistrée. Les impacts sont recalculés.")}>Enregistrer</button>
      </footer>
    </div>}
    {error && <p className="qe-warn" role="alert" data-rule-error>{error}</p>}
  </section>;
}
