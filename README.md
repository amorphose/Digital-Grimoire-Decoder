<h1 align="center"><img src="icon/icon.png" width="64" alt="The Digital Grimoire Decoder's icon: a dark book with a gold frame and a star clasp"><br>Digital Grimoire Decoder</h1>

<div align="center">

**Open your grimoire as a magical scene you can explore.**

A desktop app for Windows that opens a grimoire made with the [Digital Grimoire Template](https://github.com/amorphose/Digital-Grimoire-Template) and shows it as themed, interactive scenes.

[Download](#get-it) · [Make a grimoire](#make-a-grimoire-to-open) · [License](#license)

</div>

<div align="center">
<table><tr><td><img src="docs/screenshots/home.jpg" width="900" alt="The home scene: a magical study with the title Digital Grimoire written in light above an open book, among the nine category objects"></td></tr></table>
</div>

## What it does

Your grimoire is written as plain markdown pages in the template and packaged into a single `.grim` file. The decoder opens that file and turns it into a place: a magical study where each of the nine categories is an object you can click.

- **Nine scenes, one per category.** Recipes in a card box, texts on a bookshelf, rites on a scroll rising from a brazier, a crystal orb, scroll cases, a jeweled casket, a rattling chest, an apothecary cabinet, and a flight out of the window into the night sky.
- **Your natal chart, drawn in starlight.** Every body, house and aspect, with the aspect grid and your chart report on stone tablets, and a card for each placement's notes.
- **Every page, beautifully set.** Pictures, tables, original-language texts and links between pages, each category in its own paper and inks.
- **Music, ambience and sound effects,** with their own sliders.
- **Offline and read-only.** It never changes your grimoire, and the pages inside it can't reach the network.

Everything here describes **Celestial**, the decoder's first theme. More themes, such as Druid, are planned for future releases.

## A look inside

<div align="center">
<table><tr><td align="center"><a href="docs/screenshots/astrology.jpg"><img src="docs/screenshots/astrology.jpg" width="900" alt="Astrology: a natal chart drawn in starlight in the night sky, beside the moon, a bright star, a telescope constellation and a cartouche with the birth details"></a><br>
  <sub><b>Astrology.</b> A flight out of the window into the night sky, where the natal chart draws itself in starlight (shown with the sample grimoire's made-up chart).</sub></td></tr></table>
</div>

**Every scene, with pictures, and every key:** [Scenes](docs/SCENES.md).

### The pages

Every page opens beside its category's list, in a paper and inks of its own.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/screenshots/look-alchemy-parchment.jpg"><img src="docs/screenshots/look-alchemy-parchment.jpg" alt="An Alchemy recipe on parchment beside its list"></a><br><sub><b>Parchment.</b> Alchemy and most other pages.</sub></td>
    <td width="50%" valign="top"><a href="docs/screenshots/look-astrology-midnight.jpg"><img src="docs/screenshots/look-astrology-midnight.jpg" alt="A sign page in midnight blue over the night sky"></a><br><sub><b>Midnight.</b> Astrology.</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%" valign="top"><a href="docs/screenshots/look-entities-lapis.jpg"><img src="docs/screenshots/look-entities-lapis.jpg" alt="An entity page in lapis blue and gold beside the casket"></a><br><sub><b>Lapis.</b> Entities.</sub></td>
    <td width="33%" valign="top"><a href="docs/screenshots/look-symbols-emerald.jpg"><img src="docs/screenshots/look-symbols-emerald.jpg" alt="A symbol page in emerald and gold beside the open chest"></a><br><sub><b>Emerald.</b> Symbols.</sub></td>
    <td width="33%" valign="top"><a href="docs/screenshots/look-materials-garnet.jpg"><img src="docs/screenshots/look-materials-garnet.jpg" alt="A material page in garnet and gold beside the cabinet"></a><br><sub><b>Garnet.</b> Materials.</sub></td>
  </tr>
</table>

## Get it

1. Download `digital-grimoire-<version>-win.zip` from the [latest release](https://github.com/amorphose/Digital-Grimoire-Decoder/releases/latest).
2. Unzip it anywhere and run **`Digital Grimoire.exe`** inside. Nothing is installed.
3. Choose your `.grim` on the launcher and open it.

**Requirements:** Windows 10 or 11 (x64).

> [!NOTE]
> The app isn't code-signed yet, so Windows SmartScreen may warn the first time you open it: choose **More info**, then **Run anyway**. Where Smart App Control is on, Windows may block it outright.

<details>
<summary><b>Check your download</b> (optional)</summary>

Each release lists the zip's SHA-256 checksum beside it. In PowerShell:

```powershell
Get-FileHash .\digital-grimoire-<version>-win.zip -Algorithm SHA256
```

The hash should match the release's `.sha256` file. Every release is built on GitHub from this repository's source, with a signed build attestation you can check using the [GitHub CLI](https://cli.github.com/):

```
gh attestation verify digital-grimoire-<version>-win.zip --repo amorphose/Digital-Grimoire-Decoder
```

</details>

## Make a grimoire to open

The decoder only reads grimoires; you write yours in the [Digital Grimoire Template](https://github.com/amorphose/Digital-Grimoire-Template):

1. Create your own copy of the template on GitHub (**Use this template**).
2. Write your pages: rituals, spells, entities, your natal chart and the rest.
3. Run its **Package grimoire** action and download the `.grim` it makes.
4. Open that file in the decoder.

## Three names

- **Digital Grimoire** is the project: the template you write in, plus this app.
- **Celestial** is the decoder's first theme, the magical study in the pictures above.
- **Your grimoire** has its own title, the one you give it in the template. The home scene writes it in light above the open book.

## License

The decoder is free for personal, noncommercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). It is source-available, not open source: you may read, build and change it for noncommercial purposes, but not use it commercially. For commercial use, ask for permission through the contact details on [my GitHub profile](https://github.com/amorphose).

Third-party code, fonts and sounds keep their own licenses: see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). The template is licensed separately (GNU AGPL-3.0), and the grimoire you write is yours.

### Music

Celestial track by **[aj1126](https://github.com/aj1126)**, used with permission. The music files in `themes/celestial/music/` are © AJukesProduction, all rights reserved, and are not covered by this repository's license.

## How it was made

The decoder was designed, directed, reviewed and tested by [amorphose](https://github.com/amorphose), with AI assistance: its code was written with Anthropic's Claude, its pictures were generated with OpenAI's ChatGPT from prompts written for the project, then edited, and its sound effects and ambience were synthesized. The music is AJukesProduction's own.

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/amorphose/Digital-Grimoire-Decoder/issues). Pull requests aren't accepted, so that the code stays under one owner's license.

## For developers

Needs [Node.js](https://nodejs.org/) 22.12 or later. Run these in the folder that holds `package.json`:

```
npm ci                   install the exact versions in package-lock.json
npm start                build it and open it as the desktop app
npm test                 run the tests
npm run test:electron    try the running app's security boundary (needs a screen)
npm run package:win      build the portable Windows app in out/
```

Use `npm install` only to add or update a dependency. Packaging downloads Electron for Windows the first time, so that step needs the internet once. `npm run package:win` writes `out/Digital Grimoire-win32-x64/`, with the license files beside the `.exe`; zip that folder to share it.

The tests run on a made-up sample grimoire in `test/sample-grimoire/`; its README says how to rebuild it. What each release adds is in the [changelog](CHANGELOG.md), and every scene and key in [Scenes](docs/SCENES.md).
