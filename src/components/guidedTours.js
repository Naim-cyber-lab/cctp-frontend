import { chapters } from "../data/chapters";

// Mode guidé de l'Assistant : l'Assistant prend la main sur le site et fait les manipulations à la place
// de l'utilisateur (remplir un champ, cliquer un bouton, importer un fichier), en lui posant les questions
// une par une dans le panneau. Chaque action est visible : l'élément touché est entouré en jaune.
//
// Un parcours est une fonction async (io) => void. `io` fournit :
//   io.say(texte)                       message de l'Assistant
//   io.ask(texte, { kind, options })    question ; kind = "text" | "choice" | "files" | "confirm" ; renvoie la réponse
//   io.check()                          lève une erreur si l'utilisateur a arrêté le mode guidé

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function waitFor(find, { timeout = 20000, interval = 200 } = {}) {
  const lookup = typeof find === "string" ? () => [...document.querySelectorAll(find)].find((el) => el.offsetParent !== null) : find;
  const end = Date.now() + timeout;
  for (;;) {
    const found = lookup();
    if (found) return found;
    if (Date.now() > end) throw new Error("L’élément attendu n’est pas apparu à l’écran.");
    await sleep(interval);
  }
}

export const byText = (selector, pattern) => () =>
  [...document.querySelectorAll(selector)].find((el) => el.offsetParent !== null && pattern.test(el.innerText || el.textContent || ""));

/** Curseur de l'Assistant : une flèche qui se déplace toute seule vers ce qu'il va toucher, puis « clique » (effet waouh du mode guidé). */
function guidedCursor() {
  let cursor = document.querySelector("[data-guided-cursor]");
  if (!cursor) {
    cursor = document.createElement("div");
    cursor.setAttribute("data-guided-cursor", "");
    cursor.className = "calepin-guided-cursor";
    cursor.innerHTML = '<svg width="34" height="40" viewBox="0 0 34 40" aria-hidden="true"><path d="M3 2 L3 32 L11 25 L17 38 L23 35 L17 22 L28 22 Z" fill="#0f2e25" stroke="#c9f25d" stroke-width="2.5" stroke-linejoin="round"/></svg><span>Calepin</span>';
    Object.assign(cursor.style, { left: `${window.innerWidth - 120}px`, top: `${window.innerHeight - 120}px` });
    document.body.appendChild(cursor);
  }
  return cursor;
}
export function removeGuidedCursor() { document.querySelectorAll("[data-guided-cursor], [data-guided-ripple], [data-guided-frame]").forEach((node) => node.remove()); }
/** Cadre lumineux autour de tout l'écran + bandeau en haut : on voit clairement que c'est l'Assistant qui pilote le site. */
export function showGuidedFrame(title, onStop) {
  document.querySelector("[data-guided-frame]")?.remove();
  const frame = document.createElement("div");
  frame.setAttribute("data-guided-frame", "");
  frame.className = "calepin-guided-frame";
  const pill = document.createElement("div");
  pill.className = "calepin-guided-pill";
  pill.innerHTML = '<i></i><b>Calepin pilote le site</b>';
  const label = document.createElement("span"); label.textContent = title || ""; pill.appendChild(label);
  const stop = document.createElement("button");
  stop.type = "button"; stop.textContent = "Reprendre la main"; stop.setAttribute("data-guided-frame-stop", "");
  stop.addEventListener("click", () => onStop?.());
  pill.appendChild(stop); frame.appendChild(pill);
  document.body.appendChild(frame);
}
async function moveCursorTo(element) {
  const cursor = guidedCursor();
  const rect = element.getBoundingClientRect();
  const x = Math.min(window.innerWidth - 40, Math.max(4, rect.left + Math.min(rect.width / 2, 60)));
  const y = Math.min(window.innerHeight - 44, Math.max(4, rect.top + Math.min(rect.height / 2, 24)));
  const from = cursor.getBoundingClientRect();
  const distance = Math.hypot(from.left - x, from.top - y);
  const duration = Math.round(Math.min(1100, Math.max(450, distance * 0.9)));   // plus c'est loin, plus le trajet est long, comme une vraie main
  cursor.style.transition = `left ${duration}ms cubic-bezier(.45,.05,.25,1), top ${duration}ms cubic-bezier(.45,.05,.25,1)`;
  cursor.style.left = `${x}px`; cursor.style.top = `${y}px`;
  await sleep(duration + 80);
}
/** Le curseur appuie : il se tasse et une onde part du point de clic. */
export async function press() {
  const cursor = document.querySelector("[data-guided-cursor]");
  if (!cursor) return;
  const rect = cursor.getBoundingClientRect();
  const ripple = document.createElement("div");
  ripple.setAttribute("data-guided-ripple", "");
  ripple.className = "calepin-guided-ripple";
  Object.assign(ripple.style, { left: `${rect.left + 3}px`, top: `${rect.top + 2}px` });
  document.body.appendChild(ripple);
  cursor.classList.add("pressed");
  await sleep(160);
  cursor.classList.remove("pressed");
  setTimeout(() => ripple.remove(), 700);
  await sleep(120);
}

/** Amène le curseur de l'Assistant sur l'élément et l'entoure, le temps que l'utilisateur voie ce que l'Assistant touche. */
export async function highlight(element, ms = 900) {
  if (!element) return;
  element.scrollIntoView({ block: "center", behavior: "smooth" });
  await sleep(350);
  await moveCursorTo(element);
  const rect = element.getBoundingClientRect();
  const ring = document.createElement("div");
  ring.setAttribute("data-guided-ring", "");
  Object.assign(ring.style, { position: "fixed", left: `${rect.left - 6}px`, top: `${rect.top - 6}px`, width: `${rect.width + 12}px`, height: `${rect.height + 12}px`,
    border: "4px solid #c9f25d", borderRadius: "12px", zIndex: 2147483000, pointerEvents: "none", boxShadow: "0 0 0 6px rgba(201,242,93,.25), 0 0 24px rgba(201,242,93,.6)", transition: "opacity .3s" });
  document.body.appendChild(ring);
  await sleep(ms);
  ring.style.opacity = "0";
  setTimeout(() => ring.remove(), 400);
}

export async function clickEl(element) {
  await highlight(element);
  await press();
  element.click();
  await sleep(300);
}

/** Saisie visible dans un champ contrôlé par React, lettre par lettre. */
export async function typeInto(element, value) {
  await highlight(element, 500);
  await press();
  const proto = element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value").set;
  element.focus();
  for (let i = 1; i <= value.length; i += 1) {
    setter.call(element, value.slice(0, i));
    element.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(25);
  }
  await sleep(300);
}

/** Dépose des fichiers dans un <input type="file"> du site, comme si l'utilisateur les avait choisis. */
export async function dropFiles(input, files) {
  const transfer = new DataTransfer();
  [...files].forEach((file) => transfer.items.add(file));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(500);
}


/** Les lots les plus courants d'abord, puis les autres. */
const COMMON_LOTS = ["03", "06", "02", "17", "16", "18"];
export const lotOptions = () => [...chapters].sort((a, b) => (COMMON_LOTS.includes(b.id) - COMMON_LOTS.includes(a.id)) || (a.displayOrder || 0) - (b.displayOrder || 0))
  .map((lot) => ({ value: lot.id, label: `Lot ${lot.id} – ${lot.title}` }));

async function askLots(io) {
  const picked = await io.ask("Quels lots du CCTP sont concernés ? Calepin en a besoin pour savoir quels questionnaires préremplir avec vos documents. (Vous pourrez en ajouter ou en retirer ensuite.)", { kind: "multi", options: lotOptions() });
  return Array.isArray(picked) ? picked : [];
}

// --- parcours ------------------------------------------------------------------------------------

async function ingestDocuments(io, files, lots = null) {
  io.check();
  if (!(io.project()?.selected || []).length) {
    const wanted = lots?.length ? lots : await askLots(io);
    if (!wanted.length) { io.say("Sans lot, je ne peux pas lancer l’analyse des documents. Ajoutez des lots dans l’onglet CCTP, puis redemandez-moi."); return; }
    io.say(`J’ajoute ${wanted.length > 1 ? `les ${wanted.length} lots choisis` : "le lot choisi"} au projet…`);
    await io.addLots(wanted);
  }
  if (!document.querySelector("[data-doc-file]")) {
    const tab = await waitFor('[data-project-section="documents"]', { timeout: 8000 }).catch(() => null);
    if (tab) await clickEl(tab);
  }
  const input = await waitFor(() => document.querySelector("[data-doc-file]"), { timeout: 30000 });
  const importButton = document.querySelector("[data-doc-import]");
  if (importButton) await highlight(importButton, 700);
  io.say(`J’importe ${files.length > 1 ? `vos ${files.length} documents` : `« ${files[0].name} »`} dans le projet…`);
  await dropFiles(input, files);
  await waitFor(() => [...document.querySelectorAll("[data-doc] b")].find((b) => files.some((file) => b.textContent.trim() === file.name)), { timeout: 120000, interval: 500 });
  io.check();
  const extract = await waitFor(byText("button", /Extraire les faits/), { timeout: 30000 }).catch(() => null);
  if (!extract) { io.say("Le document est importé. L’analyse par l’IA n’est pas disponible pour ce fichier."); return; }
  io.say("Je demande à l’IA de lire le document et d’en extraire les informations utiles. Cela peut prendre une à deux minutes…");
  await clickEl(extract);
  await sleep(1500);
  await waitFor(() => !byText("button", /Analyse en cours/)(), { timeout: 240000, interval: 1000 });
  io.check();
  const facts = document.querySelectorAll("[data-fact]");
  const box = document.querySelector("[data-extracted-facts]");
  if (box) await highlight(box, 1500);
  io.say(facts.length
    ? `L’IA a trouvé ${facts.length} information${facts.length > 1 ? "s" : ""} dans vos documents. Rien n’est utilisé sans votre accord : pour chacune, cliquez sur « Confirmer », « Corriger » ou « Rejeter ».`
    : "L’analyse est terminée. Les informations trouvées apparaissent dans la zone « Faits extraits » : vérifiez-les avant de continuer.");
  if (facts[0]) await highlight(facts[0], 2500);
}

// --- Rédiger un lot : questionnaire du lot rempli question par question ----------------------------

const SKIP = "__skip", NOW = "__now";
const EXTRAS = [{ value: SKIP, label: "Passer (je ne sais pas encore)" }, { value: NOW, label: "Rédiger maintenant avec ces réponses" }];
const visible = (el) => el && el.offsetParent !== null;
const buttonText = (pattern) => byText("button", pattern);
const questionTitle = (q) => (q.querySelector("b, strong, .pl-question-title, span")?.innerText || q.innerText).split("\n")[0].trim();

function readQuestion(q) {
  const title = questionTitle(q);
  const select = q.querySelector("select");
  if (select) {
    if (select.value) return null; // déjà répondue
    return { title, kind: "choice", options: [...select.options].filter((o) => o.value).map((o) => ({ value: o.value, label: o.textContent.trim() })),
      apply: async (value) => { await highlight(select, 500); await press(); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); await sleep(400); } };
  }
  const chips = [...q.querySelectorAll("button")].filter((b) => visible(b) && b.innerText.trim() && !b.closest("[data-question-help]") && !b.hasAttribute("data-question-help"));
  if (q.classList.contains("pl-multi") || chips.length > 1) {
    if (chips.some((b) => b.getAttribute("aria-pressed") === "true" || /\b(selected|active|on|checked)\b/.test(b.className))) return null;
    return { title, kind: q.classList.contains("pl-multi") ? "multi" : "choice", options: chips.map((b, i) => ({ value: String(i), label: b.innerText.trim() })),
      apply: async (value) => { const picked = Array.isArray(value) ? value : [value]; for (const i of picked) { const b = chips[+i]; if (b) await clickEl(b); } } };
  }
  const field = q.querySelector("input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea");
  if (field) {
    if (field.value) return null;
    return { title, kind: "text", options: [], apply: async (value) => { await typeInto(field, String(value)); field.blur(); field.dispatchEvent(new Event("blur", { bubbles: true })); } };
  }
  return null;
}

async function openSectionsAndAsk(io, asked) {
  // D'abord les questions déjà visibles, puis chaque section repliée l'une après l'autre.
  const first = await askVisible(io, asked);
  if (first === "now") return "now";
  for (const title of [...document.querySelectorAll(".pl-widget-title")].filter(visible)) {
    title.click(); await sleep(400);
    const result = await askVisible(io, asked);
    if (result === "now") return "now";
  }
  return "done";
}

async function askVisible(io, asked) {
  for (;;) {
    io.check();
    const q = [...document.querySelectorAll(".pl-question")].find((el) => visible(el) && !asked.has(el.getAttribute("data-question-id") || questionTitle(el)));
    if (!q) return "done";
    asked.add(q.getAttribute("data-question-id") || questionTitle(q));
    const question = readQuestion(q);
    if (!question || !question.options && question.kind !== "text") continue;
    if (question.kind !== "text" && !question.options.length) continue;
    await highlight(q, 600);
    const answer = await io.ask(question.title, { kind: question.kind, options: question.kind === "choice" ? [...question.options, ...EXTRAS] : question.options, extras: question.kind === "choice" ? [] : EXTRAS });
    if (answer === NOW) return "now";
    if (answer === SKIP || answer == null || (Array.isArray(answer) && !answer.length)) continue;
    await question.apply(answer);
  }
}

/** Bloc « Nouvel ouvrage » (famille + nom), repéré par son contenu. */
const createBox = () => [...document.querySelectorAll("div, section, form")].filter((el) => visible(el) && /Famille d’ouvrage/.test(el.innerText) && /Nom de l’ouvrage/.test(el.innerText) && el.querySelector("input"))
  .sort((a, b) => a.innerText.length - b.innerText.length)[0] || null;

async function createWork(io) {
  const box = createBox();
  if (!box) return false;
  const families = [...box.querySelectorAll("button")].filter((b) => visible(b) && b.innerText.trim().includes("\n") && !/Annuler|Créer et décrire/.test(b.innerText));
  if (!families.length) return false;
  const family = await io.ask("Quel ouvrage voulez-vous décrire en premier ?", { kind: "choice", options: families.map((b, i) => ({ value: String(i), label: b.innerText.trim().split("\n")[0] })) });
  await clickEl(families[+family]);
  const nameInput = await waitFor(() => [...box.querySelectorAll("input")].find((i) => visible(i) && /Cloison séparative|Nom/i.test(i.placeholder + (i.getAttribute("aria-label") || ""))) || [...box.querySelectorAll("input")].find(visible));
  let name = "";
  while (name.length < 2) name = String(await io.ask("Comment s’appelle cet ouvrage ? (par exemple « Cloison séparative bureaux »)", { kind: "text" })).trim();
  await typeInto(nameInput, name);
  const where = [...box.querySelectorAll("input")].find((i) => visible(i) && /Bureaux \/ circulations|Localisation/i.test(i.placeholder + (i.getAttribute("aria-label") || "")));
  if (where) {
    const place = await io.ask("Où se trouve-t-il dans le bâtiment ? (par exemple « Bureaux et circulations »)", { kind: "text", extras: [EXTRAS[0]] });
    if (place && place !== SKIP) await typeInto(where, String(place));
  }
  await clickEl(await waitFor(() => buttonText(/Créer et décrire l’ouvrage/)() ?.disabled ? null : buttonText(/Créer et décrire l’ouvrage/)()));
  await waitFor(() => !createBox(), { timeout: 20000 });
  io.say(`L’ouvrage « ${name} » est créé. Je vous pose maintenant ses questions.`);
  await sleep(800);
  return true;
}

async function writeLot(io) {
  const projectLots = io.project()?.selected || [];
  let lots = projectLots;
  if (!lots.length) {
    lots = await askLots(io);
    if (!lots.length) { io.say("Sans lot, il n’y a rien à rédiger. Je m’arrête là."); return; }
    await io.addLots(lots);
  }
  const options = lots.map((id) => ({ value: id, label: lotOptions().find((o) => o.value === id)?.label || `Lot ${id}` }));
  const lot = options.length === 1 ? options[0].value : await io.ask("Quel lot voulez-vous rédiger ?", { kind: "choice", options });
  io.say(`J’ouvre le ${options.find((o) => o.value === lot)?.label || `lot ${lot}`}.`);
  const tab = document.querySelector('[data-project-section="cctp"]');
  if (tab) { await clickEl(tab); await sleep(1500); }
  const lotTitle = (chapters.find((c) => c.id === lot)?.title || "").toLowerCase();
  const row = [...document.querySelectorAll(".draft-row-open")].find((b) => visible(b) && (b.closest("li, tr, [class*=row]")?.innerText || b.innerText).toLowerCase().includes(lotTitle));
  if (row) await clickEl(row);
  else if (!io.openLot(lot)) throw new Error("lot introuvable dans la liste");
  await waitFor(() => document.querySelector(".pl-questionnaire, .chapter-start, [data-editor-actions]") || buttonText(/Remplir le questionnaire guidé/)(), { timeout: 30000 });
  await sleep(800);
  const start = buttonText(/Remplir le questionnaire guidé|Ouvrir le questionnaire/)();
  if (start) { await clickEl(start); await sleep(1500); }
  if (!document.querySelector(".pl-questionnaire, [data-question-id]") && document.querySelector("[data-editor-actions]")) {
    io.say("Ce lot est déjà rédigé : son texte est affiché. Vous pouvez le relire, ou me demander une modification précise."); return;
  }
  await waitFor(".pl-question, [data-create-mode], .pl-footer-actions", { timeout: 30000 });
  io.say("Je vais parcourir le questionnaire avec vous, étape par étape. Répondez avec les boutons ; « Passer » si vous ne savez pas encore, ou « Rédiger maintenant » pour lancer la rédaction avec ce qui est déjà renseigné.");
  const asked = new Set();
  let createdWork = false;
  for (let guard = 0; guard < 12; guard += 1) {
    io.check();
    if (!createdWork && (createBox() || buttonText(/^\s*Créer mon premier ouvrage/)())) {
      if (!createBox()) { await clickEl(buttonText(/Créer mon premier ouvrage/)()); await sleep(800); }
      createdWork = await createWork(io);
      if (!createdWork) break;
      continue;
    }
    const result = await openSectionsAndAsk(io, asked);
    if (result === "now") break;
    const next = buttonText(/^\s*Étape suivante/)();
    if (!next) break;
    await clickEl(next);
    await sleep(1200);
  }
  io.check();
  const generate = buttonText(/^\s*Générer (le CCTP|la notice|maintenant)/)();
  if (!generate || generate.disabled) { io.say("La rédaction n’est pas encore possible : il faut au moins un ouvrage décrit. Vous pouvez compléter le questionnaire puis me redemander."); return; }
  const ok = await io.ask("J’ai ce qu’il faut. Je lance la rédaction du texte du lot ?", { kind: "choice", options: [{ value: "yes", label: "Oui, rédiger le lot" }, { value: "no", label: "Non, plus tard" }] });
  if (ok !== "yes") { io.say("D’accord. Vos réponses sont enregistrées : vous pourrez lancer la rédaction plus tard avec « Générer le CCTP »."); return; }
  await clickEl(generate);
  io.say("La rédaction est en cours. Cela prend en général une à deux minutes…");
  await waitFor(() => document.querySelector("[data-editor-actions]") || (!buttonText(/Génération en cours/)() && !document.querySelector(".pl-questionnaire") ? document.body : null), { timeout: 300000, interval: 1500 });
  await sleep(1500);
  const editor = document.querySelector("[data-editor-actions]")?.closest("section, main, div");
  if (editor) await highlight(editor, 1500);
  io.say("Le texte du lot est rédigé. Relisez-le : vous pouvez le modifier directement, ou me demander une reformulation. Utilisez « Aperçu du CCTP » pour voir l’ensemble.");
}

// --- Lancer une consultation : assistant en 6 étapes de la page Consultation --------------------------

const setNative = async (el, value, events = ["input", "change"]) => {
  await highlight(el, 500);
  const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
  events.forEach((type) => el.dispatchEvent(new Event(type, { bubbles: true })));
  await sleep(500);
};
const wizardStep = async (n) => { await clickEl(await waitFor(`[data-wizard-step="${n}"]`)); await sleep(900); };
const pad = (n) => String(n).padStart(2, "0");
const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
function parseFrenchDate(text) {
  const m = String(text).match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:\D+(\d{1,2})(?:[h:](\d{2}))?)?/);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const d = new Date(year, +m[2] - 1, +m[1], m[4] ? +m[4] : 12, m[5] ? +m[5] : 0);
  return Number.isNaN(d.getTime()) || d < new Date() ? null : d;
}

async function addCompaniesToDirectory(io) {
  const added = [];
  for (;;) {
    io.check();
    await clickEl(await waitFor('[data-consult-tab="directory"]'));
    await clickEl(await waitFor("[data-company-add]"));
    let name = "";
    while (name.length < 2) name = String(await io.ask("Quel est le nom de l’entreprise (raison sociale) ?", { kind: "text" })).trim();
    await typeInto(await waitFor("[data-company-name]"), name);
    let email = "";
    while (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) email = String(await io.ask(`Quelle est l’adresse e-mail de « ${name} » ? C’est là qu’elle recevra l’invitation.`, { kind: "text" })).trim();
    await typeInto(document.querySelector("[data-company-email]"), email);
    const trades = await io.ask("Quel est son corps d’état ? (par exemple « Plâtrerie, Peinture »)", { kind: "text", extras: [{ value: SKIP, label: "Passer" }] });
    if (trades && trades !== SKIP && document.querySelector("[data-company-trades]")) await typeInto(document.querySelector("[data-company-trades]"), String(trades));
    await clickEl(await waitFor("[data-company-save]:not([disabled])"));
    await waitFor(() => !document.querySelector("[data-company-name]"), { timeout: 15000 });
    added.push(name);
    io.say(`« ${name} » est ajoutée à votre annuaire.`);
    const more = await io.ask("Voulez-vous ajouter une autre entreprise ?", { kind: "choice", options: [{ value: "yes", label: "Oui, une autre" }, { value: "no", label: "Non, c’est tout" }] });
    if (more !== "yes") return added;
  }
}

async function launchConsultation(io) {
  const tab = [...document.querySelectorAll('[data-project-section="consultation"]')].find(visible);
  if (tab) await clickEl(tab);
  await clickEl(await waitFor("[data-consult-create]", { timeout: 20000 }));
  const input = await waitFor("[data-consult-new-name]");
  const name = await io.ask("Comment voulez-vous appeler cette consultation ? (par exemple « Consultation second œuvre »)", { kind: "text", extras: [{ value: SKIP, label: "Garder le nom proposé" }] });
  if (name && name !== SKIP) await typeInto(input, String(name));
  const finalName = input.value || input.placeholder;
  await clickEl(await waitFor("[data-consult-create-confirm]"));
  await waitFor("[data-consult-wizard]", { timeout: 20000 });
  const consultName = document.querySelector("[data-consult-name]")?.value || finalName;

  // 1 · Lots
  const rows = [...document.querySelectorAll("[data-consult-lot]")];
  const lots = rows.map((row) => ({ value: row.getAttribute("data-consult-lot"), label: row.innerText.split("\n")[0].replace(/\s+/g, " ").trim() || row.getAttribute("data-consult-lot") }));
  if (lots.length > 1) {
    const all = await io.ask(`Les lots du CCTP sont : ${lots.map((l) => l.label).join(", ")}. Les consultez-vous tous ?`, { kind: "choice", options: [{ value: "all", label: "Oui, tous les lots" }, { value: "some", label: "Non, je choisis" }] });
    if (all === "some") {
      const picked = await io.ask("Quels lots consultez-vous ?", { kind: "multi", options: lots });
      for (const row of rows) {
        const box = row.querySelector("[data-consult-lot-check]");
        const want = picked.includes(row.getAttribute("data-consult-lot"));
        if (box && box.checked !== want) await clickEl(box);
      }
    }
  }

  // 1 bis · Estimation MOE par lot (confidentielle) : préremplie depuis la DPGF, on ne demande que les lots vides.
  await sleep(800);
  const emptyEstimates = [...document.querySelectorAll("[data-consult-lot]")].filter((row) => { const input = row.querySelector("[data-consult-estimate]"); return input && !input.value; });
  if (emptyEstimates.length) {
    const go = await io.ask(`${emptyEstimates.length} lot${emptyEstimates.length > 1 ? "s n’ont" : " n’a"} pas d’estimation MOE. Elle sert à comparer les offres et reste confidentielle (jamais visible des entreprises). On la renseigne ?`, { kind: "choice", options: [{ value: "yes", label: "Oui" }, { value: "no", label: "Non, plus tard" }] });
    if (go === "yes") {
      for (const lotId of emptyEstimates.map((row) => row.getAttribute("data-consult-lot"))) {
        io.check();
        const row = document.querySelector(`[data-consult-lot="${lotId}"]`);
        const input = row?.querySelector("[data-consult-estimate]");
        if (!input) continue;
        await highlight(row, 500);
        const name = row.innerText.split("\n")[0].replace(/\s+/g, " ").trim() || lotId;
        let value = null;
        for (;;) {
          const answer = await io.ask(`Estimation MOE du lot « ${name} » en € HT ?`, { kind: "text", extras: [{ value: SKIP, label: "Passer ce lot" }] });
          if (answer === SKIP) break;
          value = parseNumber(answer);
          if (value != null && value >= 0) break;
          io.say("Je n’ai pas compris ce montant : écrivez par exemple « 85000 ».");
        }
        if (value == null) continue;
        input.focus();
        await setNative(input, String(Math.round(value)), ["input"]);
        input.blur();
        await sleep(1200);
      }
    }
  }

  // 2 · Entreprises
  await wizardStep(2);
  const select = await waitFor("[data-consult-add-company]");
  const directory = [...select.options].filter((o) => o.value).map((o) => ({ value: o.value, label: o.textContent.trim() }));
  let chosen = [];
  if (directory.length) {
    chosen = await io.ask("Quelles entreprises de votre annuaire voulez-vous consulter ?", { kind: "multi", options: directory, extras: [{ value: "__new", label: "Ajouter une nouvelle entreprise" }] });
  }
  for (const id of Array.isArray(chosen) ? chosen : []) await setNative(await waitFor("[data-consult-add-company]"), id, ["change"]);
  if (!directory.length || chosen === "__new") {
    io.say(directory.length ? "D’accord, ajoutons une entreprise à votre annuaire." : "Votre annuaire d’entreprises est vide : je vais y ajouter les entreprises à consulter.");
    const added = await addCompaniesToDirectory(io);
    await clickEl(await waitFor('[data-consult-tab="consultations"]'));
    const item = await waitFor(() => [...document.querySelectorAll("[data-consult-item]")].find((row) => visible(row) && row.innerText.includes(consultName)), { timeout: 20000 });
    await clickEl(item);
    await waitFor("[data-consult-wizard]", { timeout: 20000 });
    await wizardStep(2);
    for (const companyName of added) {
      const sel = await waitFor("[data-consult-add-company]");
      const option = [...sel.options].find((o) => o.value && o.textContent.includes(companyName));
      if (option) await setNative(sel, option.value, ["change"]);
    }
    if (directory.length) {
      const more = await io.ask("Voulez-vous aussi consulter des entreprises déjà présentes dans votre annuaire ?", { kind: "multi", options: directory, extras: [{ value: SKIP, label: "Non" }] });
      for (const id of Array.isArray(more) ? more : []) await setNative(await waitFor("[data-consult-add-company]"), id, ["change"]);
    }
  }
  await sleep(800);
  const invited = document.querySelectorAll("[data-consult-company]").length;
  io.say(invited ? `${invited} entreprise${invited > 1 ? "s" : ""} invitée${invited > 1 ? "s" : ""}. Par défaut, chacune est invitée sur tous les lots.` : "Aucune entreprise n’a pu être ajoutée : vous pourrez le faire dans l’étape « Entreprises ».");
  // Lots invités par entreprise : seulement utile s'il y a plusieurs lots.
  const lotIdsNow = [...new Set([...document.querySelectorAll("[data-consult-company] input[type=checkbox]")].map((box) => box.parentElement.innerText.trim()))];
  if (invited && lotIdsNow.length > 1) {
    const adjust = await io.ask("Chaque entreprise doit-elle répondre sur tous les lots ?", { kind: "choice", options: [{ value: "all", label: "Oui, tous les lots" }, { value: "adjust", label: "Non, je choisis par entreprise" }] });
    if (adjust === "adjust") {
      for (const companyId of [...document.querySelectorAll("[data-consult-company]")].map((row) => row.getAttribute("data-consult-company"))) {
        io.check();
        const row = document.querySelector(`[data-consult-company="${companyId}"]`);
        if (!row) continue;
        await highlight(row, 500);
        const name = (row.querySelector("b")?.innerText || "cette entreprise").trim();
        const boxes = [...row.querySelectorAll("input[type=checkbox]")];
        const picked = await io.ask(`Sur quels lots « ${name} » est-elle invitée ?`, { kind: "multi", options: boxes.map((box) => ({ value: box.parentElement.innerText.trim(), label: `Lot ${box.parentElement.innerText.trim()}` })) });
        for (const lotId of lotIdsNow) {
          const box = [...document.querySelectorAll(`[data-consult-company="${companyId}"] input[type=checkbox]`)].find((b) => b.parentElement.innerText.trim() === lotId);
          if (box && box.checked !== picked.includes(lotId)) { await clickEl(box); await sleep(900); }
        }
      }
    }
  }

  // 3 · Dossier
  await wizardStep(3);
  const radios = [...document.querySelectorAll("[data-dpgf-quantity-mode]")];
  if (radios.length) {
    const options = radios.map((r, i) => ({ value: String(i), label: (r.closest("label")?.innerText || r.value).split("\n")[0].trim() }));
    const mode = await io.ask("Dans la DPGF envoyée, que transmettez-vous comme quantités ?", { kind: "choice", options });
    await clickEl(radios[+mode].closest("label") || radios[+mode]);
  }

  // 4 · Date limite
  await wizardStep(4);
  const deadline = await waitFor("[data-consult-deadline]");
  const in2 = new Date(Date.now() + 14 * 864e5), in3 = new Date(Date.now() + 21 * 864e5), in4 = new Date(Date.now() + 28 * 864e5);
  [in2, in3, in4].forEach((d) => d.setHours(12, 0, 0, 0));
  const fmt = (d) => d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  let when = await io.ask("Quelle est la date limite de remise des offres ?", { kind: "choice", options: [
    { value: "14", label: `Dans 2 semaines (${fmt(in2)}, 12 h)` }, { value: "21", label: `Dans 3 semaines (${fmt(in3)}, 12 h)` }, { value: "28", label: `Dans 4 semaines (${fmt(in4)}, 12 h)` }, { value: "other", label: "Une autre date" }] });
  let date = when === "14" ? in2 : when === "21" ? in3 : when === "28" ? in4 : null;
  while (!date) date = parseFrenchDate(await io.ask("Indiquez la date et l’heure, par exemple « 15/01/2027 12:00 ».", { kind: "text" }));
  await setNative(deadline, toLocalInput(date));
  deadline.dispatchEvent(new Event("blur", { bubbles: true }));

  // 5 · Vérification
  await wizardStep(5);
  const checks = document.querySelector("[data-consult-checks]") || document.querySelector('[data-wizard-panel="5"]');
  if (checks) await highlight(checks, 1200);
  const lines = (checks?.innerText || "").split("\n").map((l) => l.trim()).filter((l) => /^[✓✗!X]/.test(l));
  const problems = lines.filter((l) => /^[✗X]/.test(l));
  io.say(problems.length ? `Vérification : il reste à corriger — ${problems.map((l) => l.replace(/^[✗X]\s*/, "")).join(" ; ")}.` : `Vérification : tout est prêt.${lines.some((l) => l.startsWith("!")) ? " (Quelques points facultatifs sont signalés, comme l’estimation des lots.)" : ""}`);

  // 6 · Envoyer
  await wizardStep(6);
  const publish = await waitFor("[data-consult-publish]");
  if (publish.disabled) { io.say("L’envoi n’est pas encore possible : complétez les points signalés à l’étape « Vérification », puis cliquez sur « Publier le dossier et inviter »."); return; }
  await highlight(publish, 800);
  const go = await io.ask(`Tout est prêt. Je publie le dossier et j’envoie l’invitation par e-mail à ${invited} entreprise${invited > 1 ? "s" : ""} ? Attention : les e-mails partent réellement.`, { kind: "choice", options: [{ value: "yes", label: "Oui, publier et envoyer" }, { value: "no", label: "Non, pas encore" }] });
  if (go !== "yes") { io.say("D’accord, rien n’est envoyé. La consultation reste en brouillon : vous pourrez la publier plus tard avec « Publier le dossier et inviter »."); return; }
  await clickEl(publish);
  const confirm = await waitFor("[data-consult-confirm]", { timeout: 4000 }).catch(() => null);
  if (confirm) await clickEl(confirm);
  await waitFor(() => !document.querySelector("[data-consult-publish]") || /Publiée|En cours|Envoy/i.test(document.querySelector("[data-consult-status], [data-consult-status-chip]")?.innerText || ""), { timeout: 60000, interval: 800 }).catch(() => null);
  io.say("Le dossier est publié et les invitations sont parties. Suivez les réponses dans l’onglet « Suivi », puis comparez les offres dans « Analyse ».");
}

// --- DPGF et planning : quantités et prix ligne par ligne, puis génération du planning -----------------

const STOP = "__stop";
const parseNumber = (text) => { const m = String(text).replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
const devisRows = () => [...document.querySelectorAll("tr")].filter((row) => visible(row) && row.querySelector("[data-devis-qty]"));
const rowLabel = (row) => { const text = row.innerText.split("\n").map((s) => s.trim()).filter(Boolean); const label = text[0] || "cette ligne"; return label.length > 110 ? label.slice(0, 107) + "…" : label; };
const rowUnit = (row) => { const sel = row.querySelector("[data-devis-unit]"); return sel?.selectedOptions?.[0]?.textContent.trim() || ""; };

async function fillNumber(input, value) {
  await highlight(input, 400);
  await press();
  input.focus();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(value));
  ["input", "change"].forEach((type) => input.dispatchEvent(new Event(type, { bubbles: true })));
  input.blur(); input.dispatchEvent(new Event("blur", { bubbles: true })); input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  await sleep(500);
}

async function askNumbers(io, field, question) {
  let filled = 0;
  const rows = devisRows().filter((row) => !row.querySelector(field)?.value);
  for (const [index, row] of rows.entries()) {
    io.check();
    const input = row.querySelector(field);
    if (!input || input.disabled || input.readOnly) continue;
    await highlight(row, 500);
    let value = null;
    while (value == null) {
      const answer = await io.ask(`(${index + 1}/${rows.length}) ${question(rowLabel(row), rowUnit(row))}`, { kind: "text", extras: [{ value: SKIP, label: "Passer cette ligne" }, { value: STOP, label: "Arrêter la saisie" }] });
      if (answer === SKIP) break;
      if (answer === STOP) return { filled, stopped: true };
      value = parseNumber(answer);
      if (value == null || value < 0) { value = null; io.say("Je n’ai pas compris ce nombre : écrivez par exemple « 120 » ou « 12,5 »."); }
    }
    if (value != null) { await fillNumber(input, value); filled += 1; }
  }
  return { filled, stopped: false };
}

async function dpgfAndPlanning(io) {
  const dpgfTab = [...document.querySelectorAll('[data-project-section="estimate"]')].find(visible);
  if (dpgfTab) await clickEl(dpgfTab);
  await waitFor(() => devisRows().length || byText("button, h2, h3, p", /Aucun élément du DPGF|questionnaire/i)(), { timeout: 30000 }).catch(() => null);
  await sleep(1000);
  const rows = devisRows();
  if (!rows.length) {
    io.say("La DPGF de ce projet n’a encore aucune ligne : elle se remplit à partir des ouvrages décrits dans le CCTP. Commencez par rédiger un lot (je peux vous y guider), puis redemandez-moi.");
  } else {
    const missingQty = rows.filter((row) => !row.querySelector("[data-devis-qty]")?.value).length;
    io.say(`La DPGF contient ${rows.length} ligne${rows.length > 1 ? "s" : ""}, dont ${missingQty} sans quantité. Je vais vous les demander une par une ; tapez le nombre, l’unité est indiquée.`);
    const qty = missingQty ? await askNumbers(io, "[data-devis-qty]", (label, unit) => `Quelle quantité pour « ${label} »${unit ? ` (en ${unit})` : ""} ?`) : { filled: 0 };
    if (missingQty) io.say(`${qty.filled} quantité${qty.filled > 1 ? "s" : ""} saisie${qty.filled > 1 ? "s" : ""}.`);
    const prices = await io.ask("Voulez-vous aussi renseigner les prix unitaires (€ HT) ? Ils restent internes : ils servent à votre estimation, pas aux entreprises.", { kind: "choice", options: [{ value: "yes", label: "Oui, saisir les prix" }, { value: "no", label: "Non, pas maintenant" }] });
    if (prices === "yes") {
      const done = await askNumbers(io, "[data-devis-price]", (label, unit) => `Quel prix unitaire HT pour « ${label} »${unit ? ` (€ par ${unit})` : ""} ?`);
      io.say(`${done.filled} prix saisi${done.filled > 1 ? "s" : ""}.`);
    }
    await sleep(1500); // laisse l'enregistrement automatique se terminer
    const total = byText("*", /^TOTAL HT/i)();
    if (total) await highlight(total.parentElement || total, 1200);
  }

  const plan = await io.ask("Passons au planning. Voulez-vous que je le génère maintenant ? Les durées sont calculées à partir du CCTP et des quantités de la DPGF.", { kind: "choice", options: [{ value: "yes", label: "Oui, générer le planning" }, { value: "no", label: "Non, plus tard" }] });
  if (plan !== "yes") { io.say("D’accord. Vous pourrez générer le planning plus tard depuis l’onglet « Planning »."); return; }
  const planTab = [...document.querySelectorAll('[data-project-section="planning"]')].find(visible);
  if (planTab) await clickEl(planTab);
  // 1057 : le planning se crée et se met à jour tout seul ; le bouton « Générer » n’apparaît que s’il n’a pas pu l’être
  const generate = await waitFor(() => document.querySelector("[data-planning-generate]") || document.querySelector("[data-planning-row]"), { timeout: 20000, interval: 500 }).catch(() => null);
  if (!generate || !generate.matches("[data-planning-generate]")) {
    await sleep(1200);
    const rows = document.querySelectorAll("[data-planning-row]").length;
    io.say(rows ? `Le planning est généré : ${rows} tâche${rows > 1 ? "s" : ""}. Il se met à jour tout seul quand le CCTP ou la DPGF changent.` : "Le planning n’a pas encore pu être calculé : ajoutez des ouvrages ou des quantités, il se créera tout seul.");
    if (rows) await planningFollowUp(io);
    return;
  }
  const os = document.querySelector("[data-planning-os]");
  if (os) {
    const monday = new Date(); monday.setDate(monday.getDate() + ((8 - monday.getDay()) % 7 || 7));
    const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const when = await io.ask("Connaissez-vous la date d’ordre de service (démarrage des travaux) ?", { kind: "choice", options: [
      { value: "none", label: "Pas encore : planning en jours ouvrés" }, { value: "monday", label: `Lundi prochain (${monday.toLocaleDateString("fr-FR", { day: "numeric", month: "long" })})` }, { value: "other", label: "Une autre date" }] });
    let date = when === "monday" ? monday : null;
    while (when === "other" && !date) date = parseFrenchDate(await io.ask("Indiquez la date, par exemple « 02/03/2027 ».", { kind: "text" }));
    if (date) await setNative(os, iso(date));
  }
  await clickEl(generate);
  const confirm = await waitFor(byText("button", /^(Confirmer|Générer)$/), { timeout: 3000 }).catch(() => null);
  if (confirm) await clickEl(confirm);
  await waitFor(() => document.querySelector("[data-planning-gantt], [data-planning-row]") || byText("p, div", /ne permet de générer|Aucun ouvrage/)(), { timeout: 60000, interval: 800 });
  await sleep(1200);
  const tasks = document.querySelectorAll("[data-planning-row]").length;
  const gantt = document.querySelector("[data-planning-gantt]");
  if (gantt) await highlight(gantt, 1500);
  if (!tasks) { io.say("Le planning n’a pas pu être calculé : le message à l’écran indique ce qui manque (le plus souvent, des ouvrages ou des quantités)."); return; }
  io.say(`Le planning est généré : ${tasks} tâche${tasks > 1 ? "s" : ""}.`);
  await planningFollowUp(io);
}

// Après génération : durées « À renseigner » une par une, puis prérequis avant démarrage.
const rowTitle = (row) => (row.querySelector(".pln-c-name b")?.innerText || "cette activité").trim();
async function planningFollowUp(io) {
  const missing = () => [...document.querySelectorAll("[data-planning-row]")].filter((row) => row.querySelector("[data-planning-to-fill]"));
  const todo = missing();
  if (todo.length) {
    const go = await io.ask(`${todo.length} activité${todo.length > 1 ? "s n’ont" : " n’a"} pas encore de durée (« À renseigner »). On les renseigne maintenant ?`, { kind: "choice", options: [{ value: "yes", label: "Oui, une par une" }, { value: "no", label: "Non, plus tard" }] });
    if (go === "yes") {
      const ids = todo.map((row) => row.getAttribute("data-planning-row"));
      for (const [i, id] of ids.entries()) {
        io.check();
        const row = document.querySelector(`[data-planning-row="${id}"]`);
        const cell = row?.querySelector('[data-planning-cell="duration"]');
        if (!row || !cell || !row.querySelector("[data-planning-to-fill]")) continue;
        await highlight(row, 600);
        let days = null;
        for (;;) {
          const answer = await io.ask(`(${i + 1}/${ids.length}) Combien de jours ouvrés pour « ${rowTitle(row)} » ?`, { kind: "text", extras: [{ value: SKIP, label: "Passer cette activité" }, { value: STOP, label: "Arrêter la saisie" }] });
          if (answer === SKIP || answer === STOP) { days = answer; break; }
          const value = parseNumber(answer);
          if (value != null && value > 0) { days = Math.round(value); break; }
          io.say("Je n’ai pas compris : écrivez un nombre de jours, par exemple « 5 ».");
        }
        if (days === STOP) break;
        if (days === SKIP) continue;
        await setNative(cell, String(days));
        cell.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        cell.blur?.();
        await waitFor(() => { const r = document.querySelector(`[data-planning-row="${id}"]`); return r && !r.querySelector("[data-planning-to-fill]"); }, { timeout: 15000 }).catch(() => null);
        await sleep(500);
      }
      const left = missing().length;
      io.say(left ? `Il reste ${left} durée${left > 1 ? "s" : ""} à renseigner : le planning les signale toujours.` : "Toutes les durées sont renseignées : le planning est recalculé.");
    }
  }
  const holdpoints = () => [...document.querySelectorAll("[data-planning-holdpoint]")].filter((h) => h.getAttribute("data-status") !== "RESOLVED");
  const open = holdpoints();
  if (open.length) {
    const go = await io.ask(`Le planning signale ${open.length} prérequis avant démarrage (conditions qui dépendent d’un autre lot ou d’un tiers). On les passe en revue ?`, { kind: "choice", options: [{ value: "yes", label: "Oui, un par un" }, { value: "no", label: "Non, plus tard" }] });
    if (go === "yes") {
      for (const id of open.map((h) => h.getAttribute("data-planning-holdpoint"))) {
        io.check();
        const item = document.querySelector(`[data-planning-holdpoint="${id}"]`);
        if (!item || item.getAttribute("data-status") === "RESOLVED") continue;
        await highlight(item, 600);
        const label = (item.querySelector("b")?.innerText || "Prérequis").trim();
        const before = (item.querySelector("small b")?.innerText || "").trim();
        const answer = await io.ask(`« ${label} »${before ? ` (avant « ${before} »)` : ""} : ce prérequis est-il déjà satisfait ?`, { kind: "choice", options: [{ value: "yes", label: "Oui, c’est satisfait" }, { value: SKIP, label: "Pas encore" }, { value: STOP, label: "Arrêter la revue" }] });
        if (answer === STOP) break;
        if (answer !== "yes") continue;
        await clickEl(item.querySelector("[data-planning-holdpoint-toggle]"));
        await waitFor(() => document.querySelector(`[data-planning-holdpoint="${id}"]`)?.getAttribute("data-status") === "RESOLVED", { timeout: 15000 }).catch(() => null);
      }
      const left = holdpoints().length;
      io.say(left ? `${left} prérequis reste${left > 1 ? "nt" : ""} à confirmer : les dates concernées restent provisoires.` : "Tous les prérequis sont confirmés.");
    }
  }
  io.say("Vous pouvez toujours ajuster chaque durée ou date directement dans le tableau du planning.");
}

// --- Faisabilité : cadrage question par question, points à traiter, estimation, notice -------------------

const fieldLabel = (el) => (el.closest("label, [class*=question], [class*=field], li, div")?.innerText || "").split("\n").map((s) => s.trim()).find(Boolean) || "";
const NOT_KNOWN = /Non connu/i;
const unknownValue = (el) => !el.value || el.value === "UNKNOWN";

async function askSelect(io, select, question) {
  if (!select || !visible(select) || !unknownValue(select)) return null;
  await highlight(select, 500);
  const options = [...select.options].filter((o) => o.value && !NOT_KNOWN.test(o.textContent)).map((o) => ({ value: o.value, label: o.textContent.trim() }));
  const answer = await io.ask(question || `${fieldLabel(select)} ?`, { kind: "choice", options: [...options, { value: SKIP, label: "Je ne sais pas encore" }, { value: STOP, label: "Terminer le cadrage" }] });
  if (answer === STOP) return STOP;
  if (answer !== SKIP) await setNative(select, answer, ["change"]);
  return answer;
}
async function askNumberField(io, input, question) {
  if (!input || !visible(input) || input.value) return null;
  await highlight(input, 500);
  for (;;) {
    const answer = await io.ask(question, { kind: "text", extras: [{ value: SKIP, label: "Je ne sais pas encore" }, { value: STOP, label: "Terminer le cadrage" }] });
    if (answer === SKIP || answer === STOP) return answer;
    const value = parseNumber(answer);
    if (value != null && value >= 0) { await fillNumber(input, value); return value; }
    io.say("Je n’ai pas compris ce nombre : écrivez par exemple « 850 ».");
  }
}

// Estimation : crée le scénario puis passe les postes un par un (quantité, prix proposé ou saisi, exclusion).
const rowOf = (cid) => document.querySelector(`tr[data-canon-component="${cid}"]`);
async function editNumber(button, inputSelector, value) {
  await clickEl(button);
  const input = await waitFor(inputSelector, { timeout: 5000 });
  input.focus();
  await setNative(input, String(value), ["input"]);
  input.blur();
  await sleep(900);
}
async function estimateScenario(io) {
  let shell = document.querySelector("[data-canon-no-scenario] [data-canon-create-shell]");
  if (shell) {
    const go = await io.ask("L’estimation par postes se fait dans un « scénario » : Calepin propose les postes de travaux à partir du cadrage. Je crée le scénario ?", { kind: "choice", options: [{ value: "yes", label: "Oui, créer le scénario" }, { value: "no", label: "Non, plus tard" }] });
    if (go !== "yes") return;
    await clickEl(shell);
    await waitFor("[data-canon-components]", { timeout: 20000 });
    await sleep(1500);
  }
  const ids = [...document.querySelectorAll("tr[data-canon-component]")].filter((tr) => tr.getAttribute("data-applicability") !== "USER_EXCLUDED" && tr.getAttribute("data-feas-state") !== "PRICED").map((tr) => tr.getAttribute("data-canon-component"));
  if (!ids.length) { if (document.querySelector("[data-canon-components]")) io.say("Le scénario ne contient aucun poste à chiffrer pour l’instant."); return; }
  const go = await io.ask(`Le scénario contient ${ids.length} poste${ids.length > 1 ? "s" : ""} à chiffrer. On les passe en revue un par un ?`, { kind: "choice", options: [{ value: "yes", label: "Oui, poste par poste" }, { value: "no", label: "Non, plus tard" }] });
  if (go !== "yes") return;
  for (const [i, cid] of ids.entries()) {
    io.check();
    let tr = rowOf(cid);
    if (!tr) continue;
    await highlight(tr, 600);
    const label = (tr.querySelector("td b")?.innerText || "ce poste").trim();
    const qtyButton = tr.querySelector("[data-feas-qty-text]");
    if (qtyButton && /À renseigner/.test(qtyButton.innerText) && !qtyButton.disabled) {
      const answer = await io.ask(`(${i + 1}/${ids.length}) « ${label} » : quelle quantité ?`, { kind: "text", extras: [{ value: SKIP, label: "Je ne sais pas encore" }, { value: STOP, label: "Arrêter la revue" }] });
      if (answer === STOP) break;
      const value = answer === SKIP ? null : parseNumber(answer);
      if (value != null) await editNumber(qtyButton, "[data-feas-qty]", value);
      tr = rowOf(cid);
    }
    const suggestion = tr.querySelector("[data-feas-suggestion]")?.innerText.trim();
    const canExclude = !!tr.querySelector("[data-feas-exclude]");
    const options = [...(suggestion ? [{ value: "use", label: `Utiliser le prix proposé (${suggestion})` }] : []), { value: "price", label: "Saisir mon prix unitaire" },
      ...(canExclude ? [{ value: "exclude", label: "Exclure ce poste" }] : []), { value: SKIP, label: "Passer" }, { value: STOP, label: "Arrêter la revue" }];
    const choice = await io.ask(`(${i + 1}/${ids.length}) « ${label} » : quel prix retenir ?`, { kind: "choice", options });
    if (choice === STOP) break;
    tr = rowOf(cid);
    if (choice === "use") { await clickEl(tr.querySelector("[data-feas-use-suggestion]")); await sleep(1200); }
    else if (choice === "price") {
      let value = null;
      while (value == null) {
        const answer = await io.ask(`Prix unitaire de « ${label} » en € HT ?`, { kind: "text", extras: [{ value: SKIP, label: "Finalement, passer" }] });
        if (answer === SKIP) break;
        value = parseNumber(answer);
        if (value == null) io.say("Je n’ai pas compris ce montant : écrivez par exemple « 45 ».");
      }
      if (value != null) await editNumber(rowOf(cid).querySelector("[data-feas-price-text]"), "[data-feas-unit-price]", value);
    } else if (choice === "exclude") {
      const menu = tr.querySelector("[data-feas-menu]"); if (menu) menu.open = true;
      await clickEl(tr.querySelector("[data-feas-exclude]")); await sleep(1200);
    }
    const confirm = rowOf(cid)?.querySelector("[data-feas-accept]");
    if (confirm && (choice === "use" || choice === "price")) { const menu = rowOf(cid).querySelector("[data-feas-menu]"); if (menu) menu.open = true; await clickEl(confirm); await sleep(1000); }
  }
  const total = document.querySelector("[data-feas-total-central], [data-feas-total-partial]")?.innerText.trim();
  io.say(total ? `Estimation actuelle du scénario : ${total} HT${document.querySelector("[data-feas-total-partial]") ? " (partielle : certains postes restent à chiffrer)" : ""}.` : "Les postes sans prix restent « À chiffrer » : vous pourrez les compléter plus tard.");
}

async function feasibility(io) {
  const tab = [...document.querySelectorAll('[data-project-section="feasibility"]')].find(visible);
  if (tab) await clickEl(tab);
  await waitFor(() => buttonText(/Créer la faisabilité/)() || document.querySelector("[data-feasibility-tab]"), { timeout: 30000 });
  const create = buttonText(/Créer la faisabilité/)();
  if (create) { io.say("Je crée l’étude de faisabilité du projet."); await clickEl(create); }
  await clickEl(await waitFor('[data-feasibility-tab="cadrage"]', { timeout: 30000 }));
  (await waitFor("[data-canon=cadrage] [data-open-all]", { timeout: 20000 })).click();   // les sections du cadrage sont fermées au départ
  await waitFor('[data-canon-field="project.project_nature"]', { timeout: 20000 });
  io.say("Commençons par le cadrage. Je vous pose les questions essentielles ; « Je ne sais pas encore » est une réponse tout à fait valable à ce stade.");

  // 1 · Cadrage
  const q = (sel) => document.querySelector(sel);
  const steps = [
    async () => askSelect(io, q('[data-canon-field="project.project_nature"]'), "Quelle est la nature du projet ?"),
    async () => askSelect(io, q('[data-canon-driver="building_type"]'), "Quelle est la destination du bâtiment ?"),
    async () => askSelect(io, q('[data-canon-field="project.occupied_site"]'), "Le site sera-t-il occupé pendant les travaux ?"),
    async () => {
      const area = [...document.querySelectorAll("textarea")].find((el) => visible(el) && /Programme/i.test(fieldLabel(el)));
      if (!area || area.value) return null;
      const answer = await io.ask("Décrivez en une phrase le programme ou le besoin principal (par exemple « Extension de 6 salles de classe et d’un préau »).", { kind: "text", extras: [{ value: SKIP, label: "Passer" }, { value: STOP, label: "Terminer le cadrage" }] });
      if (answer !== SKIP && answer !== STOP) { await typeInto(area, String(answer)); area.dispatchEvent(new Event("blur", { bubbles: true })); }
      return answer;
    },
    async () => askNumberField(io, q('[data-canon-driver="levels"]'), "Combien de niveaux compte le bâtiment ?"),
    async () => {
      const nature = q('[data-canon-field="project.project_nature"]')?.selectedOptions?.[0]?.textContent || "";
      const wanted = /neuve/i.test(nature) ? ["new_build_floor_area_m2"] : /Extension/i.test(nature) ? ["existing_floor_area_m2", "extension_floor_area_m2"]
        : /Rénovation|Restructuration/i.test(nature) ? ["existing_floor_area_m2", "affected_floor_area_m2"] : ["existing_floor_area_m2", "affected_floor_area_m2", "new_build_floor_area_m2"];
      for (const key of wanted) {
        const input = q(`[data-canon-area="${key}"]`);
        const result = await askNumberField(io, input, `${fieldLabel(input).replace(/\s*\(m²\)/, "") || "Surface"} : combien de m² ?`);
        if (result === STOP) return STOP;
      }
      return null;
    },
    async () => askSelect(io, q('[data-canon-driver="soil_knowledge"]'), "Connaissez-vous la nature du sol (étude de sol) ?"),
    async () => askSelect(io, q('[data-canon-driver="structural_knowledge"]'), "Connaissez-vous la structure existante ?"),
    async () => askSelect(io, q('[data-canon-driver="asbestos_status"]'), "Où en est la question de l’amiante ?"),
    async () => {
      const works = [...document.querySelectorAll("[data-canon-intervention]")].filter((el) => visible(el) && unknownValue(el));
      if (!works.length) return null;
      const picked = await io.ask("Quels travaux sont prévus ? Cochez tout ce qui s’applique (le reste restera « non connu »).", { kind: "multi", options: works.map((el) => ({ value: el.getAttribute("data-canon-intervention"), label: fieldLabel(el) })), extras: [{ value: SKIP, label: "Je ne sais pas encore" }] });
      for (const key of Array.isArray(picked) ? picked : []) {
        const el = q(`[data-canon-intervention="${key}"]`);
        const yes = [...el.options].find((o) => /^Oui$/i.test(o.textContent.trim()));
        if (yes) await setNative(el, yes.value, ["change"]);
      }
      return picked;
    },
    async () => {
      // Surfaces liées aux travaux cochés (toiture, façades, extérieurs) : demandées seulement si ces travaux sont prévus.
      const yes = (key) => /^Oui$/i.test(q(`[data-canon-intervention="${key}"]`)?.selectedOptions?.[0]?.textContent.trim() || "");
      const areas = [["ROOF", "roof_area_m2", "Surface de toiture concernée : combien de m² ?"], ["FACADE", "facade_area_m2", "Surface de façades concernée : combien de m² ?"],
        ["EXTERNAL_WORKS", "external_works_area_m2", "Surface des aménagements extérieurs : combien de m² ?"], ["VRD", "external_works_area_m2", "Surface des aménagements extérieurs (VRD) : combien de m² ?"]];
      for (const [work, key, question] of areas) {
        if (!yes(work)) continue;
        if ((await askNumberField(io, q(`[data-canon-area="${key}"]`), question)) === STOP) return STOP;
      }
      return null;
    },
    async () => {
      const lift = [...document.querySelectorAll("select")].find((el) => visible(el) && /Ascenseur existant/i.test(fieldLabel(el)));
      return askSelect(io, lift, "Y a-t-il un ascenseur existant ?");
    },
    async () => askNumberField(io, q('[data-canon-complement="buildings"]'), "Combien de bâtiments sont concernés ?"),
    async () => {
      const date = [...document.querySelectorAll('input[type="date"]')].find((el) => visible(el) && /Échéance/i.test(fieldLabel(el)));
      if (!date || date.value) return null;
      await highlight(date, 500);
      for (;;) {
        const answer = await io.ask("Avez-vous une échéance souhaitée de livraison ? Écrivez la date, par exemple « 30/06/2028 ».", { kind: "text", extras: [{ value: SKIP, label: "Pas d’échéance connue" }, { value: STOP, label: "Terminer le cadrage" }] });
        if (answer === SKIP || answer === STOP) return answer;
        const parsed = parseFrenchDate(answer);
        if (parsed) { await setNative(date, `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())}`); return parsed; }
        io.say("Je n’ai pas compris cette date : écrivez-la sous la forme « 30/06/2028 ».");
      }
    },
  ];
  for (const step of steps) { io.check(); if ((await step()) === STOP) break; }
  await sleep(1500);
  io.say("Le cadrage est enregistré.");

  // 2 · Points à traiter
  await clickEl(await waitFor('[data-feasibility-tab="points"]'));
  await sleep(1500);
  const points = [...document.querySelectorAll("[data-point]")].filter(visible);
  if (points.length) {
    const review = await io.ask(`Il reste ${points.length} point${points.length > 1 ? "s" : ""} à sécuriser (informations manquantes, documents à obtenir, décisions). Voulez-vous les passer en revue maintenant ?`, { kind: "choice", options: [{ value: "yes", label: "Oui, un par un" }, { value: "no", label: "Non, plus tard" }] });
    if (review === "yes") {
      for (const point of points) {
        io.check();
        if (!point.isConnected || !visible(point)) continue;
        await highlight(point, 600);
        const title = (point.querySelector("[data-point-title]")?.innerText || point.innerText.split("\n")[0]).trim();
        const buttons = [...point.querySelectorAll("button")].filter((b) => visible(b) && /Marquer comme prévu|Non applicable|Résoudre/.test(b.innerText));
        const answer = await io.ask(`« ${title} » : que faites-vous de ce point ?`, { kind: "choice", options: [...buttons.map((b, i) => ({ value: String(i), label: b.innerText.trim() })), { value: SKIP, label: "Le laisser à faire" }, { value: STOP, label: "Arrêter la revue" }] });
        if (answer === STOP) break;
        if (answer !== SKIP && buttons[+answer]) { await clickEl(buttons[+answer]); await sleep(800); }
      }
    }
  }

  // 3 · Estimation
  await clickEl(await waitFor('[data-feasibility-tab="estimation"], [data-feasibility-tab="estimate"]').catch(() => buttonText(/Estimation/)()));
  await sleep(1500);
  await estimateScenario(io);
  const ratio = byText("summary", /Repère global/)();
  if (ratio && !ratio.parentElement.open) { await clickEl(ratio); await sleep(500); }
  const amount = document.querySelector("[data-global-estimate-amount]");
  if (amount && visible(amount) && !amount.value) {
    await highlight(amount, 500);
    const budget = await io.ask("Avez-vous déjà une enveloppe globale de travaux (en € HT) ? C’est facultatif à ce stade.", { kind: "text", extras: [{ value: SKIP, label: "Pas encore" }] });
    const value = budget === SKIP ? null : parseNumber(budget);
    if (value != null) await fillNumber(amount, value);
  }

  // 4 · Notice
  const go = await io.ask("Je prépare la notice de faisabilité (la synthèse de l’étude) avec les informations actuelles ?", { kind: "choice", options: [{ value: "yes", label: "Oui, préparer la notice" }, { value: "no", label: "Non, plus tard" }] });
  if (go !== "yes") { io.say("D’accord. Vous pourrez la préparer plus tard depuis l’onglet « Notice »."); return; }
  await clickEl(await waitFor('[data-feasibility-tab="notice"]').catch(() => buttonText(/Notice/)()));
  await sleep(1500);
  const warnings = async () => {
    const proceed = buttonText(/Continuer quand même/)();
    if (!proceed) return true;
    const dialog = proceed.closest("[role=dialog], aside, section, div");
    const reason = (dialog?.innerText || "").split("\n").map((s) => s.trim()).filter((s) => s && !/Annuler|Continuer quand même|^×$/.test(s)).slice(1).join(" ");
    const go = await io.ask(`Attention : ${reason || "la notice peut être incomplète."} Je continue quand même ?`, { kind: "choice", options: [{ value: "yes", label: "Oui, continuer" }, { value: "no", label: "Non, compléter d’abord" }] });
    if (go !== "yes") { const cancel = buttonText(/^Annuler$/)(); if (cancel) await clickEl(cancel); io.say("D’accord. Traitez les points ouverts dans « Points à traiter », puis redemandez-moi la notice."); return false; }
    await clickEl(proceed); await sleep(1200); return true;
  };
  if (!(await warnings())) return;
  // La notice se construit d'elle-même ; un bouton « Générer » n'existe que dans certains cas.
  const generate = await waitFor("[data-notice-generate]:not([disabled]), [data-notice-regenerate]:not([disabled])", { timeout: 2500 }).catch(() => null);
  if (generate) {
    await clickEl(generate);
    await sleep(800);
    if (!(await warnings())) return;
    const premature = await waitFor("[data-notice-premature-continue], [data-notice-confirm]", { timeout: 3000 }).catch(() => null);
    if (premature) await clickEl(premature);
    io.say("La notice est en cours de rédaction…");
  }
  await waitFor(() => (document.querySelector("[data-notice-section], [data-notice-document], [data-notice-preview], [data-notice-decision]") || byText("h2, h3", /Notice de faisabilité/)()) && !document.querySelector("[data-notice-loading]"), { timeout: 240000, interval: 1500 })
    .catch(() => { throw new Error("la notice n’est pas apparue"); });
  await sleep(1200);
  // Décision du maître d'œuvre : c'est à l'utilisateur de conclure, l'Assistant coche seulement son choix.
  const radios = [...document.querySelectorAll("input[type=radio]")].filter((r) => visible(r) && /Faisable|Informations insuffisantes|Incompatibilit/.test(r.closest("label")?.innerText || ""));
  if (radios.length && !radios.some((r) => r.checked)) {
    const decision = await io.ask("Dernière étape : quelle est votre conclusion de maître d’œuvre à ce stade ? (Calepin ne choisit pas à votre place.)", { kind: "choice", options: [...radios.map((r, i) => ({ value: String(i), label: r.closest("label").innerText.trim().split("\n")[0] })), { value: SKIP, label: "Je déciderai plus tard" }] });
    if (decision !== SKIP) { await clickEl(radios[+decision].closest("label") || radios[+decision]); await sleep(800); }
  }
  io.say("La notice de faisabilité est prête. Relisez-la (« Aperçu MOA » montre la version destinée au maître d’ouvrage), puis utilisez « Exporter ». Les informations du cadrage seront reprises dans le CCTP.");
}

export const TOURS = {
  create_project: {
    title: "Créer un projet",
    async run(io) {
      io.say("Très bien, je m’occupe de la création du projet. Je vais remplir le formulaire à votre place : répondez simplement à mes questions. Vous pouvez arrêter à tout moment.");
      window.dispatchEvent(new CustomEvent("calepin:palette-action", { detail: { action: "new-project" } }));
      await waitFor("[data-new-entry-name]", { timeout: 20000 });
      io.check();

      let name = "";
      while (name.length < 2) name = String(await io.ask("Quel est le nom du projet ? (par exemple « Groupe scolaire Les Platanes »)", { kind: "text" })).trim();
      await typeInto(document.querySelector("[data-new-entry-name]"), name);

      const docs = await io.ask("Avez-vous des documents du projet à me confier (programme, plans, rapport, ancien CCTP…) ? L’IA les lira pour préremplir le projet.", {
        kind: "choice", options: [{ value: "yes", label: "Oui, j’ai des documents" }, { value: "no", label: "Non, projet vide" }] });
      await clickEl(await waitFor(`[data-new-entry-mode="${docs === "yes" ? "FROM_DOCUMENTS" : "EMPTY"}"]`));

      const modules = [...document.querySelectorAll("[data-new-entry-choice]")].map((el) => ({ value: el.dataset.newEntryChoice, label: el.querySelector("b")?.textContent.trim() || el.dataset.newEntryChoice }));
      const first = await io.ask("Par quoi voulez-vous commencer ? (les autres modules resteront accessibles)", { kind: "choice", options: modules });
      await clickEl(await waitFor(`[data-new-entry-choice="${first}"]`));

      let files = [], lots = [];
      if (docs === "yes") {
        const picked = await io.ask("Choisissez les documents à importer (PDF, Word, Excel ou images).", { kind: "files" });
        files = Array.isArray(picked) ? picked : [];
        if (files.length) lots = await askLots(io);
      }
      const label = modules.find((m) => m.value === first)?.label || first;
      const ok = await io.ask(`Je récapitule : projet « ${name} », ${docs === "yes" ? `${files.length} document${files.length > 1 ? "s" : ""} à importer${lots.length ? ` (${lots.length} lot${lots.length > 1 ? "s" : ""})` : ""}` : "sans document"}, en commençant par ${label}. Je crée le projet ?`, {
        kind: "choice", options: [{ value: "yes", label: "Oui, créer le projet" }, { value: "no", label: "Non, arrêter" }] });
      if (ok !== "yes") { io.say("D’accord, je n’ai rien créé. Le formulaire reste ouvert si vous voulez le terminer vous-même."); return; }
      await clickEl(await waitFor("[data-new-entry-create]:not([disabled])"));
      await waitFor("[data-project-section]", { timeout: 30000 });
      io.say(`Le projet « ${name} » est créé.`);
      if (files.length) await ingestDocuments(io, files, lots);
      const next = document.querySelector("[data-documents-start-continue]");
      if (next) { await highlight(next, 1500); io.say(`Quand vous aurez vérifié les informations, cliquez sur « ${next.textContent.trim()} » pour passer à la suite.`); }
      io.say("Le mode guidé est terminé. Je reste disponible si vous avez une autre question.");
    },
  },
  write_lot: {
    title: "Rédiger un lot",
    async run(io) {
      if (!document.querySelector("[data-project-section]")) { io.say("Ouvrez d’abord le projet concerné, puis redemandez-moi de rédiger un lot."); return; }
      await writeLot(io);
      io.say("Le mode guidé est terminé. Je reste disponible si vous avez une autre question.");
    },
  },
  launch_consultation: {
    title: "Lancer une consultation",
    async run(io) {
      if (!document.querySelector("[data-project-section]")) { io.say("Ouvrez d’abord le projet concerné, puis redemandez-moi de lancer la consultation."); return; }
      await launchConsultation(io);
      io.say("Le mode guidé est terminé. Je reste disponible si vous avez une autre question.");
    },
  },
  dpgf_planning: {
    title: "DPGF et planning",
    async run(io) {
      if (!document.querySelector("[data-project-section]")) { io.say("Ouvrez d’abord le projet concerné, puis redemandez-moi."); return; }
      await dpgfAndPlanning(io);
      io.say("Le mode guidé est terminé. Je reste disponible si vous avez une autre question.");
    },
  },
  feasibility: {
    title: "Faisabilité",
    async run(io) {
      if (!document.querySelector("[data-project-section]")) { io.say("Ouvrez d’abord le projet concerné, puis redemandez-moi."); return; }
      await feasibility(io);
      io.say("Le mode guidé est terminé. Je reste disponible si vous avez une autre question.");
    },
  },
  import_documents: {
    title: "Importer des documents",
    async run(io) {
      if (!document.querySelector("[data-project-section]")) { io.say("Ouvrez d’abord le projet concerné, puis redemandez-moi d’importer vos documents."); return; }
      const picked = await io.ask("Choisissez les documents à importer dans ce projet (PDF, Word, Excel ou images).", { kind: "files" });
      if (!picked?.length) { io.say("Aucun document choisi : je m’arrête là."); return; }
      await ingestDocuments(io, picked);
      io.say("Le mode guidé est terminé. Je reste disponible si vous avez une autre question.");
    },
  },
};
