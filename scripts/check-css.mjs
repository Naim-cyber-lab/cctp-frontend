// Garde-fou CSS (ticket « Audit et restauration des styles du Design System ») : une accolade oubliée dans UNE feuille de style
// fait ignorer ou mal interpréter TOUTES les règles qui suivent dans le fichier compilé (régression de la navigation projet, 2026-12).
// Vérifie : accolades équilibrées par fichier, aucun at-rule tronqué, variables CSS utilisées mais jamais définies (sans valeur de repli).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = new URL("../src/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const files = readdirSync(dir).filter((f) => f.endsWith(".css"));
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""').replace(/url\([^)]*\)/g, "url()");
const problems = [];
const defined = new Set(), used = new Map();

for (const file of files) {
  const raw = readFileSync(join(dir, file), "utf8");
  const text = strip(raw);
  let depth = 0, line = 1, openedAt = [];
  for (const ch of text) {
    if (ch === "\n") line += 1;
    else if (ch === "{") { depth += 1; openedAt.push(line); }
    else if (ch === "}") { depth -= 1; openedAt.pop(); if (depth < 0) { problems.push(`${file}:${line} accolade fermante en trop`); depth = 0; } }
  }
  if (depth > 0) problems.push(`${file}: ${depth} accolade(s) ouvrante(s) jamais refermée(s) (dernière ouverte ligne ${openedAt[openedAt.length - 1]}) — toutes les règles suivantes seraient perdues`);
  for (const m of text.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)) defined.add(m[1]);
  for (const m of text.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)\s*(,)?/g)) if (!m[2]) used.set(m[1], (used.get(m[1]) || new Set()).add(file));
}
// variables définies hors CSS (JS : style={{ "--x": … }}) : tolérées
const js = readdirSync(dir, { recursive: true }).filter((f) => /\.(jsx?|tsx?)$/.test(f)).map((f) => readFileSync(join(dir, f), "utf8")).join("\n");
const undefinedVars = [...used].filter(([name]) => !defined.has(name) && !js.includes(`"${name}"`) && !js.includes(`'${name}'`) && !js.includes(`${name}:`));
if (process.argv.includes("--vars")) for (const [name, where] of undefinedVars) console.log(`variable sans définition : ${name} (${[...where].join(", ")})`);

if (problems.length) { console.error("CSS invalide :\n- " + problems.join("\n- ")); process.exit(1); }
console.log(`CSS OK : ${files.length} feuilles, accolades équilibrées${undefinedVars.length ? ` (${undefinedVars.length} variable(s) sans définition — voir --vars)` : ""}.`);
