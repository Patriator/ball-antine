import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../js/machine.js';
import { Simulateur } from '../js/simulateur.js';
import { Seance, effetPour } from '../js/seance.js';
import { lireCarnet, derouler, exercice, seance } from '../js/carnet.js';

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
async function jusqua(condition, quoi, limite = 3000) {
  for (const fin = Date.now() + limite; Date.now() < fin; await attendre(2)) if (condition()) return;
  assert.fail(`délai dépassé : ${quoi}`);
}
const etape = (x = {}) => ({ ...exercice({ nom: 'Test', intervalle: 2, ...x }), balles: 4, pause: 5, serie: 1, series: 1, ...x });

async function monter(t, etapes, options = {}) {
  const sim = new Simulateur(1);
  const annonces = [];
  let s;
  const m = new Machine(sim, { vitesse: 44 }, () => s?.observer(), {
    delaiEcriture: 60, delaiModele: 60, pauseArret: 2, entretien: 1e6, delaiCran: 0, reconnexions: Array(10).fill(15),
  });
  await m.connecter();
  s = new Seance(m, etapes, { seconde: 10, tic: 2, delai: 3, annoncer: (a) => annonces.push(a), ...options });
  t.after(() => { clearInterval(s.minuterie); clearInterval(m.minuterie); });
  s.lancer();
  return { sim, m, s, annonces };
}
const phase = (s, p) => jusqua(() => s.etat.phase === p, p);

test('enchaîne les blocs, s’arrête entre eux et rend les réglages', async (t) => {
  const { sim, m, s, annonces } = await monter(t, [etape({ vitesse: 60 }), etape({ vitesse: 50, effet: -20 })]);
  await phase(s, 'jeu');
  await jusqua(() => sim.machine.marche && sim.machine.haut === 60, 'bloc 1');
  await jusqua(() => s.etat.index === 1 && !sim.machine.marche, 'arrêt entre les blocs');
  await jusqua(() => sim.machine.marche && sim.machine.bas === 60, 'bloc 2 coupé');
  await phase(s, 'finie');
  await jusqua(() => !sim.machine.marche && m.etat.marche === 'arret', 'arrêt final');
  assert.equal(m.reglages.vitesse, 44);
  assert.equal(annonces.at(-1), 'Séance terminée');
});

test('trémie vide : arrêt, et reprise seulement sur demande', async (t) => {
  const { sim, m, s } = await monter(t, [etape({ balles: 5 })], { capacite: 3 });
  await phase(s, 'recharge');
  await jusqua(() => !sim.machine.marche && m.etat.marche === 'arret', 'arrêt');
  await attendre(150);
  assert.equal(sim.machine.marche, false);
  assert.equal(s.etat.balles, 3);
  s.reprendre();
  await jusqua(() => sim.machine.marche, 'reprise');
  await phase(s, 'finie');
});

test('STOP suspend la séance, qui ne repart pas seule', async (t) => {
  const { sim, s } = await monter(t, [etape({ balles: 50 })]);
  await jusqua(() => sim.machine.marche, 'marche');
  s.suspendre();
  await jusqua(() => !sim.machine.marche, 'arrêt');
  await attendre(150);
  assert.equal(sim.machine.marche, false);
  assert.equal(s.etat.phase, 'suspendue');
});

test('STOP pendant la préparation empêche le départ', async (t) => {
  const { sim, s } = await monter(t, [etape()]);
  s.suspendre();
  await attendre(120);
  assert.equal(sim.machine.marche, false);
});

test('coupure en plein jeu : séance suspendue et arrêt dès la reconnexion', async (t) => {
  const { sim, m, s } = await monter(t, [etape({ balles: 50 })]);
  await jusqua(() => sim.machine.marche && s.etat.phase === 'jeu', 'jeu');
  sim.couper();
  assert.equal(s.etat.phase, 'suspendue');
  assert.match(m.etat.alerte, /télécommande/);
  s.reprendre();
  assert.equal(s.etat.phase, 'suspendue', 'pas de reprise sans liaison');
  await jusqua(() => m.etat.liaison === 'connectee' && !sim.machine.marche, 'arrêt à la reconnexion');
  await attendre(100);
  assert.equal(sim.machine.marche, false);
});

test('la hauteur est réglée avant le départ, machine arrêtée', async (t) => {
  const { sim, s } = await monter(t, [etape({ elevation: 3 })]);
  await jusqua(() => s.etat.phase === 'jeu', 'jeu');
  assert.equal(sim.machine.elevation, 3);
});

test('alternance des effets pendant le bloc', async (t) => {
  const vus = new Set();
  const { sim, s } = await monter(t, [etape({ balles: 9, effet: 20, alternance: 3 })]);
  sim.surEtat = (x) => { if (x.marche) vus.add(x.haut - x.bas); };
  await phase(s, 'finie');
  assert.deepEqual([...vus], [20, 0, -20]);
  assert.equal(effetPour(etape({ effet: 0, alternance: 2 }), 4), -20);
});

test('la progression respecte les limites', () => {
  const ex = [exercice({ id: 'a', vitesse: 50, intervalle: 5 }), exercice({ id: 'b', vitesse: 90, intervalle: 2 })];
  const s = seance({ vitesseMax: 60, intervalleMin: 4, blocs: [
    { exercice: 'a', series: 4, plusVitesse: 5, moinsIntervalle: 1 }, { exercice: 'b', series: 2, plusVitesse: 5, moinsIntervalle: 1 }] });
  const d = derouler(s, ex);
  assert.deepEqual(d.map((x) => x.vitesse), [50, 55, 60, 60, 90, 90]);
  assert.deepEqual(d.map((x) => x.intervalle), [5, 4, 4, 4, 2, 2]);
});

test('un carnet abîmé reste utilisable', () => {
  assert.ok(lireCarnet('{oups').exercices.length > 0);
  assert.ok(lireCarnet(null).seances.every((s) => s.blocs.length));
  const c = lireCarnet(JSON.stringify({ exercices: [{ id: 'x', vitesse: 999, effet: 'a' }], seances: [{ blocs: [{ exercice: 'absent' }, { exercice: 'x' }] }] }));
  assert.equal(c.exercices[0].vitesse, 100);
  assert.equal(c.exercices[0].effet, 0);
  assert.equal(c.seances[0].blocs.length, 1);
  assert.deepEqual(lireCarnet('{"exercices":[],"seances":[]}'), { exercices: [], seances: [] });
});

const calibrer = (sim, m, x = 0) => {
  sim.axe.durees = { droite: 60, gauche: 60 };
  sim.axe.x = x;
  m.balayage.durees = { droite: 60, gauche: 60 };
  m.signalerButee('gauche');
};

test('parcours : zones atteintes, effet lié, balles du trajet non comptées', async (t) => {
  const passages = [];
  const { sim, m, s } = await monter(t, [etape({ balles: 40, effet: 20, intervalle: 5, parcours: [{ zone: 0, balles: 2, effet: 1 }, { zone: 1, balles: 2, effet: 0 }] })], { delai: 8 });
  calibrer(sim, m);
  let vu = null;
  await jusqua(() => {
    const z = s.zone;
    if (s.etat.phase === 'jeu' && z?.enPlace && vu !== s.iZone) {
      vu = s.iZone;
      sim.axe.avancer(Date.now());
      passages.push([z.zone, sim.axe.x, m.reglages.effet, m.reglages.oscillation]);
    }
    return passages.length >= 4;
  }, 'quatre zones', 4000);
  for (const [zone, x, effet, oscillation] of passages) {
    assert.ok(Math.abs(zone - x) < 0.45, `zone ${zone}, réelle ${x}`); // trajet très court : précision des minuteries
    assert.equal(effet, zone === 0 ? 20 : 0);
    assert.equal(oscillation, false);
  }
  s.suspendre();
  await jusqua(() => !sim.machine.marche, 'arrêt');
});

test('parcours sans direction connue : la machine ne démarre pas', async (t) => {
  const { sim, s } = await monter(t, [etape({ parcours: [{ zone: 1, balles: 3, effet: null }] })]);
  await phase(s, 'suspendue');
  assert.match(s.etat.message, /Direction inconnue/);
  await attendre(100);
  assert.equal(sim.machine.marche, false);
});

test('STOP pendant un trajet : arrêt sans oscillation résiduelle', async (t) => {
  const { sim, m, s } = await monter(t, [etape({ balles: 40, parcours: [{ zone: 1, balles: 3, effet: null }] })], { delai: 8 });
  calibrer(sim, m);
  m.balayage.durees = { droite: 2000, gauche: 2000 };
  await jusqua(() => sim.machine.marche && sim.machine.oscillation, 'trajet');
  s.suspendre();
  await jusqua(() => !sim.machine.marche, 'arrêt');
  await attendre(100);
  assert.equal(sim.machine.marche, false);
  assert.equal(m.visee ?? null, null);
  assert.equal(m.reglages.oscillation, false);
});

test('carnet : parcours vérifié, anciens exercices sans parcours', () => {
  assert.deepEqual(exercice({}).parcours, []);
  assert.deepEqual(exercice({ parcours: [{ zone: 0.3, balles: 999, effet: 7 }, { zone: 1, balles: 2, effet: -1 }] }).parcours,
    [{ zone: 0.5, balles: 50, effet: null }, { zone: 1, balles: 2, effet: -1 }]);
});

test('cadence mesurée et première balle règlent le compteur, y compris à la reprise', async (t) => {
  const appels = [];
  const { s } = await monter(t, [etape({ balles: 50, intervalle: 2, vitesse: 60 })], {
    seconde: 20, cadence: (i, v) => { appels.push([i, v]); return 10; }, premiereBalle: 2,
  });
  await phase(s, 'jeu');
  await jusqua(() => s.etat.balles === 1, 'première balle', 150);
  assert.deepEqual(appels, [[2, 60]]);
  await attendre(60);
  assert.equal(s.etat.balles, 1, 'la deuxième vient 200 ms après la première');
  await jusqua(() => s.etat.balles === 2, 'deuxième balle', 250);
  s.suspendre();
  await jusqua(() => !s.machine.etat.arretEnAttente, 'arrêt');
  s.reprendre();
  await phase(s, 'jeu');
  assert.equal(s.etat.balles, 2);
  await jusqua(() => s.etat.balles === 3, 'première balle après reprise', 150);
});

test('attente des roues : la zone ne compte qu’après la stabilisation', async (t) => {
  const { sim, m, s } = await monter(t, [etape({ balles: 40, parcours: [{ zone: 0, balles: 3, effet: 1 }] })], { delai: 8, stabilisation: 20 });
  calibrer(sim, m);
  await jusqua(() => s.arrivee, 'arrivée');
  assert.equal(s.zone.enPlace, false);
  await jusqua(() => s.zone.enPlace, 'zone prête');
  assert.ok(Date.now() - s.arrivee >= 195);
});
