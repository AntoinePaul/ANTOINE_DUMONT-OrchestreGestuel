// TD 4bis : trier des formes avec la main
// À compléter en suivant les étapes de l'énoncé.
//
// Éléments de la page : demarrer, voirCamera, voirPoints, etat, video, calque,
//                       ips, duree, ecart, doigts, geste, score, message

import {creerDetecteurSimule, demarrerCameraSimulee, SIMULATION} from './simulation.js';
import {
    FilesetResolver,
    HandLandmarker
} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs';

const video = document.getElementById('video');
const calque = document.getElementById('mains');
const calque2 = document.getElementById('dessin')
const ctx = calque.getContext('2d');
const ctx2 = calque2.getContext('2d');
const W = calque.width, H = calque.height;          // 1280 x 720
const etat = document.getElementById('etat');

// Étape 1 : la caméra
let aspect = 16 / 9;   // rapport largeur / hauteur de l'image de la caméra

async function demarrerCamera() {
    if (SIMULATION) {
        await demarrerCameraSimulee(video);
    } else {
        video.srcObject = await navigator.mediaDevices.getUserMedia({
            video: { width: 1280, height: 720 },   // résolution souhaitée
            audio: false,
        });
        await video.play();
    }
    return video.videoWidth / video.videoHeight;
}

const boutonDemarrer = document.getElementById('demarrer');
boutonDemarrer.addEventListener('click', async () => {
    boutonDemarrer.disabled = true;
    try {
        etat.textContent = 'Chargement du modèle…';
        detecteur = await chargerModele();
        aspect = await demarrerCamera();
        console.log('aspect =', aspect);
        // melanger();
        etat.textContent = 'Caméra active.';
        video.requestVideoFrameCallback(boucle);   // lance la boucle de détection
    } catch (err) {
        console.error(err);
        etat.textContent = err.message;
        boutonDemarrer.disabled = false;
    }
});

const voirCamera = document.getElementById('voirCamera');
voirCamera.addEventListener('change', () => {
    video.hidden = !voirCamera.checked;
});

// Étape 2 : le modèle MediaPipe

let detecteur;

async function chargerModele() {
    if (SIMULATION) return creerDetecteurSimule();

    const moteur = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm');
    return HandLandmarker.createFromOptions(moteur, {
        baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            delegate: 'GPU',      // calcul sur la carte graphique si possible
        },
        runningMode: 'VIDEO',   // suivi d'une image à l'autre
        numHands: 2,            // permet de suivre les deux mains simultanément
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence: 0.3,
        minTrackingConfidence: 0.3,
    });
}

// Étape 3 : la boucle et le dessin de la main

const voirPoints = document.getElementById('voirPoints');
const elDuree = document.getElementById('duree');
const elIps = document.getElementById('ips');

// Chaque main garde son état par côté (Left/Right), indépendamment de l'ordre
// dans lequel MediaPipe renvoie les détections d'une image à l'autre.

let pistes = [];

const DIST_MAX = 0.35;       // déplacement max entre deux images
const OUBLI_MS = 500;        // durée pendant laquelle on se souvient d'une main perdue
const LISSAGE_COTE = 0.15;   // poids d'une nouvelle étiquette

const centreMain = (p) => ({ x: (p[0].x + p[9].x) / 2, y: (p[0].y + p[9].y) / 2 });

function suivreMains(res, maintenant) {
    pistes = pistes.filter((piste) => maintenant - piste.vueA <= OUBLI_MS);

    const detections = [];
    res.landmarks.forEach((points, i) => {
        const etiquette = res.handedness?.[i]?.[0];
        let avis = 0;
        if (etiquette?.categoryName === 'Left') avis = -etiquette.score ?? 1;
        if (etiquette?.categoryName === 'Right') avis = (etiquette.score ?? 1);

        const centre = centreMain(points);
        // deux détections presque au même endroit = un doublon
        if (detections.some((d) => dist(d.centre, centre) < 0.5 * tailleMain(points))) return;
        detections.push({ points, centre, avis });
    });

    let meilleur = { nb: -1, cout: Infinity, choix: [] };
    function essayer(i, choix, nb, cout) {
        if (i === detections.length) {
            if (nb > meilleur.nb || (nb === meilleur.nb && cout < meilleur.cout)) {
                meilleur = { nb, cout, choix };
            }
            return;
        }
        essayer(i + 1, [...choix, null], nb, cout);       // nouvelle main
        for (const piste of pistes) {                     // ou main déjà connue
            if (choix.includes(piste)) continue;
            const d = dist(detections[i].centre, piste.prevu);
            if (d > DIST_MAX) continue;
            const desaccord = 0.03 * Math.abs(detections[i].avis - piste.score);
            essayer(i + 1, [...choix, piste], nb + 1, cout + d + desaccord);
        }
    }
    essayer(0, [], 0, 0);

    const visibles = detections.map(({ points, centre, avis }, i) => {
        let piste = meilleur.choix[i];
        if (piste) {
            piste.prevu = { x: 2 * centre.x - piste.centre.x, y: 2 * centre.y - piste.centre.y };
            piste.score += LISSAGE_COTE * (avis - piste.score);
        } else {
            piste = { score: avis, cote: null, etat: null, prevu: centre };
        }
        Object.assign(piste, { centre, points, vueA: maintenant });
        return piste;
    });

    const perdues = pistes.filter((p) => !visibles.includes(p)).sort((a, b) => b.vueA - a.vueA);
    for (const p of perdues) p.prevu = p.centre;
    pistes = [...visibles, ...perdues].slice(0, 2);

    attribuerCotes();
    return visibles;
}

const oppose = (cote) => (cote === 'gauche' ? 'droite' : 'gauche');
const pince = (piste) => piste.etat?.geste === 'pincement';

function attribuerCotes() {
    const [a, b] = pistes;
    if (!a) return;

    if (!b) {   // une seule main : on suit son score
        const avis = a.score >= 0 ? 'droite' : 'gauche';
        if (a.cote === null || (avis !== a.cote && Math.abs(a.score) > 0.6 && !pince(a))) a.cote = avis;
        return;
    }

    // deux mains : forcément une de chaque côté
    if (a.cote === null && b.cote === null) {
        const aDroite = Math.abs(a.score - b.score) > 0.5 ? a.score > b.score : a.centre.x < b.centre.x;
        a.cote = aDroite ? 'droite' : 'gauche';
        b.cote = oppose(a.cote);
    } else if (a.cote === null) {
        a.cote = oppose(b.cote);
    } else if (b.cote === null || a.cote === b.cote) {
        b.cote = oppose(a.cote);
    }

    // on échange seulement si les scores contredisent nettement
    const droite = a.cote === 'droite' ? a : b;
    const gauche = droite === a ? b : a;
    if (gauche.score - droite.score > 0.8 && !pince(a) && !pince(b)) {
        droite.cote = 'gauche';
        gauche.cote = 'droite';
    }
}

// Effet miroir : la vidéo est affichée retournée, le point l'est donc aussi (x -> 1 - x)
const ZOOM = 1.25;   // 1 = pas de zoom

const versEcran = (p) => ({
    x: ((1 - p.x - 0.5) * ZOOM + 0.5) * W,
    y: ((p.y - 0.5) * ZOOM + 0.5) * H,
});

video.style.scale = ZOOM;
document.getElementById('scene').style.overflow = 'hidden';

const SEGMENTS = [
    [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

function dessinerMain(points, couleur) {
    ctx.strokeStyle = couleur;
    ctx.lineWidth = 3;
    for (const [i, j] of SEGMENTS) {
        const a = versEcran(points[i]), b = versEcran(points[j]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
    }
    ctx.fillStyle = '#fff';
    for (const p of points) {
        const s = versEcran(p);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 4, 0, 2 * Math.PI);
        ctx.fill();
    }
}

let nbImages = 0, debutIps = performance.now();

function boucle(maintenant) {
    // détection, avec mesure de sa durée
    const t0 = performance.now();
    const res = detecteur.detectForVideo(video, maintenant);
    elDuree.textContent = (performance.now() - t0).toFixed(1) + ' ms';

    // images par seconde, mises à jour une fois par seconde
    nbImages++;
    const t = performance.now();
    if (t - debutIps >= 1000) {
        elIps.textContent = Math.round(nbImages * 1000 / (t - debutIps));
        nbImages = 0;
        debutIps = t;
    }

    ctx.clearRect(0, 0, W, H);


    const mainsActives = [];

    suivreMains(res, maintenant).forEach((piste) => {
        const main = piste.points;
        const etatPrecedent = piste.etat;
        const indexCouleur = piste.cote === 'gauche' ? 0 : 1;
        main.cote = piste.cote;

        main.indexCouleur = indexCouleur;
        main.curseur = etatPrecedent?.curseur ?? null;
        main.geste = etatPrecedent?.geste ?? 'aucune';
        main.candidat = etatPrecedent?.candidat ?? 'aucune';
        main.compte = etatPrecedent?.compte ?? 0;
        main.gesteAvant = etatPrecedent?.gesteAvant ?? 'aucune';
        main.tenue = etatPrecedent?.tenue ?? null;
        main.debutPoing = etatPrecedent?.debutPoing ?? null;
        if (voirPoints.checked) dessinerMain(main, getColor(indexCouleur));
        main.mesure = mesurer(main);
        main.curseur = majCurseur(main, main.curseur);
        majGeste(main, classer(main.mesure, main.geste === 'pincement'));

        const pinceAvant = main.gesteAvant === 'pincement';
        const pinceMaintenant = main.geste === 'pincement';
        if (!pinceAvant && pinceMaintenant) poserPinceau(main);
        if (pinceMaintenant) dessiner(main, getColor(indexCouleur));
        main.gesteAvant = main.geste;
        main.progression = majPoing(main, maintenant, indexCouleur);

        dessinerCurseur(main, getColor(indexCouleur));
        if (main.curseur && main.progression > 0) dessinerAnneau(main);
        piste.etat = main;
        mainsActives.push(main);
    });

    // Le panneau existant n'affiche qu'un geste ; il montre Left si elle est
    // présente, sinon Right. Les deux mains restent traitées ci-dessus.
    const mainActive = mainsActives.find((main) => main.cote === 'gauche') ?? mainsActives[0];

    if (mainActive) {
        elEcart.textContent = mainActive.mesure.ecart.toFixed(2);
        elDoigts.textContent = mainActive.mesure.nbTendus;
        elGeste.textContent = mainActive.geste;
        elGeste.className = `pastille ${mainActive.geste}`;
    } else {
        elEcart.textContent = '–';
        elDoigts.textContent = '–';
        elGeste.textContent = 'aucune';
        elGeste.className = 'pastille aucune';
    }

    poingFermeAction(mainsActives);

    //majScore();
    // const progression = mainActive ? majPoing(mainActive, maintenant) : 0;

    video.requestVideoFrameCallback(boucle);   // image suivante
}

// Étape 4 : mesurer la main
const elEcart = document.getElementById('ecart');
const elDoigts = document.getElementById('doigts');

// distance en tenant compte du format 16/9 (l'écart en x est corrigé)
const dist = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

// taille de référence : poignet (0) -> base du majeur (9), indépendante de l'écartement des doigts
const tailleMain = (p) => dist(p[0], p[9]);

// un doigt est tendu si son bout est plus loin du poignet que son articulation du milieu
function doigtTendu(p, bout, milieu) {
    return dist(p[bout], p[0]) > dist(p[milieu], p[0]) * 1.1;
}

function mesurer(p) {
    const ecart = dist(p[4], p[8]) / tailleMain(p);   // pouce-index, en « tailles de main »
    const nbTendus = [[8, 6], [12, 10], [16, 14], [20, 18]]
        .map(([bout, milieu]) => doigtTendu(p, bout, milieu))
        .filter(Boolean).length;
    const indexLoin = dist(p[8], p[0]) > dist(p[5], p[0]) * 1.15;
    return { ecart, nbTendus, indexLoin };
}

// Étape 5 : reconnaître le geste

const elGeste = document.getElementById('geste');

const ENTREE_PINCE = 0.35;   // on entre dans le pincement sous ce seuil
const SORTIE_PINCE = 0.5;    // on n'en sort qu'au-dessus de ce seuil (hystérésis)
const STABILITE = 3;         // images consécutives nécessaires pour confirmer un geste

// geste « brut » d'une image ; le seuil dépend de l'état précédent (hystérésis)
function classer(m, pinceAvant) {
    const seuil = pinceAvant ? SORTIE_PINCE : ENTREE_PINCE;
    if (m.indexLoin && m.ecart < seuil) return 'pincement';
    if (m.nbTendus === 0) return 'poing';
    if (m.nbTendus >= 3) return 'ouverte';
    return 'autre';
}

// ne change le geste confirmé qu'après STABILITE images identiques
function majGeste(main, brut) {
    if (brut === main.geste) {
        main.compte = 0;
    } else {
        if (brut === main.candidat) main.compte++;
        else { main.candidat = brut; main.compte = 1; }
        const requis = main.geste === 'pincement' ? 6 : STABILITE;
        if (main.compte >= requis) { main.geste = brut; main.compte = 0; }
    }
}

// Étape 6 : le curseur

const ALPHA = 0.5;      // 1 = aucun lissage ; petit = stable mais en retard
const SAUT_MAX = 300;
// point de prise : milieu entre le bout du pouce (4) et le bout de l'index (8)
function majCurseur(p, curseur) {
    const brut = versEcran({ x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 });
    const prise = {
        x: Math.min(Math.max(brut.x, 0), W),
        y: Math.min(Math.max(brut.y, 0), H),
    };
    if (curseur === null || Math.hypot(prise.x - curseur.x, prise.y - curseur.y) > SAUT_MAX) {
        curseur = { x: prise.x, y: prise.y, oldx: prise.x, oldy: prise.y };
    } else {
        curseur.x += ALPHA * (prise.x - curseur.x);
        curseur.y += ALPHA * (prise.y - curseur.y);
    }
    return curseur;
}

function dessinerCurseur(main, color) {
    let curseur = main.curseur;
    let geste = main.geste;

    if (!curseur) return;
    ctx.beginPath();
    ctx.arc(curseur.x, curseur.y, 14, 0, 2 * Math.PI);
    if (geste === 'pincement') {
        ctx.fillStyle = color;
        ctx.fill();            // plein quand on pince
    } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.stroke();          // vide sinon
    }
}



function poserPinceau(main) {
    let x = main.curseur.x ;
    let y = main.curseur.y ;
    main.curseur.oldx = x ;
    main.curseur.oldy = y ;

}



function dessiner(main, color) {
    ctx2.beginPath();
    ctx2.moveTo(main.curseur.oldx, main.curseur.oldy);  // Point de départ
    ctx2.lineTo(main.curseur.x, main.curseur.y); // Point d'arrivée
    main.curseur.oldx = main.curseur.x ;
    main.curseur.oldy = main.curseur.y ;

    ctx2.strokeStyle = color; // Couleur
    ctx2.lineWidth = 100 *  dist(main[0], main[9]);       // Épaisseur
    ctx2.lineCap = "round";

    ctx2.stroke(); // Dessiner la ligne
}





// Étape 9 : poing maintenu une seconde

const DUREE_POING = 1000;   // durée du poing à maintenir, en ms

// renvoie la progression entre 0 et 1
function majPoing(main, t, i) {
    if (main.geste !== 'poing') {          // poing interrompu ou jamais commencé : on oublie
        main.debutPoing = null;
        return 0;
    }
    main.debutPoing ??= t;
    if (main.debutPoing === Infinity) return 0;   // déjà déclenché : on attend que le poing s'ouvre

    return Math.min((t - main.debutPoing) / DUREE_POING, 1);
}

function poingFermeAction(mains){

    let progressionCount = 0;
    let progressionFinishedCount = 0;
    for(let i = 0; i < mains.length; i++){
        if(mains[i].progression >= 1)
            progressionFinishedCount++;
        if(mains[i].progression >= 0.7)
            progressionCount++;
    }

    if (progressionFinishedCount === 2) {
        clearCanvas();
        mains.forEach((main) => {
            main.debutPoing = Infinity;
        })
    } else if(progressionCount < 2) {
        mains.forEach((main) => {
            unPoingFerme(main, main.indexCouleur)
        });
    }
}

function unPoingFerme(main, i){
    if(main.progression < 1) return;

    nextColor(i);
    main.debutPoing = Infinity;        // empêche de remélanger à chaque image
}

// anneau qui se remplit autour du curseur
function dessinerAnneau(main) {
    let progression = main.progression;
    let curseur = main.curseur;

    ctx.beginPath();
    ctx.arc(curseur.x, curseur.y, 40, -Math.PI / 2, -Math.PI / 2 + progression * 2 * Math.PI);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 8;
    ctx.stroke();
}

let colors = ['red', 'blue'];
let allColors = ['red', 'blue', 'yellow', 'purple', 'green', 'orange', 'pink']

function getColor(index){
    return colors[index];
}

function nextColor(index){
    let previousColor = colors[index]
    let nextColorIndex =  (allColors.indexOf(previousColor) + 1) % allColors.length;
    colors[index] = allColors[nextColorIndex];
}

function clearCanvas(){
    ctx2.clearRect(0,0,W,H);
}

let clearBtn = document.getElementById("clear");
clearBtn.addEventListener("click", clearCanvas);