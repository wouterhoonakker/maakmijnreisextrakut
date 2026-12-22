// Draait zonder Node, met de JavaScript-motor van macOS:
//   /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m tests/kut.test.js
if (typeof URLSearchParams === "undefined") {
  globalThis.URLSearchParams = class {
    constructor(o) { this.m = new Map(Object.entries(o)); }
    set(k, v) { this.m.set(k, v); }
    toString() { return [...this.m].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&"); }
  };
}
const K = await import("../public/kut.js");
let goed = 0; const fouten = [];
const test = (naam, fn) => { try { fn(); goed++; } catch (e) { fouten.push(`${naam}: ${e.message}`); } };
const is = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`kreeg ${JSON.stringify(a)}, verwachtte ${JSON.stringify(b)}`); };
const waar = (x, uitleg = "niet waar") => { if (!x) throw new Error(uitleg); };

const UT = { naam: "Utrecht Centraal", place: "a", lat: 52.0894, lon: 5.10986 };
const AMS = { naam: "Amsterdam Centraal", place: "b", lat: 52.37919, lon: 4.89943 };
const halte = (name, lat, lon) => ({ name, lat, lon });
const rit = (mode, van, naar, start, eind, extra = {}) => ({ mode, from: van, to: naar, startTime: start, endTime: eind, agencyName: "NS", ...extra });
const reis = (legs) => ({ legs, startTime: legs[0].startTime, endTime: legs.at(-1).endTime, transfers: legs.length - 1, duration: (new Date(legs.at(-1).endTime) - new Date(legs[0].startTime)) / 1000 });
const u = halte("Utrecht Centraal", 52.0894, 5.10986), g = halte("Schiedam Centrum", 51.92, 4.41), a = halte("Amsterdam-Centraal", 52.379, 4.899);
const maak = (h) => reis([
  rit("REGIONAL_RAIL", { ...u }, { ...g }, `2026-12-22T${h}:00:00Z`, `2026-12-22T${h}:40:00Z`, { displayName: "Sprinter" }),
  rit("BUS", { ...g }, { ...a }, `2026-12-22T${h + 1}:20:00Z`, `2026-12-22T${h + 2}:30:00Z`, { displayName: "81", agencyName: "RET" }),
]);
const vertrek = new Date("2026-12-22T09:55:00Z");
const meetlat = { duur: 26, prijs: 9.5 };

test("zelfde seed geeft zelfde omweg", () => { for (let n = 1; n <= 5; n++) is(K.kiesOmwegen(UT, AMS, n, 42), K.kiesOmwegen(UT, AMS, n, 42)); });
test("aantal omwegen klopt per niveau", () => { for (let n = 1; n <= 5; n++) is(K.kiesOmwegen(UT, AMS, n, 7).length, K.NIVEAUS[n].vias); });
test("omweg ligt nooit bij vertrek of aankomst", () => { for (let s = 0; s < 200; s++) for (const v of K.kiesOmwegen(UT, AMS, 3, s)) waar(K.km(v, UT) > 6 && K.km(v, AMS) > 6, v.n); });
test("hoogstens drie pogingen, laatste zonder omweg", () => { for (let n = 1; n <= 5; n++) { const p = K.pogingen(UT, AMS, n, 3); is(p.length, 3); is(p[2].vias, []); } });
test("busniveau vraagt geen treinen, noodgreep wel", () => { const p = K.pogingen(UT, AMS, 4, 3); waar(!p[0].modes.includes("REGIONAL_RAIL")); waar(p[2].nood && p[2].modes.includes("REGIONAL_RAIL")); });
test("FlixBus valt af", () => is(K.rangschik([reis([rit("COACH", { ...u }, { ...a }, "2026-12-22T10:00:00Z", "2026-12-22T11:00:00Z")])], UT, AMS, vertrek, meetlat), []));
test("dubbele reizen vallen samen", () => is(K.rangschik([maak(10), maak(10)], UT, AMS, vertrek, meetlat).length, 1));
test("te late reizen vallen af als er een op tijd is", () => { const r = K.rangschik([maak(10), maak(15)], UT, AMS, vertrek, meetlat); is(r.length, 1); is(r[0].it.startTime, "2026-12-22T10:00:00Z"); });
test("gesorteerd van slecht naar minder slecht", () => { const r = K.rangschik([maak(10), maak(11)], UT, AMS, vertrek, meetlat); for (let i = 1; i < r.length; i++) waar(r[i - 1].score >= r[i].score); });
test("vergelijkt met de echte snelste reis", () => is(K.rangschik([maak(10)], UT, AMS, vertrek, meetlat)[0].info.normaal, 26));
test("Schiedam is geen kaasroute", () => waar(!K.rangschik([maak(10)], UT, AMS, vertrek, meetlat)[0].badges.some((b) => b.t === "Kaasroute")));
test("wachttijd en namen kloppen", () => { const i = K.rangschik([maak(10)], UT, AMS, vertrek, meetlat)[0].info; is([i.langsteWacht.min, i.langsteWacht.waar], [40, "Schiedam Centrum"]); waar(i.stations.includes("Amsterdam Centraal")); });
test("trein en bus is twee keer inchecken", () => is(K.rangschik([maak(10)], UT, AMS, vertrek, meetlat)[0].info.kosten.ritten, 2));
test("score blijft tussen 0 en 100", () => { const s = K.rangschik([maak(10)], UT, AMS, vertrek, { duur: 1, prijs: 1 })[0].score; waar(s > 0 && s <= 100); });
test("treinprijs loopt op en is begrensd", () => { waar(K.treinPrijs(10) < K.treinPrijs(50)); is(K.treinPrijs(250), K.treinPrijs(900)); });
test("nette namen", () => { is(K.netteNaam("Schiedam, Schiedam Centrum"), "Schiedam Centrum"); is(K.netteNaam("Utrecht, CS Jaarbeurszijde"), "Utrecht, CS Jaarbeurszijde"); });
test("lijncodes worden treinsoorten", () => {
  const n = (displayName) => K.naamVan({ mode: "REGIONAL_RAIL", displayName });
  is(["S45", "Sprinter", "IC23", "ICD18", "RS1", "RE1", "ECC 9218"].map(n), ["Sprinter", "Sprinter", "Intercity", "Intercity", "Stoptrein", "Sneltrein", "Intercity"]);
  is(K.naamVan({ mode: "BUS", displayName: "81" }), "81");
});
test("duurtekst", () => { is(K.duurTekst(65), "1u05"); is(K.duurTekst(26), "26 min"); });

fouten.forEach((f) => print("FOUT  " + f));
print(`${goed} goed, ${fouten.length} fout`);
if (fouten.length) quit(1);
