# Refonte Graphique SeedFlix — Spécifications & Avancement

Ce dossier regroupe les propositions de refonte visuelle de **SeedFlix**, leurs chartes graphiques strictes (*Design Systems*) pour garantir la cohérence entre tous les écrans, ainsi que le suivi des étapes réalisées et restantes.

---

## 📊 Avancement

### ✅ Étapes réalisées
- [x] Définition de 3 directions visuelles distinctes (*Cinema Glass*, *Cockpit Seedbox*, *OLED Minimal*).
- [x] Génération des **8 écrans complets** pour **Cinema Glass**.
- [x] Génération partielle pour **Cockpit Seedbox** (2/8 : Wishlist & Téléchargements).
- [x] Génération partielle pour **OLED Minimal** (1/8 : Téléchargements).

### ⏳ Étapes restantes
- [ ] **Compléter les maquettes manquantes** (après réinitialisation du quota de génération d'images) en réutilisant strictement les *Design Tokens* ci-dessous pour garantir l'uniformité visuelle :
  - **Cockpit Seedbox (6 écrans restants)** : Accueil, Détails Film, Détails Série, Explorateur FTP, Paramètres, Startup.
  - **OLED Minimal (7 écrans restants)** : Accueil, Détails Film, Détails Série, Wishlist, Explorateur FTP, Paramètres, Startup.
- [ ] **Validation du thème retenu** (ou d'une approche hybride).
- [ ] **Implémentation des tokens CSS** dans `src/styles/theme.css` (couleurs, rayons, flous, bordures, typographie).
- [ ] **Refactorisation du layout principal** (`Root.tsx`) et mise à jour des pages (`Home`, `MovieDetails`, `SeriesDetails`, `WishList`, `Downloads`, `FtpExplorer`, `Settings`, `InitialSetup`).
- [ ] **Vérification responsive** (desktop, tablette, mobile) + tests visuels.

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

## 🛠️ 2. Cockpit Seedbox *(Dashboard modulaire type Overseerr / Sonarr — 2/8 écrans)*

- **Fond principal** : `#0B0F17` (Slate très sombre).
- **Navigation** : **Sidebar verticale fixe à gauche** (`width: 240px`, fond `#0F1420`, bordure droite `1px solid #1E293B`), avec pilule de statut temps réel `Auto-Grab: Next scan in X min` en bas.
- **Surfaces & Cartes** : Fond opaque `#131A29`, bordure nette `1px solid #1E293B`, `border-radius: 12px`, zéro flou gaussien.
- **Couleurs d'accentuation** : Cyan `#06B6D4` (navigation active), Émeraude `#10B981` (Auto-Grab / actif), Ambre `#F59E0B` (alertes).
- **Composants clés** : Cartes KPI en grille 4 colonnes, tableaux avec en-têtes majuscules `11px`, badges techniques compacts (`2160p`, `VFF`, `MULTI`).

### Captures d'écran — Cockpit Seedbox

#### Wishlist & Auto-Grab
![Cockpit Seedbox — Wishlist](./mockups/mockup_cockpit_seedbox_1796285441799.jpg)

#### Téléchargements (Transmission)
![Cockpit Seedbox — Téléchargements](./mockups/cs_downloads_1796285970826.jpg)

---

## 🖤 3. OLED Minimal *(Ultra-épuré, noir pur & haut contraste — 1/8 écran)*

- **Fond principal** : `#000000` (Noir pur OLED).
- **Navigation** : En-tête minimaliste plat (`height: 56px`, fond `#000000`, bordure basse `1px solid #1F242D`), onglets avec soulignement actif `2px solid #FFFFFF`, indicateur de débit `↓ / ↑` monospace à droite.
- **Surfaces & Cartes** : Fond `#07090D` ou transparent, bordure hairline `1px solid #1F242D`, `border-radius: 8px`, aucune ombre portée.
- **Couleurs d'accentuation** : Cyan `#22D3EE` (téléchargement actif), Émeraude `#34D399` (seed / Auto-Grab), Blanc `#FFFFFF` sur noir `#000000` pour les boutons primaires.
- **Typographie** : Chiffres tabulaires (`font-variant-numeric: tabular-nums`) pour débits, tailles, ETA et ratios.

### Captures d'écran — OLED Minimal

#### Téléchargements & Activité
![OLED Minimal — Téléchargements](./mockups/mockup_oled_minimal_1796285446785.jpg)
