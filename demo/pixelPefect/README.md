# Pixel Atelier

Éditeur de pixel art en français, sans dépendance de compilation.

## Démarrer

`npm run dev` puis ouvrir http://localhost:5173.

- Sprites 64 × 64 : crayon, gomme, remplissage, pipette, ligne, rectangle et taille du pinceau.
- Calques : visibilité, opacité, ordre, duplication et suppression. Double-cliquer pour renommer les calques.
- Animation : cocher les sprites à inclure depuis l’onglet Animation ; duplication depuis l’onglet Animation, aperçu et vitesse de 1 à 30 FPS, pelure d’oignon.
- Maps : empiler les sprites sur une grille de 8 × 6 cases, dans l’ordre d’ajout (dernier ajouté au-dessus). Un seul ajout par case et par geste ; recliquer permet de superposer à nouveau le même sprite. L’outil « Vider une case » ou la gomme retire toute la pile. Annulation, sauvegarde et export PNG conservent l’ordre. Les anciens projets restent compatibles.
- Suppression du sprite actif avec annulation ; les références dans les maps et animations sont mises à jour.
- Export PNG transparent : sprite, sprite sheet à colonnes configurables (tous les sprites ou sélection d’animation), map.
- Sauvegarde locale automatique et import/export JSON avec tous les calques.
- Annuler/rétablir jusqu’à 50 opérations.

Les données restent dans le navigateur utilisé. Exportez régulièrement le projet JSON pour les conserver ailleurs. L’export d’animation se fait en sprite sheet ; pas d’export GIF.

## Dessiner au doigt

| Geste sur la toile | Résultat |
| --- | --- |
| Toucher ou glisser avec un doigt | Poser un pixel ou tracer. La **Loupe** montre les 9 × 9 pixels autour de la cible et encadre le pixel visé. Le bouton Loupe permet de la désactiver. |
| Maintenir le doigt immobile environ une demi-seconde | Prélever la couleur visible sans changer d’outil ni tracer. Un pixel transparent conserve la couleur active. |
| Pincer ou écarter deux doigts | Zoomer autour du point situé entre les doigts. **Ajuster** recentre la toile et réinitialise le zoom. |
| Glisser avec deux doigts | Déplacer la vue sans modifier le dessin. À la souris : Alt + glisser ou glisser avec le bouton du milieu. |
| Toucher brièvement à deux ou trois doigts | Deux doigts annulent, trois rétablissent, comme les flèches ↶ et ↷. La vue reste en place. |

Le deuxième doigt abandonne le trait en cours. Relevez tous les doigts avant de recommencer à dessiner. Le zoom, le déplacement et l’historique fonctionnent aussi sur les maps. Pour faire défiler la page, commencez le geste hors de la zone de dessin.

Le bouton **Plein écran** en haut à droite de la toile masque les panneaux secondaires. Touchez-le à nouveau pour revenir. Si le navigateur ou Webdesk bloque le plein écran natif, l’éditeur occupe tout l’espace disponible dans sa fenêtre.

## Symétrie et sélection

- **Miroir ↔** reproduit le dessin de gauche à droite et **Miroir ↕** de haut en bas. Combinez les deux pour dessiner dans les quatre quadrants. Crayon, gomme, ligne, rectangle et remplissage suivent les axes indiqués. Un seul geste annule toutes les marques du trait.
- **Sélection** (`M`) : glissez pour encadrer une zone du calque actif. Glissez depuis l’intérieur pour la déplacer, depuis l’extérieur pour en choisir une autre. **Terminer** revient à l’outil précédent.
- **Copier**, puis **Coller** : touchez la destination ou faites glisser l’aperçu. **Valider** (Entrée) applique la copie, **Annuler** (Échap) l’abandonne. Les pixels transparents n’effacent pas la destination. Les raccourcis Ctrl/Cmd + C et Ctrl/Cmd + V fonctionnent aussi.
- La copie peut être réutilisée sur un autre calque ou sprite du même projet. Le presse-papiers est interne et temporaire. Les guides, la loupe, le cadre et les collages non validés ne sont pas enregistrés ni exportés.

## Import d’image

Le bouton « Image » ouvre une image locale PNG, JPEG, WebP, GIF ou BMP (première image pour un GIF). L’aperçu propose 2, 4, 8 ou 16 couleurs, avec 8 par défaut. Chaque case de la matrice 64 × 64 calcule la moyenne des pixels source, pondérée par leur surface et leur transparence. Une palette réduite est ensuite calculée par découpage médian pondéré. Les proportions sont conservées par centrage et marges transparentes ; une couverture alpha de 50 % ou plus produit un pixel opaque. La validation ajoute un nouveau sprite éditable, sans remplacer les précédents. Limites : 20 Mo et 16 millions de pixels. Tout est traité localement.

Validation : `npm test` et `npm run check`.

## Bibliothèque de projets et Webdesk

- « Projets » : créer, ouvrir, dupliquer, renommer et supprimer des projets indépendants.
- « Enregistrer » écrit le projet courant ; après une modification, l’enregistrement automatique intervient après 700 ms d’inactivité. Le passage à un autre projet enregistre d’abord le précédent. Un échec bloque le changement et laisse le brouillon disponible.
- Tous les sprites, calques, piles de map et choix d’animation sont conservés. L’historique d’annulation est réinitialisé à l’ouverture d’un autre projet.
- Avec `webdesk.fs`, les fichiers JSON sont stockés dans `pixelatelier/projects/p-<identifiant>.pixel.json`. Le nom visible est dans le document : le renommer n’altère pas son identité. La bibliothèque utilise `readDirectory` pour les découvrir, `readFile` pour les lire, `writeFile` pour les enregistrer, `exists`/`mkdir` pour préparer le dossier et `remove` pour supprimer uniquement le projet choisi.
- `readDirectory` peut renvoyer un tableau de noms ou d’objets `{name}` / `{path}`, éventuellement dans `{entries: [...]}`.
- Sans `webdesk.fs`, une bibliothèque distincte utilise le stockage du navigateur ; l’interface indique ce mode. Un brouillon de récupération conserve l’identité et le contenu du projet courant.
- Les exports restent accessibles via « Exporter » : projet JSON complet et PNG (sprite, sprite sheet, animation ou map). « JSON » importe un fichier dans un nouveau projet.

Les tests Webdesk utilisent une simulation de l’API fournie ; une vérification dans l’environnement Webdesk réel reste nécessaire.

## Dupliquer un sprite et copier un calque

- **Sprite entier** : sélectionnez sa carte dans **Sprites**, puis touchez **Dupliquer**. La copie est sélectionnée en fin de liste. Elle conserve tous les calques dans l’ordre, même ceux qui sont masqués. Les maps et l’animation restent inchangées. Pour créer une nouvelle image animée, utilisez **Dupliquer l’image** dans l’onglet **Animation**.
- **Un seul calque** : dans **Calques**, sélectionnez le calque source et touchez **Copier**. Choisissez le sprite de destination, sélectionnez le calque au-dessus duquel insérer la copie, puis touchez **Coller**. Le nouveau calque conserve le nom, les pixels, l’opacité et la visibilité de l’original. Aucun calque existant n’est remplacé.
- Les copies sont indépendantes. Vous pouvez coller plusieurs fois, y compris dans d’autres sprites du même projet. Le presse-papiers des calques est distinct de celui de la sélection de pixels et se vide au changement de projet ou au rechargement. **↶** et **↷** annulent et rétablissent chaque duplication ou collage.

## Réorganiser les sprites

Glisser la poignée ⠿ d’un sprite avant ou après une autre carte. Les boutons ← et → déplacent le sprite actif d’une position et sont utilisables au clavier et sur écran tactile. L’ordre obtenu est enregistré dans le projet et utilisé pour la lecture des animations et l’export des sprite sheets. Les sélections d’animation et les références des maps sont mises à jour, sans changer l’ordre des sprites empilés dans les cases. Ctrl Z annule le déplacement.

Pour renommer un sprite : sélectionner sa carte, cliquer sur « Renommer », saisir le nom puis valider avec « Enregistrer » ou Entrée. Le double-clic sur la carte ouvre aussi cette fenêtre. Les noms vides sont refusés, la limite est de 60 caractères et Ctrl Z annule le changement. Le nom est sauvegardé avec le projet et inclus dans l’export JSON.

Après suppression d’un sprite, Ctrl Z (Cmd Z sur Mac) restaure le sprite à sa position d’origine, ses calques, ses occurrences dans la map et sa sélection d’animation. Le sprite restauré est sélectionné et le projet est de nouveau sauvegardé automatiquement. Ctrl Maj Z / Cmd Maj Z rétablit la suppression. L’historique reste limité au projet ouvert et à la session courante.
