# Refonte Graphique SeedFlix — Spécifications & Avancement

Ce dossier regroupe les propositions de refonte visuelle de **SeedFlix**, leurs chartes graphiques strictes (*Design Systems*) pour garantir la cohérence entre tous les écrans, ainsi que le suivi des étapes réalisées et restantes.

---

## 📊 Avancement

### ✅ Étapes réalisées
- [x] Définition de 3 directions visuelles distinctes (*Cinema Glass*, *Cockpit Seedbox*, *OLED Minimal*).
- [x] Génération des **8 écrans complets** pour **Cinema Glass** :
  - Accueil (`mockup_cinema_glass_1796285436333.jpg`)
  - Détails Film (`cg_movie_details_1796285925702.jpg`)
  - Détails Série (`cg_series_details_1796285882067.jpg`)
  - Wishlist & Auto-Grab (`cg_wishlist_1796285888901.jpg`)
  - Téléchargements (`cg_downloads_1796285870575.jpg`)
  - Explorateur FTP (`cg_ftp_1796285890318.jpg`)
  - Paramètres (`cg_settings_1796285870349.jpg`)
  - Startup / Première connexion (`cg_setup_1796285872625.jpg`)
- [x] Génération partielle pour **Cockpit Seedbox** (2/8) :
  - Wishlist & Auto-Grab (`mockup_cockpit_seedbox_1796285441799.jpg`)
  - Téléchargements (`cs_downloads_1796285970826.jpg`)
- [x] Génération partielle pour **OLED Minimal** (1/8) :
  - Téléchargements (`mockup_oled_minimal_1796285446785.jpg`)

### ⏳ Étapes restantes
- [ ] **Compléter les maquettes manquantes** (après réinitialisation du quota de génération d'images) en réutilisant strictement les *Design Tokens* ci-dessous pour garantir l'uniformité visuelle :
  - **Cockpit Seedbox (6 écrans restants)** : Accueil, Détails Film, Détails Série, Explorateur FTP, Paramètres, Startup.
  - **OLED Minimal (7 écrans restants)** : Accueil, Détails Film, Détails Série, Wishlist, Explorateur FTP, Paramètres, Startup.
- [ ] **Validation du thème retenu** (ou d'une approche hybride).
- [ ] **Implémentation des tokens CSS** dans `src/styles/theme.css` (couleurs, rayons, flous, bordures, typographie).
- [ ] **Refactorisation du layout principal** (`Root.tsx`) et mise à jour des pages (`Home`, `MovieDetails`, `SeriesDetails`, `WishList`, `Downloads`, `FtpExplorer`, `Settings`, `InitialSetup`).
- [ ] **Vérification responsive** (desktop, tablette, mobile) + tests visuels.

---

## 🎨 Chartes Graphiques (Design Systems)

Pour éviter que deux écrans d'un même thème ne divergent visuellement, chaque thème est défini par un **socle strict** (couleurs, structure de navigation, surfaces, boutons).

### 1. Cinema Glass *(Immersif type Apple TV+ / Plex)*
- **Fond principal** : `#090B10` (Obsidienne profond) avec halo atmosphérique subtil en haut (`rgba(6, 182, 212, 0.08)`).
- **Navigation** : Barre supérieure flottante horizontale pleine largeur (`height: 64px`, `backdrop-filter: blur(16px)`, fond `rgba(15, 20, 32, 0.65)`, bordure basse `1px solid rgba(255, 255, 255, 0.08)`).
  - Gauche : Logo `SeedFlix`
  - Centre : Barre de recherche pillule `Ctrl+K`
  - Droite : Pills `Downloads`, `Wishlist`, `FTP`, cloche Notifications, icône Paramètres.
- **Surfaces & Cartes** : Verre dépoli `rgba(255, 255, 255, 0.04)`, bordure `1px solid rgba(255, 255, 255, 0.10)`, `border-radius: 16px`.
- **Couleurs d'accentuation** :
  - Primaire / Action : Cyan `#06B6D4`
  - Auto-Grab / Succès : Émeraude `#10B981`
  - Wishlist / Favori : Violet `#A855F7`
- **Typographie** : Titres `Inter / Plus Jakarta Sans` SemiBold, corps `14px` `#E2E8F0`, textes secondaires `rgba(255,255,255,0.60)`.

### 2. Cockpit Seedbox *(Dashboard modulaire type Overseerr / Sonarr)*
- **Fond principal** : `#0B0F17` (Slate très sombre).
- **Navigation** : **Sidebar verticale fixe à gauche** (`width: 240px`, fond `#0F1420`, bordure droite `1px solid #1E293B`).
  - Logo en haut, liens empilés avec compteurs (`Discover`, `Wishlist`, `Downloads`, `FTP Explorer`, `Notifications`, `Settings`).
  - En bas de la sidebar : Pilule de statut temps réel `Auto-Grab: Next scan in X min` avec point vert pulsant.
- **Surfaces & Cartes** : Fond opaque `#131A29`, bordure nette `1px solid #1E293B`, `border-radius: 12px`, zéro flou gaussien (lisibilité maximale pour tableaux et listes denses).
- **Couleurs d'accentuation** :
  - Primaire / Navigation active : Cyan `#06B6D4` (fond `rgba(6, 182, 212, 0.12)`)
  - Auto-Grab / Actif : Émeraude `#10B981`
  - Alertes / Seuils : Ambre `#F59E0B`
- **Composants clés** : Cartes KPI en grille 4 colonnes, tableaux avec en-têtes majuscules `11px` gris ardoise, badges techniques compacts (`2160p`, `VFF`, `MULTI`).

### 3. OLED Minimal *(Ultra-épuré, noir pur & haut contraste)*
- **Fond principal** : `#000000` (Noir pur OLED).
- **Navigation** : En-tête minimaliste plat (`height: 56px`, fond `#000000`, bordure basse `1px solid #1F242D`), onglets texte épurés avec soulignement actif `2px solid #FFFFFF`, indicateur de débit temps réel `↓ / ↑` monospace à droite.
- **Surfaces & Cartes** : Fond `#07090D` ou transparent, bordure hairline `1px solid #1F242D`, `border-radius: 8px`, aucune ombre portée ni dégradé décoratif.
- **Couleurs d'accentuation** : Strictement réservées aux états :
  - Téléchargement actif : Cyan `#22D3EE` (barre de progression `3px`)
  - Seed / Prêt / Auto-Grab : Émeraude `#34D399`
  - Boutons primaires : Blanc `#FFFFFF` texte noir `#000000` (contraste maximal).
- **Typographie** : Chiffres tabulaires (`font-variant-numeric: tabular-nums`) pour débits, tailles, ETA et ratios.
