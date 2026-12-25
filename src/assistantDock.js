import { useEffect, useSyncExternalStore } from "react";

// Un seul assistant : l'Assistant Calepin. Les autres outils IA (questionnaire, rédaction du lot) s'y rangent en onglets au lieu d'ouvrir leur propre panneau.
// Ce petit registre relie l'Assistant (qui fournit les emplacements) et les écrans (qui y affichent leur contenu, via un portail React : leur état est conservé).
const nodes = {};
const tabs = new Map();
const listeners = new Set();
let version = 0;
const emit = () => { version += 1; listeners.forEach((listener) => listener()); };
const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
const snapshot = () => version;

/** L'Assistant Calepin appelle ceci pour chaque emplacement d'onglet affiché. */
export function setDockSlot(id, node) { if (nodes[id] === node) return; if (node) nodes[id] = node; else delete nodes[id]; emit(); }
/** Ouvre l'Assistant Calepin, sur un onglet précis si besoin ; `prompt` pré-remplit une demande dans la conversation. */
export function openAssistant(detail = {}) { window.dispatchEvent(new CustomEvent("calepin:assistant-open", { detail })); }

/** Données de l'Assistant : onglets déclarés par les écrans + emplacements disponibles. */
export function useDockState() {
  useSyncExternalStore(subscribe, snapshot);
  return { tabs: [...tabs.entries()].map(([id, label]) => ({ id, label })), node: (id) => nodes[id] || null };
}

/** Un écran déclare un onglet de l'Assistant tant qu'il est affiché et reçoit l'emplacement (null si l'Assistant est fermé). */
export function useDockTab(id, label, enabled = true) {
  useEffect(() => {
    if (!enabled) return undefined;
    tabs.set(id, label); emit();
    return () => { tabs.delete(id); emit(); };
  }, [id, label, enabled]);
  useSyncExternalStore(subscribe, snapshot);
  return enabled ? nodes[id] || null : null;
}
