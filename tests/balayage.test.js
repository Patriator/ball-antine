import test from 'node:test';
import assert from 'node:assert/strict';
import { Balayage, plusLongTrajet } from '../js/balayage.js';
import { Machine } from '../js/machine.js';
import { Simulateur } from '../js/simulateur.js';
import { effetPour } from '../js/seance.js';
import { exercice } from '../js/carnet.js';

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
const proche = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test('le calibrage déduit les durées des passages en butée', () => {
  const b = new Balayage();
  b.pivoter(true, 0);
  [['gauche', 1000], ['droite', 5000], ['gauche', 9200], ['droite', 13100], ['gauche', 17300]].forEach(([c, t]) => b.signaler(c, t));
  assert.deepEqual(b.durees, { pause: 'aucune', droite: 3950, gauche: 4200 });
  assert.equal(b.dispersion(), 100);
});

test('un passage oublié ne fausse pas la mesure', () => {
  const b = new Balayage();
  b.pivoter(true, 0);
  b.signaler('gauche', 0);
  b.signaler('gauche', 8000);
  assert.equal(b.mesures.length, 1);
  assert.equal(b.durees, null);
});

test('la position suit le balayage, rebondit et se fige', () => {
  const b = new Balayage({ droite: 4000, gauche: 2000 });
  b.signaler('gauche', 0);
  b.pivoter(true, 0);
  b.avancer(1000); proche(b.x, 0.25);
  b.avancer(5000); proche(b.x, 0.5); assert.equal(b.sens, -1);
  b.pivoter(false, 5000);
  b.avancer(99999); proche(b.x, 0.5);
  b.pivoter(true, 100000); // repart dans le même sens
  b.avancer(100500); proche(b.x, 0.25);
  b.avancer(100500 + 6000 * 50); proche(b.x, 0.25, 1e-6);
});

test('le trajet calculé amène toujours à la cible', () => {
  for (const x of [0, 0.2, 0.5, 1]) for (const sens of [1, -1]) for (const cible of [0, 0.25, 0.5, 0.75, 1]) {
    const b = Object.assign(new Balayage({ droite: 4000, gauche: 3000 }), { x, sens });
    const d = b.trajetVers(cible);
    assert.ok(d >= 0 && d <= 7000);
    b.pivoter(true, 0);
    b.pivoter(false, d);
    proche(b.x, cible, 0.031);
  }
  assert.equal(new Balayage({ droite: 1, gauche: 1 }).trajetVers(0), null, 'position inconnue');
});

async function monter(t) {
  const sim = new Simulateur(1);
  sim.axe.durees = { droite: 600, gauche: 600 };
  sim.axe.x = 0;
  const m = new Machine(sim, {}, () => {}, { pauseArret: 2, entretien: 1e6, delaiModele: 60, reconnexions: Array(5).fill(15), durees: { droite: 600, gauche: 600 } });
  t.after(() => { m.etat.liaison = 'absente'; clearInterval(m.minuterie); clearTimeout(m.finVisee); });
  await m.connecter();
  m.signalerButee('gauche');
  return { sim, m };
}
const reelle = (sim) => { sim.axe.avancer(Date.now()); return sim.axe.x; };

test('viser droite, centre puis gauche oriente vraiment la machine', async (t) => {
  const { sim, m } = await monter(t);
  assert.equal(m.viser(1), false, 'refusé à l’arrêt');
  m.demarrer();
  await attendre(40);
  for (const cible of [1, 0.5, 0]) {
    assert.equal(m.viser(cible), true);
    await attendre(800);
    assert.equal(sim.machine.oscillation, false);
    assert.equal(sim.machine.marche, true);
    proche(reelle(sim), cible, 0.12);
  }
});

test('STOP pendant une visée fige la machine sans relancer l’oscillation', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer();
  await attendre(40);
  m.viser(1);
  await attendre(200);
  m.arreter();
  await attendre(700);
  assert.equal(sim.machine.marche, false);
  assert.equal(m.reglages.oscillation, false);
  proche(m.balayage.x, reelle(sim), 0.1);
  assert.ok(m.balayage.x > 0.1 && m.balayage.x < 0.7);
});

test('une coupure pendant le balayage rend la direction inconnue, pas à l’arrêt', async (t) => {
  const { sim, m } = await monter(t);
  sim.couper();
  assert.equal(m.balayage.x, 0);
  await attendre(100);
  m.regler({ oscillation: true });
  m.demarrer();
  await attendre(40);
  sim.couper();
  assert.equal(m.balayage.x, null);
});

test('cycles d’effets, et anciens exercices inchangés', () => {
  const suite = (cycle) => [0, 1, 2, 3].map((n) => effetPour(exercice({ effet: 20, alternance: 1, cycle }), n));
  assert.deepEqual(suite('lift-plat'), [20, 0, 20, 0]);
  assert.deepEqual(suite('plat-coupe'), [0, -20, 0, -20]);
  assert.deepEqual(suite(undefined), [20, 0, -20, 20]);
});

test('pause en butée : le centre est juste dans les deux sens', () => {
  for (const pause of ['droite', 'gauche']) for (const [droite, gauche] of [[4100, 3400], [3400, 4100]]) {
    // Machine réelle : 3,4 s de trajet dans chaque sens, 0,7 s de pause d'un côté.
    const reel = Object.assign(new Balayage({ droite: 4100, gauche: 3400, pause }), { x: 0, sens: 1 });
    const calcul = new Balayage({ droite, gauche, pause });
    calcul.signaler('gauche', 0);
    calcul.attente = 0;
    for (let i = 0, t = 0; i < 12; i++) {
      const cible = [0.5, 1, 0.5, 0][i % 4];
      const d = calcul.trajetVers(cible);
      for (const b of [reel, calcul]) { b.pivoter(true, t); b.pivoter(false, t + d); }
      t += d + 1000;
      proche(reel.x, cible, 1e-6);
    }
  }
});

test('ignorer la pause décale le centre d’environ 10 %', () => {
  const reel = Object.assign(new Balayage({ droite: 4100, gauche: 3400, pause: 'droite' }), { x: 0 });
  const calcul = Object.assign(new Balayage({ droite: 4100, gauche: 3400 }), { x: 0 });
  const d = calcul.trajetVers(0.5);
  reel.pivoter(true, 0);
  reel.pivoter(false, d);
  proche(reel.x, 0.6, 0.01);
});

test('un appui à l’arrivée ou au redémarrage recale correctement', () => {
  const arrivee = new Balayage({ droite: 4100, gauche: 3400, pause: 'gauche' });
  arrivee.pivoter(true, 0);
  arrivee.signaler('gauche', 0);
  assert.equal(arrivee.attente, 700);
  const depart = new Balayage({ droite: 4100, gauche: 3400, pause: 'droite' });
  depart.pivoter(true, 0);
  depart.signaler('droite', 0);
  assert.equal(depart.attente, 0);
});

test('plus long trajet d’un parcours', () => {
  const durees = { droite: 4100, gauche: 3400 };
  assert.equal(plusLongTrajet([{ zone: 0 }, { zone: 1 }], durees), 4100);
  assert.ok(plusLongTrajet([{ zone: 0.5 }, { zone: 0 }], durees) > 5000, 'il faut repasser par l’autre butée');
  assert.equal(plusLongTrajet([{ zone: 1 }], durees), 0);
});
