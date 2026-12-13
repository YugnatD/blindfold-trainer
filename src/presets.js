// Configurations prêtes à l'emploi.

// Algos de https://jperm.net/bld
export const SITE_EDGE_ALG = "R U R' U' R' F R2 U' R' U' R U R' F'"; // T-perm : échange UR (buffer) <-> UL
export const SITE_CORNER_ALG = "R U' R' U' R U R' F' R U R' U' R' F R"; // échange "L BU" (buffer) <-> "D FR"
export const SITE_PARITY_ALG = "R U' R' U' R U R D R' U' R D' R' U2 R' U'"; // Ra-perm

// Algo d'arêtes de l'utilisateur : Jb-perm (échange UR <-> UF, effets de bord sur les coins UBR <-> UFR)
export const USER_EDGE_ALG = "R U R' F' R U R' U' R' F R2 U' R' U'";

/**
 * Mises en place en mouvements standard uniquement (U D L R F B) : pas de doubles couches (Lw, Dw…).
 * Un cube connecté ne détecte de toute façon que les tours de faces. Il faut alors jusqu'à 5 mouvements.
 */
export const STANDARD_MOVES_ONLY = { setupBases: ['U', 'D', 'L', 'R', 'F', 'B'], maxSetupLength: 5 };

// Mouvements de mise en place recommandés par la page (dans le repère des algos ci-dessus)
export const SITE_EDGE_SETUP = ['L', 'Lw', 'D', 'Dw'];
export const SITE_CORNER_SETUP = ['D', 'F', 'R'];

/** Exactement la méthode de la page jperm : arêtes buffer UR, coins buffer UBL (sticker L). */
export const jperm = {
  edges: { buffer: 'UR', alg: SITE_EDGE_ALG, prefer: SITE_EDGE_SETUP },
  corners: { buffer: 'LUB', alg: SITE_CORNER_ALG, prefer: SITE_CORNER_SETUP },
  parity: SITE_PARITY_ALG,
};

/**
 * Buffers UF (arêtes) / UFR (coins) : les algos de la page sont adaptés automatiquement
 * (le moteur cherche la rotation du cube qui les fait marcher avec ce buffer),
 * et l'algo de parité est cherché automatiquement.
 */
export const ufUfr = {
  edges: { buffer: 'UF', alg: SITE_EDGE_ALG, prefer: SITE_EDGE_SETUP },
  corners: { buffer: 'UFR', alg: SITE_CORNER_ALG, prefer: SITE_CORNER_SETUP },
  parity: 'auto',
};

/**
 * Les algos de l'utilisateur : arêtes = Jb-perm avec buffer UF ; coins = formule de la page (buffer UBL, sticker L) ;
 * parité = Ra. Les effets de bord se compensent exactement : Jb déplace les coins UBR/UFR, la formule des coins
 * déplace les arêtes UB/UL, et Ra répare les deux.
 */
export const mesAlgos = {
  edges: { buffer: 'UF', alg: USER_EDGE_ALG },
  corners: { buffer: 'LUB', alg: SITE_CORNER_ALG, prefer: SITE_CORNER_SETUP },
  parity: SITE_PARITY_ALG,
  ...STANDARD_MOVES_ONLY,
};

// Mises en place « sûres » : aucun de ces mouvements ne touche les pièces que l'algo d'échange déplace en plus.
export const EDGE_SETUP_SLICES = ['L', 'D', 'M', 'E']; // arêtes : face gauche, face du bas, tranches M et E
export const CORNER_SETUP = ['D', 'F', 'R']; // coins : comme sur la page

const CORNERS = { buffer: 'LUB', alg: SITE_CORNER_ALG, setupBases: CORNER_SETUP };

/**
 * T-Perm (défaut) : arêtes buffer UR, cible UL. Une arête posée sur la face du bas arrive à la cible avec L2.
 * Mises en place en L, D et tranches M, E : les 22 cibles en 4 mouvements au plus.
 */
export const tPerm = {
  edges: { buffer: 'UR', alg: SITE_EDGE_ALG, setupBases: EDGE_SETUP_SLICES },
  corners: CORNERS,
  parity: SITE_PARITY_ALG,
};

/**
 * J-Perm : arêtes buffer UR, cible UF (la J-perm échange UR et UF). Mêmes mouvements de mise en place :
 * M amène directement les arêtes de la tranche du milieu sur la cible.
 */
export const jPerm = {
  edges: { buffer: 'UR', alg: USER_EDGE_ALG, setupBases: EDGE_SETUP_SLICES },
  corners: CORNERS,
  parity: SITE_PARITY_ALG,
};

/** Préréglages proposés dans l'application. (Les autres exports — page jperm.net avec Lw/Dw, etc. — servent aux tests.) */
export const presets = { tPerm, jPerm };
