import * as P from './protocole.js';
import { Machine, REGLAGES_INITIAUX } from './machine.js';
import { TransportBluetooth, bluetoothDisponible } from './bluetooth.js';
import { Simulateur } from './simulateur.js';

const $ = (id) => document.getElementById(id);
const CLE = 'ball-antine.reglages';
const PLAGES = {
  vitesse: [P.ROUE_MIN, P.ROUE_MAX],
  effet: [-P.EFFET_MAX, P.EFFET_MAX],
  intervalle: [P.INTERVALLE_MIN, P.INTERVALLE_MAX],
};
const nomEffet = (e) => (e === 0 ? 'À plat' : `${e > 0 ? 'Lifté' : 'Coupé'} ${Math.abs(e)}`);
const TEXTES = { vitesse: (v) => `${v} %`, effet: nomEffet, intervalle: (v) => `${v} s` };

let machine = null;
let verrou = null;

function chargerReglages() {
  const r = { ...REGLAGES_INITIAUX };
  try {
    const lus = JSON.parse(localStorage.getItem(CLE)) ?? {};
    for (const [cle, [min, max]] of Object.entries(PLAGES)) {
      if (Number.isInteger(lus[cle]) && lus[cle] >= min && lus[cle] <= max) r[cle] = lus[cle];
    }
    r.oscillation = lus.oscillation === true;
  } catch { /* réglages illisibles : valeurs initiales */ }
  return r;
}

function statut({ liaison, marche, compte, arretEnAttente }) {
  if (liaison === 'absente') return 'Non connectée';
  if (liaison === 'connexion') return 'Connexion…';
  if (liaison === 'perdue') return 'Liaison perdue, reconnexion…';
  if (arretEnAttente) return 'Arrêt en cours…';
  if (compte !== null) return `Départ dans ${compte} s`;
  return { arret: 'À l’arrêt', demarrage: 'Démarrage…', marche: 'En marche', inconnu: 'Connectée' }[marche];
}

function afficher(m) {
  const { etat, reglages } = m;
  const ouverte = etat.liaison === 'connectee' || etat.liaison === 'perdue';
  const connectee = etat.liaison === 'connectee';
  const active = etat.marche === 'marche' || etat.marche === 'demarrage';

  $('accueil').hidden = ouverte;
  $('pilotage').hidden = $('commandes').hidden = $('deconnecter').hidden = !ouverte;
  $('connecter').disabled = $('simuler').disabled = etat.liaison === 'connexion';
  $('statut').textContent = statut(etat);
  $('statut').classList.toggle('marche', connectee && active);
  $('alerte').hidden = !etat.alerte;
  if ($('alerte').textContent !== etat.alerte) $('alerte').textContent = etat.alerte;

  const r = P.roues(reglages.vitesse, reglages.effet);
  $('haut').textContent = r.haut;
  $('bas').textContent = r.bas;
  $('roue-haut').style.setProperty('--tour', `${60 / r.haut}s`);
  $('roue-bas').style.setProperty('--tour', `${60 / r.bas}s`);
  $('effet-nom').textContent = nomEffet(reglages.effet);
  $('limite').hidden = !r.limitee;
  $('pilotage').classList.toggle('en-marche', connectee && etat.marche === 'marche');

  const effectifs = { ...reglages, vitesse: r.vitesse };
  for (const bloc of document.querySelectorAll('.reglage')) {
    const { cle } = bloc.dataset;
    const texte = TEXTES[cle](effectifs[cle]);
    bloc.querySelector('output').textContent = texte;
    const curseur = bloc.querySelector('input');
    curseur.value = effectifs[cle];
    curseur.setAttribute('aria-valuetext', texte);
  }
  $('oscillation').checked = reglages.oscillation;
  const n = etat.elevation;
  $('elevation').textContent = n === null ? 'non repérée' : `${n} / ${P.ELEVATION_MAX}`;
  $('repere').hidden = n === 0;
  $('monter').disabled = $('descendre').disabled = !connectee;
  $('demarrer').disabled = !connectee || active || etat.compte !== null || etat.arretEnAttente;

  if (ouverte) garderEcranAllume();
  else verrou?.release().catch(() => {});
}

async function garderEcranAllume() {
  if (verrou || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  verrou = { release: async () => {} };
  try {
    verrou = await navigator.wakeLock.request('screen');
    verrou.addEventListener('release', () => { verrou = null; });
  } catch {
    verrou = null;
  }
}

async function ouvrir(transport) {
  $('erreur').textContent = '';
  machine = new Machine(transport, chargerReglages(), afficher);
  try {
    await machine.connecter();
  } catch (e) {
    // NotFoundError : la fenêtre de choix a été fermée sans sélection.
    $('erreur').textContent = e.name === 'NotFoundError' ? 'Aucune machine choisie.' : `Connexion impossible. ${e.message}`;
  }
}

function regler(partiel, envoyer = true) {
  machine.regler(partiel, envoyer);
  if (envoyer) localStorage.setItem(CLE, JSON.stringify(machine.reglages));
}

for (const bloc of document.querySelectorAll('.reglage')) {
  const { cle } = bloc.dataset;
  const [min, max] = PLAGES[cle];
  const curseur = bloc.querySelector('input');
  Object.assign(curseur, { min, max, step: 1 });
  // Pendant le glissement on affiche seulement ; la machine reçoit la valeur au relâchement.
  curseur.addEventListener('input', () => regler({ [cle]: curseur.valueAsNumber }, false));
  curseur.addEventListener('change', () => regler({ [cle]: curseur.valueAsNumber }));
  bloc.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => {
    regler({ [cle]: Math.min(max, Math.max(min, curseur.valueAsNumber + (i ? 1 : -1))) });
  }));
}

$('oscillation').addEventListener('change', (e) => regler({ oscillation: e.target.checked }));
$('monter').addEventListener('click', () => machine.elever(1));
$('descendre').addEventListener('click', () => machine.elever(-1));
$('repere').addEventListener('click', () => machine.poserMinimum());
$('demarrer').addEventListener('click', () => machine.demarrer(Number($('delai').value)));
$('stop').addEventListener('pointerdown', () => machine.arreter());
$('stop').addEventListener('click', (e) => { if (e.detail === 0) machine.arreter(); }); // clavier
$('deconnecter').addEventListener('click', () => machine.deconnecter());

$('connecter').addEventListener('click', () => {
  $('simulateur').hidden = true;
  ouvrir(new TransportBluetooth());
});
$('simuler').addEventListener('click', () => {
  const sim = new Simulateur();
  const montrer = () => {
    const s = sim.machine;
    $('sim-etat').textContent = `${s.marche ? 'Tourne' : 'Arrêtée'} : haute ${s.haut}, basse ${s.bas}, intervalle ${s.intervalle} s, `
      + `${s.oscillation ? 'oscille' : 'fixe'}, élévation ${s.elevation}`;
  };
  sim.surEtat = montrer;
  montrer();
  $('simulateur').hidden = false;
  $('sim-couper').onclick = () => {
    sim.couper(true);
    setTimeout(() => { sim.horsPortee = false; }, 5000);
  };
  ouvrir(sim);
});

if (!bluetoothDisponible()) {
  $('connecter').disabled = true;
  $('erreur').textContent = 'Bluetooth indisponible ici : ouvre cette page dans Chrome, en HTTPS ou sur localhost.';
}

document.addEventListener('visibilitychange', () => {
  if (!machine) return;
  if (document.visibilityState === 'hidden') machine.annulerCompte(); // pas de départ hors de vue
  else afficher(machine);
});
addEventListener('beforeunload', (e) => {
  if (machine && ['marche', 'demarrage'].includes(machine.etat.marche)) e.preventDefault();
});

navigator.serviceWorker?.register('sw.js').catch(() => {});
