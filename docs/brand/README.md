# Chisel Brand Kit

The brand for **Chisel**, which lets you see how your own home could look before you spend money on the interior.

The logo is a paint roller, a chisel and a fan of swatches. The main logo stands free, without a square. Two square versions are for sites that only take square uploads.

## What's Inside

- `logo/svg` and `logo/png`: every form of the logo.
  - `chisel-icon`: the main logo on a transparent background, for light surfaces. `-on-dark` is for dark surfaces.
  - `chisel-icon-square`: the logo inside a petrol square with soft corners. `-square-light` is the cream square. Use these two for square-only uploads.
  - `chisel-lockup`: logo plus wordmark. Use this wherever there is room. `-white` is for dark backgrounds.
  - `chisel-wordmark`: "Chisel" alone, in Inter Display Bold converted to outlines. `-white` is for dark backgrounds.
  - `chisel-monochrome`: one colour on transparent, for pinned tabs and print. `-white` is for dark backgrounds.
- `icons`: PNGs from 16 to 1024 px on the petrol tile (`icon-*`) and cream tile (`icon-light-*`), `favicon.ico` (16, 32, 48), `favicon.svg` and `favicon-dark.svg`, `apple-touch-icon-180.png`, `android-chrome-192.png` and `-512.png`, `maskable-192.png` and `-512.png`, `monochrome-432.png`, and `site.webmanifest`.
- `social`: `github-avatar-500` (square) and `banner-1280x640` (repo social preview), plus a dark banner.
- `colors`: `palette.css`, `tokens.json`, `palette.svg` and `palette.png`.
- `scripts`: `build.py` redraws the logo, icon and social files.

## Quick Use

Repo social preview: Settings, General, Social preview, upload `social/banner-1280x640.png`.

README header (paths assume the kit sits in `docs/brand/`):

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

## Logo Colours

| Part | Light | Dark |
| --- | --- | --- |
| Roller | #E5794A | #E5794A |
| Handles | #F2B33D | #F2B33D |
| Frame and blade | #1F4E5F | #D9CFBC |
| Swatch 1 | #1F5673 | #2F8DBE |
| Swatch 2 | #2F8F9D | #39B6C8 |
| Swatch 3 | #8CCBA8 | #8CCBA8 |

App colours and contrast values are in `colors/tokens.json`. Fonts are DM Serif Display for headings and Inter for body text, both under the SIL Open Font License.

## Rules

- Clear space around the logo is at least a quarter of its width.
- Use the logo at 32 px or larger where you can. At 16 px the small parts blur.
- Use a square version only where a site needs a square.
- In text, write "Chisel" with a capital C.
- Use the files as they are: no stretching, rotating, outlines, shadows or gradients.

## Branding Permissions

See [BRANDING.md](../../BRANDING.md) for logo and icon reuse, including in forks.
