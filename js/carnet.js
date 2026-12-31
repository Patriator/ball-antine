// Exercices et séances enregistrés sur l'appareil.
import * as P from './protocole.js';
import { CYCLES, LIMITES as L, ZONES_MAX, nomZone } from './limites.js';

const entier = (v, min, max, defaut) => (Number.isInteger(v) ? Math.min(max, Math.max(min, v)) : defaut);
const texte = (v, defaut) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 40) : defaut);
export const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Étape d'un parcours. effet : null = celui de l'exercice, sinon 1 lifté, 0 à plat, -1 coupé. */
export function etapeZone(z = {}) {
  return {
    zone: nomZone(z.zone) ? z.zone : 0.5,
    balles: entier(z.balles, ...L.ballesZone, 3),
    effet: [1, 0, -1].includes(z.effet) ? z.effet : null,
  };
}

export function exercice(e = {}) {
  return {
    id: texte(e.id, nouvelId()),
    nom: texte(e.nom, 'Sans nom'),
    vitesse: entier(e.vitesse, P.ROUE_MIN, P.ROUE_MAX, 50),
    effet: entier(e.effet, -P.EFFET_MAX, P.EFFET_MAX, 0),
    intervalle: entier(e.intervalle, P.INTERVALLE_MIN, P.INTERVALLE_MAX, 5),
    oscillation: e.oscillation === true,
    elevation: Number.isInteger(e.elevation) ? entier(e.elevation, 0, P.ELEVATION_MAX) : null, // null : ne pas toucher
    alternance: entier(e.alternance, 0, 50, 0), // change d'effet toutes les n balles, 0 = non
    cycle: Object.hasOwn(CYCLES, e.cycle) ? e.cycle : 'lift-plat-coupe',
    parcours: Array.isArray(e.parcours) ? e.parcours.slice(0, ZONES_MAX).map(etapeZone) : [], // vide : fixe ou oscillation libre
  };
}

export function bloc(b = {}) {
  return {
    exercice: String(b.exercice ?? ''),
    balles: entier(b.balles, ...L.balles, 15),
    series: entier(b.series, ...L.series, 1),
    pause: entier(b.pause, ...L.pause, 20),
    plusVitesse: entier(b.plusVitesse, ...L.plusVitesse, 0),
    moinsIntervalle: entier(b.moinsIntervalle, ...L.moinsIntervalle, 0),
  };
}

export function seance(s = {}) {
  return {
    id: texte(s.id, nouvelId()),
    nom: texte(s.nom, 'Sans nom'),
    vitesseMax: entier(s.vitesseMax, P.ROUE_MIN, P.ROUE_MAX, 70),
    intervalleMin: entier(s.intervalleMin, P.INTERVALLE_MIN, P.INTERVALLE_MAX, 3),
    blocs: Array.isArray(s.blocs) ? s.blocs.map(bloc) : [],
  };
}

const EXEMPLES = {
  exercices: [
    { id: 'regularite', nom: 'Régularité' },
    { id: 'lift', nom: 'Balles liftées', vitesse: 55, effet: 20 },
    { id: 'coupe', nom: 'Balles coupées', effet: -20 },
    { id: 'deplacements', nom: 'Déplacements', intervalle: 6, oscillation: true },
    { id: 'effets', nom: 'Effets alternés', effet: 20, intervalle: 6, alternance: 5 },
    { id: 'gauche-droite', nom: 'Liftées à gauche, à plat à droite', effet: 20, parcours: [{ zone: 0, balles: 3, effet: 1 }, { zone: 1, balles: 3, effet: 0 }] },
  ],
  seances: [
    { id: 'decouverte', nom: 'Découverte', blocs: [{ exercice: 'regularite' }, { exercice: 'lift' }, { exercice: 'coupe' }] },
    { id: 'progression', nom: 'Vitesse progressive', blocs: [{ exercice: 'regularite', balles: 12, series: 4, plusVitesse: 5 }] },
  ],
};

export function lireCarnet(brut) {
  let d = null;
  try { d = JSON.parse(brut); } catch { /* illisible : exemples */ }
  if (!Array.isArray(d?.exercices) || !Array.isArray(d?.seances)) d = EXEMPLES;
  const exercices = d.exercices.map(exercice);
  const connus = new Set(exercices.map((e) => e.id));
  const seances = d.seances.map(seance).map((s) => ({ ...s, blocs: s.blocs.filter((b) => connus.has(b.exercice)) }));
  return { exercices, seances };
}

/** Déroule une séance : une étape par série, progression comprise. */
export function derouler(s, exercices) {
  return s.blocs.flatMap((b) => {
    const e = exercices.find((x) => x.id === b.exercice);
    if (!e) return [];
    return Array.from({ length: b.series }, (_, i) => ({
      ...e,
      // Les limites bornent la progression, jamais le réglage choisi dans l'exercice.
      vitesse: Math.max(e.vitesse, Math.min(s.vitesseMax, e.vitesse + i * b.plusVitesse)),
      intervalle: Math.min(e.intervalle, Math.max(s.intervalleMin, e.intervalle - i * b.moinsIntervalle)),
      balles: b.balles, pause: b.pause, serie: i + 1, series: b.series,
    }));
  });
}
