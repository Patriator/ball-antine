// Pilotage de la machine : un seul ordre à la fois, STOP toujours prioritaire.
import * as P from './protocole.js';
import { Balayage } from './balayage.js';

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const DEFAUTS = {
  delaiEcriture: 4000, delaiModele: 3000, pauseArret: 200, entretien: 30000, seconde: 1000,
  delaiCran: 600, // rythme des appuis manuels constatés : au-delà, des crans pourraient se perdre
  reconnexions: [300, 1000, 2000, 3000, 3000, 5000, 5000, 5000, 10000, 10000],
};

export const REGLAGES_INITIAUX = { vitesse: 50, effet: 0, intervalle: 5, oscillation: false };

export class Machine {
  /** liaison : absente | connexion | connectee | perdue ; marche : arret | demarrage | marche | inconnu */
  etat = { liaison: 'absente', marche: 'inconnu', compte: null, elevation: null, alerte: '', arretEnAttente: false };

  constructor(transport, reglages = {}, surChangement = () => {}, options = {}) {
    this.transport = transport;
    this.reglages = { ...REGLAGES_INITIAUX, ...reglages };
    this.surChangement = surChangement;
    this.o = { ...DEFAUTS, ...options };
    this.balayage = new Balayage(this.o.durees);
    this.elevations = [];
    this.plage = [0, P.ELEVATION_MAX]; // positions possibles : la machine n’indique pas la sienne
    transport.surDeconnexion = () => this.#perdre();
    transport.surNotification = (octets) => {
      const m = P.lireModele(octets);
      if (m !== null) this.modeleRecu?.(m);
    };
  }

  #maj(partiel) {
    Object.assign(this.etat, partiel);
    this.surChangement(this);
  }

  get ordre() {
    const { vitesse, effet, intervalle, oscillation } = this.reglages;
    const { haut, bas } = P.roues(vitesse, effet);
    return { haut, bas, intervalle, oscillation };
  }

  async connecter() {
    if (this.etat.liaison !== 'absente') return;
    this.#maj({ liaison: 'connexion', marche: 'inconnu', alerte: '' });
    try {
      const modele = new Promise((ok) => { this.modeleRecu = ok; });
      await this.transport.connecter();
      await this.#ecrire(P.ENTRETIEN);
      await this.#ecrire(P.DEMANDE_MODELE);
      const recu = await Promise.race([modele, pause(this.o.delaiModele)]);
      if (recu !== P.MODELE_JT02) {
        throw new Error(recu === undefined ? 'La machine ne répond pas.' : `Modèle non reconnu (code ${recu}).`);
      }
    } catch (e) {
      this.#maj({ liaison: 'absente' });
      this.transport.deconnecter();
      throw e;
    }
    this.#ouvrir();
  }

  #ouvrir() {
    this.#maj({ liaison: 'connectee' });
    clearInterval(this.minuterie);
    this.minuterie = setInterval(() => { this.entretienDemande = true; this.#pomper(); }, this.o.entretien);
    this.#pomper();
  }

  /** Arrête d'abord la machine ; reste connecté si l'arrêt n'est pas passé. */
  async deconnecter() {
    if (this.etat.liaison === 'connectee' && this.etat.marche !== 'arret') {
      this.arreter();
      while (this.etat.arretEnAttente && this.etat.liaison === 'connectee') await pause(20);
      if (this.etat.arretEnAttente) return false;
    }
    clearInterval(this.minuterie);
    this.annulerCompte();
    this.#maj({ liaison: 'absente', marche: 'inconnu' });
    this.transport.deconnecter();
    return true;
  }

  demarrer(delai = 0) {
    const { liaison, marche, compte, arretEnAttente } = this.etat;
    if (liaison !== 'connectee' || arretEnAttente || compte !== null || marche === 'marche' || marche === 'demarrage') return;
    if (delai <= 0) return this.#lancer();
    this.#maj({ compte: delai });
    this.decompte = setInterval(() => {
      if (this.etat.compte > 1) return this.#maj({ compte: this.etat.compte - 1 });
      this.annulerCompte();
      this.#lancer();
    }, this.o.seconde);
  }

  annulerCompte() {
    clearInterval(this.decompte);
    if (this.etat.compte !== null) this.#maj({ compte: null });
  }

  #lancer() {
    this.demarrageDemande = true;
    this.#maj({ marche: 'demarrage', alerte: '' });
    this.#pomper();
  }

  arreter() {
    this.annulerCompte();
    this.#oublier();
    if (this.etat.liaison === 'absente') return;
    this.#maj({
      arretEnAttente: true,
      ...(this.etat.liaison === 'perdue' && { alerte: 'STOP non transmis : utilise la télécommande ou l’interrupteur.' }),
    });
    this.#pomper();
  }

  /** Mémorise les réglages. Rien n'est transmis tant que la machine n'a pas été démarrée ici. */
  regler(partiel, envoyer = true) {
    if ('oscillation' in partiel) this.#annulerVisee();
    Object.assign(this.reglages, partiel);
    if (envoyer && (this.etat.marche === 'marche' || this.etat.marche === 'demarrage')) this.reglageDemande = true;
    this.#maj({});
    this.#pomper();
  }

  /** Oriente la machine en la laissant pivoter le temps calculé, puis en la figeant. */
  viser(x) {
    if (this.etat.marche !== 'marche' || this.etat.arretEnAttente) return false;
    this.balayage.avancer(Date.now());
    const duree = this.balayage.trajetVers(x);
    if (duree === null) return false;
    this.regler({ oscillation: false }, duree === 0);
    if (duree === 0) return true;
    this.visee = x;
    this.reglages.oscillation = true;
    this.reglageDemande = true;
    this.#maj({});
    this.#pomper();
    return true;
  }

  get directionConnue() {
    return this.balayage.x !== null && this.balayage.durees !== null;
  }

  signalerButee(cote) {
    this.balayage.signaler(cote, Date.now());
    this.#maj({});
  }

  #annulerVisee() {
    clearTimeout(this.finVisee);
    if (this.visee == null) return;
    this.visee = null;
    this.reglages.oscillation = false; // l'oscillation n'était active que pour le trajet
  }

  // Appelé quand la machine a reçu l'ordre : les délais d'envoi à l'aller et à l'arrêt se compensent.
  #suivreBalayage(pivote) {
    this.balayage.pivoter(pivote, Date.now());
    if (!pivote || this.visee == null) return;
    clearTimeout(this.finVisee);
    this.finVisee = setTimeout(() => this.regler({ oscillation: false }), this.balayage.trajetVers(this.visee) ?? 0);
  }

  elever(sens) {
    if (this.etat.liaison !== 'connectee' || this.etat.arretEnAttente || this.elevations.length >= 5) return;
    this.cible = null;
    this.elevations.push(Math.sign(sens));
    this.#pomper();
  }

  /** Va au cran voulu, un ordre à la fois. Position inconnue : descend d'abord jusqu'au repère. */
  allerElevation(cible) {
    if (this.etat.liaison !== 'connectee' || this.etat.arretEnAttente) return;
    this.elevations = [];
    this.cible = Math.min(P.ELEVATION_MAX, Math.max(0, cible));
    this.#pomper();
  }

  /** L'utilisateur constate que la machine est en butée basse. */
  poserMinimum() {
    this.#situer([0, 0]);
  }

  // Les butées resserrent la plage : après assez de crans dans un sens, la position est connue.
  #situer(plage) {
    this.plage = plage.map((n) => Math.min(P.ELEVATION_MAX, Math.max(0, n)));
    this.#maj({ elevation: this.plage[0] === this.plage[1] ? this.plage[0] : null });
  }

  #oublier() {
    this.#annulerVisee();
    this.elevations = [];
    this.cible = null;
    this.demarrageDemande = false;
    this.reglageDemande = false;
  }

  #prochaine() {
    if (this.etat.arretEnAttente) return this.#faireArret;
    if (this.demarrageDemande) return this.#faireDemarrage;
    if (this.reglageDemande && this.etat.marche === 'marche') return this.#faireReglage;
    if (this.#sensElevation() && this.#cranPossible()) return this.#faireElevation;
    if (this.entretienDemande) return this.#faireEntretien;
    return null;
  }

  #sensElevation() {
    if (this.elevations.length) return this.elevations[0];
    if (this.cible == null) return 0;
    const { elevation } = this.etat;
    return elevation === null ? -1 : Math.sign(this.cible - elevation);
  }

  // L'attente entre deux crans ne bloque pas la file : STOP passe immédiatement.
  #cranPossible() {
    const reste = (this.prochainCran ?? 0) - Date.now();
    if (reste <= 0) return true;
    clearTimeout(this.reveil);
    this.reveil = setTimeout(() => this.#pomper(), reste);
    return false;
  }

  async #pomper() {
    if (this.occupe) return;
    this.occupe = true;
    try {
      let tache;
      while (this.etat.liaison === 'connectee' && (tache = this.#prochaine())) await tache.call(this);
    } catch {
      // Une écriture sans réponse laisse la liaison dans un état douteux : on la rouvre.
      this.transport.deconnecter();
      this.#perdre();
    } finally {
      this.occupe = false;
    }
  }

  async #faireArret() {
    const t = P.arreter(this.ordre);
    await this.#ecrire(t);
    this.#suivreBalayage(false);
    await pause(this.o.pauseArret);
    await this.#ecrire(t);
    this.#maj({ arretEnAttente: false, marche: 'arret', alerte: '' });
  }

  async #faireDemarrage() {
    this.demarrageDemande = false;
    this.reglageDemande = false; // l'ordre de démarrage contient déjà les réglages actuels
    const { ordre } = this;
    await this.#ecrire(P.demarrer(ordre));
    this.#suivreBalayage(ordre.oscillation);
    if (this.etat.liaison === 'connectee') this.#maj({ marche: 'marche' });
  }

  async #faireReglage() {
    this.reglageDemande = false;
    const { ordre } = this;
    await this.#ecrire(P.regler(ordre));
    this.#suivreBalayage(ordre.oscillation);
    this.#maj({});
  }

  async #faireElevation() {
    const sens = this.#sensElevation();
    this.elevations.shift();
    this.prochainCran = Date.now() + this.o.delaiCran;
    await this.#ecrire(sens > 0 ? P.monter() : P.descendre());
    this.#situer(this.plage.map((n) => n + sens));
  }

  async #faireEntretien() {
    this.entretienDemande = false;
    await this.#ecrire(P.ENTRETIEN);
  }

  async #ecrire(octets) {
    let minuterie;
    const limite = new Promise((_, non) => {
      minuterie = setTimeout(() => non(new Error('La machine ne répond plus.')), this.o.delaiEcriture);
    });
    try {
      await Promise.race([this.transport.ecrire(octets), limite]);
    } finally {
      clearTimeout(minuterie);
    }
  }

  #perdre() {
    if (this.etat.liaison !== 'connectee') return;
    clearInterval(this.minuterie);
    this.annulerCompte();
    // Un ordre d'oscillation a pu passer sans confirmation : la direction n'est plus sûre.
    if (this.balayage.pivote || this.reglages.oscillation) this.balayage.oublier();
    this.#oublier();
    const tournait = this.etat.marche !== 'arret' || this.etat.arretEnAttente;
    this.#maj({
      liaison: 'perdue',
      marche: tournait ? 'inconnu' : 'arret',
      alerte: tournait ? 'Liaison perdue : la machine peut continuer. Utilise la télécommande ou l’interrupteur.' : '',
    });
    this.#reconnecter();
  }

  async #reconnecter() {
    for (const delai of this.o.reconnexions) {
      await pause(delai);
      if (this.etat.liaison !== 'perdue') return;
      try {
        await this.transport.connecter();
      } catch {
        continue;
      }
      if (this.etat.liaison !== 'perdue') return this.transport.deconnecter();
      this.#maj({
        alerte: this.etat.marche === 'arret' ? '' : 'Liaison rétablie. Si la machine tourne encore, appuie sur STOP.',
      });
      return this.#ouvrir(); // un STOP demandé pendant la coupure part en premier
    }
    this.#maj({ liaison: 'absente', arretEnAttente: false });
  }
}
