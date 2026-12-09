// simulation.js : FOURNI, à ne pas modifier.
// Remplace la webcam et MediaPipe par la souris, pour tester sans caméra.
// Activé en ajoutant ?simulation à l'adresse de la page.
//
//   - la souris déplace la main ; la molette l'approche ou l'éloigne de la « caméra » ;
//   - touches : 1 main ouverte, 2 pincement, 3 poing, 4 « V », 0 main cachée.
//
// creerDetecteurSimule() renvoie un objet qui possède, comme le vrai HandLandmarker,
// une méthode detectForVideo(video, t) renvoyant { landmarks, handedness }, avec des
// coordonnées entre 0 et 1, NON retournées (comme MediaPipe).

export const SIMULATION = new URLSearchParams(location.search).has('simulation');

const W = 1280, H = 720, ASPECT = W / H;
const FORMES = {   // 21 points ; poignet en (0,0) ; unité = distance poignet -> base du majeur
  ouverte: [[0, 0], [-0.25, -0.15], [-0.4, -0.3], [-0.5, -0.45], [-0.6, -0.6], [-0.15, -0.6], [-0.17, -0.85], [-0.18, -1.0], [-0.19, -1.15], [0, -0.62], [0, -0.9], [0, -1.07], [0, -1.22], [0.13, -0.58], [0.15, -0.82], [0.16, -0.97], [0.17, -1.1], [0.25, -0.5], [0.3, -0.68], [0.33, -0.8], [0.36, -0.92]],
  pincement: [[0, 0], [-0.25, -0.15], [-0.35, -0.35], [-0.36, -0.55], [-0.34, -0.74], [-0.15, -0.6], [-0.2, -0.85], [-0.28, -0.88], [-0.33, -0.8], [0, -0.62], [0, -0.9], [0, -1.07], [0, -1.22], [0.13, -0.58], [0.15, -0.82], [0.16, -0.97], [0.17, -1.1], [0.25, -0.5], [0.3, -0.68], [0.33, -0.8], [0.36, -0.92]],
  poing: [[0, 0], [-0.25, -0.15], [-0.35, -0.3], [-0.25, -0.42], [-0.1, -0.45], [-0.15, -0.6], [-0.17, -0.78], [-0.15, -0.62], [-0.14, -0.5], [0, -0.62], [0, -0.8], [0, -0.64], [0, -0.52], [0.13, -0.58], [0.15, -0.76], [0.14, -0.6], [0.13, -0.5], [0.25, -0.5], [0.28, -0.64], [0.26, -0.52], [0.24, -0.44]],
  v: [[0, 0], [-0.25, -0.15], [-0.35, -0.3], [-0.25, -0.42], [-0.1, -0.45], [-0.2, -0.6], [-0.27, -0.85], [-0.31, -1.0], [-0.35, -1.15], [0, -0.62], [0.02, -0.9], [0.03, -1.07], [0.04, -1.22], [0.13, -0.58], [0.15, -0.76], [0.14, -0.6], [0.13, -0.5], [0.25, -0.5], [0.28, -0.64], [0.26, -0.52], [0.24, -0.44]],
};
const TOUCHES = { 1: 'ouverte', 2: 'pincement', 3: 'poing', 4: 'v', 0: null };
const main = { x: 0.5, y: 0.5, forme: 'ouverte', points: null, taille: 0.2 };
const bruit = () => (Math.random() - 0.5) * 0.004;

// Remplace la webcam par une image de synthèse (le <video> reçoit un vrai flux vidéo)
export async function demarrerCameraSimulee(video) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  (function dessiner() {
    ctx.fillStyle = '#20242e'; ctx.fillRect(0, 0, W, H);
    requestAnimationFrame(dessiner);
  })();
  video.srcObject = c.captureStream(30);
  await video.play();

  const surface = video.parentElement;
  surface.addEventListener('pointermove', (e) => {
    const r = surface.getBoundingClientRect();
    main.x = (e.clientX - r.left) / r.width;
    main.y = (e.clientY - r.top) / r.height;
  });
  surface.addEventListener('wheel', (e) => {
    e.preventDefault();
    main.taille = Math.min(0.35, Math.max(0.08, main.taille * (e.deltaY < 0 ? 1.08 : 0.93)));
  }, { passive: false });
  addEventListener('keydown', (e) => { if (e.key in TOUCHES) main.forme = TOUCHES[e.key]; });
}

export function creerDetecteurSimule() {
  return {
    detectForVideo() {
      if (!main.forme) return { landmarks: [], handedness: [] };
      const cible = FORMES[main.forme];
      main.points ??= cible.map((p) => [...p]);
      // la forme change progressivement, comme une vraie main
      main.points.forEach((p, i) => { p[0] += (cible[i][0] - p[0]) * 0.35; p[1] += (cible[i][1] - p[1]) * 0.35; });
      // la souris désigne le milieu de la main ; le poignet est un peu plus bas
      const poignet = { x: main.x, y: main.y + 0.6 * main.taille };
      const points = main.points.map(([dx, dy]) => ({
        x: 1 - (poignet.x + dx * main.taille / ASPECT) + bruit(),   // coordonnées caméra (non retournées)
        y: poignet.y + dy * main.taille + bruit(),
        z: 0,
      }));
      return { landmarks: [points], handedness: [[{ categoryName: 'Left', score: 0.97 }]] };
    },
  };
}
