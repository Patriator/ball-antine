// Direction de la machine, calculée au temps écoulé : elle n'envoie pas son angle.
// x : 0 = butée gauche, 1 = butée droite. Constaté : figée, elle garde sa position
// et repart ensuite dans le même sens.

export class Balayage {
  x = null; // null : position inconnue
  sens = 1; // 1 = vers la droite, -1 = vers la gauche
  attente = 0; // reste de pause en butée avant de repartir, en ms
  depuis = null; // instant du dernier calcul, null si elle ne pivote pas
  mesures = [];

  tolerance = 0.03; // écart accepté sans bouger

  /**
   * durees, en ms : droite et gauche vont d'une arrivée en butée à l'arrivée suivante ;
   * pauseGauche et pauseDroite sont l'arrêt marqué dans la butée avant de repartir.
   */
  constructor(durees = null) {
    this.durees = durees;
  }

  get pivote() { return this.depuis !== null; }

  // La pause a lieu avant de repartir : elle est comprise dans la durée mesurée vers l'autre côté.
  #trajet(sens) {
    const { droite, gauche } = this.durees;
    return Math.max(1, sens > 0 ? droite - this.#pause('gauche') : gauche - this.#pause('droite'));
  }

  #pause(cote) {
    return (cote === 'gauche' ? this.durees.pauseGauche : this.durees.pauseDroite) ?? 0;
  }

  /** Met la position à jour jusqu'à l'instant t. */
  avancer(t) {
    if (this.depuis === null) return;
    let reste = Math.max(0, t - this.depuis);
    this.depuis = t;
    if (this.x === null || !this.durees) return;
    for (;;) {
      const attendu = Math.min(this.attente, reste);
      this.attente -= attendu;
      reste -= attendu;
      const duree = this.#trajet(this.sens);
      const jusquaButee = (this.sens > 0 ? 1 - this.x : this.x) * duree;
      if (reste < jusquaButee || reste === 0) {
        this.x += (this.sens * reste) / duree;
        return;
      }
      reste -= jusquaButee;
      this.x = this.sens > 0 ? 1 : 0;
      this.attente = this.#pause(this.sens > 0 ? 'droite' : 'gauche');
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
    this.attente = 0;
    this.depuis = null;
    this.mesures = [];
  }

  /** L'utilisateur voit la machine en butée. Pendant le balayage, sert aussi à mesurer les durées. */
  signaler(cote, t) {
    this.x = cote === 'droite' ? 1 : 0;
    this.sens = cote === 'droite' ? -1 : 1;
    this.attente = 0;
    if (!this.pivote) return;
    this.depuis = t;
    if (this.mesures.at(-1)?.cote === cote) this.mesures = []; // un passage a été manqué
    this.mesures.push({ cote, t });
    const { droite, gauche } = this.trajets();
    if (droite.length >= 2 && gauche.length >= 2) {
      const moyenne = (l) => Math.round(l.reduce((a, b) => a + b, 0) / l.length);
      this.durees = { ...this.durees, droite: moyenne(droite), gauche: moyenne(gauche) };
    }
    if (this.durees) this.attente = this.#pause(cote); // l'appui se fait à l'arrivée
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
    if (Math.abs(this.x - cible) <= this.tolerance) return 0;
    const avance = (cible - this.x) * this.sens;
    if (avance > 0) return this.attente + avance * this.#trajet(this.sens);
    const butee = this.sens > 0 ? 1 : 0;
    const approche = Math.abs(butee - this.x) * this.#trajet(this.sens);
    // Arrivée dans la butée visée : inutile d'attendre la fin de la pause.
    const pause = cible === butee ? 0 : this.#pause(butee ? 'droite' : 'gauche');
    return this.attente + approche + pause + Math.abs(cible - butee) * this.#trajet(-this.sens);
  }
}

/** Plus long déplacement entre deux zones d'un parcours, une fois lancé. */
export function plusLongTrajet(parcours, durees, position = (zone) => zone) {
  const b = new Balayage(durees);
  b.signaler('gauche', 0);
  let t = 0;
  let max = 0;
  for (let i = 0; i < parcours.length * 3; i++) {
    const d = b.trajetVers(position(parcours[i % parcours.length].zone));
    if (i >= parcours.length) max = Math.max(max, d);
    b.pivoter(true, t);
    b.pivoter(false, t += d);
  }
  return max;
}

/** Durées enregistrées, y compris à l'ancien format où « pause » nommait un seul côté. */
export function lireDurees(texte) {
  let d = null;
  try { d = JSON.parse(texte); } catch { /* illisible : pas de calibrage */ }
  if (!d || ![d.droite, d.gauche].every((v) => Number.isFinite(v) && v > 500 && v < 60000)) return null;
  if (d.pause === 'gauche' || d.pause === 'droite') {
    const [court, long] = [d.droite, d.gauche].toSorted((a, b) => a - b);
    return d.pause === 'gauche' ? { droite: long, gauche: court, pauseGauche: long - court, pauseDroite: 0 }
      : { droite: court, gauche: long, pauseGauche: 0, pauseDroite: long - court };
  }
  const pause = (v, max) => (Number.isFinite(v) ? Math.min(max * 0.8, Math.max(0, v)) : 0);
  return { droite: d.droite, gauche: d.gauche, pauseGauche: pause(d.pauseGauche, d.droite), pauseDroite: pause(d.pauseDroite, d.gauche) };
}
