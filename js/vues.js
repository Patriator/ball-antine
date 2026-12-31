// Écrans « Exercices » et « Séances ». Jamais de fenêtre bloquante : STOP doit rester accessible.
import { CYCLES, LIMITES as L, ZONES, ZONES_MAX, nomZone } from './limites.js';
import { bloc, etapeZone, seance as nouvelleSeance } from './carnet.js';

export const nomEffet = (e) => (e === 0 ? 'À plat' : `${e > 0 ? 'Lifté' : 'Coupé'} ${Math.abs(e)}`);

export function resume(e) {
  return [
    `Vitesse ${e.vitesse} %`, nomEffet(e.effet).toLowerCase(), `intervalle ${e.intervalle} s`,
    e.oscillation && !e.parcours.length && 'oscillation', e.elevation !== null && `hauteur ${e.elevation}`,
    e.alternance > 0 && `${CYCLES[e.cycle]} ${e.alternance === 1 ? 'à chaque balle' : `toutes les ${e.alternance} balles`}`,
    e.parcours.length > 0 && `parcours : ${e.parcours.map((z) => `${z.balles} ${z.zone === 0.5 ? 'au centre' : `à ${nomZone(z.zone)}`}${z.effet === null ? '' : ` (${EFFETS_ZONE[z.effet]})`}`).join(' puis ')}`,
  ].filter(Boolean).join(', ');
}

const EFFETS_ZONE = { 1: 'lifté', 0: 'à plat', '-1': 'coupé' };

function el(balise, props = {}, ...enfants) {
  const n = Object.assign(document.createElement(balise), props);
  n.append(...enfants);
  return n;
}
const bouton = (texte, onclick, className = '') => el('button', { type: 'button', textContent: texte, onclick, className });

/** Éditeur de parcours : modifie le tableau `etapes` sur place. */
export function editeurParcours(racine, etapes, surChangement) {
  const redessiner = () => { editeurParcours(racine, etapes, surChangement); surChangement(); };
  const options = (choix, valeur) => choix.map(([v, t]) => el('option', { value: String(v), textContent: t, selected: String(v) === String(valeur) }));
  const lignes = etapes.map((z, i) => {
    const zone = el('select', { onchange: () => { z.zone = Number(zone.value); surChangement(); } }, ...options(ZONES.map(([v, t]) => [v, t[0].toUpperCase() + t.slice(1)]), z.zone));
    const effet = el('select', { onchange: () => { z.effet = effet.value === '' ? null : Number(effet.value); } }, ...options([['', 'Idem'], [1, 'Lifté'], [0, 'À plat'], [-1, 'Coupé']], z.effet ?? ''));
    const retirer = bouton('✕', () => { etapes.splice(i, 1); redessiner(); }, 'danger');
    retirer.ariaLabel = `Retirer l’étape ${i + 1}`;
    retirer.disabled = etapes.length === 1;
    return el('div', { className: 'etape' }, el('label', {}, 'Zone', zone), nombre('Balles', z, 'balles', ...L.ballesZone), el('label', {}, 'Effet', effet), retirer);
  });
  const ajouter = bouton('Ajouter une zone', () => { etapes.push(etapeZone({ zone: etapes.at(-1)?.zone === 0 ? 1 : 0 })); redessiner(); });
  ajouter.disabled = etapes.length >= ZONES_MAX;
  racine.replaceChildren(...lignes, ajouter, el('p', { className: 'note', id: 'parcours-duree' }));
}

function boutonSupprimer(action) {
  const b = bouton('Supprimer', () => {
    if (b.dataset.sur) return action();
    b.dataset.sur = '1';
    b.textContent = 'Confirmer la suppression';
  }, 'danger');
  return b;
}

export function vueExercices(racine, carnet, { sauver, lancer, charger }) {
  const fiches = carnet.exercices.map((e) => {
    const message = el('p', { className: 'note' });
    message.setAttribute('role', 'status');
    return el('article', { className: 'fiche' },
      el('h3', { textContent: e.nom }),
      el('p', { textContent: resume(e) }),
      el('div', { className: 'actions' },
        bouton('Lancer', () => lancer(e), 'principal'),
        bouton('Régler', () => charger(e)),
        boutonSupprimer(() => {
          const s = carnet.seances.find((x) => x.blocs.some((b) => b.exercice === e.id));
          if (s) return void (message.textContent = `Utilisé dans la séance « ${s.nom} » : retire-le d’abord.`);
          carnet.exercices.splice(carnet.exercices.indexOf(e), 1);
          sauver();
        })),
      message);
  });
  racine.replaceChildren(el('div', { className: 'liste' }, ...fiches,
    el('p', { className: 'note', textContent: 'Pour créer un exercice, règle la machine dans « Réglages », puis enregistre.' })));
}

function nombre(libelle, objet, cle, min, max) {
  const champ = el('input', { type: 'number', inputMode: 'numeric', min, max, step: 1, value: objet[cle], required: true });
  champ.addEventListener('input', () => { if (champ.checkValidity()) objet[cle] = champ.valueAsNumber; });
  return el('label', {}, libelle, champ);
}

function editeur(racine, original, carnet, fermer) {
  const s = structuredClone(original);
  const nom = el('input', { value: s.nom, maxLength: 40, required: true, oninput: () => { s.nom = nom.value; } });
  const blocs = el('div', { className: 'liste' });
  const erreur = el('p', { className: 'note' });
  erreur.setAttribute('role', 'alert');

  const dessinerBlocs = () => blocs.replaceChildren(...s.blocs.map((b, i) => {
    const choix = el('select', { onchange: () => { b.exercice = choix.value; } },
      ...carnet.exercices.map((e) => el('option', { value: e.id, textContent: e.nom, selected: e.id === b.exercice })));
    return el('fieldset', {},
      el('legend', { textContent: `Bloc ${i + 1}` }),
      el('label', {}, 'Exercice', choix),
      el('div', { className: 'deux' },
        nombre('Balles', b, 'balles', ...L.balles), nombre('Séries', b, 'series', ...L.series),
        nombre('Pause après (s)', b, 'pause', ...L.pause), nombre('Vitesse + par série', b, 'plusVitesse', ...L.plusVitesse),
        nombre('Intervalle − par série', b, 'moinsIntervalle', ...L.moinsIntervalle)),
      el('div', { className: 'actions' },
        ...(i > 0 ? [bouton('Monter', () => { s.blocs.splice(i - 1, 0, s.blocs.splice(i, 1)[0]); dessinerBlocs(); })] : []),
        bouton('Retirer', () => { s.blocs.splice(i, 1); dessinerBlocs(); }, 'danger')));
  }));
  dessinerBlocs();

  const form = el('form', { className: 'panneau', onsubmit: (ev) => {
    ev.preventDefault();
    if (!s.blocs.length) return void (erreur.textContent = 'Ajoute au moins un bloc.');
    fermer(nouvelleSeance(s));
  } },
  el('h2', { textContent: 'Séance' }),
  el('label', {}, 'Nom', nom), blocs,
  bouton('Ajouter un bloc', () => { s.blocs.push(bloc({ exercice: carnet.exercices[0]?.id })); dessinerBlocs(); }),
  el('div', { className: 'deux' }, nombre('Vitesse max (progression)', s, 'vitesseMax', ...L.vitesse), nombre('Intervalle min (progression)', s, 'intervalleMin', ...L.intervalle)),
  erreur,
  el('div', { className: 'actions' }, el('button', { className: 'principal', textContent: 'Enregistrer' }), bouton('Annuler', () => fermer(null))));
  racine.replaceChildren(form);
}

export function vueSeances(racine, carnet, options, { sauver, lancer }) {
  const noms = new Map(carnet.exercices.map((e) => [e.id, e.nom]));
  const modifier = (s) => {
    editeur(racine, s, carnet, (resultat) => {
      const i = carnet.seances.findIndex((x) => x.id === s.id);
      if (resultat) carnet.seances.splice(i < 0 ? carnet.seances.length : i, i < 0 ? 0 : 1, resultat);
      sauver();
    });
    scrollTo(0, 0);
  };
  const fiches = carnet.seances.map((s) => el('article', { className: 'fiche' },
    el('h3', { textContent: s.nom }),
    el('ol', {}, ...s.blocs.map((b) => el('li', { textContent: `${noms.get(b.exercice)}, ${b.series > 1 ? `${b.series} × ` : ''}${b.balles} balles`
      + `${b.series > 1 && b.plusVitesse ? `, vitesse +${b.plusVitesse} par série` : ''}${b.series > 1 && b.moinsIntervalle ? `, intervalle −${b.moinsIntervalle} par série` : ''}` }))),
    el('div', { className: 'actions' },
      Object.assign(bouton('Lancer', () => lancer(s), 'principal'), { disabled: !s.blocs.length }),
      bouton('Modifier', () => modifier(s)),
      boutonSupprimer(() => { carnet.seances.splice(carnet.seances.indexOf(s), 1); sauver(); }))));

  const capacite = el('select', { onchange: () => { options.capacite = Number(capacite.value); sauver(); } },
    ...[25, 50, 100].map((n) => el('option', { value: n, textContent: `${n} balles`, selected: n === options.capacite })));
  const voix = el('input', { type: 'checkbox', checked: options.voix, onchange: () => { options.voix = voix.checked; sauver(); } });
  racine.replaceChildren(el('div', { className: 'liste' }, ...fiches,
    Object.assign(bouton('Créer une séance', () => modifier(nouvelleSeance({ nom: 'Nouvelle séance', blocs: [{ exercice: carnet.exercices[0]?.id }] }))), { disabled: !carnet.exercices.length }),
    el('div', { className: 'panneau' },
      el('label', {}, 'Balles chargées dans la trémie', capacite),
      el('label', { className: 'case' }, voix, 'Annonces vocales'))));
}
