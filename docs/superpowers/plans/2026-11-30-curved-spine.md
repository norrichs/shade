# Curved Spine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a globule bend along a drawn spine curve. Levels slide along the spine so the inside gap of each bend never drops below a relative minimum, and the editor stops drags that would bend the spine tighter than the shape can follow.

**Architecture:** One pure placement function, `computeSpinePlacement`, decides where levels sit along the spine. Both the generator (worker) and the editor overlay (main thread, live during drags) call it, so they always agree. The spine becomes a new sample method (`spineCurve`) inside `generateSections`. The editor gets a generic `guard` prop on `PathEditor` that bisects a drag back to the last acceptable position.

**Tech Stack:** TypeScript, three.js (`CurvePath`, `CubicBezierCurve`, `Vector2/3`), Svelte 5 runes, Jest.

**Spec:** `docs/superpowers/specs/2026-11-30-curved-spine-design.md`

## Global Constraints

- **Imports:** library code as `#lib/path/module.js` in Svelte files. Relative imports are fine inside `src/lib`, matching neighbours.
- **Config data:** configs stay plain data, with no three.js objects. Clone with `deepClone`, never `structuredClone`.
- **Constants:**
  - `Q_CAP = 0.2`
  - `DEFAULT_MIN_INSIDE_GAP = 0.6`
  - `SPINE_SAMPLES = 200`. The spec expects 100–200; use 200.
- **Formulas:**
  - Level density: `d(s) = min(1, max(q(s), Q_CAP) / f)`.
  - Inside fraction: `q(s) = 1 − r(s)·|κ(s)|`.
  - Silhouette fraction: `t = s / L`.
- **Spine plane:** spine `(u, v)` maps to 3D as `u·(cos angle, sin angle, 0) + v·(0, 0, 1)`. `angle` is stored in radians and shown in degrees in the UI.
- **Single spine:** `GlobuleConfig.spineCurveConfig: SpineCurveConfig` replaces `spineCurveConfigs`.
- **Deprecated path:** `generateLevelSet2` treats `spineCurve` as `divideCurvePath`. End caps are only generated on this path, so they are out of scope. This overrides the spec's end-cap note.
- **Git:** work on branch `curved-spine` in a worktree. `main` has other sessions' uncommitted work, so `git add` only the files you changed. Never revert others' commits.
- **Commands:**
  - Unit tests: `yarn test:unit <path>`
  - Types: `yarn run check`
  - Unused code: `yarn knip`

## Review Focus

1. **Degenerate spine** (start point = end point, or length < 1e-6). Placement returns evenly spaced `t` with `valid: true`, and no NaN. Test in Task 2.
2. **Kink or cusp in the spine** (a corner point between curves, or zero-length handles where `getTangentAt` returns NaN). The kink counts as an infinitely tight bend, so it's invalid wherever `r > 0`. A NaN tangent falls back to the nearest finite neighbour. Test in Task 2.
3. **Silhouette edits that make an existing spine invalid.** The generator returns finite sections and the overlay shows the stretch red. Tests in Tasks 2 and 4.
4. **Extreme `divisions`** (1 and 200). Positions stay strictly increasing, with first = 0 and last = L. Test in Task 2.
5. **Silhouette poles** (x = 0 at the ends, so reach is 0). `q = 1` there, with no division by zero and no NaN in level vertices. Test in Task 4.

---

### Task 1: Data model, migration and cleanup

**Files:**
- Modify: `src/lib/types.ts:1096-1126` (`SpineCurveConfig`, `CurveSampleMethod`), `src/lib/types.ts:1343-1378` (`GlobuleConfig`)
- Modify: `src/lib/shades-config.ts:77-92,713`
- Create: `src/lib/spine/migrate-spine-config.ts`
- Modify: `src/lib/saved-config.ts:10-11` (`normalizeSuperGlobuleConfig`)
- Modify: `src/lib/generate-level.ts:34,52-60,83,101-109`: delete the commented spine blocks and parameter comments
- Modify: `src/lib/__tests__/asymmetric-sconce-globule.fixture.json:229`
- Test: `src/lib/spine/__tests__/migrate-spine-config.test.ts`

**Interfaces:**
- Produces:
  - `CurveSampleMethod` member `{ method: 'spineCurve'; divisions: number; minInsideGap?: number }`
  - `GlobuleConfig.spineCurveConfig: SpineCurveConfig`
  - `straightSpineFor(silhouette: SilhouetteConfig): SpineCurveConfig` (exported from `shades-config.ts`)
  - `normalizeSpineConfig(config: SuperGlobuleConfig): SuperGlobuleConfig`
  - `DEFAULT_MIN_INSIDE_GAP = 0.6` (exported from `types.ts`, next to `CurveSampleMethod`)

- [ ] **Step 1: Write the failing tests** in `migrate-spine-config.test.ts`:
  - `migrates the first legacy spine`: a sub-globule's `globuleConfig` with `spineCurveConfigs: [A, B]` and no `spineCurveConfig` → `spineCurveConfig` deep-equals `A`, and `'spineCurveConfigs' in globuleConfig` is `false`.
  - `fills a missing spine from the silhouette`: neither field set, silhouette running from `(0, 65)` to `(0, -65)` → spine curve `points[0]` is `{x:0, y:65}`, `points[3]` is `{x:0, y:-65}`, handles are at `y = 65 − 130/3` and `y = 65 − 260/3` (x = 0), and `angle === 0`.
  - `leaves a current config untouched`: `spineCurveConfig` already set → returned unchanged (`toEqual` the input).
- [ ] **Step 2: Run** `yarn test:unit src/lib/spine/__tests__/migrate-spine-config.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.**
  1. Change the types.
  2. Add `straightSpineFor`. It runs a straight cubic from the silhouette's first anchor y to its last anchor y at u = 0, with handles at 1/3 and 2/3.
  3. Replace `defaultSpineCurveConfig` with `straightSpineFor(silhouette)` in the default globule.
  4. Add `normalizeSpineConfig`, which maps every `subGlobuleConfigs[i].globuleConfig`. Chain it first inside `normalizeSuperGlobuleConfig`.
  5. Update the fixture's `spineCurveConfigs` to `spineCurveConfig` (its first element).
  6. Delete the dead comments in `generate-level.ts`.
- [ ] **Step 4: Run** the new test, `yarn test:unit src/lib/__tests__/saved-config.test.ts src/lib/stores` and `yarn run check`. Expected: PASS, 0 errors.
  - If `config-dependencies.test.ts` demands a claim for the new field: it is under `subGlobuleConfigs`, which the `globuleTube` key already claims, so no new entry should be needed. Add one only if the test says so.
- [ ] **Step 5: Commit:** `feat(spine): single spineCurveConfig with migration; drop dead spine stub`

---

### Task 2: Spine placement (pure)

**Files:**
- Create: `src/lib/spine/spine-placement.ts`
- Test: `src/lib/spine/__tests__/spine-placement.test.ts`

**Interfaces:**
- Consumes: `SpineCurveConfig`, `DEFAULT_MIN_INSIDE_GAP` (Task 1)
- Produces:

```ts
export const Q_CAP = 0.2;
export const SPINE_SAMPLES = 200;
/** Reach of the untilted ring at silhouette fraction t, along local +d and −d (≥ 0). */
export type ReachAt = (t: number) => { plus: number; minus: number };
export type SpineFrame = { point: Vector2; tangent: Vector2; phi: number }; // (u,v) space; phi = ring rotation about the bend axis
export type PlacedLevel = SpineFrame & { s: number; t: number };
export type SpinePlacement = {
  length: number;
  levels: PlacedLevel[];            // divisions + 1, s strictly increasing, first 0, last length
  minQ: number;                     // min raw q over samples (before the Q_CAP floor)
  valid: boolean;                   // minQ >= Q_CAP
  violations: [number, number][];   // s-ranges where raw q < Q_CAP, merged
};
export const buildSpineCurve: (config: SpineCurveConfig) => CurvePath<Vector2>;
export const computeSpinePlacement: (input: {
  spine: SpineCurveConfig; reachAt: ReachAt; divisions: number; minInsideGap?: number;
}) => SpinePlacement;
```

The algorithm is fixed here; the signatures and tests don't determine it.

1. Sample `SPINE_SAMPLES + 1` points at equal arc length with `getPointAt` and `getTangentAt`. Replace a non-finite tangent with the nearest finite one.
2. Turning angle: `θ_k = atan2(T.v, T.u)`, unwrapped. Signed curvature: `κ_k = (θ_{k+1} − θ_{k−1}) / (s_{k+1} − s_{k−1})`, using one-sided differences at the ends.
3. Ring rotation: `phi_k = θ_k − θ_ref`, with `θ_ref = atan2(referenceV, 0)` from the input `referenceV?: 1 | -1` (default −1), on the unwrapped branch nearest θ_0. A spine heading along `referenceV` has `phi = 0`, and phi never jumps while the spine is dragged (ruling R6). Joins between curves whose tangents differ by more than 1e-3 rad get raw `q = 1 − r·Δangle/(1e-6·L)` and a `[s, s]` violation (ruling R7).
4. Inside side: the vector toward the centre of curvature is `κ > 0 ? (−T.v, T.u) : (T.v, −T.u)`. The ring's rotated local d axis is `(cos phi, sin phi)` in (u, v). If their dot product is ≥ 0, `r = reachAt(t).plus`, else `r = reachAt(t).minus`.
5. `q_k = 1 − r·|κ_k|`, and `d_k = min(1, max(q_k, Q_CAP) / f)`.
6. Accumulate `D` by trapezoids. Level `i` sits at `D⁻¹(i·C/N)`, inverted by linear interpolation. Interpolate point, tangent and phi linearly between samples, then renormalize the tangent.
7. Degenerate spine (`length < 1e-6`): `t_i = i/N`, all points at the start, `phi = 0`, `valid: true`.

- [ ] **Step 1: Write the failing tests:**
  - `straight spine spaces levels evenly`: straight spine from (0,65) to (0,−65), constant reach 20, N = 10. Every `levels[i].s ≈ i·130/10` (to 1e-6), every `phi ≈ 0`, and `valid`.
  - `bend keeps the inside gap at f of the base spacing`: a quarter-circle-like cubic (radius 100), reach 50, f = 0.6, N = 20. Base spacing = the smallest s-gap over levels where `q ≥ f`. For every consecutive pair, the inside gap `Δs·q_mid` ≥ `0.6·base − 1e-2·base`.
  - `outside opens on the bend`: in the same case, the max level gap is greater than the min level gap.
  - `continuous in control points`: move one handle by 1e-4. The max |Δs_i| is < 1e-2 and the max |Δphi_i| is < 1e-3.
  - `too-tight bend is invalid but finite`: radius-30 bend with reach 50 → `valid === false`, a non-empty `violations` that lies within the bend, and every `s`, `t` and `phi` finite.
  - `kink is invalid`: two straight curves meeting at a 90° corner, reach 10 → `valid === false`.
  - `degenerate spine`: start = end → `t_i = i/N` and `valid`.
  - `extreme divisions`: N = 1 and N = 200 on the bend case → strictly increasing `s`, first 0, last `length`.
- [ ] **Step 2: Run** `yarn test:unit src/lib/spine/__tests__/spine-placement.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `spine-placement.ts` following the algorithm above.
- [ ] **Step 4: Run** the same test. Expected: PASS.
- [ ] **Step 5: Commit:** `feat(spine): pure level placement along a spine curve`

---

### Task 3: Inside reach from the globule

**Files:**
- Modify: `src/lib/generate-level.ts`: export `resolveDepthBaseline` and `generateLevel` (no behaviour change)
- Create: `src/lib/spine/spine-reach.ts`
- Test: `src/lib/spine/__tests__/spine-reach.test.ts`

**Interfaces:**
- Consumes: `ReachAt` (Task 2); `generateLevel(offset, prototype, levelNumber)` and `resolveDepthBaseline(config)` from `generate-level.ts`; `generateSilhouette` and `generateDepthCurve` from `generate-shape.ts`; `PrototypeAt` from `gcs/gcs-blend.ts`
- Produces: `makeReachAt(input: { silhouetteConfig: SilhouetteConfig; depthCurveConfig: DepthCurveConfig; prototypeAt: PrototypeAt; levelConfig: LevelConfig; angle: number }): ReachAt`

To build the ring at `t`, use the same offset that `generateRawLevels` builds for `divideCurvePath`, but with `z = 0`. Multiply `scaleX` and `scaleY` by the largest `max(scaleX, scaleY)` in `levelConfig.levelOffsets`, which is the conservative choice in the spec. Ignore rotations. `plus` is the max over vertices of `v·d` and `minus` is the max of `−v·d`, with `d = (cos angle, sin angle, 0)`. Clamp both at ≥ 0.

- [ ] **Step 1: Write the failing tests** (use the sconce fixture with `buildPrototypeAt`):
  - `reach matches the ring's extent`: at t = 0.5 and angle 0, `plus` equals the max vertex x of the `divideCurvePath` section at that t, to within 1e-6.
  - `angle rotates the measuring axis`: at angle π, `plus(t)` equals the angle-0 `minus(t)`.
  - `pole has zero reach`: on a silhouette whose first anchor has x = 0, `reachAt(0)` is `{plus: 0, minus: 0}`, to within 1e-9.
  - `offset scale is applied conservatively`: with `levelOffsets` scales `[1, 1.5]`, the reach is 1.5× the reach with `[1]`.
- [ ] **Step 2: Run** `yarn test:unit src/lib/spine/__tests__/spine-reach.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the exports and `makeReachAt`.
- [ ] **Step 4: Run** the new test and `yarn test:unit src/lib/__tests__`. Expected: PASS, with existing tests unchanged.
- [ ] **Step 5: Commit:** `feat(spine): inside reach of the globule ring at a silhouette fraction`

---

### Task 4: Generator — the `spineCurve` sample method

**Files:**
- Modify: `src/lib/generate-level.ts`: `generateSections` gets a spine branch; `generateLevelSet2` maps `spineCurve` → `divideCurvePath`
- Modify: `src/lib/generate-shape.ts:854` (`generateGlobuleTube` passes `config.spineCurveConfig`)
- Test: `src/lib/spine/__tests__/spine-sections.test.ts`

**Interfaces:**
- Consumes:
  - `computeSpinePlacement` (Task 2)
  - `makeReachAt` (Task 3)
  - `generateLevel`, `applyOffsetToLevel`, `getLevelOffsets` (existing, in the same file)
- Produces: `generateSections(levelConfig, silhouetteConfig, depthCurveConfig, prototypeAt, spineCurveConfig?: SpineCurveConfig): Section[]`. The new optional 5th parameter is used only when the method is `spineCurve`.

Call `computeSpinePlacement` with `referenceV` = the silhouette's direction (`sign(lastAnchor.y − firstAnchor.y)`, `-1` when equal), so a straight spine along the silhouette gives `phi = 0`. A globule without `spineCurveConfig` falls back to `divideCurvePath`.

Spine branch, for each placed level `i` (with `t = levels[i].t`):
1. Build the raw ring at the origin with the same offset as `divideCurvePath` at `t`, but `z = 0`.
2. Apply `applyOffsetToLevel(levelOffsets[i], ring, i)` in the local frame.
3. Rotate in the spine plane by `phi` so local `d → cos phi·d + sin phi·ẑ` and local `ẑ → −sin phi·d + cos phi·ẑ` (with `d = (cos angle, sin angle, 0)`); the bend axis `e = (−sin angle, cos angle, 0)` is unchanged. This matches the placement's d axis `(cos phi, sin phi)` in (u, v).
4. Translate to the spine point mapped to 3D (Global Constraints).

The spine branch returns final levels itself; skip the shared offset map for it.

- [ ] **Step 1: Write the failing tests:**
  - `straight spine reproduces divideCurvePath radii`: sconce fixture with its spine set to `straightSpineFor(silhouette)`. The ring radius about its own centre, per level, equals the `divideCurvePath` result to within 1e-6.
  - `level centres lie on the spine`: with a bent valid spine, every section's centroid is within 1e-3 of the spine point at that level's `s`, mapped to 3D.
  - `rings are perpendicular to the spine`: each section's plane normal (from three of its points) is parallel to the 3D tangent, with |dot| > 0.999.
  - `angle rotates the bend plane`: the same spine at angle π/2 gives centroids with x ≈ 0 and y = the u offset.
  - `invalid spine still generates`: a radius-30 bend on the sconce → every point finite.
  - `pole level is finite`: a silhouette with x = 0 at both ends → every point finite.
- [ ] **Step 2: Run** `yarn test:unit src/lib/spine/__tests__/spine-sections.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the branch and pass the spine through from `generateGlobuleTube`.
- [ ] **Step 4: Run** the new test, then `yarn test:unit src/lib` and `yarn run check`. Expected: PASS, 0 errors.
- [ ] **Step 5: Commit:** `feat(spine): spineCurve sample method bends sections along the spine`

---

### Task 5: Guarded drags in `PathEditor`

**Files:**
- Modify: `src/components/modal/editor/path-editor.ts`: add `guardedMove`
- Modify: `src/components/modal/editor/PathEditor.svelte`: add the `guard` prop and wire it into `commitPoint`, `handleUpdateCurveDef` and `handleUpdateDisplayCurveDef`
- Test: `src/components/modal/editor/__tests__/guarded-move.test.ts`

**Interfaces:**
- Produces:

```ts
/** Higher is better; `ok` = acceptable outright. */
export type CurveGuard = (curveDef: BezierConfig[]) => { score: number; ok: boolean };
export const guardedMove: (input: {
  apply: (point: PointConfig2) => BezierConfig[];  // runs the full limit chain incl. coupling
  oldPoint: PointConfig2; newPoint: PointConfig2;
  current: BezierConfig[]; guard: CurveGuard; iterations?: number; // default 20
}) => BezierConfig[];
```

  `PathEditor` prop: `guard?: CurveGuard`.

Acceptance rule: a candidate is accepted if `ok`, or if its `score ≥ guard(current).score`. This is the spec's "an edit that doesn't make the bend tighter is allowed" rule.

`guardedMove`:
1. If `apply(newPoint)` is accepted, return it.
2. Otherwise bisect the drag fraction in `[0, 1]` for the furthest accepted fraction.
3. Then try `{x: new.x, y: best.y}` and `{x: best.x, y: new.y}`, so the point slides along the boundary. Return the accepted one that moves furthest from `oldPoint`.
4. If nothing is accepted, return `current`.

In `PathEditor`:
- `commitPoint` uses `guardedMove` when `guard` is set. `apply` = the existing `applyLimits` call with that point.
- The toolbar handlers drop the change when the guard does not accept it.

- [ ] **Step 1: Write the failing tests** (use a toy guard: `score = 10 − maxY`, `ok = maxY ≤ 10`, single cubic):
  - `passes an acceptable move through`
  - `stops at the boundary`: drag y from 5 to 20 → the result's y is within 1e-3 of 10.
  - `slides along the blocked axis`: drag from (0,5) to (8,20) → x = 8 and y ≈ 10.
  - `allows easing an already-invalid curve`: current maxY = 15, drag to 12 → accepted.
  - `refuses making an invalid curve worse`: current maxY = 15, drag to 18 → returns `current`.
- [ ] **Step 2: Run** `yarn test:unit src/components/modal/editor/__tests__/guarded-move.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `guardedMove` and the prop wiring.
- [ ] **Step 4: Run** the new test plus `yarn test:unit src/components/modal/editor` and `yarn run check`. Expected: PASS. Editors without `guard` behave as before.
- [ ] **Step 5: Commit:** `feat(path-editor): guard prop that stops drags at an acceptance boundary`

---

### Task 6: Spine tab in the Silhouette editor

**Files:**
- Modify: `src/components/modal/editor/silhouette-editor-store.ts`: add `'spine'` to `SilhouetteTab`
- Modify: `src/components/modal/editor/Silhouette.svelte`
- Create: `src/components/modal/editor/spine-overlay.ts`
- Test: `src/components/modal/editor/__tests__/spine-overlay.test.ts`

**Interfaces:**
- Consumes:
  - `computeSpinePlacement`, `Q_CAP` (Task 2)
  - `makeReachAt` (Task 3)
  - `CurveGuard` and the `guard` prop (Task 5)
  - `straightSpineFor`, `DEFAULT_MIN_INSIDE_GAP` (Task 1)
  - `buildPrototypeAt` (`generate-shape.ts`)
- Produces:
  - `spineLevelLines(placement: SpinePlacement, reachAt: ReachAt): { a: {x:number;y:number}; b: {x:number;y:number} }[]`. Each level becomes a segment across the spine in (u, v), from `point − minus·dRot` to `point + plus·dRot`, with `dRot = (cos phi, sin phi)`.
  - `spineGuard(input: Omit<Parameters<typeof computeSpinePlacement>[0], 'spine'> & { angle: number }): CurveGuard`. It returns `score = minQ` and `ok = minQ ≥ Q_CAP`, computing the placement on a spine built from `curveDef` and `angle`.

UI requirements:
- A "Follow Spine" `<option value="spineCurve">` in the Sampling select.
- A `Spine` tab, shown only while the method is `spineCurve`. If the active tab becomes hidden, fall back to `'silhouette'`.
- A `PathEditor` with `flipY`, `curveDef = spineCurveConfig.curves`, `coupling="full"`, `showCurveTools`, and `guard = spineGuard(...)`.
- An `overlay` that runs `computeSpinePlacement` on the live `modelCurveDef`, then draws `spineLevelLines` (mapped through `toDisplay`) plus the `violations` ranges in red (`#c00`).
- Controls:
  - "Min inside gap" in % (default 60, range 10–100) → `minInsideGap`.
  - "Spine angle" in degrees → `angle`, converted with the existing `RADIANS_PER_DEGREE`.
  - A "Straighten" button → `straightSpineFor(silhouetteConfig)`.
- Writes go through `updateGlobule`.
- Pass `referenceV` exactly as the generator does (silhouette direction), so the overlay and the model agree.
- Memoize `reachAt` and `buildPrototypeAt` in `$derived` on the stored config (not per pointer move). Only the placement runs per move.

- [ ] **Step 1: Write the failing tests** for `spine-overlay.ts`:
  - `lines span the ring across the spine`: straight spine, `reachAt` = `{plus: 20, minus: 10}` → each segment is horizontal, with `a.x = −10` and `b.x = 20`.
  - `guard scores minQ`: a too-tight spine → `ok === false` and `score < Q_CAP`; a straight spine → `ok`.
- [ ] **Step 2: Run** `yarn test:unit src/components/modal/editor/__tests__/spine-overlay.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `spine-overlay.ts`, then the Svelte tab and controls.
- [ ] **Step 4: Run** the new test, `yarn run check`, `yarn lint` and `yarn knip`. Expected: PASS and clean, with no new unused exports.
- [ ] **Step 5: Verify in the running app** with the `shades-control` skill against `/designer2`:
  1. Set Sampling to Follow Spine and open the Spine tab.
  2. Drag a handle into a bend. Confirm with screenshots that the level lines spread through the bend while you drag.
  3. Drag further. Confirm the point stops and the 3D model updates on release.
  4. Widen the silhouette until the spine shows red, then confirm easing the bend still works.
  Report the screenshots.
- [ ] **Step 6: Commit:** `feat(spine): Spine tab with live level overlay and bend guard`
