// Écran « Mesures » : confronter les hypothèses à la vraie machine et tout ajuster sans toucher au code.
import { PARAMETRES, borner } from './parametres.js';
import { bouton, boutonSupprimer, el } from './vues.js';

export const nombreFr = (v, d = 1) => v.toFixed(d).replace('.', ',');

function champ(texte, { min, max, pas, vide }, valeur, surValeur) {
  const entree = el('input', { type: 'number', inputMode: 'decimal', min, max, step: pas, value: valeur ?? '', placeholder: vide ?? '' });
  entree.addEventListener('change', () => {
    const v = surValeur(entree.value === '' ? null : entree.valueAsNumber);
    entree.value = v ?? '';
  });
  return el('label', {}, texte, entree);
}

export function champParametre(terrain, cle, surChangement) {
  const p = PARAMETRES[cle];
  return champ(p.nom + (p.unite ? ` (${p.unite})` : ''), p, terrain.valeurs[cle], (v) => {
    terrain.valeurs[cle] = borner(cle, v);
    surChangement();
    return terrain.valeurs[cle];
  });
}

const moyenne = (l) => l.reduce((a, b) => a + b, 0) / l.length;

/**
 * ctx : terrain, sauver(), chrono(), refaireChrono(), reglages(), reglageMesure(), durees(), poserDurees(d), hauteur().
 * Renvoie la fonction qui rafraîchit les textes pendant les mesures, sans perturber la saisie.
 */
export function vueMesures(racine, ctx) {
  const { terrain } = ctx;
  const redessiner = () => { ctx.sauver(); return vueMesures(racine, ctx); };
  const etat = (texte = '') => { const p = el('p', { className: 'note', textContent: texte }); p.setAttribute('role', 'status'); return p; };

  // Cadence
  const reglage = el('p');
  const resultat = etat();
  const balle = bouton('Une balle part', () => {}, 'principal grand');
  const noter = () => { ctx.chrono()?.noter(Date.now()); rafraichir(); };
  balle.addEventListener('pointerdown', noter);
  balle.addEventListener('click', (e) => { if (e.detail === 0) noter(); });
  const garder = bouton('Garder cette mesure', () => {
    const r = ctx.chrono().resultat();
    const { intervalle, vitesse } = ctx.reglageMesure();
    const arrondi = (v) => Math.round(v * 100) / 100;
    terrain.cadences.push({ intervalle, vitesse, secondes: arrondi(r.secondes), balles: r.balles, dispersion: arrondi(r.dispersion), premiere: r.premiere === null ? null : arrondi(r.premiere) });
    ctx.refaireChrono();
    redessiner();
  });
  const refaire = bouton('Recommencer', () => { ctx.refaireChrono(); rafraichir(); });
  const premieres = terrain.cadences.map((c) => c.premiere).filter(Number.isFinite);
  const cadences = terrain.cadences.map((c, i) => el('li', {},
    el('span', { textContent: `Intervalle ${c.intervalle}, vitesse ${c.vitesse} % : une balle toutes les ${nombreFr(c.secondes, 2)} s`
      + `${Number.isFinite(c.premiere) ? `, première après ${nombreFr(c.premiere)} s` : ''}` }),
    boutonSupprimer(() => { terrain.cadences.splice(i, 1); redessiner(); })));
  const cadence = el('section', { className: 'panneau' }, el('h2', { textContent: 'Cadence des balles' }), reglage,
    el('p', { className: 'note', textContent: 'Touche le bouton à chaque départ de balle, dès la première. Dix balles donnent une bonne mesure. Refais-la à une autre vitesse pour voir si la cadence change.' }),
    balle, resultat, el('div', { className: 'actions' }, garder, refaire),
    ...(cadences.length ? [el('ul', { className: 'mesures' }, ...cadences)] : []),
    ...(premieres.length ? [bouton(`Régler la première balle à ${nombreFr(moyenne(premieres))} s`, () => {
      terrain.valeurs.premiereBalle = borner('premiereBalle', Math.round(moyenne(premieres) * 10) / 10);
      redessiner();
    })] : []));

  // Butées
  const pauses = { gauche: [], droite: [] };
  const mesurePauses = etat();
  const utiliser = bouton('Utiliser ces pauses', () => {
    const d = ctx.durees();
    ctx.poserDurees({ ...d, ...(pauses.gauche.length && { pauseGauche: moyenne(pauses.gauche) }), ...(pauses.droite.length && { pauseDroite: moyenne(pauses.droite) }) });
    redessiner();
  });
  const maintenir = (cote) => {
    const b = bouton(`Arrêtée à ${cote}`, () => {}, 'maintenir');
    let debut = null;
    b.addEventListener('pointerdown', (e) => { debut = Date.now(); b.setPointerCapture?.(e.pointerId); });
    b.addEventListener('pointerup', () => {
      if (debut !== null) pauses[cote].push(Date.now() - debut);
      debut = null;
      rafraichir();
    });
    b.addEventListener('pointercancel', () => { debut = null; });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    return b;
  };
  const durees = ctx.durees();
  const DUREES = { droite: 'De gauche à droite (s)', gauche: 'De droite à gauche (s)', pauseGauche: 'Pause à gauche (s)', pauseDroite: 'Pause à droite (s)' };
  const butees = el('section', { className: 'panneau' }, el('h2', { textContent: 'Pause en butée' }),
    el('p', { className: 'note', textContent: 'Hypothèse à vérifier. Pendant l’oscillation, garde le doigt sur le bouton tant que la machine reste immobile en bout de course. Si elle repart aussitôt, laisse 0.' }),
    el('div', { className: 'deux' }, maintenir('gauche'), maintenir('droite')), mesurePauses, utiliser,
    ...(durees ? [el('div', { className: 'deux' }, ...Object.entries(DUREES).map(([cle, nom]) => champ(nom, { min: 0, max: 60, pas: 0.1 }, Math.round(durees[cle] / 10) / 100, (v) => {
      ctx.poserDurees({ ...ctx.durees(), ...(v !== null && { [cle]: v * 1000 }) });
      return Math.round(ctx.durees()[cle] / 10) / 100;
    }))), el('p', { className: 'note', textContent: 'Les deux premières durées vont d’une arrivée en butée à la suivante, pause comprise.' })]
      : [el('p', { textContent: 'Calibre d’abord la direction dans « Réglages ».' })]));

  // Relevés libres
  const texte = el('textarea', { rows: 2, maxLength: 300, placeholder: 'Ex. : rebond 2 m après la ligne de service' });
  const releves = terrain.releves.map((r, i) => el('li', {},
    el('span', { textContent: `${r.texte} (${r.reglages})` }),
    boutonSupprimer(() => { terrain.releves.splice(i, 1); redessiner(); })));
  const relever = el('section', { className: 'panneau' }, el('h2', { textContent: 'Relevés' }),
    el('label', {}, 'Ce que tu observes', texte),
    el('p', { className: 'note', textContent: 'Les réglages du moment sont ajoutés. Le point de rebond servira à étudier la profondeur.' }),
    bouton('Ajouter le relevé', () => {
      if (!texte.value.trim()) return;
      const { vitesse, effet, intervalle, oscillation } = ctx.reglages();
      const h = ctx.hauteur();
      terrain.releves.push({ texte: texte.value.trim(), reglages: `vitesse ${vitesse}, effet ${effet}, intervalle ${intervalle}, hauteur ${h ?? 'non repérée'}${oscillation ? ', oscillation' : ''}` });
      redessiner();
    }),
    ...(releves.length ? [el('ul', { className: 'mesures' }, ...releves)] : []));

  // Paramètres
  const groupes = Map.groupBy(Object.keys(PARAMETRES), (c) => PARAMETRES[c].groupe);
  const parametres = el('section', { className: 'panneau' }, el('h2', { textContent: 'Paramètres' }),
    ...[...groupes].map(([nom, cles]) => el('fieldset', {}, el('legend', { textContent: nom }), ...cles.map((c) => champParametre(terrain, c, ctx.sauver)))),
    boutonSupprimer(() => {
      for (const c of Object.keys(PARAMETRES)) terrain.valeurs[c] = PARAMETRES[c].defaut;
      redessiner();
    }, 'Rétablir les valeurs initiales', 'Confirmer : tout rétablir'));

  // Rapport
  const copie = etat();
  const zone = el('textarea', { readOnly: true, rows: 8, hidden: true, ariaLabel: 'Rapport' });
  const partager = el('section', { className: 'panneau' }, el('h2', { textContent: 'Rapport' }),
    bouton('Copier le rapport', async () => {
      zone.value = rapport(terrain, ctx.durees());
      zone.hidden = false;
      try {
        await navigator.clipboard.writeText(zone.value);
        copie.textContent = 'Rapport copié.';
      } catch {
        zone.select();
        copie.textContent = 'Copie refusée : sélectionne le texte ci-dessous.';
      }
    }), copie, zone);

  racine.replaceChildren(el('div', { className: 'liste' }, cadence, butees, relever, parametres, partager));

  function rafraichir() {
    const { enMarche } = ctx.reglages();
    const { intervalle, vitesse } = ctx.reglageMesure();
    const c = ctx.chrono();
    const r = c?.resultat();
    const n = c?.appuis.length ?? 0;
    reglage.textContent = `Réglage mesuré : intervalle ${intervalle}, vitesse ${vitesse} %`;
    balle.disabled = !enMarche;
    garder.disabled = !r;
    refaire.disabled = !n;
    resultat.textContent = r ? `${r.balles + 1} balles, une toutes les ${nombreFr(r.secondes, 2)} s, écart ${nombreFr(r.dispersion)} s`
      + `${r.oublis ? `, ${r.oublis} appui${r.oublis > 1 ? 's' : ''} sans doute oublié${r.oublis > 1 ? 's' : ''}` : ''}${r.premiere === null ? '' : `, première après ${nombreFr(r.premiere)} s`}`
      : n ? `${n} balle${n > 1 ? 's' : ''} notée${n > 1 ? 's' : ''}` : enMarche ? 'Prêt à mesurer.' : 'Démarre la machine pour mesurer.';
    mesurePauses.textContent = ['gauche', 'droite'].map((cote) => (pauses[cote].length
      ? `À ${cote} : ${nombreFr(moyenne(pauses[cote]) / 1000, 2)} s (${pauses[cote].length} mesure${pauses[cote].length > 1 ? 's' : ''})` : '')).filter(Boolean).join('. ');
    utiliser.disabled = !ctx.durees() || !(pauses.gauche.length + pauses.droite.length);
  }
  ctx.rafraichir = rafraichir;
  rafraichir();
  return rafraichir;
}

export function rapport(terrain, durees) {
  const s = (ms) => `${nombreFr(ms / 1000, 2)} s`;
  return [
    'Mesures ball-antine', '',
    'Cadence :', ...(terrain.cadences.length ? terrain.cadences.map((c) => `- intervalle ${c.intervalle}, vitesse ${c.vitesse} : ${nombreFr(c.secondes, 2)} s par balle (${c.balles} écarts, dispersion ${nombreFr(c.dispersion ?? 0, 2)} s${Number.isFinite(c.premiere) ? `, première après ${nombreFr(c.premiere)} s` : ''})`) : ['- aucune mesure']), '',
    durees ? `Balayage : gauche-droite ${s(durees.droite)}, droite-gauche ${s(durees.gauche)}, pause à gauche ${s(durees.pauseGauche)}, pause à droite ${s(durees.pauseDroite)}` : 'Balayage : non calibré', '',
    'Relevés :', ...(terrain.releves.length ? terrain.releves.map((r) => `- ${r.texte} (${r.reglages})`) : ['- aucun']), '',
    'Paramètres modifiés :', ...(() => {
      const l = Object.entries(PARAMETRES).filter(([c, p]) => terrain.valeurs[c] !== p.defaut).map(([c, p]) => `- ${p.groupe}, ${p.nom} : ${terrain.valeurs[c]} ${p.unite}`.trimEnd());
      return l.length ? l : ['- aucun'];
    })(),
  ].join('\n');
}
