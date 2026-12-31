import * as P from './protocole.js';
import { Machine, REGLAGES_INITIAUX } from './machine.js';
import { TransportBluetooth, bluetoothDisponible } from './bluetooth.js';
import { Simulateur } from './simulateur.js';
import { Seance } from './seance.js';
import { CYCLES, nomZone } from './limites.js';
import { plusLongTrajet } from './balayage.js';
import { exercice, etapeZone, lireCarnet, derouler } from './carnet.js';
import { editeurParcours, nomEffet, resume, vueExercices, vueSeances } from './vues.js';

const $ = (id) => document.getElementById(id);
const CLE = 'ball-antine.reglages';
const CLE_BALAYAGE = 'ball-antine.balayage';
const CLE_CARNET = 'ball-antine.carnet';
const CLE_OPTIONS = 'ball-antine.options';
const PLAGES = {
  vitesse: [P.ROUE_MIN, P.ROUE_MAX],
  effet: [-P.EFFET_MAX, P.EFFET_MAX],
  intervalle: [P.INTERVALLE_MIN, P.INTERVALLE_MAX],
};
const TEXTES = { vitesse: (v) => `${v} %`, effet: nomEffet, intervalle: (v) => `${v} s` };

let machine = null;
let verrou = null;
let seance = null;
let minuterieSim;
let parcours = [etapeZone({ zone: 0 }), etapeZone({ zone: 1 })];
let vue = 'pilotage';
const carnet = lireCarnet(localStorage.getItem(CLE_CARNET));
const options = { capacite: 50, voix: true };
try {
  const lues = JSON.parse(localStorage.getItem(CLE_OPTIONS)) ?? {};
  if ([25, 50, 100].includes(lues.capacite)) options.capacite = lues.capacite;
  options.voix = lues.voix !== false;
} catch { /* options illisibles : valeurs initiales */ }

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
  $('commandes').hidden = !ouverte;
  $('deconnecter').hidden = $('onglets').hidden = !ouverte || seance !== null;
  $('encours').hidden = !ouverte || seance === null;
  for (const b of document.querySelectorAll('#onglets button')) {
    const choisi = b.dataset.vue === vue;
    $(b.dataset.vue).hidden = !ouverte || seance !== null || !choisi;
    b.toggleAttribute('aria-current', choisi);
  }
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
  $('repere').hidden = $('reperer').hidden = n !== null;
  $('reperer').disabled = !connectee;
  $('enregistrer').elements.hauteur.disabled = n === null;
  $('monter').disabled = $('descendre').disabled = !connectee;
  const enPause = seance && !seance.active;
  $('demarrer').textContent = !seance ? 'Démarrer' : { recharge: 'Recharge faite', suspendue: 'Reprendre' }[seance.etat.phase] ?? 'En cours';
  $('demarrer').disabled = !connectee || active || etat.compte !== null || etat.arretEnAttente || (seance !== null && !enPause);
  $('demarrer').hidden = !seance && vue !== 'pilotage'; // ailleurs, il lancerait les réglages manuels
  if (seance) afficherSeance();
  else afficherDirection(m);

  if (ouverte) garderEcranAllume();
  else verrou?.release().catch(() => {});
}

function lireDurees() {
  try {
    const { droite, gauche, pause } = JSON.parse(localStorage.getItem(CLE_BALAYAGE));
    if ([droite, gauche].every((d) => Number.isFinite(d) && d > 500 && d < 60000)) {
      return { droite, gauche, pause: ['gauche', 'droite'].includes(pause) ? pause : 'aucune' };
    }
  } catch { /* pas encore calibré */ }
  return null;
}

const secondes = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

function afficherDirection(m) {
  const b = m.balayage;
  const enMarche = m.etat.liaison === 'connectee' && m.etat.marche === 'marche' && !m.etat.arretEnAttente;
  b.avancer(Date.now());
  const connue = b.x !== null && (b.durees !== null || !b.pivote);
  $('axe').classList.toggle('inconnue', !connue);
  if (connue) $('axe').firstElementChild.style.left = `${b.x * 100}%`;
  const ecart = b.dispersion();
  $('dir-etat').textContent = b.durees
    ? `Vers la droite ${secondes(b.durees.droite)}, vers la gauche ${secondes(b.durees.gauche)}${ecart ? `, écart entre passages ${secondes(ecart)}` : ''}`
    : 'Pas encore calibrée';
  const n = b.mesures.length;
  $('dir-aide').textContent = b.pivote && !b.durees
    ? `Touche le bon bouton à chaque butée : ${Math.min(n, 5)} passage${n > 1 ? 's' : ''} sur 5.`
    : b.pivote && m.visee == null ? 'Tu peux continuer à toucher les butées pour affiner la mesure.'
      : b.pivote ? 'Orientation en cours…'
        : !b.durees ? 'Trémie vide, démarre avec l’oscillation, puis touche un bouton à chaque butée.'
          : b.x === null ? 'Position inconnue : démarre avec l’oscillation et touche un bouton quand elle arrive en butée.'
            : enMarche ? 'Choisis une direction et vérifie où elle s’arrête.' : 'Démarre la machine pour l’orienter.';
  for (const z of document.querySelectorAll('[data-viser]')) z.disabled = !enMarche || !b.durees || b.x === null;
  $('dir-refaire').hidden = $('dir-pause').hidden = !b.durees;
  if (b.durees) $('dir-pause').lastElementChild.value = b.durees.pause;
}

function dureeParcours() {
  const note = $('parcours-duree');
  if (!note) return;
  const durees = machine?.balayage.durees;
  const max = durees ? plusLongTrajet(parcours, durees) : 0;
  const trop = max > (machine?.reglages.intervalle ?? 5) * 1000;
  note.textContent = !durees ? 'Calibre la direction ci-dessus avant de lancer un parcours.'
    : `Trajet le plus long : ${secondes(max)}.${trop ? ' Des balles partiront pendant ce trajet ; elles ne comptent pas pour la zone.' : ''}`;
}

function montrerParcours() {
  const oui = $('enregistrer').elements.mode.value === 'parcours';
  $('parcours').hidden = !oui;
  if (!oui) return;
  editeurParcours($('parcours'), parcours, dureeParcours);
  dureeParcours();
}

function signaler(cote) {
  machine.signalerButee(cote);
  if (machine.balayage.durees) localStorage.setItem(CLE_BALAYAGE, JSON.stringify(machine.balayage.durees));
}

function afficherSeance() {
  const { phase, index, balles, tremie, reste, message } = seance.etat;
  const e = seance.etape;
  const suivante = seance.etapes[index + 1];
  $('sc-bloc').textContent = `Bloc ${index + 1} sur ${seance.etapes.length}${e.series > 1 ? `, série ${e.serie} sur ${e.series}` : ''}`;
  $('sc-nom').textContent = e.nom;
  $('sc-compte').textContent = phase === 'preparation' ? `${reste} s` : `≈ ${balles} / ${e.balles}`;
  $('sc-detail').textContent = resume({ ...e, effet: phase === 'jeu' ? machine.reglages.effet : e.effet });
  $('sc-barre').value = balles / e.balles;
  $('sc-message').textContent = message;
  const { zone } = seance;
  $('sc-zone').textContent = !zone ? '' : phase === 'jeu' && zone.enPlace ? `Zone : ${nomZone(zone.zone)}` : `Prochaine zone : ${nomZone(zone.zone)}`;
  $('sc-suite').textContent = suivante ? `Ensuite : ${suivante.nom}${suivante.series > 1 ? ` (série ${suivante.serie})` : ''}` : 'Dernier bloc';
  $('sc-tremie').textContent = `Trémie : environ ${Math.max(0, tremie)} balles`;
}

function annoncer(phrase) {
  if (!options.voix || !globalThis.speechSynthesis) return;
  speechSynthesis.cancel();
  const v = new SpeechSynthesisUtterance(phrase);
  v.lang = 'fr-FR';
  speechSynthesis.speak(v);
}

function lancerSeance(etapes) {
  if (!etapes.length || seance || machine.etat.liaison !== 'connectee' || machine.etat.arretEnAttente) return;
  if (etapes.some((e) => e.parcours.length) && !machine.directionConnue) {
    montrer('pilotage');
    $('avis').textContent = machine.balayage.durees
      ? 'Avant ce parcours, indique une butée dans « Direction » : l’application ne connaît pas encore la position de la machine.'
      : 'Avant ce parcours, calibre le balayage dans « Direction ».';
    $('avis').hidden = false;
    $('direction').scrollIntoView({ block: 'center' });
    return;
  }
  $('avis').hidden = true;
  seance = new Seance(machine, etapes, {
    capacite: options.capacite,
    annoncer,
    surChangement: (s) => {
      if (s.etat.phase === 'finie') seance = null;
      afficher(machine);
    },
  });
  seance.lancer();
  scrollTo(0, 0);
}

function arretUrgence() {
  if (seance?.active) seance.suspendre('Séance en pause.');
  else machine.arreter();
}

function sauver() {
  localStorage.setItem(CLE_CARNET, JSON.stringify(carnet));
  localStorage.setItem(CLE_OPTIONS, JSON.stringify(options));
  dessiner();
}

function dessiner() {
  vueExercices($('exercices'), carnet, {
    sauver,
    lancer: (e) => lancerSeance(derouler({ vitesseMax: 100, intervalleMin: 2, blocs: [{ exercice: e.id, balles: options.capacite, series: 1, pause: 5, plusVitesse: 0, moinsIntervalle: 0 }] }, carnet.exercices)),
    charger: (e) => {
      const { vitesse, effet, intervalle, oscillation } = e;
      regler({ vitesse, effet, intervalle, oscillation });
      if (e.elevation !== null) machine.allerElevation(e.elevation);
      $('enregistrer').elements.nom.value = e.nom;
      $('enregistrer').elements.alternance.value = e.alternance;
      $('enregistrer').elements.cycle.value = e.cycle;
      $('enregistrer').elements.mode.value = e.parcours.length ? 'parcours' : 'libre';
      if (e.parcours.length) parcours = structuredClone(e.parcours);
      montrerParcours();
      montrer('pilotage');
    },
  });
  vueSeances($('seances'), carnet, options, { sauver, lancer: (s) => lancerSeance(derouler(s, carnet.exercices)) });
}

function montrer(nom) {
  vue = nom;
  $('avis').hidden = true;
  afficher(machine);
  scrollTo(0, 0);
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
  machine = new Machine(transport, chargerReglages(), (m) => {
    seance?.observer();
    afficher(m);
  }, { durees: lireDurees() });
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
$('butee-gauche').addEventListener('pointerdown', () => signaler('gauche'));
$('butee-droite').addEventListener('pointerdown', () => signaler('droite'));
$('butee-gauche').addEventListener('click', (e) => { if (e.detail === 0) signaler('gauche'); });
$('butee-droite').addEventListener('click', (e) => { if (e.detail === 0) signaler('droite'); });
for (const z of document.querySelectorAll('[data-viser]')) z.addEventListener('click', () => machine.viser(Number(z.dataset.viser)));
$('dir-refaire').addEventListener('click', () => {
  localStorage.removeItem(CLE_BALAYAGE);
  machine.balayage.durees = null;
  machine.balayage.mesures = [];
  machine.balayage.x = null;
  afficher(machine);
});
$('dir-pause').lastElementChild.addEventListener('change', (e) => {
  machine.balayage.avancer(Date.now());
  machine.balayage.durees.pause = e.target.value;
  machine.balayage.attente = 0;
  localStorage.setItem(CLE_BALAYAGE, JSON.stringify(machine.balayage.durees));
  dureeParcours();
});
$('enregistrer').elements.mode.addEventListener('change', montrerParcours);
// Le repère glisse pendant le balayage.
setInterval(() => { if (machine?.balayage.pivote && !seance && vue === 'pilotage') afficherDirection(machine); }, 100);
$('enregistrer').elements.cycle.append(...Object.entries(CYCLES).map(([v, t]) => new Option(t, v)));

$('reperer').addEventListener('click', () => machine.allerElevation(0));
$('demarrer').addEventListener('click', () => (seance ? seance.reprendre() : machine.demarrer(Number($('delai').value))));
$('stop').addEventListener('pointerdown', arretUrgence);
$('stop').addEventListener('click', (e) => { if (e.detail === 0) arretUrgence(); }); // clavier
$('sc-quitter').addEventListener('click', () => seance?.terminer());
for (const b of document.querySelectorAll('#onglets button')) b.addEventListener('click', () => montrer(b.dataset.vue));

$('enregistrer').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const { nom, hauteur, alternance, cycle, mode } = ev.target.elements;
  const ancien = carnet.exercices.find((e) => e.nom === nom.value.trim());
  const e = exercice({
    ...machine.reglages,
    vitesse: P.roues(machine.reglages.vitesse, machine.reglages.effet).vitesse,
    id: ancien?.id,
    nom: nom.value,
    elevation: hauteur.checked && !hauteur.disabled ? machine.etat.elevation : null,
    alternance: Number(alternance.value),
    cycle: cycle.value,
    parcours: mode.value === 'parcours' ? structuredClone(parcours) : [],
  });
  if (ancien) carnet.exercices[carnet.exercices.indexOf(ancien)] = e;
  else carnet.exercices.push(e);
  sauver();
  $('enregistre').textContent = `« ${e.nom} » ${ancien ? 'mis à jour' : 'enregistré'}.`;
});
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
      + `${s.oscillation ? 'oscille' : 'fixe'}, élévation ${s.elevation}, direction réelle ${Math.round((sim.axe.avancer(Date.now()), sim.axe.x) * 100)} %`;
  };
  sim.surEtat = montrer;
  clearInterval(minuterieSim);
  minuterieSim = setInterval(montrer, 200);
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
  if (document.visibilityState === 'hidden') {
    machine.annulerCompte(); // pas de départ hors de vue
    seance?.suspendre('Séance en pause : l’application est passée en arrière-plan.');
  }
  else afficher(machine);
});
addEventListener('beforeunload', (e) => {
  if (seance || (machine && ['marche', 'demarrage'].includes(machine.etat.marche))) e.preventDefault();
});

navigator.serviceWorker?.register('sw.js').catch(() => {});
dessiner();
