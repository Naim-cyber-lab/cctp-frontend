/** Comportement commun des menus « … » (<details class="row-menu"> et <details data-menu>) :
 *  un clic à l'extérieur, Échap ou un défilement significatif les ferme ; un clic sur une action les ferme après l'action ;
 *  un seul menu est ouvert à la fois. Installé une seule fois pour toute l'application. */
const SELECTOR = "details.row-menu[open], details[data-menu][open]";
const openMenus = () => Array.from(document.querySelectorAll(SELECTOR));
const close = (except) => openMenus().forEach((menu) => { if (menu !== except) menu.removeAttribute("open"); });

export function installMenuBehavior() {
  if (typeof document === "undefined" || window.__calepinMenuBehavior) return;
  window.__calepinMenuBehavior = true;
  let scrollStart = null;
  document.addEventListener("pointerdown", (event) => {
    const inside = event.target instanceof Element ? event.target.closest("details.row-menu, details[data-menu]") : null;
    close(inside);
  }, true);
  document.addEventListener("click", (event) => {
    const item = event.target instanceof Element ? event.target.closest("details.row-menu [role=menuitem], details.row-menu .row-menu-list button, details[data-menu] [role=menuitem]") : null;
    if (item && !item.disabled) { const menu = item.closest("details"); setTimeout(() => menu?.removeAttribute("open"), 0); }
  }, true);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape") close(null); }, true);
  // Un seul menu ouvert : l'ouverture d'un menu ferme les autres (l'événement toggle ne remonte pas, d'où la capture).
  document.addEventListener("toggle", (event) => { const target = event.target; if (target instanceof HTMLDetailsElement && target.open && target.matches("details.row-menu, details[data-menu]")) close(target); }, true);
  window.addEventListener("scroll", () => {
    if (!openMenus().length) { scrollStart = null; return; }
    if (scrollStart === null) { scrollStart = window.scrollY; return; }
    if (Math.abs(window.scrollY - scrollStart) > 60) { scrollStart = null; close(null); }
  }, { passive: true, capture: true });
}
