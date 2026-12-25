# Bit Studio

Petit composeur audio 8 bits pour WebDesk. Deux pistes, une grille de notes et des fichiers WAV, sans service externe ni dépendance JavaScript à installer. Le projet démarre vide, sans mélodie ou morceau préchargé.

## Ouvrir

Dans WebDesk, choisissez **Importer une application** et sélectionnez ce dossier `demo/bitstudio`, directement. Le fichier `index.html` est à sa racine, aucune compilation web n'est nécessaire.

Pour l'utiliser dans un navigateur, servez ce dossier en HTTP :

```sh
python3 -m http.server 8848 --bind 127.0.0.1 --directory demo/bitstudio
# Ouvrir http://127.0.0.1:8848
```

Ne pas ouvrir avec `file://`, refusé par l'adaptateur officiel de stockage WebDesk.

## Composer

- Cliquez dans la grille pour poser une note. Cliquez à nouveau pour l'effacer. Une piste joue une note au maximum par pas.
- Choisissez **Carré** ou **Triangle** pour modifier chacune des deux pistes, jouées ensemble.
- La grille couvre **Do4 à Do5**, avec **16, 32 ou 64 pas**. Un pas est une double croche, soit un quart de temps. Réglez le tempo entre **40 et 240 BPM**.
- **Écouter**, **Arrêter** et **Boucle** contrôlent la lecture. Modifier la composition arrête la lecture, pour ne pas laisser jouer un ancien rendu.
- Flèches dans la grille pour déplacer le focus, Entrée ou Espace pour poser/effacer une note. Échap arrête le son. Ctrl/Cmd+S enregistre.

Aucun son n'est lancé avant une action sur **Écouter**. La lecture utilise exactement les échantillons PCM 8 bits du fichier WAV exporté, avec un taux d'échantillonnage de 22 050 Hz. Les enveloppes courtes atténuent les clics. Un mélange trop fort est réduit avant quantification pour éviter la saturation.

## Importer et exporter

**Importer** accepte deux formats :

- **WAV PCM non signé 8 bits**, mono ou stéréo, limité à 60 secondes. Les fichiers stéréo sont mélangés en mono et rééchantillonnés à 22 050 Hz. Les WAV 16/24/32 bits, le MP3, l'OGG et les conteneurs incorrects sont refusés avec un message. L'audio importé apparaît séparément avec sa forme d'onde. Il se joue depuis le début et peut accompagner de nouvelles notes. **Il n'est pas transcrit en notes.**
- **Projet JSON Bit Studio v1**, qui restaure les notes, le tempo, les volumes et l'audio importé éventuel. Les valeurs et les tailles sont contrôlées avant de remplacer la composition courante.

L'import et **Nouveau** demandent confirmation avant de remplacer une composition non vide. Raccourcir la grille demande confirmation si cela supprime des notes.

**Exporter WAV 8 bits** crée un vrai fichier **RIFF/WAVE, PCM 8 bits, mono, 22 050 Hz**. La durée est celle de la grille ou de l'audio importé, la plus longue des deux, au maximum 60 secondes. L'export d'une composition vide est désactivé.

**Exporter le projet** crée un fichier JSON éditable dans Bit Studio. Un WAV ne conserve pas les notes et ne remplace donc pas cette sauvegarde du projet.

Chaque export écrit d'abord une copie dans l'espace privé WebDesk `exports/`, puis demande la sauvegarde externe au moteur web. Le navigateur utilise son téléchargement habituel. Le lanceur natif compatible ouvre un dialogue de sauvegarde pour les Blob locaux. Annuler ce dialogue n'efface pas la copie privée. Le statut distingue cette copie réussie de la demande de téléchargement, sans prétendre qu'un fichier externe a été écrit.

## Respect des API WebDesk

Le fichier `webdesk-local.js` est une copie inchangée de `assets/webdesk-local.js`, chargé avant l'application. Il conserve l'API native injectée par WebDesk et fournit le transport navigateur officiel en HTTP.

Le stockage passe uniquement par l'API **v2** :

```js
await webdesk.fs.exists('composition.json');
await webdesk.fs.readFile('composition.json', 'utf8');
await webdesk.fs.writeFile('composition.json', json, 'utf8');
await webdesk.fs.writeFile('exports/ma-composition.wav', audioBase64, 'base64');
```

- `composition.json` contient la composition active, y compris l'audio importé encodé en base64.
- Sauvegarde automatique 450 ms après modification, avec un bouton **Enregistrer** explicite.
- Les écritures sont sérialisées et capturent un instantané dès la demande. Un échec est affiché et ne bloque pas les écritures suivantes. Aucun repli mémoire ou `localStorage` ne masque une erreur de l'API.
- Ni les fichiers source ni le dossier initial importé ne servent de stockage. Les données privées sont conservées lors d'une mise à jour de la même application WebDesk.
- Dans le navigateur, l'adaptateur officiel conserve ces mêmes espaces virtuels dans IndexedDB. Il n'y a pas de synchronisation avec les données natives.
- Un fichier de composition illisible ou corrompu n'est jamais remplacé silencieusement au démarrage.

L'import utilisateur passe par un sélecteur de fichiers HTML. L'audio est synthétisé avec du JavaScript local, puis joué avec Web Audio. Aucune API WebDesk inexistante, aucun accès arbitraire au disque, aucune requête réseau musicale.

## Tests

Depuis ce dossier, avec Node.js 22 ou ultérieur :

```sh
npm run check
npm test
```

Ou depuis la racine du dépôt avec l'environnement Fedora fourni :

```sh
podman run --rm --userns=keep-id --security-opt label=disable \
  -e npm_config_cache=/tmp/bitstudio-npm \
  -v "$PWD:/workspace:rw" -w /workspace/demo/bitstudio \
  localhost/webi-fedora:45 sh -c 'npm run check && npm test'
```

Les **31 tests unitaires** ont été exécutés avec succès sous Node.js 22.23.4. Ils couvrent le modèle, la synthèse déterministe, le WAV (en-têtes, padding, tailles et blocs inconnus), les limites de durée, le mélange stéréo et le rééchantillonnage, les sauvegardes concurrentes, les erreurs de stockage et l'intégrité des exports base64.

Les **13 scénarios d'interface** passent aussi sous Chromium dans un contexte isolé : édition, clavier, lecture/boucle/arrêt, stockage IndexedDB officiel, téléchargements WAV et JSON, réimports, rejet d'un WAV incorrect, restauration au rechargement et affichage mobile. Le scénario reproductible est `tests/ui.spec.mjs`. Il est séparé de `npm test`, Playwright n'étant pas une dépendance de la démo.

Pour le rejouer, installer Playwright et Chromium dans un environnement de développement séparé, démarrer le serveur HTTP ci-dessus, puis lancer :

```sh
# Playwright doit être disponible pour Node, ou préciser son module ESM installé ailleurs :
BITSTUDIO_PLAYWRIGHT_MODULE=/chemin/vers/node_modules/playwright/index.mjs \
  npm run test:browser
```

`BITSTUDIO_URL` permet de changer l'URL locale et `BITSTUDIO_TEST_ARTIFACTS` le répertoire des captures, journaux et fichiers de test (par défaut `test-results/bitstudio` à la racine du dépôt, hors du dossier importable). Ce test utilise un profil neuf et ne lit pas la composition d'un utilisateur. L'audio Web Audio fonctionne dans ce navigateur de test, mais cela ne remplace pas une écoute humaine sur le matériel audio. Les dialogues de sauvegarde natifs nécessitent une vérification séparée.

Sous Linux/WebKitGTK, un test natif séparé charge réellement cette démo via le protocole WebDesk, vérifie ses 416 cases initiales, enregistre une note avec le pont natif, puis exporte un WAV. Le fichier téléchargé est identique à la copie privée et garde le nom `sans-titre.wav`. Le test remplace le choix de destination par un dossier temporaire : il valide le moteur de téléchargement, pas une interaction humaine avec le dialogue. Un autre test vérifie le téléchargement après réutilisation d'un profil et le refus de transformer un Blob HTML en document. Ces deux tests graphiques sont ignorés par défaut et se lancent séparément dans une session GTK.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.html`, `style.css`, `app.js` | Interface, séquenceur, transport, imports et exports. |
| `engine.js` | Modèle validé, synthèse et codec WAV PCM 8 bits. |
| `store.js` | Persistance et exports avec `webdesk.fs`. |
| `webdesk-local.js` | Adaptateur officiel WebDesk inchangé. |
| `manifest.webmanifest`, `icon.png` | Métadonnées d'import WebDesk. |
| `tests/` | Tests du moteur, du codec et du stockage. |
