# Consignes pour les développeurs (humains et IA)

## Icônes et modifications graphiques

Toute demande de modification d'une icône doit être considérée comme locale, sauf indication explicite contraire. Ne jamais propager automatiquement une modification graphique à d'autres écrans ou composants. Vérifier les usages des composants partagés avant toute modification : si le composant est partagé, ajouter une propriété locale (par exemple `icon="settings"` sur `InlinePersonalizationTrigger`) sans changer sa valeur par défaut.
