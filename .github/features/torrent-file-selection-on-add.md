# Feature: Sélection des fichiers dès l'ajout du torrent

## Objectif
Permettre à l'utilisateur de choisir les fichiers à télécharger (ou ignorer) **au moment même de l'ajout** d'un torrent depuis les résultats de recherche (particulièrement utile pour les packs de saisons complètes ou intégrales).

## Backend (`server/modules/transmission.ts`, `server/routes/transmission.ts`)
1. **Ajout en pause & inspection** :
   - Ajouter un paramètre optionnel `selectFiles?: boolean` ou un endpoint `POST /api/transmission/preview-files` qui :
     - Récupère les métadonnées du torrent (`.torrent` via Torznab `t=get` ou magnet).
     - Peut parser directement le `.torrent` (bencode) côté serveur pour lister les fichiers (`path`, `size`, `index`) **sans même l'ajouter à Transmission** au préalable, ou l'ajouter en `paused: true`, lire `torrent-get` (`files`), puis appliquer `torrent-set` (`files-wanted` / `files-unwanted`) et `torrent-start`.
2. **Confirmation** :
   - Endpoint `POST /api/transmission/add` acceptant `wantedFileIndices?: number[]`.
   - Si fourni, ajouter le torrent puis appeler `torrent-set` avec `files-unwanted` sur les indices non sélectionnés avant de démarrer le torrent.

## Frontend (`src/app/components/TorrentResultsPanel.tsx`, `FileSelectionDialog.tsx`)
- À côté du bouton *"Télécharger"* sur les résultats (en particulier les packs séries / multi-fichiers), proposer une action *"Choisir les fichiers"* (ou un menu déroulant).
- Ouverture d'une modale listant l'arborescence des fichiers avec cases à cocher, taille totale sélectionnée, et raccourcis (*Tout cocher*, *Uniquement les vidéos*, *Par saison*).
- Au clic sur *Lancer le téléchargement*, envoi de `wantedFileIndices` à Transmission.
