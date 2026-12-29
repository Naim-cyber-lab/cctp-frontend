/** Valeurs techniques (cotes, classements, normes) du Standard absentes du nouveau texte, et celles qui s'y ajoutent : à relire avant de publier. */
const TECHNICAL = /\b\d+(?:[.,]\d+)?\s*(?:mm|cm|m²|m2|ml|m|db|kg|h|jours?|%)(?![a-zà-ÿ])|\b(?:r?ei|cf|pf)\s*\d+|\b(?:dtu|nf(?:\s?en)?|ba)\s?[\d.]+/gi;
export function technicalChanges(before, after) {
  const values = (text) => new Set((String(text || "").match(TECHNICAL) || []).map((one) => one.replace(/\s+/g, " ").toLowerCase()));
  const old = values(before), now = values(after);
  return { removed: [...old].filter((one) => !now.has(one)), added: [...now].filter((one) => !old.has(one)) };
}

/** Prescriptions qui se contredisent en toutes lettres, sans chiffre : [présent dans le premier texte, présent dans le second]. */
const OPPOSITES = [[/apparent/i, /dissimul|cach[ée]|non apparent/i, "apparent", "dissimulé"], [/(?:à|a) (?:la )?charge du présent lot|compris(?:e|es)? (?:au|dans le) présent lot/i, /hors (?:lot|marché|prestation)|(?:à|a) (?:la )?charge d(?:u|’un|'un) (?:autre )?lot (?!présent)/i, "à la charge du présent lot", "à la charge d’un autre lot"], [/conserv/i, /dépos|démol/i, "conservation", "dépose"], [/simple peau|un parement par face/i, /double peau|deux (?:parements|plaques) .{0,20}par face/i, "un parement par face", "deux parements par face"]];
export function contradictions(before, after) {
  const has = (pattern, text) => pattern.test(String(text || ""));
  return OPPOSITES.flatMap(([a, b, first, second]) => { const x = [has(a, before), has(b, before)], y = [has(a, after), has(b, after)]; return x[0] && !x[1] && y[1] && !y[0] ? [[first, second]] : x[1] && !x[0] && y[0] && !y[1] ? [[second, first]] : []; });
}
