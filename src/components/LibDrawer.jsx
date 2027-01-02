import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import "../library.css";

/** Fiche ouverte sur le côté dans la Bibliothèque. `dirty` : une saisie non enregistrée n'est jamais perdue sans question. */
export function LibDrawer({ title, over, under, onClose, dirty = false, children, ...rest }) {
  const box = useRef(null), leave = useRef(null);
  leave.current = () => { if (!dirty || window.confirm("Votre modification n’est pas enregistrée.\nQuitter sans enregistrer ?")) onClose(); };
  useEffect(() => {
    const before = document.activeElement, onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); leave.current(); } };
    box.current?.focus();
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); before?.focus?.(); };
  }, []);
  return <div className="lib-veil" onMouseDown={(event) => event.target === event.currentTarget && leave.current()}>
    <aside ref={box} tabIndex={-1} className="lib lib-drawer" role="dialog" aria-modal="true" aria-label={title} {...rest}>
      <header>{over || under ? <div className="lib-drawer-title">{over && <small>{over}</small>}<h2>{title}</h2>{under && <p>{under}</p>}</div> : <h2>{title}</h2>}<button type="button" className="lib-icon" aria-label="Fermer" data-drawer-close onClick={() => leave.current()}><X size={18} /></button></header>
      {children}
    </aside></div>;
}
