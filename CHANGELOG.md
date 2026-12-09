# Changelog

## 1.0.0

The first public release of the Digital Grimoire Decoder: the desktop app that opens a grimoire packaged as a `.grim` and shows it as themed, interactive scenes. It reads a grimoire; it never changes one.

### What it does

- **Launcher.** Choose a `.grim`, check its theme and open it. The launcher remembers the last file and shows the app's version.
- **The Celestial theme.** A magical study whose nine objects open the nine categories, each in a scene of its own:
  - **Alchemy:** a card box with a divider per group.
  - **Texts:** a bookshelf where each collection is a book that opens to its README and contents.
  - **Rituals:** a scroll that rises from the brazier as a table of rites.
  - **Divination:** an orb with a point of light per system.
  - **Spells:** a column of metal scroll cases.
  - **Entities:** a jeweled casket with a divider per tradition.
  - **Symbols:** a rattling chest that bursts open.
  - **Materials:** an apothecary cabinet with a drawer per type.
  - **Astrology:** a flight out of the window into the night sky, where the natal chart draws itself in starlight. Stone tablets hold the aspect grid and the chart report, cards hold each placement's notes, a cartouche links to Signs, Planets and Houses, a scroll holds the fixed stars and a journal the observations.
- **The reader.** Every page of the grimoire, with its pictures, tables, original-language texts and links between pages, beside its category's list.
- **The home title.** The grimoire's own title is written in light above the open book.
- **Sound.** Background music, ambience and sound effects, each with its own slider, plus mute. The levels are remembered.
- **Themed cursors, full screen (F11) and keyboard navigation throughout.**

### What it opens

- **`.grim` bundles of schema 1**, made by the Digital Grimoire template's Package grimoire action, with database versions 3 to 6. An older bundle is refused with "Run Package grimoire again". A newer one is refused with "Update the app to open it".
- **Pictures:** PNG, JPEG, WebP, GIF and SVG.
- **Limits:**
  - A `.grim` of up to 2 GB, holding at most 20,000 files and 2 GB unpacked, with no single file over 64 MB.
  - PNG, JPEG, WebP and GIF pictures of up to 8,192 pixels a side and 40 megapixels. SVG drawings aren't measured: each is drawn at the size it is shown.
  - A damaged, unreadable or oversized picture is left out, and its page shows the category's emblem instead.

### Safety

A grimoire is treated as untrusted. Every file in a `.grim` is size-checked and checksum-checked before use, and symbolic links, unsafe names and damaged databases are refused or skipped. The pages can't navigate away, open windows, ask for permissions or reach the network. The packaged app is configured to load its application code only from its packaged ASAR archive, and rejects an archive that fails Electron's embedded integrity check. The app is unsigned, so this is not proof of who made it, and someone who replaces the whole app is not caught.

### Known limits

- **Windows 10 and 11, 64-bit only.**
- **Unsigned.** Windows SmartScreen may warn before the app opens (More info, then Run anyway). Where Smart App Control is on, Windows may block the app outright.
- **One theme, Celestial.**
- **Interactive mode only.** The launcher's Printable PDF mode comes in a later version.
- **Home title animation in English letters only.** A title with letters the theme's hand doesn't have, or longer than 18 characters, is not animated.
