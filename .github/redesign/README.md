# Refonte Graphique SeedFlix — Spécifications & Avancement

Ce dossier regroupe les propositions de refonte visuelle de **SeedFlix**, leurs chartes graphiques (*Design Systems*) et les **8 écrans complets (1920×1080)** générés avec de vraies affiches de films et séries.

---

## 📊 Avancement

### ✅ Étapes réalisées
- [x] Définition de **6 directions visuelles** (*Cinema Glass*, *Cockpit Seedbox*, *Vice Sunset*, *Midnight Indigo*, *Warm Noir*, *Nordic Aurora*).
- [x] Suppression de *OLED Minimal* (seul l'agencement avec **mini-graphes en haut** de la page Téléchargements est conservé).
- [x] Génération des **48 captures d'écran (8/8 écrans par thème)** en 1920×1080 avec de vraies affiches TMDB / Wikipedia.

### ⏳ Étapes restantes
- [ ] **Choix final du thème** avant implémentation.
- [ ] **Implémentation des tokens CSS** dans `src/styles/theme.css` (couleurs, rayons, bordures, typographie).
- [ ] **Refactorisation du layout principal** (`Root.tsx`) et mise à jour des pages (`Home`, `MovieDetails`, `SeriesDetails`, `WishList`, `Downloads`, `FtpExplorer`, `Settings`, `InitialSetup`).
- [ ] **Vérification responsive** (desktop, tablette, mobile) + tests visuels.

### 🎯 Retours & Direction retenue
- **Page principale (Accueil)** : conserver l'esprit **Cinema Glass** (immersion, cartes aérées).
- **Téléchargements** : conserver **l'agencement avec les mini-graphes en haut** (courbes de débit temps réel `↓ / ↑`).

---

## 🎨 1. Cinema Glass *(Immersif type Apple TV+ / Plex — 8/8 écrans)*

- **Fond principal** : `#090B10` (Obsidienne profond) avec halo atmosphérique en haut (`rgba(6, 182, 212, 0.16)`).
- **Navigation** : Barre supérieure flottante (`height: 64px`, `backdrop-filter: blur(16px)`).
- **Surfaces & Cartes** : Verre dépoli `rgba(255, 255, 255, 0.04)`, bordure `1px solid rgba(255, 255, 255, 0.10)`, `border-radius: 16px`.
- **Accents** : Cyan `#06B6D4` · Violet `#A855F7` · Émeraude `#10B981`.

### Captures d'écran — Cinema Glass
- **1. Accueil** : ![Cinema Glass — Accueil](./mockups/cg_home.png)
- **2. Détails Film** : ![Cinema Glass — Détails Film](./mockups/cg_movie_details.png)
- **3. Détails Série** : ![Cinema Glass — Détails Série](./mockups/cg_series_details.png)
- **4. Wishlist & Auto-Grab** : ![Cinema Glass — Wishlist](./mockups/cg_wishlist.png)
- **5. Téléchargements** : ![Cinema Glass — Téléchargements](./mockups/cg_downloads.png)
- **6. Explorateur FTP** : ![Cinema Glass — Explorateur FTP](./mockups/cg_ftp.png)
- **7. Paramètres** : ![Cinema Glass — Paramètres](./mockups/cg_settings.png)
- **8. Startup** : ![Cinema Glass — Startup](./mockups/cg_setup.png)

---

## 🛠️ 2. Cockpit Seedbox *(Dashboard modulaire type Overseerr / Sonarr — 8/8 écrans)*

- **Fond principal** : `#0B0F17` · **Sidebar gauche fixe** (`240px`, `#0F1420`, bordure `#1E293B`) avec pilule `Auto-Grab actif`.
- **Surfaces & Cartes** : Fond opaque `#131A29`, bordure `1px solid #1E293B`, `border-radius: 12px`, zéro flou.
- **Accents** : Cyan `#06B6D4` · Ambre `#F59E0B` · Émeraude `#10B981`.

### Captures d'écran — Cockpit Seedbox
- **1. Accueil** : ![Cockpit Seedbox — Accueil](./mockups/cs_home.png)
- **2. Détails Film** : ![Cockpit Seedbox — Détails Film](./mockups/cs_movie_details.png)
- **3. Détails Série** : ![Cockpit Seedbox — Détails Série](./mockups/cs_series_details.png)
- **4. Wishlist & Auto-Grab** : ![Cockpit Seedbox — Wishlist](./mockups/cs_wishlist.png)
- **5. Téléchargements** : ![Cockpit Seedbox — Téléchargements](./mockups/cs_downloads.png)
- **6. Explorateur FTP** : ![Cockpit Seedbox — Explorateur FTP](./mockups/cs_ftp.png)
- **7. Paramètres** : ![Cockpit Seedbox — Paramètres](./mockups/cs_settings.png)
- **8. Startup** : ![Cockpit Seedbox — Startup](./mockups/cs_setup.png)

---

## 🌅 3. Vice Sunset *(Charte Task & Fluxo — 8/8 écrans)*

- **Fond principal** : `#181818` (neutre profond) · **Surfaces** : `#1f1f1f` / `#262626` · **Bordures** : `#2b2b2b`.
- **Accents** : Rose `#ff5fa2` · Orange `#ff8a3d` · Violet `#b392ff` · Teal `#2dd4c4` · Or `#ffc24d`.
- **Dégradés** : `linear-gradient(100deg, #ffb347 0%, #ff3d8b 52%, #a970ff 100%)`.

### Captures d'écran — Vice Sunset
- **1. Accueil** : ![Vice Sunset — Accueil](./mockups/vs_home.png)
- **2. Détails Film** : ![Vice Sunset — Détails Film](./mockups/vs_movie_details.png)
- **3. Détails Série** : ![Vice Sunset — Détails Série](./mockups/vs_series_details.png)
- **4. Wishlist & Auto-Grab** : ![Vice Sunset — Wishlist](./mockups/vs_wishlist.png)
- **5. Téléchargements** : ![Vice Sunset — Téléchargements](./mockups/vs_downloads.png)
- **6. Explorateur FTP** : ![Vice Sunset — Explorateur FTP](./mockups/vs_ftp.png)
- **7. Paramètres** : ![Vice Sunset — Paramètres](./mockups/vs_settings.png)
- **8. Startup** : ![Vice Sunset — Startup](./mockups/vs_setup.png)

---

## 🌌 4. Midnight Indigo *(Style Linear / Raycast — 8/8 écrans)*

- **Fond principal** : `#0E1015` · **Surfaces** : `#151821` / `#1C202B` · **Bordures** : `rgba(255,255,255,0.08)`.
- **Accents** : Indigo `#6366F1` · Lavande `#818CF8` · Menthe `#34D399`.

### Captures d'écran — Midnight Indigo
- **1. Accueil** : ![Midnight Indigo — Accueil](./mockups/mi_home.png)
- **2. Détails Film** : ![Midnight Indigo — Détails Film](./mockups/mi_movie_details.png)
- **3. Détails Série** : ![Midnight Indigo — Détails Série](./mockups/mi_series_details.png)
- **4. Wishlist & Auto-Grab** : ![Midnight Indigo — Wishlist](./mockups/mi_wishlist.png)
- **5. Téléchargements** : ![Midnight Indigo — Téléchargements](./mockups/mi_downloads.png)
- **6. Explorateur FTP** : ![Midnight Indigo — Explorateur FTP](./mockups/mi_ftp.png)
- **7. Paramètres** : ![Midnight Indigo — Paramètres](./mockups/mi_settings.png)
- **8. Startup** : ![Midnight Indigo — Startup](./mockups/mi_setup.png)

---

## 🎞️ 5. Warm Noir *(Style Criterion / MUBI — 8/8 écrans)*

- **Fond principal** : `#121110` · **Surfaces** : `#1B1917` / `#24211E` · **Bordures** : `#2E2A26`.
- **Textes** : Crème `#F5F2EB` · **Accents** : Or ambré `#E5A93C` · Terracotta `#E05A47` · Sauge `#4ADE80`.

### Captures d'écran — Warm Noir
- **1. Accueil** : ![Warm Noir — Accueil](./mockups/wn_home.png)
- **2. Détails Film** : ![Warm Noir — Détails Film](./mockups/wn_movie_details.png)
- **3. Détails Série** : ![Warm Noir — Détails Série](./mockups/wn_series_details.png)
- **4. Wishlist & Auto-Grab** : ![Warm Noir — Wishlist](./mockups/wn_wishlist.png)
- **5. Téléchargements** : ![Warm Noir — Téléchargements](./mockups/wn_downloads.png)
- **6. Explorateur FTP** : ![Warm Noir — Explorateur FTP](./mockups/wn_ftp.png)
- **7. Paramètres** : ![Warm Noir — Paramètres](./mockups/wn_settings.png)
- **8. Startup** : ![Warm Noir — Startup](./mockups/wn_setup.png)

---

## ❄️ 6. Nordic Aurora *(Style Nord / Boréal — 8/8 écrans)*

- **Fond principal** : `#131720` · **Surfaces** : `#1A202C` / `#222938` · **Bordures** : `#2D3748`.
- **Accents** : Glacier `#38BDF8` · Aurore `#2DD4BF` · Iris `#A78BFA`.

### Captures d'écran — Nordic Aurora
- **1. Accueil** : ![Nordic Aurora — Accueil](./mockups/na_home.png)
- **2. Détails Film** : ![Nordic Aurora — Détails Film](./mockups/na_movie_details.png)
- **3. Détails Série** : ![Nordic Aurora — Détails Série](./mockups/na_series_details.png)
- **4. Wishlist & Auto-Grab** : ![Nordic Aurora — Wishlist](./mockups/na_wishlist.png)
- **5. Téléchargements** : ![Nordic Aurora — Téléchargements](./mockups/na_downloads.png)
- **6. Explorateur FTP** : ![Nordic Aurora — Explorateur FTP](./mockups/na_ftp.png)
- **7. Paramètres** : ![Nordic Aurora — Paramètres](./mockups/na_settings.png)
- **8. Startup** : ![Nordic Aurora — Startup](./mockups/na_setup.png)
