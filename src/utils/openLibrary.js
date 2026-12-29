export const openLibraryAt = (projectId, target) => window.dispatchEvent(new CustomEvent("calepin:open-library", { detail: { projectId, target } }));
