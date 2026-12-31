// Protocole de la JT-02 ("Jbotsports S2"). Référence : README.md à la racine.
export const SERVICE = '0000ff10-0000-1000-8000-00805f9b34fb';
export const ECRITURE = '0000ff11-0000-1000-8000-00805f9b34fb';
export const NOTIFICATION = '0000ff12-0000-1000-8000-00805f9b34fb';

export const ENTRETIEN = Uint8Array.of(0x01);
export const DEMANDE_MODELE = Uint8Array.of(0x7e, 0x3a, 0x0a, 0x01, 0x00, 0xc3, 0x0d, 0x0a);
export const MODELE_JT02 = 2;

export const ROUE_MIN = 30; // minimum prudent, pas encore vérifié sur la machine
export const ROUE_MAX = 100;
export const EFFET_MAX = ROUE_MAX - ROUE_MIN;
export const INTERVALLE_MIN = 2;
export const INTERVALLE_MAX = 10;
export const ELEVATION_MAX = 25; // crans entre les deux butées, constaté sur la machine

const somme = (octets) => octets.reduce((a, b) => a + b, 0) & 0xff;

export function trame(commande, ...donnees) {
  const corps = [0x0f, commande, donnees.length, ...donnees, 0, 0, 0, 0];
  return Uint8Array.from([...corps, somme(corps), 0xdd]);
}

function verifier({ haut, bas, intervalle }) {
  const entre = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
  if (!entre(haut, ROUE_MIN, ROUE_MAX) || !entre(bas, ROUE_MIN, ROUE_MAX)) throw new RangeError('roue hors plage');
  if (!entre(intervalle, INTERVALLE_MIN, INTERVALLE_MAX)) throw new RangeError('intervalle hors plage');
}

export function demarrer(r) {
  verifier(r);
  return trame(0x07, r.haut, r.bas, r.intervalle, r.oscillation ? 1 : 0, 1);
}

export function arreter(r) {
  verifier(r);
  return trame(0x07, r.haut, r.bas, r.intervalle, 0, 0);
}

/** ATTENTION : cet ordre démarre la machine si elle est à l'arrêt. */
export function regler(r) {
  verifier(r);
  return trame(0x05, r.haut, r.bas, r.intervalle, r.oscillation ? 1 : 0);
}

export const monter = () => trame(0x04, 1);
export const descendre = () => trame(0x04, 2);

/** Vitesse moyenne + effet (positif = lifté) -> roues. En butée, l'effet est conservé. */
export function roues(vitesse, effet) {
  let haut = vitesse + Math.floor((effet + 1) / 2);
  let bas = haut - effet;
  const exces = Math.max(haut, bas) - ROUE_MAX;
  const manque = ROUE_MIN - Math.min(haut, bas);
  const decalage = exces > 0 ? -exces : Math.max(manque, 0);
  haut += decalage;
  bas += decalage;
  return { haut, bas, vitesse: vitesse + decalage, limitee: decalage !== 0 };
}

/** Code modèle annoncé par la machine, ou null si la trame n'en contient pas. */
export function lireModele(o) {
  if (o.length < 8 || o[0] !== 0x7e || o[1] !== 0x3a || o[2] !== 0x0a || o[3] !== 0x01) return null;
  return somme([...o.slice(0, 5)]) === o[5] ? o[4] : null;
}

export function decoder(o) {
  if (o[0] !== 0x0f || o.length !== o[2] + 9 || o[o.length - 1] !== 0xdd) return null;
  if (somme([...o.slice(0, -2)]) !== o[o.length - 2]) return null;
  return { commande: o[1], donnees: [...o.slice(3, 3 + o[2])] };
}
