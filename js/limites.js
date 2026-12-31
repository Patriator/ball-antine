import * as P from './protocole.js';

export const CYCLES = {
  'lift-plat-coupe': 'lifté / à plat / coupé', 'lift-plat': 'lifté / à plat', 'lift-coupe': 'lifté / coupé', 'plat-coupe': 'à plat / coupé',
};

export const ZONES = [[0, 'gauche'], [0.5, 'centre'], [1, 'droite']];
export const nomZone = (x) => ZONES.find(([z]) => z === x)?.[1];
export const ZONES_MAX = 8;

export const LIMITES = {
  vitesse: [P.ROUE_MIN, P.ROUE_MAX], intervalle: [P.INTERVALLE_MIN, P.INTERVALLE_MAX],
  balles: [1, 200], ballesZone: [1, 50], series: [1, 10], pause: [5, 300], plusVitesse: [0, 20], moinsIntervalle: [0, 4],
};
