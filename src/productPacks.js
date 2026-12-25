// DZ-02 : ProductPackConfig — la navigation, les libellés et la devise dépendent du PACK de l'agence (PACK_FR | PACK_DZ), jamais de « if country === "DZ" » dispersés.
// Même application, mêmes moteurs : un onglet « engine » affiche l'écran existant ; un onglet « shell » affiche un état vide honnête tant que le référentiel métier du pays n'existe pas.
// `section` = identifiant de section du moteur existant (overview, documents, feasibility, cctp, estimate, planning, consultation).
const engine = (id, label, note) => ({ id, label, kind: "engine", note });
const shell = (id, label, emptyTitle, emptyText, items) => ({ id, label, kind: "shell", emptyTitle, emptyText, items });

export const PACK_FR = {
  id: "PACK_FR", country: "FR", currency: "EUR",
  terminology: { cctp: "CCTP", estimate: "DPGF", planning: "Planning", feasibility: "Faisabilité" },
  navigation: null,   // France : navigation actuelle, inchangée
};

export const PACK_DZ = {
  id: "PACK_DZ", country: "DZ", currency: "DZD", planningAlwaysEnabled: true,
  terminology: { cctp: "Cahier des charges", estimate: "BPU / DQE", planning: "Exécution", feasibility: "Études", technicalSpecification: "Prescriptions techniques" },
  navigation: [
    { section: "overview", label: "Vue d’ensemble" },
    { section: "documents", label: "Documents" },
    { section: "feasibility", label: "Études", tabs: [
      engine("cadrage", "Cadrage", "Le cadrage réutilise les informations communes du projet (nature, destination, surface, niveaux, occupation, phasage). Wilaya et commune seront ajoutées avec le référentiel Algérie."),
      engine("analyse", "Analyse", "Question → réponse → règle → conséquence : le moteur de la Faisabilité. Les règles propres à l’Algérie seront ajoutées avec le référentiel."),
      engine("points", "Points à traiter", "Statut, source, confiance, responsable et commentaire de chaque point."),
      shell("estimation", "Estimation", "Aucune estimation amont pour le moment", "Lot, poste, quantité estimée, prix unitaire indicatif, montant, source du prix et date, en DZD. Les prix de référence Algérie seront proposés ici lorsqu’ils auront été configurés."),
    ] },
    { section: "cctp", label: "Cahier des charges", defaultTab: "prescriptions", tabs: [
      shell("general", "Général", "Informations générales du marché", "Objet de l’opération, maître d’ouvrage / service contractant, maître d’œuvre, allotissement, mode de passation, délai, mode de prix et pièces contractuelles seront renseignés ici.", ["Objet de l’opération", "Maître d’ouvrage / service contractant", "Maître d’œuvre", "Allotissement", "Mode de passation", "Délai", "Mode de prix", "Pièces contractuelles"]),
      { ...shell("ouvrages", "Ouvrages", "Référentiel des ouvrages", ""), render: "dz-partitions" },
      engine("prescriptions", "Prescriptions", "Prescriptions techniques : lot → ouvrages → questionnaire → règles → blocs de rédaction. Le moteur de rédaction est celui de la version France."),
      shell("devis", "Devis descriptif", "Aucun article de devis descriptif pour le moment", "Le devis descriptif sera alimenté par les mêmes ouvrages que les prescriptions techniques, lorsque le référentiel du lot aura été configuré."),
      shell("clauses", "Clauses", "Aucune clause pour le moment", "Clauses administratives, particulières, financières et techniques communes : vos blocs standard, agence et projet apparaîtront ici. Calepin n’en invente aucune."),
      engine("apercu", "Aperçu", "Aperçu assemblé du cahier des charges."),
    ] },
    { section: "estimate", label: "BPU / DQE", tabs: [
      engine("bpu", "BPU", "BPU et DQE reposent sur les mêmes objets de prix : modifier un prix unitaire est visible dans les deux vues."),
      engine("dqe", "DQE", "Montant = quantité × prix unitaire."),
      engine("recap", "Récapitulatif", "Récapitulatif par lot, en DZD."),
    ] },
    { section: "consultation", label: "Consultation", tabs: [
      engine("preparation", "Préparation"), engine("soumissionnaires", "Soumissionnaires"), engine("reception", "Réception"), engine("analyse", "Analyse"), engine("attribution", "Attribution"),
    ] },
    { section: "planning", label: "Exécution", tabs: [
      engine("planning", "Planning", "Le moteur Planning existant est réutilisé (planning prévisionnel du maître d’œuvre)."),
      shell("suivi", "Suivi", "Le suivi d’exécution n’est pas encore disponible", "Ordres de service, attachements, situations de travaux, avenants, réceptions et décomptes seront proposés ici dans une prochaine version.", ["Ordres de service", "Attachements", "Situations de travaux", "Avenants", "Réceptions", "Décomptes"]),
    ] },
  ],
};

const PACKS = { FR: PACK_FR, DZ: PACK_DZ };
export const productPack = (country) => PACKS[String(country || "FR").toUpperCase()] || PACK_FR;

/** Entrée de navigation du pack pour une section de projet (null en France). */
export const packModule = (pack, section) => pack.navigation?.find((item) => item.section === section) || null;
/** Libellé de module dans le pack (« estimate » → « BPU / DQE » en Algérie, « DPGF » en France). */
export const moduleLabel = (pack, key) => pack.terminology[key] || key;
/** Onglet actif d'un module (le premier par défaut). */
export const activeTab = (pack, section, chosen) => { const module = packModule(pack, section); const tabs = module?.tabs; return tabs ? tabs.find((tab) => tab.id === chosen) || tabs.find((tab) => tab.id === module.defaultTab) || tabs[0] : null; };
