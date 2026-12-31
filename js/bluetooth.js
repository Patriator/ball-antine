import { SERVICE, ECRITURE, NOTIFICATION } from './protocole.js';

export const bluetoothDisponible = () => Boolean(globalThis.navigator?.bluetooth);

export class TransportBluetooth {
  async connecter() {
    if (!this.appareil) {
      this.appareil = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
      this.appareil.addEventListener('gattserverdisconnected', () => this.surDeconnexion?.());
    }
    const serveur = await this.appareil.gatt.connect();
    const service = await serveur.getPrimaryService(SERVICE);
    this.canal = await service.getCharacteristic(ECRITURE);
    const retour = await service.getCharacteristic(NOTIFICATION);
    retour.oncharacteristicvaluechanged = (e) => {
      const v = e.target.value;
      this.surNotification?.(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
    };
    await retour.startNotifications();
  }

  ecrire(octets) {
    return this.canal.writeValueWithResponse(octets);
  }

  deconnecter() {
    this.appareil?.gatt.disconnect();
  }
}
