# WebDesk

Application desktop à cœur Rust pour importer et exécuter des sites statiques locaux, avec fichiers privés, documents SQLite et stockage navigateur isolés. Interface en français, thèmes clair/sombre, guide intégré et bloc-notes.

## Architecture

Tao **0.37.0** crée la fenêtre native ; Wry **0.57.2** utilise WKWebView. Une WebView de confiance affiche l’interface HTML/CSS/JavaScript ; chaque application ouverte possède sa propre WebView, conservée lors des changements de sélection. Tout accès disque, import, catalogue, permission et SQLite est exécuté en Rust, sur un thread de stockage. Le JavaScript de présentation n’a aucun accès arbitraire au disque.

macOS **14+** est requis : `with_data_store_identifier` utilise un WKWebsiteDataStore persistant distinct par UUID. Aucun repli vers le profil partagé n’est autorisé sur les anciennes versions. Le cœur est organisé pour les futurs adaptateurs Windows/Linux ; le lanceur reste volontairement désactivé sur ces plateformes jusqu’à validation de leur confinement, origine et destruction des profils.

Documentation officielle vérifiée : [Wry](https://docs.rs/wry/0.57.2/wry/struct.WebViewBuilder.html), [Tao](https://docs.rs/tao/0.37.0/tao/), [rusqlite 0.42](https://docs.rs/rusqlite/0.42.0/rusqlite/), [tempfile 3.27](https://docs.rs/tempfile/3.27.0/tempfile/struct.NamedTempFile.html), [rfd 0.17.2](https://docs.rs/rfd/0.17.2/rfd/), [muda 0.21.2](https://docs.rs/muda/0.21.2/muda/). Cargo.lock fixe les versions transitives. SQLite est embarqué.

Les sources Swift n’étaient pas présentes. Les signatures JavaScript demandées sont conservées. Différences explicites : macOS 14 minimum, iframes et nouvelles fenêtres bloquées, icônes raster uniquement (pas SVG), limite de 32 Mio par fichier. Le réseau des scripts reste soumis à CORS ; bloquer les navigations distantes ne bloque pas fetch.

## Prérequis

- macOS 14 ou ultérieur et session graphique ouverte.
- Xcode/Command Line Tools : `xcode-select --install` si nécessaire.
- Rust **1.90+**, Cargo ; Node **22+** pour les tests de l’API autonome.
- Premier téléchargement des dépendances : accès Internet.

Une chaîne Rust locale est disponible dans `.toolchain/` sur ce poste. `scripts/cargo-local.sh` la détecte sans modifier votre configuration globale ; sur un autre poste il utilise Cargo du PATH.

## Compiler et lancer

```sh
./scripts/cargo-local.sh build --locked
./scripts/cargo-local.sh run --locked
```

Dans l’application, utilisez « Essayer le bloc-notes », ou importez un dossier avec `index.html` à sa racine. Aucune chaîne de compilation web n’est lancée. Menu contextuel par clic droit ou Maj+F10 ; Cmd+B réaffiche la bibliothèque. Les commandes natives Édition prennent en charge copier/coller, annuler/rétablir. Les contrôles de fenêtre macOS et le menu Présentation gèrent le plein écran.

## Tester

```sh
./scripts/cargo-local.sh test --all-targets --locked
npm ci --ignore-scripts
npm test
./scripts/cargo-local.sh fmt --all -- --check
./scripts/cargo-local.sh clippy --all-targets --locked -- -D warnings
./scripts/cargo-local.sh run --locked -- --smoke-test
```

Le test graphique utilise un stockage temporaire et deux UUID de test. Il passe réellement par WKWebView et le pont natif : fichiers, SQLite, confinement, isolation entre applications, mise à jour et conservation du profil navigateur, fermeture/réouverture et nettoyage des profils. Une session graphique est nécessaire ; le bac à sable de certains agents ne donne pas accès à NSScreen.

Les tests Node utilisent `fake-indexeddb` et vérifient les transactions, les erreurs et le contrat de l’API ; ils ne remplacent pas une campagne de compatibilité Safari/Firefox/Chrome ni des tests de quotas réels.

## Distribuer sur macOS

```sh
./scripts/bundle-macos.sh
open dist/WebDesk.app
codesign --verify --deep --strict --verbose=2 dist/WebDesk.app
```

Le script produit un bundle `.app` autonome, signé ad hoc par défaut. Pour une signature Developer ID :

```sh
WEBDESK_SIGN_IDENTITY='Developer ID Application: Votre Nom (TEAMID)' ./scripts/bundle-macos.sh
```

Pour distribuer hors de votre poste, un compte Apple Developer, votre certificat et la notarisation sont nécessaires. Après configuration d’un profil `notarytool` nommé `webdesk-notary` :

```sh
ditto -c -k --keepParent dist/WebDesk.app dist/WebDesk.zip
xcrun notarytool submit dist/WebDesk.zip --keychain-profile webdesk-notary --wait
xcrun stapler staple dist/WebDesk.app
```

Ces commandes de notarisation ne sont pas exécutées par le projet. Pour Intel, installez la cible `x86_64-apple-darwin`, compilez avec `cargo build --release --locked --target x86_64-apple-darwin`, puis adaptez le chemin du binaire dans le bundle. Le livrable testé ici est Apple Silicon ; aucun binaire universel n’est annoncé.

## Stockage et transactions

Le dossier est celui de `directories::ProjectDirs::from("fr", "WebDesk", "WebDesk")`, généralement `~/Library/Application Support/fr.WebDesk.WebDesk` sur macOS. Il contient :

```text
library.json
webdesk.lock
apps/<UUID>/
  revisions/<UUID-révision>/index.html
  data/
  documents.sqlite                  # créé au premier appel valide
```

Un verrou exclusif protège le catalogue contre plusieurs processus. Les révisions sont préparées dans un dossier temporaire avant validation du catalogue ; une mise à jour ratée laisse la révision précédente utilisable. Le renommage atomique est le point de validation. Les fichiers temporaires sont synchronisés avant le renommage ; la synchronisation du répertoire après renommage est tentée, sans retourner un faux échec après validation. La résistance à une coupure physique dépend aussi du système de fichiers.

Les données et SQLite ne sont jamais dans les sources. Une mise à jour conserve UUID, data, SQLite et profil navigateur ; les modifications de `source` sont remplacées avec la révision. Les opérations sont sérialisées sur un thread distinct de l’interface. La fermeture invalide immédiatement la session ; la file termine l’opération en cours, puis rejette les demandes de l’ancienne instance. La fermeture termine la navigation vers une page vide avant de libérer WKWebView, afin que WebKit libère son profil. La suppression inscrit une intention persistante et reprend les nettoyages interrompus au lancement suivant.

Les profils navigateur sont gérés par WebKit, hors des API fichiers. Leurs chemins internes ne sont pas supposés ni supprimés manuellement.

## Sécurité et dépendance Wry

`vendor/wry-0.57.2` contient la version publiée et ses licences. Une modification du délégué WKScriptMessageHandler vérifie **côté natif** `frameInfo.isMainFrame()` avant de transmettre un message à Rust ; les URL absentes sont refusées sans unwrap. Le callback Rust attache les droits à la session capturée, contrôle l’origine et l’état ouvert, sans utiliser d’identifiant applicatif envoyé par JavaScript. Une CSP bloque aussi les frames et objets embarqués ; les navigations et nouvelles fenêtres sont contrôlées séparément.

Les chemins refusent NUL, absolus, `..`, antislash, ADS et noms Windows réservés. Chaque composant existant est contrôlé avec symlink_metadata. Les API ne créent jamais de liens. Le stockage privé est réservé à l’utilisateur (0700). Le modèle protège contre les sites importés ; un processus natif malveillant exécuté sous le même compte peut altérer le stockage ou provoquer une course avec les vérifications de chemins. Il ne constitue pas une frontière contre un compte macOS compromis.

## Organisation

| Fichier | Responsabilité |
| --- | --- |
| `src/library.rs` | Catalogue atomique, révisions, ordre, préférences et suppression |
| `src/import.rs` | Copie sans liens, métadonnées locales sans JavaScript/réseau |
| `src/webviews.rs` | Origines, profils, ressources et instances WKWebView |
| `src/bridge.rs` | Session émettrice, permissions et réponses typées |
| `src/files.rs` | Confinement, encodages, écritures atomiques |
| `src/documents.rs` | Validation, limites, requêtes SQLite paramétrées |
| `src/main.rs` | Boucle native, menus et thread de stockage |
| `assets/ui.html`, `assets/guide.html` | Présentation française et guide intégré |
| `assets/api.js` | Contrat JavaScript commun aux deux transports |
| `assets/browser.js`, `assets/webdesk-local.js` | Adaptateur navigateur et script exportable |
| `demo/notepad/` | Bloc-notes utilisant `fs` pour notes.txt |
| `tests/` | Tests Rust et IndexedDB |

## API autonome et documentation

Le guide intégré documente toutes les API et propose l’export de `webdesk-local.js`. Une version Markdown est disponible dans [docs/API.md](docs/API.md). Le même guide est dans `assets/guide.html` et peut être consulté dans un navigateur. Pour régénérer le script exportable après modification des sources :

```sh
npm run build:local
```

Chargez-le avant les scripts applicatifs, sans async/defer :

```html
<script src="./webdesk-local.js"></script>
<script src="./app.js"></script>
```

L’attribut `data-webdesk-app="identité"` est facultatif. Par défaut, l’origine et le dossier du script définissent le projet. IndexedDB stocke les documents et deux espaces virtuels séparés ; localStorage conserve ses métadonnées. Les erreurs de stockage sont rejetées sans repli mémoire. Les transactions doivent être validées avant résolution des écritures.

Les modifications de source sont virtuelles : elles ne modifient ni le serveur ni les ressources chargées directement par les balises HTML. Seuls les fichiers lus ou créés apparaissent dans source.readDirectory ; source.readFile récupère par HTTP et met en cache un fichier inconnu. Quotas, mode privé, suppression des données et changements d’origine peuvent affecter la persistance. Il n’y a aucune synchronisation avec le stockage natif. `file://` est refusé : servez votre dossier en HTTP.

## Validations et limites

Voir [docs/VALIDATION.md](docs/VALIDATION.md) pour les résultats réellement exécutés et les vérifications restantes. L’inspecteur est compilé avec la fonctionnalité `devtools`, y compris en release ; son accès dépend des politiques système. Aucune simulation de SQLite ou du stockage natif n’est utilisée.
