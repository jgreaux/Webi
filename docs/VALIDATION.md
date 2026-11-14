# Validations réellement exécutées

Le 13 novembre 2026, sur macOS 26.6.2, Apple Silicon, avec Rust 1.100.0 et Node 22.11.0.

| Vérification | Résultat |
| --- | --- |
| `cargo test --all-targets --locked` via le script local | **12 tests Rust réussis** |
| `npm ci --ignore-scripts --offline --no-audit --no-fund` | Installation reproductible depuis le cache réussie |
| `npm test` | **9 tests JavaScript réussis** |
| `cargo fmt --all -- --check` | Réussi |
| `cargo clippy --all-targets --locked -- -D warnings` | Réussi |
| `scripts/bundle-macos.sh` | Compilation release et bundle ARM64 réussis |
| `codesign --verify --deep --strict --verbose=2 dist/WebDesk.app` | Signature ad hoc valide |
| `plutil -lint dist/WebDesk.app/Contents/Info.plist` | Valide |
| `dist/WebDesk.app/Contents/MacOS/WebDesk --smoke-test` | **Scénario graphique complet réussi, code de sortie 0** |

## Couverture Rust

- Refus des chemins absolus, traversées, NUL, antislash, noms Windows réservés et suppression de racine.
- Refus des liens symboliques dans les imports et les espaces fichiers.
- Écritures atomiques, conservation du contenu après un encodage invalide, UTF-8/base64 et création des parents.
- Validation documentaire avant création de SQLite ; remplacement, absence, suppression, collections implicites, tri binaire et pagination.
- Limites des clés, payloads, pagination et réponses de 8 Mio.
- Conservation du texte produit par JSON.stringify, y compris grands nombres et surrogates isolés échappés dans les payloads.
- Isolation des UUID, data et SQLite ; conservation après mise à jour et relecture du catalogue.
- Échec d’import sans index et échec d’écriture du catalogue : ancienne révision toujours utilisable.
- Refus d’origine et invalidation d’une session fermée avec une requête en attente du verrou.
- Intention de suppression persistante et reprise du nettoyage après relecture.
- Verrou interprocessus de la bibliothèque, ordre et préférence du menu persistants.

## Couverture JavaScript et WKWebView

Les 9 tests Node utilisent **fake-indexeddb**. Ils couvrent les espaces distincts, la persistance entre contextes, les identités de projet, les validations, JSON.stringify, le tri UTF-8, la pagination, la taille des réponses, le cache HTTP, les erreurs de stockage et une transaction explicitement annulée. Aucun stockage mémoire de secours n’est utilisé par l’API livrée.

Le scénario graphique a ensuite été exécuté dans le **binaire de distribution** signé, avec de véritables WKWebViews et le SQLite Rust embarqué. Il vérifie :

1. L’API autonome avec le véritable IndexedDB de WKWebView, sur une origine de protocole local : fichiers, documents, espaces distincts, lecture et modification virtuelle d’une ressource, serveur inchangé et list(undefined).
2. Une tentative IPC directe depuis une iframe locale de même origine, en contournant les wrappers JavaScript : refus par le délégué natif. L’iframe signale séparément son exécution au document principal.
3. L’import et l’ouverture du bloc-notes ; version 2, fichiers UTF-8/base64, source et confinement.
4. Les documents SQLite et la conservation des payloads selon JSON.stringify, notamment un surrogate isolé échappé.
5. Une mise à jour sous le même UUID : nouvelle révision des sources, fichiers privés, SQLite et localStorage conservés.
6. Une seconde application : fichiers, SQLite et localStorage séparés.
7. La fermeture et la réouverture de la première application sans perte de données. La réponse JavaScript de l’écriture du marqueur est encore en attente lors de la fermeture.
8. La suppression des deux applications : disparition des dossiers privés et des intentions de suppression, puis vérification via WebKit que leurs identifiants de profils ont disparu.

Sortie finale du bundle :

```text
BROWSER_WK: PASS; NATIVE_IFRAME: PASS
NATIVE_SMOKE: {"ok":true,"phase":0}
NATIVE_SMOKE: {"ok":true,"phase":1}
NATIVE_SMOKE: {"ok":true,"phase":2}
NATIVE_SMOKE: {"ok":true,"phase":3}
NATIVE_LIFECYCLE: PASS
```

Le test initial a révélé que la destruction directe d’une WebView pouvait laisser son profil « in use ». La fermeture livrée invalide le pont, masque la vue, navigue vers une page vide, attend la fin de cette navigation, puis détruit l’instance. Le nettoyage du profil est asynchrone et peut être retenté brièvement ; un échec durable conserve une intention persistante de reprise. Le scénario final a confirmé la suppression effective des deux profils, sans modification du destructeur de Wry.

## Limites restantes et différences explicites

- La plateforme exécutée est macOS 26.6.2 ARM64. macOS 14 est le minimum imposé pour l’API de profils, mais n’a pas été testé physiquement. Intel, Windows et Linux n’ont pas été exécutés ; le lanceur des deux derniers reste désactivé.
- Le scénario vérifie fermeture/réouverture, mise à jour et relecture du catalogue ; il ne constitue pas un test séparé après extinction de macOS ni un scénario automatique de deux processus successifs pour la persistance navigateur.
- Aucun test de panne électrique, saturation réelle du disque, import concurrent modifié par un autre processus natif, ou quota physique de navigateur n’a été réalisé.
- La compatibilité navigateur est testée par Node et le moteur WKWebView. Une campagne sur Safari autonome, Chrome et Firefox, en HTTP et mode privé, reste à réaliser.
- L’accessibilité VoiceOver, le glisser-déposer manuel, les dialogues de fichiers, les changements de moniteur et le plein écran natif n’ont pas fait l’objet d’une campagne manuelle exhaustive. Les contrôles et raccourcis correspondants sont implémentés.
- Les iframes, nouvelles fenêtres et icônes SVG sont volontairement exclus. Les limites supplémentaires sont documentées dans le guide : fichiers de 32 Mio, noms portables, chemins de 32 768 unités UTF-16 maximum et clés UTF-8 valides.
- La compilation release émet un avertissement provenant de Wry (`unused variable: error` dans son délégué de téléchargement). Le code WebDesk passe Clippy avec les avertissements interdits.
- La signature est **ad hoc**, sans certificat Developer ID ni notarisation Apple. La validation Gatekeeper d’une distribution publique n’est pas annoncée.
- Le confinement protège contre les sites importés. Il n’isole pas le stockage d’un processus natif malveillant ayant les droits du même compte macOS.

Les seuls changements dans la copie publiée de Wry sont le contrôle natif du document principal avec gestion des URL absentes, et la déclaration d’un cfg existant dans build.rs. Les licences amont sont conservées.

## Correction de l’inspecteur et du menu latéral

Un scénario graphique supplémentaire ouvre réellement l’inspecteur du bloc-notes, vérifie que sa WebView appartient à une fenêtre différente de WebDesk, et interroge le DOM de l’interface pour vérifier que le menu latéral est visible. Résultat : `INSPECTOR_SIDEBAR: PASS`. Le scénario ferme ensuite l’inspecteur et poursuit les contrôles de mise à jour, d’isolation et de suppression.

L’inspecteur est maintenu détaché via le SPI WebKit utilisé par Wry pour l’inspection. La présence d’un inspecteur empêche le masquage du menu, sans modifier la préférence persistante. Les changements de disposition ne reprennent plus automatiquement le focus à l’inspecteur ou au menu.

## Menu contextuel dans la barre latérale

Le scénario graphique ouvre le menu par un événement de clic droit à des coordonnées précises avec une application active. Il vérifie sa position verticale, son confinement horizontal aux 260 pixels de la barre latérale, sa visibilité via le hit-test des boutons, son maintien lors de la sortie du pointeur et d’un rendu de la bibliothèque, son repositionnement près du bas de la fenêtre, puis son ouverture par Maj+F10. Résultat : `CONTEXT_MENU: PASS`.
