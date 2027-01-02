import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import "../writing-preview.css";

// Fenêtres ouvertes par-dessus un panneau, et assistant : un clic dedans ne ferme pas le panneau.
const ABOVE = "[role=dialog], [role=alertdialog], [data-save-template-modal], [data-site-assistant]";

/** Fermeture commune des panneaux de personnalisation : clic à l'extérieur, croix, Échap.
 *  Une saisie non enregistrée n'est jamais perdue ni enregistrée d'office : Enregistrer, Abandonner ou Continuer.
 *  `node` : référence du panneau ; `dirty` : valeur, ou fonction lue au moment de fermer ; `outside` : écouter les clics de toute la page (inutile avec un voile). `onSave` renvoie false si l'enregistrement a échoué. */
export function usePanelGuard({ node, dirty = false, onClose, onSave = null, onStay = null, outside = true, ignoreKey = null }) {
  const [leaving, setLeaving] = useState(null), [busy, setBusy] = useState(false), now = useRef({});
  now.current = { isDirty: () => (typeof dirty === "function" ? dirty() : dirty), onClose, onSave, onStay, ignoreKey, leaving };
  const requestClose = useCallback(() => { if (now.current.isDirty()) setLeaving({ target: null }); else now.current.onClose(); }, []);
  useEffect(() => {
    const parked = () => Boolean(node.current?.closest("[inert]"));
    const covered = () => [...document.querySelectorAll("[data-writing-block-drawer], [data-save-template-modal], [data-work-source]")].some((one) => one !== node.current && !one.contains(node.current));
    // phase de capture : le panneau se ferme, puis le même clic garde son effet sur le bouton visé
    const onClick = (event) => {
      if (!node.current || !event.target.isConnected || node.current.contains(event.target) || parked()) return;
      const above = event.target.closest?.(ABOVE);
      if (above && !above.contains(node.current)) return;
      if (!now.current.isDirty()) { now.current.onClose(); return; }
      event.preventDefault(); event.stopPropagation(); setLeaving({ target: event.target });
    };
    const onKey = (event) => {
      if (event.key !== "Escape" || parked() || covered() || (!now.current.leaving && now.current.ignoreKey?.(event))) return;
      event.stopPropagation();
      if (now.current.leaving) { setLeaving(null); now.current.onStay?.(); } else requestClose();
    };
    if (outside) document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); };
  }, [node, outside, requestClose]);
  const leave = () => { const target = leaving?.target; setLeaving(null); now.current.onClose(); if (target?.isConnected) setTimeout(() => target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window })), 0); };
  const keep = async () => { setBusy(true); try { if (await now.current.onSave() === false) { setLeaving(null); now.current.onStay?.(); } else leave(); } finally { setBusy(false); } };
  const dialog = leaving && createPortal(<div className="panel-guard" data-panel-guard><div role="alertdialog" aria-modal="true" aria-label="Modifications non enregistrées">
    <h3>Vos modifications ne sont pas enregistrées</h3>
    <div><button type="button" data-guard-continue autoFocus onClick={() => { setLeaving(null); now.current.onStay?.(); }}>Continuer</button><button type="button" data-guard-abandon disabled={busy} onClick={leave}>Abandonner</button>{onSave && <button type="button" className="is-main" data-guard-save disabled={busy} onClick={keep}>{busy ? "Enregistrement…" : "Enregistrer"}</button>}</div></div></div>, document.body);
  return { requestClose, dialog };
}
