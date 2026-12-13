# Blindfold Trainer

A trainer for **3x3 blindfolded solving** (Old Pochmann method, Speffz lettering) that runs in the browser and connects to a **GiiKER Bluetooth smart cube**. It has a 3D virtual cube, a step-by-step execution tracker, and a drill mode for PLLs and BLD algorithms.

## What it does

### "Blind" tab: from the cube state to the solution
1. **Scramble** (random or typed in), then **memo**: the letters to remember, in pairs, with the cycles, the flipped or twisted pieces, and the parity.
2. **Step-by-step execution**: for each letter, the setup move, the swap, then the undo. The app follows your moves, detects a wrong move and tells you how to fix it.
3. **Blindfolded mode**: you can hide the expected moves and the cube and keep only the letter, and a **buzzer** sounds on every wrong move.

### "Training" tab
- The **21 PLLs** and the blind algorithms (T-perm, J-perm, corner swap, parity), with a random AUF.
- Timer, error count, per-case statistics, and a case picker that favors your weak cases.
- With a connected cube, the app first has you do the case's scramble, then the algorithm.

### Everything else
- **Virtual cube** in a 3D view (pure CSS, with turn animation) or as a flat net, playable from the keyboard or the screen.
- **GiiKER cube** connected over Bluetooth: the screen follows the real cube, including `M` and `E` slice moves.
- **Algorithm recorder**: you perform an algorithm on the virtual cube, and the app tells you exactly which pieces it swaps and what side effects it has.
- **Phone layout**: adapted layout, cube pinned at the top, larger touch targets.

## Screenshots

![Memo and execution plan for a scramble](docs/screenshots/blind.png)

The "Blind" tab after applying a scramble: the memo and the execution plan.

![Step-by-step execution with the target sticker highlighted](docs/screenshots/execution.png)

Step-by-step execution, with the target sticker highlighted on the cube.

![Training a PLL case with timer and algorithm](docs/screenshots/training.png)

The "Training" tab drilling a PLL case, with the timer and the algorithm shown.

![Mobile layout: execution and training](docs/screenshots/mobile.png)

The phone layout, showing execution on the left and training on the right.

## Running it

You need **Python 3** (to serve the files) and, for the Bluetooth cube, **Chrome, Chromium or Edge** (Firefox and Safari do not support Web Bluetooth).

```bash
./run.sh              # starts a local server and opens the browser
./run.sh --no-open    # without opening the browser
PORT=9000 ./run.sh    # another port
```

The app is **100% static** (HTML, CSS, JavaScript, no dependencies, no network calls): you can publish it as is on any file host. Web Bluetooth requires HTTPS, except on `localhost`.

### Publishing (Cloudflare)

`npm run build` copies what the browser needs (`index.html`, `web/`, `src/`) into `dist/`, keeping the folder structure because `web/*.js` imports `../src/*.js`. `wrangler.jsonc` publishes that folder as static assets.

In Cloudflare (Workers & Pages, "Import a repository"): **Build command** `npm run build`, **Deploy command** `npx wrangler deploy` (the project name must stay `blindfold-trainer`, the name in `wrangler.jsonc`). Notes:

- The published site is **public** unless you turn on "Protect with Cloudflare Access".
- The `workers.dev` address is HTTPS, so Web Bluetooth works there. Settings and training statistics are stored in the browser **per address**: the ones from `localhost` do not carry over.

### Command-line tools (Node 22 or newer)

```bash
./run.sh test                                     # same as npm test
npm test                                          # run the test suite
npm run build                                     # builds the static site into dist/
node scripts/solve.js "R U R' U' F2 D L2" --preset tPerm   # memo + plan for a scramble (tPerm or jPerm)
node scripts/analyze-alg.js "R U R' U' R' F R2 U' R' U' R U R' F'"   # what does this algorithm do?
npm run free-cube                                 # frees a cube still held by the PC (Linux, BlueZ)
python3 scripts/mobile-check.py                   # checks the layout at 390 px (needs Chromium)
python3 scripts/screenshots.py  # regenerates docs/screenshots/*.png (needs Chromium)
```

## The method

Built-in presets (editable in "Settings"):

| | Edges | Corners |
|---|---|---|
| **T-Perm** (default) | buffer UR, swap with UL using the T-perm | buffer UBL, formula `R U' R' U' R U R' F' R U R' U' R' F R` (swap with DFR) |
| **J-Perm** | buffer UR, swap with UF using the Jb-perm | same |

Setup moves: `L D M E` for edges, `D F R` for corners. Parity: Ra-perm. The **buffer, the algorithms, the setup moves and the lettering** are all configurable.

### How it works

- **Cube model** (`src/cube.js`): 54 stickers whose 3D geometry is computed, which gives every move (faces, wide moves, slices, rotations) from a single base rotation.
- **Blind engine** (`src/bld.js`): the memo (cycles, flipped pieces, parity) and the execution plan. The setup moves are **not hand-written**: they are *searched for*, then verified exactly on all 54 stickers. A setup move is only kept if `setup · algorithm · undo` does **exactly** the intended swap, with no side effects other than those already in the algorithm. This is what lets you change the algorithm or the buffer without rewriting anything.
- **Execution tracker** (`src/tracker.js`): it compares the cube **state**, not the moves, and **up to a cube rotation**. A smart cube only sees face turns: an `M` slice arrives as `R` then `L'`, and the tracker still recognizes it.
- **Smart cube** (`src/giiker.js`, `web/bluetooth.js`): decoding of the GiiKER packets, checking that the decoded state is actually explained by the latest announced moves.

## Known limitations

- **Only one cube model tested**: a GiiKER (name `Gi…`). Other smart cubes are not supported.
- **The GiiKER only sees face turns**: no slices and no rotations. The app copes with this: the presets' setup moves do not use wide moves (`Lw`, `Dw`...), only faces and the `M` and `E` slices, which the tracker knows how to recognize.
- **Bluetooth**: Chrome/Chromium/Edge only (Android included, **not iPhone**). With a Bluetooth headset that is playing audio, connecting the cube may fail: pause the sound while connecting. The page keeps a copyable *connection log* to help diagnose problems.
- **PLL algorithms**: written from memory, then checked by the engine (top layer only, no flipped pieces, the expected cycle shape, and all 21 cases are different). The engine cannot check the exact name assignment within a pair (for example Ua / Ub): if they are swapped, fix `src/trainer.js`.
- **The tests cover neither a real browser nor a real cube**: the UI is tested with a fake DOM and a simulated cube.

## Repository layout

```
src/    engine: cube, blind, tracker, GiiKER decoding, trainer, 3D geometry, presets
web/    the app (index.html, app.js, bluetooth.js, sound.js, style.css)
test/   tests (node --test), with a fake DOM and a fake Bluetooth cube
scripts/  command-line tools
run.sh  runs the app locally
```

## Credits

- **[cstimer](https://github.com/cs0x7f/cstimer)** (GPL-3.0): the GiiKER packet decoding is ported from its code.
- **[J Perm](https://jperm.net)**: his blindfold tutorial was used as the reference for the method and the lettering.

This project is not affiliated with Rubik's, GiiKER, J Perm or cstimer.

## License

**GNU GPL v3 or later** (see [`LICENSE`](LICENSE)). It is required by the code ported from cstimer, which is itself under GPL v3.
