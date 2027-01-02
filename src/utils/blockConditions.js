/** Conditions de déclenchement d'un bloc, telles que le service de rédaction les a lues dans le moteur : mises en mots, jamais réécrites ici. */
export const FAMILIES = { cloison: "cloisons", doublage: "doublages", plafond: "plafonds", gaine: "gaines et coffres", habillage: "habillages", protection_feu: "protections au feu", acoustique: "ouvrages acoustiques", combles: "isolation de combles", enduit: "enduits", demolition_depose: "déposes", installation_provisoire: "installations provisoires" };
export const familyNames = (list) => list.map((one) => FAMILIES[one] || one).join(", ");

/** { mode: ANY | IN | NOT_IN | TEXT, values } → ce que l'on attend comme réponse. */
export const expected = (item) => (item.mode === "ANY" ? "une réponse est donnée" : item.mode === "NOT_IN" ? `toute réponse sauf ${item.values.join(", ")}` : item.mode === "TEXT" ? `une description comme ${item.values.map((value) => `« ${value} »`).join(" ou ")}` : item.values.join(" ou "));

/** Toutes les lignes d'une condition : nécessaires, exclusions, et ce qui lève une exclusion. */
export const conditionRows = (condition) => (condition?.options || []).flatMap((option) => [option.all, ...option.unless.flatMap((group) => [group.all, ...group.except])]).flat();

const accepts = (item, answer) => (item.mode === "ANY" ? true : item.mode === "NOT_IN" ? !item.values.includes(answer) : item.values.includes(answer));
/** Conséquences de chaque réponse possible à une question : textes qu'elle peut déclencher ou écarter. */
export function effectsOf(questionId, options, blocks) {
  return options.map((answer) => {
    const on = [], off = [];
    for (const block of blocks) for (const option of block.condition?.options || []) {
      if (option.all.some((item) => item.questionId === questionId && accepts(item, answer))) on.push(block);
      if (option.unless.some((group) => group.all.some((item) => item.questionId === questionId && accepts(item, answer)))) off.push(block);
    }
    return { answer, on: [...new Set(on)], off: [...new Set(off)] };
  });
}
