/* =====================================================================
 * TEIL 5a: KLEINES MODELL FÜR ANGABEN
 * Beurteilt in Verträgen, welche Zeitangabe die Kündigungsfrist, die Laufzeit oder die Verlängerung ist, und in
 * Rechnungen, welcher Betrag zu zahlen und wer der Absender ist. Die Regeln in auswertung.js sammeln mögliche
 * Werte, das Modell bewertet sie. Es ist sehr klein, läuft nur auf dem Gerät und wurde mit erfundenen
 * Dokumenten trainiert (siehe pruefung/angaben).
 * ===================================================================== */
const FactModel = (() => {
  "use strict";

  /* ---------- Zeitangaben finden ---------- */

  const DIGITS = { ein: 1, eine: 1, einem: 1, einen: 1, einer: 1, eines: 1, zwei: 2, zweier: 2, zween: 2, drei: 3, dreier: 3, vier: 4, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwolf: 12,
    dreizehn: 13, vierzehn: 14, funfzehn: 15, sechzehn: 16, siebzehn: 17, achtzehn: 18, neunzehn: 19, zwanzig: 20, dreisig: 30, dreissig: 30, vierzig: 40, funfzig: 50, sechzig: 60, siebzig: 70, achtzig: 80, neunzig: 90, hundert: 100,
    anderthalb: 1.5, eineinhalb: 1.5, zweieinhalb: 2.5, one: 1, two: 2, three: 3, six: 6, twelve: 12, thirty: 30 };
  const NUMBERS = { ...DIGITS };
  for (const [a, one] of [["ein", 1], ["zwei", 2], ["drei", 3], ["vier", 4], ["funf", 5], ["sechs", 6], ["sieben", 7], ["acht", 8], ["neun", 9]]) {
    for (const [b, ten] of [["zwanzig", 20], ["dreisig", 30], ["dreissig", 30], ["vierzig", 40], ["funfzig", 50], ["sechzig", 60], ["siebzig", 70], ["achtzig", 80], ["neunzig", 90]]) NUMBERS[`${a}und${b}`] = one + ten;
  }
  const NUMBER = `\\d{1,3}|${Object.keys(NUMBERS).sort((a, b) => b.length - a.length).join("|")}`;
  const numberOf = (text) => (/^\d+$/.test(text) ? Number(text) : NUMBERS[text]);
  const MONTHS = "januar|februar|marz|april|mai|juni|juli|august|september|oktober|november|dezember";
  // [Grundform, Mehrzahl, Tage, Muster]. Zusammensetzungen wie Vertragsjahr oder Werktag zählen mit.
  const UNITS = [["Tag", "Tage", 1, "[a-z]{0,14}tag(?:e|en|s|es)?|days?"], ["Woche", "Wochen", 7, "[a-z]{0,12}wochen?|weeks?"], ["Vierteljahr", "Vierteljahre", 91, "vierteljahre?s?|[a-z]{0,9}quartal(?:e|en|s)?|[a-z]{0,9}vierteljahre?s?|trimestern?"],
    ["Halbjahr", "Halbjahre", 182, "[a-z]{0,7}halbjahre?s?|semestern?s?|halbe[sn]? (?:[a-z]{0,10})?jahre?s?"], ["Monat", "Monate", 30, "[a-z]{0,9}monat(?:e|en|s|es)?|months?"],
    ["Jahr", "Jahre", 365, "[a-z]{0,14}jahr(?:e|en|es|s)?|years?"], ["Stunde", "Stunden", 0.04, "stunden?"], ["Saison", "Saisons", 180, "[a-z]{0,9}(?:saison(?:s|en)?|spielzeit(?:en)?|sessione?n?|perioden?|winter|sommer)"], ["Nacht", "Nächte", 1, "nachte?"]];
  const UNIT = UNITS.map((u) => u[3]).join("|");
  const FILL = "(?:(?:volle[nrs]?|weitere[nrs]?|ganze[nrs]?|andere[ns]?|neue[ns]?|zweite[ns]?|aufeinanderfolgende[n]?|gleiche[ns]?|consecutive|further)\\s)";
  const SPAN = new RegExp(`(?<![\\w,.-])(${NUMBER})(?:\\s?\\([\\w\\s]{1,24}\\))?[\\s-]+(?:\\(\\d+\\)\\s)?${FILL}{0,2}(${UNIT})(?![a-z])`, "g");
  const ADJECTIVE = new RegExp(`(?<![a-z\\d])(${NUMBER}|halb|viertel)[- ]?(tag|woch|monat|jahr|stund)(?:ig|lich)(?:e[nrsm]?)?(?![a-z])`, "g");
  const PERIOD = new RegExp(`(?<![a-z\\d])(${NUMBER})?[- ]?(tages|wochen|monats|quartals|halbjahres|vierteljahres|jahres)frist(?![a-z])`, "g");
  const PAIR = /(?<![a-z])(jahr|monat|woche|tag|quartal|saison|semester|halbjahr) (?:zu|fur|um|auf) \1|(?<![a-z])(jahr|monats|quartals|wochen|tage)weise/g;
  const LOOSE = new RegExp(`(?<![a-z])(?:das|die|den|der|dem|je|jeweils|jedes|jede[nr]?|naechste[ns]?|weitere[sn]?)\\s(?:jeweils\\s)?(?:folgende[ns]?|nachste[ns]?|kommende[ns]?|anschliesende[ns]?|weitere[ns]?|neue[ns]?)\\s(${UNIT})(?![a-z])`, "g");
  const HALF = /(?<![a-z])(?:quartal|vierteljahr|halbjahr|halbes jahr|halben jahr)(?:e?s)?(?![a-z])/g;
  const ORDINAL = "\\d{1,2}\\.|ersten|zweiten|dritten|vierten|funften|sechsten|zehnten|funfzehnten|zwanzigsten|letzten";
  const DEADLINES = [new RegExp(`(?<![\\d.])\\d{1,2}[.,]\\s?(?:${MONTHS})(?!\\s?\\d{4})(?![a-z])`, "g"),
    new RegExp(`(?<![\\d.a-z])(?:${ORDINAL})\\s(?:werk|arbeits|bank|kalender)?tag(?:e?s)?(?:\\s(?:im|des|eines|jeden|dieses)(?:\\s(?:laufenden|jeden|kalender)?\\s?)?(?:\\s?(?:${MONTHS}s?|(?:kalender)?monate?s|(?:kalender)?vierteljahre?s|quartals|semesters))?)?(?![a-z])`, "g"),
    new RegExp(`(?<![\\d.a-z])(?:${ORDINAL})\\s(?:eines|des|jeden|dieses)\\s(?:laufenden\\s|jeden\\s|vor[a-z]*\\s)?(?:kalender)?monate?s(?![a-z])`, "g"),
    new RegExp(`(?<![a-z])(?:anfang|mitte|ende)\\s(?:des monats\\s)?(?:${MONTHS})(?!\\s?\\d{4})(?![a-z])`, "g"), /(?<![\d.])\d{1,2}\.\s?\d{1,2}\.(?!\s?\d)/g, /(?<![a-z])(?:vortag|vorabend)(?:e?s)?(?![a-z])/g,
    /(?<=(?:bis zum|spatestens am) )(?:ersten|funften|zehnten|funfzehnten|zwanzigsten|funfundzwanzigsten)(?=\s?[,.;]|\s(?:ein|bei|vor|schriftlich|gekundigt)(?![a-z]))/g];

  /** Alle Zeitspannen und Stichtage: { from, to, kind, count, unit, days, value }. text ist gefaltet (klein, ohne Punkte). */
  function timesIn(folded) {
    const found = [];
    const add = (from, to, kind, count, unit) => {
      if (found.some((f) => f.from < to && f.to > from)) return;
      const [one, many, days] = UNITS[unit] || ["", "", 0];
      // Vierteljahr und Halbjahr stehen als Monate da, damit die Anzeige einheitlich bleibt.
      const show = unit === 2 ? `${count * 3} Monate` : unit === 3 ? `${count * 6} Monate` : `${String(count).replace(".", ",")} ${count === 1 ? one : many}`;
      found.push({ from, to, kind, count, unit, days: count * days, value: kind === "day" ? "" : show });
    };
    const unitOf = (text) => UNITS.findIndex((u) => new RegExp(`^(?:${u[3]})$`).test(text));
    const short = { tag: 0, tage: 0, tages: 0, woch: 1, woche: 1, wochen: 1, quartal: 2, quartals: 2, vierteljahres: 2, semester: 3, halbjahr: 3, halbjahres: 3, monat: 4, monats: 4, jahr: 5, jahres: 5, stund: 6, saison: 7 };
    for (const pattern of DEADLINES) for (const m of folded.matchAll(pattern)) add(m.index, m.index + m[0].length, "day", 0, -1);
    for (const m of folded.matchAll(PAIR)) add(m.index, m.index + m[0].length, "pair", 1, short[m[1] || m[2]]);
    for (const m of folded.matchAll(SPAN)) {
      const unit = unitOf(m[2]);
      if (unit === 4 && /(?:januar|februar)/.test(m[2])) continue;
      add(m.index, m.index + m[0].length, "span", numberOf(m[1]), unit);
    }
    for (const m of folded.matchAll(ADJECTIVE)) {
      if (m[1] === "halb" || m[1] === "viertel") { if (m[2] === "jahr") add(m.index, m.index + m[0].length, "adj", 1, m[1] === "halb" ? 3 : 2); } else add(m.index, m.index + m[0].length, "adj", numberOf(m[1]), short[m[2]]);
    }
    for (const m of folded.matchAll(PERIOD)) add(m.index, m.index + m[0].length, "adj", m[1] ? numberOf(m[1]) : 1, short[m[2]]);
    for (const m of folded.matchAll(LOOSE)) add(m.index, m.index + m[0].length, "span", 1, unitOf(m[1]));
    for (const m of folded.matchAll(HALF)) add(m.index, m.index + m[0].length, "span", 1, /halb/.test(m[0]) ? 3 : 2);
    return found.sort((a, b) => a.from - b.from);
  }

  /* ---------- Merkmale ---------- */

  const BUCKETS = 8192;
  function hash(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return 1 + ((h ^ (h >>> 15)) >>> 0) % (BUCKETS - 1); // 0 bleibt frei
  }
  const tokens = (text) => text.replace(/\d[\d.,:/]*/g, " # ").match(/[a-z]+|#|§|%|€/g) || [];

  /** Wort, Anfang, Ende und Nachbarpaar: So helfen auch unbekannte Zusammensetzungen. */
  function describe(words) {
    const out = [];
    words.forEach((word, i) => {
      out.push(hash(word));
      if (word.length > 5) out.push(hash(`^${word.slice(0, 5)}`));
      if (word.length > 6) out.push(hash(`${word.slice(-6)}$`));
      if (word.length > 9) out.push(hash(`${word.slice(-9)}$`));
      if (i) out.push(hash(`${words[i - 1]} ${word}`));
    });
    return out;
  }

  const SENTENCE_LIMIT = 60; // Wörter

  /** Eine Zeitangabe im Satz: neun Zonen rund um die Fundstelle. */
  function spanZones(sentences, index, time) {
    const { fold } = sentences[index];
    const left = tokens(fold.slice(0, time.from)).slice(-SENTENCE_LIMIT), right = tokens(fold.slice(time.to)).slice(0, SENTENCE_LIMIT);
    const before = index ? tokens(sentences[index - 1].fold).slice(-25) : [], after = index + 1 < sentences.length ? tokens(sentences[index + 1].fold).slice(0, 25) : [];
    const size = time.days <= 0 ? "x" : time.days < 8 ? "t" : time.days < 21 ? "w" : time.days < 45 ? "m" : time.days < 190 ? "q" : time.days < 400 ? "j" : "l";
    const own = [hash(`@${time.kind}`), hash(`@${time.kind}${size}`), hash(`@u${time.unit}`), hash(`@${size}`), ...describe(tokens(fold.slice(time.from, time.to)).slice(1))];
    return [describe(left.slice(-2)), describe(left.slice(-6, -2)), describe(left.slice(0, -6)), describe(right.slice(0, 2)), describe(right.slice(2, 6)), describe(right.slice(6)), describe(before), describe(after), own];
  }

  /** Ein ganzer Satz mit seinen Nachbarn. */
  function sentenceZones(sentences, index) {
    const words = tokens(sentences[index].fold).slice(0, SENTENCE_LIMIT);
    return [describe(words), describe(index ? tokens(sentences[index - 1].fold).slice(-25) : []), describe(index + 1 < sentences.length ? tokens(sentences[index + 1].fold).slice(0, 25) : [])];
  }

  /* ---------- Rechnen ---------- */

  const ROLES = ["andere", "kuendigung", "probe", "sonder", "laufzeit", "verlaengerung"];
  const ENDINGS = ["nichts", "ohne_frist", "ausgeschlossen"];
  const RENEWALS = ["nichts", "spanne", "gleich_lang", "unbefristet", "keine", "anfang_unbefristet"];

  let nets = null;
  /** Gewichte: je Block Skalierung und Bytes, siehe pruefung/angaben/export.py. */
  function load() {
    if (nets || typeof FACT_WEIGHTS === "undefined") return nets;
    const raw = Uint8Array.from(atob(FACT_WEIGHTS.data), (c) => c.charCodeAt(0));
    const bytes = new Int8Array(raw.buffer);
    nets = {};
    for (const [name, { at, shape, scale }] of Object.entries(FACT_WEIGHTS.blocks)) {
      const length = shape.reduce((a, b) => a * b, 1), values = new Float32Array(length);
      const row = length / shape[0];
      for (let i = 0; i < length; i++) values[i] = bytes[at + i] * (Array.isArray(scale) ? scale[Math.floor(i / row)] : scale);
      nets[name] = { values, shape };
    }
    return nets;
  }

  /** Mehrere Modelle mit verschiedenem Zufall beim Training, erkennbar an "@1", "@2": Ihr Mittel irrt seltener. */
  const teams = (name) => ["", "@1", "@2", "@3"].filter((team) => nets[name + team]);
  const average = (lists) => lists[0].map((_, i) => lists.reduce((sum, list) => sum + list[i], 0) / lists.length);

  function dense(name, input, team = "") {
    const { values, shape: [rows, columns] } = nets[`${name}.weight${team}`], bias = nets[`${name}.bias${team}`].values;
    const out = new Float32Array(rows);
    for (let r = 0; r < rows; r++) {
      let sum = bias[r];
      for (let c = 0; c < columns; c++) sum += values[r * columns + c] * input[c];
      out[r] = sum;
    }
    return out;
  }

  function softmax(values) {
    const top = Math.max(...values), powers = Array.from(values, (v) => Math.exp(v - top)), sum = powers.reduce((a, b) => a + b, 0);
    return powers.map((p) => p / sum);
  }

  /** Mittel und Höchstwert der Wortvektoren je Zone. */
  function pool(zones, table) {
    const { values, shape: [, width] } = nets[table];
    const out = new Float32Array(zones.length * width * 2);
    zones.forEach((zone, z) => {
      if (!zone.length) return;
      const top = new Float32Array(width).fill(-1e9);
      for (const id of zone) for (let d = 0; d < width; d++) {
        const v = values[id * width + d];
        out[z * width * 2 + d] += v / Math.sqrt(zone.length);
        if (v > top[d]) top[d] = v;
      }
      out.set(top, z * width * 2 + width);
    });
    return out;
  }
  const relu = (values) => values.map((v) => (v > 0 ? v : 0));

  /** Bewertet alle Zeitangaben und Sätze eines Vertrags. sentences: [{ fold }] */
  function judgeContract(sentences) {
    if (!load() || !nets["words.weight"]) return null;
    return sentences.map((sentence, index) => {
      const zones = sentenceZones(sentences, index), all = teams("words.weight");
      const judge = (list, first, heads) => {
        const votes = all.map((team) => { const hidden = relu(dense(first, pool(list, `words.weight${team}`), team)); return heads.map((head) => softmax(dense(head, hidden, team))); });
        return heads.map((_, k) => average(votes.map((vote) => vote[k])));
      };
      const [ending, renewal] = judge(zones, "sentence1", ["ending", "renewal"]);
      return { ending, renewal, times: timesIn(sentence.fold).map((time) => ({ ...time, role: judge(spanZones(sentences, index, time), "span1", ["role"])[0] })) };
    });
  }

  /* ---------- Rechnungen: welcher Betrag, welcher Name? ---------- */

  const BILL_BUCKETS = 4096;
  /** Merkmale eines möglichen Werts: Textzonen (als Nummern) und Zahlen zwischen etwa -1 und 2. */
  const billZones = (texts, limit = 12) => texts.map((text, i) => describe(i ? tokens(text).slice(-limit) : tokens(text).slice(0, limit)).map((id) => id % BILL_BUCKETS || 1));

  /** Bewertet alle möglichen Werte eines Dokuments gemeinsam: Die Anteile ergeben zusammen 1. name: "total" oder "sender". */
  function judgeBill(name, options) {
    if (!options.length || !load() || !nets[`${name}1.weight`]) return null;
    const zones = options.map(({ texts }) => billZones(texts));
    return average(teams("bill.weight").map((team) => softmax(options.map(({ numbers }, i) => {
      const words = pool(zones[i], `bill.weight${team}`), input = new Float32Array(words.length + numbers.length);
      input.set(words);
      input.set(numbers, words.length);
      return dense(`${name}2`, relu(dense(`${name}1`, input, team)), team)[0];
    }))));
  }

  return { billZones, judgeBill, timesIn, spanZones, sentenceZones, judgeContract, describe, tokens, hash, load, dense, relu, softmax, pool, ROLES, ENDINGS, RENEWALS, BUCKETS, nets: () => nets };
})();
