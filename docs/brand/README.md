# Chisel Brand Kit

The brand for **Chisel**, which lets you see how your own home could look before you spend money on the interior.

The logo is **Chisel On Swatch**: a chisel resting across a saffron paint card, shaping and colouring a room together, on a petrol blue rounded square.

## What's Inside

- `logo/svg` and `logo/png`: every form of the logo.
  - `chisel-icon`: the mark on its petrol blue tile, the default. `-on-dark` is for very dark backgrounds, `-light` is the light tile for light surfaces.
  - `chisel-lockup`: icon plus wordmark. Use this wherever there is room. `-white` is for dark backgrounds.
  - `chisel-wordmark`: "Chisel" alone, in Inter Display Bold converted to outlines (no font needed). `-white` is for dark backgrounds.
  - `chisel-monochrome`: one colour on transparent, for themed icons, pinned tabs and print. `-white` is for dark backgrounds.
- `icons`: PNGs from 16 to 1024 px (`icon-*`) and on the light tile (`icon-light-*`), `favicon.ico` (16, 32, 48), `favicon.svg` and `favicon-dark.svg`, `apple-touch-icon-180.png`, `android-chrome-192.png` and `-512.png`, `maskable-192.png` and `-512.png`, `monochrome-432.png`, and a `site.webmanifest`.
- `social`: `github-avatar-500` and `banner-1280x640` (repo social preview, README header), plus a dark banner.
- `colors`: `palette.css` (CSS variables as light-dark() pairs), `tokens.json`, `palette.svg` and `palette.png`.

## Quick Use

Repo social preview: Settings, General, Social preview, upload `social/banner-1280x640.png`.

README header:

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo/svg/chisel-lockup-white.svg">
    <img alt="Chisel" src="docs/brand/logo/svg/chisel-lockup.svg" width="280">
  </picture>
</p>
```

Website `<head>`:

```html
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon-180.png">
<link rel="manifest" href="/site.webmanifest">
```

## Colours

Contrast is WCAG 2.x, against the canvas for text tokens and against accent-strong for on-accent.

| Token | Light | Dark | Use | Contrast |
| --- | --- | --- | --- | --- |
| canvas | #F7F4EF | #0F171B | Page background | |
| surface | #FFFFFF | #172228 | Cards, panels | |
| line | #E2DDD4 | #2B3A41 | Dividers | |
| fg | #16323D | #EEF2F3 | Body text, titles | 12.3 / 16.1 |
| muted | #566A71 | #A8B8BE | Secondary text | 5.2 / 8.9 |
| accent | #F2B33D | #F2B33D | Swatches, highlights (shapes only) | |
| accent-strong | #1F4E5F | #F2B33D | Primary button fill | |
| on-accent | #FFFFFF | #0F171B | Text on accent-strong | 9.1 / 9.7 |
| accent-text | #1F5A70 | #F5C66B | Links, active tab | 6.9 / 11.4 |
| option | #9A5B00 | #F2B33D | Option A, Option B labels | 4.9 / 9.7 |

## Fonts

DM Serif Display for headings and Inter for body text. The wordmark is Inter Display Bold, already outlined. All are under the SIL Open Font License; ship them as local `woff2` files in the app rather than loading them from a font service.

## Rules

- Clear space around the icon is at least a quarter of its width.
- Smallest sizes: icon 16 px (use the favicon files at 32 px and below), lockup 120 px wide.
- The swatch is saffron and the chisel cream. Keep the chisel resting across the swatch at its angle.
- In text, write "Chisel" with a capital C.
- Use the files as they are: no stretching, rotating, outlines, shadows or gradients.
- On dark backgrounds use the on-dark icon and the `-white` lockup and wordmark.

## Trademark

The Chisel™ name and logo are trademarks of this project. The repository's license does not cover them or the image files in this folder, and nobody may use them for another project. See [TRADEMARKS.md](../../TRADEMARKS.md).
