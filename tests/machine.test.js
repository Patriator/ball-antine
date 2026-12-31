import test from 'node:test';
import assert from 'node:assert/strict';
import { Machine } from '../js/machine.js';
import { Simulateur } from '../js/simulateur.js';
import { decoder } from '../js/protocole.js';

const attendre = (ms) => new Promise((r) => setTimeout(r, ms));
const OPTIONS = { delaiEcriture: 60, delaiModele: 60, pauseArret: 5, delaiCran: 0, entretien: 1e6, seconde: 15, reconnexions: Array(10).fill(15) };

async function monter(t, options = {}) {
  const sim = new Simulateur(3);
  const m = new Machine(sim, {}, () => {}, { ...OPTIONS, ...options });
  t.after(() => { clearInterval(m.minuterie); clearInterval(m.decompte); });
  await m.connecter();
  sim.recues.length = 0;
  return { sim, m };
}
const ordres = (sim) => sim.recues.map(decoder).filter(Boolean);

test('à l’arrêt, aucun réglage n’est transmis', async (t) => {
  const { sim, m } = await monter(t);
  m.regler({ vitesse: 80, effet: 10, oscillation: true });
  await attendre(30);
  assert.equal(sim.recues.length, 0);
  assert.equal(sim.machine.marche, false);
});

test('démarrage, réglage en marche puis arrêt', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer();
  await attendre(30);
  assert.equal(m.etat.marche, 'marche');
  m.regler({ vitesse: 60, effet: -20 });
  await attendre(30);
  assert.deepEqual([sim.machine.haut, sim.machine.bas], [50, 70]);
  m.arreter();
  await attendre(50);
  assert.equal(m.etat.marche, 'arret');
  assert.equal(sim.machine.marche, false);
});

test('aucun réglage ne part après STOP, même dans une rafale', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer();
  await attendre(30);
  for (let v = 40; v < 90; v++) m.regler({ vitesse: v });
  m.elever(1);
  m.arreter();
  m.regler({ vitesse: 95 });
  m.elever(1);
  await attendre(80);
  m.regler({ vitesse: 40 });
  await attendre(30);
  assert.equal(sim.machine.marche, false);
  assert.equal(ordres(sim).at(-1).commande, 7);
  assert.equal(ordres(sim).at(-1).donnees[4], 0);
  assert.ok(ordres(sim).length <= 5, 'les réglages intermédiaires sont regroupés');
});

test('STOP pendant l’envoi du démarrage arrête la machine', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer();
  m.arreter();
  await attendre(60);
  assert.equal(sim.machine.marche, false);
  assert.equal(m.etat.marche, 'arret');
});

test('un réglage changé pendant l’envoi du démarrage est bien transmis', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer();
  m.regler({ vitesse: 72 });
  await attendre(40);
  assert.equal(sim.machine.haut, 72);
});

test('STOP annule le compte à rebours', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer(3);
  await attendre(20);
  m.arreter();
  await attendre(100);
  assert.equal(m.etat.compte, null);
  assert.ok(!ordres(sim).some((o) => o.commande === 7 && o.donnees[4] === 1));
});

test('un STOP demandé pendant une coupure part dès la reconnexion', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer();
  await attendre(30);
  sim.couper(true);
  assert.equal(m.etat.liaison, 'perdue');
  assert.match(m.etat.alerte, /peut continuer/);
  m.arreter();
  assert.match(m.etat.alerte, /non transmis/);
  assert.equal(sim.machine.marche, true);
  sim.horsPortee = false;
  await attendre(100);
  assert.equal(m.etat.liaison, 'connectee');
  assert.equal(sim.machine.marche, false);
});

test('après une coupure, rien ne redémarre tout seul', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer(2);
  sim.couper();
  await attendre(120);
  m.regler({ vitesse: 90 });
  await attendre(30);
  assert.equal(m.etat.liaison, 'connectee');
  assert.equal(sim.machine.marche, false);
  assert.equal(ordres(sim).length, 0);
});

test('une écriture sans réponse n’est jamais présentée comme un arrêt réussi', async (t) => {
  const { sim, m } = await monter(t, { reconnexions: [1000] });
  m.demarrer();
  await attendre(30);
  sim.ecrire = () => new Promise(() => {});
  m.arreter();
  await attendre(120);
  assert.equal(m.etat.arretEnAttente, true);
  assert.notEqual(m.etat.marche, 'arret');
  assert.ok(m.etat.alerte);
  await m.deconnecter();
});

test('se déconnecter arrête d’abord la machine', async (t) => {
  const { sim, m } = await monter(t);
  m.demarrer();
  await attendre(30);
  assert.equal(await m.deconnecter(), true);
  assert.equal(sim.machine.marche, false);
  assert.equal(m.etat.liaison, 'absente');
});

test('un autre modèle est refusé', async () => {
  const sim = new Simulateur(1);
  const m = new Machine(sim, {}, () => {}, OPTIONS);
  sim.ecrire = async () => sim.surNotification(Uint8Array.of(0x7e, 0x3a, 0x0a, 0x01, 0x03, 0xc6, 0x0d, 0x0a));
  await assert.rejects(m.connecter(), /Modèle non reconnu/);
  assert.equal(m.etat.liaison, 'absente');
});

test('l’élévation se compte depuis le minimum et s’arrête aux butées', async (t) => {
  const { sim, m } = await monter(t);
  sim.machine.elevation = 0;
  m.elever(1);
  await attendre(20);
  assert.equal(m.etat.elevation, null, 'position inconnue tant qu’elle n’est pas repérée');
  m.elever(-1);
  await attendre(20);
  m.poserMinimum();
  m.elever(-1); m.elever(1); m.elever(1);
  await attendre(40);
  assert.equal(m.etat.elevation, 2);
  assert.equal(sim.machine.elevation, 2);
  assert.equal(sim.machine.marche, false);
});

test('25 crans vers le bas suffisent à repérer le minimum', async (t) => {
  const { sim, m } = await monter(t);
  for (let i = 0; i < 25; i++) { m.elever(-1); await attendre(12); }
  await attendre(40);
  assert.equal(m.etat.elevation, 0);
  assert.equal(sim.machine.elevation, 0);
});

test('aller à une hauteur : repérage en bas puis montée, sans démarrer', async (t) => {
  const { sim, m } = await monter(t);
  m.allerElevation(4);
  await attendre(600);
  assert.equal(sim.machine.elevation, 4);
  assert.equal(m.etat.elevation, 4);
  assert.equal(sim.machine.marche, false);
});

test('STOP interrompt aussitôt un déplacement en hauteur', async (t) => {
  const { sim, m } = await monter(t, { delaiCran: 40 });
  m.allerElevation(0);
  await attendre(60);
  const avant = sim.recues.length;
  m.arreter();
  await attendre(200);
  assert.equal(m.etat.marche, 'arret');
  const apres = sim.recues.slice(avant).map(decoder);
  // Au plus un cran déjà en cours d'envoi, puis uniquement des arrêts.
  assert.ok(apres.slice(1).every((o) => o.commande === 7 && o.donnees[4] === 0));
  assert.ok(apres.length <= 3);
});
