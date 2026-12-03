# Feature: Support Multi-Indexeurs Torznab

## Objectif
Permettre à chaque utilisateur de configurer plusieurs indexeurs compatibles Torznab (ex. Jackett, Prowlarr avec plusieurs trackers) afin d'agréger et de dédupliquer les résultats lors des recherches manuelles et de l'Auto-Grab.

## Modèle de données (`common/settings.ts`)
- Étendre `UserSettings` / `IndexerSettings` pour supporter un tableau `indexers: IndexerSource[]` tout en conservant la rétrocompatibilité avec l'indexeur unique actuel (migration transparente au chargement) :
  - `id: string`
  - `name: string` (ex. *"YggTorrent"*, *"Sharewood"*, *"1337x"*)
  - `url: string`
  - `token: string | null`
  - `enabled: boolean`
  - `priority: number` (ordre de préférence en cas d'égalité)
- Les préférences globales de filtrage (`qualities`, `languages`, `minSeeders`, etc.) restent partagées au niveau utilisateur pour éviter de dupliquer la configuration.

## Backend (`server/modules/indexer.ts`, `server/modules/torznab.ts`)
1. **Recherche parallèle tolérante aux pannes** :
   - Utiliser `Promise.allSettled` pour interroger tous les indexeurs actifs en parallèle (avec timeout individuel de 8s).
   - Si un indexeur échoue, logger l'erreur et retourner les résultats des autres indexeurs sans bloquer la requête.
2. **Agrégation et déduplication** :
   - Ajouter `indexerId` et `indexerName` sur `IndexerMovieResult` et `IndexerSeriesResult`.
   - Dédupliquer par `guid` ou par hash/titre normalisé + taille, en conservant le résultat ayant le plus de `seeders` (ou la meilleure priorité d'indexeur).
3. **Auto-Grab & Téléchargement** :
   - Lors de `startDownload(userId, guid, ...)`, utiliser les credentials de l'indexeur d'origine (`indexerId`) pour récupérer le `.torrent` ou magnet.
   - Mettre à jour `processWishlistIndexer` et `triggerAutoGrabForWishlistItem` pour scanner tous les indexeurs actifs.

## Frontend (`src/app/components/settings/SettingIndexer.tsx`, `TorrentResultsPanel.tsx`)
- **Paramètres** : Liste d'indexeurs avec ajout/suppression, interrupteur Actif/Inactif, bouton *Tester la connexion* par indexeur et réorganisation de priorité.
- **Résultats** : Badge discret affichant le nom de l'indexeur source sur chaque release dans `TorrentResultsPanel` et `IndexerReleaseItem`.
