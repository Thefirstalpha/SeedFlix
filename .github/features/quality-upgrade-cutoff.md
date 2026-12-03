# Feature: Mode "Upgrade de qualité" (Cutoff) simplifié

## Objectif
Permettre de télécharger immédiatement une release disponible (ex. `1080p` ou `VOSTFR`) sans attendre, tout en continuant à surveiller automatiquement une meilleure version (ex. `2160p` ou `VFF`) jusqu'à atteindre la qualité cible (*Cutoff*).

## Principe de simplicité UX
Éviter les matrices complexes à la Radarr/Sonarr. Proposer uniquement **un interrupteur simple** dans les paramètres avancés d'Auto-Grab :
- **Mode simple** : *"S'arrêter dès qu'un torrent correspondant est téléchargé"* (comportement actuel).
- **Option Upgrade** : *"Améliorer automatiquement si une meilleure qualité/langue de ma liste apparaît"* (basé sur l'ordre de priorité déjà défini dans les préférences).

## Modèle de données (`common/wishlist.ts`, `server/modules/wishlist.ts`)
- Au lieu de supprimer immédiatement l'élément de la wishlist dans `consumeWishlistItemForDownload`, si l'option `autoUpgrade` est activée et que la release téléchargée n'est pas encore au rang `#1` des préférences :
  - Conserver l'élément avec un champ `grabbedRelease?: { quality?: string; language?: string; guid: string; hash?: string; grabbedAt: string }`.
  - Dans `WishListCard`, afficher un badge discret *"Téléchargé (1080p) · En attente d'amélioration (2160p)"* avec un bouton pour stopper la surveillance manuellement.

## Logique Backend (`server/modules/indexer.ts`, `server/modules/transmission.ts`)
1. Lors des passes `processWishlistIndexer`, comparer le score de priorité `(qualité, langue)` des nouvelles releases avec `grabbedRelease`.
2. Si une nouvelle release a un score strictement supérieur :
   - Lancer le nouveau téléchargement dans Transmission.
   - Optionnellement (paramètre simple : *"Supprimer l'ancien torrent lors d'un upgrade"*), appeler `torrent-remove` (avec `delete-local-data: true`) sur l'ancien `hash`.
   - Si la nouvelle release atteint la priorité #1 (le *Cutoff*), retirer enfin l'item de la wishlist.
