import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Liste d'un menu « Autres actions » : toujours attachée à son bouton, entièrement visible dans la fenêtre,
 *  ouverte vers le bas (ou le haut si l'espace manque), alignée à droite ou à gauche du bouton selon la place.
 *  Se ferme au clic extérieur, avec Échap ou au défilement. Les menus de la page sont exclusifs (un seul ouvert). */
export function FloatingMenuList({ onClose, children, minWidth = 240 }) {
  const ref = useRef(null);
  const [style, setStyle] = useState({ position: "fixed", visibility: "hidden", top: 0, left: 0, minWidth });
  useLayoutEffect(() => {
    const list = ref.current, trigger = list?.parentElement?.querySelector(":scope > button");
    if (!list || !trigger) return;
    const place = () => {
      const t = trigger.getBoundingClientRect(), h = list.offsetHeight, w = Math.max(list.offsetWidth, minWidth), margin = 8;
      const below = window.innerHeight - t.bottom - margin, above = t.top - margin;
      const top = h <= below || below >= above ? t.bottom + 4 : Math.max(margin, t.top - h - 4);
      let left = t.right - w;                                   // aligné sur le bord droit du bouton
      if (left < margin) left = t.left;                         // pas de place à gauche : aligné sur le bord gauche
      left = Math.max(margin, Math.min(left, window.innerWidth - w - margin));
      setStyle({ position: "fixed", visibility: "visible", top, left, minWidth, maxWidth: `calc(100vw - ${2 * margin}px)`, maxHeight: Math.max(120, window.innerHeight - 2 * margin), overflowY: "auto", zIndex: 60 });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [minWidth]);
  useEffect(() => {
    const trigger = ref.current?.parentElement;
    const out = (event) => { if (!trigger?.contains(event.target)) onClose?.(); };
    const key = (event) => { if (event.key === "Escape") { event.stopPropagation(); onClose?.(); } };
    const scroll = (event) => { if (!ref.current?.contains(event.target)) onClose?.(); };
    document.addEventListener("pointerdown", out, true); document.addEventListener("keydown", key, true); window.addEventListener("scroll", scroll, true);
    return () => { document.removeEventListener("pointerdown", out, true); document.removeEventListener("keydown", key, true); window.removeEventListener("scroll", scroll, true); };
  }, [onClose]);
  return <span ref={ref} className="frl-menu-list" role="menu" style={style}>{children}</span>;
}
