// Ready-to-use configurations.

// Algs from https://jperm.net/bld
export const SITE_EDGE_ALG = "R U R' U' R' F R2 U' R' U' R U R' F'"; // T-perm: swaps UR (buffer) <-> UL
export const SITE_CORNER_ALG = "R U' R' U' R U R' F' R U R' U' R' F R"; // swaps "L BU" (buffer) <-> "D FR"
export const SITE_PARITY_ALG = "R U' R' U' R U R D R' U' R D' R' U2 R' U'"; // Ra-perm

// The user's edge alg: Jb-perm (swaps UR <-> UF, side effects on corners UBR <-> UFR)
export const USER_EDGE_ALG = "R U R' F' R U R' U' R' F R2 U' R' U'";

/**
 * Setups using standard moves only (U D L R F B): no wide moves (Lw, Dw...).
 * A smart cube only detects face turns anyway. This needs up to 5 moves.
 */
export const STANDARD_MOVES_ONLY = { setupBases: ['U', 'D', 'L', 'R', 'F', 'B'], maxSetupLength: 5 };

// Setup moves recommended by the page (in the frame of the algs above)
export const SITE_EDGE_SETUP = ['L', 'Lw', 'D', 'Dw'];
export const SITE_CORNER_SETUP = ['D', 'F', 'R'];

/** Exactly the jperm page's method: edge buffer UR, corner buffer UBL (L sticker). */
export const jperm = {
  edges: { buffer: 'UR', alg: SITE_EDGE_ALG, prefer: SITE_EDGE_SETUP },
  corners: { buffer: 'LUB', alg: SITE_CORNER_ALG, prefer: SITE_CORNER_SETUP },
  parity: SITE_PARITY_ALG,
};

/**
 * Buffers UF (edges) / UFR (corners): the page's algs are adapted automatically
 * (the engine searches for the cube rotation that makes them work with this buffer),
 * and the parity alg is searched automatically.
 */
export const ufUfr = {
  edges: { buffer: 'UF', alg: SITE_EDGE_ALG, prefer: SITE_EDGE_SETUP },
  corners: { buffer: 'UFR', alg: SITE_CORNER_ALG, prefer: SITE_CORNER_SETUP },
  parity: 'auto',
};

/**
 * The user's algs: edges = Jb-perm with buffer UF; corners = the page's formula (buffer UBL, L sticker);
 * parity = Ra. The side effects cancel out exactly: Jb moves corners UBR/UFR, the corner formula
 * moves edges UB/UL, and Ra fixes both.
 */
export const userAlgs = {
  edges: { buffer: 'UF', alg: USER_EDGE_ALG },
  corners: { buffer: 'LUB', alg: SITE_CORNER_ALG, prefer: SITE_CORNER_SETUP },
  parity: SITE_PARITY_ALG,
  ...STANDARD_MOVES_ONLY,
};

// "Safe" setups: none of these moves touches the pieces that the swap alg additionally moves.
export const EDGE_SETUP_SLICES = ['L', 'D', 'M', 'E']; // edges: left face, bottom face, M and E slices
export const CORNER_SETUP = ['D', 'F', 'R']; // corners: same as on the page

const CORNERS = { buffer: 'LUB', alg: SITE_CORNER_ALG, setupBases: CORNER_SETUP };

/**
 * T-Perm (default): edge buffer UR, target UL. An edge placed on the bottom face reaches the target with L2.
 * Setups in L, D and M, E slices: all 22 targets in 4 moves at most.
 */
export const tPerm = {
  edges: { buffer: 'UR', alg: SITE_EDGE_ALG, setupBases: EDGE_SETUP_SLICES },
  corners: CORNERS,
  parity: SITE_PARITY_ALG,
};

/**
 * J-Perm: edge buffer UR, target UF (the J-perm swaps UR and UF). Same setup moves:
 * M brings the middle-slice edges straight to the target.
 */
export const jPerm = {
  edges: { buffer: 'UR', alg: USER_EDGE_ALG, setupBases: EDGE_SETUP_SLICES },
  corners: CORNERS,
  parity: SITE_PARITY_ALG,
};

/** Presets offered in the app. (The other exports — jperm.net page with Lw/Dw, etc. — are used by the tests.) */
export const presets = { tPerm, jPerm };
