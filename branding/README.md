# My Money: icon package

The approved My Money app icon: a near-black rounded square, a white outline crest shield, and a compact dollar glyph (S curve with a vertical stem that cuts through top and bottom).

## What's here

| Path | What it is |
|---|---|
| `svg/my-money-icon.svg` | Master vector, for 48 px and larger |
| `svg/my-money-icon-medium.svg` | Thicker strokes, for 24–40 px |
| `svg/my-money-icon-small.svg` | Thickest strokes, for 16–20 px |
| `mockups/logo-sizes.html` | Side-by-side sizes to check the icon by eye |
| `mockups/logo-alternatives.html` | Glyph exploration (A–H); **C1** is the approved mark |
| `mockups/logo-c-stem.html` | Stem-length comparison that locked C1 |

## Spec (the grid is 120 × 120 units)

| Element | Value |
|---|---|
| Background | `#161615`, corner radius 26 |
| Artwork scale | Shield and glyph drawn at the shared family size, centred on (60, 61) |
| Foreground | `#FFFFFF` |
| Shield ("crest", peaked top edge) | Same path as My Git / My List |
| Glyph | Compact `$`: stem `M60 44.5 L60 76.5` through S curve from (68.5, 52.2) to (51.5, 62.4) |

| Detail tier | Sizes | Shield stroke | Glyph stroke |
|---|---|---|---|
| Large | 48 px+ | 6 | 3.4 |
| Medium | 24–40 px | 8 | 4.6 |
| Small | 16–20 px | 11 | 7.5 |

## Product family rule

This frame (background, corner radius, crest shield, stroke weights, colours) is the shared look for all of the owner's products. Only the glyph inside the shield changes per product.
