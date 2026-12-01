# Curved spine — design

Date: 2026-11-30
Status: awaiting approval

## Intent

Let a globule bend along a spine curve the designer draws, instead of always standing on a straight vertical axis.

The obvious build — put each level's center on the curve, tilted to face along it — has a known failure: on the inside of a tight bend, neighbouring levels crowd together until they overlap. This design avoids that by **sliding the levels along the curve**: through bends they spread apart so the gap on the inside of the bend never drops below a minimum, and the outside of the bend opens up to make room. Bends too tight for any spacing to fix are **stopped in the editor**: the dragged point can't go there.

Editing must feel **continuous**. While the designer drags a spine control point, the level lines on the curve move smoothly with it — no "edit, recalculate, jump" cycle. The 3D model rebuilds when the drag ends (see "Live updates while dragging").

## Goals

- Draw a spine as a 2D Bézier path; the 3D model's level centers follow it exactly.
- Level positions along the spine are chosen automatically so the inside gap at every level stays at or above a relative minimum.
- Dragging a spine point updates the editor's level overlay continuously; the 3D model follows on release.
- The editor refuses drags that would bend the spine tighter than the shape can follow.
- Remove the leftover spine code that isn't used by this design.

## Non-goals

- Non-planar (3D) spines, twist along the spine, multiple or branching spines.
- Aspect-ratio-preserving level spacing while the spine is on — the spine owns level spacing (see Constraints).
- Spine support in the deprecated `generateLevelSet2` / `generateGlobuleData` path.
- Constraining the silhouette or cross-section editors so they can't invalidate the spine (see "Invalid spines from elsewhere").

## Anti-goals (would be a failure even if it technically works)

- The level lines jump while dragging, or land somewhere different from the model built on release.
- The editor shows a curve the model isn't actually following.
- Tight bends quietly "fixed" by the generator reshaping or rescaling the spine.

## Constraints and how the code works today

- Levels are built in `src/lib/generate-level.ts`. `generateSections` (the live path, called by `generateGlobuleTube` in `generate-shape.ts`) samples the silhouette at fractions, places a ring at `(0, 0, silhouette.y)` with radius from `silhouette.x` (`getMeridianPoint`), then `applyOffsetToLevel` applies per-level offsets (`rotX`/`rotY`/`rotZ`, scale, depth). Output is `Section[]`, closed point loops; bands are built from consecutive sections, so downstream code (bands, cut patterns) needs no change if sections are placed correctly in 3D.
- How levels are spaced is a **sample method** (`CurveSampleMethod` in `types.ts`): `divideCurvePath`, `divideCurve`, `divideSide`, `preserveAspectRatio`, and an unimplemented `spineCurve`. The spine takes over this slot, so it is exclusive with `preserveAspectRatio`.
- The curve editor (`src/components/modal/editor/PathEditor.svelte` + `path-editor.ts`) runs every drag through a pipeline of pure `LimitFunction`s (`applyLimits`); coupling limits like `mirrorSmoothHandles` and `radialEndLock` already work this way. The silhouette editor (`Silhouette.svelte`) has Silhouette/Depth tabs, a sample-method select, and draws sampled level positions as an overlay.
- Saved configs are migrated on load in `src/lib/saved-config.ts`.

## Approaches considered

**Spacing model**
- *Spine as a guide, centers drift outward on sharp bends* (pivot toward the inside edge). Continuous, but the model leaves the drawn curve. Rejected in favour of keeping the curve exact.
- *Spine exact, levels slide along it* — **chosen** (Ben's proposal). Continuous, and the curve you draw is the curve you get.

**What happens when a bend is tighter than the shape is wide** (spacing alone can't fix it)
- Pivot toward the inside edge just there — rejected.
- Allow it and flag it red — rejected.
- **Stop the curve there** — chosen.

**How the curve stops**
- **A. Limit in the drag pipeline** — the point stops at the last valid position and slides along the boundary. **Chosen.** Continuous, model never shows an invalid shape; costs a curvature check per drag.
- B. Drag freely, model holds the last valid shape, bad stretch drawn red. Rejected: it's the jump Ben wanted to avoid.
- C. Replace the Bézier with a chain of bend angles. Rejected: loses freehand drawing and the existing editor.

## Design

### Spine geometry

- One spine per globule: a 2D path of cubic Béziers (`BezierConfig[]`) drawn in a side view. Its coordinates are `(u, v)`: `v` is height, `u` is sideways offset.
- The spine lies in a vertical plane through the Z axis, rotated about Z by `angle`. Map `(u, v)` → `(u·cos angle, u·sin angle, v)`.
- Let `L` = spine arc length, `s` = arc-length position along it, `T(s)` the unit tangent, `κ(s)` the signed curvature.

### Where each level reads the silhouette

A level at spine position `s` reads the silhouette at fraction `t = s / L`, using the same arc-length fraction convention as the existing `divideCurvePath` (`silhouette.getPointAt(t)`). It takes its **radius** from the silhouette's `x` there, as today; the silhouette's `y` is ignored because the spine supplies the position. Net effect: the silhouette is stretched along the spine, and sliding a level along the spine also slides where it samples the silhouette. A straight spine therefore behaves like "By Whole Curve" sampling, with height `L`.

**Revised (Ben, after the first build): the silhouette keeps its height.** Placing levels purely by arc length unrolled a rim that curls back on itself and pushed it out past the spine's end. Now a level is chosen by its silhouette fraction `t`, and sits on the spine at `s = h(t)·L`. Here `h(t)` is the silhouette's height at `t`, normalized so its start anchor is 0 and its end anchor 1 (stretch to fit, option A). A curl that goes below 0 or past 1 sits on the spine carried straight on past that end. The spacing rule spreads levels in `t` instead of in `s`. A straight spine reproduces the unbent model exactly, curls included. A silhouette whose ends sit at the same height falls back to `h(t) = t`.

### Placing each level in 3D

1. Build the level ring as today (prototype at `t`, silhouette radius, depth curve, then `applyOffsetToLevel` in the level's local frame, centered at the origin).
2. Rotate it so its local +Z aligns with `T(s)`. The rotation axis is perpendicular to the spine plane, so there's no twist.
3. Translate it to the spine point at `s`.

### Spacing rule: levels slide along the spine

For every `s`:
- `r(s)`: how far the cross section reaches toward the inside of the bend at `s`, measured in the spine plane. Use the actual ring vertices at `t = s/L`, projected onto the in-plane normal on the concave side.
- `q(s) = 1 − r(s)·|κ(s)|`: the inside gap as a fraction of the center gap. A gap `Δs` along the spine leaves an inside gap of about `Δs·q`.
- `f`: the user setting **minimum inside gap**, relative to the spacing on straight stretches. Default 0.6.
- Level density `d(s) = min(1, q(s) / f)`. The builder may smooth the corner of the `min`; it isn't needed for continuity.

Place levels so each gap holds an equal share of the total density. With `C = ∫₀ᴸ d ds` and `N = divisions`, level `i` sits at `s_i = D⁻¹(i·C/N)`, where `D(s) = ∫₀ˢ d`. Compute `D` on a fine sample of the spine and invert by interpolation.

Result:
- On straight stretches (`q ≥ f`) the gap is `C/N` (the "base spacing"), and the inside gap is at least `f·C/N`.
- Through bends (`q < f`) the gap widens to `(C/N)·f/q`, so the inside gap is exactly `f·C/N` and the outside opens up.
- The base spacing shrinks a little to pay for the bends (`C ≤ L`).
- `s_i` depends continuously on the control points, which gives the continuous-editing goal.

### The bend limit (editor)

- **Validity condition**: `q(s) ≥ q_cap` everywhere on the spine. `q_cap` is an internal constant, default 0.2, i.e. bend radius ≥ 1.25 × inside reach. Keeping `q` above 0 also keeps `d > 0`, so spacing stays bounded.
- **The limit function**: a new `LimitFunction`, built with a context that can compute `r(s)` (silhouette, depth curve, cross sections, level offsets). It runs **last** in the spine editor's limit chain, because earlier limits like `mirrorSmoothHandles` move other points too. It checks the whole resulting curve. If the curve is invalid:
  1. Bisect between the old and new point to find the furthest valid position along the drag.
  2. Then try the rest of the drag along x alone and y alone, so the point slides along the boundary instead of sticking.
- **Toolbar edits** (add curve, insert point, split, remove): validate the result and refuse the edit if it's invalid.
- **Starting from an invalid spine** (see next section): a drag or toolbar edit is allowed if it doesn't lower the spine's minimum `q`. So easing a too-tight bend always works, and nothing can make one tighter. With a valid spine, this reduces to the rule above. *(Claude's call.)*
- **Level offsets in `r(s)`**: `r(s)` must be known at every `s`, before level positions exist, but offsets are indexed by level number. Rule:
  - Ignore the per-level rotations (`rotX`/`rotY`/`rotZ`).
  - Use the largest `scaleX`/`scaleY` in the offset cycle, so the check is conservative and smooth in `s`.
  - The inside-gap guarantee is therefore exact only for untilted rings. *(Claude's call.)*

### Invalid spines from elsewhere

Editing the silhouette, depth curve or cross sections can make a previously valid spine invalid (the shape gets wider at a bend). Those editors are **not** constrained. Instead:
- the generator floors `q` at `q_cap` when computing density, so it never fails or divides by zero (the model may then show a tight inside there);
- the spine editor draws the violating stretch red until the designer eases it.

### Live updates while dragging

**Decided by Ben:** the editor overlay updates live, and the 3D model rebuilds on release.

How the code works today: `PathEditor` keeps drag changes in its local `curveDef` and only calls `onChangeCurveDef` on drag end. The silhouette overlay reads level positions from the stored config. So:
- The spine overlay must compute level positions from the editor's live `curveDef`, which the overlay snippet already receives, not from the stored config. The level-placement math runs on the main thread for the overlay. It's cheap: about 100–200 samples plus `N` levels.
- The worker keeps regenerating only on commit (drag end), as today. No worker throttling or mid-drag commits.
- The overlay and the generator must call the **same** pure placement function, so the lines you see during the drag are exactly where the model's levels land on release.
- Out of scope: live 3D updates during drags in the Silhouette and Depth editors.

### Editor UI

- **Spine tab** in `Silhouette.svelte`, next to Silhouette and Depth, always shown. A globule with no stored spine shows the straight one it would be seeded with. **Any spine edit** (drag, add/split/remove, angle, min inside gap, Straighten) **switches the sample method to "Follow Spine"** (`spineCurve`) in the same write, keeping `divisions`. *(Changed by Ben after the first build; was: shown only under Follow Spine.)*
- **Overlay**: each level drawn as a short line across the spine, perpendicular to it, at the level's actual in-plane width. This is effectively a side view of the tube, so inside gaps are visible directly. The lines move live while dragging.
- **Controls**: Divisions (existing), Min inside gap (`f`, as a percentage), Spine angle (degrees).
- **Sample method select**: add "Follow Spine".

### Data and cleanup

- `GlobuleConfig.spineCurveConfigs: SpineCurveConfig[]` → `spineCurveConfig: SpineCurveConfig`. Single spine; the array was never used.
- `SpineCurveConfig` keeps `angle` and `curves`.
- The `spineCurve` sample method gains `minInsideGap?: number` (`f`).
- **Migration** in `saved-config.ts`: take `spineCurveConfigs[0]` if present, else the default.
- **Default spine**: a straight vertical line spanning the silhouette's vertical extent, so switching to "Follow Spine" without editing gives a straight globule.
- **Delete**:
  - the two commented-out `spineCurve` blocks and the `// spineCurveConfigs` parameter comments in `generate-level.ts`;
  - the stale `spineCurveConfigs` in the sconce fixture (update it to the new field).
- `generateLevelSet2` (deprecated) treats `spineCurve` as `divideCurvePath`.

## Testing

- **Straight spine**: levels evenly spaced, matching "By Whole Curve" radii.
- **Random valid spines**: every inside gap ≥ `f` × base spacing (within sampling tolerance).
- **Continuity**: a tiny control-point move gives a tiny change in every `s_i` and level position.
- **Limit function**:
  - rejects a drag into `q < q_cap` and returns a valid point on the boundary;
  - a valid drag passes through unchanged;
  - slides along x or y when only one axis is blocked.
- **Migration**: an old blob with `spineCurveConfigs` loads into `spineCurveConfig`.
- **Generator with an invalid spine** (from silhouette edits): no throw, finite output.

## Left to the builder

- Sampling resolution for `D(s)` and for the validity check. Keep it fast enough for per-drag use; around 100–200 samples is the expectation.
- How `r(s)` is computed efficiently: per sample, a ring build or a cached interpolation.
- Whether to smooth the `min` in `d(s)`.
- Exact overlay styling and colours.
- End caps (`src/lib/geometry/end-caps.ts`) offset along world Z; switch them to the end level's tangent.
- The bend limit must run after the coupling limits (`PathEditor` currently runs coupling last) and re-run them during bisection.
