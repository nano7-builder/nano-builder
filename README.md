# nano-builder

A theme editor for the iPod nano 7th generation that runs entirely in your browser. Open the iPod
software update file (an `.ipsw`), choose a look, see it live, and download a themed copy to put on
your own iPod. Your firmware is never uploaded: everything is read, changed and checked in the page.

## What you can change

- **Theme colour:** recolours the system's bars, buttons, controls and highlights (Graphite, Forest,
  Midnight, Ember or your own colours).
- **Flat buttons & icons:** redraws play/pause, shuffle, repeat and the other controls, the Music
  menu icons and the clock digits in a flat, modern style.
- **Font:** replaces the main interface font (Settings rows, titles, labels) with Inter, Manrope,
  Nunito or Literata. Small secondary text stays in Helvetica.
- **Icons:** restyles every home-screen icon, both stock and NanoApps apps, from one glyph sheet:
  Light, Colour, Graphite, Circle, or your own tile colour, gradient, roundness and size.
- **Wallpaper:** stock, a solid colour, a gradient, or your own photo.
- **NanoApps:** optionally include [NanoApps](https://github.com/nfzerox/NanoApps), the homebrew
  runtime for the nano 7G, with a choice of its 46 apps plus the
  [n7airpods](https://github.com/danfragoso/n7airpods) AirPods app.
- **Presets:** save and load your choices as a small JSON file.

## Using it

1. Pick your iPod (2012 or 2015 model) and whether you want NanoApps. The page links to the
   matching official file: Apple's 1.1.2 update, or NanoApps' release.
2. Open the downloaded file in the page and choose your look.
3. Build. You get a themed IPSW, plus an apps zip if you chose NanoApps.
4. Install. In iTunes (Windows) hold Shift and click **Check for Update**; in Finder (Mac) hold
   Option and click **Update**. Choose the themed file. Don't use Restore, which erases the iPod.
   Then copy the apps zip's folders to the top of the iPod's disk.

Every changed image keeps its exact size, so only image pixels change. Before offering a download,
the page reads the new file back and checks that no other byte changed. To undo, update the same way
with the "original IPSW, marked for your model" file the page offers after a build. Apple only
publishes 1.1.2 for the 2015 nano (the 2012 model gets 1.0.4), so on a 2012 model Apple's own file
is refused, and a plain Restore installs 1.0.4 and erases the iPod.

A Solid wallpaper shows straight away. A gradient or photo is added as an extra wallpaper, which
you select once in Settings → Wallpaper.

## Run it locally

```
python tools/serve.py
```

Then open http://127.0.0.1:8000/. The site is static; `serve.py` only serves `site/` with headers
that make browsers pick up code changes. Firefox, Edge and Chrome all work.

To check a built file independently of the website's code:

```
python tools/inspect_ipsw.py FILE.ipsw                         # summary of an IPSW's contents
python tools/verify_build.py ORIGINAL.ipsw BUILT.ipsw          # only image pixels, the UI font and the model changed?
```

## GitHub Pages

`.github/workflows/pages.yml` publishes `site/` to GitHub Pages. It only runs when started by hand
(Actions → Deploy GitHub Pages), after enabling Settings → Pages → GitHub Actions. A hosted copy
works the same way: the firmware is still processed in the visitor's browser.

## Bundled files and how to rebuild them

- `site/icons/`: the icon glyph sheet, built by `tools/make_glyph_sheet.py`.
- `site/fonts/`: the interface fonts, built by `tools/make_ui_fonts.py` from pinned SIL OFL fonts
  (instanced at one weight, scaled and simplified so the iPod can read them, identical output on
  every run). At build time the page gives the chosen font Helvetica Bold's names, which is how the
  iPod finds its interface font, and fills any characters it lacks from Helvetica Bold. Both come
  from the user's own firmware; nothing of Apple's is bundled.
- `site/nanoapps/NanoApps-disk.zip`: NanoApps' own release asset, unchanged, copied by
  `tools/vendor_nanoapps.py`. (The page can't fetch GitHub release files itself, because they have
  no CORS headers.) `release.json` records the release and its checksums.
- `site/nanoapps/n7airpods-*-noart-volfix.zip`: the AirPods app built **without Apple's artwork**,
  with its runtime and the AirPods volume fix (`patches/vol.diff`; see
  `docs/airpods-volume-notes.md`). Built by `tools/vendor_n7airpods.sh` (Linux or WSL), which uses
  NanoApps' own build tools and produces identical output on every run.

## Credits

- [silverutil](https://github.com/spotlightishere/silverutil) (spotlightishere) and ipodhax:
  the documented artwork database and firmware container formats. MIT.
- [ipod_theme](https://github.com/nfzerox/ipod_theme) (nfzerox, GPLv3) and
  [ipod_sun](https://github.com/ninjaprawn/ipod_sun) (CUB3D, ninjaprawn): the original nano 6G/7G
  theming work and the on-device code loading that homebrew relies on.
- [NanoApps](https://github.com/nfzerox/NanoApps) (nfzerox and contributors): the homebrew runtime
  and apps. MIT; its firmware builder is GPLv3.
- [n7airpods](https://github.com/danfragoso/n7airpods) (Danilo Fragoso): the AirPods app and
  control channel. MIT; its app fonts are Inter (SIL OFL 1.1).
- [Font Awesome Free](https://fontawesome.com) (Fonticons, Inc.): app glyphs. Icons CC BY 4.0,
  font SIL OFL 1.1.
- [Inter](https://github.com/rsms/inter), [Manrope](https://github.com/googlefonts/manrope),
  [Nunito](https://github.com/googlefonts/nunito) and [Literata](https://github.com/googlefonts/literata)
  (their project authors): interface fonts, SIL OFL 1.1. Adapted for the iPod by
  `tools/make_ui_fonts.py`; licences in `site/fonts/`.

Not affiliated with Apple. iPod, iTunes and AirPods are trademarks of Apple Inc. Use only firmware
you obtained yourself.

## Licence

The code is GPLv3; see `LICENSE`. The Graphite glyphs are CC BY 4.0
(`site/icons/LICENSE-Graphite.txt`). Bundled third-party files keep their own licences, which sit
next to them in `site/icons/` and `site/nanoapps/`.
