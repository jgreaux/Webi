# Guide & API JavaScript


WebDesk exécute des sites statiques déjà compilés. Le cœur Rust gère les permissions, les fichiers et SQLite. Le HTML et JavaScript de l’interface ne gèrent aucun accès disque direct.


## Importer une application

```javascript
mon-application/
  index.html          ← obligatoire à la racine
  app.js
  style.css
  manifest.webmanifest
  icon.png
```


Choisissez le dossier via « Importer une application ». Il est copié ; le dossier original reste intact. Les liens symboliques et fichiers spéciaux sont refusés. Nom : manifeste local, titre HTML, puis dossier. Les icônes raster locales sont recherchées dans apple-touch-icon, icon, manifeste et favicon.ico. Une lettre sert d’icône par défaut.


## Fichiers — version 2

```javascript
window.webdesk.version === 2
await webdesk.fs.readFile(path, encoding = "utf8")
await webdesk.fs.writeFile(path, content, encoding = "utf8")
await webdesk.fs.readDirectory(path = "")
await webdesk.fs.mkdir(path)
await webdesk.fs.exists(path)
await webdesk.fs.remove(path)
```


Les mêmes méthodes existent sous `webdesk.source`. `fs` cible les fichiers privés, `source` la révision importée. Les encodages sont « utf8 » et « base64 ». readFile retourne une chaîne ; readDirectory retourne les entrées triées `{ name, isDirectory }` ; exists retourne un booléen. writeFile, mkdir et remove retournent null. Les écritures sont atomiques, les parents sont créés automatiquement. remove est récursif.

Les chemins sont relatifs, avec « / ». Les chemins absolus, « .. », NUL, liens symboliques et noms incompatibles Windows sont interdits. La racine ne peut pas être supprimée. SQLite et le catalogue sont hors de ces espaces. Maximum : 32 Mio par fichier.


```javascript
try {
  await webdesk.fs.writeFile("notes.txt", "Bonjour !");
  const notes = await webdesk.fs.readFile("notes.txt");
  console.log(notes);
} catch (error) {
  console.error("Enregistrement impossible :", error.message);
}
```



## Documents SQLite

```javascript
await webdesk.db.set(collection, id, payload) // id
await webdesk.db.get(collection, id)          // objet ou null
await webdesk.db.del(collection, id)          // booléen
await webdesk.db.list()                       // noms des collections
await webdesk.db.list(collection, { limit: 100, offset: 0 })
// [{ id, payload }], trié par id
```


set remplace entièrement le document. Collections et ids : chaînes non blanches, sans NUL, au plus 512 octets UTF-8. Payload : objet JSON à la racine, au plus 1 Mio après JSON.stringify (toJSON, omission des valeurs undefined, erreurs sur cycles/BigInt suivent JavaScript). Tableaux et scalaires à la racine sont interdits. limit : entier de 1 à 1000 ; offset : entier sûr positif ou nul. Réponse maximale : 8 Mio. Les tris suivent l’ordre binaire UTF-8 de SQLite.

Les collections sont implicites ; une collection vide disparaît de list(). Seul list() sans argument liste les collections : list(undefined), list(null) et list("") sont invalides. Le fichier documents.sqlite est créé au premier appel valide, jamais à l’import. Les accès s’exécutent sur un thread de stockage, avec requêtes paramétrées et écritures atomiques.


```javascript
try {
  await webdesk.db.set("carnet", "alice", { nom: "Alice", actif: true });
  const alice = await webdesk.db.get("carnet", "alice");
  const page = await webdesk.db.list("carnet", { limit: 20, offset: 0 });
  console.log(alice, page, await webdesk.db.list());
} catch (error) {
  console.error(error.message);
}
```



## Persistance et isolation

Une seule instance par application. Changer de sélection conserve les WebViews ouvertes. L’UUID, les fichiers privés, SQLite et le stockage navigateur survivent aux fermetures, redémarrages et mises à jour. Une mise à jour remplace les sources (y compris vos modifications via source), après préparation de la nouvelle révision. Les données privées restent intactes. Les navigations distantes, les fenêtres secondaires et les iframes sont bloquées. Les scripts peuvent effectuer des requêtes réseau selon CORS : la politique de navigation ne coupe pas leur réseau.

Le pont est injecté avant les scripts, dans le document principal autorisé. Rust déduit les droits de la WebView émettrice, vérifie l’origine et l’état ouvert ; le délégué natif refuse les iframes. Chaque application utilise un WKWebsiteDataStore persistant distinct (macOS 14+). Les applications importées sont du code auquel vous accordez l’accès à leurs propres données ; aucune commande shell n’est exposée.

Le menu contextuel (clic droit ou Maj+F10) propose ouvrir, fermer, recharger, mettre à jour, monter, descendre, inspecteur et supprimer. Le glisser-déposer réordonne la liste. La suppression exige une confirmation et attend le thread de stockage avant de nettoyer les fichiers et le profil navigateur. Un nettoyage interrompu reprend au lancement suivant.


## Navigateur autonome

Exportez le script avec le bouton ci-dessus puis placez-le à côté de index.html. Chargez-le avant vos scripts, sans async ni defer :

```javascript
<script src="./webdesk-local.js"></script>
<script src="./app.js"></script>
```


Identité par défaut : origine + dossier du script. Un attribut `data-webdesk-app="mon-projet"` fixe l’identité à cette origine. fs et source sont deux espaces virtuels IndexedDB distincts ; les documents sont aussi dans IndexedDB. localStorage conserve les métadonnées du projet. Les écritures ne se résolvent qu’après validation de la transaction ; les erreurs de quota/stockage sont remontées, sans repli mémoire.

source.readFile récupère par HTTP un fichier absent du cache et le conserve dans IndexedDB. source.readDirectory ne connaît que les fichiers déjà lus ou créés et leurs dossiers parents. Les modifications sont virtuelles : elles ne changent ni les fichiers du serveur, ni les ressources chargées directement par les balises HTML. Le cache source n’est pas resynchronisé automatiquement avec le serveur.

Le navigateur impose des quotas et peut effacer ses données, notamment en mode privé. Changer d’origine change de stockage ; aucune synchronisation n’existe avec le mode natif. file:// est refusé : utilisez un serveur HTTP local. Si WebDesk a injecté son API, le script autonome la conserve.


## Inspecteur et limites

L’inspecteur s’ouvre dans une fenêtre séparée. Le menu latéral reste visible tant qu’un inspecteur est ouvert, sans modifier la préférence « Garder le menu ouvert ». Cmd+B permet aussi de rejoindre la bibliothèque. L’inspecteur WKWebView est activé en compilation de développement et de distribution. Certaines politiques système peuvent en limiter l’accès. macOS est la plateforme livrée ; le cœur Rust est indépendant, mais les adaptateurs Windows/Linux doivent être validés avant d’activer leur lanceur. Les iframes et icônes SVG sont volontairement exclues de cette version pour réduire la surface d’exposition.
