// Excuusbrief voor je baas. Officieel, plechtig, en volkomen nutteloos.
import { rng, duurTekst, euro } from "./kut.js";

const datumFmt = new Intl.DateTimeFormat("nl-NL", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam" });
const tijdFmt = new Intl.DateTimeFormat("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" });

const AANHEF = ["Geachte leidinggevende,", "Beste baas,", "Geachte heer/mevrouw van de afdeling Personeelszaken,", "Lieve teamleider,"];
const OPENING = [
  "Hierbij bied ik mijn oprechte excuses aan voor mijn late aankomst op {datum}.",
  "Met pijn in het hart moet ik u melden dat ik op {datum} wat later was dan gepland.",
  "Graag licht ik mijn afwezigheid tijdens de ochtend van {datum} toe.",
];
const LES = [
  "het interieur van een Sprinter",
  "de stationsjingle van {waar}",
  "geduld, en de omgeving van {waar}",
  "mezelf",
  "de Nederlandse dienstregeling",
  "de werking van een kaartautomaat",
];
const PS = [
  "P.S. De koffieautomaat in {waar} is stuk.",
  "P.S. Ik ben er nu wel. Grotendeels.",
  "P.S. Morgen probeer ik het via Den Helder.",
  "P.S. Mijn reiskosten (± {kosten}) declareer ik later.",
  "P.S. Ik heb {overstappen} keer overgestapt. Ik verdien een bonus.",
];
const AFSLUITING = ["Met vriendelijke groet,", "Hoogachtend,", "Met excuses en veel stappen,", "Met de groeten uit {waar},"];
const ONDERTEKEND = ["Een gedupeerde reiziger", "Uw toegewijde (maar late) medewerker", "Iemand die het OV heeft overleefd"];

const kies = (arr, r) => arr[Math.floor(r() * arr.length)];
const vul = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? "");

export function briefTekst({ it, info, vias, van, naar, weer, seed }) {
  const r = rng(seed || 1);
  const waar = info.langsteWacht.waar || vias[0]?.n || naar.naam;
  const v = {
    datum: datumFmt.format(new Date(it.startTime)),
    waar,
    overstappen: info.overstappen,
    kosten: euro(info.kosten?.totaal ?? 0),
  };
  const viaZin = vias.length
    ? `Om redenen die ik niet kan toelichten, reisde ik via ${vias.map((x) => x.n).join(" en ")}.`
    : "De dienstregeling had andere plannen met mij.";
  const wachtZin = info.langsteWacht.min >= 5
    ? ` In ${waar} heb ik ${info.langsteWacht.min} minuten gewacht${weer ? `, bij ${weer.temp}°C (${weer.tekst})` : ""}.`
    : "";

  return [
    kies(AANHEF, r),
    "",
    vul(kies(OPENING, r), v),
    "",
    `Ik vertrok om ${tijdFmt.format(new Date(it.startTime))} uit ${van.naam}, met als bestemming ${naar.naam}. Normaal duurt deze reis ongeveer ${duurTekst(info.normaal)}. ${viaZin} Ik ben ${info.overstappen} keer overgestapt.${wachtZin} Ik kwam aan om ${tijdFmt.format(new Date(it.endTime))}, na ${duurTekst(info.duur)} onderweg.${info.kosten?.extra >= 1 ? ` Het grapje kostte mij ongeveer ${euro(info.kosten.extra)} extra.` : ""}`,
    "",
    `Ik heb hier veel van geleerd, vooral over ${vul(kies(LES, r), v)}.`,
    "",
    vul(kies(AFSLUITING, r), v),
    kies(ONDERTEKEND, r),
    "",
    vul(kies(PS, r), v),
  ].join("\n");
}

function regels(ctx, tekst, max) {
  const out = [];
  for (const alinea of tekst.split("\n")) {
    if (!alinea) { out.push(""); continue; }
    let r = "";
    for (const w of alinea.split(" ")) {
      const test = r ? r + " " + w : w;
      if (ctx.measureText(test).width > max && r) { out.push(r); r = w; } else r = test;
    }
    out.push(r);
  }
  return out;
}

export async function maakBriefPlaatje(tekst) {
  const W = 1080, P = 90, lh = 44;
  const meet = document.createElement("canvas").getContext("2d");
  meet.font = `32px Georgia, "Times New Roman", serif`;
  const lijnen = regels(meet, tekst, W - 2 * P);
  const H = Math.max(1350, 330 + lijnen.length * lh + 160);

  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#f0f1f4"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fffdf6"; ctx.fillRect(40, 40, W - 80, H - 80);
  ctx.strokeStyle = "#e8e2cf"; ctx.lineWidth = 2; ctx.strokeRect(40, 40, W - 80, H - 80);

  // briefhoofd
  ctx.fillStyle = "#ffc917"; ctx.fillRect(40, 40, W - 80, 14);
  ctx.fillStyle = "#07226b"; ctx.font = `800 34px system-ui, -apple-system, sans-serif`;
  ctx.fillText("VERKLARING VAN VERTRAGING", P, 130);
  ctx.fillStyle = "#5c6276"; ctx.font = `500 24px system-ui, -apple-system, sans-serif`;
  ctx.fillText("Afgegeven door maakmijnreisextrakut.nl · Afdeling Omwegen", P, 170);
  ctx.strokeStyle = "#e0e3ea"; ctx.beginPath(); ctx.moveTo(P, 200); ctx.lineTo(W - P, 200); ctx.stroke();

  ctx.fillStyle = "#222"; ctx.font = `32px Georgia, "Times New Roman", serif`;
  lijnen.forEach((l, i) => ctx.fillText(l, P, 260 + i * lh));

  // stempel
  ctx.save();
  ctx.translate(W - 290, H - 210); ctx.rotate(-0.21);
  ctx.strokeStyle = "rgba(219,0,41,.8)"; ctx.fillStyle = "rgba(219,0,41,.8)"; ctx.lineWidth = 6;
  ctx.strokeRect(-150, -48, 300, 96);
  ctx.font = `900 40px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("OFFICIEEL KUT", 0, 2);
  ctx.restore();

  return new Promise((res) => c.toBlob(res, "image/png"));
}
