# LightBurn Export — Research

_Researched 2026-09-27._

## Goal

Streamline the Shades → LightBurn workflow:

1. Assign LightBurn cut layers at the SVG level by giving paths a stroke color from LightBurn's palette.
2. Optionally skip SVG entirely and write LightBurn project files (`.lbrn2`) directly.

This document covers the LightBurn side only. SVG-side changes (procedural color assignment, page tagging) are handled elsewhere.

---

## 1. LightBurn layer colors

From LightBurn's official Color Palette docs. 30 cut layers (C00–C29) plus two tool layers (T1, T2).

| Layer | Hex       | RGB           |
| ----- | --------- | ------------- |
| C00   | `#000000` | 0, 0, 0       |
| C01   | `#0000FF` | 0, 0, 255     |
| C02   | `#FF0000` | 255, 0, 0     |
| C03   | `#00E000` | 0, 224, 0     |
| C04   | `#D0D000` | 208, 208, 0   |
| C05   | `#FF8000` | 255, 128, 0   |
| C06   | `#00E0E0` | 0, 224, 224   |
| C07   | `#FF00FF` | 255, 0, 255   |
| C08   | `#B4B4B4` | 180, 180, 180 |
| C09   | `#0000A0` | 0, 0, 160     |
| C10   | `#A00000` | 160, 0, 0     |
| C11   | `#00A000` | 0, 160, 0     |
| C12   | `#A0A000` | 160, 160, 0   |
| C13   | `#C08000` | 192, 128, 0   |
| C14   | `#00A0FF` | 0, 160, 255   |
| C15   | `#A000A0` | 160, 0, 160   |
| C16   | `#808080` | 128, 128, 128 |
| C17   | `#7D87B9` | 125, 135, 185 |
| C18   | `#BB7784` | 187, 119, 132 |
| C19   | `#4A6FE3` | 74, 111, 227  |
| C20   | `#D33F6A` | 211, 63, 106  |
| C21   | `#8CD78C` | 140, 215, 140 |
| C22   | `#F0B98D` | 240, 185, 141 |
| C23   | `#F6C4E1` | 246, 196, 225 |
| C24   | `#FA9ED4` | 250, 158, 212 |
| C25   | `#500A78` | 80, 10, 120   |
| C26   | `#B45A00` | 180, 90, 0    |
| C27   | `#004754` | 0, 71, 84     |
| C28   | `#86FA88` | 134, 250, 136 |
| C29   | `#FFDB66` | 255, 219, 102 |
| T1    | `#F36926` | 243, 105, 38  |
| T2    | `#0C96D9` | 12, 150, 217  |

T1 and T2 are **tool layers**. They have no cut parameters and are never sent to the laser, which makes them a natural fit for page outlines.

### How SVG import uses color

- **Use the `stroke` attribute** (for example `stroke="#0000FF"`). `stroke-color` is not a standard SVG attribute. LightBurn also reads fill color, but stroke wins when a shape has both.
- **Each unique color gets its own layer.** LightBurn tries to match imported colors to its palette, and its docs say to use **exact** palette values. Forum threads report wrong matches for near colors (C11/C23/C27, and C29 vs. T1), so emit the exact hex values from the table above.
- **Color only chooses the layer.** Power, speed and passes come from how that layer is set up in the LightBurn project the SVG is imported into. An SVG cannot carry laser settings.

---

## 2. Writing `.lbrn2` directly

**Verdict: viable, and fairly small.**

- The format is plain XML (not zipped).
- Its path model maps almost one-to-one onto SVG path commands, cubic Béziers included.
- There is prior art in TypeScript to learn from.

The main risk is that **LightBurn publishes no spec**. On the forum, their answer is to open a file in a text editor and read the XML. The format could change between versions.

### Format overview

Confirmed against real files saved by LightBurn 1.7.08:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<LightBurnProject AppVersion="1.7.08" FormatVersion="1" MaterialHeight="0" MirrorX="False" MirrorY="False">
  <CutSetting type="Cut">
    <index Value="0"/>
    <name Value="C00"/>
    <maxPower Value="80"/>
    <speed Value="10"/>
    <!-- …many more parameters in files LightBurn saves… -->
  </CutSetting>
  <Shape Type="Path" CutIndex="0">
    <XForm>1 0 0 1 0 0</XForm>
    <VertList>V55.459961 50.523438c0x1c1x53.08453c1y50.278275V55.906738 50.591309c0x58.170223c0y51.056953c1x1</VertList>
    <PrimList>L0 1B1 2</PrimList>
  </Shape>
  <Shape Type="Rect" CutIndex="1" W="304.8" H="304.8" Cr="0">
    <XForm>1 0 0 1 152.4 152.4</XForm>
  </Shape>
</LightBurnProject>
```

#### Coordinates

- **Units are millimetres.**
- **Y points up.** SVG's Y points down, so export needs a Y flip against the page height.

#### Layers

- `<CutSetting type="Cut">` defines a layer. `index` is the number that shapes point at.
- Each `<Shape>` points at a layer with its `CutIndex` attribute. This is how layers get assigned, with no color matching involved, and the laser settings are stored in the file.
- Other `type` values exist, such as `Scan` for fill/engrave, and `CutSetting_Img` for images.

#### Transforms

`<XForm>a b c d e f</XForm>` is an affine matrix, applied as:

```
x' = a·x + c·y + e
y' = b·x + d·y + f
```

#### Shape types

`Path`, `Rect`, `Ellipse`, `Group` (children go in `<Children>`), `Text`, `Bitmap`.

- **Rect:** `W`, `H`, `Cr` (corner radius). It is **centred** on its XForm origin.
- **Ellipse:** `Rx`, `Ry`, also centred on its XForm origin.

#### Path encoding (condensed, `FormatVersion="1"`)

**`VertList`** is a string of vertices written back to back.

- Each vertex is `V<x> <y>`, followed by optional control points: `c0x<n>c0y<n>` (outgoing) and `c1x<n>c1y<n>` (incoming).
- A bare `c0x1` or `c1x1` with no matching `y` value appears to mean "no control point". _This is inferred from sample files and is not documented._

**`PrimList`** is a string of segments that refer to vertices by index.

- `L<i> <j>`: straight line from vertex i to vertex j.
- `B<i> <j>`: cubic Bézier using vertex i's `c0` and vertex j's `c1` as control points.
- `LineClosed`: shorthand meaning a closed polyline through every vertex in order.

**Mapping from SVG paths:**

| SVG | LightBurn                                                                                                |
| --- | -------------------------------------------------------------------------------------------------------- |
| `M` | starts a new vertex run                                                                                  |
| `L` | `L` primitive                                                                                            |
| `C` | `B` primitive, with the SVG control points stored as `c0` on the start vertex and `c1` on the end vertex |
| `Z` | a closing `L`/`B` back to the first vertex                                                               |

#### Verbose (legacy) encoding

LightBurn still reads the older, readable encoding:

```xml
<V vx="25" vy="0" c0x="25" c0y="-13.8" c1x="25" c1y="13.8"/>
<P T="L" p0="0" p1="1"/>   <!-- T="B" for Bézier -->
```

[unofficial-lb-writer](https://github.com/RichardMcQuiston01/unofficial-lb-writer) emits this form inside a `.lbrn2` with `FormatVersion="0"`. It is easier to write and debug, but **which LightBurn versions accept it is unconfirmed**.

#### Open vs. Import

- **Open** loads everything, including cut settings.
- **Import** of a `.lbrn`/`.lbrn2` loads the geometry only and drops the cut settings.

Generated files should therefore be **opened**.

### Prior art

| Project                                                                            | What it is                                                                | Notes                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [unofficial-lb-writer](https://github.com/RichardMcQuiston01/unofficial-lb-writer) | TypeScript `.lbrn2` builder (Apache-2.0, v0.2.0, last updated 2026-09-22) | `addCutSetting`, `addRect`, `addPath` and matrix helpers (`flipYMatrix`). Paths are **lines only, no Béziers**. `CutSetting` writes only name, maxPower and speed. Young; better as a reference than as a dependency. |
| [lbrn2-to-svg](https://github.com/jlucaso1/lbrn2-to-svg)                           | TypeScript `.lbrn2` reader / SVG converter                                | Its `tests/artifacts/*.lbrn2` are real LightBurn output and good format references. Could round-trip generated files in unit tests.                                                                                   |

### Open questions

- **Missing `CutSetting` fields.** Files LightBurn saves carry many parameters. It is unverified which defaults LightBurn applies when a generated `CutSetting` includes only a few.
- **Verbose-format support.** Unconfirmed whether current LightBurn versions accept verbose `<V>`/`<P>` vertices when `FormatVersion="0"`.
- **The `c0x1` sentinel.** Its meaning is inferred from samples, not documented.

### Recommended approach

1. **Capture real layer templates.** In LightBurn, set up the layers actually used (power, speed and passes for the machine and each material), save a `.lbrn2`, and copy those `CutSetting` blocks as templates. This avoids depending on unknown defaults.
2. **Write a small in-app serializer** (about 150 lines) that takes paths, layer assignments and a page:
   - Convert `M/L/C/Z` to VertList/PrimList.
   - Scale SVG units to mm.
   - Flip Y against the page height.
3. **Scale from the page rectangle.** Its real-world size is known (12″×12″ = 304.8 mm, 8.5″×11″ = 215.9 × 279.4 mm), so mm per unit = page mm ÷ page width in SVG units. The page itself can be written as an exact `Rect` on a tool layer (T1).
4. **One project per page, or all pages side by side in one project.** Either works; LightBurn has no concept of pages.
5. **Validate by opening the output in LightBurn.** With no spec, this is the only definitive test. `lbrn2-to-svg` can cover automated round-trip checks.

---

## Note: why SVG imports come in at the wrong size

In `src/components/cut-pattern/CutPatternSvg.svelte`, the root `<svg id="outer-svg">` has only a `viewBox`, with no `width`/`height` in physical units. That viewBox also changes with the on-screen zoom (`logZoom`).

With no physical units, LightBurn must convert coordinates using its SVG import DPI setting (96 or 72), so the imported size ends up depending on that setting and on the current zoom.

For export, emit explicit physical dimensions with a viewBox that matches the page, for example:

```xml
<svg width="304.8mm" height="304.8mm" viewBox="0 0 <page width> <page height>">
```

This alone would likely fix SVG import scaling.

---

## Sources

- [LightBurn Docs — Color Palette](https://docs.lightburnsoftware.com/latest/Reference/UI/ColorPalette/)
- [LightBurn Docs — Importing External Vectors](https://github.com/LightBurnSoftware/Documentation/blob/master/ImportingExternalVectors.md)
- [LightBurn Docs — File Management (Open vs. Import)](https://docs.lightburnsoftware.com/latest/Reference/FileManagement/)
- [Forum — Layer color import temperamental for C11, C23, C27](https://forum.lightburnsoftware.com/t/layer-color-import-from-svg-temperamental-for-c11-c23-c27/107891)
- [Forum — Color to layer matching for C29 and T1](https://forum.lightburnsoftware.com/t/color-to-layer-matching-not-working-for-c29-and-t1-instead-of-t1-and-t2/100008)
- [Forum — LBRN/LBRN2 XML file documentation (LightBurn reply)](https://forum.lightburnsoftware.com/t/lbrn-or-lbrn2-xml-file-docuumentation/42317/3)
- [Forum — SVG import scale issues](https://forum.lightburnsoftware.com/t/svg-import-scale-issues-not-dpi-related/91373)
- [nuCarve — Documenting the LightBurn file format](https://nucarve.com/lightburn-file-format-whats-in-a-shape/)
- [nuCarve — LBRN vs. LBRN2](https://nucarve.com/lightburn-file-format-lbrn-lbrn2/)
- [jlucaso1/lbrn2-to-svg](https://github.com/jlucaso1/lbrn2-to-svg)
- [RichardMcQuiston01/unofficial-lb-writer](https://github.com/RichardMcQuiston01/unofficial-lb-writer)
