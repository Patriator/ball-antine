// Déroulement d'une séance. Tout imprévu arrête la machine et attend l'utilisateur.
const ACTIVES = ['preparation', 'jeu'];

const CYCLES = { 'lift-plat-coupe': [1, 0, -1], 'lift-plat': [1, 0], 'lift-coupe': [1, -1], 'plat-coupe': [0, -1] };

/** Effet à la n-ième balle, selon le cycle de l'exercice. */
export function effetPour(etape, balles) {
  if (!etape.alternance) return etape.effet;
  const force = Math.abs(etape.effet) || 20;
  const cycle = CYCLES[etape.cycle];
  return force * cycle[Math.floor(balles / etape.alternance) % cycle.length] || 0;
}

export class Seance {
  /** phase : preparation | jeu | recharge | suspendue | finie */
  etat = { phase: 'preparation', index: 0, balles: 0, tremie: 0, reste: 0, message: '' };

  constructor(machine, etapes, options = {}) {
    this.machine = machine;
    this.etapes = etapes;
    this.o = { capacite: 50, delai: 10, tic: 200, seconde: 1000, annoncer: () => {}, surChangement: () => {}, ...options };
  }

  get etape() { return this.etapes[this.etat.index]; }
  get active() { return ACTIVES.includes(this.etat.phase); }

  #maj(partiel) {
    Object.assign(this.etat, partiel);
    this.o.surChangement(this);
  }

  lancer() {
    this.reglagesAvant = { ...this.machine.reglages };
    this.etat.tremie = this.o.capacite;
    this.ecoule = 0;
    this.minuterie = setInterval(() => this.#tic(), this.o.tic);
    this.#preparer(this.o.delai);
  }

  #preparer(delai) {
    const { nom, serie, series } = this.etape;
    this.limite = Date.now() + delai * this.o.seconde;
    this.prevenu = false;
    this.#maj({ phase: 'preparation', reste: delai, message: '' });
    if (this.machine.etat.marche !== 'arret') this.machine.arreter();
    const suite = series > 1 ? `, série ${serie} sur ${series}` : '';
    this.o.annoncer(`Bloc ${this.etat.index + 1} : ${nom}${suite}. Départ dans ${delai} secondes.`);
  }

  #tic() {
    if (this.etat.phase === 'preparation') this.#ticPreparation();
    else if (this.etat.phase === 'jeu') this.#ticJeu();
  }

  #ticPreparation() {
    const m = this.machine;
    if (m.etat.arretEnAttente) return;
    const cible = this.etape.elevation;
    if (cible !== null && m.etat.elevation !== cible) {
      if (m.cible !== cible) m.allerElevation(cible);
      this.limite = Math.max(this.limite, Date.now() + 3 * this.o.seconde);
      return this.#maj({ message: m.etat.elevation === null ? 'Repérage de la hauteur…' : 'Réglage de la hauteur…', reste: this.#reste() });
    }
    const reste = this.#reste();
    if (reste !== this.etat.reste || this.etat.message) this.#maj({ reste, message: '' });
    if (reste <= 3 && !this.prevenu) {
      this.prevenu = true;
      this.o.annoncer('Attention');
    }
    if (reste > 0) return;
    const { vitesse, intervalle, oscillation } = this.etape;
    m.regler({ vitesse, intervalle, oscillation, effet: effetPour(this.etape, this.etat.balles) }, false);
    m.demarrer();
    this.dernier = Date.now();
    this.#maj({ phase: 'jeu' });
  }

  #reste() {
    return Math.max(0, Math.ceil((this.limite - Date.now()) / this.o.seconde));
  }

  #ticJeu() {
    const maintenant = Date.now();
    if (this.machine.etat.marche === 'marche') this.ecoule += maintenant - this.dernier;
    this.dernier = maintenant;
    // Estimation : la machine n'envoie aucun compteur de balles.
    const balles = Math.min(this.etape.balles, Math.floor(this.ecoule / (this.etape.intervalle * this.o.seconde)));
    const nouvelles = balles - this.etat.balles;
    if (!nouvelles) return;
    this.#maj({ balles, tremie: this.etat.tremie - nouvelles });
    if (balles >= this.etape.balles) return this.#suivante();
    if (this.etat.tremie <= 0) return this.#recharger();
    const effet = effetPour(this.etape, balles);
    if (effet !== this.machine.reglages.effet) this.machine.regler({ effet });
  }

  #suivante() {
    const { pause } = this.etape;
    if (this.etat.index + 1 >= this.etapes.length) return this.#finir('Séance terminée');
    this.ecoule = 0;
    this.#maj({ index: this.etat.index + 1, balles: 0 });
    if (this.etat.tremie <= 0) this.#recharger();
    else this.#preparer(pause);
  }

  #recharger() {
    this.#maj({ phase: 'recharge', message: 'Trémie sans doute vide : attends l’arrêt complet, puis recharge.' });
    this.machine.arreter();
    this.o.annoncer('Pause. Recharge les balles.');
  }

  suspendre(message = 'Séance en pause.') {
    if (!this.active) return;
    this.#maj({ phase: 'suspendue', message });
    this.machine.arreter();
    this.o.annoncer('Séance en pause.');
  }

  reprendre() {
    const { phase } = this.etat;
    const { liaison, arretEnAttente } = this.machine.etat;
    if (!['recharge', 'suspendue'].includes(phase) || liaison !== 'connectee' || arretEnAttente) return;
    if (phase === 'recharge') this.etat.tremie = this.o.capacite;
    this.#preparer(this.o.delai);
  }

  /** À appeler à chaque changement d'état de la machine. */
  observer() {
    const { liaison, marche } = this.machine.etat;
    if (this.active && liaison !== 'connectee') this.suspendre('Liaison perdue.');
    else if (this.etat.phase === 'jeu' && (marche === 'arret' || marche === 'inconnu')) this.suspendre('Machine arrêtée.');
  }

  terminer() {
    if (this.etat.phase !== 'finie') this.#finir('Séance arrêtée');
  }

  #finir(message) {
    clearInterval(this.minuterie);
    this.#maj({ phase: 'finie', message });
    this.machine.arreter();
    this.machine.regler(this.reglagesAvant, false);
    this.o.annoncer(message);
  }
}
