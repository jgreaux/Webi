# Bit Studio

Petit composeur audio 8 bits pour WebDesk. Six pistes, une grille de notes et des fichiers WAV, sans service externe ni dépendance JavaScript à installer. Le projet démarre vide, sans mélodie ou morceau préchargé.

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
- Choisissez l'onglet **Square**, **Pulse** (largeur 25 %), **Triangle**, **Saw**, **Sine** ou **Noise** pour éditer chacune des six pistes, avec un volume indépendant. La hauteur des notes de Noise règle la vitesse du bruit. Les six cases à cocher de pistes actives (`#enabled-0` à `#enabled-5`) choisissent les pistes audibles indépendamment de l'onglet en cours d'édition. Désactiver une piste conserve toutes ses notes, mais la rend muette en lecture, dans le WAV exporté et lors de la préécoute.
- La grille couvre **Do4 à Do6**, soit deux octaves chromatiques avec le Do final. Saisissez la longueur entière dans le champ **Longueur** (`#steps`), de **1** à `maxSteps(bpm) = floor(60 × bpm / 15)`. Aucun multiple de 16 n'est imposé. Un pas est une double croche, soit un quart de temps, et 16 pas correspondent à une mesure 4/4. Réglez le tempo entre **40 et 240 BPM**. La limite de 60 secondes autorise par exemple 480 pas à 120 BPM ou 960 à 240 BPM. Une longueur ou un ralentissement dépassant cette limite est refusé sans modifier les notes.
- Les notes identiques consécutives d'une même piste forment une seule note tenue, sans redémarrer la phase ni l'enveloppe entre les cases. Laissez un pas vide pour séparer deux attaques.
- La règle et le curseur affichent les **numéros absolus des pas**, à partir de 1, sans numérotation par mesure. Cliquez sur un numéro de la règle pour placer le **départ de lecture**, y compris pendant la lecture. Le départ reste sélectionné après l'arrêt. **Revenir au début** le replace au premier pas. En mode Boucle, la partie entre ce départ et la fin est répétée. La règle est également accessible au clavier avec Tab puis Entrée ou Espace.
- **Écouter**, **Arrêter** et **Boucle** contrôlent la lecture. Changer les pistes actives pendant la lecture relance le rendu au pas courant tout en conservant le point de départ de la boucle. Les autres modifications de la composition arrêtent la lecture, pour ne pas laisser jouer un ancien rendu.
- Flèches dans la grille pour déplacer le focus, Entrée ou Espace pour poser/effacer une note. Échap arrête le son. Ctrl/Cmd+S enregistre.

Poser une note permet de préécouter l'instrument uniquement si sa piste est active. **Écouter** lance la séquence depuis le départ choisi, avec exactement les échantillons PCM 8 bits du fichier WAV exporté, à 22 050 Hz. Le curseur ne tronque pas les exports. Les enveloppes courtes atténuent les clics aux extrémités des notes tenues. Un mélange trop fort est réduit avant quantification pour éviter la saturation.

## Importer et exporter

**Importer** accepte deux formats :

- **WAV PCM non signé 8 bits**, mono ou stéréo, limité à 60 secondes. Les fichiers stéréo sont mélangés en mono et rééchantillonnés à 22 050 Hz. Les WAV 16/24/32 bits, le MP3, l'OGG et les conteneurs incorrects sont refusés avec un message. L'audio importé apparaît séparément avec sa forme d'onde. Il se joue depuis le début et peut accompagner de nouvelles notes. **Il n'est pas transcrit en notes.**
- **Projet JSON Bit Studio v2**, qui restaure les notes, le tempo, les volumes, l'état `enabled` de chaque piste et l'audio importé éventuel. Les anciens projets **v1** sont migrés automatiquement : les pistes carré et triangle sont préservées, les quatre nouvelles pistes sont vides. Pour les anciens projets v1 ou v2 sans état `enabled`, les pistes sont activées par défaut. Les valeurs et les tailles sont contrôlées avant de remplacer la composition courante.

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

Les tests unitaires couvrent le modèle, les deux octaves, la migration v1, la continuité de phase et d'enveloppe des six instruments, la synthèse déterministe, le WAV (en-têtes, padding, tailles et blocs inconnus), les limites de durée, le mélange stéréo et le rééchantillonnage, les sauvegardes concurrentes, les erreurs de stockage et l'intégrité des exports base64. Les longueurs non multiples de 16, les bornes selon le tempo, la migration des projets sans `enabled`, la conservation des notes muettes et leur exclusion du rendu sont également testées.

Les scénarios d'interface sous Chromium utilisent un contexte isolé : édition sur six instruments, sélection des pistes audibles et sa persistance, longueurs libres en pas, confirmations de suppression, changement des pistes en lecture sans retour au début, clavier et deux octaves, curseur à l'arrêt et en lecture, boucle depuis le curseur, lecture/arrêt, stockage IndexedDB officiel, téléchargements WAV et JSON, réimports, rejet d'un WAV incorrect, restauration au rechargement et affichage mobile. Le scénario reproductible est `tests/ui.spec.mjs`. Il est séparé de `npm test`, Playwright n'étant pas une dépendance de la démo.

Pour le rejouer, installer Playwright et Chromium dans un environnement de développement séparé, démarrer le serveur HTTP ci-dessus, puis lancer :

```sh
# Playwright doit être disponible pour Node, ou préciser son module ESM installé ailleurs :
BITSTUDIO_PLAYWRIGHT_MODULE=/chemin/vers/node_modules/playwright/index.mjs \
  npm run test:browser
```

`BITSTUDIO_URL` permet de changer l'URL locale et `BITSTUDIO_TEST_ARTIFACTS` le répertoire des captures, journaux et fichiers de test (par défaut `test-results/bitstudio` à la racine du dépôt, hors du dossier importable). Ce test utilise un profil neuf et ne lit pas la composition d'un utilisateur. L'audio Web Audio fonctionne dans ce navigateur de test, mais cela ne remplace pas une écoute humaine sur le matériel audio. Les dialogues de sauvegarde natifs nécessitent une vérification séparée.

Sous Linux/WebKitGTK, un test natif séparé charge cette démo via le protocole WebDesk, attend ses 800 cases initiales, enregistre une note avec le pont natif, puis exporte un WAV. Il compare le fichier téléchargé à la copie privée et vérifie le nom `sans-titre.wav`. Le test remplace le choix de destination par un dossier temporaire : il valide le moteur de téléchargement, pas une interaction humaine avec le dialogue. Un autre test vérifie le téléchargement après réutilisation d'un profil et le refus de transformer un Blob HTML en document. Ces deux tests graphiques sont ignorés par défaut et se lancent séparément dans une session GTK. Ils n'ont pas été réexécutés pour cette évolution du séquenceur.

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `index.html`, `style.css`, `app.js` | Interface, séquenceur, transport, imports et exports. |
| `engine.js` | Modèle validé, synthèse et codec WAV PCM 8 bits. |
| `store.js` | Persistance et exports avec `webdesk.fs`. |
| `webdesk-local.js` | Adaptateur officiel WebDesk inchangé. |
| `manifest.webmanifest`, `icon.png` | Métadonnées d'import WebDesk. |
| `tests/` | Tests du moteur, du codec et du stockage. |
