import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/protocole.js';

const r = (haut, bas, intervalle, oscillation) => ({ haut, bas, intervalle, oscillation });

test('les trames sont identiques aux 22 trames de l’application officielle', () => {
  const vues = readFileSync(new URL('trames-officielles.txt', import.meta.url), 'utf8').trim().split(/\r?\n/);
  const attendues = [
    P.demarrer(r(100, 70, 2, true)), P.regler(r(100, 75, 2, true)), P.regler(r(100, 70, 2, true)),
    P.regler(r(100, 70, 3, true)), P.monter(), P.regler(r(100, 70, 3, true)), P.regler(r(100, 70, 3, false)),
    P.regler(r(100, 70, 3, true)), P.arreter(r(100, 70, 3)),
    ...Array(6).fill(P.descendre()), P.monter(), P.monter(),
    P.regler(r(95, 65, 3, true)), P.regler(r(90, 60, 3, true)), P.regler(r(95, 55, 3, true)),
    P.regler(r(90, 60, 3, true)), P.arreter(r(90, 60, 3)),
  ].map((t) => [...t].map((o) => o.toString(16).padStart(2, '0')).join(' '));
  assert.deepEqual(attendues, vues);
});

test('l’effet est conservé et les roues restent dans la plage', () => {
  for (let v = 30; v <= 100; v++) {
    for (let e = -P.EFFET_MAX; e <= P.EFFET_MAX; e++) {
      const { haut, bas } = P.roues(v, e);
      assert.equal(haut - bas, e);
      assert.ok(Math.min(haut, bas) >= 30 && Math.max(haut, bas) <= 100);
    }
  }
  assert.deepEqual(P.roues(75, 30), { haut: 90, bas: 60, vitesse: 75, limitee: false });
  assert.deepEqual(P.roues(70, -20), { haut: 60, bas: 80, vitesse: 70, limitee: false });
  assert.deepEqual(P.roues(100, 30), { haut: 100, bas: 70, vitesse: 85, limitee: true });
});

test('les valeurs hors plage sont refusées', () => {
  for (const x of [r(101, 50, 3), r(50, 29, 3), r(50, 50, 1), r(50, 50, 11), r(50.5, 50, 3), r(NaN, 50, 3)]) {
    assert.throws(() => P.demarrer(x), RangeError);
    assert.throws(() => P.regler(x), RangeError);
  }
});
