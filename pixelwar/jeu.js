{
const $ = (id) => document.getElementById(id);
// Le jeu tourne sur le bot. En local (essais), la page et le jeu sont au même endroit.
const LOCAL = /^(localhost$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname);
const SERVEUR = LOCAL ? '' : 'https://site15-bot.onrender.com', API = `${SERVEUR}/api/pixelwar`, TOKEN_KEY = 'vs_token';
{ // retour de la connexion Discord : ?token=…, même règle que assets/auth-menu.js
  const u = new URL(location.href), t = u.searchParams.get('token');
  if (t) { localStorage.setItem(TOKEN_KEY, t); u.searchParams.delete('token'); }
  if (t || u.searchParams.has('error')) { u.searchParams.delete('error'); history.replaceState({}, '', u.pathname + u.search + u.hash); }
}
let L = 200, HT = 200; // largeur et hauteur de la toile, données par le serveur
const VIDE = 255, CORROMPU = 16;
const COULEURS = [['#FFFFFF', 'Blanc'], ['#9297A8', 'Gris'], ['#3A3E4B', 'Anthracite'], ['#0E1016', 'Noir'], ['#4FA8F0', 'Bleu sécurité'], ['#1F5F9E', 'Bleu foncé'], ['#F2849E', 'Rose médical'], ['#A93A5C', 'Framboise'],
  ['#5CCFC0', 'Turquoise scientifique'], ['#1F7F78', 'Canard'], ['#E3C15C', 'Or administratif'], ['#A6741E', 'Bronze'], ['#6E76FF', 'Indigo Voidline'], ['#A78BFA', 'Lavande'], ['#F0525A', 'Rouge'], ['#4FD895', 'Vert']];
const EQUIPES = [null, { nom: 'Sécurité', c: '#4FA8F0', art: 'securite', mot: 'Tenir la ligne' }, { nom: 'Médical', c: '#F2849E', art: 'medical', mot: 'Réparer la toile' },
  { nom: 'Scientifique', c: '#5CCFC0', art: 'scientifique', mot: 'Tester les limites' }, { nom: 'Administratif', c: '#E3C15C', art: 'administratif', mot: 'Tout planifier' }, { nom: 'Corruption', c: '#F0525A' }];
const FOND = '#FFFFFF';
const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
const PAL = COULEURS.map(([h]) => rgb(h)), PALE = EQUIPES.map((e) => rgb(e ? e.c : '#B4B8C6')), RFOND = rgb(FOND);
const EVTS = {
  breche: { nom: 'Brèche SCP', quoi: 'Une tache à repeindre', lieu: 1, c: '#F0525A' },
  meteorite: { nom: 'Météorite', quoi: 'Creuse un cratère', lieu: 1, c: '#F0A83C' },
  pluie: { nom: 'Pluie de météorites', quoi: 'Petits impacts, 20 s', c: '#F0A83C' },
  seisme: { nom: 'Séisme', quoi: 'Décale les dessins', lieu: 1, c: '#F0A83C' },
  panne: { nom: 'Panne de courant', quoi: 'Lampe torche, 30 s', c: '#A2A7B8' },
  ruee: { nom: 'Ruée', quoi: 'Attente ÷ 3, 1 min', c: '#4FD895' },
  strategique: { nom: 'Zone stratégique', quoi: 'À tenir 90 s, +200', lieu: 1, c: '#8F96FF' },
  ogive: { nom: 'Ogive Alpha', quoi: 'Rase un grand cercle', lieu: 1, c: '#F0525A', ex: 1 },
  trounoir: { nom: 'Trou noir', quoi: 'Avale la zone, 15 s', lieu: 1, c: '#A78BFA', ex: 1 },
  marque: { nom: 'Marque Voidline', quoi: 'Imprime le logo', lieu: 1, c: '#8F96FF', ex: 1 },
  frenesie: { nom: 'Frénésie', quoi: '1 pixel par seconde', c: '#4FD895', ex: 1 },
  perso: { nom: 'Événement', c: '#E3C15C' },
};
const nb = (n) => n.toLocaleString('fr-FR');

let toile = new Uint8Array(L * HT).fill(VIDE), equipe = new Uint8Array(L * HT), etat = null, zone = null, delai = 5000;
let moi = null, couleur = 4, pret = 0, territoires = false, curseur = null, enCours = false, etaitFinie = null;
let dessinGuide = null, guideVisible = true, guideOpacite = 35, dessinSelection = false, dessinSelectionType = 'dessin', selectionDessin = null;
let sondageVote = null, sondageCle = '', sondageFinId = '', sondageFinT = 0, sondageCacheT = 0, voteProtection = null, protectionsCle = '', voteProtectionEnCours = false, derniereHeureScores = '';
let decal = 0; // horloge du serveur - la nôtre

/* Toile hors écran : un pixel par case, agrandie au dessin. */
const petit = document.createElement('canvas'); petit.width = L; petit.height = HT;
const pc = petit.getContext('2d'); let img = pc.createImageData(L, HT);
function dimensions(l, h) { if (l === L && h === HT) return; L = petit.width = l; HT = petit.height = h; img = pc.createImageData(L, HT); $('vue').setAttribute('aria-label', `Toile de ${L} sur ${HT} pixels. Flèches pour déplacer le curseur, Entrée pour poser.`); }
function peindre(d, i, c, e, terr) {
  let q = c === VIDE ? RFOND : c === CORROMPU ? ((i * 7 + (i >> 5)) % 3 ? [46, 6, 14] : [196, 28, 44]) : PAL[c];
  if (terr && c !== CORROMPU) q = c === VIDE ? RFOND : PALE[e];
  d[i * 4] = q[0]; d[i * 4 + 1] = q[1]; d[i * 4 + 2] = q[2]; d[i * 4 + 3] = 255;
}
function toutPeindre() { for (let i = 0; i < L * HT; i++) peindre(img.data, i, toile[i], equipe[i], territoires); sale = true; }

/* Vue */
const vue = $('vue'), x2 = vue.getContext('2d');
let z = 4, ox = 0, oy = 0, lx = 0, ly = 0, dpr = 1, sale = true, aDessiner = true, bouge = false;
const redessine = () => { aDessiner = true; };
// Mêmes conditions que dans style.css : téléphone ou tablette debout, puis téléphone couché.
const mTel = matchMedia('(max-width:560px),(max-width:760px) and (min-height:561px),(max-width:1080px) and (orientation:portrait) and (min-height:561px)'), mCouche = matchMedia('(min-width:561px) and (max-height:560px)');
const tel = () => mTel.matches;
function cadre() { // place libre entre les panneaux, mesurée sur la page
  const o = !$('staff').hidden, r = (id) => $(id).getBoundingClientRect(), pied = document.querySelector('footer').getBoundingClientRect(), haut = document.querySelector('header').getBoundingClientRect();
  let g = 16, d = lx - 16, h = haut.bottom + 16, b;
  if (tel()) { g = 8; d = lx - 8; h = Math.max(104, haut.bottom, r('rang').bottom) + 8; b = (o ? r('staff').top : r('vues').top) - 8; }
  else if (mCouche.matches) { g = (o ? r('staff') : haut).right + 8; d = pied.left - 8; h = 8; b = ly - 8; }
  else { if (o) g = r('staff').right + 16; const c = r('cote'); if (c.width) d = c.left - 16; b = (lx <= 1200 ? r('vues') : pied).top - 12; }
  return { x: g, y: h, l: Math.max(60, d - g), h: Math.max(60, b - h) };
}
function entiere() {
  const c = cadre(); z = Math.max(.5, Math.min(c.l / L, c.h / HT));
  ox = c.x + (c.l - L * z) / 2; oy = c.y + (c.h - HT * z) / 2; bouge = false; redessine();
}
function taille() {
  dpr = Math.min(devicePixelRatio || 1, 2); lx = innerWidth; ly = innerHeight;
  vue.width = lx * dpr; vue.height = ly * dpr; document.body.style.setProperty('--pied', `${document.querySelector('footer').offsetHeight}px`); bouge ? borner() : entiere();
}
function borner() {
  const m = 80; ox = Math.min(lx - m, Math.max(m - L * z, ox)); oy = Math.min(ly - m, Math.max(m - HT * z, oy)); redessine();
}
function zoom(f, x = lx / 2, y = ly / 2) {
  const n = Math.min(48, Math.max(.5, z * f)); ox = x - (x - ox) * n / z; oy = y - (y - oy) * n / z; z = n; bouge = true; borner();
}
function aller(cx, cy, n) { z = n; const c = cadre(); ox = c.x + c.l / 2 - (cx + .5) * z; oy = c.y + c.h / 2 - (cy + .5) * z; bouge = true; borner(); }
const caseEn = (x, y) => { const a = Math.floor((x - ox) / z), b = Math.floor((y - oy) / z); return a >= 0 && b >= 0 && a < L && b < HT ? { x: a, y: b } : null; };

const calme = matchMedia('(prefers-reduced-motion:reduce)'); let chocs = [], pops = [];
// Rocher en gros pixels : il tombe en diagonale pendant les 3 dernières secondes.
function rocher(c, e, t) {
  const cx = ox + (e.x + .5) * z, cy = oy + (e.y + .5) * z, R = e.r * z, reste = e.fin - t;
  c.fillStyle = 'rgba(240,82,90,.22)'; c.strokeStyle = '#F0525A'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill(); c.stroke();
  c.beginPath(); c.moveTo(cx - R * 1.3, cy); c.lineTo(cx + R * 1.3, cy); c.moveTo(cx, cy - R * 1.3); c.lineTo(cx, cy + R * 1.3); c.stroke();
  if (reste > 3000 || calme.matches) return;
  const d = Math.max(0, reste / 3000) * Math.max(lx, ly) * .55, p = Math.max(2, R / 6), px = cx + d * .75, py = cy - d;
  for (let k = 14; k > 0; k--) {
    const w = (6 - k * .36) * p, f = k * p * 1.5; c.fillStyle = k < 5 ? '#F7D774' : k < 10 ? '#F0A83C' : '#F0525A';
    c.fillRect(px + f * .6 - w / 2 + (k % 2 ? p : -p), py - f * .8 - w / 2, w, w);
  }
  for (let b = -4; b <= 4; b++) for (let a = -4; a <= 4; a++) if (a * a + b * b < 19) { c.fillStyle = a - b > 3 ? '#8A6A5C' : (a * 3 + b * 5) % 7 === 0 ? '#1B1416' : '#4A3A3A'; c.fillRect(px + (a - .5) * p, py + (b - .5) * p, p + .6, p + .6); }
}
function cercle(c, e, t) { // ogive : compte à rebours ; trou noir : anneaux qui se referment
  const cx = ox + (e.x + .5) * z, cy = oy + (e.y + .5) * z, R = e.r * z, o = e.type === 'ogive', q = o ? '240,82,90' : '167,139,250';
  c.fillStyle = `rgba(${q},.2)`; c.strokeStyle = `rgb(${q})`; c.lineWidth = 4; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill(); c.stroke();
  if (o) {
    const s = String(Math.max(0, Math.ceil((e.fin - t) / 1000))), h = Math.max(28, R * .9); c.font = `700 ${h}px 'Space Grotesk'`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 8; c.strokeStyle = '#08090C'; c.strokeText(s, cx, cy); c.fillStyle = '#fff'; c.fillText(s, cx, cy);
  } else {
    c.lineWidth = 2; for (let k = 0; k < 4; k++) { const a = calme.matches ? k / 4 : (k / 4 + t / 1600) % 1; c.beginPath(); c.arc(cx, cy, R * (1 - a), 0, 7); c.stroke(); }
    c.fillStyle = '#08090C'; c.beginPath(); c.arc(cx, cy, R * .22, 0, 7); c.fill();
  }
}
function effets(c, t) {
  for (const e of etat.evts) {
    if (e.type === 'meteorite') rocher(c, e, t);
    else if (e.type === 'ogive' || e.type === 'trounoir') cercle(c, e, t);
    else if (e.type === 'seisme' || e.type === 'strategique' || e.type === 'marque') {
      const w = (2 * e.r + 1) * z; c.strokeStyle = e.type === 'seisme' ? '#F0A83C' : '#6E76FF'; c.lineWidth = 4; c.strokeRect(ox + (e.x - e.r) * z, oy + (e.y - e.r) * z, w, w);
    }
  }
  const n = performance.now(); chocs = chocs.filter((k) => n - k.t < 700);
  for (const k of chocs) { const a = (n - k.t) / 700; c.globalAlpha = 1 - a; c.strokeStyle = '#F0A83C'; c.lineWidth = 10 * (1 - a) + 1; c.beginPath(); c.arc(ox + (k.x + .5) * z, oy + (k.y + .5) * z, k.r * z * (.6 + a * 1.6), 0, 7); c.stroke(); c.globalAlpha = 1; }
}
function nuit(c) { // panne : tout est noir sauf un rond autour du curseur
  const k = cadre(), x = curseur ? ox + (curseur.x + .5) * z : k.x + k.l / 2, y = curseur ? oy + (curseur.y + .5) * z : k.y + k.h / 2;
  c.fillStyle = 'rgba(5,6,8,.97)'; c.beginPath(); c.rect(0, 0, lx, ly); c.moveTo(x + 95, y); c.arc(x, y, 95, 0, Math.PI * 2, true); c.closePath(); c.fill();
}
function dessiner() {
  requestAnimationFrame(dessiner);
  if (chocs.length || pops.length || (etat && etat.evts.some((e) => ['meteorite', 'seisme', 'ogive', 'trounoir'].includes(e.type)))) aDessiner = true;
  if (sale) { pc.putImageData(img, 0, 0); sale = false; aDessiner = true; }
  if (!aDessiner) return; aDessiner = false;
  const c = x2; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.fillStyle = '#08090C'; c.fillRect(0, 0, lx, ly);
  if (!calme.matches && (chocs.length || (etat && etat.evts.some((e) => e.type === 'seisme')))) { const f = chocs.length ? 6 : 3; c.translate((Math.random() - .5) * f, (Math.random() - .5) * f); }
  c.imageSmoothingEnabled = false; c.drawImage(petit, ox, oy, L * z, HT * z);
  if (dessinGuide && guideVisible) {
    c.globalAlpha = guideOpacite / 100; c.drawImage(dessinGuide.canvas, ox + dessinGuide.x * z, oy + dessinGuide.y * z, dessinGuide.w * z, dessinGuide.h * z); c.globalAlpha = 1;
  }
  if (z >= 12) {
    c.strokeStyle = 'rgba(8,9,12,.16)'; c.lineWidth = 1; c.beginPath();
    const x0 = Math.max(0, Math.floor(-ox / z)), x1 = Math.min(L, Math.ceil((lx - ox) / z)), y0 = Math.max(0, Math.floor(-oy / z)), y1 = Math.min(HT, Math.ceil((ly - oy) / z));
    for (let k = x0; k <= x1; k++) { c.moveTo(ox + k * z, oy + y0 * z); c.lineTo(ox + k * z, oy + y1 * z); }
    for (let k = y0; k <= y1; k++) { c.moveTo(ox + x0 * z, oy + k * z); c.lineTo(ox + x1 * z, oy + k * z); }
    c.stroke();
  }
  if (etat && etat.zoneFermee && zone) {
    c.fillStyle = 'rgba(8,9,12,.22)'; c.fillRect(ox + zone.x * z, oy + zone.y * z, zone.l * z, zone.l * z);
    c.strokeStyle = '#6E76FF'; c.lineWidth = 3; c.strokeRect(ox + zone.x * z, oy + zone.y * z, zone.l * z, zone.l * z);
  }
  const b = etat && etat.breche;
  if (b) {
    c.strokeStyle = '#F0525A'; c.lineWidth = 3; const r = b.r + 1;
    c.strokeRect(ox + (b.x - r) * z, oy + (b.y - r) * z, (2 * r + 1) * z, (2 * r + 1) * z);
  }
  if (etat) { effets(c, maintenant()); if (actif('panne') || actif('perso')?.nuit) nuit(c); }
  if (etat?.protections) for (const p of etat.protections) if (p.active) {
    c.fillStyle = 'rgba(110,118,255,.12)'; c.fillRect(ox + p.x * z, oy + p.y * z, p.taille * z, p.taille * z);
    c.strokeStyle = '#8F96FF'; c.lineWidth = 3; c.strokeRect(ox + p.x * z, oy + p.y * z, p.taille * z, p.taille * z);
  }
  if (etat?.protectionVote) {
    const p = etat.protectionVote, sx = ox + p.px * z, sy = oy + p.py * z;
    c.fillStyle = 'rgba(240,168,60,.08)'; c.fillRect(sx, sy, p.taille * z, p.taille * z);
    c.strokeStyle = '#F0A83C'; c.lineWidth = 3; c.setLineDash([8, 5]); c.strokeRect(sx, sy, p.taille * z, p.taille * z); c.setLineDash([]);
  }
  if (gomme && gomme.a) {
    const r = rect();
    c.fillStyle = gomme.action === 'remplir' ? `${COULEURS[gomme.couleur][0]}88` : 'rgba(240,82,90,.35)';
    c.strokeStyle = gomme.action === 'remplir' ? COULEURS[gomme.couleur][0] : '#F0525A'; c.lineWidth = 3; c.beginPath();
    if (gomme.forme === 'cercle') c.ellipse(ox + (r.x + r.l / 2) * z, oy + (r.y + r.h / 2) * z, r.l * z / 2, r.h * z / 2, 0, 0, Math.PI * 2);
    else if (gomme.forme === 'triangle') { c.moveTo(ox + (r.x + r.l / 2) * z, oy + r.y * z); c.lineTo(ox + (r.x + r.l) * z, oy + (r.y + r.h) * z); c.lineTo(ox + r.x * z, oy + (r.y + r.h) * z); c.closePath(); }
    else if (gomme.forme === 'carre') { const cote = Math.min(r.l, r.h); c.rect(ox + (r.x + (r.l - cote) / 2) * z, oy + (r.y + (r.h - cote) / 2) * z, cote * z, cote * z); }
    else c.rect(ox + r.x * z, oy + r.y * z, r.l * z, r.h * z);
    c.fill(); c.stroke();
  }
  if (selectionDessin) {
    c.fillStyle = 'rgba(110,118,255,.2)'; c.strokeStyle = '#8F96FF'; c.lineWidth = 2;
    c.fillRect(ox + selectionDessin.x * z, oy + selectionDessin.y * z, selectionDessin.l * z, selectionDessin.h * z);
    c.strokeRect(ox + selectionDessin.x * z, oy + selectionDessin.y * z, selectionDessin.l * z, selectionDessin.h * z);
  }
  // Le pixel posé rebondit et lâche un carré de sa couleur.
  const n = performance.now(); pops = pops.filter((k) => n - k.t < 380);
  for (const k of pops) {
    const a = (n - k.t) / 380, w = Math.max(z, 8), cx = ox + (k.x + .5) * z, cy = oy + (k.y + .5) * z;
    if (calme.matches) continue;
    const g = w * (1 + .7 * Math.sin(Math.PI * Math.min(1, a * 1.8)) * (1 - a)); c.fillStyle = k.c; c.fillRect(cx - g / 2, cy - g / 2, g, g);
    const h = w * (1 + a * 3.2); c.globalAlpha = 1 - a; c.strokeStyle = '#08090C'; c.lineWidth = 5 * (1 - a) + 1; c.strokeRect(cx - h / 2, cy - h / 2, h, h); c.strokeStyle = k.c; c.lineWidth = 3 * (1 - a) + 1; c.strokeRect(cx - h / 2, cy - h / 2, h, h); c.globalAlpha = 1;
  }
  if (curseur && !gomme) {
    const px = ox + curseur.x * z, py = oy + curseur.y * z, t = Math.max(z, 6), d = (t - z) / 2;
    if (moi && !bloquee(curseur)) { c.fillStyle = COULEURS[couleur][0]; c.globalAlpha = Date.now() < pret ? .45 : 1; c.fillRect(px - d, py - d, t, t); c.globalAlpha = 1; }
    c.strokeStyle = '#08090C'; c.lineWidth = 4; c.strokeRect(px - d, py - d, t, t);
    c.strokeStyle = '#fff'; c.lineWidth = 2; c.strokeRect(px - d, py - d, t, t);
  }
}
const bloquee = (p) => etat && zone && etat.zoneFermee && p.x >= zone.x && p.x < zone.x + zone.l && p.y >= zone.y && p.y < zone.y + zone.l;

/* Souris, doigts et clavier */
const doigts = new Map(); let depart = null, pince = 0, glisse = false;
vue.onpointerdown = (e) => {
  try { vue.setPointerCapture(e.pointerId); } catch {}
  if (dessinSelection && e.button === 0) {
    const p = caseEn(e.clientX, e.clientY); if (!p) return;
    selectionDessin = { x: p.x, y: p.y, l: 1, h: 1, pointer: e.pointerId }; doigts.set(e.pointerId, { x: e.clientX, y: e.clientY }); redessine(); return;
  }
  doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (gomme && doigts.size === 1 && e.button === 0) { gomme.a = gomme.b = bornee(e); gomme.trace = true; texteGomme(); redessine(); return; }
  if (gomme) gomme.trace = false;
  if (doigts.size === 1) { depart = { x: e.clientX, y: e.clientY, b: e.button }; glisse = false; } else { glisse = true; pince = ecart(); }
};
const ecart = () => { const [a, b] = [...doigts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
vue.onpointermove = (e) => {
  const d = doigts.get(e.pointerId);
  if (selectionDessin?.pointer === e.pointerId && d) {
    const p = caseEn(e.clientX, e.clientY);
    if (p) { selectionDessin.x0 = Math.min(selectionDessin.x, p.x); selectionDessin.y0 = Math.min(selectionDessin.y, p.y); selectionDessin.l = Math.abs(p.x - selectionDessin.x) + 1; selectionDessin.h = Math.abs(p.y - selectionDessin.y) + 1; }
    return redessine();
  }
  if (gomme && gomme.trace && d) { gomme.b = bornee(e); texteGomme(); return redessine(); }
  if (d) {
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!glisse && Math.hypot(e.clientX - depart.x, e.clientY - depart.y) > 6) { glisse = true; vue.classList.add('tire'); ox += d.x - depart.x; oy += d.y - depart.y; }
    d.x = e.clientX; d.y = e.clientY;
    if (glisse) {
      ox += dx / doigts.size; oy += dy / doigts.size; bouge = true;
      if (doigts.size === 2) { const n = ecart(), [a, b] = [...doigts.values()]; zoom(n / (pince || n), (a.x + b.x) / 2, (a.y + b.y) / 2); pince = n; }
      borner();
    }
  }
  if (e.pointerType === 'mouse' && !gomme) viser(caseEn(e.clientX, e.clientY));
};
vue.onpointerup = vue.onpointercancel = (e) => {
  if (selectionDessin?.pointer === e.pointerId) {
    doigts.delete(e.pointerId); selectionDessin.pointer = null;
    if (e.type === 'pointercancel') { selectionDessin = null; return redessine(); }
    if (selectionDessin.l > 64 || selectionDessin.h > 64) { selectionDessin = null; dire('Un dessin ne peut pas dépasser 64 × 64 cases.'); return redessine(); }
    selectionDessin.x = selectionDessin.x0 ?? selectionDessin.x; selectionDessin.y = selectionDessin.y0 ?? selectionDessin.y;
    panneau(true);
    if (dessinSelectionType === 'protection') { $('f-protection').hidden = false; $('x-protection-nom').focus(); }
    else { $('f-save-dessin').hidden = false; $('x-dessin-nom').focus(); }
    return redessine();
  }
  if (gomme && gomme.trace) { gomme.trace = false; doigts.delete(e.pointerId); return; }
  const clic = e.type === 'pointerup' && doigts.size === 1 && !glisse; doigts.delete(e.pointerId);
  if (!doigts.size) vue.classList.remove('tire');
  if (!clic || gomme) return;
  const p = caseEn(e.clientX, e.clientY); if (!p) return;
  if (cible) { const type = cible; finMode(); ordre('lancer', { type, ...p }); return; }
  viser(p);
  if (depart.b === 2) { const c = toile[p.y * L + p.x]; if (c < 16) choisir(c); return; }
  if (depart.b !== 0) return;
  // De trop loin on viserait mal : le premier clic rapproche.
  if (z < 7) return aller(p.x, p.y, 16);
  poser(p);
};
vue.onpointerleave = () => { if (!doigts.size) viser(null, true); };
vue.oncontextmenu = (e) => e.preventDefault();
vue.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .0016), e.clientX, e.clientY); if (!gomme) viser(caseEn(e.clientX, e.clientY)); }, { passive: false });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (dessinSelection || selectionDessin) { dessinSelection = false; selectionDessin = null; $('f-save-dessin').hidden = $('f-protection').hidden = true; redessine(); } else if (!$('film').hidden) fermerFilm(); else if (gomme || cible) finMode(); else panneau(false); return; }
  if (document.activeElement !== vue) return;
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (d) {
    e.preventDefault(); const p = curseur || { x: 100, y: 60 };
    viser({ x: Math.min(L - 1, Math.max(0, p.x + d[0])), y: Math.min(HT - 1, Math.max(0, p.y + d[1])) });
    const sx = ox + curseur.x * z, sy = oy + curseur.y * z; if (sx < 40 || sy < 90 || sx > lx - 40 || sy > ly - 160) aller(curseur.x, curseur.y, z);
  } else if (e.key === 'Enter' && curseur && !e.repeat) poser(curseur);
  else if (e.key === '+') zoom(1.4); else if (e.key === '-') zoom(1 / 1.4);
});

/* Qui a posé ce pixel */
let infoT, infoN = 0, infoId = 0;
function viser(p, garde) {
  if (p && curseur && p.x === curseur.x && p.y === curseur.y) return;
  curseur = p; redessine(); if (garde) return;
  clearTimeout(infoT); const n = ++infoN;
  if (!p || toile[p.y * L + p.x] === VIDE) { $('info').hidden = true; return; } // case vide : rien à demander au bot
  infoT = setTimeout(async () => {
    const r = await fetch(`${API}/pixel?i=${p.y * L + p.x}&passe=${passe}`).then((r) => r.json()).catch(() => ({}));
    if (n !== infoN) return;
    $('info').hidden = !r.nom; if (!r.nom) return;
    infoId = r.id; $('info').style.setProperty('--c', r.e ? EQUIPES[r.e].c : '#6E76FF');
    $('in-nom').textContent = r.nom;
    $('in-dep').textContent = `${r.e ? EQUIPES[r.e].nom : 'Météorite'} · ${p.x}, ${p.y}${r.simule ? ' · simulé' : ''}`;
    $('in-annule').hidden = !compte.staff || !r.id;
  }, 220);
}

/* Actions */
const jeton = () => localStorage.getItem(TOKEN_KEY) || '';
async function envoyer(url, d = {}) {
  try {
    const r = await fetch(API + url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jeton()}` }, body: JSON.stringify(d) });
    return { ok: r.ok, code: r.status, ...(await r.json()) };
  } catch { return { ok: false, code: 0, erreur: 'Le serveur ne répond pas.' }; }
}
let toastT;
function dire(t, ms = 2600) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, ms); }
async function poser(p) {
  if (!etat || !etat.existe) return dire('Aucune guerre en cours.');
  if (etat.finie) return dire('La guerre est terminée.');
  if (!moi) return entrer();
  if (enCours) return;
  if (!etat.commencee) return dire('La guerre n\'a pas encore commencé.');
  if (bloquee(p)) return dire('Cette zone est confinée.');
  if (Date.now() < pret) return dire(`Encore ${Math.ceil((pret - Date.now()) / 1000)} s à attendre.`);
  enCours = true; const r = await envoyer('/poser', { i: p.y * L + p.x, c: couleur, l: L }); enCours = false;
  if (r.attente) { pret = Date.now() + r.attente; delai = r.ok ? r.attente : delai; }
  if (r.code === 401) { moi = null; deconnecte(); return entrer(); }
  if (!r.ok) return dire(r.erreur || 'Le pixel n\'a pas été posé.');
  moi.n = r.n; voirTerritoires(false); son(); pops.push({ ...p, t: performance.now(), c: COULEURS[couleur][0] }); redessine();
}
function choisir(c) { couleur = c; document.querySelectorAll('#palette button').forEach((b, k) => b.setAttribute('aria-pressed', k === c)); redessine(); }
COULEURS.forEach(([h, nom], k) => {
  const b = document.createElement('button'); b.style.setProperty('--c', h); b.title = nom; b.setAttribute('aria-label', nom);
  b.onclick = () => { choisir(k); voirTerritoires(false); }; $('palette').append(b);
});

/* Son : un seul, pixel.wav, quand on pose soi-même un pixel. */
let ac = null, muet = localStorage.getItem('pw-muet') === '1', clic = null;
function ouvrirSon() {
  if (!ac) { ac = new AudioContext(); fetch('pixel.wav').then((r) => r.arrayBuffer()).then((b) => ac.decodeAudioData(b)).then((b) => { clic = b; }).catch(() => {}); }
  if (ac.state === 'suspended') ac.resume();
}
for (const e of ['pointerdown', 'keydown']) addEventListener(e, ouvrirSon, { capture: true });
function son() {
  if (muet || !clic || ac.state !== 'running') return;
  const s = ac.createBufferSource(), g = ac.createGain(); s.buffer = clic; g.gain.value = .65; s.connect(g).connect(ac.destination); s.start();
}
function boutonSon() { $('v-son').textContent = muet ? 'Son coupé' : 'Son activé'; $('v-son').setAttribute('aria-pressed', !muet); }
$('v-son').onclick = () => { muet = !muet; localStorage.setItem('pw-muet', muet ? '1' : '0'); boutonSon(); son(); }; boutonSon();

/* Bandeau d'annonce : une à la fois, les suivantes attendent leur tour. */
const ICONES = {
  breche: ['....#......', '..#...##...', '...####..#.', '.#######...', '..###.####.', '.###...###.', '..###.####.', '.########..', '#..#####...', '...##...#..', '.#....#....'],
  meteorite: ['.........##', '.......##.#', '......#..#.', '....##..##.', '..#####.#..', '.#######...', '.##.####...', '.#######...', '.####.##...', '..#####....', '...###.....'],
  pluie: ['...#.......', '..#......#.', '##......#..', '##....##...', '......##...', '...#.......', '..#......#.', '##......#..', '##....##...', '......##...', '...........'],
  seisme: ['...........', '.....#.....', '.....#.....', '....#.#....', '.#..#.#..#.', '#.#.#.#.#.#', '...##.##...', '....#.#....', '......#....', '......#....', '...........'],
  panne: ['......##...', '.....##....', '....##.....', '...##......', '..#######..', '.....###...', '....##.....', '...##......', '..##.......', '..#........', '...........'],
  ruee: ['...........', '#....#.....', '##...##....', '.##...##...', '..##...##..', '...##...##.', '..##...##..', '.##...##...', '##...##....', '#....#.....', '...........'],
  ogive: ['.....#.....', '....###....', '....###....', '...#####...', '...#####...', '...#####...', '...#####...', '..#######..', '.##.###.##.', '.#..###..#.', '....#.#....'],
  trounoir: ['...#####...', '..#.....#..', '.#..###..#.', '#..#...#..#', '#.#..#..#.#', '#.#.###.#.#', '#.#..#..#.#', '#..#...#..#', '.#..###..#.', '..#.....#..', '...#####...'],
  marque: ['...........', '###.....###', '###.....###', '.###...###.', '.###...###.', '..###.###..', '..###.###..', '...#####...', '...#####...', '....###....', '.....#.....'],
  frenesie: ['...........', '...#...#...', '.#..#...#..', '..#..#...#.', '...#..#...#', '....#..#...', '...#..#...#', '..#..#...#.', '.#..#...#..', '...#...#...', '...........'],
  perso: ['.....#.....', '.....#.....', '....###....', '....###....', '###########', '.#########.', '..#######..', '..#######..', '..###.###..', '.###...###.', '.#.......#.'],
  strategique: ['.#.........', '.########..', '.########..', '.######....', '.########..', '.########..', '.#.........', '.#.........', '.#.........', '###........', '...........'],
};
const icone = (t) => `<svg viewBox="0 0 11 11" shape-rendering="crispEdges" aria-hidden="true">${ICONES[t].map((l, y) => [...l].map((q, x) => (q === '#' ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : '')).join('')).join('')}</svg>`;
const file = []; let bandeauT = 0;
function annonce(a) {
  if (!$('entree').hidden || leve) return;
  if (a.genre === 'info') { const k = file.findIndex((x) => x.genre === 'info'); if (k >= 0) file.splice(k, 1); }
  file.push(a); if (file.length > 6) file.shift(); if (!bandeauT) suivante();
}
function suivante() {
  const a = file.shift(), b = $('bandeau'); if (!a) { bandeauT = 0; b.hidden = true; document.body.classList.remove('annonce'); return; }
  const ms = a.genre === 'staff' ? Math.min(10000, 5500 + a.titre.length * 35) : a.genre === 'info' ? 2400 : 3800;
  const coul = a.genre === 'gain' ? EQUIPES[a.e].c : a.genre === 'staff' ? '#5059E0' : a.genre === 'info' ? '#1B1E28' : EVTS[a.type].c;
  b.hidden = true; b.className = a.genre; b.style.setProperty('--c', coul); b.style.setProperty('--d', `${ms}ms`);
  const k = cadre(); b.style.paddingLeft = `${k.x}px`; b.style.paddingRight = `${Math.max(16, lx - k.x - k.l)}px`;
  $('ba-img').innerHTML = a.genre === 'gain' ? `<img class="perso" src="/ressources/maintenance/dept-${EQUIPES[a.e].art}.webp" alt="">` : a.genre === 'staff' ? '<img class="logo" src="/ressources/voidline-logo-white-96.png" alt="">' : a.type ? icone(a.type) : '';
  $('ba-sur').textContent = a.genre === 'staff' ? 'Annonce du staff' : ''; $('ba-titre').textContent = a.titre; $('ba-texte').textContent = a.texte;
  void b.offsetWidth; b.hidden = false; document.body.classList.add('annonce');
  bandeauT = setTimeout(() => { b.classList.add('sort'); bandeauT = setTimeout(suivante, 320); }, ms);
}

/* Entrée */
EQUIPES.slice(1, 5).forEach((e, k) => {
  const l = document.createElement('label'); l.style.setProperty('--c', e.c);
  l.innerHTML = `<input type="radio" name="dep" value="${k + 1}"><img src="/ressources/maintenance/dept-${e.art}.webp" alt=""><span>${e.nom}<small>${e.mot}</small></span>`;
  $('choix').append(l);
});
let compte = { nom: '', staff: 0, choix: [] };
const connexion = () => { location.href = `${SERVEUR}/auth/discord/login?return_to=${encodeURIComponent('/pixelwar/')}`; };
function deconnecte() { localStorage.removeItem(TOKEN_KEY); compte = { nom: '', staff: 0, choix: [] }; $('b-connexion').hidden = false; $('b-staff').hidden = true; }
function entrer() {
  if (cachee) return;
  const c = !!compte.nom; $('entree').hidden = false; $('err').textContent = ''; $('go').textContent = c ? 'Rejoindre la guerre' : 'Se connecter avec Discord';
  $('qui').textContent = !c ? 'Connecte-toi pour jouer avec ton département.' : compte.choix.length === 1 ? `${compte.nom}, tu joues pour le département de ton personnage.` : `${compte.nom}, choisis ton département. Tu ne pourras plus en changer pendant cette guerre.`;
  document.querySelectorAll('[name=dep]').forEach((i) => { const ok = c && compte.choix.includes(+i.value); i.disabled = !ok; i.parentElement.classList.toggle('non', c && !ok); if (ok && compte.choix.length === 1) i.checked = true; });
}
async function identifier() {
  $('ca-staff').hidden = !!jeton();
  if (!jeton()) { $('b-connexion').hidden = false; if (etat && etat.existe && !etat.finie) entrer(); return; }
  const r = await envoyer('/moi');
  if (r.code === 401) { deconnecte(); $('ca-staff').hidden = false; if (etat && etat.existe && !etat.finie) entrer(); return; }
  if (!r.ok) { setTimeout(identifier, 4000); return; }
  compte = r; sondageVote = r.sondageVote; voteProtection = r.voteProtection; $('b-connexion').hidden = true; $('b-staff').hidden = !r.staff;
  if (r.passe && r.passe !== passe) { passe = r.passe; if (cachee) { flux.close(); return connecter(); } }
  voletsVisibles(); afficherProtectionVote(etat && etat.protectionVote); $('x-libre').textContent = r.joueur && r.joueur.libre ? 'Attendre comme les autres' : 'Poser sans attendre';
  if (r.joueur) installer(r.joueur); else if (etat && etat.existe && !etat.finie) entrer();
}
$('b-connexion').onclick = connexion; $('voir').onclick = () => { $('entree').hidden = true; };
function installer(j) {
  moi = j; pret = Date.now() + j.attente; document.body.style.setProperty('--moi', EQUIPES[j.e].c);
  $('entree').hidden = true; choisir(2 + j.e * 2); classement(); afficherSondage(etat && etat.sondage); afficherProtectionVote(etat && etat.protectionVote);
}
$('v-guide').onclick = () => { guideVisible = !guideVisible; $('v-guide').setAttribute('aria-pressed', guideVisible); redessine(); };
$('v-guide-opacity').oninput = () => { guideOpacite = +$('v-guide-opacity').value; redessine(); };
function recevoirGuide(d) {
  dessinGuide = null; $('v-guide').hidden = !d; $('v-guide-opacity').hidden = !d;
  if (d) {
    const c = document.createElement('canvas'); c.width = d.w; c.height = d.h;
    const g = c.getContext('2d'), image = g.createImageData(d.w, d.h), pixels = octets(d.pixels);
    for (let i = 0; i < pixels.length; i++) {
      if (pixels[i] === VIDE) continue;
      const [r, v, b] = PAL[pixels[i]]; image.data.set([r, v, b, 255], i * 4);
    }
    g.putImageData(image, 0, 0); dessinGuide = { ...d, canvas: c };
    guideOpacite = d.opacite; $('v-guide-opacity').value = guideOpacite; guideVisible = true;
    $('v-guide').setAttribute('aria-pressed', true);
  }
  redessine();
}
async function voterSondage(i) {
  if (!moi) return entrer();
  const r = await envoyer('/sondage/voter', { choix: i });
  if (!r.ok) return dire(r.erreur || 'Impossible d’enregistrer ton vote.');
  sondageVote = { id: r.id, choix: i }; afficherSondage(etat && etat.sondage);
}
function afficherSondage(s) {
  const panneauSondage = $('sondage');
  if (!s) {
    clearTimeout(sondageFinT); clearTimeout(sondageCacheT); sondageFinT = sondageCacheT = 0; sondageFinId = ''; sondageCle = '';
    panneauSondage.classList.remove('pixel-disparait'); panneauSondage.hidden = true; return;
  }
  if (!s.ouvert && sondageFinId === s.id && panneauSondage.hidden) return;
  if (s.ouvert && sondageFinId) {
    clearTimeout(sondageFinT); clearTimeout(sondageCacheT); sondageFinT = sondageCacheT = 0; sondageFinId = '';
    panneauSondage.classList.remove('pixel-disparait');
  }
  panneauSondage.hidden = false;
  $('sondage-q').textContent = s.question;
  const cle = JSON.stringify([s.id, s.options]);
  if (cle !== sondageCle) {
    sondageCle = cle; const conteneur = $('sondage-choix');
    conteneur.replaceChildren(...s.options.map((option, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.onclick = () => voterSondage(i); return b;
    }));
  }
  const dejaVote = sondageVote?.id === s.id, total = s.votes.reduce((a, b) => a + b, 0);
  [...$('sondage-choix').children].forEach((b, i) => {
    b.textContent = `${s.options[i]} · ${nb(s.votes[i])}`;
    b.disabled = !moi || !s.ouvert || dejaVote;
    b.setAttribute('aria-pressed', dejaVote && sondageVote.choix === i);
  });
  $('sondage-resultat').textContent = s.ouvert ? (dejaVote ? `Ton vote est enregistré · ${total} vote${total === 1 ? '' : 's'}` : moi ? `${total} vote${total === 1 ? '' : 's'} · un vote par joueur` : 'Connecte-toi et rejoins la guerre pour voter.') : `Sondage terminé · ${total} vote${total === 1 ? '' : 's'}`;
  if (!s.ouvert && sondageFinId !== s.id) {
    clearTimeout(sondageFinT); clearTimeout(sondageCacheT); panneauSondage.classList.remove('pixel-disparait'); sondageFinId = s.id;
    sondageFinT = setTimeout(() => {
      if (sondageFinId !== s.id) return;
      panneauSondage.classList.add('pixel-disparait');
      sondageCacheT = setTimeout(() => {
        if (sondageFinId !== s.id) return;
        panneauSondage.hidden = true; panneauSondage.classList.remove('pixel-disparait'); sondageCle = '';
        sondageCacheT = 0;
      }, 650);
    }, 3000);
  }
}
async function voterProtection(oui) {
  if (!moi) return entrer();
  const id = etat?.protectionVote?.id; if (!id || voteProtectionEnCours) return;
  voteProtectionEnCours = true; afficherProtectionVote(etat.protectionVote);
  try {
    const r = await envoyer('/protection/voter', { oui });
    if (!r.ok) {
      if (r.code === 409) {
        const m = await envoyer('/moi');
        if (m.ok) voteProtection = m.voteProtection;
      }
      return dire(r.erreur || 'Impossible d’enregistrer ton vote.');
    }
    voteProtection = { id, oui };
  } finally {
    voteProtectionEnCours = false; afficherProtectionVote(etat && etat.protectionVote);
  }
}
function afficherProtectionVote(p) {
  $('protection-vote').hidden = !p;
  if (!p) return;
  const dejaVote = voteProtection?.id === p.id;
  $('protection-vote-q').textContent = `Protéger « ${p.nom} » ?`;
  $('protection-vote-details').textContent = `Zone proposée : ${p.taille} × ${p.taille} cases à ${p.px}, ${p.py}.`;
  $('protection-vote-oui').disabled = $('protection-vote-non').disabled = voteProtectionEnCours || !moi || dejaVote;
  $('protection-vote-oui').setAttribute('aria-pressed', !!(dejaVote && voteProtection.oui));
  $('protection-vote-non').setAttribute('aria-pressed', !!(dejaVote && !voteProtection.oui));
  const info = !compte.nom ? 'Connecte-toi avec Discord pour voter.' : !moi ? 'Rejoins la guerre pour voter.' : dejaVote ? 'Ton vote est enregistré sur ton compte.' : 'Un vote par compte Discord.';
  $('protection-vote-resultat').textContent = `${p.oui} oui · ${p.non} non · clôture manuelle par le propriétaire · ${info}`;
}
$('protection-vote-oui').onclick = () => voterProtection(true);
$('protection-vote-non').onclick = () => voterProtection(false);
document.addEventListener('visibilitychange', () => { if (!document.hidden && jeton() && etat?.protectionVote) identifier(); });
$('entree').firstElementChild.onsubmit = async (ev) => {
  ev.preventDefault(); if (!compte.nom) return connexion();
  const choix = document.querySelector('[name=dep]:checked'); if (!choix) { $('err').textContent = 'Choisis un département.'; return; }
  $('go').disabled = true; const r = await envoyer('/entrer', { equipe: +choix.value }); $('go').disabled = false;
  if (!r.ok) { $('err').textContent = r.erreur || 'Impossible de rejoindre la guerre.'; return; }
  installer(r); vue.focus();
};

/* Panneaux */
function classement() {
  if (!etat) return;
  const max = Math.max(1, ...etat.scores);
  const l = etat.scores.map((s, k) => ({ s, e: k + 1 })).sort((a, b) => b.s - a.s);
  $('rang').innerHTML = l.map((q, k) => `<li class="${moi && moi.e === q.e ? 'moi' : ''}" style="--c:${EQUIPES[q.e].c}"><em>${k + 1}</em><span>${EQUIPES[q.e].nom}</span><strong>${nb(q.s)}</strong><i style="width:${q.s / max * 100}%"></i></li>`).join('');
}
function duree(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), d = (n) => String(n).padStart(2, '0');
  return h ? `${h} h ${d(m)}` : `${m}:${d(s % 60)}`;
}
function afficherDerniereHeure() {
  const active = !!(etat?.derniereHeure && !etat.finie), panneauFinal = $('derniere-heure');
  document.body.classList.toggle('derniere-heure', active);
  panneauFinal.hidden = !active;
  if (!active) { derniereHeureScores = ''; return; }
  $('dh-temps').textContent = duree(etat.derniereHeureFin - maintenant());
  const cle = JSON.stringify(etat.scores);
  if (cle === derniereHeureScores) return;
  derniereHeureScores = cle;
  const max = Math.max(1, ...etat.scores), l = etat.scores.map((score, i) => ({ score, i })).sort((a, b) => b.score - a.score);
  $('dh-equipes').replaceChildren(...l.map(({ score, i }, rang) => {
    const li = document.createElement('li'); li.style.setProperty('--dh-couleur', EQUIPES[i + 1].c);
    const no = document.createElement('span'); no.textContent = String(rang + 1).padStart(2, '0');
    const nom = document.createElement('b'); nom.textContent = EQUIPES[i + 1].nom;
    const pts = document.createElement('strong'); pts.textContent = nb(score);
    const barre = document.createElement('i'); barre.style.width = `${score / max * 100}%`;
    li.append(no, nom, pts, barre); return li;
  }));
}
function horloge() {
  if (!etat) return;
  const avant = etat.existe && !etat.commencee;
  $('t-nom').textContent = !etat.existe || etat.finie ? 'Guerre' : avant ? 'Début dans' : 'Fin dans';
  $('temps').textContent = !etat.existe ? 'Fermée' : etat.finie ? 'Terminée' : avant ? duree(etat.debut - maintenant()) : duree(etat.fin - (etat.pause || Date.now() + decal));
  const a = pret - Date.now();
  $('attente').hidden = etat.existe && !avant;
  if (!etat.existe) { $('at-titre').textContent = 'Aucune guerre en cours'; $('at-temps').textContent = ''; $('at-texte').textContent = 'La prochaine sera annoncée sur le Discord.'; }
  else if (avant) { $('at-titre').textContent = 'La guerre commence dans'; $('at-temps').textContent = duree(etat.debut - maintenant()); $('at-texte').textContent = new Date(etat.debut).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }); }
  $('pret').textContent = !etat.existe ? 'Fermé' : avant ? 'Bientôt' : etat.finie ? 'Terminé' : etat.pause ? 'En pause' : a > 0 ? `${Math.ceil(a / 1000)} s` : 'Prêt';
  $('aide').textContent = !etat.existe ? 'Aucune guerre en cours' : avant ? 'La toile ouvre au début de la guerre' : etat.finie ? 'Regarde le timelapse' : etat.pause ? 'Le staff a mis la partie en pause' : a > 0 ? 'avant ton prochain pixel' : moi && moi.n ? `${nb(moi.n)} pixel${moi.n > 1 ? 's' : ''} posé${moi.n > 1 ? 's' : ''}` : 'Choisis une couleur, puis clique sur la toile';
  $('jauge').style.transform = `scaleX(${a > 0 ? 1 - Math.min(1, a / delai) : 1})`;
  afficherDerniereHeure(); alertes(); if (!$('staff').hidden) panneauStaff();
}
setInterval(() => { horloge(); }, 200);
function alertes() {
  const l = Object.keys(EVTS).filter((t) => actif(t) && !(t === 'meteorite' && actif('pluie')));
  const z0 = $('alertes'), cle = l.join();
  if (z0.dataset.cle !== cle) {
    z0.dataset.cle = cle; z0.replaceChildren(...l.map((t) => {
      const d = document.createElement('div'); d.className = 'al'; d.dataset.t = t; d.style.setProperty('--c', EVTS[t].c);
      d.innerHTML = `<div><b></b><span></span></div>${EVTS[t].lieu ? '<button>Y aller</button>' : ''}`;
      d.querySelector('b').textContent = actif(t).nom || EVTS[t].nom;
      if (EVTS[t].lieu) d.lastChild.onclick = () => { const e = actif(t); if (e) aller(e.x, e.y, Math.max(6, Math.min(20, 380 / (2 * e.r)))); };
      return d;
    }));
  }
  for (const d of z0.children) {
    const t = d.dataset.t, e = actif(t), r = duree(e.fin - maintenant());
    d.querySelector('span').textContent = t === 'breche' ? `${e.reste} case${e.reste > 1 ? 's' : ''} · ${r}` : t === 'strategique' ? `${meneur(e)} · ${r}` : r;
  }
}
function meneur({ x, y, r }) {
  const s = [0, 0, 0, 0, 0, 0]; for (let b = y - r; b <= y + r; b++) for (let a = x - r; a <= x + r; a++) if (a >= 0 && b >= 0 && a < L && b < HT) s[equipe[b * L + a]]++;
  const q = s.slice(1, 5), m = Math.max(...q); return m && q.filter((v) => v === m).length === 1 ? `${EQUIPES[q.indexOf(m) + 1].nom} mène` : 'Égalité';
}

/* Panneau staff */
let joueursT, volet = 'evts';
// Quand le propriétaire se réserve les commandes, « Gérer » redescend à « Modérer ».
const droits = () => (compte.staff === 2 && etat && etat.reserve ? 1 : compte.staff);
function voletsVisibles() {
  const n = droits(); document.querySelectorAll('#volets button').forEach((b) => { b.hidden = b.dataset.v === 'moi' ? n < 3 : n < 2 && b.dataset.v !== 'gens'; });
  $('outils-dessins').hidden = $('outil-sondage').hidden = n < 2;
  $('outil-protection').hidden = n < 2; $('protection-owner').hidden = n < 3;
  if (!$('staff').hidden && n < 2 && volet !== 'gens') ouvrirVolet('gens');
}
function panneau(o) {
  $('staff').hidden = !o; document.body.classList.toggle('gere', o); $('b-staff').setAttribute('aria-expanded', o); clearInterval(joueursT);
  if (o) { finMode(); if (droits() < 2) volet = 'gens'; $('delai').value = etat ? etat.delai / 1000 : 5; panneauStaff(); ouvrirVolet(volet); }
  if (!bouge) entiere(); redessine();
}
$('b-staff').onclick = () => panneau($('staff').hidden);
function ouvrirVolet(v) {
  volet = v; clearInterval(joueursT);
  document.querySelectorAll('#volets button').forEach((b) => { b.setAttribute('aria-pressed', b.dataset.v === v); $('v-' + b.dataset.v).hidden = b.dataset.v !== v; });
  if (v !== 'evts') { chargerJoueurs(); joueursT = setInterval(chargerJoueurs, 2000); }
}
document.querySelectorAll('#volets button').forEach((b) => { b.onclick = () => ouvrirVolet(b.dataset.v); });
function mettre(id, t) { if (!$(id).classList.contains('sur') && $(id).textContent !== t) $(id).textContent = t; }
const maintenant = () => (etat && etat.pause) || Date.now() + decal;
const actif = (t) => etat && (t === 'breche' ? etat.breche : etat.evts.find((e) => e.type === t));
for (const [t, v] of Object.entries(EVTS).filter(([t]) => t !== 'perso')) {
  const li = document.createElement('li'); li.dataset.t = t;
  li.innerHTML = `<div><b>${v.nom}</b><small>${v.quoi}</small></div>${v.lieu ? `<button data-vise aria-label="Viser : ${v.nom}">Viser</button>` : '<i></i>'}<button data-go aria-label="Lancer : ${v.nom}">Lancer</button>`;
  $(v.ex ? 'exclu' : 'evts').append(li);
}
$('evts').onclick = $('exclu').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return; const type = b.closest('li').dataset.t;
  if ('vise' in b.dataset) return viserEvt(type);
  ordre(actif(type) ? 'arreter' : 'lancer', { type });
};
function panneauStaff() {
  if (!etat || $('staff').hidden) return;
  let plein = 0; for (let i = 0; i < L * HT; i++) if (toile[i] !== VIDE) plein++;
  mettre('c-ligne', nb(etat.enLigne)); mettre('c-rempli', `${(plein / L / HT * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`);
  $('f-guerre').hidden = etat.existe && !etat.finie; $('f-delai').hidden = !$('f-guerre').hidden;
  $('v-partie').querySelector('.col').hidden = !$('f-guerre').hidden; $('s-simules').hidden = !etat.dev;
  mettre('p-partie', !etat.existe ? 'Aucune guerre programmée.' : etat.finie ? 'La guerre est terminée.' : !etat.commencee ? `Début dans ${duree(etat.debut - maintenant())}.` : `${etat.pause ? 'En pause' : 'En cours'}, il reste ${duree(etat.fin - maintenant())}.`);
  mettre('s-pause', etat.pause ? 'Reprendre' : 'Mettre en pause');
  mettre('s-derniere-heure', etat.derniereHeure ? 'Désactiver l’interface de la dernière heure' : 'Activer l’interface de la dernière heure');
  $('s-derniere-heure').setAttribute('aria-pressed', !!etat.derniereHeure);
  $('s-derniere-heure').disabled = !etat.existe || etat.finie;
  mettre('s-auto', etat.auto ? 'Couper les événements automatiques' : 'Activer les événements automatiques');
  mettre('s-zone', etat.zoneFermee ? 'Ouvrir la zone centrale' : 'Confiner la zone centrale');
  mettre('s-simules', etat.simules ? 'Couper les joueurs simulés' : 'Ajouter des joueurs simulés');
  voletsVisibles();
  mettre('x-etat', etat.couverte ? 'Le jeu est caché. Les joueurs voient la page d\'attente, seul le staff peut jouer.' : 'Le jeu est ouvert à tous.');
  mettre('x-cacher', etat.couverte ? 'Ouvrir la Pixel War à tous' : 'Cacher le jeu aux joueurs'); mettre('x-reserver', etat.reserve ? 'Rendre les commandes au staff' : 'Réserver les commandes à toi seul');
  mettre('x-dim', `La toile fait ${L} × ${HT}, remplie à ${(plein / L / HT * 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %. 400 × 400 au plus. Ce qui est ajouté ne peut pas être retiré.`);
  if (volet === 'moi') montrerModeles();
  for (const li of document.querySelectorAll('#evts li,#exclu li')) {
    const a = actif(li.dataset.t), v = EVTS[li.dataset.t], go = li.querySelector('[data-go]'), vi = li.querySelector('[data-vise]');
    li.className = a ? 'on' : ''; go.textContent = a ? 'Arrêter' : 'Lancer'; if (vi) vi.hidden = !!a;
    li.querySelector('small').textContent = a ? `En cours, ${duree(a.fin - maintenant())}` : v.quoi;
  }
}
// Les actions qui effacent demandent un deuxième clic.
function confirme(b) {
  if (!b.dataset.sur || b.classList.contains('sur')) { clearTimeout(b.t); if (b.dataset.sur) { b.classList.remove('sur'); b.textContent = b.avant; } return true; }
  b.avant = b.textContent; b.classList.add('sur'); b.textContent = b.dataset.sur;
  b.t = setTimeout(() => { b.classList.remove('sur'); b.textContent = b.avant; }, 3500); return false;
}
async function ordre(a, d) { const r = await envoyer(`/staff/${a}`, d); if (!r.ok) dire(r.erreur || 'Action refusée.'); else if (r.dit) dire(r.dit); return r; }
document.querySelectorAll('#staff [data-a]').forEach((b) => {
  b.onclick = () => { if (confirme(b)) ordre(b.dataset.a, b.dataset.h ? { h: +b.dataset.h } : {}); };
});
$('f-delai').onsubmit = async (e) => { e.preventDefault(); const s = +$('delai').value; await ordre('delai', { s }); };
$('f-guerre').onsubmit = async (e) => {
  e.preventDefault(); const d = $('g-debut').value;
  await ordre('programmer', { debut: d ? new Date(d).getTime() : 0, heures: +$('g-heures').value, s: +$('g-delai').value });
};
$('f-annonce').onsubmit = async (e) => { e.preventDefault(); if ((await ordre('annonce', { texte: $('annonce').value })).ok) $('annonce').value = ''; };

/* Onglet du propriétaire */
let modeles = [], texteLu = false, dessinsStaff = [], dessinGuideId = null, dessinsCle = '';
function afficherProtections(l) {
  const cle = JSON.stringify(l || []); if (cle === protectionsCle) return; protectionsCle = cle;
  const u = $('protections');
  u.replaceChildren(...(l || []).map((p) => {
    const li = document.createElement('li'); li.innerHTML = '<div><b></b><small></small></div><button data-off>Pause</button><button data-delete data-sur="Confirmer">Supprimer</button>';
    li.querySelector('b').textContent = p.nom; li.querySelector('small').textContent = `${p.taille} × ${p.taille} · ${p.active ? 'active' : `inactive${p.reprise ? ` jusqu’à ${new Date(p.reprise).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}` : ''}`}`;
    const [off, del] = li.querySelectorAll('button'); off.textContent = p.active ? 'Désactiver' : 'Désactivée'; off.disabled = !p.active; off.onclick = () => ordre('protectionOff', { id: p.id, minutes: +$('x-protection-minutes').value });
    del.onclick = async () => { if (confirme(del)) { await ordre('protectionSupprimer', { id: p.id }); afficherProtections(etat?.protections); } };
    return li;
  }));
  if (!l?.length) { const li = document.createElement('li'); li.innerHTML = '<div><small>Aucune œuvre protégée.</small></div>'; u.append(li); }
}
function montrerDessins(l, guide) {
  dessinsStaff = l || []; dessinGuideId = guide && guide.id;
  const cle = JSON.stringify([dessinsStaff, dessinGuideId]); if (cle === dessinsCle) return; dessinsCle = cle;
  const liste = $('dessins'), select = $('x-guide-dessin');
  liste.replaceChildren(); select.replaceChildren();
  for (const d of dessinsStaff) {
    const o = document.createElement('option'); o.value = d.id; o.textContent = `${d.nom} · ${d.w} × ${d.h}`; select.append(o);
    const li = document.createElement('li'); li.innerHTML = '<div><b></b><small></small></div><button data-show>Afficher</button><button data-delete>Supprimer</button>';
    li.querySelector('b').textContent = d.nom; li.querySelector('small').textContent = `${d.w} × ${d.h} pixels`;
    li.querySelector('[data-show]').onclick = () => { select.value = d.id; $('x-guide-x').value = selectionDessin?.x ?? 0; $('x-guide-y').value = selectionDessin?.y ?? 0; $('f-guide').hidden = false; $('x-guide-opacity').value = $('v-guide-opacity').value || 35; $('f-guide').requestSubmit(); };
    li.querySelector('[data-delete]').onclick = async (e) => { const b = e.currentTarget; if (confirme(b)) { await ordre('supprimerDessin', { id: d.id }); chargerJoueurs(); } };
    liste.append(li);
  }
  $('f-guide').hidden = !dessinsStaff.length;
  $('b-guide-off').hidden = !dessinGuideId;
}
function montrerModeles() {
  const a = actif('perso'), cle = JSON.stringify([modeles, a && a.nom]), u = $('modeles'); if (u.dataset.cle === cle) return; u.dataset.cle = cle;
  u.replaceChildren(...modeles.map((q) => {
    const li = document.createElement('li'), on = a && a.nom === q.nom; li.className = on ? 'on' : ''; li.innerHTML = '<div><b></b><small></small></div><button data-sup data-sur="Confirmer">Supprimer</button><button data-go></button>';
    li.querySelector('b').textContent = q.nom; li.querySelector('small').textContent = [`${q.s} s`, q.vitesse > 1 && `vitesse x${q.vitesse}`, q.points && `+${q.points} par pixel`, q.nuit && 'dans le noir'].filter(Boolean).join(', ');
    const [s, g] = li.querySelectorAll('button'); g.textContent = on ? 'Arrêter' : 'Lancer';
    g.onclick = () => (on ? ordre('arreter', { type: 'perso' }) : ordre('perso', { modele: q.id }));
    s.onclick = async () => { if (confirme(s)) { await ordre('supprimer', { modele: q.id }); chargerJoueurs(); } }; return li;
  }));
  if (!modeles.length) { const li = document.createElement('li'); li.innerHTML = '<div><small>Aucun pour l\'instant. Crée le premier juste en dessous.</small></div>'; u.append(li); }
}
$('f-texte').onsubmit = (e) => { e.preventDefault(); ordre('texte', { texte: $('x-texte').value }); };
$('b-capture-dessin').onclick = () => { dessinSelectionType = 'dessin'; dessinSelection = true; selectionDessin = null; $('f-save-dessin').hidden = $('f-protection').hidden = true; panneau(false); dire('Fais glisser sur la toile pour sélectionner le dessin.'); };
$('b-capture-protection').onclick = () => { dessinSelectionType = 'protection'; dessinSelection = true; selectionDessin = null; $('f-protection').hidden = $('f-save-dessin').hidden = true; panneau(false); dire('Sélectionne l’œuvre à soumettre au vote.'); };
$('b-protection-terminer').onclick = (e) => { if (confirme(e.currentTarget)) ordre('protectionTerminer'); };
$('f-save-dessin').onsubmit = async (e) => {
  e.preventDefault(); if (!selectionDessin) return;
  const { x, y, l: w, h } = selectionDessin, p = new Uint8Array(w * h).fill(VIDE);
  for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) { const c = toile[(y + b) * L + x + a]; p[b * w + a] = c < 16 ? c : VIDE; }
  let brut = ''; for (const c of p) brut += String.fromCharCode(c);
  const r = await ordre('dessin', { nom: $('x-dessin-nom').value, w, h, pixels: btoa(brut) });
  if (r.ok) { $('f-save-dessin').reset(); $('f-save-dessin').hidden = true; selectionDessin = null; chargerJoueurs(); redessine(); }
};
$('f-protection').onsubmit = async (e) => {
  e.preventDefault(); if (!selectionDessin) return;
  const { x, y, l: w, h } = selectionDessin;
  const r = await ordre('protectionDemander', { nom: $('x-protection-nom').value, x, y, w, h });
  if (r.ok) { $('f-protection').reset(); $('f-protection').hidden = true; selectionDessin = null; chargerJoueurs(); redessine(); }
};
$('b-protection-annuler').onclick = () => ordre('protectionAnnuler');
$('f-guide').onsubmit = async (e) => { e.preventDefault(); await ordre('guider', { id: $('x-guide-dessin').value, x: +$('x-guide-x').value, y: +$('x-guide-y').value, opacite: +$('x-guide-opacity').value }); };
$('b-guide-off').onclick = () => ordre('guideOff');
$('f-sondage').onsubmit = async (e) => {
  e.preventDefault(); const options = $('x-sondage-options').value.split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
  const r = await ordre('sondage', { question: $('x-sondage-q').value, options });
  if (r.ok) { $('f-sondage').reset(); }
};
$('b-sondage-close').onclick = () => ordre('fermerSondage');
$('f-creer').onsubmit = async (e) => {
  e.preventDefault(); const r = await ordre('creer', { nom: $('x-nom').value, texte: $('x-mot').value, s: +$('x-s').value, vitesse: +$('x-vit').value, points: +$('x-pts').value, nuit: $('x-nuit').checked });
  if (r.ok) { $('f-creer').reset(); chargerJoueurs(); }
};
$('f-grand').onsubmit = (e) => { e.preventDefault(); if (confirme($('x-grand'))) ordre('agrandir', { cote: $('x-cote').value, n: +$('x-taille').value }); };
$('f-points').onsubmit = (e) => { e.preventDefault(); ordre('points', { e: +$('x-dep').value, n: +$('x-n').value }); };
$('x-libre').onclick = async () => { const r = await ordre('sansattente', {}); if (r.ok) { pret = 0; $('x-libre').textContent = r.libre ? 'Attendre comme les autres' : 'Poser sans attendre'; } };

/* Page d'attente, tant que le jeu est caché aux joueurs */
let cachee = false, passe = '', premiere = 0;
EQUIPES.slice(1, 5).forEach((e) => { const li = document.createElement('li'); li.style.background = e.c; li.innerHTML = `<img src="/ressources/maintenance/dept-${e.art}.webp" alt="">`; $('ca-deps').append(li); });
$('ca-staff').onclick = connexion;
const grain = (w) => (w < 700 ? 13 : Math.max(22, Math.round(w / 90)));
function pixelsCache() { // chaque colonne monte plus ou moins haut, en gros pixels
  const c = $('ca-px'), w = c.clientWidth, h = c.clientHeight, p = grain(w); if (!w || !h) return; c.width = w; c.height = h; const g = c.getContext('2d');
  for (let a = 0; a * p < w; a++) { const e = EQUIPES[1 + Math.min(3, Math.floor(a * p / w * 4))].c; for (let b = 0; b * p < h; b++) if (Math.random() < (1 - b * p / h) ** 2.2) { g.fillStyle = e; g.fillRect(a * p, h - (b + 1) * p, p, p); } }
}
/* Ouverture à tous : les pixels du bas montent et remplissent l'écran, le V de
   Voidline s'y dessine, puis tout éclate depuis le centre et montre la toile. */
let leve = null; // révélation en cours : { fin }
// Chacun ne la voit qu'une fois, à l'ouverture ou à sa première visite ensuite.
const VUE = 'pw-ouverture-vue', dejaVue = () => { try { return localStorage.getItem(VUE) === '1'; } catch { return true; } };
const marquerVue = () => { try { localStorage.setItem(VUE, '1'); } catch { /* ignoré */ } };
function reveler(plein, apres) { // plein : écran couvert ; apres : fini
  if (leve) leve.fin();
  if (document.hidden || calme.matches) { plein(); return apres(); }
  const c = $('reveal'), w = c.width = innerWidth, h = c.height = innerHeight, g = c.getContext('2d'), p = grain(w), C = Math.ceil(w / p), R = Math.ceil(h / p), l = [];
  const mx = (C - 1) / 2, my = (R - 1) / 2, H = Math.round(Math.min(27, R * .55, C * .58)), k = H / 27, loin = Math.hypot(mx, my);
  const dansV = (a, b) => { const y = b - my + H / 2, d = Math.abs(a - mx), o = (H - 1 - y) * .42; return y >= 0 && y < H && d >= o - .5 && d < o + 6 * k; };
  for (let a = 0; a < C; a++) for (let b = 0; b < R; b++) {
    const e = Math.min(3, Math.max(0, Math.floor((a + (Math.random() - .5) * 3) / C * 4))), v = dansV(a, b), n = Math.random();
    l.push({ x: a * p, y: h - (R - b) * p, c: COULEURS[4 + e * 2 + (n < .16 ? 1 : 0)][0], v: v ? 1250 + (b - my + H / 2) / H * 450 : 0,
      a: (R - b) / R * 750 + Math.random() * 280, d: 2300 + Math.hypot(a - mx, b - my) / loin * 850 + Math.random() * 260 + (v ? 200 : 0) });
  }
  const t0 = performance.now(); let anim = 0, couvert = false, fini = false;
  const couvre = () => { if (!couvert) { couvert = true; plein(); } };
  const moi = { fin() { if (fini) return; fini = true; cancelAnimationFrame(anim); clearTimeout(t1); clearTimeout(t2); c.hidden = true; if (leve === moi) leve = null; } };
  const pas = () => {
    const t = performance.now() - t0; g.clearRect(0, 0, w, h);
    for (const q of l) {
      const s = Math.min(1, (t - q.a) / 170, 1 - (t - q.d) / 300); if (s <= 0) continue;
      const m = Math.ceil(p * s), o = Math.floor((p - m) / 2); g.fillStyle = q.v && t > q.v ? '#FFFFFF' : q.c; g.fillRect(q.x + o, q.y + o, m, m);
    }
    anim = requestAnimationFrame(pas);
  };
  // Minuteries à part : la page s'ouvre même si l'onglet passe en arrière-plan.
  const t1 = setTimeout(couvre, 1240), t2 = setTimeout(() => { couvre(); moi.fin(); apres(); }, 3750);
  leve = moi; c.hidden = false; pas();
}
$('x-reveal').onclick = () => { panneau(false); reveler(() => {}, () => panneau(true)); };
function couvrir(texte) {
  clearTimeout(premiere); if (leve) leve.fin();
  const deja = cachee; cachee = true; panneau(false); fermerFilm(); $('entree').hidden = true; $('cache').hidden = false;
  $('ca-texte').textContent = texte || 'La toile n\'est pas encore ouverte. L\'ouverture sera annoncée sur le Discord.';
  moi = null; etat = null; recevoirGuide(null); afficherSondage(null); afficherProtectionVote(null); toile.fill(VIDE); equipe.fill(0); file.length = 0; if (!deja) { toutPeindre(); pixelsCache(); identifier(); }
}

/* Liste des joueurs : les lignes sont gardées pour ne pas perdre un clic en cours. */
function montrerActions(l) {
  $('actions').hidden = !l.length;
  $('actions').lastElementChild.replaceChildren(...l.map((a) => { const li = document.createElement('li'); li.textContent = `${new Date(a.t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${a.qui} ${a.quoi}`; return li; }));
}
const lignes = new Map(); let joueurs = [];
async function chargerJoueurs() {
  try { const r = await fetch(`${API}/staff/joueurs`, { headers: { authorization: `Bearer ${jeton()}` } }); if (!r.ok) return; const d = await r.json(); joueurs = d.joueurs; montrerActions(d.actions);
    if (d.dessins) montrerDessins(d.dessins, d.guide);
    if (d.modeles) { modeles = d.modeles; montrerModeles(); if (!texteLu) { texteLu = true; $('x-texte').value = d.texte; } }
  } catch { return; }
  joueurs.sort((a, b) => a.simule - b.simule || b.tient - a.tient || a.id - b.id); listeJoueurs();
}
function listeJoueurs() {
  const f = $('cherche').value.trim().toLowerCase(), ids = new Set(); let vus = 0;
  joueurs.forEach((j) => {
    ids.add(j.id); let li = lignes.get(j.id);
    if (!li) {
      li = document.createElement('li');
      li.innerHTML = '<button class="j" aria-expanded="false"><i></i><span><u></u><small></small></span><em></em></button><div class="a" hidden><button data-j="voir">Voir</button><button data-j="annuler" data-sur="Confirmer">Annuler ses pixels</button><button data-j="suspendre">Suspendre</button></div>';
      li.dataset.id = j.id; lignes.set(j.id, li);
    }
    const q = (s) => li.querySelector(s);
    q('i').style.setProperty('--c', EQUIPES[j.e].c); q('u').textContent = j.nom; q('small').textContent = j.suspendu ? 'suspendu' : j.simule ? 'simulé' : moi && moi.id === j.id ? 'toi' : '';
    q('em').textContent = `${nb(j.tient)} case${j.tient > 1 ? 's' : ''}`; q('.j').title = `${EQUIPES[j.e].nom}, ${nb(j.n)} pixels posés`;
    const [v, a, s] = q('.a').children; v.disabled = j.dernier == null; a.disabled = !j.tient; s.disabled = j.simule; s.textContent = j.suspendu ? 'Réactiver' : 'Suspendre';
    li.className = j.suspendu ? 'off' : ''; li.hidden = !!f && !j.nom.toLowerCase().includes(f); if (!li.hidden) vus++;
  });
  for (const [id, li] of lignes) if (!ids.has(id)) { li.remove(); lignes.delete(id); }
  const veut = joueurs.map((j) => lignes.get(j.id)), a = $('liste');
  if ((!a.contains(document.activeElement) && !a.matches(':hover')) || a.children.length !== veut.length) veut.forEach((li, k) => { if (a.children[k] !== li) a.insertBefore(li, a.children[k] || null); });
  $('vide').hidden = vus > 0; $('vide').textContent = f ? 'Aucun pseudo ne correspond.' : 'Aucun joueur pour l\'instant.';
}
$('cherche').oninput = listeJoueurs;
$('liste').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const li = b.closest('li'), id = +li.dataset.id, j = joueurs.find((x) => x.id === id);
  if (b.className === 'j') { const d = b.nextSibling; d.hidden = !d.hidden; b.setAttribute('aria-expanded', !d.hidden); return; }
  if (b.dataset.j === 'voir') { if (tel()) panneau(false); curseur = null; const p = { x: j.dernier % L, y: Math.floor(j.dernier / L) }; aller(p.x, p.y, 16); return viser(p); }
  if (!confirme(b)) return;
  await ordre(b.dataset.j, { id }); chargerJoueurs();
};
$('in-annule').onclick = async () => { if (confirme($('in-annule')) && (await ordre('annuler', { id: infoId })).ok) $('info').hidden = true; };

/* Effacer une zone : on trace un rectangle sur la toile, puis on confirme. */
let gomme = null; // { a, b } coins du rectangle
const rect = () => { const { a, b } = gomme; return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), l: Math.abs(a.x - b.x) + 1, h: Math.abs(a.y - b.y) + 1 }; };
function texteGomme() {
  $('g-ok').disabled = !gomme.a;
  $('g-ok').textContent = gomme.action === 'remplir' ? 'Remplir' : 'Effacer';
  if (!gomme.a) { $('g-texte').textContent = 'Trace une zone sur la toile'; return; }
  const r = rect(), forme = { rectangle: 'rectangle', cercle: 'cercle', carre: 'carré', triangle: 'triangle' }[gomme.forme] || 'rectangle';
  $('g-texte').textContent = `${forme} · ${r.l} × ${r.h} · ${gomme.action === 'remplir' ? COULEURS[gomme.couleur][1] : 'effacement'}`;
}
let cible = null; // événement en attente d'un clic sur la toile
function finMode() { gomme = cible = null; $('gomme').hidden = true; $('gomme').classList.remove('remplissage'); $('g-annuler').hidden = true; redessine(); }
function mode() { if (tel()) panneau(false); finMode(); entiere(); $('gomme').hidden = false; $('info').hidden = true; }
$('b-effacer').onclick = () => { mode(); gomme = {}; $('g-ok').hidden = false; texteGomme(); };
$('x-remplir-couleur').replaceChildren(...COULEURS.map(([hex, nom], i) => { const o = document.createElement('option'); o.value = i; o.textContent = nom; o.style.backgroundColor = hex; return o; }));
$('x-remplir-couleur').value = String(couleur);
$('b-remplir').onclick = () => {
  couleur = +$('x-remplir-couleur').value; choisir(couleur); voirTerritoires(false);
  mode(); gomme = { action: 'remplir', forme: $('x-remplir-forme').value, couleur }; $('gomme').classList.add('remplissage'); $('g-ok').hidden = false; texteGomme();
};
function viserEvt(t) { mode(); cible = t; $('g-ok').hidden = true; $('g-texte').textContent = `${EVTS[t].nom} : clique à l'endroit voulu`; }
$('g-non').onclick = finMode;
$('g-ok').onclick = async () => {
  if (!gomme?.a) return;
  $('g-ok').disabled = true;
  const action = gomme.action, forme = gomme.forme, teinte = gomme.couleur;
  const r = await ordre(action === 'remplir' ? 'remplir' : 'effacer', action === 'remplir' ? { ...rect(), forme, couleur: teinte } : rect());
  if (r.ok) {
    if (action === 'remplir') { $('g-annuler').hidden = $('b-remplir-retour').hidden = !r.retour; $('g-texte').textContent = r.dit; }
    else { dire(r.n ? `${nb(r.n)} case${r.n > 1 ? 's' : ''} effacée${r.n > 1 ? 's' : ''}.` : 'Cette zone était déjà vide.'); finMode(); }
  }
  if (gomme) $('g-ok').disabled = !gomme.a;
};
async function annulerRemplissage() {
  const r = await ordre('annulerRemplissage');
  $('g-annuler').hidden = $('b-remplir-retour').hidden = true;
  if (r.ok) $('g-texte').textContent = r.dit;
}
$('g-annuler').onclick = annulerRemplissage;
$('b-remplir-retour').onclick = annulerRemplissage;
const bornee = (e) => ({ x: Math.min(L - 1, Math.max(0, Math.floor((e.clientX - ox) / z))), y: Math.min(HT - 1, Math.max(0, Math.floor((e.clientY - oy) / z))) });

$('v-plus').onclick = () => zoom(1.6); $('v-moins').onclick = () => zoom(1 / 1.6); $('v-tout').onclick = entiere;
function voirTerritoires(o) { if (o === territoires) return; territoires = o; $('v-terr').setAttribute('aria-pressed', o); toutPeindre(); }
$('v-terr').onclick = () => { voirTerritoires(!territoires); if (territoires) dire('Vue Territoires : chaque case a la couleur de son département.'); };

/* Timelapse */
const fc = $('f-toile').getContext('2d'); let film = null, filmH = 200, fpos = 0, fimg = null, fanim = 0, avantFilm = null;
function filmA(n) {
  if (n < fpos) { fimg = fc.createImageData($('f-toile').width, filmH); for (let i = 0; i < fimg.width * filmH; i++) peindre(fimg.data, i, VIDE); fpos = 0; }
  for (; fpos < n; fpos++) { const k = fpos * 4; peindre(fimg.data, film[k] | film[k + 1] << 8 | film[k + 3] >> 3 << 16, film[k + 2], film[k + 3] & 7); }
  fc.putImageData(fimg, 0, 0); $('f-pos').value = fpos / (film.length / 4) * 1000;
}
function jouer() {
  cancelAnimationFrame(fanim); const total = film.length / 4, t0 = performance.now(); filmA(0);
  const pas = (t) => { const a = Math.min(1, Math.max(0, t - t0) / 12000); filmA(Math.floor(total * a)); if (a < 1) fanim = requestAnimationFrame(pas); };
  fanim = requestAnimationFrame(pas);
}
async function ouvrirFilm() {
  let b; try { b = await fetch(`${API}/histoire?passe=${passe}`).then((r) => { if (!r.ok) throw 0; return r.arrayBuffer(); }); } catch { return dire('Le serveur ne répond pas.'); }
  if (!b.byteLength) return dire('Aucun pixel posé pour l\'instant.');
  film = new Uint8Array(b); fpos = Infinity; $('f-toile').width = L; filmH = $('f-toile').height = HT; $('f-toile').style.aspectRatio = `${L} / ${HT}`;
  const g = etat.scores.indexOf(Math.max(...etat.scores));
  $('f-titre').textContent = etat.finie && etat.scores[g] ? `${EQUIPES[g + 1].nom} gagne avec ${nb(etat.scores[g])} points` : 'La guerre en accéléré';
  if ($('film').hidden) avantFilm = document.activeElement;
  $('film').hidden = false; $('f-jouer').focus(); jouer();
}
function fermerFilm() { cancelAnimationFrame(fanim); if (exportRecorder && exportRecorder.state !== 'inactive') arreterExport(); $('film').hidden = true; if (avantFilm) avantFilm.focus(); }
$('v-film').onclick = ouvrirFilm; $('f-fermer').onclick = fermerFilm; $('f-jouer').onclick = jouer;
$('f-pos').oninput = () => { cancelAnimationFrame(fanim); filmA(Math.floor(film.length / 4 * $('f-pos').value / 1000)); };
$('f-image').onclick = () => {
  const c = document.createElement('canvas'); const f = $('f-toile'), k = Math.floor(1600 / Math.max(f.width, f.height)); c.width = f.width * k; c.height = f.height * k; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(f, 0, 0, c.width, c.height);
  const a = document.createElement('a'); a.download = 'pixel-war-voidline.png'; a.href = c.toDataURL('image/png'); a.click();
};
let exportRecorder = null, exportFrame = 0, exportTimeout = 0;
function arreterExport() {
  clearTimeout(exportTimeout); cancelAnimationFrame(exportFrame);
  if (exportRecorder && exportRecorder.state !== 'inactive') exportRecorder.stop();
}
$('f-video').onclick = () => {
  const sortie = document.createElement('canvas'), f = $('f-toile'), k = Math.max(1, Math.floor(1600 / Math.max(f.width, f.height)));
  sortie.width = f.width * k; sortie.height = f.height * k;
  const g = sortie.getContext('2d'); g.imageSmoothingEnabled = false;
  if (!sortie.captureStream || !window.MediaRecorder) return dire('L’export vidéo WebM n’est pas pris en charge par ce navigateur.');
  const fluxVideo = sortie.captureStream(30), mimeType = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  if (!mimeType) { fluxVideo.getTracks().forEach((t) => t.stop()); return dire('Ce navigateur ne propose pas de format vidéo compatible.'); }
  const morceaux = []; exportRecorder = new MediaRecorder(fluxVideo, { mimeType });
  exportRecorder.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
  exportRecorder.onstop = () => {
    fluxVideo.getTracks().forEach((t) => t.stop()); cancelAnimationFrame(exportFrame);
    $('f-video').disabled = false; $('f-video').textContent = 'Exporter la vidéo';
    if (!morceaux.length) return dire('La vidéo n’a pas pu être créée.');
    const url = URL.createObjectURL(new Blob(morceaux, { type: mimeType })), a = document.createElement('a');
    a.href = url; a.download = 'pixel-war-voidline.webm'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60e3);
  };
  exportRecorder.onerror = () => { arreterExport(); dire('Erreur pendant l’export vidéo.'); };
  const copier = () => { g.clearRect(0, 0, sortie.width, sortie.height); g.drawImage(f, 0, 0, sortie.width, sortie.height); exportFrame = requestAnimationFrame(copier); };
  copier(); exportRecorder.start(); $('f-video').disabled = true; $('f-video').textContent = 'Export en cours…'; jouer();
  exportTimeout = setTimeout(() => { cancelAnimationFrame(fanim); arreterExport(); }, 12400);
};

/* Direct */
function recevoir(e) {
  if (etat && e.evts.some((q) => q.type === 'frenesie') && !actif('frenesie')) pret = 0;
  if (etat && etat.couverte && !e.couverte && !cachee && !document.hidden && !dejaVue()) { marquerVue(); reveler(() => {}, () => {}); } // le staff voit aussi l'ouverture
  etat = e; $('c-cache').hidden = !e.couverte; classement(); afficherDerniereHeure(); afficherSondage(e.sondage); afficherProtectionVote(e.protectionVote);
  afficherProtections(e.protections); $('b-protection-annuler').hidden = !e.protectionVote;
  $('b-protection-terminer').hidden = !e.protectionVote;
  $('b-protection-terminer').disabled = !e.protectionVote || e.protectionVote.total < 1;
  $('b-protection-terminer').textContent = !e.protectionVote ? 'Clôturer le vote' : e.protectionVote.total < 1 ? 'En attente du premier vote' : 'Clôturer le vote';
  $('protection-attente').textContent = e.protectionVote ? `${e.protectionVote.oui} oui · ${e.protectionVote.non} non · clôture manuelle dès 1 vote par le propriétaire` : 'Les zones approuvées bloquent les pixels des joueurs. Le staff peut intervenir.';
  redessine(); $('ligne').textContent = e.enLigne;
  panneauStaff();
  if (e.finie && etaitFinie === false) { if (tel()) panneau(false); ouvrirFilm(); }
  etaitFinie = e.finie; horloge();
}
let flux, repriseT, connu = false;
const octets = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function connecter() {
  clearTimeout(repriseT); flux = new EventSource(`${API}/flux?v=2${passe ? `&passe=${passe}` : ''}`);
  flux.addEventListener('couverte', (m) => couvrir(JSON.parse(m.data).texte));
  flux.addEventListener('tout', (m) => {
    const d = JSON.parse(m.data); if (gomme || cible) finMode(); dimensions(d.l || 200, d.h || 200); toile = octets(d.toile); equipe = octets(d.equipe); zone = d.zone;
    decal = d.maintenant - Date.now(); const ouvre = cachee && !d.etat.couverte; if (cachee) { cachee = false; connu = false; }
    recevoir(d.etat); toutPeindre(); if (!bouge) entiere();
    if (connu) return; connu = true;
    if (d.etat.couverte || document.hidden || dejaVue()) { $('cache').hidden = true; return identifier(); }
    // Première visite après l'ouverture : la page d'attente s'affiche un instant, puis s'ouvre.
    marquerVue(); $('ca-staff').hidden = true; if (!ouvre) { $('cache').hidden = false; $('ca-texte').textContent = 'La toile est ouverte.'; pixelsCache(); }
    premiere = setTimeout(() => reveler(() => { $('cache').hidden = true; }, identifier), ouvre ? 0 : 1100);
  });
  flux.addEventListener('guide', (m) => recevoirGuide(JSON.parse(m.data)));
  flux.addEventListener('px', (m) => {
    const l = JSON.parse(m.data);
    for (let k = 0; k < l.length; k += 3) { toile[l[k]] = l[k + 1]; equipe[l[k]] = l[k + 2]; peindre(img.data, l[k], l[k + 1], l[k + 2], territoires); }
    sale = true;
  });
  flux.addEventListener('etat', (m) => recevoir(JSON.parse(m.data)));
  flux.addEventListener('impact', (m) => { chocs.push({ ...JSON.parse(m.data), t: performance.now() }); redessine(); });
  flux.addEventListener('annonce', (m) => annonce(JSON.parse(m.data)));
  flux.addEventListener('recharger', () => setTimeout(() => location.reload(), Math.random() * 1500));
  // Coupure (mise à jour du bot, réseau) : on se rebranche, la toile est renvoyée en entier.
  flux.onerror = () => { flux.close(); dire('Connexion perdue, nouvelle tentative…'); clearTimeout(repriseT); repriseT = setTimeout(connecter, 2000 + Math.random() * 3000); };
}
connecter();

addEventListener('resize', () => { taille(); if (cachee) pixelsCache(); }); document.fonts.ready.then(taille); taille(); choisir(4); toutPeindre(); requestAnimationFrame(dessiner);
}
