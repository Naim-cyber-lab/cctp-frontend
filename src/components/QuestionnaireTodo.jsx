import { useState } from "react";
import { createPortal } from "react-dom";
import { LibDrawer } from "./LibDrawer";

const TABS = [["confirm", "À confirmer"], ["conflict", "Conflits"], ["missing", "À compléter"], ["documents", "Issues des documents"]];
const EMPTY = { confirm: "Aucune réponse à confirmer.", conflict: "Aucun conflit à résoudre.", missing: "Aucune information nécessaire ne manque.", documents: "Aucune réponse ne vient d’un document." };

/** Tout ce qui demande une décision, traitable sans quitter le questionnaire. `lists` : éléments par onglet ; `render` : la question et ses boutons. */
export function QuestionnaireTodo({ lists, start, titleOf, render, proposals, onClose }) {
  const [tab, setTab] = useState(() => start || (TABS.find(([id]) => lists[id].length) || TABS[0])[0]);
  const count = (id) => lists[id].length + (id === "confirm" ? proposals?.count || 0 : 0), rows = lists[tab], groups = [...new Set(rows.map((row) => row.scope))];
  return createPortal(<LibDrawer title="À traiter" onClose={onClose} data-todo-panel>
    <div className="pl-todo">
      <div className="pl-todo-tabs" role="group" aria-label="Que voulez-vous voir ?">{TABS.map(([id, label]) => <button key={id} type="button" aria-pressed={tab === id} data-review-filter={id} onClick={() => setTab(id)}>{label} ({count(id)})</button>)}</div>
      {tab === "confirm" && proposals?.node}
      {count(tab) === 0 && <p data-todo-empty>{EMPTY[tab]}</p>}
      <div data-review-list>{groups.map((scope) => <section key={scope} className="pl-todo-group"><h3>{titleOf(scope)}</h3>{rows.filter((row) => row.scope === scope).map((row) => <div key={row.key} className="pl-todo-row" data-todo-row={row.id}>{render(row, tab)}</div>)}</section>)}</div>
    </div>
  </LibDrawer>, document.body);
}
