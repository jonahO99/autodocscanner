/* =====================================================================
 * TEIL 5b: SATZMODELL FÜR VERTRÄGE
 * Liest jeden Satz eines Vertrags mit seinen Nachbarn und beurteilt, welche Zeitangabe die Kündigungsfrist, die
 * Laufzeit oder die Verlängerung ist. Eigenes, kleines Modell, nur mit erfundenen Verträgen trainiert. Damit es auch
 * Umschreibungen versteht, kennt es zu rund 400.000 deutschen Wörtern die Bedeutung aus einer freien Wortliste
 * (siehe lizenzen/Sprachmodell-Quellen.txt). Gewichte und Wortliste liegen in sprache.json und werden erst bei Bedarf geladen.
 * ===================================================================== */
const SentenceModel = (() => {
  "use strict";
  const LIMITS = [28, 70, 28]; // Wörter: Satz davor, Satz, Satz danach
  const encoder = new TextEncoder();
  let store = null, loading = null;

  /** Lädt die Datei einmal. Ohne sie arbeitet die App mit den Regeln allein weiter. */
  function load(get) {
    if (store) return Promise.resolve(true);
    loading = loading || get().then((file) => { use(file); return true; }).catch(() => { loading = null; return false; });
    return loading;
  }

  function use(file) {
    const raw = atob(file.daten), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const block = (name) => {
      const [at, shape, type] = file.plan[name], length = shape.reduce((a, b) => a * b, 1);
      if (type === "f") return new Float32Array(bytes.buffer, at, length);
      if (type === "u") return new Uint32Array(bytes.buffer, at, length);
      if (type === "h") return new Uint16Array(bytes.buffer, at, length);
      return { small: new Int8Array(bytes.buffer, at, length), scale: block(`${name}~`), width: length / shape[0] };
    };
    const full = (name) => {
      const b = block(name);
      if (!b.small) return b;
      const out = new Float32Array(b.small.length);
      for (let i = 0; i < out.length; i++) out[i] = b.small[i] * b.scale[Math.floor(i / b.width)];
      return out;
    };
    const models = [];
    for (let m = 0; m < file.modelle; m++) {
      const net = { E: file.plan[`${m}.E`] ? block(`${m}.E`) : models[0].E, H: block(`${m}.H.weight`) };
      for (const name of Object.keys(file.plan)) if (name.startsWith(`${m}.`) && !name.endsWith("~") && !/^\d\.(?:E|H\.weight)$/.test(name)) net[name.slice(2)] = full(name);
      net.width = net.E.width;
      net.layers = Object.keys(net).filter((name) => /^L\.layers\.\d+\.linear1\.weight$/.test(name)).length;
      models.push(net);
    }
    store = { words: block("woerter"), rows: block("zeilen"), models, known: new Map(), verdicts: new Map() };
  }

  /* ---------- Wörter ---------- */

  function hash(text) {
    let h = 2166136261;
    for (const byte of encoder.encode(text)) h = Math.imul(h ^ byte, 16777619);
    return h >>> 0;
  }
  function rowOf(text) {
    const wanted = hash(text), { words, rows } = store;
    let low = 0, high = words.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (words[middle] === wanted) return rows[middle];
      if (words[middle] < wanted) low = middle + 1; else high = middle - 1;
    }
    return 0;
  }
  const FOLD = { ä: "a", ö: "o", ü: "u", ß: "s", é: "e", è: "e" };
  const capital = (text) => text[0].toUpperCase() + text.slice(1);
  /** Bedeutung (Zeile der Wortliste) und Schreibweise eines Worts. Bei Zusammensetzungen zählt der hintere Teil. */
  function lookUp(word) {
    let entry = store.known.get(word);
    if (entry) return entry;
    const small = word.toLowerCase();
    let row = rowOf(word) || rowOf(small) || rowOf(capital(small));
    if (/^\d/.test(word)) row = 0;
    else for (let i = 1; !row && i < Math.max(1, small.length - 3); i++) row = rowOf(small.slice(i)) || rowOf(capital(small.slice(i)));
    const plain = /^\d/.test(word) ? "#" : small.replace(/[äöüßéè]/g, (c) => FOLD[c]);
    const spelling = [plain, `^${plain.slice(0, 4)}`, `${plain.slice(-4)}$`, `${plain.slice(-7)}$`].map((t) => { const h = hash(t); return 1 + ((h ^ (h >>> 15)) >>> 0) % 8191; });
    entry = { row, spelling };
    store.known.set(word, entry);
    return entry;
  }

  /* ---------- Rechnen ---------- */

  /** out = in * weight + bias, zeilenweise für count Wörter */
  function dense(input, count, weight, bias, width, height) {
    const out = new Float32Array(count * height);
    for (let t = 0; t < count; t++) {
      const base = t * width;
      for (let r = 0; r < height; r++) {
        const row = r * width;
        let a = 0, b = 0, c = 0, d = 0;
        for (let i = 0; i < width; i += 4) {
          a += weight[row + i] * input[base + i]; b += weight[row + i + 1] * input[base + i + 1];
          c += weight[row + i + 2] * input[base + i + 2]; d += weight[row + i + 3] * input[base + i + 3];
        }
        out[t * height + r] = a + b + c + d + bias[r];
      }
    }
    return out;
  }
  function norm(values, count, width, weight, bias) {
    const out = new Float32Array(count * width);
    for (let t = 0; t < count; t++) {
      const base = t * width;
      let mean = 0, spread = 0;
      for (let i = 0; i < width; i++) mean += values[base + i];
      mean /= width;
      for (let i = 0; i < width; i++) spread += (values[base + i] - mean) ** 2;
      const factor = 1 / Math.sqrt(spread / width + 1e-5);
      for (let i = 0; i < width; i++) out[base + i] = (values[base + i] - mean) * factor * weight[i] + bias[i];
    }
    return out;
  }
  // GELU als Tabelle, weil die Fehlerfunktion in der Sprache fehlt.
  const BEND = (() => {
    const table = new Float32Array(4097);
    let area = 0, last = Math.exp(-32);
    const steps = 4096 * 8;
    const cumulative = new Float32Array(4097);
    for (let i = 1; i <= steps; i++) {
      const x = -8 + (16 * i) / steps, now = Math.exp((-x * x) / 2);
      area += ((now + last) / 2) * (16 / steps); last = now;
      if (i % 8 === 0) cumulative[i / 8] = area / Math.sqrt(2 * Math.PI);
    }
    for (let i = 0; i <= 4096; i++) table[i] = cumulative[i];
    return table;
  })();
  function bend(values) {
    for (let i = 0; i < values.length; i++) {
      const x = values[i];
      if (x <= -7.99) values[i] = 0;
      else if (x < 7.99) { const at = (x + 8) * 256, k = Math.floor(at); values[i] = x * (BEND[k] + (BEND[k + 1] - BEND[k]) * (at - k)); }
    }
    return values;
  }
  function softmax(values) {
    const top = Math.max(...values), powers = Array.from(values, (v) => Math.exp(v - top)), sum = powers.reduce((a, b) => a + b, 0);
    return powers.map((p) => p / sum);
  }

  const HEADS = 4;
  function attend(net, layer, x, count) {
    const d = net.width, part = d / HEADS, name = `L.layers.${layer}.self_attn`;
    const q = dense(x, count, net[`${name}.in_proj_weight`], net[`${name}.in_proj_bias`], d, d * 3);
    const mixed = new Float32Array(count * d), scores = new Float32Array(count), scale = 1 / Math.sqrt(part);
    for (let head = 0; head < HEADS; head++) for (let t = 0; t < count; t++) {
      const mine = t * d * 3 + head * part;
      let top = -1e9;
      for (let u = 0; u < count; u++) {
        const other = u * d * 3 + d + head * part;
        let sum = 0;
        for (let i = 0; i < part; i++) sum += q[mine + i] * q[other + i];
        scores[u] = sum * scale;
        if (scores[u] > top) top = scores[u];
      }
      let total = 0;
      for (let u = 0; u < count; u++) total += scores[u] = Math.exp(scores[u] - top);
      const to = t * d + head * part;
      for (let u = 0; u < count; u++) {
        const share = scores[u] / total;
        if (share < 1e-4) continue;
        const from = u * d * 3 + 2 * d + head * part;
        for (let i = 0; i < part; i++) mixed[to + i] += share * q[from + i];
      }
    }
    return dense(mixed, count, net[`${name}.out_proj.weight`], net[`${name}.out_proj.bias`], d, d);
  }

  /** Ein Satz: list = [{ row, spelling, part, mark }], from/to = Wörter des Satzes selbst, spans = Wörter je Zeitangabe */
  function judge(net, list, from, to, spans) {
    const d = net.width, count = list.length;
    let x = new Float32Array(count * d);
    list.forEach(({ row, spelling, part, mark }, t) => {
      const base = t * d, meaning = net.E.small, share = net.E.scale[row];
      for (let i = 0; i < d; i++) x[base + i] = meaning[row * d + i] * share + net["pr.bias"][i] + net["seg.weight"][part * d + i] + net["mark.weight"][mark * d + i] + net["pos.weight"][t * d + i];
      for (const id of spelling) { const s = net.H.scale[id], at = id * d; for (let i = 0; i < d; i++) x[base + i] += net.H.small[at + i] * s; }
    });
    x = norm(x, count, d, net["n0.weight"], net["n0.bias"]);
    for (let l = 0; l < net.layers; l++) {
      const name = `L.layers.${l}`;
      const a = attend(net, l, norm(x, count, d, net[`${name}.norm1.weight`], net[`${name}.norm1.bias`]), count);
      for (let i = 0; i < x.length; i++) x[i] += a[i];
      const wide = net[`${name}.linear1.bias`].length;
      const f = dense(bend(dense(norm(x, count, d, net[`${name}.norm2.weight`], net[`${name}.norm2.bias`]), count, net[`${name}.linear1.weight`], net[`${name}.linear1.bias`], d, wide)), count, net[`${name}.linear2.weight`], net[`${name}.linear2.bias`], wide, d);
      for (let i = 0; i < x.length; i++) x[i] += f[i];
    }
    x = norm(x, count, d, net["n1.weight"], net["n1.bias"]);
    const whole = new Float32Array(d * 2).fill(-1e4, d);
    for (let t = from; t < to; t++) for (let i = 0; i < d; i++) { const v = x[t * d + i]; whole[i] += v / Math.max(1, to - from); if (v > whole[d + i]) whole[d + i] = v; }
    const head = (input, first, last) => { const h = bend(dense(input, 1, net[`k.${first}.weight`], net[`k.${first}.bias`], d * 2, net[`k.${first}.bias`].length)); return softmax(dense(h, 1, net[`k.${last}.weight`], net[`k.${last}.bias`], h.length, net[`k.${last}.bias`].length)); };
    const roles = spans.map((words) => {
      const input = new Float32Array(d * 2);
      for (const t of words) for (let i = 0; i < d; i++) input[i] += x[t * d + i] / words.length;
      input.set(whole.subarray(0, d), d);
      return head(input, "a", "r");
    });
    return { ending: head(whole, "b", "e"), renewal: head(whole, "b", "v"), roles };
  }

  const WORD = /\p{L}+|\d+(?:[.,:/]\d+)*|[^\p{L}\p{N}_\s]/gu;
  const wordsIn = (text) => Array.from(text.matchAll(WORD), (m) => ({ text: m[0], from: m.index, to: m.index + m[0].length }));
  // Nur Sätze, in denen es um Zeit, Bindung oder Ende gehen kann, werden wirklich gerechnet.
  const NEUTRAL = { ending: [1, 0, 0], renewal: [1, 0, 0, 0, 0, 0] };
  const average = (lists) => lists[0].map((_, i) => lists.reduce((sum, list) => sum + list[i], 0) / lists.length);

  /** Bewertet alle Sätze: [{ ending, renewal, times: [{ ...time, role }] }]. sentences: [{ text, fold }] */
  function judgeContract(sentences, timesIn, worth = () => true) {
    if (!store) return null;
    const split = new Map(), wordsOf = (i) => { if (!split.has(i)) split.set(i, wordsIn(sentences[i].text)); return split.get(i); };
    return sentences.map((sentence, index) => {
      const times = timesIn(sentence.fold);
      if (!times.length && !worth(sentence.fold)) return { ...NEUTRAL, times: [] };
      const before = index ? wordsOf(index - 1).slice(-LIMITS[0]) : [], own = wordsOf(index).slice(0, LIMITS[1]), after = index + 1 < sentences.length ? wordsOf(index + 1).slice(0, LIMITS[2]) : [];
      const spans = times.map((time) => own.map((w, i) => (w.from < time.to && w.to > time.from ? before.length + i : -1)).filter((i) => i >= 0));
      const marked = new Set(spans.flat());
      const list = [[before, 1], [own, 2], [after, 3]].flatMap(([words, part]) => words.map((w) => ({ w: w.text, part }))).map(({ w, part }, t) => ({ ...lookUp(w), part, mark: marked.has(t) ? 1 : 0 }));
      const real = spans.filter((s) => s.length);
      const key = `${times.map((t) => `${t.from}-${t.to}`)}|${[before, own, after].map((p) => p.map((w) => w.text).join(" ")).join("|")}`;
      let verdict = store.verdicts.get(key);
      if (!verdict) {
        const votes = store.models.map((net) => judge(net, list, before.length, before.length + own.length, real));
        verdict = { ending: average(votes.map((v) => v.ending)), renewal: average(votes.map((v) => v.renewal)), roles: real.map((_, k) => average(votes.map((v) => v.roles[k]))) };
        if (store.verdicts.size > 600) store.verdicts.clear();
        store.verdicts.set(key, verdict);
      }
      let k = 0;
      return { ending: verdict.ending, renewal: verdict.renewal, times: times.map((time, i) => ({ ...time, role: spans[i].length ? verdict.roles[k++] : [1, 0, 0, 0, 0, 0] })) };
    });
  }

  return { load, use, judgeContract, ready: () => Boolean(store) };
})();
