# Blindfold Trainer

Un entraîneur de **résolution du Rubik's Cube les yeux bandés** (méthode Old Pochmann, lettrage Speffz), qui tourne dans le navigateur et se connecte à un **cube Bluetooth GiiKER**.

*English: a browser-based trainer for 3x3 blindfolded solving (Old Pochmann, Speffz lettering), with a 3D virtual cube, a GiiKER smart-cube connection over Web Bluetooth, and a PLL / BLD-algorithm drill mode. The interface is in French.*

## Ce que ça fait

### Onglet « Blind » : de l'état du cube à la résolution
1. **Mélange** (aléatoire ou saisi) puis **mémo** : les lettres à retenir, par paires, avec les cycles, les pièces retournées ou vrillées, et la parité.
2. **Exécution pas à pas** : pour chaque lettre, la mise en place, l'échange, puis le retour. L'application suit tes mouvements, détecte un mauvais mouvement et dit comment le corriger.
3. **Mode « yeux fermés »** : tu peux masquer les mouvements attendus et le cube, ne garder que la lettre, et un **buzzer** retentit à chaque faux mouvement.

### Onglet « Entraînement »
- Les **21 PLL** et les algos du blind (T-perm, J-perm, échange de coins, parité), avec AUF aléatoire.
- Chronomètre, comptage des erreurs, statistiques par cas, tirage qui favorise les cas faibles.
- Avec un cube connecté, l'application te fait d'abord faire le mélange du cas, puis l'algo.

### Le reste
- **Cube virtuel** en vue 3D (en CSS pur, avec animation des tours) ou en patron, jouable au clavier ou à l'écran.
- **Cube GiiKER** connecté en Bluetooth : l'écran suit le vrai cube, y compris les tranches `M` et `E`.
- **Enregistreur d'algo** : tu fais un algo sur le cube virtuel, l'application dit exactement quelles pièces il échange et quels effets de bord il a.
- **Version téléphone** : mise en page adaptée, cube fixé en haut, zones à toucher agrandies.

## Lancer

Il faut **Python 3** (pour servir les fichiers) et, pour le cube Bluetooth, **Chrome, Chromium ou Edge** (Firefox et Safari ne gèrent pas le Bluetooth web).

```bash
./run.sh              # démarre un serveur local et ouvre le navigateur
./run.sh --no-open    # sans ouvrir le navigateur
PORT=9000 ./run.sh    # autre port
```

L'application est **100 % statique** (HTML, CSS, JavaScript, aucune dépendance, aucun appel réseau) : on peut la publier telle quelle sur n'importe quel hébergement de fichiers. Le Bluetooth web exige HTTPS, sauf sur `localhost`.

### Outils en ligne de commande (Node 22 ou plus)

```bash
npm test                                          # ou ./run.sh test
node scripts/solve.js "R U R' U' F2 D L2" --preset tPerm   # mémo + plan d'un mélange (tPerm ou jPerm)
node scripts/analyze-alg.js "R U R' U' R' F R2 U' R' U' R U R' F'"   # que fait cet algo ?
npm run free-cube                                 # libère un cube resté accroché au PC (Linux, BlueZ)
python3 scripts/mobile-check.py                   # vérifie la mise en page à 390 px (demande Chromium)
```

## La méthode

Préréglages fournis (modifiables dans « Réglages ») :

| | Arêtes | Coins |
|---|---|---|
| **T-Perm** (défaut) | buffer UR, échange avec UL par la T-perm | buffer UBL, formule `R U' R' U' R U R' F' R U R' U' R' F R` (échange avec DFR) |
| **J-Perm** | buffer UR, échange avec UF par la Jb-perm | idem |

Mises en place : `L D M E` pour les arêtes, `D F R` pour les coins. Parité : Ra-perm. Le **buffer, les algos, les mouvements de mise en place et le lettrage** sont tous configurables.

### Comment ça marche

- **Modèle du cube** (`src/cube.js`) : 54 stickers dont la géométrie 3D est calculée, ce qui donne tous les mouvements (faces, doubles couches, tranches, rotations) à partir d'une seule rotation de base.
- **Moteur blind** (`src/bld.js`) : le mémo (cycles, pièces retournées, parité) et le plan d'exécution. Les mises en place **ne sont pas écrites à la main** : elles sont *cherchées*, puis vérifiées exactement sur les 54 stickers. Une mise en place n'est retenue que si `mise en place · algo · retour` fait **exactement** l'échange voulu, sans autre effet que ceux déjà présents dans l'algo. C'est ce qui permet de changer d'algo ou de buffer sans rien réécrire.
- **Suivi d'exécution** (`src/tracker.js`) : il compare l'**état** du cube, pas les mouvements, et à **une rotation du cube près**. Un cube connecté ne voit que des tours de faces : une tranche `M` arrive comme `R` puis `L'`, et le suivi la reconnaît quand même.
- **Cube connecté** (`src/giiker.js`, `web/bluetooth.js`) : décodage des paquets du GiiKER, avec vérification que l'état décodé est bien expliqué par les derniers mouvements annoncés.

## Limites connues

- **Un seul modèle de cube testé** : un GiiKER (nom `Gi…`). Les autres cubes connectés ne sont pas pris en charge.
- **Le GiiKER ne voit que les tours de faces** : pas de tranches ni de rotations. L'application s'en accommode : les mises en place des préréglages n'utilisent pas de doubles couches (`Lw`, `Dw`…), seulement des faces et les tranches `M` et `E`, que le suivi sait reconnaître.
- **Bluetooth** : Chrome/Chromium/Edge uniquement (Android compris, **pas iPhone**). Avec un casque Bluetooth qui diffuse du son, la connexion du cube peut échouer : mets le son en pause le temps de la connexion. La page garde un *journal de connexion* copiable pour diagnostiquer.
- **Algos PLL** : écrits de mémoire, puis vérifiés par le moteur (couche du haut seulement, aucune pièce retournée, forme du cycle attendue, et les 21 cas sont bien différents). Le moteur ne peut pas vérifier l'attribution exacte des noms dans une paire (par exemple Ua / Ub) : en cas d'inversion, corrige `src/trainer.js`.
- **Les tests ne couvrent ni un vrai navigateur ni le vrai cube** : l'interface est testée avec un faux DOM et un cube simulé.

## Organisation du dépôt

```
src/    moteur : cube, blind, suivi, décodage GiiKER, entraînement, géométrie 3D, préréglages
web/    application (index.html, app.js, bluetooth.js, sound.js, style.css)
test/   tests (node --test), avec un faux DOM et un faux cube Bluetooth
scripts/  outils en ligne de commande
run.sh  lance l'application en local
```

## Remerciements

- **[cstimer](https://github.com/cs0x7f/cstimer)** (GPL-3.0) : le décodage des paquets du GiiKER est porté de son code.
- **[J Perm](https://jperm.net)** : son tutoriel de blindfold a servi de référence pour la méthode et le lettrage.

Ce projet n'est affilié ni à Rubik's, ni à GiiKER, ni à J Perm, ni à cstimer.

## Licence

**GNU GPL v3 ou ultérieure** (voir [`LICENSE`](LICENSE)). Elle est imposée par le code porté depuis cstimer, qui est lui-même sous GPL v3.
