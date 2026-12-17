// 1025 — Un seul overlay à la fois sur mobile : menu, Assistant, Discussion et « À faire » s'excluent. Chaque propriétaire déclare son état (setOverlay) et se ferme quand un autre se réclame (claimOverlay).
export const isMobileViewport = () => typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches;
const open = new Set();
export function setOverlay(name, on) {
  if (on) open.add(name); else open.delete(name);
  if (typeof document !== "undefined") document.body.dataset.overlay = [...open].join(" ");
}
export function claimOverlay(name) {
  if (isMobileViewport()) window.dispatchEvent(new CustomEvent("calepin:overlay-exclusive", { detail: { except: name } }));
}
export function onOverlayExclusive(name, close) {
  const handler = (event) => { if (event.detail?.except !== name) close(); };
  window.addEventListener("calepin:overlay-exclusive", handler);
  return () => window.removeEventListener("calepin:overlay-exclusive", handler);
}
