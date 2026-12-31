// Direction de la machine, calculée au temps écoulé : elle n'envoie pas son angle.
// x : 0 = butée gauche, 1 = butée droite. Constaté : figée, elle garde sa position
// et repart ensuite dans le même sens.
const TOLERANCE = 0.03;

export class Balayage {
  x = null; // null : position inconnue
  sens = 1; // 1 = vers la droite, -1 = vers la gauche
  depuis = null; // instant du dernier calcul, null si elle ne pivote pas
  mesures = [];

  constructor(durees = null) {
    this.durees = durees; // { droite, gauche } : ms pour traverser vers la droite, vers la gauche
  }

  get pivote() { return this.depuis !== null; }

  #duree(sens) { return sens > 0 ? this.durees.droite : this.durees.gauche; }

  /** Met la position à jour jusqu'à l'instant t. */
  avancer(t) {
    if (this.depuis === null) return;
    let reste = t - this.depuis;
    this.depuis = t;
    if (this.x === null || !this.durees) return;
    for (;;) {
      const duree = this.#duree(this.sens);
      const jusquaButee = (this.sens > 0 ? 1 - this.x : this.x) * duree;
      if (reste < jusquaButee) {
        this.x += (this.sens * reste) / duree;
        return;
      }
      reste -= jusquaButee;
      this.x = this.sens > 0 ? 1 : 0;
      this.sens = -this.sens;
    }
  }

  pivoter(oui, t) {
    this.avancer(t);
    if (oui === this.pivote) return;
    this.depuis = oui ? t : null;
    this.mesures = [];
    // Sans calibrage, impossible de savoir où elle s'est arrêtée.
    if (!oui && !this.durees) this.x = null;
  }

  oublier() {
    this.x = null;
    this.depuis = null;
    this.mesures = [];
  }

  /** L'utilisateur voit la machine en butée. Pendant le balayage, sert aussi à mesurer les durées. */
  signaler(cote, t) {
    this.x = cote === 'droite' ? 1 : 0;
    this.sens = cote === 'droite' ? -1 : 1;
    if (!this.pivote) return;
    this.depuis = t;
    if (this.mesures.at(-1)?.cote === cote) this.mesures = []; // un passage a été manqué
    this.mesures.push({ cote, t });
    const { droite, gauche } = this.trajets();
    if (droite.length >= 2 && gauche.length >= 2) {
      const moyenne = (l) => Math.round(l.reduce((a, b) => a + b, 0) / l.length);
      this.durees = { droite: moyenne(droite), gauche: moyenne(gauche) };
    }
  }

  trajets() {
    const r = { droite: [], gauche: [] };
    this.mesures.slice(1).forEach((m, i) => r[m.cote].push(m.t - this.mesures[i].t));
    return r;
  }

  /** Écart entre le trajet le plus long et le plus court, dans un même sens. */
  dispersion() {
    const { droite, gauche } = this.trajets();
    return Math.max(...[droite, gauche].map((l) => (l.length > 1 ? Math.max(...l) - Math.min(...l) : 0)));
  }

  /** Durée de pivotement pour atteindre x, en suivant le sens de marche. */
  trajetVers(cible) {
    if (this.x === null || !this.durees) return null;
    if (Math.abs(this.x - cible) <= TOLERANCE) return 0;
    const avance = (cible - this.x) * this.sens;
    if (avance > 0) return avance * this.#duree(this.sens);
    const butee = this.sens > 0 ? 1 : 0;
    return Math.abs(butee - this.x) * this.#duree(this.sens) + Math.abs(cible - butee) * this.#duree(-this.sens);
  }
}
