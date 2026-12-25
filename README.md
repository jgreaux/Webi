# WebDesk

WebDesk est une application de bureau écrite en Rust qui accueille des applications HTML, CSS et JavaScript locales. Le dépôt s'appelle **Webi**, le paquet Cargo et le programme s'appellent **`webdesk`**.

Une bibliothèque permet d'importer un dossier web, de l'ouvrir dans une vue web native et de conserver ses données entre les ouvertures. Aucun serveur applicatif n'est nécessaire pour les applications importées. Elles peuvent néanmoins effectuer des requêtes réseau si leur code le prévoit.

## État du projet et plateformes

- **macOS 14 ou ultérieur** : le lanceur utilise WKWebView et ses magasins de données identifiés par application. Le contrôle de version refuse les anciennes versions de macOS plutôt que de revenir silencieusement à un magasin partagé.
- **Linux** : prise en charge **expérimentale**, avec GTK 3 et WebKitGTK 4.1. La compilation et le scénario graphique ont été exécutés sous Fedora 45, KDE Plasma et Wayland avec l'environnement Podman fourni. Voir les vérifications locales en fin de document. Cette validation n'est pas une certification de toutes les distributions ni de propriétés identiques à WKWebView.
- **Windows** : aucune procédure de lancement prise en charge n'est fournie ici. Le caractère multiplateforme des dépendances ne garantit pas celui du lanceur.

La présence de tests dans le dépôt ne signifie pas qu'ils ont été exécutés avec succès sur toutes ces plateformes. Les commandes de validation sont détaillées plus bas, sans résultat présumé.

## Fonctionnalités

- Import d'un dossier contenant `index.html` à sa racine, par une boîte de dialogue native.
- Copie du dossier dans la bibliothèque : le dossier d'origine n'est pas utilisé comme stockage de travail.
- Nom issu du manifeste web local (`name`, puis `short_name`), du titre HTML, ou du nom du dossier.
- Recherche d'une icône locale parmi les liens HTML, le manifeste et `favicon.ico`.
- Ouverture de plusieurs applications, changement d'application active et fermeture des vues.
- Réorganisation de la bibliothèque et épinglage de la barre latérale.
- Mise à jour du code d'une application existante sans changer son identifiant ni supprimer son espace de données.
- Suppression d'une application et de ses données, avec suivi des suppressions à reprendre.
- Guide intégré, bloc-notes de démonstration, export de la bibliothèque JavaScript `webdesk-local.js` et inspecteur de développement.

## Compiler et lancer

### Prérequis communs

- Rust **1.90 ou ultérieur** avec Cargo, conformément à `Cargo.toml` et à l'édition Rust 2024.
- Les outils de compilation natifs de la plateforme.
- Node.js avec npm pour régénérer la bibliothèque JavaScript et exécuter ses tests. Node.js n'est pas requis pour exécuter le programme Rust déjà compilé.

Le dépôt fournit `Cargo.lock` et une copie locale modifiée de Wry dans `vendor/wry-0.57.2`, sélectionnée par `[patch.crates-io]`. Conserver ce dossier lors d'une compilation. SQLite est compilé avec `rusqlite` et son option `bundled`.

Depuis la racine du dépôt :

```sh
cargo build --release --locked
cargo run --release --locked
```

Le programme produit est `target/release/webdesk`. Le lancement nécessite une session graphique et les bibliothèques natives correspondantes.

### Fedora : procédure expérimentale

Installer les dépendances natives de GTK, WebKitGTK et des dialogues, ainsi que les outils de construction :

```sh
sudo dnf install -y \
  rust cargo rustfmt clippy \
  gcc gcc-c++ make pkgconf-pkg-config \
  gtk3-devel webkit2gtk4.1-devel \
  openssl-devel

rustc --version
cargo --version
pkg-config --modversion gtk+-3.0 webkit2gtk-4.1
cargo build --release --locked
./target/release/webdesk
```

La chaîne Rust doit respecter la version minimale même si les paquets de la distribution sont plus anciens. Les dépendances transitives exactes et leur disponibilité restent à vérifier sur la version de Fedora utilisée.

Une compilation dans un conteneur ne valide pas le lancement sur le bureau hôte. Les vues GTK, les dialogues de sélection, les menus, l'inspecteur, la persistance et la suppression des profils doivent faire l'objet d'essais graphiques séparés. Aucun raccourci de bureau Linux ni paquet de distribution n'est produit par les commandes ci-dessus.

### Fedora avec Podman : environnement fourni

Les scripts suivants permettent de construire et lancer dans un conteneur Fedora 45 sans installer Rust et les bibliothèques de développement sur l'hôte. Ils nécessitent Podman configuré sans privilèges, un accès réseau pour créer l'image et un dépôt situé sous le dossier personnel de l'utilisateur.

```sh
./scripts/linux-container.sh image
./scripts/linux-container.sh build
./scripts/linux-container.sh test
./scripts/linux-container.sh run

# Installer une entrée dans le menu des applications et sur le bureau
./scripts/install-desktop.sh
```

L'image s'appelle `localhost/webi-fedora:45` et sa recette est `scripts/Containerfile.fedora`. La compilation produit toujours `target/release/webdesk` dans le dépôt. La commande `test` exécute les tests Rust de toutes les cibles en mode `release`, les tests JavaScript de l'API, puis les contrôles syntaxiques et tests spécifiques à Pixel Atelier et Bit Studio. La commande `cargo` permet de transmettre d'autres arguments à Cargo, par exemple `./scripts/linux-container.sh cargo check --locked`.

Le lanceur transmet la session Wayland ou, à défaut, X11, ainsi que D-Bus et le dossier d'exécution utilisateur. Il monte le **dossier personnel entier en lecture et écriture**, conserve les données utilisateur et place le cache Cargo dans `~/.cache/webi/cargo`. Il désactive l'étiquetage SELinux du conteneur pour ces montages. Ce conteneur est un environnement de compatibilité, **pas une sandbox de sécurité**. Le partage des données et de la session graphique doit être accepté en connaissance de cause.

Le script de raccourci utilise `xdg-user-dir`, installe l'icône et une entrée dans le répertoire d'applications utilisateur, puis copie `WebDesk.desktop` sur le bureau. Ce raccourci dépend de l'emplacement actuel du dépôt et du lanceur conteneur. Le lancement depuis ce fichier a été vérifié sur KDE Plasma, ainsi que l'affichage de la fenêtre WebDesk.

### macOS : application `.app`

Installer les outils de ligne de commande Xcode, puis exécuter :

```sh
./scripts/bundle-macos.sh
open dist/WebDesk.app
```

Le script définit `MACOSX_DEPLOYMENT_TARGET=14.0`, compile en mode optimisé avec le verrou Cargo, crée `dist/WebDesk.app` et signe l'application. Par défaut, la signature est locale, avec l'identité `-`. Une identité différente peut être fournie par `WEBDESK_SIGN_IDENTITY`. Ce script ne réalise pas de notarisation.

Les scripts macOS utilisent `scripts/cargo-local.sh`, qui privilégie une chaîne Rust située dans `.toolchain/` lorsqu'elle existe, sinon le Cargo du système.

## Utiliser la bibliothèque

1. Préparer un dossier contenant un `index.html` à sa racine, avec ses ressources locales.
2. Choisir **Importer une application**, puis sélectionner ce dossier.
3. Ouvrir l'application depuis la bibliothèque. WebDesk sert la copie importée sous une origine propre à son identifiant.
4. Pour remplacer son code, utiliser la mise à jour de cette entrée plutôt que créer un nouvel import.

Un nouvel import crée une nouvelle identité et de nouveaux espaces de stockage, même si le dossier est identique. Une mise à jour remplace la révision des sources, mais conserve les fichiers de données et la base documentaire. Les modifications faites via `webdesk.source` appartiennent à la révision courante et peuvent donc disparaître lors de la prochaine mise à jour.

La suppression retire d'abord l'entrée du catalogue et enregistre une suppression en attente. Le nettoyage est repris au redémarrage s'il n'a pas abouti. C'est une suppression logique et de fichiers, pas un effacement sécurisé des supports ou des sauvegardes.

## Démonstrations

### Bloc-notes

Le bouton de démonstration intégré importe un petit bloc-notes embarqué. Le dossier `demo/notepad` peut aussi être importé directement. Le texte est enregistré dans `notes.txt` avec `webdesk.fs` et reste disponible après fermeture et mise à jour de l'application.

Pour essayer la même page dans un navigateur :

```sh
python3 -m http.server 8080 --directory demo/notepad
```

Ouvrir ensuite `http://localhost:8080`. La page charge `webdesk-local.js`, qui utilise le stockage du navigateur hors du lanceur natif.

### Pixel Atelier

Le dossier au nom historique `demo/pixelPefect` contient **Pixel Atelier**, un éditeur de pixels avec sprites 64 × 64, calques, animation, carte de tuiles, import d'image avec réduction de palette, historique et bibliothèque de projets.

- Dans WebDesk, importer **`demo/pixelPefect/dist`**, pas son dossier parent.
- Les projets utilisent `webdesk.fs` lorsqu'il est disponible, sous `pixelatelier/projects/p-<identifiant>.pixel.json`.
- Dans un navigateur classique, la démonstration utilise son propre stockage local et ses brouillons de récupération. Elle n'importe pas automatiquement la bibliothèque de projets native.

Pour le lancer séparément :

```sh
npm --prefix demo/pixelPefect run dev
```

Cette commande utilise Python 3 pour servir `dist` sur `http://localhost:5173`.

### Bit Studio

Importer directement **`demo/bitstudio`** pour composer des sons 8 bits : deux pistes (carré et triangle), une grille de 16/32/64 pas, écoute en boucle et import/export **WAV PCM 8 bits**. Les projets JSON conservent les notes et l'audio importé. L'interface démarre vide, sans morceau préchargé.

La sauvegarde automatique utilise exclusivement `webdesk.fs` : `composition.json` pour le projet et `exports/` pour les exports binaires base64. L'adaptateur navigateur officiel est embarqué, sans dépendance à installer. Voir `demo/bitstudio/README.md` pour les limites d'import, les formats et les tests.

```sh
python3 -m http.server 8848 --bind 127.0.0.1 --directory demo/bitstudio
npm --prefix demo/bitstudio run check
npm --prefix demo/bitstudio test
```

Les exports utilisent les téléchargements de Blob locaux du moteur web. Le lanceur demande une destination avec un dialogue natif et ne permet pas à ces Blob de devenir des documents. Les URL distantes et les Blob d'autres applications ne sont pas acceptés pour cette sauvegarde. Les copies privées dans `webdesk.fs` restent disponibles si l'utilisateur annule la sauvegarde externe.

## API JavaScript, version 2

Dans une application native autorisée, WebDesk injecte `window.webdesk` dans le document principal. Les méthodes sont asynchrones, renvoient des promesses et signalent les erreurs par rejet. L'API comporte trois espaces :

| Espace | Usage natif |
| --- | --- |
| `webdesk.fs` | Fichiers persistants propres à l'application, conservés lors des mises à jour. |
| `webdesk.source` | Lecture et modification de la copie des sources de la révision courante. |
| `webdesk.db` | Documents JSON stockés dans une base SQLite propre à l'application. |

### Fichiers

Les mêmes méthodes existent dans `fs` et `source` :

| Méthode | Résultat |
| --- | --- |
| `readFile(chemin, encodage = 'utf8')` | Contenu sous forme de chaîne. |
| `writeFile(chemin, contenu, encodage = 'utf8')` | Écrit le contenu et renvoie `null`. |
| `readDirectory(chemin = '')` | Liste triée de `{ name, isDirectory }`. |
| `mkdir(chemin)` | Crée les répertoires nécessaires et renvoie `null`. |
| `exists(chemin)` | Booléen. |
| `remove(chemin)` | Supprime un fichier ou un dossier récursivement, puis renvoie `null`. |

Les encodages acceptés sont `utf8` et `base64`. Les chemins sont relatifs à l'espace choisi. Les chemins absolus, les segments `..`, les antislashs, les deux-points, les caractères NUL et certains noms non portables sont refusés. La suppression de la racine est interdite. La lecture et l'écriture d'un fichier sont limitées à **32 Mio**.

```js
await webdesk.fs.writeFile('notes/bonjour.txt', 'Bonjour !');
const texte = await webdesk.fs.readFile('notes/bonjour.txt');
const fichiers = await webdesk.fs.readDirectory('notes');
```

### Documents JSON

| Méthode | Résultat |
| --- | --- |
| `db.set(collection, id, objet)` | Crée ou remplace le document entier et renvoie son identifiant. |
| `db.get(collection, id)` | Objet JSON, ou `null` s'il est absent. |
| `db.del(collection, id)` | `true` si un document a été supprimé, sinon `false`. |
| `db.list()` | Noms des collections contenant des documents. |
| `db.list(collection, { limit = 100, offset = 0 })` | Liste de `{ id, payload }`, triée par identifiant en ordre binaire UTF-8. |

Les collections et identifiants sont des chaînes non blanches de **512 octets UTF-8 maximum**, sans NUL. La charge utile doit devenir un objet JSON après sérialisation, pas un tableau ou une valeur primitive. Sa taille maximale est de **1 Mio**. La pagination accepte `limit` de 1 à 1000 et un `offset` entier sûr positif ou nul. Les réponses documentaires sont limitées à **8 Mio**, ce qui peut imposer une limite de pagination plus petite.

```js
await webdesk.db.set('notes', 'accueil', { titre: 'Bienvenue', texte: 'Bonjour' });
const note = await webdesk.db.get('notes', 'accueil');
const page = await webdesk.db.list('notes', { limit: 20, offset: 0 });
```

### Utiliser l'API dans un navigateur

Copier `assets/webdesk-local.js` à côté de l'application, ou l'exporter depuis WebDesk, puis le charger avant le code applicatif :

```html
<script src="./webdesk-local.js" data-webdesk-app="mon-application"></script>
```

Le script conserve l'API native de version 2 lorsqu'elle existe. Sinon, il fournit une implémentation reposant sur IndexedDB, avec un marqueur de projet dans `localStorage`. L'identité par défaut dépend de l'origine et du dossier du script. L'attribut `data-webdesk-app` permet de fixer cette identité dans une même origine.

**Différences importantes avec le mode natif :**

- Utiliser HTTP ou HTTPS, par exemple avec un serveur local. Les opérations de stockage refusent `file://`.
- Les fichiers et documents restent dans le profil du navigateur et ne se synchronisent pas avec la bibliothèque native.
- Les quotas, la navigation privée et l'effacement des données du navigateur affectent la persistance. Une erreur de stockage est propagée, sans repli silencieux en mémoire.
- Une lecture `source.readFile` absente du cache peut charger une ressource HTTP relative au dossier du script, sans accepter les redirections, puis la mettre en cache.
- Les écritures de `source` restent virtuelles dans IndexedDB. Elles ne modifient jamais le serveur. `source.exists` et `source.readDirectory` ne découvrent que les entrées virtuelles déjà présentes, pas tous les fichiers du serveur.
- La séparation par projet est une convention de stockage au sein d'une origine, pas une frontière de sécurité entre scripts de cette même origine.

Pour régénérer le script distribué à partir de `assets/api.js` et `assets/browser.js` :

```sh
npm run build:local
```

Cette commande actualise également la copie du bloc-notes.

## Stockage et architecture

Le répertoire de données est obtenu par `directories::ProjectDirs` avec l'identité `fr / WebDesk / WebDesk`. Son emplacement dépend de la plateforme et de son environnement. Sous Linux, il suit notamment les conventions de répertoires de données XDG.

```text
bibliothèque/
├── library.json
├── webdesk.lock
└── apps/
    └── <identifiant>/
        ├── revisions/<révision>/
        ├── data/
        └── documents.sqlite
```

Le catalogue conserve l'ordre des applications, l'état épinglé et les suppressions en attente. Un verrou empêche deux instances de modifier simultanément la même bibliothèque. Les imports préparent une nouvelle révision avant de publier le catalogue. Les fichiers écrits via l'API utilisent un fichier temporaire puis un renommage.

Les données navigateur natives, telles que `localStorage` et IndexedDB, sont distinctes de `data/` et de `documents.sqlite`. Sur macOS, elles sont associées à un magasin WKWebView identifié par l'UUID de l'application. Sous Linux, un contexte WebKitGTK persistant est conservé par UUID dans `browser-profiles/<UUID>/` à la racine de la bibliothèque. La suppression attend la confirmation du nettoyage par WebKit avant de retirer ce dossier.

La fermeture normale sous Linux retire d'abord les documents actifs, attend les événements de navigation et un aller-retour au gestionnaire de données WebKit avant de quitter la boucle native. Ce mécanisme a été ajouté après qu'un test interprocessus a révélé la perte de `localStorage` lors d'une sortie trop rapide. Il ne garantit pas la conservation des toutes dernières écritures en cas de SIGKILL, de crash ou de coupure de courant.

| Emplacement | Rôle |
| --- | --- |
| `src/main.rs`, `src/webviews.rs` | Fenêtre, menus, vues web, cycle de vie et ressources locales. |
| `src/library.rs`, `src/import.rs` | Catalogue, imports, métadonnées et révisions. |
| `src/files.rs`, `src/documents.rs` | Accès aux fichiers et base documentaire SQLite. |
| `src/bridge.rs` | Autorisation des origines, sessions et échanges avec JavaScript. |
| `assets/` | Interface, guide, API et scénarios de vérification graphique. |
| `tests/` | Tests Rust et tests de l'API navigateur. |
| `demo/` | Bloc-notes, Pixel Atelier et Bit Studio. |
| `vendor/wry-0.57.2/` | Dépendance Wry locale utilisée par Cargo. |

## Sécurité et limites

WebDesk exécute le JavaScript des applications importées. **Importer uniquement des applications auxquelles vous faites confiance.**

Les protections applicatives comprennent le confinement des chemins, le refus des liens symboliques et fichiers spéciaux à l'import, la vérification de l'origine des appels natifs, la désactivation des sessions fermées et le rejet des réponses d'anciennes générations de vues. La navigation est restreinte à l'origine de l'application et les nouvelles fenêtres sont refusées. Les ressources locales ajoutent une politique interdisant les cadres et objets intégrés ainsi que `nosniff`. Le pont JavaScript natif n'est installé que dans le document principal autorisé.

Ces mesures ne constituent **pas** une sandbox du système d'exploitation ni une garantie contre une vulnérabilité du moteur web. En particulier :

- La politique de contenu ne bloque pas toutes les requêtes réseau. Les scripts et ressources distants ne sont pas globalement interdits, et les données accessibles à une application peuvent être transmises par son code.
- Il n'existe pas de dialogue de permission par opération de l'API : une application autorisée peut modifier ses sources, ses fichiers et ses documents.
- Les limites par fichier ou document ne sont pas un quota global de disque ou de mémoire. L'import n'a pas de limite globale de volume.
- Les vérifications de liens symboliques supposent une bibliothèque privée. Elles ne protègent pas contre toutes les courses avec un autre processus local modifiant directement les fichiers.
- Les fichiers et bases ne sont pas chiffrés par WebDesk. Prévoir des sauvegardes adaptées.
- L'inspecteur macOS utilise une API privée de WebKit pour détacher sa fenêtre. Son comportement peut varier avec le système et n'offre aucune garantie de distribution sur une boutique.
- Les propriétés d'isolation, de suppression des profils et de navigation doivent être réévaluées sur Linux. Ne pas supposer qu'elles sont identiques à celles de WKWebView.

## Vérifications disponibles

Ces commandes sont à exécuter sur l'environnement cible. Cette documentation décrit leur couverture, sans annoncer de succès non vérifié.

```sh
# Cœur Rust, sans demander le lancement graphique du binaire
cargo test --lib --test core --locked

# API navigateur avec IndexedDB simulée
npm ci
npm test

# Analyse syntaxique et tests propres à Pixel Atelier
npm --prefix demo/pixelPefect run check
npm --prefix demo/pixelPefect test
```

- `tests/core.rs` couvre notamment les chemins portables, les liens symboliques sur Unix, les écritures et encodages, le contrat documentaire et ses limites, l'isolation des espaces, les mises à jour et leurs échecs, la fermeture des sessions, les suppressions différées, les métadonnées, le verrou du catalogue et la conservation des valeurs JSON JavaScript.
- `tests/browser.test.mjs` utilise `node:test`, un contexte JavaScript simulé et `fake-indexeddb`. Il couvre les espaces de fichiers, la persistance, la pagination, les limites, le cache HTTP des sources, les erreurs de stockage, les transactions annulées et l'identité des projets. Ce n'est pas un test dans un vrai navigateur ou dans WebKitGTK.
- Les tests de Pixel Atelier couvrent l'import d'image, l'empilement sur la carte, le stockage et l'interface des projets, l'ordre et le renommage des sprites ainsi que la suppression avec annulation.

Le lanceur contient également un scénario graphique qui utilise une bibliothèque temporaire :

```sh
cargo run --locked -- --smoke-test
```

Ce scénario vise les API natives et navigateur dans le moteur embarqué, l'inspecteur et le menu contextuel, la fermeture, la réouverture, la mise à jour, l'isolation et la suppression. Il nécessite une session graphique. Le port Linux ajoute un contrôle du pont natif depuis une iframe d'origine opaque et utilise les dossiers des profils WebKitGTK pour vérifier leur suppression.

Sous Linux, un test distinct vérifie `localStorage` et IndexedDB après un véritable arrêt et redémarrage du processus :

```sh
PROFILE_DIR=$(mktemp -d "$HOME/.cache/webdesk-profile-test.XXXXXX")
./scripts/linux-container.sh run --smoke-profile-write "$PROFILE_DIR"
./scripts/linux-container.sh run --smoke-profile-read "$PROFILE_DIR"
```

Le premier passage refuse un dossier non vide, le second exige le marqueur de ce test. Ces modes n'ouvrent pas la bibliothèque utilisateur. Les deux processus doivent respectivement afficher `PROFILE_WRITE: PASS` et `PROFILE_READ_AFTER_RESTART: PASS`.

### Vérifications locales effectuées

Sur Fedora 45 avec l'image Podman fournie, le 25 décembre 2026 :

- Rust 1.100.1 : compilation `release` réussie et **12 tests** du cœur réussis avec `cargo test --release --all-targets --locked`.
- Le scénario `--smoke-test` réussit dans WebKitGTK : API natives et navigateur, iframe opaque, inspecteur, menu contextuel, mise à jour, isolation entre deux applications, fermeture/réouverture et suppression des profils.
- Node.js 22.23.4 : les **9 tests** de l'API navigateur réussissent.
- Pixel Atelier : les contrôles syntaxiques et les **7 suites** de régression réussissent.
- Persistance navigateur après arrêt complet : **5 cycles écriture/redémarrage/lecture** réussis, pour `localStorage` et IndexedDB. Un contrôle négatif sur un ancien profil incomplet échoue comme attendu.
- Analyse statique : `cargo clippy --release --all-targets --locked -- -D warnings` réussit.
- Les scripts shell passent `bash -n` et les sources Rust passent `cargo fmt --all -- --check`.
- Le raccourci `~/Bureau/WebDesk.desktop`, son entrée de menu et l'icône SVG ont été installés. `desktop-file-validate` ne signale pas d'erreur et un lancement réel par `gio launch` affiche correctement l'application.

Les commandes `./scripts/linux-container.sh build` et `./scripts/linux-container.sh test` ont été exécutées avec succès sur la version finale. Les essais ne couvrent pas encore toutes les distributions, X11, toutes les interactions des dialogues natifs ni une nouvelle campagne macOS. Des messages concernant les modules d'intégration KDE absents du conteneur et des avertissements de raccourcis GTK à la destruction peuvent apparaître sur stderr, sans échec des scénarios vérifiés. Les tests simulés ne remplacent pas les contrôles dans le moteur embarqué.

## Licence

Voir le fichier [LICENSE](LICENSE). Les dépendances, dont la copie locale de Wry, conservent leurs propres avis de licence.
