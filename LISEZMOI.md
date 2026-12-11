# Dessiner avec les deux mains

**Binôme :** Nathan Dumont et Paul Antoine.

## Lancer l'application

Dans le dossier du projet, lancer un serveur local.

Ouvrir ensuite <http://localhost:8000>, cliquer sur **Démarrer** et autoriser l'accès à la webcam. Le bouton **Clear** efface le dessin.

## Gestes reconnus

- **Pincement** (pouce et index rapprochés) : dessiner un trait en déplaçant la main ; relâcher pour arrêter.
- **Poing fermé** maintenu une seconde : passer à la couleur suivante pour cette main.
- **Deux poings fermés** maintenus une seconde : effacer le dessin.
- **Main ouverte** : ne fait rien de particulier.
- Les autres configurations sont classées **autre**.

## Choix principaux

- L'écart pouce-index est rapporté à la taille de la main. Le pincement commence sous `0,35` et se termine au-dessus de `0,50` : cette hystérésis évite les changements brusques près du seuil.
- La distance entre la main et la caméra définit la taille du trait.
- Un geste est confirmé après **3 images consécutives** identiques. Le curseur est lissé avec `alpha = 0,5` : il suit rapidement la main tout en atténuant les tremblements.
- Les mains sont identifiées par l'étiquette MediaPipe **Left/Right**. Chacune garde son propre état et sa couleur (rouge à gauche, bleu à droite au départ), quel que soit l'ordre des détections ; si l'une disparaît, l'autre ne prend pas sa place.
