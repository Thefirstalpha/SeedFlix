# Feature: Calendrier des sorties & Intégration API de suivi (Trakt / Simkl)

## Objectif
Offrir une vue calendrier des prochaines sorties (films en wishlist et prochains épisodes des séries suivies) et synchroniser la wishlist / l'historique de visionnage avec une application tierce de suivi via API (ex. **Trakt.tv** ou **Simkl**).

## Partie 1 : Calendrier des sorties à venir
- **Backend (`server/modules/tmdb.ts`, `server/routes/wishlist.ts`)** :
  - Endpoint `GET /api/wishlist/upcoming` qui agrège :
    - Les films en wishlist ayant une `release_date` future (ou récente < 7 jours).
    - Les séries en wishlist : interrogation de `next_episode_to_air` (ou des détails de la dernière saison) via TMDB avec mise en cache (`server/cache.ts`).
- **Frontend (`src/app/pages/Upcoming.tsx` ou onglet dans `WishList.tsx`)** :
  - Vue chronologique groupée par semaine (*Cette semaine*, *Semaine prochaine*, *Plus tard*) avec badge de statut (Favori / Auto-Grab / Disponible).

## Partie 2 : Intégration API de suivi (Trakt / Simkl)
- **Authentification OAuth2** :
  - Ajout d'une section dans `Settings.tsx` (`SettingTrackerSync.tsx`) permettant de connecter un compte **Trakt** (ou **Simkl**) via OAuth Device Code Flow (idéal pour les apps auto-hébergées sans URL de callback publique).
  - Stockage chiffré (`server/modules/crypto.ts`) des tokens `access_token` / `refresh_token` par utilisateur.
- **Synchronisation bidirectionnelle** :
  - **Import Watchlist** : Importer la watchlist Trakt/Simkl vers la wishlist SeedFlix (avec option Favori classique ou Auto-Grab).
  - **Sync "Déjà vu" (Watched)** : Masquer ou retirer automatiquement de la wishlist les films/épisodes déjà marqués comme vus sur Trakt/Simkl, et afficher un badge *"Vu"* sur les cartes médias.
  - **Scrobble / Marquage automatique** : Option pour marquer automatiquement comme vu ou synchroniser lors du téléchargement terminé.
