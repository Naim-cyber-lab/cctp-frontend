import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Search, Sparkles, Star, BookText, FolderOpen } from "lucide-react";
import { apiFetch } from "../api/client";

/** Recherche globale (Ctrl+K) : projets, passages de lots, clauses (favoris et clauses validées de l'agence) et actions. Flèches pour naviguer, Entrée pour ouvrir, Échap pour fermer. */
const ACTIONS = [
  { id: "new", label: "Nouveau projet", hint: "Créer un projet", event: "calepin:palette-action", detail: { action: "new-project" } },
  { id: "projects", label: "Vos projets", hint: "Aller à la liste des projets", event: "calepin:palette-action", detail: { action: "projects" } },
  { id: "library", label: "Bibliothèque de l’agence", hint: "Aller à la Bibliothèque", event: "calepin:palette-action", detail: { action: "library" } },
];
const fold = (text) => String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

function Highlight({ text, query }) {
  const source = String(text || ""), needle = fold(query).trim();
  const index = needle ? fold(source).indexOf(needle) : -1;
  if (index < 0 || fold(source).length !== source.length) return <>{source}</>;
  return <>{source.slice(0, index)}<mark>{source.slice(index, index + needle.length)}</mark>{source.slice(index + needle.length)}</>;
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [data, setData] = useState({ projects: [], passages: [], clauses: [] });
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const input = useRef(null);
  const request = useRef(0);

  useEffect(() => {
    const onKey = (event) => {
      if ((event.ctrlKey || event.metaKey) && String(event.key).toLowerCase() === "k") { event.preventDefault(); setOpen((value) => !value); }
      else if (event.key === "Escape") setOpen(false);
    };
    const onOpen = () => setOpen(true);
    window.addEventListener("keydown", onKey); window.addEventListener("calepin:open-search", onOpen);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("calepin:open-search", onOpen); };
  }, []);
  useEffect(() => { if (open) { setQuery(""); setData({ projects: [], passages: [], clauses: [] }); setActive(0); setTimeout(() => input.current?.focus(), 30); } }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const text = query.trim();
    if (text.length < 2) { setData({ projects: [], passages: [], clauses: [] }); return undefined; }
    const id = ++request.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try { const result = await apiFetch(`/search/global?q=${encodeURIComponent(text)}`); if (id === request.current) { setData(result); setActive(0); } }
      catch { if (id === request.current) setData({ projects: [], passages: [], clauses: [] }); }
      finally { if (id === request.current) setLoading(false); }
    }, 180);
    return () => clearTimeout(timer);
  }, [query, open]);

  const rows = useMemo(() => {
    const needle = fold(query).trim();
    const actions = ACTIONS.filter((item) => !needle || fold(`${item.label} ${item.hint}`).includes(needle));
    return [
      ...data.projects.map((item) => ({ key: `p${item.id}`, group: "Projets", icon: FolderOpen, title: item.name, sub: `${item.lots} lot${item.lots > 1 ? "s" : ""}${item.archived ? " · archivé" : ""}`, run: () => window.dispatchEvent(new CustomEvent("calepin:open-project", { detail: { id: item.id } })) })),
      ...data.passages.map((item) => ({ key: `l${item.projectId}${item.chapterId}`, group: "Lots et passages", icon: FileText, title: `${item.projectName} — ${item.chapterTitle}`, sub: item.excerpt, run: () => window.dispatchEvent(new CustomEvent("calepin:open-project", { detail: { id: item.projectId, chapterId: item.chapterId } })) })),
      ...data.clauses.map((item) => ({ key: `c${item.kind}${item.id}`, group: "Clauses", icon: item.kind === "favorite" ? Star : BookText, title: item.label, sub: `${item.source} · ${item.excerpt}`, run: () => window.dispatchEvent(new CustomEvent("calepin:open-library", { detail: { target: { section: "clauses" } } })) })),
      ...actions.map((item) => ({ key: `a${item.id}`, group: "Actions", icon: Sparkles, title: item.label, sub: item.hint, run: () => window.dispatchEvent(new CustomEvent(item.event, { detail: item.detail })) })),
    ];
  }, [data, query]);

  if (!open) return null;
  const choose = (row) => { setOpen(false); row?.run(); };
  const onKeyDown = (event) => {
    if (event.key === "ArrowDown") { event.preventDefault(); setActive((value) => Math.min(rows.length - 1, value + 1)); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setActive((value) => Math.max(0, value - 1)); }
    else if (event.key === "Enter") { event.preventDefault(); choose(rows[active]); }
  };
  let lastGroup = "";
  return <div className="command-palette-backdrop" data-command-palette role="dialog" aria-modal="true" aria-label="Recherche globale" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
    style={{ position: "fixed", inset: 0, background: "rgba(16,38,30,.35)", zIndex: 300, display: "grid", justifyItems: "center", alignItems: "start", paddingTop: "12vh" }}>
    <div style={{ width: "min(640px, 94vw)", background: "#fff", borderRadius: 14, boxShadow: "0 18px 60px rgba(0,0,0,.25)", overflow: "hidden" }}>
      <label style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid #e2e6dd" }}><Search size={18} />
        <input ref={input} data-palette-input value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={onKeyDown} placeholder="Rechercher un projet, un lot, une clause… (Ctrl+K)" aria-label="Rechercher" style={{ flex: 1, border: "none", outline: "none", fontSize: 16 }} />
        {loading && <small className="muted">…</small>}</label>
      <ul role="listbox" data-palette-results style={{ listStyle: "none", margin: 0, padding: 6, maxHeight: "52vh", overflow: "auto" }}>
        {rows.map((row, index) => { const header = row.group !== lastGroup ? row.group : null; lastGroup = row.group; const Icon = row.icon;
          return <li key={row.key} role="presentation">
            {header && <div className="muted" style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", padding: "8px 10px 2px" }} data-palette-group={header}>{header}</div>}
            <button type="button" role="option" aria-selected={index === active} data-palette-item={row.key} onMouseEnter={() => setActive(index)} onClick={() => choose(row)}
              style={{ display: "flex", gap: 10, width: "100%", textAlign: "left", alignItems: "flex-start", padding: "8px 10px", borderRadius: 8, border: "none", background: index === active ? "#eef6f1" : "transparent", cursor: "pointer" }}>
              <Icon size={16} style={{ marginTop: 3, flex: "none" }} /><span style={{ minWidth: 0 }}><b style={{ display: "block" }}><Highlight text={row.title} query={query} /></b><small className="muted" style={{ display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><Highlight text={row.sub} query={query} /></small></span></button></li>; })}
        {!rows.length && <li className="muted" style={{ padding: 14 }} data-palette-empty>Aucun résultat.</li>}
      </ul>
    </div>
  </div>;
}
