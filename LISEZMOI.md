# Dessin gestuel : peindre avec les deux mains

**Binôme :** Nathan Dumont et Paul Antoine.

## Lancer l'application

Il faut Chrome ou Edge, une webcam et une connexion internet (MediaPipe et son modèle sont téléchargés au démarrage). La détection se fait dans le navigateur : les images de la caméra ne quittent pas la machine.

1. Dans le dossier du projet, lancer un serveur local (ex : via Xampp/Wamp/IntelliJ)
2. Ouvrir <http://localhost:63342/DUMONT_Nathan-ANTOINE_Paul-DessinGestuel/index.html.
3. Cliquer sur **Démarrer** et autoriser l'accès à la webcam.

Le bouton **effacer** vide la toile. Les cases **Voir la caméra** et **Voir les points** masquent la vidéo ou le squelette des mains.

## Gestes reconnus

| Geste | Effet |
|---|---|
| Pincement (pouce contre index) | pose le pinceau : la main peint |
| Relâchement | lève le pinceau |
| Un poing fermé, tenu 1 s | couleur suivante pour cette main |
| Deux poings fermés, tenus 1 s | efface le dessin |
| Main qui sort du champ | le trait s'arrête (il reprend si elle revient en moins de 500 ms en pinçant) |

La main gauche commence en rouge, la droite en bleu. Les couleurs défilent dans l'ordre : rouge, bleu, jaune, violet, vert, orange, rose. Un anneau autour du curseur montre la progression du poing. Le curseur est plein quand le pinceau est posé, vide sinon.

## Choix principaux

### Seuils du pincement
- L'écart pouce-index est divisé par la taille de la main (poignet à base du majeur), pour fonctionner à différentes distances de la caméra.
- Le pincement commence sous **0,35** et se termine au-dessus de **0,50** (hystérésis).
- Un geste est confirmé après **3 images** identiques, mais il en faut **6** pour quitter un pincement, afin d'éviter les trous dans les traits.
- L'index doit être assez éloigné du poignet, pour qu'un poing ne soit pas pris pour un pincement.

### Lissage et trait
- Le point qui trace est le milieu entre le bout du pouce et le bout de l'index.
- Lissage exponentiel avec **alpha = 0,5** : à chaque image, le curseur parcourt la moitié de la distance vers la main.
- Au-delà d'un saut de **300 pixels**, le curseur repart de la nouvelle position au lieu de tracer jusqu'à elle.
- Les points successifs sont reliés par des segments à bouts ronds. L'épaisseur suit la taille apparente de la main : plus elle est proche, plus le trait est épais.

### Identification des deux mains
- Chaque main est suivie par sa **position**, en prolongeant son mouvement pour prévoir la suivante.
- L'étiquette Left/Right de MediaPipe est moyennée sur plusieurs images pour décider du côté, qui ne change jamais pendant un pincement.
- Une main perdue moins de **500 ms** garde son état. Deux détections superposées sont comptées comme une seule main.

### Stabilité et bords de l'écran
- Les seuils de confiance de MediaPipe sont abaissés (**0,4** pour la détection, **0,3** pour la présence et le suivi).
- L'image est agrandie de **1,25** et le curseur est retenu dans l'écran, pour peindre jusqu'aux bords sans amener la main au bord du champ de la caméra.