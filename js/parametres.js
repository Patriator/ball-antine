// Tout ce qui se règle ou se mesure sur le terrain. Pour ajouter un paramètre, une ligne ici suffit à l'afficher.
import * as P from './protocole.js';

/** defaut null : valeur déduite, expliquée par « vide ». */
export const PARAMETRES = {
  premiereBalle: { groupe: 'Cadence', nom: 'Première balle après le départ', unite: 's', min: 0, max: 60, pas: 0.1, defaut: null, vide: 'comme entre deux balles' },
  stabilisation: { groupe: 'Cadence', nom: 'Attente des roues après un changement de zone', unite: 's', min: 0, max: 20, pas: 0.1, defaut: 0 },
  zoneGauche: { groupe: 'Zones, en % du balayage', nom: 'Gauche', unite: '%', min: 0, max: 100, pas: 1, defaut: 0 },
  zoneCentre: { groupe: 'Zones, en % du balayage', nom: 'Centre', unite: '%', min: 0, max: 100, pas: 1, defaut: 50 },
  zoneDroite: { groupe: 'Zones, en % du balayage', nom: 'Droite', unite: '%', min: 0, max: 100, pas: 1, defaut: 100 },
  tolerance: { groupe: 'Zones, en % du balayage', nom: 'Écart accepté sans bouger', unite: '%', min: 0, max: 20, pas: 1, defaut: 3 },
  delaiSeance: { groupe: 'Séances', nom: 'Délai avant le départ', unite: 's', min: 3, max: 60, pas: 1, defaut: 10 },
  capacite: { groupe: 'Séances', nom: 'Balles dans la trémie', unite: '', min: 1, max: 200, pas: 1, defaut: 50 },
  effetDefaut: { groupe: 'Séances', nom: 'Force de l’effet alterné si l’exercice est à plat', unite: '', min: 5, max: P.EFFET_MAX, pas: 1, defaut: 20 },
  delaiCran: { groupe: 'Machine', nom: 'Temps entre deux crans d’élévation', unite: 's', min: 0.2, max: 5, pas: 0.1, defaut: 0.6 },
};

export function borner(cle, v) {
  const { min, max, defaut } = PARAMETRES[cle];
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : defaut;
}

const dans = (v, min, max) => typeof v === 'number' && v >= min && v <= max;
const mesureValide = (m) => m && dans(m.intervalle, P.INTERVALLE_MIN, P.INTERVALLE_MAX) && dans(m.vitesse, P.ROUE_MIN, P.ROUE_MAX) && dans(m.secondes, 0.3, 120);

/** { valeurs, cadences, releves } à partir du texte enregistré, même absent ou abîmé. */
export function lireTerrain(texte) {
  let lu = null;
  try { lu = JSON.parse(texte); } catch { /* illisible : valeurs initiales */ }
  const liste = (l) => (Array.isArray(l) ? l : []);
  return {
    valeurs: Object.fromEntries(Object.keys(PARAMETRES).map((c) => [c, borner(c, lu?.valeurs?.[c])])),
    cadences: liste(lu?.cadences).filter(mesureValide),
    releves: liste(lu?.releves).filter((r) => typeof r?.texte === 'string'),
  };
}

export const positionZone = (valeurs, zone) => ({ 0: valeurs.zoneGauche, 0.5: valeurs.zoneCentre, 1: valeurs.zoneDroite }[zone] ?? zone * 100) / 100;

/**
 * Secondes entre deux balles. Sans mesure, on suppose que l'intervalle est en secondes.
 * Sinon on corrige cette hypothèse par le rapport mesuré, en donnant plus de poids aux réglages proches.
 */
export function cadence(cadences, intervalle, vitesse) {
  let poids = 0;
  let somme = 0;
  for (const m of cadences) {
    const d = ((m.intervalle - intervalle) / 2) ** 2 + ((m.vitesse - vitesse) / 20) ** 2;
    const p = 1 / (d + 1e-6);
    poids += p;
    somme += p * (m.secondes / m.intervalle);
  }
  return poids ? intervalle * (somme / poids) : intervalle;
}

/** Appuis « une balle vient de partir », en ms. Un départ oublié est déduit de la médiane. */
export class ChronoBalles {
  appuis = [];

  /** depart : instant du démarrage de la machine, ou null si elle tournait déjà. */
  constructor(depart = null) {
    this.depart = depart;
  }

  noter(t) {
    if (this.appuis.length && t - this.appuis.at(-1) < 300) return; // double appui
    this.appuis.push(t);
  }

  resultat() {
    const ecarts = this.appuis.slice(1).map((t, i) => t - this.appuis[i]);
    if (ecarts.length < 2) return null;
    const mediane = ecarts.toSorted((a, b) => a - b)[Math.floor(ecarts.length / 2)];
    const nombres = ecarts.map((e) => Math.max(1, Math.round(e / mediane)));
    const balles = nombres.reduce((a, b) => a + b, 0);
    const parBalle = ecarts.map((e, i) => e / nombres[i]);
    return {
      secondes: (this.appuis.at(-1) - this.appuis[0]) / balles / 1000,
      balles,
      oublis: balles - ecarts.length,
      dispersion: (Math.max(...parBalle) - Math.min(...parBalle)) / 1000,
      premiere: this.depart === null ? null : (this.appuis[0] - this.depart) / 1000,
    };
  }
}
