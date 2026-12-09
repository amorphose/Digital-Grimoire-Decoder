# Sample grimoire

A small grimoire the decoder's tests run on: 25 pages from every category, a made-up natal chart, and the `database.json` the grimoire compiler builds from them. Tests read it through `test/sample.ts`.

## What's in it

| Category | Pages |
|---|---|
| Alchemy | Aurum Potabile, Gold Ink |
| Astrology | Signs: Leo, Scorpio, Capricorn · Planets: Jupiter · Houses: the Tenth · Fixed Stars: Regulus, Spica · Observations: Lunar Occultation of Jupiter, Alignment of Mars, Jupiter and Regulus |
| Divination | Tarot: The Magician · Numerology: Soul Urge |
| Entities | Hermes, Mnemosyne (Greek) · Yaldabaoth (Gnostic) |
| Materials | Gold (metal) · Frankincense, Storax (resins) |
| Rituals | Hymn to Hermes, with its variant, the Hymn to Chthonic Hermes |
| Spells | Dream Request to Hermes |
| Symbols | Herald's Staff, White Cypress |
| Texts | Orphic Gold Tablets: Petelia |

The READMEs list only these pages. Every picture is one of two placeholders in `images/`: `placeholder.jpg` for pictures and `placeholder.png` for transparent cutouts.

## The chart

`astrology/charts/natal-chart.json` belongs to Alex, a made-up person: born January 1, 2000 at 12:00 in London (tropical zodiac, Placidus houses). It was made with the grimoire's chart tools from a Cafe Astrology report for that birth time:

```
python _system/chart-tools/build/build_json.py REPORT.pdf natal-chart.json --name Alex --place "London, England, United Kingdom" --lat 51.5074 --lon -0.1278 --tz Europe/London
sh _system/chart-tools/draw/draw.sh natal-chart.json images/
```

It used pyswisseph 2.10.03 for the minor bodies. The placement notes on the Capricorn, Scorpio and Leo pages, the Tenth House's ruler note and the Lover's note on Capricorn are written for Alex, with "In my chart" in Alex's voice.

## Rebuilding

After changing a page here, or after any compiler change that changes the database:

```
python _system/decoder/test/sample-grimoire/build.py            compile and write database.json
python _system/decoder/test/sample-grimoire/build.py --check    fail if database.json is out of date
python _system/decoder/test/sample-grimoire/build.py --grim OUT also make sample-grimoire.grim in a new folder OUT
```

`build.py` takes the root of a grimoire repo as an optional first argument (this repo by default, or a copy of the grimoire template). It copies that repo's compiler, `_defs.json` and schemas into a scratch folder with these pages, compiles there, and refuses on any compiler warning. Running the tests needs only Node, never Python.

The commands above are written for a grimoire repo, where the decoder sits in `_system/decoder/`. In the decoder's own repository, which has no compiler, pass the path to a copy of the grimoire template: `python test/sample-grimoire/build.py PATH-TO-TEMPLATE`.

## License

Part of the decoder, under the same license (PolyForm Noncommercial 1.0.0, see `LICENSE.md`). The placeholders are original.
