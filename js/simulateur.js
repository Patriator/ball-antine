// Fausse JT-02 : décode les vraies trames et reproduit le comportement constaté.
import { Balayage } from './balayage.js';
import { decoder, ELEVATION_MAX } from './protocole.js';

const MODELE = Uint8Array.of(0x7e, 0x3a, 0x0a, 0x01, 0x02, 0xc5, 0x0d, 0x0a);

export class Simulateur {
  machine = { marche: false, haut: 0, bas: 0, intervalle: 0, oscillation: false, elevation: 12 };
  // Position réelle de la fausse machine, inconnue de l'application.
  axe = Object.assign(new Balayage({ droite: 4100, gauche: 3400, pauseGauche: 700, pauseDroite: 0 }), { x: 0.3 });
  // Cadence inventée, volontairement différente de l'intervalle affiché : sert à essayer les mesures.
  cadence = ({ intervalle, haut, bas }) => 0.8 * intervalle + 1 - (haut + bas) / 200;
  premiere = 2.5;
  balles = 0;
  recues = [];
  connecte = false;
  horsPortee = false;

  constructor(latence = 40) {
    this.latence = latence;
  }

  #attendre() {
    return new Promise((r) => setTimeout(r, this.latence));
  }

  async connecter() {
    await this.#attendre();
    if (this.horsPortee) throw new Error('Machine hors de portée');
    this.connecte = true;
  }

  async ecrire(octets) {
    await this.#attendre();
    if (!this.connecte) throw new Error('Liaison coupée');
    this.recues.push(octets);
    if (octets[0] === 0x01 || octets[0] === 0x7e) return void this.surNotification?.(MODELE);
    const t = decoder(octets);
    if (!t) return;
    const [a, b, c, d, e] = t.donnees;
    if (t.commande === 0x04) this.machine.elevation = Math.min(ELEVATION_MAX, Math.max(0, this.machine.elevation + (a === 1 ? 1 : -1)));
    if (t.commande === 0x05 || t.commande === 0x07) {
      const marche = t.commande === 0x05 || e === 1; // un simple réglage démarre la machine
      Object.assign(this.machine, { haut: a, bas: b, intervalle: c, oscillation: d === 1, marche });
    }
    this.axe.pivoter(this.machine.marche && this.machine.oscillation, Date.now());
    this.surEtat?.(this.machine);
  }

  /** Balles lancées depuis le départ, à appeler régulièrement. */
  compter(t) {
    const dt = (t - (this.vu ?? t)) / 1000;
    this.vu = t;
    if (!this.machine.marche) {
      this.avance = null;
      return this.balles;
    }
    if (this.avance === null || this.avance === undefined) {
      this.balles = 0;
      this.avance = 1 - this.premiere / this.cadence(this.machine);
    }
    this.avance += dt / this.cadence(this.machine);
    while (this.avance >= 1) {
      this.avance -= 1;
      this.balles += 1;
    }
    return this.balles;
  }

  deconnecter() {
    this.connecte = false;
  }

  couper(horsPortee = false) {
    this.horsPortee = horsPortee;
    this.connecte = false;
    this.surDeconnexion?.();
  }
}
