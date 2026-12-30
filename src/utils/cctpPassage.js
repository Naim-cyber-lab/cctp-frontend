/** 1048 — un seul mécanisme pour retrouver un passage du CCTP réellement rédigé, depuis le questionnaire, une fenêtre ou un document. */
/** Le texte rédigé et la conséquence calculée diffèrent par des détails de typographie (« respecter: 140 » / « respecter : 140 », apostrophes, puces) : ils ne comptent pas. */
export const flat = (text) => String(text || "").replace(/[’‘]/g, "'").replace(/\s+/g, " ").replace(/\s+([:;!?.,])/g, "$1").replace(/^\s*[-•–]\s*/, "").trim().toLowerCase();
const unnumbered = (text) => flat(text).replace(/^(?:\d+[A-Za-z]?(?:\.\d+)+|\d+)\.?\s*/, "");
export const passageKey = (text) => flat(text).slice(0, 70);
/** « none » : lot pas encore rédigé ; « stale » : rédigé, mais sans ce passage ; « ok » : le passage y est. */
export const passageState = (chapterText, passage) => (!flat(chapterText) ? "none" : flat(chapterText).includes(passageKey(passage)) ? "ok" : "stale");
/** Nœud du document qui porte le passage. Le même texte peut exister pour deux ouvrages : les titres qui le précèdent (« where » = « 8.3 … › 8.3.1 … ») départagent, sans se fier aux numéros. */
export function findPassage(root, passage, where) {
  const key = passageKey(passage); if (!root || !key) return null;
  const titles = String(where || "").split("›").map(unnumbered).filter(Boolean), path = [];
  let best = null, score = -1;
  for (const el of root.querySelectorAll("p, li, h1, h2, h3, h4")) {
    const level = /^H([1-4])$/.exec(el.tagName)?.[1];
    if (level) { path.length = level; path[level - 1] = unnumbered(el.innerText); }
    if (!flat(el.innerText).includes(key)) continue;
    const points = titles.filter((title) => path.includes(title)).length;
    if (points > score) { best = el; score = points; }
  }
  return best;
}
export const generateChapter = (detail) => window.dispatchEvent(new CustomEvent("calepin:cctp-generate", { detail }));
/** Ouvre le passage. `back` = { questionId, workId } : la fenêtre de la question est mise de côté (saisies comprises) et « Retour à la question » la rouvre telle quelle. */
export const gotoPassage = (detail) => window.dispatchEvent(new CustomEvent("calepin:cctp-goto", { detail }));
export const parkModal = (action) => window.dispatchEvent(new CustomEvent("calepin:personalize-park", { detail: { action } }));   // park | restore | drop
