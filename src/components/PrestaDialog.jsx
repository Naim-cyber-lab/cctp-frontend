import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import "../prestations.css";

/** Fenêtre centrale commune : en-tête et pied fixes, contenu qui défile, clavier gardé à l'intérieur. */
export function PrestaDialog({ title, subtitle, onClose, dirty = false, footer, children, wide = false, bodyRef, ...rest }) {
  const box = useRef(null), leave = useRef(null);
  leave.current = () => { if (!dirty || window.confirm("Votre saisie n’est pas enregistrée.\nQuitter sans enregistrer ?")) onClose(); };
  useEffect(() => {
    const before = document.activeElement, flow = document.body.style.overflow;
    const onKey = (event) => {
      if (event.key === "Escape") { event.stopPropagation(); leave.current(); }
      if (event.key !== "Tab" || !box.current) return;
      const all = [...box.current.querySelectorAll("button,input,select,textarea,a[href],summary")].filter((node) => !node.disabled && node.offsetParent), first = all[0], last = all.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("keydown", onKey, true); document.body.style.overflow = flow; before?.focus?.(); };
  }, []);
  return createPortal(<div className="presta-veil" onMouseDown={(event) => event.target === event.currentTarget && leave.current()}>
    <div ref={box} tabIndex={-1} className={`presta${wide ? " is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} {...rest}>
      <header><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button type="button" className="presta-x" aria-label="Fermer" data-presta-close onClick={() => leave.current()}><X size={18} /></button></header>
      <div className="presta-body" ref={bodyRef}>{children}</div>
      {footer && <footer>{footer}</footer>}
    </div></div>, document.body);
}
