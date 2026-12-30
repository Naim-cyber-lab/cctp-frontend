// Insère dans la page le texte d'un ouvrage déjà décrit dans un ancien CCTP.
import { articleEnd, readBlocks, sourceBlocks, textToBlocksHtml } from "./cctpCompare";
import { bareTitle, titleKey } from "./chapterSuggestions";
import { renumberArticles } from "./renumberArticles";
import { markLeftovers } from "./reuseLeftovers";

/** Un PDF coupe ses phrases à chaque fin de ligne : la suite d'une phrase rejoint son début. */
export const joinLines = (text) => String(text || "").split(/\n+/).map((line) => line.trim()).filter(Boolean).reduce((out, line) => {
  if (out.length && /^\p{Ll}/u.test(line) && !/^[a-z][).]\s/.test(line) && !/[.:;!?]$/.test(out.at(-1))) out[out.length - 1] += ` ${line}`; else out.push(line);
  return out;
}, []);

/** `html` : lot d'origine mis en forme, s'il est connu ; sinon le texte lu suffit. `range` : dernier endroit où l'utilisateur a cliqué. `after` : dernier élément de l'ouvrage inséré juste avant. Renvoie { nodes, shifted }. */
export function insertPastWork(page, version, { html = "", identity, chapterNumber = 1, range = null, after = null, uid = "" }) {
  const local = readBlocks(page), key = titleKey(version.title), source = html ? sourceBlocks(html) : [];
  const at = source.findIndex((block, i) => block.level && titleKey(block.text) === key && articleEnd(source, i) > i + 1);
  const body = at >= 0 ? source.slice(at + 1, articleEnd(source, at)) : sourceBlocks(textToBlocksHtml(joinLines(version.text).join("\n")));
  const numbered = local.some((block) => block.level && /^\d+[A-Za-z]?\.\d+/.test(block.text));
  const title = document.createElement("p"), strong = document.createElement("strong");
  strong.textContent = `${numbered ? `${/^\d+[a-z]$/i.test(chapterNumber) ? chapterNumber : Math.max(1, Number(chapterNumber) || 1)}.1 ` : ""}${bareTitle(version.title)}`;
  title.append(strong);
  const nodes = [title, ...body.map((block) => document.importNode(block.element, true))];
  nodes.forEach((node) => node.setAttribute("data-reuse-from", `Repris de « ${version.source.title} » le ${new Date().toLocaleDateString("fr-FR")}`));
  if (uid) nodes.forEach((node) => node.setAttribute("data-past-work", uid));   // garde le lien avec l'ouvrage d'origine
  // après l'article où se trouve le curseur, jamais au milieu ; sinon à la fin du lot
  const here = range && page.contains(range.startContainer) ? local.findIndex((block) => block.element === range.startContainer || block.element.contains(range.startContainer)) : -1;
  let end = here;
  if (here >= 0) while (end + 1 < local.length && !local[end + 1].level) end += 1;
  const target = local[here >= 0 ? end : local.length - 1]?.element;
  if (after) after.after(...nodes); else if (target) target.after(...nodes); else page.replaceChildren(...nodes);
  const shifted = numbered ? renumberArticles(page, nodes) : 0;
  markLeftovers(page, nodes, version.identity || { name: version.source.title }, identity);
  return { nodes, shifted };
}
