# From 7 to Ballon d'Or

**FROM 7 TO BALLON D'OR** est une simulation de carrière de footballeur jouable dans le navigateur : tu signes ta première licence à 7 ans dans un club local, tu progresses saison après saison, et tu tentes d'atteindre le Ballon d'Or avant de raccrocher les crampons.

Le jeu est une application web autonome en HTML, CSS et JavaScript (modules ES), sans dépendance ni étape de build. La progression est sauvegardée automatiquement dans le navigateur, sur 3 emplacements.

## Lancer le jeu

Prérequis : Node.js 18 ou plus récent.

```bash
npm start
```

Ouvre ensuite `http://localhost:3000`. Le serveur est un simple serveur de fichiers statiques (`server.mjs`, port 3000, écoute sur `0.0.0.0`). Le jeu peut aussi être servi par n'importe quel serveur statique (il utilise des modules ES et nécessite donc HTTP, pas `file://`).

## Tests et équilibrage

```bash
npm test                          # 12 tests ciblés du moteur (node --test)
node scripts/simulate.mjs 120     # simule 120 carrières complètes et affiche les statistiques
node scripts/simulate.mjs 120 --verbose
```

Le harnais de simulation sert à vérifier que le jeu reste exigeant et varié. Sur de grands échantillons (600 à 1 000 carrières simulées), environ **80 à 85 % des carrières deviennent professionnelles** et **4 à 6 % remportent au moins un Ballon d'Or**. Les tirages sur 120 carrières varient davantage : tout le monde ne devient donc pas professionnel, et le Ballon d'Or reste rare.

## Ce que contient le jeu

- **Création du joueur** : prénom, nom, date de naissance (carrière à 7 ans), nationalité et deuxième nationalité (40 pays), ville de naissance, taille, pied fort (droit, gauche, ambidextre), poste principal et poste secondaire (10 postes), numéro préféré. Le potentiel est tiré à la signature.
- **Attributs** : 13 attributs de champ (vitesse, accélération, dribble, passe, vision du jeu, finition, tir, défense, physique, endurance, placement, mental, leadership) plus 2 attributs spécifiques aux gardiens (réflexes, prises de balle).
- **Une saison en plusieurs blocs** :
  - 7 à 10 ans : football junior et apprentissage (2 blocs) ;
  - à partir de 11 ans : 3 blocs par saison.
  - Chaque bloc enchaîne un **entraînement** (choix parmi 4 séances), un **événement de vie** (3 à 4 options avec conséquences réelles) et un **match clé interactif** (3 décisions en direct : passe, tir, duel, etc.). Les autres rencontres sont simulées dans le bilan de saison.
- **Progression réaliste** : les attributs évoluent selon l'entraînement, les matchs, l'âge et les choix ; la fatigue, les blessures, le moral, la confiance de l'entraîneur, les relations avec les coéquipiers, l'agent, la famille, les études et les réseaux sociaux font partie de la simulation.
- **Clubs et mercato** : clubs locaux, clubs régionaux, centres de formation, clubs professionnels, grands clubs européens et clubs légendaires (environ 100 clubs répartis sur 16 ligues). Les clubs s'intéressent au joueur selon son niveau, son potentiel, sa réputation et ses performances. Offres à l'intersaison, refus, acceptation, contrats, salaires, primes, valorisation.
- **Sélection nationale** : U17, U19, U21 et équipe A, avec convocations, capes, buts, tournois continentaux et Coupes du Monde les années paires. La nationalité a un vrai poids : la deuxième nationalité est verrouillée dès la première cape en équipe A.
- **Distinctions** : meilleur jeune, meilleur buteur, meilleur joueur du championnat, joueur de la saison du club, Ligue des Champions, Coupe du Monde, Ballon d'Or (classement annuel et cérémonie dans le bilan de saison).
- **Retraite** : possible dès 33 ans, automatique à 40 ans, avec calcul de l'héritage.
- **Interface** : 13 pages (Accueil, Nouvelle carrière, Création du joueur, Tableau de bord, Profil, Calendrier, Matchs, Entraînements, Club, Transferts, Sélection nationale, Palmarès, Historique), design responsive ordinateur / tablette / téléphone, modales, notifications, menu latéral mobile.
- **Sauvegarde** : automatique après chaque action, 3 emplacements, reprise de carrière après fermeture du site.

## Architecture

```
index.html                 page unique, charge js/main.js
server.mjs                 serveur statique (port 3000)
assets/                    logo du jeu (SVG + PNG), écusson, favicon et icône
css/
  main.css                 variables, composants, landing, création
  pages.css                pages de carrière, modales, palmarès, historique
  match.css                direct interactif
  responsive.css           adaptations tablette et mobile
js/
  main.js                  routeur par hash, montage des pages
  core/                    moteur de jeu, sans dépendance au DOM
    constants.js           postes, attributs, poids, phases d'âge, séances
    utils.js               tirages aléatoires seedés, formats, libellés
    player.js              création du joueur, note générale, valeur, potentiel
    clubs.js               clubs locaux/régionaux, adversaires, marché
    season.js              saison, entraînements, événements, bilan, retraite
    match.js               match clé interactif (scénarios, décisions, résumé)
    market.js              offres, contrats, transferts, clubs intéressés
    national.js            sélections U17 à A, tournois, changement de nationalité
    awards.js              championnat, Coupes d'Europe, distinctions, Ballon d'Or
    storage.js             accès LocalStorage (3 emplacements)
  data/                    contenu éditorial
    countries.js           40 pays jouables
    clubs.js               clubs, ligues, confédérations
    names.js               noms de joueurs générés
    events.js              51 événements de vie
    scenarios.js           25 situations de match interactif
  ui/                      rendu et interactions
    components.js          icônes, écussons, maillots, drapeaux, radar, tableaux
    overlays.js            modales, confirmations, toasts
    store.js               session active, sauvegarde automatique
    actions.js             actions des boutons, modales de jeu
    shell.js               navigation, sidebar, topbar
    public-pages.js        accueil, nouvelle carrière, création
    pages/                 pages de carrière (tableau de bord, profil, matchs, etc.)
scripts/simulate.mjs       harnais d'équilibrage
tests/engine.test.mjs      tests du moteur
```

### Principes

- **Moteur isolé** : `js/core/*` ne touche jamais au DOM. Chaque état de carrière est un objet JSON sérialisable (`player`, `career`, `national`, `customClubs`, `meta`), ce qui permet de le tester sous Node et de le déplacer plus tard vers un serveur.
- **UI en fonctions de rendu** : chaque page est une fonction qui reçoit l'état et renvoie du HTML. Le routeur (`js/main.js`) écoute `hashchange`, recharge l'état depuis le stockage (`store.syncFromStorage()`), rend la page et branche les actions par délégation de clic (`data-action`).
- **Aléatoire maîtrisé** : toutes les fonctions du moteur acceptent un générateur `rng` (par défaut `Math.random`). Les tests et le harnais utilisent `seededRng()` pour être reproductibles.

### Ajouter du contenu sans tout réécrire

- **Un événement** : ajoutez une entrée dans `js/data/events.js` (titre, catégorie, condition d'âge/phase, 2 à 4 options avec `effects` ou `check` + `success`/`failure`). Il sera pioché automatiquement selon l'âge, le club et la mémoire des événements déjà vécus.
- **Une situation de match** : ajoutez un scénario dans `js/data/scenarios.js` (options avec `tone`, `attrs`, `dc`, `success`, `failure`). Le match clé en sélectionne automatiquement 3 selon le poste, le niveau et le contexte.
- **Un club ou un pays** : complétez `js/data/clubs.js` ou `js/data/countries.js`.
- **Une page** : ajoutez une route dans `js/main.js`, une entrée dans `NAV_ITEMS` (`js/ui/shell.js`) et une fonction de rendu dans `js/ui/pages/`.

## Sauvegarde et évolution vers une base de données

- Clé LocalStorage : `ftb.saves.v1`. Structure : `{ version, activeSlot, slots: { 1, 2, 3 }, updatedAt }`. Chaque emplacement contient un état de carrière complet estampillé (`updatedAt`, `meta.updatedAt`).
- L'écriture est centralisée dans `js/core/storage.js` (`saveToSlot`, `loadCareer`, `deleteSlot`, `listSlots`, `loadActiveCareer`…). L'interface n'accède jamais directement à `localStorage`.
- Pour une future version avec comptes utilisateurs, il suffira de remplacer l'implémentation de `storage.js` par des appels à une API (comptes, synchronisation multi-appareils) et de conserver les mêmes fonctions et le même format d'état. Les fonctions de jeu (`js/core/*`) resteront inchangées : elles reçoivent et renvoient uniquement des objets JSON.

## Remarques

- Les polices (Barlow Condensed, Manrope) et les drapeaux sont chargés depuis des CDN publics ; en cas d'absence de réseau, le jeu reste jouable avec les polices de secours et les initiales des pays.
- Le jeu fonctionne entièrement côté navigateur : aucune donnée n'est envoyée à un serveur.
