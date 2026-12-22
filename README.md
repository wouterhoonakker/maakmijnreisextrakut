# maakmijnreisextrakut.nl

De reisplanner die je OV-reis zo slecht mogelijk maakt. Omwegen, stoptreinen, eindeloze overstappen, en toch echt rijdbaar.

## Hoe het werkt

- Statische site (HTML/CSS/JS, geen server). Een klein Python-script genereert de routepagina's.
- Reisdata komt live uit de [Transitous](https://transitous.org) MOTIS-API (`api.transitous.org`). Die dekt alle NL-dienstregelingen: NS, Arriva, Qbuzz, RET, GVB enzovoort. Geen API-sleutel nodig.
- De "verkut-motor" staat in `public/kut.js`:
  1. kies 0–2 **omwegstations** uit `public/stations.js`, op basis van hoeveel extra kilometers bij het gekozen niveau horen;
  2. vraag één route op met `via`, `viaMinimumStay` (gedwongen wachten), `additionalTransferTime` en `transferTimeFactor`. Op de hogere niveaus vallen internationale treinen af (gewone intercity's staan bij Transitous onder `REGIONAL_RAIL` en doen dus mee);
  3. vraag ook de echte snelste reis op, als meetlat voor "normaal" (één keer per traject);
  4. zet de resultaten op volgorde: bovenaan de reis met de hoogste **kutheid-score** (reistijd t.o.v. normaal, overstappen, wachttijd, bussen, laat aankomen).
- Per zoekopdracht 1 tot 3 `/plan`-calls, plus één voor de normale reis van een nieuw traject (fallbacks met een andere omweg, en bij het busniveau een stoptrein als noodgreep). Resultaten worden in `sessionStorage` bewaard.
- Een gedeelde link bevat een seed, dus de ontvanger krijgt dezelfde omweg.

## Bouwen en lokaal draaien

De homepage, de 30 routepagina's (`/utrecht-amsterdam/` enz.), de ranglijst, de 404 en de sitemap worden gegenereerd uit `templates/pagina.html`:

```bash
python3 scripts/bouw.py
```

Voorbeeldreizen staan in `scripts/cache.json`. Met `--vers` haalt het script ze opnieuw op bij Transitous (2 calls per route, ruim twee minuten) en controleert het de halte-ID's in `public/stations.js`. Die veranderen soms, dus doe dit af en toe. Daarna lokaal bekijken:

```bash
python3 -m http.server 8765 --directory public
```

De routemappen staan in `public/.gitignore`: bouw ze altijd opnieuw voordat je deployt.

Open daarna http://localhost:8765.

## Testen

Zonder Node, met de JavaScript-motor die in macOS zit:

```bash
/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/kut.test.js
```

## Live zetten op Cloudflare Pages

0. Draai `python3 scripts/bouw.py` en zip of upload de map `public/`.
1. Zet deze map in een **publieke** GitHub-repo. Transitous eist dat de code open source is; de MIT-licentie staat in `LICENSE`.
2. Ga in Cloudflare naar **Workers & Pages → Create → Pages → Connect to Git** en kies de repo.
   - Framework preset: *None*
   - Build command: *(leeg)*
   - Build output directory: `public`
3. Voeg na de eerste deploy bij **Custom domains** `maakmijnreisextrakut.nl` én `www.maakmijnreisextrakut.nl` toe. Omdat het domein al in Cloudflare zit, regelt Cloudflare de DNS automatisch.
4. Zet het adres `hallo@maakmijnreisextrakut.nl` door via **Email → Email Routing**. Transitous vraagt om een contactadres op de site.
5. Live: https://maakmijnreisextrakut.nl (www stuurt door) — repo: https://github.com/wouterhoonakker/maakmijnreisextrakut

## Spelregels van Transitous (belangrijk)

Transitous is een gratis vrijwilligersproject. Voorwaarden:

- open source, niet commercieel;
- zichtbare link naar https://transitous.org/sources/ (staat in de footer);
- contactinformatie op de site (staat in de footer);
- **meer dan ~720 `/plan`-requests per dag? Eerst overleggen** in hun Matrix-kanaal. Gaat de site viral, dan zit je daar snel overheen. Meld je dus vóór de lancering even bij ze.

Plan B als het te druk wordt: een Cloudflare Worker die resultaten cachet, of overstappen op de NS Reisinformatie-API (alleen trein, sleutel via apiportal.ns.nl).

## Bestanden

| Bestand | Wat |
| --- | --- |
| `templates/pagina.html` | Sjabloon voor alle pagina's |
| `scripts/bouw.py` | Bouwt homepage, routepagina's, 404 en sitemap |
| `tests/kut.test.js` | Tests van de verkut-motor |
| `public/index.html` | Gegenereerde homepage |
| `public/style.css` | Parodie-planner-stijl (geel/blauw, eigen merk) |
| `public/app.js` | UI: autocomplete, zoeken, tonen, delen |
| `public/kut.js` | Verkut-motor: omwegen, API-calls, score, badges |
| `public/kaartje.js` | Deelkaartje (PNG 1080×1350) via canvas |
| `public/stations.js` | ~90 omwegstations met Transitous-stop-ID's |
| `public/weer.js` | Echt weer op je overstapstations (Open-Meteo) |
| `public/brief.js` | Excuusbrief voor je baas (tekst + plaatje) |
| `public/kaart.js` | Echte kaart met je route (MapLibre + OpenFreeMap, pas geladen bij een resultaat) |
| `public/robots.txt`, `sitemap.xml`, `manifest.webmanifest` | SEO en "zet op beginscherm" |
| `public/_headers` | Cloudflare Pages-headers |

## Disclaimer

Dit is een grap. Geen enkele band met NS of een andere vervoerder.
