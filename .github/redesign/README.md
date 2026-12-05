# Refonte Graphique SeedFlix — Spécifications & Avancement

Ce dossier regroupe les propositions de refonte visuelle de **SeedFlix**, leurs chartes graphiques strictes (*Design Systems*) pour garantir la cohérence entre tous les écrans, ainsi que le suivi des étapes réalisées et restantes.

---

## 📊 Avancement

### ✅ Étapes réalisées
- [x] Définition des directions visuelles (*Cinema Glass*, *Cockpit Seedbox*, *Vice Sunset*) et suppression de *OLED Minimal* (seul l'agencement des mini-graphes en haut de la page Téléchargements est conservé).
- [x] Génération des **8 écrans complets** pour **Cinema Glass** et **Vice Sunset**.
- [x] Génération de **3 nouvelles propositions visuelles** (*Midnight Indigo*, *Warm Noir*, *Nordic Aurora*) avec aperçu Accueil + mini-graphes Téléchargements.

### ⏳ Étapes restantes
- [ ] **Choix final du thème** (*Vice Sunset*, *Midnight Indigo*, *Warm Noir*, *Nordic Aurora* ou *Cinema Glass*) avant implémentation.
- [ ] **Implémentation des tokens CSS** dans `src/styles/theme.css` (couleurs, rayons, bordures, typographie).
- [ ] **Refactorisation du layout principal** (`Root.tsx`) et mise à jour des pages (`Home`, `MovieDetails`, `SeriesDetails`, `WishList`, `Downloads`, `FtpExplorer`, `Settings`, `InitialSetup`).
- [ ] **Vérification responsive** (desktop, tablette, mobile) + tests visuels.

### 🎯 Retours & Direction retenue
- **Page principale (Accueil)** : conserver l'esprit **Cinema Glass** (immersion, cartes aérées).
- **Téléchargements** : conserver **l'agencement avec les mini-graphes en haut** (courbes de débit temps réel `↓ / ↑`).
- **Direction à valider** : *Vice Sunset* ou l'une des 3 nouvelles propositions (*Midnight Indigo*, *Warm Noir*, *Nordic Aurora*).

---

## 🎨 1. Cinema Glass *(Immersif type Apple TV+ / Plex — 8/8 écrans)*

- **Fond principal** : `#090B10` (Obsidienne profond) avec halo atmosphérique subtil en haut (`rgba(6, 182, 212, 0.08)`).
- **Navigation** : Barre supérieure flottante horizontale pleine largeur (`height: 64px`, `backdrop-filter: blur(16px)`, fond `rgba(15, 20, 32, 0.65)`, bordure basse `1px solid rgba(255, 255, 255, 0.08)`).
  - Gauche : Logo `SeedFlix` · Centre : Barre de recherche pillule `Ctrl+K` · Droite : Pills `Downloads`, `Wishlist`, `FTP`, cloche Notifications, Paramètres.
- **Surfaces & Cartes** : Verre dépoli `rgba(255, 255, 255, 0.04)`, bordure `1px solid rgba(255, 255, 255, 0.10)`, `border-radius: 16px`.
- **Couleurs d'accentuation** : Cyan `#06B6D4` (action), Émeraude `#10B981` (Auto-Grab / succès), Violet `#A855F7` (Wishlist / favori).
- **Typographie** : Titres `Inter / Plus Jakarta Sans` SemiBold, corps `14px` `#E2E8F0`, textes secondaires `rgba(255,255,255,0.60)`.

### Captures d'écran — Cinema Glass

#### 1. Page principale (Accueil)
![Cinema Glass — Page principale](./mockups/mockup_cinema_glass_1796285436333.jpg)

#### 2. Détails d'un film
![Cinema Glass — Détails Film](./mockups/cg_movie_details_1796285925702.jpg)

#### 3. Détails d'une série
![Cinema Glass — Détails Série](./mockups/cg_series_details_1796285882067.jpg)

#### 4. Wishlist & Auto-Grab
![Cinema Glass — Wishlist](./mockups/cg_wishlist_1796285888901.jpg)

#### 5. Téléchargements (Transmission)
![Cinema Glass — Téléchargements](./mockups/cg_downloads_1796285870575.jpg)

#### 6. Explorateur FTP
![Cinema Glass — Explorateur FTP](./mockups/cg_ftp_1796285890318.jpg)

#### 7. Paramètres
![Cinema Glass — Paramètres](./mockups/cg_settings_1796285870349.jpg)

#### 8. Page de startup (Première connexion)
![Cinema Glass — Startup](./mockups/cg_setup_1796285872625.jpg)

---

## 🛠️ 2. Cockpit Seedbox *(Dashboard modulaire type Overseerr / Sonarr — 7/8 écrans)*

- **Fond principal** : `#0B0F17` (Slate très sombre).
- **Navigation** : **Sidebar verticale fixe à gauche** (`width: 240px`, fond `#0F1420`, bordure droite `1px solid #1E293B`), avec pilule de statut temps réel `Auto-Grab: Next scan in X min` en bas.
- **Surfaces & Cartes** : Fond opaque `#131A29`, bordure nette `1px solid #1E293B`, `border-radius: 12px`, zéro flou gaussien.
- **Couleurs d'accentuation** : Cyan `#06B6D4` (navigation active), Émeraude `#10B981` (Auto-Grab / actif), Ambre `#F59E0B` (alertes).
- **Composants clés** : Cartes KPI en grille 4 colonnes, tableaux avec en-têtes majuscules `11px`, badges techniques compacts (`2160p`, `VFF`, `MULTI`).

### Captures d'écran — Cockpit Seedbox

#### 1. Page principale (Accueil)
![Cockpit Seedbox — Page principale](./mockups/cs_home_1796313913612.jpg)

#### 2. Détails d'un film
![Cockpit Seedbox — Détails Film](./mockups/cs_movie_details_1796313929712.jpg)

#### 3. Détails d'une série
![Cockpit Seedbox — Détails Série](./mockups/cs_series_details_1796314187490.jpg)

#### 4. Wishlist & Auto-Grab
![Cockpit Seedbox — Wishlist](./mockups/mockup_cockpit_seedbox_1796285441799.jpg)

#### 5. Téléchargements (Transmission)
![Cockpit Seedbox — Téléchargements](./mockups/cs_downloads_1796285970826.jpg)

#### 6. Paramètres
![Cockpit Seedbox — Paramètres](./mockups/cs_settings_1796314218455.jpg)

#### 7. Page de startup (Première connexion)
![Cockpit Seedbox — Startup](./mockups/cs_setup_1796313791145.jpg)

---

## 🌅 3. Vice Sunset *(Charte Task & Fluxo — 8/8 écrans)*

Inspiré directement des design tokens de **Fluxo** et **Task** : **fonds neutres** (façon éditeurs de code *Modern*), réservant la couleur aux cadres actifs, textes d'accent, boutons d'action et graphiques.

- **Fond principal (Dark)** : `#181818` (neutre profond, Light : `#f8f8f8`).
- **Surfaces & Cartes** : `#1f1f1f` (`surface-2` : `#262626`, `surface-3` : `#2e2e2e`, Light : `#ffffff` / `#f3f3f3`).
- **Bordures** : `1px solid #2b2b2b` (fortes : `#3c3c3c`, Light : `#e5e5e5`).
- **Textes** : `#e6e6e6` (principal), `#b4b4b4` (secondaire), `#8f8f8f` (discret).
- **Accents « Vice Sunset » (Dark)** :
  - Rose `#ff5fa2` · Orange `#ff8a3d` · Violet `#b392ff` · Teal `#2dd4c4` · Or `#ffc24d`
- **Dégradés signature** :
  - Sunset : `linear-gradient(100deg, #ffb347 0%, #ff3d8b 52%, #a970ff 100%)`
  - Action CTA : `linear-gradient(100deg, #ff5fa2 0%, #ff8a3d 100%)` (texte `#1a0b14`)
- **Rayons** : `6px` (`sm`), `8px` (`base`), `12px` (`lg`).
- **Structure hybride pour SeedFlix** :
  - **Accueil** : structure immersive inspirée de *Cinema Glass* sur fond neutre `#181818` avec accents *Vice Sunset*.
  - **Téléchargements** : mini-graphes temps réel en haut (inspirés d'*OLED Minimal*) avec la palette *Vice Sunset* (`#dd2a80` / `#ff5fa2` pour ↓, `#0e9b8f` / `#2dd4c4` pour ↑).

### Captures d'écran — Vice Sunset

#### 1. Page principale (Accueil)
![Vice Sunset — Page principale](./mockups/vs_home.png)

#### 2. Détails d'un film
![Vice Sunset — Détails Film](./mockups/vs_movie_details.png)

#### 3. Détails d'une série
![Vice Sunset — Détails Série](./mockups/vs_series_details.png)

#### 4. Wishlist & Auto-Grab
![Vice Sunset — Wishlist](./mockups/vs_wishlist.png)

#### 5. Téléchargements (Transmission)
![Vice Sunset — Téléchargements](./mockups/vs_downloads.png)

#### 6. Explorateur FTP
![Vice Sunset — Explorateur FTP](./mockups/vs_ftp.png)

#### 7. Paramètres
![Vice Sunset — Paramètres](./mockups/vs_settings.png)

#### 8. Page de startup (Première connexion)
![Vice Sunset — Startup](./mockups/vs_setup.png)

---

## 🌌 4. Midnight Indigo *(Style Linear / Raycast — Aperçu)*

- **Fond principal** : `#0E1015` · **Surfaces** : `#151821` / `#1C202B` · **Bordures** : `rgba(255,255,255,0.08)`
- **Accents** : Indigo `#6366F1` · Lavande `#818CF8` · Menthe `#34D399`

![Midnight Indigo — Aperçu](./mockups/theme_midnight_indigo.png)

---

## 🎞️ 5. Warm Noir *(Style Criterion / MUBI — Aperçu)*

- **Fond principal** : `#121110` · **Surfaces** : `#1B1917` / `#24211E` · **Bordures** : `#2E2A26`
- **Textes** : Crème `#F5F2EB` · **Accents** : Or ambré `#E5A93C` · Terracotta `#E05A47` · Sauge `#4ADE80`

![Warm Noir — Aperçu](./mockups/theme_warm_noir.png)

---

## ❄️ 6. Nordic Aurora *(Style Nord / Boréal — Aperçu)*

- **Fond principal** : `#131720` · **Surfaces** : `#1A202C` / `#222938` · **Bordures** : `#2D3748`
- **Accents** : Glacier `#38BDF8` · Aurore `#2DD4BF` · Iris `#A78BFA`

![Nordic Aurora — Aperçu](./mockups/theme_nordic_aurora.png)
