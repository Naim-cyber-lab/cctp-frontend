import { useState } from "react";

const MODULES = [["cctp", "Dans le CCTP"], ["dpgf", "Dans la DPGF"], ["planning", "Dans le planning"], ["control", "Points à vérifier"]];
const TONE = { IMPACT: "is-ok", INFO: "is-new", NONE: "is-warn", BROKEN: "is-warn" };

/** CCTP-IMPACT : ce que chaque réponse produit vraiment, relevé en faisant tourner les moteurs. */
export function QuestionEffects({ question, usage, onOpenBlock }) {
  const [open, setOpen] = useState(false);
  const rows = MODULES.map(([id, title]) => {
    const found = new Map();
    for (const effect of usage.effects.filter((one) => one.module === id)) {
      const text = effect.text.join(" "), key = `${effect.nature}|${text}|${effect.when || ""}`;
      if (!found.has(key)) found.set(key, { ...effect, text, answers: [] });
      if (effect.answer) found.get(key).answers.push(effect.answer);
    }
    const list = [...found.values()], when = list[0]?.when && list.every((one) => one.when === list[0].when) ? list[0].when : "";   // condition commune : dite une seule fois
    return { id, title, list, when };
  }).filter((row) => row.list.length);
  return <div className="lib question-effects" data-question-effects={question.id} data-status={usage.status}>
    <div className="lib-actions"><em className={`lib-status ${TONE[usage.status]}`} data-question-status>{usage.statusLabel}</em>
      {usage.status !== "NONE" && <button type="button" data-question-consequences aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Masquer les conséquences" : "Voir les conséquences"}</button>}</div>
    {open && <div data-question-consequences-list>
      {usage.status === "INFO" && <p className="lib-hint">Cette réponse sert au suivi du projet. Elle n’écrit rien dans les documents.</p>}
      {usage.rules > 0 && <p className="lib-hint">Elle décide aussi de l’affichage de {usage.rules} autre{usage.rules > 1 ? "s" : ""} question{usage.rules > 1 ? "s" : ""} : {usage.ruleIds.join(", ")}.</p>}
      {rows.map((row) => <section key={row.id} data-effects-module={row.id}><h5>{row.title}</h5>{row.when && <p className="lib-hint" data-effects-when>À condition que {row.when}.</p>}<ul>{row.list.map((effect, index) => <li key={index}>
        <b>{effect.answers.length ? effect.answers.map((answer) => `« ${answer} »`).join(", ") : "Votre réponse"}</b> {effect.nature === "REMOVED" ? "retire : " : effect.nature === "MODIFIED" ? "précise : " : "ajoute : "}{effect.text}
        {effect.when && !row.when && <small>À condition que {effect.when}.</small>}
        {onOpenBlock && effect.blockIds?.length > 0 && <button type="button" data-effect-block={effect.blockIds[0]} onClick={() => onOpenBlock(effect.blockIds[0])}>Personnaliser le texte</button>}</li>)}</ul></section>)}
      {usage.missing.length > 0 && <p className="lib-hint" data-effects-missing>Annoncé dans le référentiel, mais pas encore produit par Calepin : {usage.missing.join(", ")}.</p>}
    </div>}
  </div>;
}
