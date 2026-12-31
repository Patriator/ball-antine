import test from 'node:test';
import assert from 'node:assert/strict';
import { ChronoBalles, PARAMETRES, borner, cadence, lireTerrain, positionZone } from '../js/parametres.js';
import { Simulateur } from '../js/simulateur.js';

const proche = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

test('paramètres : valeurs initiales valides, bornes, données abîmées', () => {
  for (const [cle, p] of Object.entries(PARAMETRES)) assert.equal(borner(cle, p.defaut), p.defaut, cle);
  assert.equal(borner('capacite', 999), 200);
  assert.equal(borner('premiereBalle', NaN), null);
  assert.equal(lireTerrain('{').valeurs.delaiSeance, 10);
  const t = lireTerrain(JSON.stringify({ valeurs: { capacite: 70, inconnu: 1 }, cadences: [{ intervalle: 5, vitesse: 50, secondes: 4 }, { intervalle: 5 }, null], releves: [{ texte: 'a' }, 3] }));
  assert.equal(t.valeurs.capacite, 70);
  assert.equal('inconnu' in t.valeurs, false);
  assert.equal(t.cadences.length, 1);
  assert.equal(t.releves.length, 1);
  assert.equal(positionZone({ ...t.valeurs, zoneDroite: 90 }, 1), 0.9);
});

test('cadence : hypothèse sans mesure, exacte au point mesuré, raisonnable ailleurs', () => {
  assert.equal(cadence([], 5, 50), 5);
  const mesures = [{ intervalle: 5, vitesse: 50, secondes: 4 }, { intervalle: 5, vitesse: 90, secondes: 3 }];
  proche(cadence(mesures, 5, 50), 4);
  proche(cadence(mesures, 5, 90), 3);
  const milieu = cadence(mesures, 5, 70);
  assert.ok(milieu > 3 && milieu < 4);
  for (const i of [2, 10]) for (const v of [30, 100]) {
    const c = cadence(mesures, i, v);
    assert.ok(c >= i * 0.6 - 1e-9 && c <= i * 0.8 + 1e-9);
  }
});

test('chronomètre : moyenne, balle oubliée, double appui', () => {
  const c = new ChronoBalles(1000);
  for (const t of [3500, 7500, 7600, 11600, 19500, 23500]) c.noter(t);
  const r = c.resultat();
  proche(r.secondes, 4);
  assert.equal(r.balles, 5);
  assert.equal(r.oublis, 1);
  assert.equal(r.premiere, 2.5);
  assert.equal(new ChronoBalles().resultat(), null);
});

test('simulateur : balles comptées selon sa propre cadence', () => {
  const sim = new Simulateur();
  Object.assign(sim.machine, { marche: true, intervalle: 5, haut: 50, bas: 50 }); // 4,5 s
  let n = 0;
  for (let t = 0; t <= 2400; t += 100) n = sim.compter(t);
  assert.equal(n, 0);
  for (let t = 2500; t <= 11700; t += 100) n = sim.compter(t);
  assert.equal(n, 3);
});
