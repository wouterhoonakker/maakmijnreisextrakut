// Echt weer op je overstapstations, via Open-Meteo (gratis, geen sleutel, CC BY 4.0).

const CODES = [
  [[0], "☀️", "zonnig"],
  [[1, 2], "🌤️", "half bewolkt"],
  [[3], "☁️", "grijs en bewolkt"],
  [[45, 48], "🌫️", "mist"],
  [[51, 53, 55, 56, 57], "🌦️", "motregen"],
  [[61, 63, 80, 81], "🌧️", "regen"],
  [[65, 82], "🌧️", "flinke regen"],
  [[66, 67], "🧊", "ijzel"],
  [[71, 73, 75, 77, 85, 86], "🌨️", "sneeuw"],
  [[95, 96, 99], "⛈️", "onweer"],
];

function beschrijf(code, dag) {
  if (!dag && code <= 2) return { emoji: "🌙", tekst: code === 0 ? "helder en donker" : "donker" };
  const c = CODES.find(([codes]) => codes.includes(code));
  return c ? { emoji: c[1], tekst: c[2] } : { emoji: "🌡️", tekst: "weer" };
}

function grap({ temp, regen, wind, code, dag }) {
  if ([95, 96, 99].includes(code)) return "Ga niet onder het bovenleidingportaal staan.";
  if ([66, 67].includes(code)) return "Het perron is een ijsbaan. Veel plezier.";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "Sneeuw. De wissels zijn er al bang voor.";
  if (regen >= 1) return "Het wachthokje zit al vol.";
  if (wind >= 40) return "Je kapsel overleeft deze overstap niet.";
  if (temp <= 2) return "Neem handschoenen mee. En een thermoskan.";
  if (temp <= 7) return "Frisjes. Perfect voor een lange overstap.";
  if (!dag) return "Het station is dicht, het perron helaas niet.";
  if (temp >= 26) return "Geen schaduw op het perron, uiteraard.";
  if (code === 0) return "Mooi weer om op een station te staan.";
  return "Typisch Nederlands overstapweer.";
}

// punten: [{lat, lon, tijd}] → zelfde volgorde terug met {emoji, tekst, temp, grap} of null.
export async function haalWeer(punten, signal) {
  const geldig = punten.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.tijd);
  if (!geldig.length) return punten.map(() => null);
  const nu = Date.now();
  // Open-Meteo voorspelt ~16 dagen vooruit; verder weg (of verleden) slaan we over.
  if (geldig.some((p) => new Date(p.tijd) - nu > 15 * 864e5 || new Date(p.tijd) - nu < -864e5)) return punten.map(() => null);

  const dagen = geldig.map((p) => p.tijd.slice(0, 10)).sort();
  const q = new URLSearchParams({
    latitude: geldig.map((p) => p.lat.toFixed(3)).join(","),
    longitude: geldig.map((p) => p.lon.toFixed(3)).join(","),
    hourly: "temperature_2m,precipitation,weather_code,wind_speed_10m,is_day",
    timezone: "GMT",
    start_date: dagen[0],
    end_date: dagen[dagen.length - 1],
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal });
  if (!res.ok) throw new Error("weer " + res.status);
  let data = await res.json();
  if (!Array.isArray(data)) data = [data];

  const uitkomst = geldig.map((p, i) => {
    const h = data[i]?.hourly;
    if (!h) return null;
    const uur = p.tijd.slice(0, 13) + ":00";
    const idx = h.time.indexOf(uur);
    if (idx < 0) return null;
    const w = { temp: Math.round(h.temperature_2m[idx]), regen: h.precipitation[idx], wind: Math.round(h.wind_speed_10m[idx]), code: h.weather_code[idx], dag: h.is_day[idx] === 1 };
    return { ...w, ...beschrijf(w.code, w.dag), grap: grap(w) };
  });
  // Terug in de oorspronkelijke volgorde (ongeldige punten → null).
  let j = 0;
  return punten.map((p) => (geldig.includes(p) ? uitkomst[j++] : null));
}

export function weerTekst(w) {
  return w ? `${w.emoji} ${w.temp}°C, ${w.tekst}` : "";
}
