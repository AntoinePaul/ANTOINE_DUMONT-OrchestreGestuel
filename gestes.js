// Dessin gestuel : peindre avec les deux mains devant la webcam (MediaPipe Hand Landmarker)

import {
    FilesetResolver,
    HandLandmarker
} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs';

// Éléments de la page

const video = document.getElementById('video');
const scene = document.getElementById('scene');
const canvasMains = document.getElementById('mains');     // squelettes et curseurs, effacé à chaque image
const canvasDessin = document.getElementById('dessin');   // la peinture, qui reste
const ctxMains = canvasMains.getContext('2d');
const ctxDessin = canvasDessin.getContext('2d');
const W = canvasMains.width, H = canvasMains.height;      // 1280 x 720

const boutonDemarrer = document.getElementById('demarrer');
const boutonEffacer = document.getElementById('clear');
const voirCamera = document.getElementById('voirCamera');
const voirPoints = document.getElementById('voirPoints');
const elEtat = document.getElementById('etat');
const elIps = document.getElementById('ips');
const elDuree = document.getElementById('duree');
const elEcart = document.getElementById('ecart');
const elDoigts = document.getElementById('doigts');
const elGeste = document.getElementById('geste');

// Caméra et modèle

let aspect = 16 / 9;   // rapport largeur / hauteur de l'image de la caméra
let detecteur;

async function demarrerCamera() {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
        video: { width: 1280, height: 720 },   // résolution souhaitée
        audio: false,
    });
    await video.play();
    return video.videoWidth / video.videoHeight;
}

async function chargerModele() {
    const moteur = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm');
    return HandLandmarker.createFromOptions(moteur, {
        baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            delegate: 'GPU',      // calcul sur la carte graphique
        },
        runningMode: 'VIDEO',   // suivi d'une image à l'autre
        numHands: 2,
        // seuils abaissés (0,5 par défaut) pour perdre moins souvent les mains
        minHandDetectionConfidence: 0.4,
        minHandPresenceConfidence: 0.3,
        minTrackingConfidence: 0.3,
    });
}

// Mesures sur la main

// distance entre deux points, en tenant compte du format de l'image
const dist = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

// taille de référence : poignet (0) -> base du majeur (9), indépendante de l'écartement des doigts
const tailleMain = (p) => dist(p[0], p[9]);

const centreMain = (p) => ({ x: (p[0].x + p[9].x) / 2, y: (p[0].y + p[9].y) / 2 });

// un doigt est tendu si son bout est plus loin du poignet que son articulation du milieu
function doigtTendu(p, bout, milieu) {
    return dist(p[bout], p[0]) > dist(p[milieu], p[0]) * 1.1;
}

function mesurer(p) {
    const ecart = dist(p[4], p[8]) / tailleMain(p);   // pouce-index, en « tailles de main »
    const nbTendus = [[8, 6], [12, 10], [16, 14], [20, 18]]   // sans le pouce
        .map(([bout, milieu]) => doigtTendu(p, bout, milieu))
        .filter(Boolean).length;
    const indexLoin = dist(p[8], p[0]) > dist(p[5], p[0]) * 1.15;   // faux dans un poing
    return { ecart, nbTendus, indexLoin };
}

// Suivi des deux mains

// Une « piste » est une main reconnue d'une image à l'autre par sa position.
// L'étiquette Left/Right de MediaPipe, parfois fausse, sert seulement à décider (en moyenne sur plusieurs images) si la piste est la main gauche ou droite.
let pistes = [];

const DIST_MAX = 0.35;       // déplacement max entre deux images (en hauteur d'image)
const OUBLI_MS = 500;        // durée pendant laquelle on se souvient d'une main perdue
const LISSAGE_COTE = 0.15;   // poids d'une nouvelle étiquette dans la moyenne

// renvoie les pistes des mains visibles sur cette image
function suivreMains(res, maintenant) {
    pistes = pistes.filter((piste) => maintenant - piste.vueA <= OUBLI_MS);

    // lire les détections
    // avis : positif = droite, négatif = gauche
    const detections = [];
    res.landmarks.forEach((points, i) => {
        const etiquette = res.handedness?.[i]?.[0];
        let avis = 0;
        if (etiquette?.categoryName === 'Left') avis = -(etiquette.score ?? 1);
        if (etiquette?.categoryName === 'Right') avis = etiquette.score ?? 1;

        const centre = centreMain(points);
        // deux détections presque au même endroit = un doublon
        if (detections.some((d) => dist(d.centre, centre) < 0.5 * tailleMain(points))) return;
        detections.push({ points, centre, avis });
    });

    // essayer toutes les associations détections <-> pistes : garde celle qui reconnaît le plus de mains, avec le moins de déplacement
    let meilleur = { nb: -1, cout: Infinity, choix: [] };
    function essayer(i, choix, nb, cout) {
        if (i === detections.length) {
            if (nb > meilleur.nb || (nb === meilleur.nb && cout < meilleur.cout)) {
                meilleur = { nb, cout, choix };
            }
            return;
        }
        essayer(i + 1, [...choix, null], nb, cout); // nouvelle main
        for (const piste of pistes) {                       // ou main déjà connue
            if (choix.includes(piste)) continue;
            const d = dist(detections[i].centre, piste.prevu);
            if (d > DIST_MAX) continue;
            const desaccord = 0.03 * Math.abs(detections[i].avis - piste.score);
            essayer(i + 1, [...choix, piste], nb + 1, cout + d + desaccord);
        }
    }
    essayer(0, [], 0, 0);

    // mettre à jour les pistes
    const visibles = detections.map(({ points, centre, avis }, i) => {
        let piste = meilleur.choix[i];
        if (piste) {
            // position attendue à l'image suivante, en prolongeant le mouvement
            piste.prevu = { x: 2 * centre.x - piste.centre.x, y: 2 * centre.y - piste.centre.y };
            piste.score += LISSAGE_COTE * (avis - piste.score);
        } else {
            piste = { score: avis, cote: null, etat: null, prevu: centre };
        }
        Object.assign(piste, { centre, points, vueA: maintenant });
        return piste;
    });

    // deux pistes au maximum : les visibles d'abord, puis les perdues les plus récentes
    const perdues = pistes.filter((p) => !visibles.includes(p)).sort((a, b) => b.vueA - a.vueA);
    for (const p of perdues) p.prevu = p.centre;
    pistes = [...visibles, ...perdues].slice(0, 2);

    attribuerCotes();
    return visibles;
}

const coteOppose = (cote) => (cote === 'gauche' ? 'droite' : 'gauche');
const pince = (piste) => piste.etat?.geste === 'pincement';

// décide quelle piste est la main gauche et laquelle est la droite,
// sans jamais changer d'avis pendant un pincement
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
        // si les scores sont proches, on se fie à la position (image non retournée)
        const aDroite = Math.abs(a.score - b.score) > 0.5 ? a.score > b.score : a.centre.x < b.centre.x;
        a.cote = aDroite ? 'droite' : 'gauche';
        b.cote = coteOppose(a.cote);
    } else if (a.cote === null) {
        a.cote = coteOppose(b.cote);
    } else if (b.cote === null || a.cote === b.cote) {
        b.cote = coteOppose(a.cote);
    }

    // on échange seulement si les scores contredisent nettement
    const droite = a.cote === 'droite' ? a : b;
    const gauche = droite === a ? b : a;
    if (gauche.score - droite.score > 0.8 && !pince(a) && !pince(b)) {
        droite.cote = 'gauche';
        gauche.cote = 'droite';
    }
}

// Reconnaissance des gestes

const ENTREE_PINCE = 0.35;   // on entre dans le pincement sous ce seuil
const SORTIE_PINCE = 0.5;    // on n'en sort qu'au-dessus de ce seuil (hystérésis)
const STABILITE = 3;         // images consécutives pour confirmer un geste
const STABILITE_SORTIE = 6;  // plus long pour quitter un pincement (évite les trous)

// geste "brut" d'une image, le seuil dépend de l'état précédent
function classer(m, pinceAvant) {
    const seuil = pinceAvant ? SORTIE_PINCE : ENTREE_PINCE;
    if (m.indexLoin && m.ecart < seuil) return 'pincement';
    if (m.nbTendus === 0) return 'poing';
    if (m.nbTendus >= 3) return 'ouverte';
    return 'autre';
}

// ne change le geste confirmé qu'après plusieurs images identiques
function majGeste(main, brut) {
    if (brut === main.geste) {
        main.compte = 0;
    } else {
        if (brut === main.candidat) main.compte++;
        else { main.candidat = brut; main.compte = 1; }
        const requis = main.geste === 'pincement' ? STABILITE_SORTIE : STABILITE;
        if (main.compte >= requis) { main.geste = brut; main.compte = 0; }
    }
}

// Passage de la caméra à l'écran

const ZOOM = 1.25;   // agrandit le centre de l'image pour atteindre les bords plus facilement

// effet miroir (1 - p.x), puis zoom autour du centre
const versEcran = (p) => ({
    x: ((1 - p.x - 0.5) * ZOOM + 0.5) * W,
    y: ((p.y - 0.5) * ZOOM + 0.5) * H,
});

// la vidéo doit être agrandie comme les points pour rester superposée
video.style.scale = ZOOM;
scene.style.overflow = 'hidden';

// Curseur

const ALPHA = 0.5;      // lissage : 1 = aucun ; petit = stable mais en retard
const SAUT_MAX = 300;   // en pixels ; au-delà, on repart d'un nouveau curseur

// point de prise : milieu entre le bout du pouce (4) et le bout de l'index (8)
function majCurseur(p, curseur) {
    const brut = versEcran({ x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 });
    const prise = {   // retenu dans l'écran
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

// Couleurs

const PALETTE = ['red', 'blue', 'yellow', 'purple', 'green', 'orange', 'pink'];
const couleursMains = ['red', 'blue'];   // [gauche, droite]

function couleurSuivante(index) {
    const position = PALETTE.indexOf(couleursMains[index]);
    couleursMains[index] = PALETTE[(position + 1) % PALETTE.length];
}

// Peinture

// début d'un trait : on part de la position actuelle
function poserPinceau(main) {
    main.curseur.oldx = main.curseur.x;
    main.curseur.oldy = main.curseur.y;
}

// relie la position précédente à la position actuelle
function tracerTrait(main, couleur) {
    ctxDessin.beginPath();
    ctxDessin.moveTo(main.curseur.oldx, main.curseur.oldy);
    ctxDessin.lineTo(main.curseur.x, main.curseur.y);
    main.curseur.oldx = main.curseur.x;
    main.curseur.oldy = main.curseur.y;

    ctxDessin.strokeStyle = couleur;
    ctxDessin.lineWidth = 100 * tailleMain(main);   // main proche = trait épais
    ctxDessin.lineCap = "round";
    ctxDessin.stroke();
}

function effacerDessin() {
    ctxDessin.clearRect(0, 0, W, H);
}

// Poing maintenu

const DUREE_POING = 1000;   // durée du poing à maintenir, en ms
const SEUIL_DEUX_POINGS = 0.7;   // progression à partir de laquelle on attend l'autre poing

// renvoie la progression entre 0 et 1
function progressionPoing(main, maintenant) {
    if (main.geste !== 'poing') {          // poing interrompu ou jamais commencé : on oublie
        main.debutPoing = null;
        return 0;
    }
    main.debutPoing ??= maintenant;
    if (main.debutPoing === Infinity) return 0;   // déjà déclenché : on attend que le poing s'ouvre

    return Math.min((maintenant - main.debutPoing) / DUREE_POING, 1);
}

// deux poings : effacer ; un seul poing : changer la couleur de cette main
function actionPoings(mains) {
    const termines = mains.filter((main) => main.progression >= 1).length;
    const avances = mains.filter((main) => main.progression >= SEUIL_DEUX_POINGS).length;

    if (termines === 2) {
        effacerDessin();
        mains.forEach((main) => { main.debutPoing = Infinity; });
    } else if (avances < 2) {
        mains.forEach((main) => {
            if (main.progression < 1) return;
            couleurSuivante(main.indexCouleur);
            main.debutPoing = Infinity;   // une seule action par poing fermé
        });
    }
}

// Affichage des mains

const SEGMENTS = [
    [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

function dessinerMain(points, couleur) {
    ctxMains.strokeStyle = couleur;
    ctxMains.lineWidth = 3;
    for (const [i, j] of SEGMENTS) {
        const a = versEcran(points[i]), b = versEcran(points[j]);
        ctxMains.beginPath();
        ctxMains.moveTo(a.x, a.y);
        ctxMains.lineTo(b.x, b.y);
        ctxMains.stroke();
    }
    ctxMains.fillStyle = '#fff';
    for (const p of points) {
        const s = versEcran(p);
        ctxMains.beginPath();
        ctxMains.arc(s.x, s.y, 4, 0, 2 * Math.PI);
        ctxMains.fill();
    }
}

function dessinerCurseur(main, couleur) {
    const curseur = main.curseur;
    ctxMains.beginPath();
    ctxMains.arc(curseur.x, curseur.y, 14, 0, 2 * Math.PI);
    if (main.geste === 'pincement') {
        ctxMains.fillStyle = couleur;
        ctxMains.fill();            // plein quand on pince
    } else {
        ctxMains.strokeStyle = couleur;
        ctxMains.lineWidth = 3;
        ctxMains.stroke();          // vide sinon
    }
}

// anneau qui se remplit autour du curseur pendant qu'on tient le poing
function dessinerAnneau(main) {
    const { curseur, progression } = main;
    ctxMains.beginPath();
    ctxMains.arc(curseur.x, curseur.y, 40, -Math.PI / 2, -Math.PI / 2 + progression * 2 * Math.PI);
    ctxMains.strokeStyle = '#fff';
    ctxMains.lineWidth = 8;
    ctxMains.stroke();
}

// le panneau affiche une seule main : la gauche si présente, sinon la droite
function afficherMesures(mains) {
    const main = mains.find((m) => m.cote === 'gauche') ?? mains[0];
    elEcart.textContent = main ? main.mesure.ecart.toFixed(2) : '–';
    elDoigts.textContent = main ? main.mesure.nbTendus : '–';
    elGeste.textContent = main ? main.geste : 'aucune';
    elGeste.className = `pastille ${main ? main.geste : 'aucune'}`;
}

// Boucle principale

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

    ctxMains.clearRect(0, 0, W, H);

    const mainsVisibles = suivreMains(res, maintenant).map((piste) => {
        // main = les 21 points de cette image + l'état repris de la piste
        const main = piste.points;
        const precedent = piste.etat;
        main.cote = piste.cote;
        main.indexCouleur = piste.cote === 'gauche' ? 0 : 1;
        main.curseur = precedent?.curseur ?? null;
        main.geste = precedent?.geste ?? 'aucune';
        main.candidat = precedent?.candidat ?? 'aucune';
        main.compte = precedent?.compte ?? 0;
        main.debutPoing = precedent?.debutPoing ?? null;

        const couleur = couleursMains[main.indexCouleur];
        if (voirPoints.checked) dessinerMain(main, couleur);

        main.mesure = mesurer(main);
        main.curseur = majCurseur(main, main.curseur);

        const pinceAvant = main.geste === 'pincement';
        majGeste(main, classer(main.mesure, pinceAvant));
        if (main.geste === 'pincement') {
            if (!pinceAvant) poserPinceau(main);
            tracerTrait(main, couleur);
        }

        main.progression = progressionPoing(main, maintenant);
        dessinerCurseur(main, couleur);
        if (main.progression > 0) dessinerAnneau(main);

        piste.etat = main;
        return main;
    });

    afficherMesures(mainsVisibles);
    actionPoings(mainsVisibles);

    video.requestVideoFrameCallback(boucle);   // image suivante
}

// Commandes

boutonDemarrer.addEventListener('click', async () => {
    boutonDemarrer.disabled = true;
    try {
        elEtat.textContent = 'Chargement du modèle…';
        detecteur = await chargerModele();
        aspect = await demarrerCamera();
        elEtat.textContent = 'Caméra active.';
        video.requestVideoFrameCallback(boucle);   // lance la boucle de détection
    } catch (err) {
        console.error(err);
        elEtat.textContent = err.message;
        boutonDemarrer.disabled = false;
    }
});

voirCamera.addEventListener('change', () => {
    video.hidden = !voirCamera.checked;
});

boutonEffacer.addEventListener('click', effacerDessin);