# nano-builder

**https://nano7-builder.github.io/nano-builder/**

![Four home screens with different icon styles, fonts and wallpapers](docs/images/home-screens.png)

A theme editor for the iPod nano 7th generation. Open the iPod software update (`.ipsw`), choose a
look, see it live, and download a themed copy for your iPod. Everything happens in your browser;
your firmware is never uploaded.

## What you can change

- **Theme colour** for bars, buttons, controls and highlights.
- **Flat buttons & icons** for the playback controls, Music menu icons and clock digits.
- **Font** for the main interface text: Inter, Manrope, Nunito or Literata.
- **Icons** for every home-screen app: Light, Colour, Graphite, Circle or your own style.
- **Wallpaper:** a solid colour, a gradient or a photo.
- **NanoApps** (optional): the [NanoApps](https://github.com/nfzerox/NanoApps) homebrew runtime and
  the apps you pick, plus the [n7airpods](https://github.com/danfragoso/n7airpods) AirPods app.
- **Presets:** save and load your choices as JSON.

![Icon styles: Light, Colour, Graphite, Circle and a custom style](docs/images/icons.png)

The images are mock-ups drawn with the site's own icons, fonts and wallpapers
(`tools/make_readme_images.py`).

## Using it

1. Pick your model (2012 or 2015) and download the firmware the page links to: NanoApps' release of
   Apple's 1.1.2. Themes are always built on it, because the iPod won't start a themed copy of
   Apple's own file.
2. Open it in the page, choose your look and any apps (or none).
3. Build, and download the themed IPSW (plus the apps zip, if you chose apps).
4. In iTunes hold Shift and click **Check for Update** (Finder: Option and **Update**), then choose
   the themed file. Copy the apps zip's folders to the top of the iPod's disk.

Only image pixels and the font change, and the page checks every byte of the result before you
download it. To undo, update the same way with the "original" file offered after a build.
A gradient or photo wallpaper is chosen once in Settings → Wallpaper.

## Bundled files

Everything bundled can be rebuilt from this repo:

- `site/icons/`: glyph sheet, by `tools/make_glyph_sheet.py`.
- `docs/images/`: README images, by `tools/make_readme_images.py`.
- `site/fonts/`: interface fonts from pinned OFL sources, by `tools/make_ui_fonts.py`. The page
  completes them with the user's own Helvetica Bold; nothing of Apple's is bundled.
- `site/nanoapps/NanoApps-disk.zip`: NanoApps' release asset, unchanged, by `tools/vendor_nanoapps.py`.
- `site/nanoapps/n7airpods-*-noart-volfix.zip`: the AirPods app without Apple's artwork and with a
  volume fix (`patches/vol.diff`, `docs/airpods-volume-notes.md`), by `tools/vendor_n7airpods.sh`.

`tools/verify_build.py ORIGINAL.ipsw BUILT.ipsw` checks a built file independently of the site.

## Credits

- [silverutil](https://github.com/spotlightishere/silverutil) (spotlightishere) and ipodhax:
  artwork database and firmware container formats. MIT.
- [ipod_theme](https://github.com/nfzerox/ipod_theme) (nfzerox, GPLv3) and
  [ipod_sun](https://github.com/ninjaprawn/ipod_sun) (CUB3D, ninjaprawn): the original nano 6G/7G
  theming and on-device code loading.
- [NanoApps](https://github.com/nfzerox/NanoApps) (nfzerox and contributors): homebrew runtime and
  apps. MIT; firmware builder GPLv3.
- [n7airpods](https://github.com/danfragoso/n7airpods) (Danilo Fragoso): AirPods app. MIT; fonts OFL.
- [Font Awesome Free](https://fontawesome.com) (Fonticons, Inc.): app glyphs. CC BY 4.0, font OFL.
- [Inter](https://github.com/rsms/inter), [Manrope](https://github.com/googlefonts/manrope),
  [Nunito](https://github.com/googlefonts/nunito) and [Literata](https://github.com/googlefonts/literata)
  (their authors): interface fonts, SIL OFL 1.1; licences in `site/fonts/`.

Not affiliated with Apple. iPod, iTunes and AirPods are trademarks of Apple Inc. Use only firmware
you obtained yourself.

## Licence

Code GPLv3 (`LICENSE`). Graphite glyphs CC BY 4.0 (`site/icons/LICENSE-Graphite.txt`). Bundled
third-party files keep their own licences, next to them in `site/icons/`, `site/fonts/` and
`site/nanoapps/`.
