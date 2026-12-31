import * as P from './protocole.js';

export const LIMITES = {
  vitesse: [P.ROUE_MIN, P.ROUE_MAX], intervalle: [P.INTERVALLE_MIN, P.INTERVALLE_MAX],
  balles: [1, 200], series: [1, 10], pause: [5, 300], plusVitesse: [0, 20], moinsIntervalle: [0, 4],
};
