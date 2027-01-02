const API = import.meta.env.VITE_API_URL || "/api";

async function fetchDocument(path) {
  const response = await fetch(`${API}${path}`, { credentials: "include" });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(typeof body.detail === "string" ? body.detail : "Impossible d'ouvrir ce document"); }
  return response;
}
const save = (url, name) => { const a = document.createElement("a"); a.href = url; a.download = name; a.click(); };
/** Ouvre un document du dossier : PDF dans un nouvel onglet, autres fichiers en téléchargement. */
export async function openDocument(path, name) {
  const blob = await (await fetchDocument(path)).blob(), url = URL.createObjectURL(blob);
  if (blob.type === "application/pdf" || /\.(png|jpe?g|txt)$/i.test(name)) window.open(url, "_blank", "noopener"); else save(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
/** Télécharge un fichier sous le nom donné par le serveur. */
export async function downloadDocument(path, fallback) {
  const response = await fetchDocument(path), named = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") || "");
  const url = URL.createObjectURL(await response.blob());
  save(url, named?.[1] || fallback);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
