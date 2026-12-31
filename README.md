# ball-antine

Application web pour piloter en Bluetooth une machine à balles JBOTSports JT-02 : https://patriator.github.io/ball-antine/

Projet personnel, sans lien avec JBOTSports. À utiliser à tes risques : garde la télécommande d'origine à portée de main, car le STOP de l'application ne passe plus si le Bluetooth coupe.

- Réglages en direct, exercices enregistrés et séances par blocs (progression, pauses, annonces vocales).
- Parcours de zones (gauche, centre, droite) avec un effet par zone. La direction est calculée au temps de balayage après calibrage, la machine n'indique pas son angle.
- Le nombre de balles est estimé avec l'intervalle : la machine n'envoie aucun compteur.
- Onglet « Mesures » : chronomètre de cadence, pauses en butée, relevés libres, et tous les paramètres modifiables. Pour ajouter un paramètre au code : une ligne dans `js/parametres.js`.
- Fonctionne dans Chrome (Android ou ordinateur), sans compte ni serveur. Les réglages restent sur l'appareil.
- « Essayer sans la machine » ouvre un simulateur.
- Essai local : `python -m http.server 8123 --bind 127.0.0.1`, puis http://localhost:8123
- Tests : `npm test` (Node 22, aucune dépendance)
