/* =====================================================================
 * TEIL 1: BILDVERARBEITUNG
 * Diese Funktion enthält die komplette Computer Vision. Sie hat keine
 * Abhängigkeiten nach außen, weil ihr Quelltext zusätzlich in einem
 * Web Worker läuft. So bleibt die Oberfläche beim Rechnen bedienbar.
 *
 * Koordinaten: Eckpunkte sind immer normiert (0 bis 1) und in der
 * Reihenfolge oben links, oben rechts, unten rechts, unten links.
 * ===================================================================== */
function createVisionCore() {
  "use strict";

  const A4_RATIO = Math.SQRT2;
  const DETECTION_SIZE = 640;
  const RIVAL_LIMIT = 0.45, GAP_LIMIT = 0.08;
  const CONFIDENCE_WEIGHTS = [1.565, 1.254, 1.143, 0.172, 9.446, -0.842, 2.408, 0.0, 0.19, 0.329, 0.15, -24.303, 0.562, 0.623, 1.785, 14.469];
  // Zweite, vorsichtigere Einstellung: nur für die Anzeige "Fertig" oder "Prüfen", nicht dafür, ob geschnitten wird.
  const DISPLAY_WEIGHTS = [-0.75, 2.244, -0.852, 3.44, 11.545, -0.082, 4.067, 0.0, -0.57, 1.519, -0.277, -18.302, 2.743, 0.514, -11.149, 7.207];
  const JUDGE_WEIGHTS = [4.188, -0.596, 1.533, 18.979, -1.509, 2.329, 1.062, 0.302, 1.064, 0.149, -0.255, 4.337, -0.538, -4.923, -10.848, 1.004, -0.031, -1.173, 0.292, -0.404, -1.117, -2.144, 3.371, 7.543, -0.655, -0.238];

  /* ---------- 1.1 Grundbausteine ---------- */

  function clamp(value, low, high) {
    return value < low ? low : value > high ? high : value;
  }

  function median(values) {
    if (values.length === 0) return 0;
    const sorted = Float64Array.from(values).sort();
    return sorted[sorted.length >> 1];
  }

  /** Verkleinert ein RGBA-Bild durch Flächenmittelung (ohne Treppeneffekte). */
  function downscale(source, width, height, maxSide) {
    const scale = Math.min(1, maxSide / Math.max(width, height));
    const outWidth = Math.max(1, Math.round(width * scale));
    const outHeight = Math.max(1, Math.round(height * scale));
    const sums = new Float32Array(outWidth * outHeight * 3);
    const counts = new Uint32Array(outWidth * outHeight);
    const columnOf = new Int32Array(width);
    for (let x = 0; x < width; x++) {
      columnOf[x] = Math.min(outWidth - 1, Math.floor((x * outWidth) / width));
    }
    for (let y = 0; y < height; y++) {
      const row = Math.min(outHeight - 1, Math.floor((y * outHeight) / height)) * outWidth;
      let s = y * width * 4;
      for (let x = 0; x < width; x++, s += 4) {
        const cell = row + columnOf[x];
        const t = cell * 3;
        sums[t] += source[s];
        sums[t + 1] += source[s + 1];
        sums[t + 2] += source[s + 2];
        counts[cell]++;
      }
    }
    for (let i = 0; i < counts.length; i++) {
      const n = counts[i] || 1;
      sums[i * 3] /= n;
      sums[i * 3 + 1] /= n;
      sums[i * 3 + 2] /= n;
    }
    return { rgb: sums, width: outWidth, height: outHeight };
  }

  /** Graustufen nach Rec. 601. */
  function toLuma(rgb, count) {
    const out = new Float32Array(count);
    for (let i = 0, p = 0; i < count; i++, p += 3) {
      out[i] = 0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2];
    }
    return out;
  }

  /** Dunkelster Farbkanal: Weißes Papier bleibt hell, farbige Tische werden dunkel. */
  function toMinimumChannel(rgb, count) {
    const out = new Float32Array(count);
    for (let i = 0, p = 0; i < count; i++, p += 3) {
      out[i] = Math.min(rgb[p], rgb[p + 1], rgb[p + 2]);
    }
    return out;
  }

  /** Separierbarer Gaußscher Weichzeichner. */
  function gaussianBlur(source, width, height, sigma) {
    const radius = Math.max(1, Math.ceil(sigma * 2.5));
    const kernel = new Float32Array(radius * 2 + 1);
    let total = 0;
    for (let i = -radius; i <= radius; i++) {
      kernel[i + radius] = Math.exp(-(i * i) / (2 * sigma * sigma));
      total += kernel[i + radius];
    }
    for (let i = 0; i < kernel.length; i++) kernel[i] /= total;

    const temp = new Float32Array(source.length);
    const out = new Float32Array(source.length);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let sum = 0;
        for (let k = -radius; k <= radius; k++) {
          sum += source[row + clamp(x + k, 0, width - 1)] * kernel[k + radius];
        }
        temp[row + x] = sum;
      }
    }
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let k = -radius; k <= radius; k++) {
        const sourceRow = clamp(y + k, 0, height - 1) * width;
        const weight = kernel[k + radius];
        for (let x = 0; x < width; x++) out[row + x] += temp[sourceRow + x] * weight;
      }
    }
    return out;
  }

  /** Gleitendes Maximum (sign = 1) oder Minimum (sign = -1) in beide Richtungen. */
  function slidingExtreme(source, width, height, radius, sign) {
    const temp = new Float32Array(source.length);
    const out = new Float32Array(source.length);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        let best = -Infinity;
        const end = Math.min(width - 1, x + radius);
        for (let k = Math.max(0, x - radius); k <= end; k++) {
          const v = source[row + k] * sign;
          if (v > best) best = v;
        }
        temp[row + x] = best;
      }
    }
    for (let y = 0; y < height; y++) {
      const row = y * width;
      out.fill(-Infinity, row, row + width);
      const end = Math.min(height - 1, y + radius);
      for (let k = Math.max(0, y - radius); k <= end; k++) {
        const sourceRow = k * width;
        for (let x = 0; x < width; x++) {
          if (temp[sourceRow + x] > out[row + x]) out[row + x] = temp[sourceRow + x];
        }
      }
      for (let x = 0; x < width; x++) out[row + x] *= sign;
    }
    return out;
  }

  /** Morphologisches Schließen: löscht dünne dunkle Schrift, erhält Blattkanten. */
  function closeDarkDetails(source, width, height, radius) {
    const dilated = slidingExtreme(source, width, height, radius, 1);
    return slidingExtreme(dilated, width, height, radius, -1);
  }

  /* ---------- 1.2 Canny-Kantenerkennung auf Sobel-Basis ---------- */

  function cannyEdges(gray, width, height, minimumLength, sensitivity) {
    const count = width * height;
    const gx = new Float32Array(count);
    const gy = new Float32Array(count);
    const magnitude = new Float32Array(count);

    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        const nw = gray[i - width - 1], n = gray[i - width], ne = gray[i - width + 1];
        const w = gray[i - 1], e = gray[i + 1];
        const sw = gray[i + width - 1], s = gray[i + width], se = gray[i + width + 1];
        const dx = (ne + 2 * e + se - nw - 2 * w - sw) / 8;
        const dy = (sw + 2 * s + se - nw - 2 * n - ne) / 8;
        gx[i] = dx;
        gy[i] = dy;
        magnitude[i] = Math.sqrt(dx * dx + dy * dy);
      }
    }

    // Nicht-Maximum-Unterdrückung: Kanten auf einen Pixel Breite ausdünnen.
    const thin = new Float32Array(count);
    const histogram = new Uint32Array(512);
    let ridgeCount = 0;
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        const m = magnitude[i];
        if (m < 0.8) continue;
        const ax = Math.abs(gx[i]);
        const ay = Math.abs(gy[i]);
        let offset;
        if (ay <= ax * 0.4142) offset = 1;
        else if (ax <= ay * 0.4142) offset = width;
        else offset = gx[i] * gy[i] > 0 ? width + 1 : width - 1;
        if (m >= magnitude[i - offset] && m > magnitude[i + offset]) {
          thin[i] = m;
          histogram[Math.min(511, Math.floor(m * 4))]++;
          ridgeCount++;
        }
      }
    }

    // Schwellen passen sich dem Bildkontrast an.
    let seen = 0;
    let bin = 0;
    while (bin < 511 && seen < ridgeCount * 0.8) seen += histogram[bin++];
    const high = clamp(bin / 4, sensitivity, sensitivity * 2.5);
    const low = high * 0.45;

    // Hysterese: schwache Kanten zählen nur in Verbindung mit starken.
    const edges = new Uint8Array(count);
    const stack = new Int32Array(count);
    let top = 0;
    for (let i = 0; i < count; i++) {
      if (thin[i] >= high && !edges[i]) {
        edges[i] = 1;
        let end = 0;
        stack[end++] = i;
        for (top = 0; top < end; top++) {
          const p = stack[top];
          for (let dy = -width; dy <= width; dy += width) {
            for (let dx = -1; dx <= 1; dx++) {
              const q = p + dy + dx;
              if (q >= 0 && q < count && !edges[q] && thin[q] >= low) {
                edges[q] = 1;
                stack[end++] = q;
              }
            }
          }
        }
        // Kurze Stücke sind Buchstaben, Maserung oder Rauschen, keine Blattkanten.
        if (end < minimumLength) {
          for (let k = 0; k < end; k++) {
            edges[stack[k]] = 0;
            thin[stack[k]] = 0;
          }
        }
      }
    }
    return { edges, gx, gy, magnitude };
  }

  /* ---------- 1.3 Geraden finden (Hough-Transformation) ---------- */

  function findLines(canny, width, height, maxLines) {
    const { edges, gx, gy, magnitude } = canny;
    const angles = 180;
    const diagonal = Math.ceil(Math.hypot(width, height));
    const rhoCount = diagonal * 2 + 3;
    const votes = new Float32Array(angles * rhoCount);
    const cosine = new Float32Array(angles);
    const sine = new Float32Array(angles);
    for (let a = 0; a < angles; a++) {
      cosine[a] = Math.cos((a * Math.PI) / angles);
      sine[a] = Math.sin((a * Math.PI) / angles);
    }

    const points = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (!edges[i]) continue;
        points.push(i);
        // Jeder Kantenpunkt stimmt nur für Geraden quer zu seinem Gradienten.
        const direction = Math.round((Math.atan2(gy[i], gx[i]) * angles) / Math.PI);
        for (let d = -4; d <= 4; d++) {
          const a = (((direction + d) % angles) + angles) % angles;
          const rho = Math.round(x * cosine[a] + y * sine[a]) + diagonal + 1;
          const base = a * rhoCount + rho;
          votes[base] += 1;
          votes[base - 1] += 0.5;
          votes[base + 1] += 0.5;
        }
      }
    }

    const lines = [];
    const minimumVotes = Math.min(width, height) * 0.13;
    while (lines.length < maxLines) {
      let best = 0;
      let bestIndex = -1;
      for (let i = 0; i < votes.length; i++) {
        if (votes[i] > best) {
          best = votes[i];
          bestIndex = i;
        }
      }
      if (best < minimumVotes) break;
      const angle = Math.floor(bestIndex / rhoCount);
      const rho = (bestIndex % rhoCount) - diagonal - 1;

      // Umgebung des Maximums löschen, damit jede Gerade nur einmal vorkommt.
      for (let d = -7; d <= 7; d++) {
        let a = angle + d;
        let r = rho;
        if (a < 0) { a += angles; r = -r; }
        else if (a >= angles) { a -= angles; r = -r; }
        const reach = 5 + Math.abs(d);
        for (let k = -reach; k <= reach; k++) {
          const c = r + k + diagonal + 1;
          if (c >= 0 && c < rhoCount) votes[a * rhoCount + c] = 0;
        }
      }
      // Geraden direkt am Bildrand sind Randeffekte und keine Blattkanten.
      const alongX = Math.abs(sine[angle]) > 0.998, alongY = Math.abs(cosine[angle]) > 0.998;
      const distance = Math.abs(rho);
      if (alongX && (distance < 5 || distance > height - 6)) continue;
      if (alongY && (distance < 5 || distance > width - 6)) continue;
      lines.push({ nx: cosine[angle], ny: sine[angle], rho, border: false });
    }

    // Jede Gerade per Ausgleichsrechnung auf die echten Kantenpunkte legen.
    for (const line of lines) {
      for (let round = 0; round < 2; round++) {
        const tolerance = round === 0 ? 3.5 : 2;
        let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
        for (let k = 0; k < points.length; k++) {
          const i = points[k];
          const y = (i / width) | 0;
          const x = i - y * width;
          if (Math.abs(x * line.nx + y * line.ny - line.rho) > tolerance) continue;
          if (Math.abs(gx[i] * line.nx + gy[i] * line.ny) < 0.94 * magnitude[i]) continue;
          n++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
        }
        if (n < 12) break;
        const mx = sx / n, my = sy / n;
        const cxx = sxx / n - mx * mx, cyy = syy / n - my * my, cxy = sxy / n - mx * my;
        const along = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
        let nx = -Math.sin(along), ny = Math.cos(along);
        if (nx * line.nx + ny * line.ny < 0) { nx = -nx; ny = -ny; }
        if (nx * line.nx + ny * line.ny < 0.985) break;
        line.nx = nx; line.ny = ny; line.rho = mx * nx + my * ny;
      }
    }
    return lines;
  }

  /** Zählt entlang einer Geraden vor, wo in mindestens einem Kantenbild eine passende Kante liegt. */
  function measureSupport(line, cannyMaps, width, height) {
    const reach = Math.ceil(Math.hypot(width, height));
    const positive = new Uint16Array(reach * 2 + 2);
    const negative = new Uint16Array(reach * 2 + 2);
    const dx = -line.ny, dy = line.nx;
    const ox = line.nx * line.rho, oy = line.ny * line.rho;
    for (let k = 0; k <= reach * 2; k++) {
      const t = k - reach;
      const cx = ox + dx * t, cy = oy + dy * t;
      let plus = 0, minus = 0;
      if (cx > -3 && cy > -3 && cx < width + 3 && cy < height + 3) {
        for (let d = -2; d <= 2; d++) {
          const x = Math.round(cx + line.nx * d);
          const y = Math.round(cy + line.ny * d);
          if (x < 1 || y < 1 || x >= width - 1 || y >= height - 1) continue;
          const i = y * width + x;
          for (let m = 0; m < cannyMaps.length; m++) {
            const { edges, gx, gy, magnitude } = cannyMaps[m];
            if (!edges[i]) continue;
            const projection = gx[i] * line.nx + gy[i] * line.ny;
            if (projection > 0.94 * magnitude[i]) plus = 1;
            else if (projection < -0.94 * magnitude[i]) minus = 1;
          }
        }
      }
      positive[k + 1] = positive[k] + plus;
      negative[k + 1] = negative[k] + minus;
    }
    line.positive = positive;
    line.negative = negative;
    line.reach = reach;
  }

  /** Fasst Geraden aus mehreren Kantenbildern zusammen und entfernt Doppelte. */
  function mergeLines(groups, width, height) {
    const merged = [];
    const cx = width / 2, cy = height / 2;
    for (const group of groups) {
      for (const line of group) {
        const duplicate = merged.some((other) => {
          const cosine = line.nx * other.nx + line.ny * other.ny;
          if (Math.abs(cosine) < 0.9996) return false;
          const a = cx * line.nx + cy * line.ny - line.rho;
          const b = cx * other.nx + cy * other.ny - other.rho;
          return Math.abs(a - (cosine > 0 ? b : -b)) < 2.5;
        });
        if (!duplicate) merged.push(line);
      }
    }
    return merged;
  }

  /** Anteil einer Seite (Punkt p bis q), der durch Kantenpunkte belegt ist. */
  function sideSupport(line, p, q) {
    if (line.border) return 0.4;
    const t1 = p.x * -line.ny + p.y * line.nx;
    const t2 = q.x * -line.ny + q.y * line.nx;
    const from = clamp(Math.round(Math.min(t1, t2)) + line.reach, 0, line.reach * 2);
    const to = clamp(Math.round(Math.max(t1, t2)) + line.reach, 0, line.reach * 2);
    if (to - from < 8) return 0;
    const plus = line.positive[to] - line.positive[from];
    const minus = line.negative[to] - line.negative[from];
    return Math.min(1, Math.max(plus, minus) / (to - from));
  }

  /* ---------- 1.4 Größtes plausibles Viereck suchen ---------- */

  /** Kantenpunkte als flache Liste: x, y und normierte Richtung. */
  function listEdges(canny, width, height, limit) {
    const list = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (!canny.edges[i]) continue;
        const m = canny.magnitude[i] || 1;
        list.push(x, y, canny.gx[i] / m, canny.gy[i] / m);
      }
    }
    const step = Math.max(1, Math.ceil(list.length / 4 / limit));
    if (step === 1) return Float32Array.from(list);
    const thinned = [];
    for (let k = 0; k < list.length; k += 4 * step) thinned.push(list[k], list[k + 1], list[k + 2], list[k + 3]);
    return Float32Array.from(thinned);
  }

  function polygonArea(points) {
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      sum += a.x * b.y - b.x * a.y;
    }
    return sum / 2;
  }

  /** Kleinster Betrag von sin(Innenwinkel); 0 bei nicht konvexen Vierecken. */
  function cornerQuality(points) {
    let direction = 0;
    let worst = 1;
    for (let i = 0; i < 4; i++) {
      const a = points[(i + 3) % 4], b = points[i], c = points[(i + 1) % 4];
      const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
      const lengths = Math.hypot(ux, uy) * Math.hypot(vx, vy);
      if (lengths < 1e-9) return 0;
      const s = (ux * vy - uy * vx) / lengths;
      const sign = s > 0 ? 1 : -1;
      if (direction === 0) direction = sign;
      else if (direction !== sign) return 0;
      worst = Math.min(worst, Math.abs(s));
    }
    return worst;
  }

  /** Bringt vier Punkte in die Reihenfolge oben links, oben rechts, unten rechts, unten links. */
  function orderCorners(points) {
    const cx = (points[0].x + points[1].x + points[2].x + points[3].x) / 4;
    const cy = (points[0].y + points[1].y + points[2].y + points[3].y) / 4;
    const sorted = points.slice().sort(
      (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
    );
    let best = 0;
    let bestScore = -Infinity;
    for (let s = 0; s < 4; s++) {
      const tl = sorted[s], tr = sorted[(s + 1) % 4], br = sorted[(s + 2) % 4], bl = sorted[(s + 3) % 4];
      const topLength = Math.hypot(tr.x - tl.x, tr.y - tl.y) || 1;
      const bottomLength = Math.hypot(br.x - bl.x, br.y - bl.y) || 1;
      const score = (tr.x - tl.x) / topLength + (br.x - bl.x) / bottomLength;
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return [0, 1, 2, 3].map((k) => {
      const p = sorted[(best + k) % 4];
      return { x: p.x, y: p.y };
    });
  }

  function intersect(a, b) {
    const determinant = a.nx * b.ny - a.ny * b.nx;
    if (Math.abs(determinant) < 0.35) return null;
    return {
      x: (a.rho * b.ny - b.rho * a.ny) / determinant,
      y: (a.nx * b.rho - b.nx * a.rho) / determinant
    };
  }

  function searchQuads(lines, width, height) {
    const count = lines.length;
    const crossings = new Array(count * count).fill(null);
    const marginX = width * 0.06, marginY = height * 0.06;
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const p = intersect(lines[i], lines[j]);
        if (!p) continue;
        if (p.x < -marginX || p.y < -marginY || p.x > width + marginX || p.y > height + marginY) continue;
        crossings[i * count + j] = p;
        crossings[j * count + i] = p;
      }
    }

    const pairs = [];
    const shortest = Math.min(width, height);
    for (let i = 0; i < count; i++) {
      for (let j = i + 1; j < count; j++) {
        const cosine = lines[i].nx * lines[j].nx + lines[i].ny * lines[j].ny;
        if (Math.abs(cosine) < 0.8) continue;
        // Zu dicht beieinander liegende Geraden können kein Blatt begrenzen.
        const a = (width * lines[i].nx + height * lines[i].ny) / 2 - lines[i].rho;
        const b = (width * lines[j].nx + height * lines[j].ny) / 2 - lines[j].rho;
        if (Math.abs(a - (cosine > 0 ? b : -b)) < shortest * 0.16) continue;
        pairs.push([i, j]);
      }
    }

    const imageArea = width * height;
    const found = [];
    for (let m = 0; m < pairs.length; m++) {
      const [a1, a2] = pairs[m];
      for (let n = m + 1; n < pairs.length; n++) {
        const [b1, b2] = pairs[n];
        const p0 = crossings[a1 * count + b1];
        const p1 = crossings[a1 * count + b2];
        const p2 = crossings[a2 * count + b2];
        const p3 = crossings[a2 * count + b1];
        if (!p0 || !p1 || !p2 || !p3) continue;
        const quad = [p0, p1, p2, p3];
        const area = Math.abs(polygonArea(quad)) / imageArea;
        if (area < 0.07) continue;
        const shape = cornerQuality(quad);
        if (shape < 0.6) continue;
        const borders = (lines[a1].border ? 1 : 0) + (lines[a2].border ? 1 : 0) +
          (lines[b1].border ? 1 : 0) + (lines[b2].border ? 1 : 0);
        if (borders > 2) continue;
        const s0 = sideSupport(lines[a1], p0, p1);
        const s1 = sideSupport(lines[b2], p1, p2);
        const s2 = sideSupport(lines[a2], p2, p3);
        const s3 = sideSupport(lines[b1], p3, p0);
        const weakest = Math.min(s0, s1, s2, s3);
        if (weakest < 0.18) continue;
        const mean = (s0 + s1 + s2 + s3) / 4;
        const score = 9 * mean + 8 * weakest + 1.2 * Math.log(area) + 6.5 * shape - borders;
        found.push({ quad, score, area, shape, borders, mean, weakest, lines: [lines[a1], lines[b2], lines[a2], lines[b1]] });
      }
    }
    found.sort((a, b) => b.score - a.score);
    // Fast deckungsgleiche Vierecke zusammenfassen, damit echte Alternativen Platz haben.
    const selected = [];
    const near = Math.max(width, height) * 0.011;
    for (const candidate of found) {
      const corners = orderCorners(candidate.quad);
      const duplicate = selected.some((other) => corners.every((p, i) =>
        Math.abs(p.x - other.corners[i].x) < near && Math.abs(p.y - other.corners[i].y) < near));
      if (duplicate) continue;
      candidate.corners = corners;
      selected.push(candidate);
      if (selected.length >= 400) break;
    }
    return selected;
  }

  /**
   * Beschreibt einen Kandidaten durch messbare Merkmale (meist 0 bis 1).
   * scene enthält das verkleinerte Foto, Farbton, Schrift und Kanten.
   */
  function describeCandidate(candidate, scene) {
    const { rgb, luma, ink, width, height, textEdges, sheetEdges } = scene;
    const corners = candidate.corners;
    const offset = 5;
    const insideColors = [];
    const hueSteps = [];
    let stepSum = 0, stepWeakest = 1;
    let contrastSum = 0, contrastWeakest = 1, brighter = 0, measured = 0, inkOnSide = 0;

    const strip = (px, py, dx, dy) => {
      let sum = 0, n = 0;
      for (let d = 4; d <= 12; d += 2) {
        const x = Math.round(px + dx * d), y = Math.round(py + dy * d);
        if (x < 0 || y < 0 || x >= width || y >= height) break;
        sum += luma[y * width + x];
        n++;
      }
      return n ? sum / n : 0;
    };

    /* Seiten: Farbsprung nach außen, Schrift direkt auf der Kante */
    for (let side = 0; side < 4; side++) {
      const a = corners[side], b = corners[(side + 1) % 4];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const ix = -(b.y - a.y) / length, iy = (b.x - a.x) / length;
      const inside = [[], [], []], outside = [[], [], []];
      const differences = [], signed = [], fineSteps = [];
      let inkHits = 0, inkSamples = 0;
      const steps = 40;
      for (let k = 1; k < steps; k++) {
        const t = k / steps;
        const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t;
        const xi = Math.round(px + ix * offset), yi = Math.round(py + iy * offset);
        const xo = Math.round(px - ix * offset), yo = Math.round(py - iy * offset);
        if (xi < 0 || yi < 0 || xi >= width || yi >= height) continue;
        const p = (yi * width + xi) * 3;
        inkSamples++;
        if (ink[yi * width + xi]) inkHits++;
        for (let c = 0; c < 3; c++) inside[c].push(rgb[p + c]);
        if (xo < 0 || yo < 0 || xo >= width || yo >= height) continue;
        const q = (yo * width + xo) * 3;
        for (let c = 0; c < 3; c++) outside[c].push(rgb[q + c]);
        const dr = rgb[p] - rgb[q], dg = rgb[p + 1] - rgb[q + 1], db = rgb[p + 2] - rgb[q + 2];
        differences.push((Math.abs(dr) + Math.abs(dg) + Math.abs(db)) / 3);
        signed.push((dr + dg + db) / 3);
        // Breiter gemittelter Vergleich: findet auch Papier auf Papier und kariertes Papier.
        fineSteps.push(strip(px, py, ix, iy) - strip(px, py, -ix, -iy));
      }
      if (inkSamples > 4) inkOnSide = Math.max(inkOnSide, inkHits / inkSamples);
      if (inside[0].length > 4) insideColors.push(inside.map(median));
      if (differences.length > 8) {
        const contrast = Math.min(1, median(differences) / 32);
        contrastSum += contrast;
        contrastWeakest = Math.min(contrastWeakest, contrast);
        if (median(signed) > 0) brighter++;
        const step = median(fineSteps);
        const scatter = median(fineSteps.map((v) => Math.abs(v - step)));
        const clarity = Math.min(1, Math.abs(step) / (scatter * 1.5 + 2.5));
        stepSum += clarity;
        stepWeakest = Math.min(stepWeakest, clarity);
        measured++;
        const within = inside.map(median), beyond = outside.map(median);
        const withinSum = within[0] + within[1] + within[2] || 1;
        const beyondSum = beyond[0] + beyond[1] + beyond[2] || 1;
        let hueStep = 0;
        for (let c = 0; c < 3; c++) hueStep += Math.abs(within[c] / withinSum - beyond[c] / beyondSum);
        hueSteps.push(hueStep);
      }
    }
    // Schattenkante: Hinter den anderen Seiten liegt ein farbiger Tisch, hier geht das Papier weiter.
    let shadowSides = 0;
    if (hueSteps.length >= 3) {
      const typical = median(hueSteps);
      for (const step of hueSteps) if (typical > 0.09 && step < typical * 0.3) shadowSides++;
    }
    const middle = [0, 1, 2].map((c) => median(insideColors.map((v) => v[c])));
    const middleSum = middle[0] + middle[1] + middle[2] || 1;
    let hueSpread = 0;
    for (const v of insideColors) {
      const sum = v[0] + v[1] + v[2] || 1;
      for (let c = 0; c < 3; c++) hueSpread += Math.abs(v[c] / sum - middle[c] / middleSum);
    }

    /* Fläche: gleichmäßiges Papier, Schrift, Ausrichtung der Zeilen */
    const h = computeHomography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], corners);
    const grid = 24;
    const lumas = [], samples = [];
    const inkCells = new Uint8Array(64);
    if (h) {
      for (let r = 0; r < grid; r++) {
        for (let c = 0; c < grid; c++) {
          const u = (c + 0.5) / grid, v = (r + 0.5) / grid;
          const w = h[6] * u + h[7] * v + 1;
          const x = Math.round((h[0] * u + h[1] * v + h[2]) / w);
          const y = Math.round((h[3] * u + h[4] * v + h[5]) / w);
          if (x < 0 || y < 0 || x >= width || y >= height) continue;
          const i = y * width + x;
          const sum = rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2] || 1;
          lumas.push(sum / 3);
          samples.push(sum / 3, rgb[i * 3] / sum, rgb[i * 3 + 2] / sum);
          if (ink[i]) inkCells[(r >> 1 >> 1) * 8 + (c >> 2)] = 1; // 6 x 6 Felder
        }
      }
    }
    const paperLuma = median(lumas) || 1;
    const paperRed = middle[0] / middleSum, paperBlue = middle[2] / middleSum;
    let paperHits = 0;
    for (let k = 0; k < samples.length; k += 3) {
      const relative = samples[k] / paperLuma;
      if (relative > 0.55 && relative < 1.7 &&
          Math.abs(samples[k + 1] - paperRed) + Math.abs(samples[k + 2] - paperBlue) < 0.045) paperHits++;
    }
    let inkCount = 0;
    for (const cell of inkCells) inkCount += cell;

    // Kanten im Inneren: Zeilen und Tabellen verlaufen parallel zu den Blattkanten.
    const bounds = corners.reduce((b, p) => ({
      left: Math.min(b.left, p.x), right: Math.max(b.right, p.x), top: Math.min(b.top, p.y), bottom: Math.max(b.bottom, p.y)
    }), { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity });
    const sides = corners.map((a, k) => {
      const b = corners[(k + 1) % 4];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: a.x, y: a.y, nx: -(b.y - a.y) / length, ny: (b.x - a.x) / length };
    });
    const visit = (list, inset, callback) => {
      for (let k = 0; k < list.length; k += 4) {
        const x = list[k], y = list[k + 1];
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) continue;
        const d0 = (x - sides[0].x) * sides[0].nx + (y - sides[0].y) * sides[0].ny;
        const d1 = (x - sides[1].x) * sides[1].nx + (y - sides[1].y) * sides[1].ny;
        const d2 = (x - sides[2].x) * sides[2].nx + (y - sides[2].y) * sides[2].ny;
        const d3 = (x - sides[3].x) * sides[3].nx + (y - sides[3].y) * sides[3].ny;
        if (d0 < inset || d1 < inset || d2 < inset || d3 < inset) continue;
        callback(list[k + 2], list[k + 3], d0 / (d0 + d2), d3 / (d1 + d3));
      }
    };
    let textTotal = 0, textAligned = 0;
    visit(textEdges, 7, (gx, gy, v, u) => {
      // Normalenrichtungen zwischen gegenüberliegenden Seiten überblenden.
      const ax = sides[0].nx * (1 - v) - sides[2].nx * v, ay = sides[0].ny * (1 - v) - sides[2].ny * v;
      const bx = sides[3].nx * (1 - u) - sides[1].nx * u, by = sides[3].ny * (1 - u) - sides[1].ny * u;
      const across = Math.abs(gx * ax + gy * ay) / Math.hypot(ax, ay);
      const along = Math.abs(gx * bx + gy * by) / Math.hypot(bx, by);
      textTotal++;
      if (across > 0.9976 || along > 0.9976) textAligned++;
    });
    let crossing = 0;
    visit(sheetEdges, 9, () => { crossing++; });
    const perimeter = corners.reduce((sum, a, k) => {
      const b = corners[(k + 1) % 4];
      return sum + Math.hypot(b.x - a.x, b.y - a.y);
    }, 0);

    const aspect = estimateAspect(corners.map((p) => ({ x: p.x / width, y: p.y / height })), width, height);
    const cx = (corners[0].x + corners[1].x + corners[2].x + corners[3].x) / 4 / width - 0.5;
    const cy = (corners[0].y + corners[1].y + corners[2].y + corners[3].y) / 4 / height - 0.5;
    return [
      candidate.mean,
      candidate.weakest,
      Math.log(candidate.area),
      candidate.shape,
      candidate.borders / 2,
      samples.length ? paperHits / (samples.length / 3) : 0,
      measured ? contrastSum / measured : 0.3,
      measured ? contrastWeakest : 0.3,
      measured ? brighter / measured : 0.5,
      Math.min(1, hueSpread * 2),
      shadowSides,
      textTotal > 60 ? textAligned / textTotal : 0.25,
      Math.min(1.5, crossing / perimeter),
      Math.min(1, Math.abs(Math.abs(Math.log(aspect)) - Math.log(A4_RATIO))),
      Math.hypot(cx, cy),
      inkCount / 36,
      inkOnSide,
      measured ? stepSum / measured : 0.5,
      measured ? stepWeakest : 0.5,
      0, // wird von markEnclosed gesetzt
      measureOverrun(candidate, width, height)
    ];
  }

  /**
   * Gedruckte Rahmen sehen wie Blattkanten aus. Liegt um einen Kandidaten ein
   * größeres, ebenfalls gut belegtes Viereck aus demselben Papier, ist er nur ein Rahmen.
   */
  function markEnclosed(candidates) {
    const ordered = candidates.map((candidate) => candidate.corners);
    candidates.forEach((inner, i) => {
      let best = 0;
      candidates.forEach((outer, k) => {
        if (i === k || outer.area < inner.area * 1.04 || outer.area > inner.area * 1.9) return;
        const strength = Math.min(1, outer.weakest * 1.2) * outer.features[5] * outer.features[18];
        if (strength <= best || outer.features[4] > 0) return;
        const q = ordered[k];
        for (let s = 0; s < 4; s++) {
          const a = q[s], b = q[(s + 1) % 4];
          const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
          for (const p of ordered[i]) {
            if (((p.y - a.y) * (b.x - a.x) - (p.x - a.x) * (b.y - a.y)) / length < -2.5) return;
          }
        }
        best = strength;
      });
      inner.features[19] = best;
    });
  }

  /**
   * Laufen beide Nachbarkanten über eine Seite hinaus einfach weiter, wurde das
   * Blatt dort nur durchgeschnitten, etwa an einem Farbbalken oder einer Tabelle.
   */
  function measureOverrun(candidate, width, height) {
    const { quad, lines } = candidate;
    let worst = 0;
    for (let s = 0; s < 4; s++) {
      const p = quad[s], q = quad[(s + 1) % 4];
      const beyond = (corner, from, line) => {
        if (line.border) return 0;
        const length = Math.hypot(corner.x - from.x, corner.y - from.y) || 1;
        const reach = Math.max(18, length * 0.16);
        const end = { x: corner.x + ((corner.x - from.x) / length) * reach, y: corner.y + ((corner.y - from.y) / length) * reach };
        const start = { x: corner.x + ((corner.x - from.x) / length) * 3, y: corner.y + ((corner.y - from.y) / length) * 3 };
        if (end.x < 0 || end.y < 0 || end.x > width || end.y > height) return 0;
        return sideSupport(line, start, end);
      };
      worst = Math.max(worst, Math.min(
        beyond(p, quad[(s + 3) % 4], lines[(s + 3) % 4]),
        beyond(q, quad[(s + 2) % 4], lines[(s + 1) % 4])
      ));
    }
    return worst;
  }

  function judge(features) {
    let sum = 0;
    for (let i = 0; i < features.length; i++) sum += features[i] * JUDGE_WEIGHTS[i];
    return sum;
  }

  /** Mittlere Helligkeit und Unruhe eines Streifens parallel zu einer Seite. */
  function sampleSide(scene, a, b, distance) {
    const { luma, unrest, width, height } = scene;
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (b.y - a.y) / length, ny = -(b.x - a.x) / length; // zeigt nach außen
    const lumas = [], unrests = [];
    for (let k = 0; k < 48; k++) {
      const t = 0.03 + (0.94 * k) / 47;
      const x = Math.round(a.x + (b.x - a.x) * t + nx * distance);
      const y = Math.round(a.y + (b.y - a.y) * t + ny * distance);
      const valid = x >= 0 && y >= 0 && x < width && y < height;
      lumas.push(valid ? luma[y * width + x] : NaN);
      unrests.push(valid ? unrest[y * width + x] : NaN);
    }
    return { lumas, unrests };
  }

  /** Ist diese Seite nur eine gedruckte Linie? Dann ist das Papier beiderseits gleich hell. */
  function isPrintedLine(scene, a, b) {
    const inner = sampleSide(scene, a, b, -6).lumas;
    const outer = sampleSide(scene, a, b, 6).lumas;
    const valley = new Array(inner.length).fill(Infinity);
    for (let d = -2.5; d <= 2.5; d++) {
      sampleSide(scene, a, b, d).lumas.forEach((v, k) => { if (v < valley[k]) valley[k] = v; });
    }
    let line = 0, valid = 0;
    const steps = [];
    for (let k = 0; k < inner.length; k++) {
      if (isNaN(inner[k]) || isNaN(outer[k])) continue;
      valid++;
      steps.push(outer[k] - inner[k]);
      if (valley[k] < Math.min(inner[k], outer[k]) - 3 && Math.abs(inner[k] - outer[k]) < 9) line++;
    }
    return valid > 24 && line > valid * 0.5 && Math.abs(median(steps)) < 5;
  }

  /**
   * Schiebt eine auf einem gedruckten Rahmen liegende Seite über den leeren
   * Rand hinweg nach außen, bis zur ersten durchgehenden Änderung: der Blattkante.
   * Das greift auch, wenn dahinter fast gleich helles oder kariertes Papier liegt.
   */
  function expandThroughMargins(corners, scene) {
    const { fine, unrest, width, height } = scene;
    const limit = Math.max(width, height) * 0.14;
    let current = corners;
    const finished = [false, false, false, false];
    for (let round = 0; round < 4; round++) {
      let changed = false;
      for (let side = 0; side < 4; side++) {
        if (finished[side]) continue;
        const a = current[side], b = current[(side + 1) % 4];
        if (!isPrintedLine(scene, a, b)) { finished[side] = true; continue; }
        const before = current[(side + 3) % 4], after = current[(side + 2) % 4];
        const la = Math.hypot(a.x - before.x, a.y - before.y) || 1;
        const lb = Math.hypot(b.x - after.x, b.y - after.y) || 1;
        const da = { x: (a.x - before.x) / la, y: (a.y - before.y) / la };
        const db = { x: (b.x - after.x) / lb, y: (b.y - after.y) / lb };
        let best = null;
        for (let ta = 4; ta <= limit; ta++) {
          for (let tb = 4; tb <= limit; tb++) {
            if (Math.abs(ta - tb) > 8 + 0.5 * Math.min(ta, tb)) continue;
            const p = { x: a.x + da.x * ta, y: a.y + da.y * ta };
            const q = { x: b.x + db.x * tb, y: b.y + db.y * tb };
            if (Math.min(p.x, q.x) < -8 || Math.min(p.y, q.y) < -8 ||
                Math.max(p.x, q.x) > width + 8 || Math.max(p.y, q.y) > height + 8) continue;
            const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
            const nx = (q.y - p.y) / length, ny = -(q.x - p.x) / length;
            let edge = 0, hits = 0, valid = 0, dirtOut = 0, dirtIn = 0;
            for (let k = 0; k < 40; k++) {
              const t = 0.05 + (0.9 * k) / 39;
              const x = p.x + (q.x - p.x) * t, y = p.y + (q.y - p.y) * t;
              const xi = Math.round(x), yi = Math.round(y);
              const xo = Math.round(x + nx * 6), yo = Math.round(y + ny * 6);
              const xn = Math.round(x - nx * 5), yn = Math.round(y - ny * 5);
              if (xo < 1 || yo < 1 || xo >= width - 1 || yo >= height - 1) continue;
              if (xi < 1 || yi < 1 || xi >= width - 1 || yi >= height - 1) continue;
              if (xn < 0 || yn < 0 || xn >= width || yn >= height) continue;
              valid++;
              const i = yi * width + xi;
              const response = Math.min(8, Math.abs(fine.gx[i] * nx + fine.gy[i] * ny));
              edge += response;
              if (response > 1) hits++;
              dirtOut += unrest[yo * width + xo];
              dirtIn += unrest[yn * width + xn];
            }
            if (valid < 20) continue;
            const strength = (edge + 0.8 * (dirtOut - dirtIn)) / valid + hits / valid;
            if (strength < 1.6 || hits < valid * 0.35) continue;
            // Gesucht ist die erste Änderung: Alles davor muss leeres Papier sein.
            let crossed = 0, crossedCount = 0;
            for (let f = 0.3; f < 0.95; f += 0.2) {
              const ax = a.x + da.x * ta * f, ay = a.y + da.y * ta * f;
              const bx = b.x + db.x * tb * f, by = b.y + db.y * tb * f;
              for (let k = 1; k < 24; k++) {
                const x = Math.round(ax + ((bx - ax) * k) / 24), y = Math.round(ay + ((by - ay) * k) / 24);
                if (x < 0 || y < 0 || x >= width || y >= height) continue;
                crossed += unrest[y * width + x];
                crossedCount++;
              }
            }
            const dirt = Math.max(crossedCount ? crossed / crossedCount : 0, dirtIn / valid);
            const score = Math.min(strength, 5) - 2.5 * Math.max(0, dirt - 0.9);
            if (!best || score > best.score) best = { score, p, q };
          }
        }
        if (!best || best.score < 1) { finished[side] = true; continue; }
        const next = current.slice();
        next[side] = best.p;
        next[(side + 1) % 4] = best.q;
        // Der übersprungene Rand muss überwiegend leeres Papier sein.
        let clean = 0, checked = 0;
        for (let f = 0.25; f < 0.95; f += 0.15) {
          const from = { x: a.x + (best.p.x - a.x) * f, y: a.y + (best.p.y - a.y) * f };
          const to = { x: b.x + (best.q.x - b.x) * f, y: b.y + (best.q.y - b.y) * f };
          for (const v of sampleSide(scene, from, to, 0).unrests) {
            if (isNaN(v)) continue;
            checked++;
            if (v < 2.2) clean++;
          }
        }
        if (checked === 0 || clean < checked * 0.7) { finished[side] = true; continue; }
        current = next;
        changed = true;
      }
      if (!changed) break;
    }
    return current;
  }

  /** Verschiebt die Seiten in höherer Auflösung auf die exakte Blattkante. */
  function refineCorners(corners, rgba, width, height, searchRadius) {
    const lumaAt = (x, y) => {
      const xi = clamp(x, 0, width - 1.001), yi = clamp(y, 0, height - 1.001);
      const x0 = xi | 0, y0 = yi | 0;
      const fx = xi - x0, fy = yi - y0;
      const i = (y0 * width + x0) * 4, j = i + width * 4;
      const value = (p) => rgba[p] * 0.25 + rgba[p + 1] * 0.4 + rgba[p + 2] * 0.35;
      return (value(i) * (1 - fx) + value(i + 4) * fx) * (1 - fy) +
        (value(j) * (1 - fx) + value(j + 4) * fx) * fy;
    };
    const lines = [];
    for (let side = 0; side < 4; side++) {
      const a = corners[side], b = corners[(side + 1) % 4];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const tx = (b.x - a.x) / length, ty = (b.y - a.y) / length;
      const nx = -ty, ny = tx;
      const fallback = { nx, ny, rho: a.x * nx + a.y * ny };
      const onBorder = (v, limit) => v < 3 || v > limit - 4;
      if ((onBorder(a.x, width) && onBorder(b.x, width) && Math.abs(a.x - b.x) < 6) ||
          (onBorder(a.y, height) && onBorder(b.y, height) && Math.abs(a.y - b.y) < 6)) {
        lines.push(fallback);
        continue;
      }
      const samples = [];
      const steps = 72;
      const profile = new Float32Array(searchRadius * 2 + 5);
      for (let k = 0; k < steps; k++) {
        const t = 0.04 + (0.92 * k) / (steps - 1);
        const cx = a.x + (b.x - a.x) * t, cy = a.y + (b.y - a.y) * t;
        if (cx < 0 || cy < 0 || cx > width - 1 || cy > height - 1) continue;
        for (let d = 0; d < profile.length; d++) {
          const r = d - searchRadius - 2;
          let sum = 0;
          for (let w = -2; w <= 2; w++) sum += lumaAt(cx + nx * r + tx * w * 1.5, cy + ny * r + ty * w * 1.5);
          profile[d] = sum / 5;
        }
        for (let d = 2; d < profile.length - 2; d++) {
          const step = profile[d + 1] + profile[d + 2] - profile[d - 1] - profile[d - 2];
          samples.push({ k, cx, cy, r: d - searchRadius - 2, step });
        }
      }
      // Gemeinsame Kantenrichtung bestimmen (Blatt heller oder dunkler als Umgebung).
      const strongest = new Map();
      for (const sign of [1, -1]) {
        for (const s of samples) {
          const key = s.k * 2 + (sign > 0 ? 0 : 1);
          const strength = s.step * sign - Math.abs(s.r) * 0.25;
          const old = strongest.get(key);
          if (!old || strength > old.strength) strongest.set(key, { strength, s });
        }
      }
      let plus = 0, minus = 0;
      for (const [key, value] of strongest) {
        if (key % 2 === 0) plus += Math.max(0, value.strength);
        else minus += Math.max(0, value.strength);
      }
      const wanted = plus >= minus ? 0 : 1;
      let picks = [];
      for (const [key, value] of strongest) {
        if (key % 2 === wanted && value.strength > 6) {
          picks.push({ x: value.s.cx + nx * value.s.r, y: value.s.cy + ny * value.s.r });
        }
      }
      let line = fallback;
      if (picks.length >= steps * 0.35) {
        const total = picks.length;
        for (const tolerance of [Infinity, searchRadius * 0.6, 2.5, 1.5]) {
          const kept = picks.filter((p) => Math.abs(p.x * line.nx + p.y * line.ny - line.rho) <= tolerance);
          if (kept.length < total * 0.35) break;
          let sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
          for (const p of kept) { sx += p.x; sy += p.y; }
          const mx = sx / kept.length, my = sy / kept.length;
          for (const p of kept) {
            sxx += (p.x - mx) * (p.x - mx);
            syy += (p.y - my) * (p.y - my);
            sxy += (p.x - mx) * (p.y - my);
          }
          const along = 0.5 * Math.atan2(2 * sxy, sxx - syy);
          let lx = -Math.sin(along), ly = Math.cos(along);
          if (lx * nx + ly * ny < 0) { lx = -lx; ly = -ly; }
          if (lx * nx + ly * ny < 0.995) break;
          line = { nx: lx, ny: ly, rho: mx * lx + my * ly };
        }
      }
      lines.push(line);
    }
    const refined = [];
    for (let i = 0; i < 4; i++) {
      const p = intersect(lines[(i + 3) % 4], lines[i]);
      if (!p || Math.hypot(p.x - corners[i].x, p.y - corners[i].y) > searchRadius * 3) refined.push(corners[i]);
      else refined.push(p);
    }
    return refined;
  }

  /* ---------- Aufgeschlagene Bücher und mehrere Blätter ---------- */

  const centerOf = (q) => ({ x: (q[0].x + q[1].x + q[2].x + q[3].x) / 4, y: (q[0].y + q[1].y + q[2].y + q[3].y) / 4 });

  function containsPoint(q, p) {
    for (let s = 0; s < 4; s++) {
      const a = q[s], b = q[(s + 1) % 4];
      if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0) return false;
    }
    return true;
  }

  /* ---------- 1.4a Schnelle Faltungen ---------- */

  /**
   * Beide Bildmodelle bestehen fast nur aus Faltungen. Dieser kleine WebAssembly-Baustein
   * (Quelltext: conv.c) rechnet vier Bildpunkte gleichzeitig. Kann oder darf ihn der
   * Browser nicht laden, rechnet die App in JavaScript weiter: gleiches Ergebnis, nur langsamer.
   */
  const FAST_CODE = "AGFzbQEAAAABIANgAAF/YAh/f39/f39/fwBgDX9/f39/f39/f39/f38AAwQDAAECBAUBcAEBAQUDAQABBgcBfwFBgCgLByIEBm1lbW9yeQIABXN0YXJ0AAAFY29udjEAAQVjb252MwACCt0pAw4AQYCogIAAQQ9qQXBxC4sSBA5/AX0Bewl/AkAgBUEBSA0AAkAgBEEBSA0AIAZBf2ohCCAGQfz///8HcSEJIAZBA3EiCiAGayELIAZBfGoiDEEEcSENIAAgBkECdCIOaiEPIAMgDmohECAMQQJ2QQFqIhFB/P///wdxIRIgEUEDcSETIBFB/v///wdxIRRBACEVA0ACQCAGQQBMDQAgAiAVQQJ0aioCACEWQQAhEQJAIAZBBEkNACAW/RMhFyAJIRggAyERA0AgESAX/QsCACARQRBqIREgGEF8aiIYDQALIAkhESAJIAZGDQELIAYgEWshGCADIBFBAnRqIREDQCARIBY4AgAgEUEEaiERIBhBf2oiGA0ACwsgECAOIBVsaiEZQQAhGiAAIRsDQCAAIBogBmxBAnRqIRwgASoCACEWQQAhHQJAIAZBBEgiHg0AQQQhHyAW/RMhF0EAIR0CQCAMQQRJDQBBBCEfQQAhESAUIR0DQCADIBFqIhggGP0AAAAgFyAbIBFqIiD9AAAA/eYB/eQB/QsAACAYQRBqIhggGP0AAAAgFyAgQRBq/QAAAP3mAf3kAf0LAAAgEUEgaiERIB9BCGohHyAdQX5qIh0NAAsgH0F8aiEdCyANDQAgAyAdQQJ0IhFqIhggGP0AAAAgFyAcIBFq/QAAAP3mAf3kAf0LAAAgHyEdCwJAIAYgHUwNAAJAIAYgHWsiH0EESQ0AAkAgAyAdQQJ0IhFqIA8gDiAabCIYak8NACAAIBhqIBFqIBlJDQELIAsgHWohGCAdIB8gCmtqIR0gFv0TIRcDQCADIBFqIh8gFyAbIBFq/QACAP3mASAf/QACAP3kAf0LAgAgEUEQaiERIBhBBGoiGA0ACyAKRQ0BCyAdIRgCQCAGIB1rQQFxRQ0AIAMgHUECdCIRaiIYIBYgHCARaioCAJQgGCoCAJI4AgAgHUEBaiEYCyAdIAhGDQAgGEECdCERIAYgGGshHwNAIAMgEWoiGCAWIBsgEWoiHSoCAJQgGCoCAJI4AgAgGEEEaiIYIBYgHUEEaioCAJQgGCoCAJI4AgAgEUEIaiERIB9BfmoiHw0ACwsgAUEEaiEBIBsgDmohGyAaQQFqIhogBEcNAAsCQCAHRQ0AQQAhEQJAIB4NAAJAAkAgDEEMTw0AQQAhEUEEIRgMAQtBBCEYIBIhGyADIREDQCARIBH9AAAA/QwAAAAAAAAAAAAAAAAAAAAAIhf96QH9CwAAIBFBEGoiHyAf/QAAACAX/ekB/QsAACARQSBqIh8gH/0AAAAgF/3pAf0LAAAgEUEwaiIfIB/9AAAAIBf96QH9CwAAIBFBwABqIREgGEEQaiEYIBtBfGoiGw0ACyAYQXxqIRELIBNFDQAgEyEbA0AgAyARQQJ0aiIRIBH9AAAA/QwAAAAAAAAAAAAAAAAAAAAA/ekB/QsAACAYIhFBBGohGCARIREgG0F/aiIbDQALIBhBfGohEQsgBiARTA0AAkAgBiARayIbQQRJDQAgEUECdCEYIAsgEWohHyARIBsgCmtqIREDQAJAIAMgGGoiG/0AAgD9DAAAAAAAAAAAAAAAAAAAAAD9QyIX/RsAQQFxRQ0AIBtBADYCAAsCQCAX/RsBQQFxRQ0AIBtBBGpBADYCAAsCQCAX/RsCQQFxRQ0AIBtBCGpBADYCAAsCQCAX/RsDQQFxRQ0AIBtBDGpBADYCAAsgGEEQaiEYIB9BBGoiHw0ACyAKRQ0BCyAGIBFrIRggAyARQQJ0aiERA0ACQCARKgIAQwAAAABdRQ0AIBFBADYCAAsgEUEEaiERIBhBf2oiGA0ACwsgAyAOaiEDIBVBAWoiFSAFRw0ADAILCwJAIAcNACAGQQFIDQEgBkECdCEdIAZB/P///wdxIR9BACEbIAZBBEkhIANAIAIgG0ECdGoqAgAhFkEAIRECQAJAICANACAW/RMhFyAfIRggAyERA0AgESAX/QsCACARQRBqIREgGEF8aiIYDQALIB8hESAfIAZGDQELIAYgEWshGCADIBFBAnRqIREDQCARIBY4AgAgEUEEaiERIBhBf2oiGA0ACwsgAyAdaiEDIBtBAWoiGyAFRw0ADAILCyAGQQFIDQAgBkECdCEaIAZB/P///wdxISAgBkEDcSIOIAZrIR4gBkF8aiIAQQJ2QQFqIhFB/P///wdxIQQgEUEDcSEcIAZBBEkhAUEAIR0DQCACIB1BAnRqKgIAIRZBACERAkACQCABDQAgFv0TIRcgICEYIAMhEQNAIBEgF/0LAgAgEUEQaiERIBhBfGoiGA0ACyAgIREgICAGRg0BCyAGIBFrIRggAyARQQJ0aiERA0AgESAWOAIAIBFBBGohESAYQX9qIhgNAAsLQQAhEQJAIAZBBEgNAAJAAkAgAEEMTw0AQQAhEUEEIRgMAQtBBCEYIAQhGyADIREDQCARIBH9AAAA/QwAAAAAAAAAAAAAAAAAAAAAIhf96QH9CwAAIBFBEGoiHyAf/QAAACAX/ekB/QsAACARQSBqIh8gH/0AAAAgF/3pAf0LAAAgEUEwaiIfIB/9AAAAIBf96QH9CwAAIBFBwABqIREgGEEQaiEYIBtBfGoiGw0ACyAYQXxqIRELIBxFDQAgHCEbA0AgAyARQQJ0aiIRIBH9AAAA/QwAAAAAAAAAAAAAAAAAAAAA/ekB/QsAACAYIhFBBGohGCARIREgG0F/aiIbDQALIBhBfGohEQsCQCAGIBFMDQACQCAGIBFrIhtBBEkNACARQQJ0IRggHiARaiEfIBEgGyAOa2ohEQNAAkAgAyAYaiIb/QACAP0MAAAAAAAAAAAAAAAAAAAAAP1DIhf9GwBBAXFFDQAgG0EANgIACwJAIBf9GwFBAXFFDQAgG0EEakEANgIACwJAIBf9GwJBAXFFDQAgG0EIakEANgIACwJAIBf9GwNBAXFFDQAgG0EMakEANgIACyAYQRBqIRggH0EEaiIfDQALIA5FDQELIAYgEWshGCADIBFBAnRqIREDQAJAIBEqAgBDAAAAAF1FDQAgEUEANgIACyARQQRqIREgGEF/aiIYDQALCyADIBpqIQMgHUEBaiIdIAVHDQALCwu+FwYSfwF9AXsGfwh7DH8CQCAFQQFIDQAgCSAIbCENAkAgBEEBSA0AIAtBAnQhDiAHQQJ0IQ8gCEECdCEQIA1BA3EhESANQfz///8HcSESIAAgBkEDdGohEyAAIAZBAnQiFGohFSAKIAZsIhZBAnQhFyANQQJ0IRggDUF8aiIZQQJ2QQFqIgZB/P///wdxIRogBkEDcSIbQQJ0IRwgDUEESSEdQQAhHgNAAkAgDUEATA0AIAIgHkECdGoqAgAhH0EAIQYCQCAdDQAgH/0TISAgEiEKIAMhBgNAIAYgIP0LAgAgBkEQaiEGIApBfGoiCg0ACyASIQYgDSASRg0BCyANIAZrIQogAyAGQQJ0aiEGA0AgBiAfOAIAIAZBBGohBiAKQX9qIgoNAAsLQQAhISAVISIgACEjIBMhJEEAISUDQAJAIAlBAEwNACAAICUgB2xBAnRqISYgAf0JAiAhJyAB/QkCHCEoIAH9CQIYISkgAf0JAhQhKiAB/QkCECErIAH9CQIMISwgAf0JAgghLSAB/QkCBCEuIAH9CQIAISBBACEvICIhMCAjITEgJCEyICEhMyADITQDQCAmIBYgL2xBAnRqIjUgFGoiNiAUaiE3AkACQCALQQFGDQBBACE4IAhBBEgNAUEAITkgMyEKIDQhOgNAIDogOv0AAAAgICAAIApqIgb9AAAAIAZBEGr9AAAA/Q0AAQIDCAkKCxAREhMYGRob/eYBIC4gBkEEav0AAAAgBkEUav0AAAD9DQABAgMICQoLEBESExgZGhv95gH95AEgLSAGQQhq/QAAACAGQRhq/QAAAP0NAAECAwgJCgsQERITGBkaG/3mAf3kASAsIBUgCmoiBv0AAAAgBkEQav0AAAD9DQABAgMICQoLEBESExgZGhv95gEgKyAGQQRq/QAAACAGQRRq/QAAAP0NAAECAwgJCgsQERITGBkaG/3mAf3kASAqIAZBCGr9AAAAIAZBGGr9AAAA/Q0AAQIDCAkKCxAREhMYGRob/eYB/eQB/eQBICkgEyAKaiIG/QAAACAGQRBq/QAAAP0NAAECAwgJCgsQERITGBkaG/3mASAoIAZBBGr9AAAAIAZBFGr9AAAA/Q0AAQIDCAkKCxAREhMYGRob/eYB/eQBICcgBkEIav0AAAAgBkEYav0AAAD9DQABAgMICQoLEBESExgZGhv95gH95AH95AH95AH9CwAAIApBIGohCiA6QRBqITogOUEIaiEGIDlBBGoiOCE5IAYgCEwNAAsgFSAKaiE2IAAgCmohNSATIApqITcMAQtBACE4IAhBBEgNAEEAIQZBACEKA0AgNCAGaiI6IDr9AAAAIDEgBmoiOv0AAAAgIP3mASA6QQRq/QAAACAu/eYB/eQBIDpBCGr9AAAAIC395gH95AEgMCAGaiI6/QAAACAs/eYBIDpBBGr9AAAAICv95gH95AEgOkEIav0AAAAgKv3mAf3kAf3kASAyIAZqIjr9AAAAICn95gEgOkEEav0AAAAgKP3mAf3kASA6QQhq/QAAACAn/eYB/eQB/eQB/eQB/QsAACAGQRBqIQYgCkEIaiE6IApBBGoiOCEKIDogCEwNAAsgMCAGaiE2IDEgBmohNSAyIAZqITcLAkAgCCA4TA0AIAggOGshOSA0IDhBAnRqIQpBACEGA0AgCiAKKgIAIAEqAiAgNyAGaiI6QQhqKgIAlCABKgIcIDpBBGoqAgCUIAEqAhggOioCAJQgASoCFCA2IAZqIjpBCGoqAgCUIAEqAhAgOkEEaioCAJQgASoCDCA6KgIAlCABKgIIIDUgBmoiOkEIaioCAJQgASoCACA6KgIAlCABKgIEIDpBBGoqAgCUkpKSkpKSkpKSOAIAIAYgDmohBiAKQQRqIQogOUF/aiI5DQALCyAwIBdqITAgMSAXaiExIDIgF2ohMiAzIBdqITMgNCAQaiE0IC9BAWoiLyAJRw0ACwsgIiAPaiEiICMgD2ohIyAkIA9qISQgISAPaiEhIAFBJGohASAlQQFqIiUgBEcNAAsCQCAMRQ0AQQAhBgJAIA1BBEgNAAJAAkAgGUEMTw0AQQAhBkEEIQoMAQtBBCEKIBohOiADIQYDQCAGIAb9AAAA/QwAAAAAAAAAAAAAAAAAAAAAIiD96QH9CwAAIAZBEGoiOSA5/QAAACAg/ekB/QsAACAGQSBqIjkgOf0AAAAgIP3pAf0LAAAgBkEwaiI5IDn9AAAAICD96QH9CwAAIAZBwABqIQYgCkEQaiEKIDpBfGoiOg0ACyAKQXxqIQYLIBtFDQAgHCE6A0AgAyAGQQJ0aiIGIAb9AAAA/QwAAAAAAAAAAAAAAAAAAAAA/ekB/QsAACAKIgZBBGohCiAGIQYgOkF8aiI6DQALIApBfGohBgsgDSAGTA0AAkAgDSAGayI6QQRJDQAgBkECdCEKIAYgOiARayI5aiEGA0ACQCADIApqIjr9AAIA/QwAAAAAAAAAAAAAAAAAAAAA/UMiIP0bAEEBcUUNACA6QQA2AgALAkAgIP0bAUEBcUUNACA6QQRqQQA2AgALAkAgIP0bAkEBcUUNACA6QQhqQQA2AgALAkAgIP0bA0EBcUUNACA6QQxqQQA2AgALIApBEGohCiA5QXxqIjkNAAsgEUUNAQsgDSAGayEKIAMgBkECdGohBgNAAkAgBioCAEMAAAAAXUUNACAGQQA2AgALIAZBBGohBiAKQX9qIgoNAAsLIAMgGGohAyAeQQFqIh4gBUcNAAwCCwsCQCAMDQAgDUEBSA0BIA1B/P///wdxITogDUECdCE5QQAhCiANQQRJITgDQCACIApBAnRqKgIAIR9BACEBAkACQCA4DQAgH/0TISAgOiEGIAMhAQNAIAEgIP0LAgAgAUEQaiEBIAZBfGoiBg0ACyA6IQEgDSA6Rg0BCyANIAFrIQYgAyABQQJ0aiEBA0AgASAfOAIAIAFBBGohASAGQX9qIgYNAAsLIAMgOWohAyAKQQFqIgogBUcNAAwCCwsgDUEBSA0AIA1BA3EhNSANQfz///8HcSE4IA1BAnQhCCANQXxqIjdBAnZBAWoiAUH8////B3EhMCABQQNxIg5BAnQhNCANQQRJITZBACE5A0AgAiA5QQJ0aioCACEfQQAhAQJAAkAgNg0AIB/9EyEgIDghBiADIQEDQCABICD9CwIAIAFBEGohASAGQXxqIgYNAAsgOCEBIA0gOEYNAQsgDSABayEGIAMgAUECdGohAQNAIAEgHzgCACABQQRqIQEgBkF/aiIGDQALC0EAIQECQCANQQRIDQACQAJAIDdBDE8NAEEAIQFBBCEGDAELQQQhBiAwIQogAyEBA0AgASAB/QAAAP0MAAAAAAAAAAAAAAAAAAAAACIg/ekB/QsAACABQRBqIjogOv0AAAAgIP3pAf0LAAAgAUEgaiI6IDr9AAAAICD96QH9CwAAIAFBMGoiOiA6/QAAACAg/ekB/QsAACABQcAAaiEBIAZBEGohBiAKQXxqIgoNAAsgBkF8aiEBCyAORQ0AIDQhCgNAIAMgAUECdGoiASAB/QAAAP0MAAAAAAAAAAAAAAAAAAAAAP3pAf0LAAAgBiIBQQRqIQYgASEBIApBfGoiCg0ACyAGQXxqIQELAkAgDSABTA0AAkAgDSABayIKQQRJDQAgAUECdCEGIAEgCiA1ayI6aiEBA0ACQCADIAZqIgr9AAIA/QwAAAAAAAAAAAAAAAAAAAAA/UMiIP0bAEEBcUUNACAKQQA2AgALAkAgIP0bAUEBcUUNACAKQQRqQQA2AgALAkAgIP0bAkEBcUUNACAKQQhqQQA2AgALAkAgIP0bA0EBcUUNACAKQQxqQQA2AgALIAZBEGohBiA6QXxqIjoNAAsgNUUNAQsgDSABayEGIAMgAUECdGohAQNAAkAgASoCAEMAAAAAXUUNACABQQA2AgALIAFBBGohASAGQX9qIgYNAAsLIAMgCGohAyA5QQFqIjkgBUcNAAsLCw==";
  let fastKernel;

  function loadFastKernel() {
    if (fastKernel !== undefined) return fastKernel;
    fastKernel = null;
    try {
      const text = atob(FAST_CODE);
      const bytes = Uint8Array.from(text, (c) => c.charCodeAt(0));
      const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
      fastKernel = { ...exports, base: exports.start() };
    } catch (error) { /* Es geht auch ohne. */ }
    return fastKernel;
  }

  /** Legt Listen hintereinander im Speicher des Bausteins ab und reserviert Platz fürs Ergebnis. */
  function placeForKernel(kernel, lists, resultLength) {
    const starts = [];
    let end = kernel.base;
    for (const list of lists) { starts.push(end); end += (list.length * 4 + 15) & ~15; }
    const result = end;
    end += resultLength * 4 + 32;
    const missing = end - kernel.memory.buffer.byteLength;
    if (missing > 0) kernel.memory.grow(Math.ceil(missing / 65536));
    const floats = new Float32Array(kernel.memory.buffer);
    lists.forEach((list, i) => floats.set(list, starts[i] / 4));
    return { starts, result, read: () => floats.slice(result / 4, result / 4 + resultLength) };
  }

  /** Faltung 1 x 1; null, wenn der Baustein fehlt. */
  function fastMix(input, layer, count, activate) {
    const kernel = loadFastKernel();
    if (!kernel) return null;
    const { inputs, outputs, weights, bias } = layer;
    const place = placeForKernel(kernel, [input, weights, bias], outputs * count);
    kernel.conv1(...place.starts, place.result, inputs, outputs, count, activate ? 1 : 0);
    return place.read();
  }

  /** Faltung 3 x 3 über Karten, die schon einen Rand haben; null, wenn der Baustein fehlt. */
  function fastFilter(padded, layer, row, plane, outW, outH, strideY, strideX, activate) {
    const kernel = loadFastKernel();
    if (!kernel) return null;
    const { inputs, outputs, weights, bias } = layer;
    const place = placeForKernel(kernel, [padded, weights, bias], outputs * outW * outH);
    kernel.conv3(...place.starts, place.result, inputs, outputs, row, plane, outW, outH, strideY, strideX, activate ? 1 : 0);
    return place.read();
  }

  /* ---------- 1.4a Lernendes Blattmodell ---------- */

  const MODEL_SIZE = 256; // Eingabe in Pixeln, Ausgabe in halber Größe
  let modelWeights = null;

  /** Entpackt die Gewichte: ganze Zahlen von -127 bis 127 mit einem Maßstab je Ausgabekanal. */
  function loadModel() {
    if (modelWeights) return modelWeights;
    const text = atob(SHEET_MODEL.data);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    const floats = new Float32Array(bytes.buffer, 0, SHEET_MODEL.floats);
    const integers = new Int8Array(bytes.buffer, SHEET_MODEL.floats * 4);
    let f = 0, n = 0;
    modelWeights = SHEET_MODEL.layers.map(([inputs, outputs, kernel, stride]) => {
      const scales = floats.subarray(f, f + outputs);
      const bias = floats.subarray(f + outputs, f + outputs * 2);
      f += outputs * 2;
      const size = inputs * kernel * kernel;
      const weights = new Float32Array(outputs * size);
      for (let o = 0; o < outputs; o++) {
        for (let i = 0; i < size; i++) weights[o * size + i] = integers[n++] * scales[o];
      }
      return { inputs, outputs, kernel, stride, weights, bias };
    });
    return modelWeights;
  }

  /** Faltung. Jede Ebene liegt mit einem Rand aus Nullen im Speicher, so entfallen Randabfragen. */
  function convolve(input, size, layer, activate) {
    const { inputs, outputs, kernel, stride, weights, bias } = layer;
    const outSize = size / stride;
    if (kernel === 1) {
      const count = size * size;
      const quick = fastMix(input, layer, count, activate);
      if (quick) return quick;
      const result = new Float32Array(outputs * count);
      for (let o = 0; o < outputs; o++) {
        const target = result.subarray(o * count, (o + 1) * count);
        target.fill(bias[o]);
        for (let i = 0; i < inputs; i++) {
          const w = weights[o * inputs + i];
          const source = input.subarray(i * count, (i + 1) * count);
          for (let p = 0; p < count; p++) target[p] += w * source[p];
        }
        if (activate) for (let p = 0; p < count; p++) if (target[p] < 0) target[p] = 0;
      }
      return result;
    }
    const row = size + 2;
    const padded = new Float32Array(inputs * row * row);
    // Bei Schrittweite 2 beginnt das Raster ohne Rand oben und links.
    const offset = stride === 2 ? 0 : 1;
    for (let i = 0; i < inputs; i++) {
      for (let y = 0; y < size; y++) {
        const from = (i * size + y) * size;
        padded.set(input.subarray(from, from + size), (i * row + y + offset) * row + offset);
      }
    }
    const plane = row * row;
    const quick = fastFilter(padded, layer, row, plane, outSize, outSize, stride, stride, activate);
    if (quick) return quick;
    const result = new Float32Array(outputs * outSize * outSize);
    for (let o = 0; o < outputs; o++) {
      const target = result.subarray(o * outSize * outSize, (o + 1) * outSize * outSize);
      target.fill(bias[o]);
      for (let i = 0; i < inputs; i++) {
        const w = (o * inputs + i) * 9;
        const a = weights[w], b = weights[w + 1], c = weights[w + 2];
        const d = weights[w + 3], e = weights[w + 4], f = weights[w + 5];
        const g = weights[w + 6], h = weights[w + 7], k = weights[w + 8];
        let p = 0;
        for (let y = 0; y < outSize; y++) {
          let r0 = i * plane + y * stride * row;
          let r1 = r0 + row, r2 = r1 + row;
          for (let x = 0; x < outSize; x++) {
            target[p++] += a * padded[r0] + b * padded[r0 + 1] + c * padded[r0 + 2] +
              d * padded[r1] + e * padded[r1 + 1] + f * padded[r1 + 2] +
              g * padded[r2] + h * padded[r2 + 1] + k * padded[r2 + 2];
            r0 += stride; r1 += stride; r2 += stride;
          }
        }
      }
      if (activate) for (let p = 0; p < target.length; p++) if (target[p] < 0) target[p] = 0;
    }
    return result;
  }

  /** Verdoppelt die Auflösung (bilinear) und hängt die Ebenen der feineren Stufe an. */
  function enlargeAndJoin(input, channels, size, finer) {
    const big = size * 2;
    const joined = new Float32Array(channels * big * big + finer.length);
    const lower = new Int32Array(big), upper = new Int32Array(big), share = new Float32Array(big);
    for (let i = 0; i < big; i++) {
      const position = Math.max(0, Math.min(size - 1, (i + 0.5) / 2 - 0.5));
      lower[i] = Math.floor(position);
      upper[i] = Math.min(size - 1, lower[i] + 1);
      share[i] = position - lower[i];
    }
    let p = 0;
    for (let c = 0; c < channels; c++) {
      const base = c * size * size;
      for (let y = 0; y < big; y++) {
        const r0 = base + lower[y] * size, r1 = base + upper[y] * size, v = share[y];
        for (let x = 0; x < big; x++) {
          const l = lower[x], u = upper[x], s = share[x];
          const top = input[r0 + l] * (1 - s) + input[r0 + u] * s;
          const bottom = input[r1 + l] * (1 - s) + input[r1 + u] * s;
          joined[p++] = top * (1 - v) + bottom * v;
        }
      }
    }
    joined.set(finer, p);
    return joined;
  }

  /**
   * Schätzt für jeden Bildpunkt, ob er zum gesuchten Blatt gehört, auf dessen
   * Kante liegt oder auf dem Buchfalz. Liefert drei Karten mit Werten von 0 bis 1.
   * area ist der betrachtete Ausschnitt in Bildanteilen, views die Blickwinkel (siehe turnMaps).
   */
  function runModel(rgba, width, height, area, views) {
    const size = MODEL_SIZE;
    const x = new Float32Array(3 * size * size);
    // Flächenmittel; das Bild wird dabei auf ein Quadrat gestreckt.
    for (let y = 0; y < size; y++) {
      const y0 = Math.min(height - 1, Math.floor((area.y + (y / size) * area.h) * height));
      const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((area.y + ((y + 1) / size) * area.h) * height)));
      for (let k = 0; k < size; k++) {
        const x0 = Math.min(width - 1, Math.floor((area.x + (k / size) * area.w) * width));
        const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((area.x + ((k + 1) / size) * area.w) * width)));
        let r = 0, g = 0, b = 0;
        for (let v = y0; v < y1; v++) {
          let q = (v * width + x0) * 4;
          for (let u = x0; u < x1; u++, q += 4) { r += rgba[q]; g += rgba[q + 1]; b += rgba[q + 2]; }
        }
        const n = (y1 - y0) * (x1 - x0) * 255, i = y * size + k;
        // Das Modell erwartet die Reihenfolge Blau, Grün, Rot.
        x[i] = b / n - 0.5;
        x[size * size + i] = g / n - 0.5;
        x[2 * size * size + i] = r / n - 0.5;
      }
    }
    // Mehrere Blicke auf dasselbe Bild: Mitteln gleicht zufällige Fehler aus.
    const half = size / 2, count = half * half;
    const mean = new Float32Array(3 * count);
    for (const view of views) {
      const output = runNetwork(view === 0 ? x : turnMaps(x, size, view));
      const upright = view === 0 ? output : turnMaps(output, half, view);
      for (let i = 0; i < mean.length; i++) mean[i] += upright[i] / views.length;
    }
    return { size: half, sheet: mean.subarray(0, count), edge: mean.subarray(count, 2 * count), fold: mean.subarray(2 * count) };
  }

  /**
   * Erst ein Überblick, dann ein genauer Blick auf den gefundenen Bereich:
   * Kleine Blätter und feine Falze werden so mit voller Auflösung beurteilt.
   */
  function inspectPhoto(rgba, width, height) {
    const whole = { x: 0, y: 0, w: 1, h: 1 };
    const overview = runModel(rgba, width, height, whole, [0]);
    const { size, sheet } = overview;
    const { labels, regions } = findRegions(sheet, size);
    if (regions.length === 0) return { maps: overview, area: whole, rival: 0 };
    // Alle gewichtigen Flächen bleiben im Ausschnitt, damit ein zweites Blatt nicht verloren geht.
    const kept = new Set(regions.filter((r) => r.weight > regions[0].weight * 0.3).map((r) => r.id));
    let left = size, top = size, right = 0, bottom = 0;
    for (let i = 0; i < labels.length; i++) {
      if (!kept.has(labels[i])) continue;
      const x = i % size, y = (i / size) | 0;
      if (x < left) left = x;
      if (x + 1 > right) right = x + 1;
      if (y < top) top = y;
      if (y + 1 > bottom) bottom = y + 1;
    }
    const marginX = Math.max(right - left, bottom - top) * 0.2, marginY = marginX;
    left = Math.max(0, left - marginX); right = Math.min(size, right + marginX);
    top = Math.max(0, top - marginY); bottom = Math.min(size, bottom + marginY);
    const area = { x: left / size, y: top / size, w: (right - left) / size, h: (bottom - top) / size };
    if (area.w * area.h > 0.8) return { maps: runModel(rgba, width, height, whole, [0, 1, 4]), area: whole };
    return { maps: runModel(rgba, width, height, area, [0, 1, 4]), area };
  }

  /** Spiegelt drei Karten: 1 = links/rechts, 2 = oben/unten, 3 = beides, 4 = über die Diagonale. Zweimal angewandt entsteht wieder das Original. */
  function turnMaps(maps, size, view) {
    const result = new Float32Array(maps.length);
    for (let c = 0; c < 3; c++) {
      const base = c * size * size;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const from = view === 1 ? y * size + size - 1 - x : view === 2 ? (size - 1 - y) * size + x : view === 3
            ? (size - 1 - y) * size + size - 1 - x : x * size + y;
          result[base + y * size + x] = maps[base + from];
        }
      }
    }
    return result;
  }

  /** Ein Durchlauf des Netzes; liefert drei Karten in halber Größe mit Werten von 0 bis 1. */
  function runNetwork(x) {
    const layers = loadModel();
    let at = 0, s = MODEL_SIZE;
    const next = (input, activate = true) => {
      const layer = layers[at++];
      const output = convolve(input, s, layer, activate);
      s /= layer.stride;
      return output;
    };
    const chain = (input, count) => { for (let i = 0; i < count; i++) input = next(input); return input; };
    // Zusatzblöcke: Zwei Faltungen, deren Ergebnis zur Eingabe addiert wird.
    const refine = (input, count) => {
      for (let n = 0; n < count; n++) {
        const change = next(next(input), false);
        input = input.map((v, i) => v + change[i]);
      }
      return input;
    };
    const [blocks32, blocks16, blocks8] = SHEET_MODEL.blocks;
    const a = chain(x, 2), b = chain(a, 2);
    const c = refine(chain(b, 2), blocks32), d = refine(chain(c, 2), blocks16);
    x = refine(chain(d, 3), blocks8);
    for (const finer of [d, c, b, a]) {
      x = next(x); // 1 x 1, verringert die Kanäle
      x = enlargeAndJoin(x, layers[at - 1].outputs, s, finer);
      s *= 2;
      x = next(x);
    }
    x = next(x, false);
    for (let i = 0; i < x.length; i++) x[i] = 1 / (1 + Math.exp(-x[i]));
    return x;
  }

  /* ---------- 1.4b Vom Modell zu den Ecken ---------- */

  /** Zusammenhängende Flächen einer Maske, die größte Bedeutung (Größe mal Zentralität) zuerst. */
  function findRegions(sheet, size) {
    const labels = new Int16Array(size * size);
    const stack = new Int32Array(size * size);
    const regions = [];
    for (let start = 0; start < labels.length; start++) {
      if (labels[start] || sheet[start] < 0.5) continue;
      const id = regions.length + 1;
      let top = 0, area = 0, sx = 0, sy = 0, sum = 0;
      stack[top++] = start;
      labels[start] = id;
      while (top) {
        const i = stack[--top];
        const x = i % size, y = (i / size) | 0;
        area++; sx += x; sy += y; sum += sheet[i];
        if (x > 0 && !labels[i - 1] && sheet[i - 1] >= 0.5) { labels[i - 1] = id; stack[top++] = i - 1; }
        if (x < size - 1 && !labels[i + 1] && sheet[i + 1] >= 0.5) { labels[i + 1] = id; stack[top++] = i + 1; }
        if (y > 0 && !labels[i - size] && sheet[i - size] >= 0.5) { labels[i - size] = id; stack[top++] = i - size; }
        if (y < size - 1 && !labels[i + size] && sheet[i + size] >= 0.5) { labels[i + size] = id; stack[top++] = i + size; }
      }
      const distance = Math.hypot(sx / area / size - 0.5, sy / area / size - 0.5);
      regions.push({ id, area, certainty: sum / area, distance, weight: area * Math.exp(-distance * distance * 14) });
    }
    regions.sort((a, b) => b.weight - a.weight);
    return { labels, regions };
  }

  /** Sucht die Gerade quer durch die Fläche, auf der das Modell am deutlichsten einen Falz sieht. */
  function findFold(fold, sheet, inside, size) {
    let total = 0, best = null;
    for (const v of inside) total += v;
    const middle = (size - 1) / 2;
    const measure = (angle, rho) => {
      const nx = Math.cos(angle), ny = Math.sin(angle);
      let sum = 0, hits = 0, count = 0;
      for (let t = -size * 0.71; t <= size * 0.71; t += 1) {
        const x = Math.round(middle + nx * rho - ny * t), y = Math.round(middle + ny * rho + nx * t);
        if (x < 1 || y < 1 || x >= size - 1 || y >= size - 1 || !inside[y * size + x]) continue;
        const i = y * size + x;
        // Quer zur Geraden zählt auch der direkte Nachbar.
        const step = Math.abs(nx) > Math.abs(ny) ? 1 : size;
        const value = Math.max(fold[i], fold[i - step], fold[i + step]);
        sum += value;
        if (value > 0.35) hits++;
        count++;
      }
      return count < size * 0.12 ? null : { angle, rho, score: sum / count, share: hits / count, length: count };
    };
    // Ein Falz teilt die Fläche in zwei brauchbare Hälften; Linien am Rand sind keiner.
    const balanceOf = (line) => {
      const nx = Math.cos(line.angle), ny = Math.sin(line.angle);
      const offset = line.rho + middle * (nx + ny);
      let left = 0;
      for (let i = 0; i < inside.length; i++) {
        if (inside[i] && (i % size) * nx + ((i / size) | 0) * ny < offset) left++;
      }
      return Math.min(left, total - left) / total;
    };
    for (let a = 0; a < 60; a++) {
      for (let rho = -size * 0.45; rho <= size * 0.45; rho += 2) {
        const line = measure((a * Math.PI) / 60, rho);
        if (line && (!best || line.score > best.score) && balanceOf(line) > 0.12) best = line;
      }
    }
    if (!best) return null;
    for (const [da, dr] of [[0.02, 0.7], [0.008, 0.3]]) {
      const center = best;
      for (let i = -3; i <= 3; i++) {
        for (let k = -3; k <= 3; k++) {
          const line = measure(center.angle + i * da, center.rho + k * dr);
          if (line && line.score > best.score) best = line;
        }
      }
    }
    best.nx = Math.cos(best.angle);
    best.ny = Math.sin(best.angle);
    best.offset = best.rho + middle * (best.nx + best.ny);
    best.balance = balanceOf(best);
    // Liegt unter dem Falz Papier? Zwischen zwei losen Blättern sieht das Modell den Tisch.
    let paper = 0, samples = 0;
    for (let t = -size; t <= size; t++) {
      const x = Math.round(best.nx * best.offset - best.ny * t), y = Math.round(best.ny * best.offset + best.nx * t);
      if (x < 1 || y < 1 || x >= size - 1 || y >= size - 1 || !inside[y * size + x]) continue;
      paper += sheet[y * size + x];
      samples++;
    }
    best.paper = samples ? paper / samples : 1;
    return best;
  }

  /** Kleinstes umschließendes Viereck über die konvexe Hülle. */
  function encloseWithQuad(mask, size) {
    const points = [];
    for (let y = 0; y < size; y++) {
      let first = -1, last = -1;
      for (let x = 0; x < size; x++) if (mask[y * size + x]) { if (first < 0) first = x; last = x; }
      if (first >= 0) points.push({ x: first, y }, { x: last, y });
    }
    if (points.length < 8) return null;
    points.sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const half = (list) => {
      const chain = [];
      for (const p of list) {
        while (chain.length > 1 && cross(chain[chain.length - 2], chain[chain.length - 1], p) <= 0) chain.pop();
        chain.push(p);
      }
      chain.pop();
      return chain;
    };
    let hull = half(points).concat(half(points.slice().reverse()));
    // Immer die Kante streichen, deren Wegfall am wenigsten Fläche hinzufügt.
    while (hull.length > 4) {
      let best = null;
      const n = hull.length;
      for (let i = 0; i < n; i++) {
        const a = hull[(i + n - 1) % n], b = hull[i], c = hull[(i + 1) % n], d = hull[(i + 2) % n];
        const ux = b.x - a.x, uy = b.y - a.y, vx = c.x - d.x, vy = c.y - d.y;
        const bottom = ux * vy - uy * vx;
        if (Math.abs(bottom) < 1e-6) continue;
        const s = ((c.x - b.x) * vy - (c.y - b.y) * vx) / bottom;
        const t = ((c.x - b.x) * uy - (c.y - b.y) * ux) / bottom;
        if (s < -1e-9 || t < -1e-9) continue;
        const p = { x: b.x + ux * s, y: b.y + uy * s };
        const added = Math.abs(cross(b, p, c)) / 2;
        if (!best || added < best.added) best = { added, i, p };
      }
      if (!best) return null;
      const next = (best.i + 1) % n;
      hull[best.i] = best.p;
      hull = hull.filter((_, k) => k !== next);
    }
    return hull.length === 4 ? orderCorners(hull) : null;
  }

  /**
   * Schiebt die Ecken so, dass das Viereck die Fläche des Modells möglichst gut
   * abdeckt und seine Seiten auf den erkannten Kanten liegen.
   */
  function fitQuad(start, weights, lines, size) {
    const row = size + 1;
    const sums = new Float32Array(row * size);
    let total = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        sums[y * row + x + 1] = sums[y * row + x] + weights[y * size + x];
      }
      total += sums[y * row + size];
    }
    const sideValues = (q) => q.map((a, k) => {
      const b = q[(k + 1) % 4];
      let sum = 0;
      for (let i = 0; i < 24; i++) {
        const t = (i + 0.5) / 24;
        const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
        // Am Bildrand kann keine Kante sichtbar sein.
        if (x < 2 || y < 2 || x > size - 3 || y > size - 3) sum += 0.5;
        else sum += lines[Math.round(y) * size + Math.round(x)];
      }
      return sum / 24;
    });
    const measure = (q) => {
      let covered = 0, area = 0;
      for (let y = 0; y < size; y++) {
        let left = Infinity, right = -Infinity;
        for (let k = 0; k < 4; k++) {
          const a = q[k], b = q[(k + 1) % 4];
          if ((a.y <= y) === (b.y <= y)) continue;
          const x = a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x);
          if (x < left) left = x;
          if (x > right) right = x;
        }
        if (right <= left) continue;
        const l = clamp(left + 0.5, 0, size), r = clamp(right + 0.5, 0, size);
        area += r - l;
        const read = (v) => {
          const i = Math.min(size - 1, v | 0);
          return sums[y * row + i] + (v - i) * weights[y * size + i];
        };
        covered += read(r) - read(l);
      }
      // Weggeschnittenes Papier wiegt schwerer als etwas mitgenommener Tisch.
      return { overlap: covered / (total + area - covered), cost: (1.5 * (total - covered) + (area - covered)) / total };
    };
    const value = (q) => {
      const sides = sideValues(q);
      return -measure(q).cost + 0.09 * (sides[0] + sides[1] + sides[2] + sides[3]);
    };
    const quad = start.map((p) => ({ x: clamp(p.x, 0, size - 1), y: clamp(p.y, 0, size - 1) }));
    let best = value(quad);
    const directions = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
    for (const step of [5, 3, 1.5, 0.75, 0.35]) {
      for (let round = 0; round < 14; round++) {
        let improved = false;
        for (let k = 0; k < 8; k++) {
          for (const [dx, dy] of directions) {
            // Erst einzelne Ecken, dann ganze Seiten verschieben.
            const moved = k < 4 ? [k] : [k - 4, (k - 3) % 4];
            const old = moved.map((i) => quad[i]);
            for (const i of moved) {
              quad[i] = { x: clamp(quad[i].x + dx * step, 0, size - 1), y: clamp(quad[i].y + dy * step, 0, size - 1) };
            }
            const next = cornerQuality(quad) > 0 ? value(quad) : -Infinity;
            if (next > best + 1e-5) { best = next; improved = true; }
            else moved.forEach((i, n) => { quad[i] = old[n]; });
          }
        }
        if (!improved) break;
      }
    }
    // Bewertet auch fremde Vierecke (aus der Kantensuche) nach demselben Maßstab.
    const rate = (corners) => {
      const sides = sideValues(corners);
      const support = (sides[0] + sides[1] + sides[2] + sides[3]) / 4;
      const { overlap, cost } = measure(corners);
      return { quad: corners, overlap, cost, support, weakest: Math.min(...sides), value: 0.36 * support - cost };
    };
    return { ...rate(quad), rate };
  }

  /**
   * Wo die Linie den Rahmen des ganzen Blatts kreuzt. offCentre: größter Abstand von der Seitenmitte
   * (0 = genau mittig), aspect: Länge der gekreuzten zu den anderen beiden Seiten, ends: wie deutlich
   * das Modell den Falz noch kurz vor den Rändern sieht. null = die Linie läuft über Eck.
   */
  function crossSheet(line, quad, { size, fold, pixelWidth, pixelHeight }) {
    const { nx, ny, offset } = line;
    const cuts = [];
    for (let i = 0; i < 4; i++) {
      const a = quad[i], b = quad[(i + 1) % 4];
      const da = a.x * nx + a.y * ny - offset, db = b.x * nx + b.y * ny - offset;
      if (da * db >= 0) continue;
      const share = da / (da - db);
      const x = a.x + share * (b.x - a.x), y = a.y + share * (b.y - a.y);
      cuts.push({ side: i, share, along: y * nx - x * ny });
    }
    if (cuts.length !== 2 || cuts[1].side - cuts[0].side !== 2) return null;
    const lengths = quad.map((p, i) => {
      const q = quad[(i + 1) % 4];
      return Math.hypot((q.x - p.x) * pixelWidth, (q.y - p.y) * pixelHeight);
    });
    const [first, second] = cuts.map((cut) => cut.side);
    const from = Math.min(cuts[0].along, cuts[1].along), to = Math.max(cuts[0].along, cuts[1].along);
    const zone = 0.12 * (to - from);
    const step = Math.abs(nx) > Math.abs(ny) ? 1 : size;
    const strength = (start, end) => {
      let sum = 0, count = 0;
      for (let t = Math.ceil(start); t <= end; t++) {
        const x = Math.round(nx * offset - ny * t), y = Math.round(ny * offset + nx * t);
        if (x < 1 || y < 1 || x >= size - 1 || y >= size - 1) continue;
        const i = y * size + x;
        sum += Math.max(fold[i], fold[i - step], fold[i + step]);
        count++;
      }
      return count ? sum / count : 0;
    };
    return {
      offCentre: Math.max(...cuts.map((cut) => Math.abs(cut.share - 0.5))),
      aspect: (lengths[first] + lengths[second]) / Math.max(1e-6, lengths[(first + 1) % 4] + lengths[(second + 1) % 4]),
      ends: Math.min(strength(from, from + zone), strength(to - zone, to))
    };
  }

  /**
   * Ist die Linie ein Buchfalz? Beide Buchseiten sind gleich breit, ein Falz trifft den Rand
   * also oben wie unten in der Mitte. Ein Kabel, ein Stift oder eine Schattenkante tut das kaum.
   * Nur wenn eine Buchseite größtenteils außerhalb des Fotos liegt, sind die Hälften ungleich.
   */
  function isFold(line, cut, maps) {
    const centred = cut && cut.offCentre < 0.09;
    // Schwächere Linien sind meist Knicke, Bildränder oder aufeinanderliegende Zettel.
    if (line.share > 0.7 && line.balance > 0.1 && line.score > 0.74 &&
        (centred || line.score > 0.88 || line.balance < 0.3)) return true;
    if (!centred) return false;
    // Schwächer, aber auf ganzer Länge und in der Mitte: ebenfalls ein Falz.
    if (line.share > 0.95 && line.score > 0.55) return true;
    // Flach aufgeschlagen ist der Falz kaum zu sehen. Dafür liegen Bücher quer im Bild, der Falz senkrecht
    // und genau mittig; waagerechte Linien in der Mitte gehören meist zur Gestaltung einer Seite.
    const upright = Math.abs(line.ny) * maps.pixelWidth < Math.abs(line.nx) * maps.pixelHeight;
    return upright && cut.offCentre < 0.055 && cut.aspect > 1.1 && cut.aspect < 2 && line.paper > 0.95 &&
      (line.score > 0.5 || (line.score > 0.35 && cut.ends > 0.35));
  }

  /** Liefert die Seiten in Bildanteilen samt Kennzahlen für die Sicherheit. */
  function locateSheets(maps) {
    const { size, sheet, edge, fold } = maps;
    const { labels, regions } = findRegions(sheet, size);
    const main = regions[0];
    if (!main || main.area < size * size * 0.015) return null;
    const inside = new Uint8Array(size * size);
    const include = (id) => { for (let i = 0; i < labels.length; i++) if (labels[i] === id) inside[i] = 1; };
    include(main.id);
    let rival = 0;
    for (const other of regions.slice(1)) {
      if (other.area < main.area * 0.3) continue;
      // Zwei Flächen mit einem Falz dazwischen sind ein Buch, sonst zwei Blätter.
      const both = inside.slice();
      for (let i = 0; i < labels.length; i++) if (labels[i] === other.id || (fold[i] > 0.4 && !both[i])) both[i] = 1;
      const between = findFold(fold, sheet, both, size);
      if (between && between.score > 0.55 && between.balance > 0.25) {
        inside.set(both);
        main.area += other.area;
      } else {
        rival = Math.max(rival, other.weight / main.weight);
      }
    }
    const line = findFold(fold, sheet, inside, size);
    const whole = inside;
    // Karten leicht aufweiten, damit die Suche auf die Kante zulaufen kann.
    const near = (map, i) => Math.max(map[i], 0.8 * Math.max(map[i - 1], map[i + 1], map[i - size], map[i + size]));
    // sign: 0 = die ganze Fläche, -1 und 1 = die Hälften links und rechts vom Falz.
    const outlinePage = (sign, inside = whole) => {
      const lines = new Float32Array(size * size);
      for (let y = 1; y < size - 1; y++) {
        for (let x = 1; x < size - 1; x++) {
          const i = y * size + x;
          lines[i] = sign ? Math.max(near(edge, i), near(fold, i)) : near(edge, i);
        }
      }
      const mask = new Uint8Array(size * size);
      const weights = new Float32Array(size * size);
      let area = 0;
      for (let i = 0; i < mask.length; i++) {
        const d = sign ? ((i % size) * line.nx + ((i / size) | 0) * line.ny - line.offset) * sign : 1;
        if (d < 0) continue;
        if (inside[i]) { mask[i] = 1; area++; }
        weights[i] = labels[i] && !inside[i] ? 0 : sheet[i];
      }
      if (area < size * size * 0.01) return null;
      const start = encloseWithQuad(mask, size);
      return start && { ...fitQuad(start, weights, lines, size), area, side: sign };
    };
    const single = outlinePage(0);
    const cut = line && single ? crossSheet(line, single.quad, maps) : null;
    const isBook = Boolean(line && isFold(line, cut, maps));
    // In der Mitte geteilt, aber ohne durchgehendes Papier: zwei lose Blätter dicht nebeneinander.
    if (line && !isBook && line.score > 0.45 && line.balance > 0.3 && line.paper < 0.91) rival = 1;
    const pages = (isBook ? [outlinePage(-1), outlinePage(1)] : [single]).filter(Boolean);
    // Die andere Lesart: bei einem Falz das ganze Blatt, bei einem möglichen Falz die Hälften.
    const canSplit = !isBook && line && line.score > 0.2 && line.balance > 0.25;
    const otherwise = (isBook ? [single] : canSplit ? [outlinePage(-1), outlinePage(1)] : []).filter(Boolean);
    if (pages.length === 0) return null;
    // Liegen mehrere Blätter im Bild, gibt es auf Wunsch einen Rahmen für jedes.
    const outlineSheets = () => {
      const list = [pages[0]];
      for (const other of regions) {
        if (other === main || other.area < main.area * 0.25) continue;
        const own = new Uint8Array(size * size);
        let fresh = 0;
        for (let i = 0; i < labels.length; i++) if (labels[i] === other.id && !whole[i]) { own[i] = 1; fresh++; }
        const outline = fresh > size * size * 0.01 ? outlinePage(0, own) : null;
        if (outline) list.push(outline);
      }
      if (list.length > 1) return list;
      // Eine einzige Fläche mit Trennlinie in der Mitte: beide Hälften.
      return line && !isBook ? [-1, 1].map((sign) => outlinePage(sign)).filter(Boolean) : pages;
    };
    return { pages, otherwise, outlineSheets, isBook: pages.length === 2, line, rival, certainty: main.certainty, regions: regions.length };
  }

  /* ---------- 1.4c Kantenmodell: genauer Verlauf der Blattkante ---------- */

  const EDGE_ALONG = 96, EDGE_ACROSS = 64; // Abtastpunkte längs und quer zur Kante
  const EDGE_ROWS = EDGE_ALONG / 2;        // Zeilen der Ausgabe
  const EDGE_STEP = 0.004;                 // Querabstand der Punkte, gemessen an der Blattgröße
  const EDGE_REACH = 0.06;                 // so weit reicht ein Streifen über die Ecken hinaus
  const EDGE_VIEW = 512;                   // Seitenlänge des quadratischen Ausschnitts
  const EDGE_COVER = 8;                    // höchstens so viele Schritte rückt eine gewölbte Seite nach außen
  const EDGE_SPARE = 1.25;                 // kleine Zugabe, Text geht vor
  const INNER_SHIFT = 35;                  // so weit rückt der Streifen für die Suche nach innen
  const INNER_LIMIT = 55;                  // Spalten ab hier gehören zur äußeren Kante
  const INNER_SCORE = -2.2;                // ab dieser Übereinstimmung gilt die innere Kante
  let edgeWeights = null;

  function loadEdgeModel() {
    if (edgeWeights) return edgeWeights;
    const text = atob(EDGE_MODEL.data);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    const floats = new Float32Array(bytes.buffer, 0, EDGE_MODEL.floats);
    const integers = new Int8Array(bytes.buffer, EDGE_MODEL.floats * 4);
    let f = 0, n = 0;
    edgeWeights = EDGE_MODEL.layers.map(([inputs, outputs, strideY, strideX]) => {
      const scales = floats.subarray(f, f + outputs);
      const bias = floats.subarray(f + outputs, f + outputs * 2);
      f += outputs * 2;
      const weights = new Float32Array(outputs * inputs * 9);
      for (let o = 0; o < outputs; o++) {
        for (let i = 0; i < inputs * 9; i++) weights[o * inputs * 9 + i] = integers[n++] * scales[o];
      }
      return { inputs, outputs, strideY, strideX, weights, bias };
    });
    return edgeWeights;
  }

  /** Faltung 3 x 3 für rechteckige Karten { data, w, h }. */
  function convolveStrip(input, layer, activate) {
    const { inputs, outputs, strideY, strideX, weights, bias } = layer;
    const { w, h, data } = input;
    const outW = w / strideX, outH = h / strideY, row = w + 2, plane = row * (h + 2);
    const padded = new Float32Array(inputs * plane);
    // Bei Schrittweite 2 beginnt das Raster ohne Rand.
    const top = strideY === 2 ? 0 : 1, left = strideX === 2 ? 0 : 1;
    for (let i = 0; i < inputs; i++) {
      for (let y = 0; y < h; y++) {
        const from = (i * h + y) * w;
        padded.set(data.subarray(from, from + w), i * plane + (y + top) * row + left);
      }
    }
    const quick = fastFilter(padded, layer, row, plane, outW, outH, strideY, strideX, activate);
    if (quick) return { data: quick, w: outW, h: outH };
    const count = outW * outH;
    const result = new Float32Array(outputs * count);
    for (let o = 0; o < outputs; o++) {
      const target = result.subarray(o * count, (o + 1) * count);
      target.fill(bias[o]);
      for (let i = 0; i < inputs; i++) {
        const k = (o * inputs + i) * 9;
        const a = weights[k], b = weights[k + 1], c = weights[k + 2];
        const d = weights[k + 3], e = weights[k + 4], f = weights[k + 5];
        const g = weights[k + 6], u = weights[k + 7], v = weights[k + 8];
        let p = 0;
        for (let y = 0; y < outH; y++) {
          let r0 = i * plane + y * strideY * row, r1 = r0 + row, r2 = r1 + row;
          for (let x = 0; x < outW; x++) {
            target[p++] += a * padded[r0] + b * padded[r0 + 1] + c * padded[r0 + 2] +
              d * padded[r1] + e * padded[r1 + 1] + f * padded[r1 + 2] +
              g * padded[r2] + u * padded[r2 + 1] + v * padded[r2 + 2];
            r0 += strideX; r1 += strideX; r2 += strideX;
          }
        }
      }
      if (activate) for (let p = 0; p < count; p++) if (target[p] < 0) target[p] = 0;
    }
    return { data: result, w: outW, h: outH };
  }

  /** Verdoppelt eine Karte ohne Zwischenwerte und hängt die Ebenen der feineren Stufe an. */
  function doubleAndJoin(input, finer) {
    const { w, h, data } = input;
    const channels = data.length / (w * h);
    const joined = new Float32Array(channels * w * h * 4 + finer.data.length);
    let p = 0;
    for (let c = 0; c < channels; c++) {
      for (let y = 0; y < h * 2; y++) {
        const from = (c * h + (y >> 1)) * w;
        for (let x = 0; x < w * 2; x++) joined[p++] = data[from + (x >> 1)];
      }
    }
    joined.set(finer.data, p);
    return { data: joined, w: w * 2, h: h * 2 };
  }

  /** Ein Durchlauf: je Zeile des Streifens die Wahrscheinlichkeit, dass die Kante in einer Spalte liegt. */
  function runEdgeNetwork(strip) {
    const layers = loadEdgeModel();
    let at = 0;
    const next = (input, activate = true) => convolveStrip(input, layers[at++], activate);
    const a = next(next({ data: strip, w: EDGE_ACROSS, h: EDGE_ALONG }));
    const b = next(next(a)), c = next(next(b));
    let d = next(next(c));
    const e = next(d);
    for (let i = 0; i < e.data.length; i++) d.data[i] += e.data[i];
    d = next(d);
    for (const finer of [c, b, a]) d = next(doubleAndJoin(d, finer));
    const { data } = next(d, false);
    for (let r = 0; r < EDGE_ROWS; r++) {
      const line = data.subarray(r * EDGE_ACROSS, (r + 1) * EDGE_ACROSS);
      let top = -Infinity, sum = 0;
      for (const v of line) if (v > top) top = v;
      for (let x = 0; x < EDGE_ACROSS; x++) sum += line[x] = Math.exp(line[x] - top);
      for (let x = 0; x < EDGE_ACROSS; x++) line[x] /= sum;
    }
    return data;
  }

  /** Ausschnitt rund ums Blatt als Quadrat, dazu die Karten des Blattmodells. */
  function openEdgeView(rgba, width, height, area, maps) {
    const size = EDGE_VIEW, count = size * size;
    const colors = new Float32Array(3 * count);
    for (let y = 0; y < size; y++) {
      const y0 = Math.min(height - 1, Math.floor((area.y + (y / size) * area.h) * height));
      const y1 = Math.min(height, Math.max(y0 + 1, Math.floor((area.y + ((y + 1) / size) * area.h) * height)));
      for (let x = 0; x < size; x++) {
        const x0 = Math.min(width - 1, Math.floor((area.x + (x / size) * area.w) * width));
        const x1 = Math.min(width, Math.max(x0 + 1, Math.floor((area.x + ((x + 1) / size) * area.w) * width)));
        let r = 0, g = 0, b = 0;
        for (let v = y0; v < y1; v++) {
          let q = (v * width + x0) * 4;
          for (let u = x0; u < x1; u++, q += 4) { r += rgba[q]; g += rgba[q + 1]; b += rgba[q + 2]; }
        }
        const n = (y1 - y0) * (x1 - x0) * 255, i = y * size + x;
        colors[i] = b / n;
        colors[count + i] = g / n;
        colors[2 * count + i] = r / n;
      }
    }
    return { colors, maps: [maps.sheet, maps.edge, maps.fold], mapSize: maps.size };
  }

  /** Lage einer Seite: Anfang, Verlauf, Richtung nach außen und Blattgröße. */
  function edgeFrame(corners, side) {
    const p = corners[side], q = corners[(side + 1) % 4], c = centerOf(corners);
    const dx = q.x - p.x, dy = q.y - p.y, length = Math.max(1e-6, Math.hypot(dx, dy));
    let nx = dy / length, ny = -dx / length;
    if ((c.x - p.x) * nx + (c.y - p.y) * ny > 0) { nx = -nx; ny = -ny; }
    return { x: p.x, y: p.y, dx, dy, nx, ny, step: EDGE_STEP * Math.sqrt(Math.max(1, Math.abs(polygonArea(corners)))) };
  }

  /** Liest den Streifen entlang einer Seite. Spalte 0 liegt innen im Blatt, die letzte außen. */
  function readStrip(view, frame) {
    const total = EDGE_ALONG * EDGE_ACROSS;
    const strip = new Float32Array(6 * total);
    const read = (plane, offset, size, x, y) => {
      const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
      const at = (u, v) => (u < 0 || v < 0 || u >= size || v >= size ? 0 : plane[offset + v * size + u]);
      return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    };
    const ratio = view.mapSize / EDGE_VIEW;
    for (let r = 0, i = 0; r < EDGE_ALONG; r++) {
      const t = -EDGE_REACH + ((1 + 2 * EDGE_REACH) * r) / (EDGE_ALONG - 1);
      for (let k = 0; k < EDGE_ACROSS; k++, i++) {
        const out = (k - (EDGE_ACROSS - 1) / 2) * frame.step;
        const x = frame.x + frame.dx * t + frame.nx * out, y = frame.y + frame.dy * t + frame.ny * out;
        const mx = (x + 0.5) * ratio - 0.5, my = (y + 0.5) * ratio - 0.5;
        for (let c = 0; c < 3; c++) {
          strip[c * total + i] = read(view.colors, c * EDGE_VIEW * EDGE_VIEW, EDGE_VIEW, x, y) - 0.5;
          strip[(c + 3) * total + i] = read(view.maps[c], 0, view.mapSize, mx, my);
        }
      }
    }
    return strip;
  }

  /** Lage der Ausgabezeilen entlang der Seite: 0 = erste Ecke, 1 = zweite Ecke. */
  const EDGE_PLACES = Array.from({ length: EDGE_ROWS }, (_, r) => -EDGE_REACH + ((1 + 2 * EDGE_REACH) * (2 * r + 0.5)) / (EDGE_ALONG - 1));

  /** Legt die Gerade so, dass sie möglichst viel Wahrscheinlichkeit einsammelt. */
  function fitEdgeLine(chance) {
    const rows = [];
    EDGE_PLACES.forEach((t, r) => { if (t > 0.02 && t < 0.98) rows.push({ t: t - 0.5, r }); });
    const values = rows.map(({ r }) => {
      const line = chance.subarray(r * EDGE_ACROSS, (r + 1) * EDGE_ACROSS);
      return Float32Array.from(line, (v, x) => Math.log(0.5 * v + 0.25 * ((line[x - 1] || 0) + (line[x + 1] || 0)) + 0.004));
    });
    let best = { score: -Infinity, shift: 0, tilt: 0 };
    const last = EDGE_ACROSS - 1;
    const search = (shifts, tilts) => {
      for (const shift of shifts) {
        for (const tilt of tilts) {
          let sum = 0;
          for (let i = 0; i < rows.length; i++) {
            const c = clamp(last / 2 + shift + tilt * rows[i].t, 0, last), k = Math.min(last - 1, c | 0), f = c - k;
            sum += values[i][k] * (1 - f) + values[i][k + 1] * f;
          }
          const score = sum / rows.length;
          if (score > best.score) best = { score, shift, tilt };
        }
      }
    };
    const range = (from, to, step) => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
    search(range(-30, 30, 1), range(-14, 14, 2));
    search(range(best.shift - 1, best.shift + 1, 0.25), range(best.tilt - 2, best.tilt + 2, 0.5));
    return best;
  }

  /**
   * Papierkanten sind selten ganz gerade. Der Rückgabewert sagt, wie weit die Gerade nach außen
   * muss, damit auch gewölbte Stellen (und mit ihnen der Text) im Zuschnitt bleiben.
   */
  function coverCurve(chance, fit) {
    const offsets = [];
    EDGE_PLACES.forEach((t, r) => {
      if (t <= 0.02 || t >= 0.98) return;
      const line = chance.subarray(r * EDGE_ACROSS, (r + 1) * EDGE_ACROSS);
      const at = (x) => line[x] || 0;
      const soft = Array.from(line, (v, x) => 0.4 * v + 0.2 * (at(x - 1) + at(x + 1)) + 0.1 * (at(x - 2) + at(x + 2)) + 0.002);
      const top = soft.indexOf(Math.max(...soft));
      let mass = 0, sum = 0;
      for (let x = Math.max(0, top - 3); x <= Math.min(EDGE_ACROSS - 1, top + 3); x++) { mass += soft[x]; sum += soft[x] * x; }
      const offset = sum / mass - ((EDGE_ACROSS - 1) / 2 + fit.shift + fit.tilt * (t - 0.5));
      if (mass > 0.5 && Math.abs(offset) < EDGE_COVER * 2.5) offsets.push(offset);
    });
    if (offsets.length <= 10) return 0;
    offsets.sort((a, b) => a - b);
    return clamp(offsets[Math.round(0.9 * (offsets.length - 1))], 0, EDGE_COVER);
  }

  /** Schnittpunkte von vier Seiten, Ecke k liegt zwischen Seite k - 1 und Seite k. */
  function meetLines(lines) {
    const corners = lines.map((line, side) => {
      const before = lines[(side + 3) % 4];
      const cross = before.dx * line.dy - before.dy * line.dx;
      if (Math.abs(cross) < 1e-6) return null;
      const t = ((line.x - before.x) * line.dy - (line.y - before.y) * line.dx) / cross;
      return { x: before.x + before.dx * t, y: before.y + before.dy * t };
    });
    return corners.every(Boolean) ? corners : null;
  }

  /**
   * Zieht alle vier Seiten auf den vom Kantenmodell gesehenen Verlauf. Koordinaten im Ausschnitt.
   * In der letzten Runde rücken gewölbte Seiten so weit nach außen, dass nichts vom Blatt fehlt.
   */
  function refineByEdges(view, start, rounds) {
    let corners = start, scores = [-6, -6, -6, -6];
    for (let round = 1; round <= rounds; round++) {
      const frames = corners.map((_, side) => edgeFrame(corners, side));
      const chances = frames.map((frame) => runEdgeNetwork(readStrip(view, frame)));
      const fits = chances.map(fitEdgeLine);
      const extra = fits.map((fit, side) => (round === rounds ? coverCurve(chances[side], fit) + EDGE_SPARE : 0));
      const lines = frames.map((frame, side) => {
        const { shift, tilt } = fits[side];
        const from = (shift + extra[side] - tilt / 2) * frame.step, to = (shift + extra[side] + tilt / 2) * frame.step;
        const x = frame.x + frame.nx * from, y = frame.y + frame.ny * from;
        return { x, y, dx: frame.x + frame.dx + frame.nx * to - x, dy: frame.y + frame.dy + frame.ny * to - y };
      });
      const next = meetLines(lines);
      if (!next) break;
      const change = Math.abs(polygonArea(next)) / Math.max(1, Math.abs(polygonArea(corners)));
      if (change < 0.3 || change > 3 || cornerQuality(next) <= 0) break;
      corners = next;
      scores = fits.map((fit) => fit.score);
    }
    return { corners, scores };
  }

  /**
   * Bei dicken Büchern liegt neben der Seite noch der Seitenstapel. Sucht weiter innen nach einer
   * zweiten durchgehenden Kante und liefert den engeren Rahmen, der nur die Seite enthält.
   */
  function readInner(view, corners) {
    const frames = corners.map((_, side) => edgeFrame(corners, side));
    let best = null;
    frames.forEach((frame, side) => {
      const inward = -INNER_SHIFT * frame.step;
      const inner = { ...frame, x: frame.x + frame.nx * inward, y: frame.y + frame.ny * inward };
      const chance = runEdgeNetwork(readStrip(view, inner));
      // Die schon bekannte äußere Kante zählt hier nicht mit.
      for (let r = 0; r < EDGE_ROWS; r++) {
        const line = chance.subarray(r * EDGE_ACROSS, (r + 1) * EDGE_ACROSS);
        line.fill(0, INNER_LIMIT);
        const sum = line.reduce((a, b) => a + b, 1e-4);
        for (let i = 0; i < INNER_LIMIT; i++) line[i] /= sum;
      }
      const fit = fitEdgeLine(chance);
      if (fit.shift < INNER_LIMIT - EDGE_ACROSS / 2 - 4 && (!best || fit.score > best.fit.score)) best = { fit, side, frame: inner, chance };
    });
    if (!best) return null;
    const { fit, side, frame, chance } = best;
    if (fit.score < INNER_SCORE) return null;
    const lines = frames.map(({ x, y, dx, dy }) => ({ x, y, dx, dy }));
    const extra = coverCurve(chance, fit) + EDGE_SPARE;
    const from = (fit.shift + extra - fit.tilt / 2) * frame.step, to = (fit.shift + extra + fit.tilt / 2) * frame.step;
    const x = frame.x + frame.nx * from, y = frame.y + frame.ny * from;
    lines[side] = { x, y, dx: frame.x + frame.dx + frame.nx * to - x, dy: frame.y + frame.dy + frame.ny * to - y };
    const result = meetLines(lines);
    return result && cornerQuality(result) > 0 ? result : null;
  }
  /**
   * Kantensuche: liefert Vierecke mit Merkmalen in Koordinaten der verkleinerten Fassung.
   * hints sind die Vierecke des Modells; ihre Seiten nehmen als zusätzliche Geraden teil.
   */
  function findCandidates(image, w, h, hints) {
    const count = w * h;
    // Logarithmische Helligkeit: Eine Blattkante im Schatten zählt so viel wie eine im Licht.
    const compress = (channel) => channel.map((v) => 290 * Math.log((v + 60) / 60));
    const luma = compress(toLuma(image.rgb, count));
    const minimum = compress(toMinimumChannel(image.rgb, count));
    const closed = closeDarkDetails(luma, w, h, 4);

    // Vier Blickwinkel: ohne Schrift, Papier gegen Farbe, feine Kanten, grobe Flächen.
    const views = [
      { channel: closed, blur: 1.5, minimumLength: 16, sensitivity: 1.4, lines: 30 },
      { channel: closeDarkDetails(minimum, w, h, 4), blur: 1.5, minimumLength: 16, sensitivity: 1.4, lines: 26 },
      { channel: luma, blur: 1.2, minimumLength: 24, sensitivity: 1.4, lines: 75 },
      { channel: luma, blur: 3.6, minimumLength: 30, sensitivity: 0.8, lines: 26 }
    ];
    const maps = views.map((view) =>
      cannyEdges(gaussianBlur(view.channel, w, h, view.blur), w, h, view.minimumLength, view.sensitivity));
    const lines = mergeLines(maps.map((map, index) => findLines(map, w, h, views[index].lines)), w, h);
    const sidesOf = (corners) => corners.map((a, k) => {
      const b = corners[(k + 1) % 4];
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / length, ny = (b.x - a.x) / length;
      return { nx, ny, rho: a.x * nx + a.y * ny };
    });
    // Macht aus vier Ecken einen Kandidaten wie aus der Vierecksuche.
    const toCandidate = (corners, sides, hint) => {
      const support = corners.map((p, k) => sideSupport(sides[k], p, corners[(k + 1) % 4]));
      return {
        quad: corners, corners, lines: sides, hint, borders: 0,
        area: Math.abs(polygonArea(corners)) / (w * h), shape: cornerQuality(corners),
        mean: (support[0] + support[1] + support[2] + support[3]) / 4, weakest: Math.min(...support)
      };
    };
    const hinted = hints.map(sidesOf);
    for (const sides of hinted) lines.push(...sides);
    for (const line of lines) measureSupport(line, maps, w, h);
    // Bildränder als Ersatzseiten, falls das Blatt angeschnitten ist.
    lines.push({ nx: 1, ny: 0, rho: 0, border: true });
    lines.push({ nx: 1, ny: 0, rho: w - 1, border: true });
    lines.push({ nx: 0, ny: 1, rho: 0, border: true });
    lines.push({ nx: 0, ny: 1, rho: h - 1, border: true });

    const scene = { rgb: image.rgb, luma, closed, width: w, height: h, ink: new Uint8Array(count) };
    for (let i = 0; i < count; i++) scene.ink[i] = closed[i] - luma[i] > 14 ? 1 : 0;
    scene.fine = cannyEdges(gaussianBlur(luma, w, h, 0.8), w, h, 5, 5);
    scene.unrest = gaussianBlur(scene.fine.magnitude.map((v) => Math.min(v, 12)), w, h, 1.5);
    scene.textEdges = listEdges(scene.fine, w, h, 7000);
    scene.sheetEdges = listEdges(maps[0], w, h, Infinity);

    const candidates = searchQuads(lines, w, h);
    hints.forEach((corners, index) => candidates.push(toCandidate(corners, hinted[index], true)));
    for (const candidate of candidates) candidate.features = describeCandidate(candidate, scene);
    // Ein gedruckter Rahmen ist oft deutlicher als die Blattkante: vom Rahmen aus nach außen weitersuchen.
    const promising = candidates.filter((c) => !c.hint).sort((a, b) => judge(b.features) - judge(a.features)).slice(0, 16);
    for (const inner of promising) {
      const corners = expandThroughMargins(inner.corners, scene);
      const moved = Math.max(...corners.map((p, i) => Math.hypot(p.x - inner.corners[i].x, p.y - inner.corners[i].y)));
      if (moved < 3 || cornerQuality(corners) <= 0) continue;
      const sides = sidesOf(corners);
      for (const side of sides) measureSupport(side, maps, w, h);
      const outer = toCandidate(corners, sides, false);
      outer.features = describeCandidate(outer, scene);
      candidates.push(outer);
    }
    markEnclosed(candidates);
    return { candidates, scene };
  }

  /**
   * Vollautomatische Dokumentenerkennung. Eingabe: RGBA-Pixel.
   * Das Modell bestimmt, was das Blatt ist und wo ein Falz liegt. Die Kantensuche
   * liefert dazu die genauen Linien, sofern sie dasselbe Blatt gefunden hat.
   * spread = false: nur das vorderste, zentralste Blatt.
   * spread = true:  bei aufgeschlagenen Büchern beide Seiten.
   * Bei Unklarheit bleibt das Bild ungeschnitten (found = false, reason gesetzt).
   */
  function detectDocument(rgba, width, height, spread, alone = false) {
    const fullFrame = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
    // Bleibt das Foto ungeschnitten, steht der beste Rahmen trotzdem als Vorschlag bereit.
    const uncut = (reason, confidence, suggestions = []) =>
      ({ corners: fullFrame, pages: [fullFrame], suggestions, confidence, found: false, reason });

    const { maps, area } = inspectPhoto(rgba, width, height);
    const found = locateSheets({ ...maps, pixelWidth: area.w * width, pixelHeight: area.h * height });
    if (!found) return uncut("none", 0);

    const image = downscale(rgba, width, height, DETECTION_SIZE);
    const w = image.width, h = image.height, diagonal = Math.hypot(w, h);
    const last = maps.size - 1;
    const toImage = (p) => ({
      x: (area.x + ((p.x + 0.5) / maps.size) * area.w) * w - 0.5,
      y: (area.y + ((p.y + 0.5) / maps.size) * area.h) * h - 0.5
    });
    const toMap = (p) => ({
      x: clamp((((p.x + 0.5) / w - area.x) / area.w) * maps.size - 0.5, 0, last),
      y: clamp((((p.y + 0.5) / h - area.y) / area.h) * maps.size - 0.5, 0, last)
    });
    const { candidates, scene } = findCandidates(image, w, h, found.pages.map((page) => page.quad.map(toImage)));
    const middle = { x: w / 2, y: h / 2 };
    const pages = found.pages.map((page) => {
      const rated = [];
      for (const candidate of candidates) {
        const match = page.rate(candidate.corners.map(toMap));
        if (match.value < page.value - 0.6) continue;
        const features = [...candidate.features, match.cost, match.overlap, match.support, match.weakest, candidate.hint ? 1 : 0];
        rated.push({ candidate, match, features, score: judge(features) });
      }
      rated.sort((a, b) => b.score - a.score);
      const best = pickByAgreement(rated);
      // Wie viel besser ist es als das beste deutlich andere Viereck?
      const other = rated.find((r) => Math.max(...r.candidate.corners.map((p, i) =>
        Math.hypot(p.x - best.candidate.corners[i].x, p.y - best.candidate.corners[i].y))) > diagonal * 0.04);
      const lead = other ? clamp(best.score - other.score, 0, 6) : 6;
      const corners = best.candidate.corners;
      const c = centerOf(corners);
      return {
        corners, best, rated,
        distance: containsPoint(corners, middle) ? -1 : Math.hypot(c.x - middle.x, c.y - middle.y),
        features: [
          best.match.overlap, best.match.support, best.match.weakest, page.overlap, found.certainty, lead / 6,
          clamp(best.score / 40, -1, 2), found.rival, found.isBook ? 1 : 0,
          corners.filter((p) => p.x < 3 || p.y < 3 || p.x > w - 4 || p.y > h - 4).length / 4, best.candidate.hint ? 1 : 0, 1
        ]
      };
    });
    pages.sort((a, b) => a.distance - b.distance);
    const chosen = spread ? pages : pages.slice(0, 1);
    // Links vor rechts, bei quer liegenden Büchern oben vor unten.
    if (chosen.length === 2) {
      const [a, b] = chosen.map((page) => centerOf(page.corners));
      const across = Math.abs(a.x - b.x) > Math.abs(a.y - b.y);
      if (across ? a.x > b.x : a.y > b.y) chosen.reverse();
    }
    // Das Kantenmodell sieht sich die vier Ränder in hoher Auflösung an und rückt sie zurecht.
    const view = openEdgeView(rgba, width, height, area, maps);
    const toView = (p) => ({
      x: (((p.x + 0.5) / w - area.x) / area.w) * EDGE_VIEW - 0.5, y: (((p.y + 0.5) / h - area.y) / area.h) * EDGE_VIEW - 0.5
    });
    const toShare = (p) => ({
      x: clamp(area.x + ((p.x + 0.5) / EDGE_VIEW) * area.w, 0, 1), y: clamp(area.y + ((p.y + 0.5) / EDGE_VIEW) * area.h, 0, 1)
    });
    for (const page of chosen) {
      const { best, second, start, unity } = settleByEdges(page, view, toView);
      page.refined = best.corners;
      page.second = second;
      page.other = readOtherwise(found, best.corners, (corners) => refineByEdges(view, orderCorners(corners.map(toImage).map(toView)), 3).corners);
      page.inner = readInner(view, best.corners);
      const { scores } = best;
      page.features.push((scores[0] + scores[1] + scores[2] + scores[3]) / 4, Math.min(...scores), 1 - sharedArea(start, best.corners), unity);
      page.confidence = estimateConfidence(page.features);
      page.shown = estimateConfidence(page.features, DISPLAY_WEIGHTS);
    }

    // Zwischen zwei losen Blättern bleibt ein Spalt, Buchseiten stoßen am Falz aneinander.
    const gap = pages.length === 2 ? measureGap(pages[0].corners, pages[1].corners) : 0;
    let confidence = Math.min(...chosen.map((page) => page.confidence));
    // Möglicher, aber nicht sicherer Falz in der Mitte: schneiden, aber zum Prüfen markieren.
    const { line } = found;
    if (line && !found.isBook && line.score > 0.3 && line.balance > 0.35) confidence = Math.min(confidence, 0.6);
    const loose = gap > GAP_LIMIT || (pages.length === 2 && isTableBetween(pages[0].corners, pages[1].corners, image));
    const result = chosen.map((page) => page.refined.map(toShare));
    if (found.rival > RIVAL_LIMIT || loose) {
      const settle = (page) => refineByEdges(view, orderCorners(page.quad.map(toImage).map(toView)), 3).corners;
      const outlines = alone ? [] : found.outlineSheets().map(settle).map((corners) => detectAlone(rgba, width, height, corners.map(toShare)));
      // Fast deckungsgleiche Rahmen sind dasselbe Blatt.
      const sheets = outlines.filter((one, i) => outlines.slice(0, i).every((other) => sharedArea(one, other) < 0.5)).slice(0, 4);
      // Lesereihenfolge: links vor rechts, bei untereinander liegenden Blättern oben vor unten.
      const centers = new Map(sheets.map((corners) => [corners, centerOf(corners)]));
      const spanX = Math.max(...sheets.map((c) => centers.get(c).x)) - Math.min(...sheets.map((c) => centers.get(c).x));
      const spanY = Math.max(...sheets.map((c) => centers.get(c).y)) - Math.min(...sheets.map((c) => centers.get(c).y));
      const across = spanX * w > spanY * h;
      sheets.sort((a, b) => (across ? centers.get(a).x - centers.get(b).x : centers.get(a).y - centers.get(b).y));
      return { ...uncut("several", Math.min(confidence, 0.39), [result.slice(0, 1)]), sheets: sheets.length > 1 ? sheets : [] };
    }
    if (confidence < 0.4) return uncut("unsure", confidence, [result.slice(0, 1)]);
    const doubtful = line && !found.isBook && line.score > 0.3 && line.balance > 0.35;
    const stacked = !found.isBook && liesOnPapers(rgba, width, height, result[0]);
    confidence = clamp(Math.min(...chosen.map((page) => page.shown)), 0.41, doubtful || stacked ? 0.6 : 1);

    // Erst der zweitbeste Rahmen, dann die andere Lesart des Falzes.
    const suggestions = chosen.map(({ second, other, inner }) => {
      const list = second ? [second] : [];
      for (const extra of [other, inner]) {
        if (extra && list.every((corners) => sharedArea(corners, extra) <= 0.92)) list.push(extra);
      }
      return list.map((corners) => corners.map(toShare));
    });
    return { corners: result[0], pages: result, suggestions, confidence, found: true, reason: found.isBook ? "book" : "" };
  }

  /**
   * Schaut an mindestens zwei Seiten Papier unter dem Blatt hervor? Dann kann der Rahmen das Blatt
   * darunter mit erfasst haben, und die Seite gehört zum Prüfen markiert. Verglichen wird die Farbe
   * dicht außerhalb des Rahmens mit dem Papier innen und dem Untergrund weiter draußen.
   */
  function liesOnPapers(rgba, width, height, corners) {
    const NEAR = 0.0225, FAR = 0.1, INSIDE = [-0.025, -0.04, -0.06], PLACES = 24, CONTRAST = 14;
    const h = computeHomography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
      corners.map((p) => ({ x: p.x * width, y: p.y * height })));
    /** Mittlere Farbe eines kleinen Flecks, null außerhalb des Fotos. */
    const colorAt = (u, v) => {
      const channels = [[], [], []];
      for (let j = -2; j <= 2; j++) {
        for (let i = -2; i <= 2; i++) {
          const a = u + i / 400, b = v + j / 400, scale = h[6] * a + h[7] * b + 1;
          const x = Math.round((h[0] * a + h[1] * b + h[2]) / scale), y = Math.round((h[3] * a + h[4] * b + h[5]) / scale);
          if (!(scale > 0) || x < 0 || y < 0 || x >= width || y >= height) return null;
          for (let c = 0; c < 3; c++) channels[c].push(rgba[(y * width + x) * 4 + c]);
        }
      }
      return channels.map((values) => values.sort((p, q) => p - q)[12]);
    };
    const sum = (color) => color[0] + color[1] + color[2];
    const distance = (a, b) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
    const shares = [0, 1, 2, 3].map((side) => {
      const at = (t, d) => (side === 0 ? colorAt(t, -d) : side === 1 ? colorAt(1 + d, t) : side === 2 ? colorAt(t, 1 + d) : colorAt(-d, t));
      let papers = 0;
      for (let k = 0; k < PLACES; k++) {
        const t = 0.04 + (0.92 * k) / (PLACES - 1);
        const near = at(t, NEAR), far = at(t, FAR), inside = INSIDE.map((d) => at(t, d));
        if (!near || !far || inside.includes(null)) continue;
        const paper = inside.reduce((best, color) => (sum(color) > sum(best) ? color : best));
        const contrast = distance(paper, far);
        if (contrast >= CONTRAST && distance(paper, near) < 0.3 * contrast) papers++;
      }
      return papers / PLACES;
    });
    return shares.filter((share) => share > 0.08).length >= 2 && Math.max(...shares) < 0.45;
  }

  /** Sieht sich ein einzelnes von mehreren Blättern noch einmal allein an, für genauere Kanten. */
  function detectAlone(rgba, width, height, corners) {
    const xs = corners.map((p) => p.x), ys = corners.map((p) => p.y);
    const extra = 0.05 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const x0 = Math.floor(clamp(Math.min(...xs) - extra, 0, 1) * width), x1 = Math.ceil(clamp(Math.max(...xs) + extra, 0, 1) * width);
    const y0 = Math.floor(clamp(Math.min(...ys) - extra, 0, 1) * height), y1 = Math.ceil(clamp(Math.max(...ys) + extra, 0, 1) * height);
    const w = x1 - x0, h = y1 - y0;
    if (w < 80 || h < 80) return corners;
    const part = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) part.set(rgba.subarray(((y + y0) * width + x0) * 4, ((y + y0) * width + x1) * 4), y * w * 4);
    const result = detectDocument(part, w, h, false, true);
    const own = result.found ? result.corners : result.suggestions[0] && result.suggestions[0][0];
    if (!own) return corners;
    const placed = own.map((p) => ({ x: (p.x * w + x0) / width, y: (p.y * h + y0) / height }));
    return sharedArea(placed, corners) > 0.65 ? placed : corners;
  }

  /**
   * Umschließt outer den Rahmen inner, ist dazwischen Papier und sind seine Kanten deutlicher,
   * dann ist outer das ganze Blatt und inner nur ein Teil davon.
   */
  function isLargerSheet(view, inner, outer) {
    const mean = (values) => values.reduce((sum, v) => sum + v, 0) / values.length;
    if (outer.trust < 0.1 * inner.trust || mean(outer.scores) < mean(inner.scores) - 0.02) return false;
    if (Math.min(...outer.scores) < Math.min(...inner.scores) + 0.08) return false;
    const size = view.mapSize, ratio = size / EDGE_VIEW;
    const [a, b] = [inner, outer].map(({ corners }) =>
      corners.map((p) => ({ x: (p.x + 0.5) * ratio - 0.5, y: (p.y + 0.5) * ratio - 0.5 })));
    let shared = 0, small = 0, large = 0, paper = 0;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const inA = containsPoint(a, { x, y }), inB = containsPoint(b, { x, y });
        if (inA) small++;
        if (inB) large++;
        if (inA && inB) shared++;
        else if (inB) paper += view.maps[0][y * size + x];
      }
    }
    const growth = large / Math.max(1, small);
    return shared > 0.96 * small && growth > 1.05 && growth < 1.3 && paper > 0.75 * (large - shared);
  }

  /** Die andere Lesart des Falzes: das ganze Blatt statt der Hälfte oder die mittigere Hälfte statt des Ganzen. */
  function readOtherwise(found, corners, settle) {
    if (!found.otherwise.length) return null;
    const middle = (EDGE_VIEW - 1) / 2;
    const options = found.otherwise.map((page) => settle(page.quad)).sort((a, b) => {
      const [p, q] = [centerOf(a), centerOf(b)];
      return Math.hypot(p.x - middle, p.y - middle) - Math.hypot(q.x - middle, q.y - middle);
    });
    return options.find((option) => sharedArea(option, corners) < 0.9) || null;
  }

  /**
   * Rückt bis zu vier deutlich verschiedene Vierecke auf die Blattkanten. Laufen mehrere davon auf
   * denselben Rahmen zu, gewinnt dieser. Der beste davon abweichende Rahmen wird zum Vorschlag.
   */
  function settleByEdges(page, view, toView) {
    const start = orderCorners(page.corners.map(toView));
    const tries = [{ start, score: page.best.score }];
    for (const { candidate, score } of page.rated.slice(0, 14)) {
      if (tries.length === 4) break;
      const corners = orderCorners(candidate.corners.map(toView));
      if (tries.every((other) => sharedArea(corners, other.start) < 0.93)) tries.push({ start: corners, score });
    }
    const top = page.rated[0].score;
    for (const one of tries) {
      Object.assign(one, refineByEdges(view, one.start, 3));
      one.trust = Math.exp((one.score - top) / 0.8);
    }
    const total = tries.reduce((sum, one) => sum + one.trust, 0);
    for (const one of tries) {
      one.unity = tries.reduce((sum, other) => sum + other.trust * sharedArea(one.corners, other.corners), 0) / total;
    }
    let best = tries.reduce((a, b) => (b.unity > a.unity + 1e-9 ? b : a));
    // Text geht vor: Ein farbiger Streifen teilt ein Blatt manchmal nur scheinbar.
    best = tries.find((one) => one !== best && isLargerSheet(view, best, one)) || best;
    const others = tries.filter((one) => sharedArea(one.corners, best.corners) < 0.95).sort((a, b) => b.trust - a.trust);
    return { best, second: others.length ? others[0].corners : null, start: best.start, unity: best.unity };
  }

  /**
   * Bei fast gleich guten Vierecken gewinnt nicht blind das erste, sondern das,
   * das mit den übrigen guten Vorschlägen am besten übereinstimmt.
   */
  function pickByAgreement(rated) {
    const close = rated.slice(0, 14);
    const trust = close.map((r) => Math.exp((r.score - close[0].score) / 0.8));
    let best = close[0], highest = -1;
    for (const one of close) {
      let sum = 0;
      close.forEach((two, i) => {
        if (trust[i] > 0.001) sum += trust[i] * sharedArea(one.candidate.corners, two.candidate.corners);
      });
      if (sum > highest + 1e-9) { highest = sum; best = one; }
    }
    return best;
  }

  /** Schnittfläche zweier konvexer Vierecke geteilt durch ihre gemeinsame Gesamtfläche. */
  function sharedArea(a, b) {
    let shape = a;
    for (let k = 0; k < 4 && shape.length; k++) {
      const p = b[k], q = b[(k + 1) % 4];
      const side = (r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
      const next = [];
      shape.forEach((r, i) => {
        const s = shape[(i + 1) % shape.length], dr = side(r), ds = side(s);
        if (dr >= 0) next.push(r);
        if ((dr >= 0) !== (ds >= 0)) {
          const t = dr / (dr - ds);
          next.push({ x: r.x + (s.x - r.x) * t, y: r.y + (s.y - r.y) * t });
        }
      });
      shape = next;
    }
    const common = shape.length > 2 ? Math.abs(polygonArea(shape)) : 0;
    return common / (Math.abs(polygonArea(a)) + Math.abs(polygonArea(b)) - common || 1);
  }

  /** Abstand der einander zugewandten Seiten zweier Vierecke, gemessen an ihrer Breite. */
  function measureGap(first, second) {
    const a = centerOf(first), b = centerOf(second);
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
    const along = (corners) => corners.map((p) => p.x * ux + p.y * uy).sort((p, q) => p - q);
    const near = along(first), far = along(second);
    return ((far[0] + far[1]) - (near[2] + near[3])) / 2 / length;
  }

  /**
   * Zwei lose Blätter dicht nebeneinander können wie ein Buch aussehen. Dann liegt
   * in einem der Vierecke neben dem vermeintlichen Falz ein Streifen Tisch: Er hat
   * die Farbe der Umgebung und nicht die des Papiers.
   */
  function isTableBetween(first, second, image) {
    const { width, height } = image;
    // Schrift ausblenden, damit nur Papier- und Tischfarbe übrig bleiben.
    const channels = [0, 1, 2].map((c) =>
      closeDarkDetails(Float32Array.from({ length: width * height }, (_, i) => image.rgb[i * 3 + c]), width, height, 2));
    const steps = (from, to, count) => Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));
    const median = (values) => values.sort((a, b) => a - b)[values.length >> 1];
    const typical = (colors) => [0, 1, 2].map((c) => median(colors.map((color) => color[c])));
    const hasStrip = (page, other) => {
      const target = centerOf(other);
      const away = page.map((p, i) => {
        const q = page[(i + 1) % 4];
        return Math.hypot((p.x + q.x) / 2 - target.x, (p.y + q.y) / 2 - target.y);
      });
      const side = away.indexOf(Math.min(...away));
      const turned = page.map((_, i) => page[(side + i) % 4]);
      // u läuft vom Falz zur Außenkante, v am Falz entlang.
      const h = computeHomography([{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 0 }], turned);
      if (!h) return false;
      const read = (u, v) => {
        const w = h[6] * u + h[7] * v + 1;
        const x = Math.round((h[0] * u + h[1] * v + h[2]) / w), y = Math.round((h[3] * u + h[4] * v + h[5]) / w);
        if (x < 0 || y < 0 || x >= width || y >= height) return null;
        return channels.map((channel) => channel[y * width + x]);
      };
      const around = [];
      for (const v of [-0.05, -0.03, 1.03, 1.05]) for (const u of steps(0.1, 0.9, 15)) around.push(read(u, v));
      for (const u of [1.03, 1.05]) for (const v of steps(0.08, 0.92, 40)) around.push(read(u, v));
      const outside = around.filter(Boolean);
      if (outside.length < 40) return false;
      const table = typical(outside);
      const rows = [];
      for (const v of steps(0.08, 0.92, 40)) {
        const inner = steps(0.35, 0.8, 12).map((u) => read(u, v)).filter(Boolean);
        if (inner.length < 6) continue;
        const paper = typical(inner);
        const step = table.map((value, c) => value - paper[c]);
        rows.push({ v, paper, step, square: step[0] ** 2 + step[1] ** 2 + step[2] ** 2 });
      }
      // Ohne deutlichen Unterschied zwischen Tisch und Papier ist keine Aussage möglich.
      if (rows.length < 20 || median(rows.map((row) => row.square)) < 45 * 45) return false;
      // Je Abstand zum Falz: 0 ist Papierfarbe, 1 ist Tischfarbe.
      const profile = steps(-0.02, 0.32, 35).map((u) => {
        const shares = [];
        for (const { v, paper, step, square } of rows) {
          const color = read(u, v);
          if (color) shares.push(color.reduce((sum, value, c) => sum + (value - paper[c]) * step[c], 0) / square);
        }
        const steady = shares.length > 10 && shares.filter((share) => share > 0.6).length > 0.7 * shares.length;
        return { steady, share: shares.length ? median(shares) : 0 };
      });
      // Der Schatten im Buchfalz läuft weich aus, ein Tischstreifen endet an der Blattkante schlagartig.
      let run = 0;
      for (let k = 0; k < profile.length; k++) {
        if (profile[k].steady) run++;
        else if (run >= 5 && profile.slice(k, k + 3).some((p) => p.share < 0.3)) return true;
        else run = 0;
      }
      return false;
    };
    return hasStrip(first, second) || hasStrip(second, first);
  }

  /* ---------- 1.4c Zweiter Blick für kleine Blätter (thorough) ---------- */

  /** Entfärbte Fassung: Ein kräftig roter Tisch sieht für das Modell sonst selbst wie ein Blatt aus. */
  function withoutColor(rgba) {
    const gray = new Uint8ClampedArray(rgba.length);
    for (let i = 0; i < rgba.length; i += 4) {
      gray[i] = gray[i + 1] = gray[i + 2] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
      gray[i + 3] = 255;
    }
    return gray;
  }

  /** Nur das Blattmodell, ohne Kantensuche: ein ungefährer Rahmen in Bildanteilen, dafür fünfmal so schnell. */
  function glance(rgba, width, height) {
    const { maps, area } = inspectPhoto(rgba, width, height);
    const found = locateSheets({ ...maps, pixelWidth: area.w * width, pixelHeight: area.h * height });
    if (!found) return null;
    const place = (page) => page.quad.map((p) => ({
      x: area.x + ((p.x + 0.5) / maps.size) * area.w, y: area.y + ((p.y + 0.5) / maps.size) * area.h
    }));
    const frames = found.pages.concat(found.otherwise).map(place);
    return { frame: frames[0], frames, outlines: () => found.outlineSheets().slice(0, 4).map(place) };
  }

  const TILES = [[0.5, 3], [0.3, 5]]; // Kantenlänge der Kacheln in Bildanteilen und Anzahl je Richtung, große zuerst

  /**
   * Sehr kleine Zettel gehen im Überblick unter. Das Modell sieht sich das Foto deshalb in überlappenden
   * Kacheln an und meldet Flächen, die ganz in einer Kachel liegen, die deutlichste zuerst.
   */
  function searchTiles(rgba, width, height, side, count) {
    const hits = [];
    for (let n = 0; n < count * count; n++) {
      const area = { x: ((n % count) * (1 - side)) / (count - 1), y: (Math.floor(n / count) * (1 - side)) / (count - 1), w: side, h: side };
      const { size, sheet } = runModel(rgba, width, height, area, [0]);
      const { labels, regions } = findRegions(sheet, size);
      for (const region of regions.slice(0, 2)) {
        if (region.area < size * size * 0.02 || region.certainty < 0.75) continue;
        const mask = labels.map((label) => (label === region.id ? 1 : 0));
        let inner = true;
        for (let i = 0; i < size && inner; i++) inner = !(mask[i] || mask[(size - 1) * size + i] || mask[i * size] || mask[i * size + size - 1]);
        const quad = inner && encloseWithQuad(mask, size);
        if (!quad) continue;
        // Ein Blatt füllt sein Viereck aus. Muster und Schatten tun das nicht.
        const solid = region.area / Math.max(1, Math.abs(polygonArea(quad)));
        if (solid < 0.8) continue;
        const frame = quad.map((p) => ({ x: area.x + ((p.x + 0.5) / size) * side, y: area.y + ((p.y + 0.5) / size) * side }));
        const known = hits.find((hit) => sharedArea(hit.frame, frame) > 0.6);
        if (known) known.votes += region.certainty * solid;
        else hits.push({ frame, votes: region.certainty * solid });
      }
    }
    return hits.sort((a, b) => b.votes - a.votes);
  }

  /** Volle Erkennung auf einem Ausschnitt um den Rahmen. Ergebnis in Bildanteilen des ganzen Fotos, null ohne Blatt. */
  function detectAround(rgba, width, height, frame, margin) {
    const xs = frame.map((p) => p.x * width), ys = frame.map((p) => p.y * height);
    const extra = margin * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const x0 = Math.floor(clamp(Math.min(...xs) - extra, 0, width)), x1 = Math.ceil(clamp(Math.max(...xs) + extra, 0, width));
    const y0 = Math.floor(clamp(Math.min(...ys) - extra, 0, height)), y1 = Math.ceil(clamp(Math.max(...ys) + extra, 0, height));
    const w = x1 - x0, h = y1 - y0;
    if (w < 60 || h < 60) return null;
    const part = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) part.set(rgba.subarray(((y + y0) * width + x0) * 4, ((y + y0) * width + x1) * 4), y * w * 4);
    const result = detectDocument(part, w, h, false, true);
    const place = (corners) => corners.map((p) => ({ x: (p.x * w + x0) / width, y: (p.y * h + y0) / height }));
    const corners = frameOf(result);
    return corners && { corners: place(corners), found: result.found, confidence: result.confidence,
      suggestions: result.found ? (result.suggestions[0] || []).map(place) : [] };
  }

  /** Der Rahmen eines Ergebnisses, auch wenn das Foto aus Unsicherheit ungeschnitten blieb. */
  function frameOf(result) {
    return result.found ? result.corners : (result.suggestions[0] && result.suggestions[0][0]) || null;
  }

  const WHOLE = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  const DOUBT = 0.6; // höchste Sicherheit bei Widerspruch: Die Seite steht dann auf „Bitte prüfen“

  /**
   * Gründliche Erkennung (thorough) für Bons, Rechnungen und Verträge. Zuerst läuft die normale Erkennung.
   * Dann sieht das Blattmodell eine entfärbte Fassung an:
   *  - Kommt ungefähr derselbe Rahmen heraus, bleibt das Ergebnis unverändert. So ist es bei fast allen
   *    großen Blättern, und es kostet nur ein Fünftel mehr Zeit.
   *  - Sonst folgt eine volle Erkennung auf dem Ausschnitt um den neuen Rahmen. Bleibt auch sie unsicher,
   *    suchen Kacheln nach sehr kleinen Zetteln.
   * Ersetzt wird der erste Rahmen nur durch einen deutlich sichereren. Er bleibt als Vorschlag erhalten.
   * check: "same" = beide Blicke einig, "replaced" = zweiter Blick gewinnt, "doubt" = Widerspruch, bitte prüfen.
   */
  /**
   * Liegt auf dem Blatt nur ein Gegenstand, etwa eine Schachtel? Dann ist die Fläche ringsum heller als er und
   * farblos wie Papier, und außerhalb des großen Rahmens geht der Untergrund deutlich anders weiter.
   */
  function isObjectOnSheet(rgba, width, height, sheet, object) {
    if (!object.every((p) => containsPoint(sheet, p))) return false;
    const tones = { ring: [], object: [], outside: [] }, colors = [];
    const middle = centerOf(sheet), wide = sheet.map((p) => ({ x: middle.x + (p.x - middle.x) * 1.12, y: middle.y + (p.y - middle.y) * 1.12 }));
    for (let j = 0; j < 160; j++) for (let i = 0; i < 160; i++) {
      const p = { x: (i + 0.5) / 160, y: (j + 0.5) / 160 };
      if (!containsPoint(wide, p)) continue;
      const at = (Math.floor(p.y * height) * width + Math.floor(p.x * width)) * 4, r = rgba[at], g = rgba[at + 1], b = rgba[at + 2];
      const place = containsPoint(object, p) ? "object" : containsPoint(sheet, p) ? "ring" : "outside";
      tones[place].push(0.299 * r + 0.587 * g + 0.114 * b);
      if (place === "ring") colors.push(Math.max(r, g, b) - Math.min(r, g, b));
    }
    if (tones.ring.length < 200 || tones.object.length < 60 || tones.outside.length < 60) return false;
    const ring = median(tones.ring), similar = tones.ring.filter((v) => Math.abs(v - ring) < 28).length / tones.ring.length;
    return ring > median(tones.object) + 10 && similar > 0.7 && median(colors) < 34 && Math.abs(ring - median(tones.outside)) > 30;
  }

  function detectThoroughly(rgba, width, height, spread) {
    const first = detectDocument(rgba, width, height, spread);
    const own = frameOf(first);
    const size = (corners) => Math.abs(polygonArea(corners));
    // Bons, Rechnungen und Verträge sind keine Bücher. Was wie ein Falz aussieht, ist hier meist ein Knick oder eine
    // gedruckte Trennlinie auf einem querliegenden Blatt. Darum gilt das ganze Blatt, die Hälfte bleibt als Vorschlag.
    if (!spread && first.reason === "book" && own) {
      const whole = (first.suggestions[0] || []).find((frame) => size(frame) > 1.25 * size(own) && containsPoint(frame, centerOf(own)));
      if (whole) return { ...first, corners: whole, pages: [whole], suggestions: [[own, ...first.suggestions[0].filter((frame) => frame !== whole)].slice(0, 3)],
        confidence: Math.min(first.confidence, DOUBT), reason: "", check: "doubt" };
    }
    // Doppelseiten und mehrere einzeln gefundene Blätter bleiben, wie sie sind.
    if (first.pages.length > 1 || (first.sheets && first.sheets.length > 1)) return { ...first, check: "same" };

    const gray = withoutColor(rgba);
    const quick = glance(gray, width, height);
    const agree = own && quick ? Math.max(...quick.frames.map((frame) => sharedArea(own, frame))) : 0;
    const isWhole = !own || size(own) > 0.9;
    const unsure = !first.found || first.confidence < 0.7;

    const isStrong = (look) => Boolean(look && look.found && look.confidence >= 0.9 && size(look.corners) < 0.35);
    let other = null;
    if (agree >= 0.85) {
      // Einig. Ein kleines Blatt bekommt trotzdem einen Blick aus der Nähe, sofern es nicht ganz sicher ist.
      if (size(own) < 0.2 && first.confidence < 0.9) {
        other = detectAround(gray, width, height, own, 0.3);
        if (!other) return { ...first, check: "same" };
        if (sharedArea(other.corners, own) > 0.9) {
          // Auch aus der Nähe derselbe Rahmen: Dann ist er sicherer, als der erste Blick meinte.
          if (!isStrong(other) || !unsure) return { ...first, check: "same" };
          return { corners: other.corners, pages: [other.corners], suggestions: [other.suggestions], confidence: other.confidence, found: true, reason: "", check: "same" };
        }
      } else if (!(isWhole && unsure)) return { ...first, check: "same" };
    } else if (quick) {
      other = detectAround(gray, width, height, quick.frame, 0.3);
      // Liegen daneben noch andere Zettel, die die erste Erkennung übersehen hat? Dann bekommt jeder seinen Rahmen.
      const sheets = isStrong(other) && (isWhole || !first.found) ? [other.corners] : [];
      for (const frame of sheets.length ? quick.outlines() : []) {
        if (sharedArea(frame, other.corners) > 0.1) continue;
        const look = detectAround(gray, width, height, frame, 0.3);
        if (isStrong(look) && sheets.every((known) => sharedArea(known, look.corners) < 0.5)) sheets.push(look.corners);
      }
      if (sheets.length > 1) {
        const spanOf = (key) => { const list = sheets.map((corners) => centerOf(corners)[key]); return Math.max(...list) - Math.min(...list); };
        const key = spanOf("x") * width > spanOf("y") * height ? "x" : "y";
        sheets.sort((a, b) => centerOf(a)[key] - centerOf(b)[key]);
        return { corners: WHOLE, pages: [WHOLE], suggestions: [sheets.slice(0, 1)], sheets, confidence: 0.39, found: false, reason: "several", check: "replaced" };
      }
    }
    if (!isStrong(other) && (isWhole || unsure || size(own) > 0.35)) {
      for (const [side, count] of TILES) {
        const hits = searchTiles(gray, width, height, side, count).slice(0, 1);
        const seen = hits.map((hit) => detectAround(gray, width, height, hit.frame, 0.3)).filter(isStrong)
          .sort((a, b) => b.confidence - a.confidence);
        if (seen.length) { other = seen[0]; break; }
      }
    }
    if (!other) return { ...first, check: agree >= 0.85 ? "same" : "doubt" };
    if (own && size(own) < 0.9 && size(own) < 0.5 * size(other.corners) && size(other.corners) < 0.9 && isObjectOnSheet(rgba, width, height, other.corners, own)) {
      return { corners: other.corners, pages: [other.corners], suggestions: [[own, ...other.suggestions].slice(0, 3)], confidence: Math.min(Math.max(other.confidence, 0.41), DOUBT), found: true, reason: "", check: "replaced" };
    }
    if (first.found && size(own) < 0.9 && size(other.corners) < 0.5 * size(own) && isObjectOnSheet(rgba, width, height, own, other.corners)) {
      return { ...first, suggestions: [[other.corners, ...(first.suggestions[0] || [])].slice(0, 3)], confidence: Math.min(first.confidence, DOUBT), check: "doubt" };
    }

    const small = isStrong(other) && (!own || size(other.corners) < 0.5 * size(own));
    const better = other.found && size(other.corners) < 0.9 && other.confidence > (first.found ? first.confidence : 0.4) + 0.1;
    const replaced = small || better;
    // Der jeweils andere Rahmen und dessen Vorschläge stehen zur Auswahl.
    const chosen = replaced ? other.corners : own;
    const list = [];
    const offered = replaced ? [own, ...other.suggestions] : [...(first.found ? first.suggestions[0] || [] : own ? [own] : []), other.corners, ...other.suggestions];
    for (const corners of offered) {
      if (corners && (!(replaced || first.found) || sharedArea(corners, chosen) <= 0.92) && list.every((known) => sharedArea(known, corners) <= 0.92)) list.push(corners);
    }
    if (replaced) {
      // Hielt der erste Blick das ganze Foto für das Blatt, hat er schlicht nichts gefunden. Alles andere ist ein Widerspruch.
      const confidence = small && isWhole ? other.confidence : Math.min(other.confidence, DOUBT);
      return { corners: chosen, pages: [chosen], suggestions: [list.slice(0, 3)], confidence, found: true, reason: "", check: "replaced" };
    }
    const doubtful = agree < 0.75 || size(own) < 0.2;
    return { ...first, suggestions: [list.slice(0, 3)], confidence: doubtful ? Math.min(first.confidence, DOUBT) : first.confidence, check: doubtful ? "doubt" : "same" };
  }

  /** Wahrscheinlichkeit, dass der Zuschnitt stimmt; an von Hand geprüften Fotos eingestellt. */
  function estimateConfidence(features, weights = CONFIDENCE_WEIGHTS) {
    let sum = 0;
    for (let i = 0; i < features.length; i++) sum += features[i] * weights[i];
    return 1 / (1 + Math.exp(-sum));
  }

  /* ---------- 1.5 Seitenverhältnis und Ausgabegröße ---------- */

  /** Dreht die Eckenreihenfolge, sodass die Ausgabe um 90°-Schritte im Uhrzeigersinn gedreht ist. */
  function rotateCorners(corners, quarterTurns) {
    return [0, 1, 2, 3].map((i) => corners[(i - quarterTurns + 8) % 4]);
  }

  /**
   * Schätzt das wahre Verhältnis Breite zu Höhe des fotografierten Blatts.
   * Verfahren nach Zhang und He: Aus den Fluchtpunkten des Vierecks folgt die
   * Brennweite und daraus das unverzerrte Seitenverhältnis.
   */
  function estimateAspect(corners, imageWidth, imageHeight) {
    const cx = imageWidth / 2, cy = imageHeight / 2;
    const p = corners.map((c) => [c.x * imageWidth - cx, c.y * imageHeight - cy, 1]);
    const [m1, m2, m4, m3] = p;
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const width = (Math.hypot(m2[0] - m1[0], m2[1] - m1[1]) + Math.hypot(m4[0] - m3[0], m4[1] - m3[1])) / 2;
    const height = (Math.hypot(m3[0] - m1[0], m3[1] - m1[1]) + Math.hypot(m4[0] - m2[0], m4[1] - m2[1])) / 2;
    const simple = width / Math.max(1, height);

    const denominator2 = dot(cross(m2, m4), m3);
    const denominator3 = dot(cross(m3, m4), m2);
    if (Math.abs(denominator2) < 1e-6 || Math.abs(denominator3) < 1e-6) return simple;
    const k2 = dot(cross(m1, m4), m3) / denominator2;
    const k3 = dot(cross(m1, m4), m2) / denominator3;
    const n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 - 1];
    const n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 - 1];

    const longSide = Math.max(imageWidth, imageHeight);
    let focal = longSide * 0.76; // typische Hauptkamera von iPhone und iPad
    if (Math.abs(n2[2]) > 0.04 && Math.abs(n3[2]) > 0.04) {
      const squared = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
      if (squared > 0) {
        const candidate = Math.sqrt(squared);
        if (candidate > longSide * 0.55 && candidate < longSide * 2.5) focal = candidate;
      }
    }
    const f2 = focal * focal;
    const a = Math.sqrt((n2[0] * n2[0] + n2[1] * n2[1]) / f2 + n2[2] * n2[2]);
    const b = Math.sqrt((n3[0] * n3[0] + n3[1] * n3[1]) / f2 + n3[2] * n3[2]);
    const aspect = a / b;
    return isFinite(aspect) && aspect > 0 ? aspect : simple;
  }

  /**
   * Legt Format und Pixelgröße der entzerrten Seite fest.
   * format: "auto", "portrait" oder "landscape". corners sind bereits gedreht.
   * widening: So viel breiter ist die Seite, wenn sie glattgezogen ist.
   */
  function planOutput(corners, imageWidth, imageHeight, format, dpi, allowUpscale, widening = 1, shape = null) {
    const isFullFrame = corners.every((c) =>
      (c.x < 0.002 || c.x > 0.998) && (c.y < 0.002 || c.y > 0.998));
    let ratio;
    let isA4 = true;
    if (format === "portrait") ratio = 1 / A4_RATIO;
    else if (format === "landscape") ratio = A4_RATIO;
    else {
      const measured = isFullFrame
        ? edgeLength(corners, 0, 1, imageWidth, imageHeight) / edgeLength(corners, 1, 2, imageWidth, imageHeight)
        : estimateAspect(corners, imageWidth, imageHeight) * widening;
      const long = measured >= 1 ? measured : 1 / measured;
      // Karten und Fotos haben ein festes Seitenverhältnis (shape: von, bis). Es gilt nur, wenn die Messung dazu passt.
      const isShaped = Boolean(shape) && !isFullFrame && long > shape[0] / 1.12 && long < shape[1] * 1.12;
      isA4 = !isShaped && !isFullFrame && long > A4_RATIO / 1.2 && long < A4_RATIO * 1.2;
      if (isShaped) ratio = clamp(long, shape[0], shape[1]) ** (measured >= 1 ? 1 : -1);
      else if (isA4) ratio = measured >= 1 ? A4_RATIO : 1 / A4_RATIO;
      else ratio = clamp(measured, 0.12, 8);
    }
    const landscape = ratio > 1;
    const pageWidth = (landscape ? 297 : 210) / 25.4;
    const pageHeight = (landscape ? 210 : 297) / 25.4;
    let inchesWide = pageWidth;
    let inchesHigh = pageWidth / ratio;
    if (inchesHigh > pageHeight) {
      inchesHigh = pageHeight;
      inchesWide = pageHeight * ratio;
    }
    let width = inchesWide * dpi;
    let height = inchesHigh * dpi;
    if (!allowUpscale) {
      const sourceWidth = Math.max(
        edgeLength(corners, 0, 1, imageWidth, imageHeight), edgeLength(corners, 3, 2, imageWidth, imageHeight));
      const sourceHeight = Math.max(
        edgeLength(corners, 1, 2, imageWidth, imageHeight), edgeLength(corners, 0, 3, imageWidth, imageHeight));
      const scale = Math.min(1, Math.max(sourceWidth / width, sourceHeight / height));
      width *= scale;
      height *= scale;
    }
    return {
      width: Math.max(16, Math.round(width)),
      height: Math.max(16, Math.round(height)),
      landscape,
      isA4,
      ratio
    };
  }

  function edgeLength(corners, i, j, imageWidth, imageHeight) {
    return Math.hypot((corners[i].x - corners[j].x) * imageWidth, (corners[i].y - corners[j].y) * imageHeight);
  }

  /* ---------- 1.6 Perspektiv-Entzerrung ---------- */

  /** Löst das 8x8-Gleichungssystem für die 3x3-Homographie (Ziel nach Quelle). */
  function computeHomography(from, to) {
    const m = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = from[i];
      const { x: u, y: v } = to[i];
      m.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      m.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let column = 0; column < 8; column++) {
      let pivot = column;
      for (let r = column + 1; r < 8; r++) {
        if (Math.abs(m[r][column]) > Math.abs(m[pivot][column])) pivot = r;
      }
      if (Math.abs(m[pivot][column]) < 1e-12) return null;
      const swap = m[column]; m[column] = m[pivot]; m[pivot] = swap;
      for (let r = 0; r < 8; r++) {
        if (r === column) continue;
        const factor = m[r][column] / m[column][column];
        if (factor === 0) continue;
        for (let c = column; c < 9; c++) m[r][c] -= factor * m[column][c];
      }
    }
    const h = new Float64Array(9);
    for (let i = 0; i < 8; i++) h[i] = m[i][8] / m[i][i];
    h[8] = 1;
    return h;
  }

  /** Entzerrt das Viereck mit bilinearer Interpolation in ein Rechteck. */
  function warpPerspective(source, sourceWidth, sourceHeight, corners, outWidth, outHeight) {
    const out = new Uint8ClampedArray(outWidth * outHeight * 4);
    // Einheitsquadrat als Ziel hält das Gleichungssystem numerisch stabil.
    const h = computeHomography(
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
      corners.map((c) => ({ x: c.x * sourceWidth, y: c.y * sourceHeight }))
    );
    if (!h) {
      out.fill(255);
      return out;
    }
    // Beim Verkleinern mehrere Proben je Pixel mitteln, sonst flimmert Schrift.
    const shrink = Math.max(
      edgeLength(corners, 0, 1, sourceWidth, sourceHeight) / outWidth,
      edgeLength(corners, 3, 2, sourceWidth, sourceHeight) / outWidth,
      edgeLength(corners, 1, 2, sourceWidth, sourceHeight) / outHeight,
      edgeLength(corners, 0, 3, sourceWidth, sourceHeight) / outHeight
    );
    const samples = clamp(Math.ceil(shrink - 0.35), 1, 4);
    const weight = 1 / (samples * samples);
    const maxX = sourceWidth - 1, maxY = sourceHeight - 1;
    const stride = sourceWidth * 4;
    const stepX = 1 / (outWidth * samples);
    const accumulator = new Float32Array(outWidth * 3);

    for (let y = 0; y < outHeight; y++) {
      accumulator.fill(0);
      for (let sy = 0; sy < samples; sy++) {
        const v = (y + (sy + 0.5) / samples) / outHeight;
        let px = h[1] * v + h[2] + h[0] * stepX * 0.5;
        let py = h[4] * v + h[5] + h[3] * stepX * 0.5;
        let pw = h[7] * v + h[8] + h[6] * stepX * 0.5;
        const dx = h[0] * stepX, dy = h[3] * stepX, dw = h[6] * stepX;
        for (let x = 0, t = 0; x < outWidth; x++, t += 3) {
          for (let sx = 0; sx < samples; sx++) {
            let u = px / pw - 0.5;
            let w = py / pw - 0.5;
            px += dx; py += dy; pw += dw;
            if (!(u > 0)) u = 0; else if (u > maxX) u = maxX;
            if (!(w > 0)) w = 0; else if (w > maxY) w = maxY;
            const x0 = u | 0, y0 = w | 0;
            const fx = u - x0, fy = w - y0;
            const a = y0 * stride + x0 * 4;
            const b = x0 < maxX ? a + 4 : a;
            const down = y0 < maxY ? stride : 0;
            const c = a + down, d = b + down;
            const w11 = fx * fy, w10 = fx - w11, w01 = fy - w11, w00 = 1 - fx - w01;
            accumulator[t] += source[a] * w00 + source[b] * w10 + source[c] * w01 + source[d] * w11;
            accumulator[t + 1] += source[a + 1] * w00 + source[b + 1] * w10 + source[c + 1] * w01 + source[d + 1] * w11;
            accumulator[t + 2] += source[a + 2] * w00 + source[b + 2] * w10 + source[c + 2] * w01 + source[d + 2] * w11;
          }
        }
      }
      let o = y * outWidth * 4;
      for (let t = 0; t < accumulator.length; t += 3, o += 4) {
        out[o] = accumulator[t] * weight;
        out[o + 1] = accumulator[t + 1] * weight;
        out[o + 2] = accumulator[t + 2] * weight;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  /* ---------- 1.6b Gewölbte Seiten glattziehen ----------
   * Eine Wölbung ("bend") beschreibt, wie weit das Papier von den geraden
   * Verbindungen seiner Ecken abweicht. Alle Werte sind Anteile der Seite:
   *   top, bottom  senkrechte Abweichung entlang der Ober- und Unterkante
   *   along        Lage im Foto zu jeder Stelle des flachen Papiers
   *   turned       true: Die Zeilen laufen im Foto senkrecht
   *   stretch      wahre Breite im Verhältnis zur sichtbaren Breite
   * Bezug sind immer die ungedrehten Ecken der Seite.
   * ------------------------------------------------------ */

  const BEND_STEPS = 25;        // Stützstellen quer über die Seite
  const FLATTEN_SIZE = 1000;    // lange Seite der Arbeitsfassung
  const FLATTEN_MARGIN = 0.07;  // Rand um die Seite, in dem Kanten gesucht werden

  /** Wert einer Kurve mit gleichmäßig verteilten Stützstellen an der Stelle t (0 bis 1). */
  function curveAt(curve, t) {
    const position = clamp(t, 0, 1) * (curve.length - 1);
    const i = Math.min(curve.length - 2, position | 0);
    return curve[i] + (curve[i + 1] - curve[i]) * (position - i);
  }

  /** Stelle des Fotos (Anteile der Seite) zu einer Stelle des flachen Papiers. */
  function bendPoint(bend, u, v) {
    const x = curveAt(bend.along, u);
    return { x, y: v + (1 - v) * curveAt(bend.top, x) + v * curveAt(bend.bottom, x) };
  }

  /** Löst ein symmetrisches, positiv definites Gleichungssystem (Cholesky). */
  function solveSymmetric(a, b, n) {
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        let sum = a[i * n + j];
        for (let k = 0; k < j; k++) sum -= a[i * n + k] * a[j * n + k];
        a[i * n + j] = i === j ? Math.sqrt(Math.max(sum, 1e-12)) : sum / a[j * n + j];
      }
    }
    const x = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let sum = b[i];
      for (let k = 0; k < i; k++) sum -= a[i * n + k] * x[k];
      x[i] = sum / a[i * n + i];
    }
    for (let i = n - 1; i >= 0; i--) {
      let sum = x[i];
      for (let k = i + 1; k < n; k++) sum -= a[k * n + i] * x[k];
      x[i] = sum / a[i * n + i];
    }
    return x;
  }

  /**
   * Bestimmt Ober- und Unterkurve aus Messungen (gewichtete kleinste Quadrate mit
   * Glättung, Ausreißer verlieren in mehreren Runden ihr Gewicht).
   * steps:  { i, j, v, value, weight }  Höhenunterschied der Zeilen zwischen zwei Stützstellen
   * points: { i, side, value, weight }  Lage der Papierkante, side 0 = oben, 1 = unten
   */
  function fitCurves(steps, points, smoothness) {
    const n = BEND_STEPS, size = 2 * n + 2;
    // Unbekannte: Oberkurve, Unterkurve und eine allgemeine Schräglage der Zeilen.
    let solution = new Float64Array(size);
    const rows = [];
    for (const s of steps) {
      const run = (s.j - s.i) / (n - 1);
      rows.push({
        cells: [[s.j, 1 - s.v], [s.i, s.v - 1], [n + s.j, s.v], [n + s.i, -s.v], [2 * n, run], [2 * n + 1, run * (s.v - 0.5)]],
        value: s.value, weight: s.weight, limit: 0.0035
      });
    }
    for (const p of points) rows.push({ cells: [[p.side * n + p.i, 1]], value: p.value, weight: p.weight, limit: 0.006 });
    let mass = 0;
    for (const r of rows) mass += r.weight;
    if (mass <= 0) return null;
    for (let round = 0; round < 6; round++) {
      const a = new Float64Array(size * size), b = new Float64Array(size);
      const add = (cells, value, weight) => {
        for (const [i, p] of cells) {
          b[i] += weight * p * value;
          for (const [j, q] of cells) a[i * size + j] += weight * p * q;
        }
      };
      for (const r of rows) {
        let error = -r.value;
        for (const [i, p] of r.cells) error += p * solution[i];
        const trust = round === 0 ? 1 : 1 / (1 + (error / r.limit) ** 2) ** 2;
        add(r.cells, r.value, r.weight * trust);
      }
      const smooth = smoothness * mass;
      for (let k = 1; k < n - 1; k++) {
        for (const o of [0, n]) add([[o + k - 1, 1], [o + k, -2], [o + k + 1, 1]], 0, smooth);
        // Ober- und Unterkante gehören zum selben Papier und verlaufen ähnlich.
        add([[k - 1, 1], [k, -2], [k + 1, 1], [n + k - 1, -1], [n + k, 2], [n + k + 1, -1]], 0, smooth * 0.5);
      }
      // Die Ecken bleiben, wo sie sind.
      for (const i of [0, n - 1, n, 2 * n - 1]) add([[i, 1]], 0, mass * 100);
      add([[2 * n, 1]], 0, mass * 1e-4);
      add([[2 * n + 1, 1]], 0, mass * 1e-4);
      solution = solveSymmetric(a, b, size);
    }
    return { top: solution.slice(0, n), bottom: solution.slice(n, 2 * n), tilt: solution[2 * n], twist: solution[2 * n + 1] };
  }

  /** Senkrechte Abweichung an der Stelle u, v (auch außerhalb der Seite). */
  const bendOffset = (fit, u, v) => (1 - v) * curveAt(fit.top, u) + v * curveAt(fit.bottom, u);

  /**
   * Zeilenprofile: je Stützstelle die Tinte in einem schmalen senkrechten Streifen,
   * entlang der bisher geschätzten Wölbung abgelesen.
   */
  function inkProfiles(page, fit) {
    const { ink, width, height, left, top, pageWidth, pageHeight } = page;
    const n = BEND_STEPS, half = Math.max(2, Math.round(pageWidth / (n - 1) / 2));
    const profiles = [];
    for (let i = 0; i < n; i++) {
      const profile = new Float32Array(pageHeight);
      for (let k = -half; k < half; k++) {
        const u = (i / (n - 1)) + (k + 0.5) / pageWidth;
        const x = Math.round(left + u * pageWidth);
        if (u < 0 || u > 1 || x < 0 || x >= width) continue;
        const a = fit ? curveAt(fit.top, u) + fit.tilt * u - fit.twist * 0.5 * u : 0;
        const b = fit ? curveAt(fit.bottom, u) + fit.tilt * u + fit.twist * 0.5 * u : 0;
        for (let y = 0; y < pageHeight; y++) {
          const v = y / pageHeight;
          const at = top + y + ((1 - v) * a + v * b) * pageHeight;
          const y0 = Math.floor(at), f = at - y0;
          if (y0 < 0 || y0 >= height - 1) continue;
          profile[y] += (ink[y0 * width + x] * (1 - f) + ink[(y0 + 1) * width + x] * f) / (2 * half);
        }
      }
      profiles.push(profile);
    }
    return profiles;
  }

  /** Wie stark sind die Zeilen voneinander getrennt? Glatte Zeilen ergeben hohe, schmale Spitzen. */
  function lineSharpness(profiles) {
    const n = profiles.length, length = profiles[0].length, span = 8;
    let sum = 0;
    for (let i = 0; i + span <= n; i += span / 2) {
      for (let start = 0; start + 60 <= length; start += 30) {
        let mean = 0, square = 0;
        for (let y = start; y < start + 60; y++) {
          let value = 0;
          for (let k = i; k < i + span; k++) value += profiles[k][y];
          mean += value;
          square += value * value;
        }
        sum += square / 60 - (mean / 60) ** 2;
      }
    }
    return sum;
  }

  /** Vergleicht die Profile benachbarter Streifen: Um wie viel steigt oder fällt die Zeile? */
  function measureSteps(profiles, fit, reach) {
    const n = profiles.length, length = profiles[0].length, half = Math.round(length * 0.032);
    const steps = [];
    const scores = new Float32Array(2 * reach + 1);
    for (let gap = 1; gap <= 2; gap++) {
      for (let i = 0; i + gap < n; i++) {
        const a = profiles[i], b = profiles[i + gap];
        for (let c = half + reach; c < length - half - reach; c += Math.round(half * 0.7)) {
          let ma = 0;
          for (let y = c - half; y <= c + half; y++) ma += a[y];
          ma /= 2 * half + 1;
          let va = 0;
          for (let y = c - half; y <= c + half; y++) va += (a[y] - ma) ** 2;
          if (va < half * 2) continue;
          let best = -1, second = -1;
          for (let s = -reach; s <= reach; s++) {
            let mb = 0, vb = 0, ab = 0;
            for (let y = c - half + s; y <= c + half + s; y++) mb += b[y];
            mb /= 2 * half + 1;
            for (let y = c - half; y <= c + half; y++) { const q = b[y + s] - mb; vb += q * q; ab += q * (a[y] - ma); }
            scores[s + reach] = vb < half * 2 ? 0 : ab / Math.sqrt(va * vb);
            if (best < 0 || scores[s + reach] > scores[best]) best = s + reach;
          }
          // Ein zweiter, ähnlich guter Treffer (Nachbarzeile) macht die Messung unsicher.
          for (let k = 1; k < 2 * reach; k++) {
            if (Math.abs(k - best) > 3 && scores[k] > scores[k - 1] && scores[k] >= scores[k + 1] && (second < 0 || scores[k] > scores[second])) second = k;
          }
          if (best === 0 || best === 2 * reach || scores[best] < 0.55) continue;
          const l = scores[best - 1], m = scores[best], r = scores[best + 1];
          const shift = best - reach + (l - r) / (2 * (l - 2 * m + r) || 1);
          const doubt = second < 0 ? 0 : Math.max(0, scores[second]);
          const v = c / length;
          const known = fit
            ? bendOffset(fit, (i + gap) / (n - 1), v) - bendOffset(fit, i / (n - 1), v) + (gap / (n - 1)) * (fit.tilt + fit.twist * (v - 0.5))
            : 0;
          steps.push({ i, j: i + gap, v, value: shift / length + known, weight: ((scores[best] - 0.5) * 2) ** 2 * (1 - 0.7 * doubt) / gap });
        }
      }
    }
    return steps;
  }

  /**
   * Sucht die Papierkante oben oder unten als durchgehenden Weg mit dem stärksten
   * Helligkeitssprung. guess ist der Verlauf, den die Textzeilen erwarten lassen.
   */
  function traceEdge(page, side, guess, reach) {
    const { luma, width, height, left, top, pageWidth, pageHeight } = page;
    const columns = 73, rows = 2 * reach + 1;
    const inward = side === 0 ? 1 : -1;
    const base = top + side * pageHeight;
    const read = (x, y) => luma[clamp(Math.round(y), 0, height - 1) * width + clamp(Math.round(x), 0, width - 1)];
    const jump = new Float32Array(columns * rows);
    for (let c = 0; c < columns; c++) {
      const u = 0.015 + (c / (columns - 1)) * 0.97;
      const x = left + u * pageWidth, y0 = base + (guess ? curveAt(guess, u) * pageHeight : 0);
      for (let r = 0; r < rows; r++) {
        const y = y0 + (r - reach);
        if (y < 4 || y > height - 5) continue;
        let inside = 0, outside = 0;
        for (let k = 1; k <= 4; k++) {
          for (const d of [-3, 0, 3]) { inside += read(x + d, y + inward * (k + 0.5)); outside += read(x + d, y - inward * (k + 0.5)); }
        }
        jump[c * rows + r] = (inside - outside) / 12;
      }
    }
    // Papier ist meist heller als der Untergrund, selten umgekehrt.
    let best = null;
    for (const sign of [1, -1]) {
      const cost = new Float32Array(columns * rows), from = new Int8Array(columns * rows);
      for (let c = 0; c < columns; c++) {
        for (let r = 0; r < rows; r++) {
          const gain = clamp(sign * jump[c * rows + r], -10, 45) - 0.12 * Math.abs(r - reach) * (guess ? 1.5 : 0.6);
          let top1 = -Infinity, step = 0;
          if (c > 0) {
            for (let d = -3; d <= 3; d++) {
              const q = r + d;
              if (q < 0 || q >= rows) continue;
              const value = cost[(c - 1) * rows + q] - 1.6 * d * d;
              if (value > top1) { top1 = value; step = d; }
            }
          } else top1 = 0;
          cost[c * rows + r] = top1 + gain;
          from[c * rows + r] = step;
        }
      }
      let r = 0;
      for (let k = 1; k < rows; k++) if (cost[(columns - 1) * rows + k] > cost[(columns - 1) * rows + r]) r = k;
      const total = cost[(columns - 1) * rows + r] * (sign > 0 ? 1 : 0.7);
      const path = new Array(columns);
      for (let c = columns - 1; c >= 0; c--) { path[c] = r; r += from[c * rows + r]; }
      if (!best || total > best.total) best = { total, path, sign };
    }
    let clear = 0;
    const points = best.path.map((r, c) => {
      const u = 0.015 + (c / (columns - 1)) * 0.97;
      const strength = clamp((best.sign * jump[c * rows + r] - 6) / 20, 0, 1);
      if (strength > 0.15) clear++;
      return { u, value: (guess ? curveAt(guess, u) : 0) + (r - reach) / pageHeight, strength };
    });
    return { points, clear: clear / columns };
  }

  /** Kantenpunkte auf die Stützstellen verteilen; die Sehne zwischen den Ecken ist die Null. */
  function edgePoints(trace, side, weight) {
    const n = BEND_STEPS, result = [];
    const near = (from, to) => median(trace.points.filter((p) => p.u >= from && p.u <= to).map((p) => p.value));
    const a = near(0, 0.05), b = near(0.95, 1);
    for (let i = 1; i < n - 1; i++) {
      const u = i / (n - 1);
      const local = trace.points.filter((p) => Math.abs(p.u - u) < 0.6 / (n - 1));
      if (local.length === 0) continue;
      const strength = local.reduce((s, p) => s + p.strength, 0) / local.length;
      const value = local.reduce((s, p) => s + p.value, 0) / local.length;
      result.push({ i, side, value: value - a - (b - a) * u, weight: weight * strength });
    }
    return result;
  }

  /** Quadratische Arbeitsfassung drehen: Zeilen und Spalten tauschen. */
  function transpose(values, width, height) {
    const out = new Float32Array(values.length);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[x * height + y] = values[y * width + x];
    return out;
  }

  /**
   * Wo liegt jede Stelle des flachen Papiers im Foto? Dort, wo sich die Seite
   * wegwölbt (am Falz), ist sie im Foto gestaucht. Aus der Lage des Blatts im
   * Raum und dem Verlauf der Kanten folgt die Höhe des Papiers und daraus seine Länge.
   */
  function unrollWidth(fit, corners, imageWidth, imageHeight) {
    const n = 4 * (BEND_STEPS - 1) + 1;
    const flat = { along: [0, 1], stretch: 1 };
    const h = computeHomography(
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
      corners.map((c) => ({ x: (c.x - 0.5) * imageWidth, y: (c.y - 0.5) * imageHeight }))
    );
    if (!h) return flat;
    const focal = Math.max(imageWidth, imageHeight) * 0.76;
    // Spalten der Homographie sind die Blattachsen im Raum der Kamera.
    const ax = [h[0] / focal, h[3] / focal, h[6]], ay = [h[1] / focal, h[4] / focal, h[7]], origin = [h[2] / focal, h[5] / focal, h[8]];
    const lx = Math.hypot(...ax), ly = Math.hypot(...ay);
    // Senkrechte auf dem Blatt, zur Kamera hin; Länge = eine Seitenbreite.
    const cross = [ax[1] * ay[2] - ax[2] * ay[1], ax[2] * ay[0] - ax[0] * ay[2], ax[0] * ay[1] - ax[1] * ay[0]];
    const lc = Math.hypot(...cross) || 1;
    const normal = cross.map((c) => (c / lc) * lx);
    if (normal[0] * origin[0] + normal[1] * origin[1] + normal[2] * origin[2] > 0) for (let k = 0; k < 3; k++) normal[k] = -normal[k];
    const project = (u, v, z) => {
      const p = [0, 1, 2].map((k) => origin[k] + ax[k] * u + ay[k] * v + normal[k] * z);
      return { x: p[0] / p[2], y: p[1] / p[2] };
    };
    const xs = new Float64Array(n), zs = new Float64Array(n);
    // Erst die Höhe an jeder Stelle, die beide Kanten am besten erklärt.
    const size = n;
    const a = new Float64Array(size * size), b = new Float64Array(size);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      for (const v of [0, 0.5, 1]) {
        const seen = project(u, v + bendOffset(fit, u, v), 0), flatPoint = project(u, v, 0), raised = project(u, v, 0.02);
        const up = project(u, v + 0.01, 0);
        // Nur die Bewegung quer zur Zeile zählt, die Lage entlang der Zeile ist unbekannt.
        const dx = up.x - flatPoint.x, dy = up.y - flatPoint.y, l = Math.hypot(dx, dy) || 1;
        const along = project(u + 0.01, v, 0);
        const ex = along.x - flatPoint.x, ey = along.y - flatPoint.y, e = Math.hypot(ex, ey) || 1;
        const nx = -ey / e, ny = ex / e;
        const effect = ((raised.x - flatPoint.x) * nx + (raised.y - flatPoint.y) * ny) / 0.02 / l;
        const wanted = ((seen.x - flatPoint.x) * nx + (seen.y - flatPoint.y) * ny) / l;
        a[i * size + i] += effect * effect;
        b[i] += effect * wanted;
      }
      a[i * size + i] += 6; // ohne klaren Hinweis bleibt das Papier flach
    }
    const add = (cells, weight) => { for (const [i, p] of cells) for (const [j, q] of cells) a[i * size + j] += weight * p * q; };
    for (let i = 1; i < n - 1; i++) add([[i - 1, 1], [i, -2], [i + 1, 1]], 6000);
    add([[0, 1]], 1e7);
    add([[n - 1, 1]], 1e7);
    const heights = solveSymmetric(a, b, size);
    for (let i = 0; i < n; i++) { zs[i] = clamp(heights[i], -0.35, 0.35); xs[i] = i / (n - 1); }
    // Lage im Foto: Die angehobene Stelle erscheint durch die Perspektive leicht verschoben.
    const back = computeHomography(
      [0, 1, 2, 3].map((k) => project([0, 1, 1, 0][k], [0, 0, 1, 1][k], 0)),
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
    );
    if (!back) return flat;
    const seenAt = new Float64Array(n), length = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const p = project(xs[i], 0.5, zs[i]);
      seenAt[i] = (back[0] * p.x + back[1] * p.y + back[2]) / (back[6] * p.x + back[7] * p.y + back[8]);
      if (i) {
        seenAt[i] = Math.max(seenAt[i], seenAt[i - 1] + 0.15 / (n - 1));
        length[i] = length[i - 1] + Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
      }
    }
    const total = length[n - 1], range = seenAt[n - 1] - seenAt[0];
    const along = new Array(n);
    for (let i = 0, k = 0; i < n; i++) {
      const wanted = (i / (n - 1)) * total;
      while (k < n - 2 && length[k + 1] < wanted) k++;
      const t = clamp((wanted - length[k]) / (length[k + 1] - length[k]), 0, 1);
      along[i] = clamp((seenAt[k] + (seenAt[k + 1] - seenAt[k]) * t - seenAt[0]) / range, 0, 1);
    }
    return { along, stretch: total };
  }

  /**
   * Erkennt die Wölbung einer Seite an ihren Textzeilen und Papierkanten.
   * Liefert null, wenn die Seite flach ist oder die Hinweise nicht eindeutig sind.
   */
  function estimateBend(rgba, imageWidth, imageHeight, corners) {
    // Ein ungeschnittenes Foto ist keine Seite.
    if (corners.every((c) => (c.x < 0.002 || c.x > 0.998) && (c.y < 0.002 || c.y > 0.998))) return null;
    const ratio = estimateAspect(corners, imageWidth, imageHeight);
    if (!(ratio > 0.15 && ratio < 7)) return null;
    const seen = Math.max(
      edgeLength(corners, 0, 1, imageWidth, imageHeight), edgeLength(corners, 1, 2, imageWidth, imageHeight));
    if (seen < 260) return null;
    const long = Math.min(FLATTEN_SIZE, Math.round(seen));
    let pageWidth = Math.round(ratio >= 1 ? long : long * ratio), pageHeight = Math.round(ratio >= 1 ? long / ratio : long);
    let left = Math.round(pageWidth * FLATTEN_MARGIN), top = Math.round(pageHeight * FLATTEN_MARGIN);
    let width = pageWidth + 2 * left, height = pageHeight + 2 * top;
    const h = computeHomography(
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], corners);
    if (!h) return null;
    const outer = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([sx, sy]) => {
      const u = sx ? 1 + left / pageWidth : -left / pageWidth, v = sy ? 1 + top / pageHeight : -top / pageHeight;
      const w = h[6] * u + h[7] * v + h[8];
      return { x: (h[0] * u + h[1] * v + h[2]) / w, y: (h[3] * u + h[4] * v + h[5]) / w, w };
    });
    if (outer.some((p) => !(p.w > 0.05))) return null;
    const view = warpPerspective(rgba, imageWidth, imageHeight, outer, width, height);
    const count = width * height;
    let luma = new Float32Array(count);
    for (let i = 0, p = 0; i < count; i++, p += 4) {
      luma[i] = 290 * Math.log((0.299 * view[p] + 0.587 * view[p + 1] + 0.114 * view[p + 2] + 60) / 60);
    }
    const closed = closeDarkDetails(luma, width, height, Math.max(4, Math.round(long * 0.007)));
    let ink = new Float32Array(count);
    // Tiefes Schwarz großer Bilder soll feine Schrift nicht übertönen.
    for (let i = 0; i < count; i++) ink[i] = clamp(closed[i] - luma[i] - 8, 0, 70);

    // In welche Richtung laufen die Zeilen?
    const direction = (() => {
      const box = Math.round(long * 0.06);
      let rows = 0, columns = 0;
      for (let y0 = top; y0 + box < top + pageHeight; y0 += box) {
        for (let x0 = left; x0 + box < left + pageWidth; x0 += box) {
          const r = new Float32Array(box), c = new Float32Array(box);
          let sum = 0;
          for (let y = 0; y < box; y++) for (let x = 0; x < box; x++) { const q = ink[(y0 + y) * width + x0 + x]; r[y] += q; c[x] += q; sum += q; }
          if (sum < box * box * 1.2) continue;
          let vr = 0, vc = 0;
          for (let k = 0; k < box; k++) { vr += (r[k] - sum / box) ** 2; vc += (c[k] - sum / box) ** 2; }
          rows += vr / sum; columns += vc / sum;
        }
      }
      return { rows, columns };
    })();
    const isText = Math.max(direction.rows, direction.columns) > 0;
    const views = isText
      ? [direction.columns > direction.rows]
      : [false, true];
    let result = null;
    for (const turned of views) {
      let page = { ink, luma, width, height, left, top, pageWidth, pageHeight };
      if (turned) {
        page = {
          ink: transpose(ink, width, height), luma: transpose(luma, width, height),
          width: height, height: width, left: top, top: left, pageWidth: pageHeight, pageHeight: pageWidth
        };
      }
      const bend = measureBend(page);
      if (!bend || (result && result.size >= bend.size)) continue;
      const seenCorners = turned ? [corners[0], corners[3], corners[2], corners[1]] : corners;
      result = { ...bend, ...unrollWidth(bend, seenCorners, imageWidth, imageHeight), turned };
    }
    if (!result) return null;
    const round = (list) => Array.from(list, (v) => Math.round(v * 1e5) / 1e5);
    return { top: round(result.top), bottom: round(result.bottom), along: round(result.along), stretch: result.stretch, turned: result.turned, basis: result.basis, agreement: result.agreement };
  }

  function measureBend(page) {
    const { pageHeight } = page;
    const start = inkProfiles(page, null);
    let fit = null, steps = [], profiles = start;
    // Vom Groben zum Feinen: Jede Runde misst, was die vorige übrig ließ.
    for (const [reach, smoothness] of [[0.016, 0.5], [0.012, 0.12], [0.009, 0.04], [0.007, 0.02]]) {
      steps = measureSteps(profiles, fit, Math.max(4, Math.round(reach * pageHeight)));
      if (steps.length < 40) break;
      const next = fitCurves(steps, [], smoothness);
      if (!next) break;
      fit = next;
      profiles = inkProfiles(page, fit);
    }
    const columns = new Set(steps.map((s) => s.i)).size;
    const before = lineSharpness(start);
    let agreement = 0;
    let hasText = steps.length >= 60 && columns >= BEND_STEPS * 0.55 && before > 0;
    if (hasText) {
      // Echte Zeilen stimmen untereinander überein und verteilen sich über die Seite.
      let mass = 0, fitting = 0;
      const levels = new Set();
      for (const s of steps) {
        const u = s.i / (BEND_STEPS - 1), w = s.j / (BEND_STEPS - 1);
        const expected = bendOffset(fit, w, s.v) - bendOffset(fit, u, s.v) + (w - u) * (fit.tilt + fit.twist * (s.v - 0.5));
        mass += s.weight;
        if (Math.abs(expected - s.value) < 0.0025) { fitting += s.weight; levels.add(Math.floor(s.v * 10)); }
      }
      agreement = fitting / mass;
      if (agreement < 0.8 || levels.size < 4) hasText = false;
    }
    if (hasText) {
      const level = inkProfiles(page, { top: new Float64Array(BEND_STEPS), bottom: new Float64Array(BEND_STEPS), tilt: fit.tilt, twist: fit.twist });
      // Nur wenn die Zeilen dadurch wirklich gerader werden, gilt die Messung.
      if (lineSharpness(profiles) < lineSharpness(level) * 1.04) hasText = false;
    }
    // Papierkanten: bei Text nur in der Nähe des erwarteten Verlaufs, sonst frei suchen.
    const points = [];
    const traces = [0, 1].map((side) =>
      traceEdge(page, side, hasText ? (side ? fit.bottom : fit.top) : null, Math.round(pageHeight * (hasText ? 0.018 : FLATTEN_MARGIN * 0.8))));
    traces.forEach((trace, side) => { if (trace.clear > (hasText ? 0.6 : 0.85)) points.push(...edgePoints(trace, side, 1)); });
    let basis = "text";
    if (hasText) {
      const mass = steps.reduce((s, q) => s + q.weight, 0) / Math.max(1, points.length);
      for (const p of points) p.weight *= mass * 0.004;
      const joined = points.length ? fitCurves(steps, points, 0.02) : fit;
      if (joined && lineSharpness(inkProfiles(page, joined)) > lineSharpness(profiles) * 0.98) { fit = joined; basis = points.length ? "text+edge" : "text"; }
    } else {
      // Ohne Text müssen beide Kanten durchgehend sichtbar sein.
      if (traces.some((trace) => trace.clear <= 0.85)) return null;
      fit = fitCurves([], points, 0.002);
      basis = "edge";
      if (!fit) return null;
      const rough = points.reduce((s, p) => s + Math.abs(p.value - (p.side ? fit.bottom : fit.top)[p.i]), 0) / points.length;
      if (rough > 0.003) return null;
    }
    let size = 0;
    for (let i = 0; i < BEND_STEPS; i++) size = Math.max(size, Math.abs(fit.top[i]), Math.abs(fit.bottom[i]));
    if (size < (basis === "edge" ? 0.008 : 0.003) || size > 0.2) return null;
    if (basis !== "edge") {
      // Laufen die Zeilen danach noch gemeinsam schräg, wird auch das ausgeglichen (gedreht um die Mitte).
      const upper = clamp(fit.tilt - fit.twist / 2, -0.05, 0.05), lower = clamp(fit.tilt + fit.twist / 2, -0.05, 0.05);
      for (let i = 0; i < BEND_STEPS; i++) {
        const u = i / (BEND_STEPS - 1) - 0.5;
        fit.top[i] += upper * u;
        fit.bottom[i] += lower * u;
      }
    }
    return { top: fit.top, bottom: fit.bottom, tilt: fit.tilt, twist: fit.twist, size, basis, agreement, sharper: lineSharpness(profiles) / (before || 1) };
  }

  /** Wie warpPerspective, folgt aber der Wölbung. corners sind ungedreht, rotation zählt Vierteldrehungen. */
  function warpBent(source, sourceWidth, sourceHeight, corners, bend, rotation, outWidth, outHeight, trim = null) {
    const h = computeHomography(
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
      corners.map((c) => ({ x: c.x * sourceWidth, y: c.y * sourceHeight }))
    );
    const turned = rotateCorners(corners, rotation);
    if (!h) return warpPerspective(source, sourceWidth, sourceHeight, turned, outWidth, outHeight);
    const out = new Uint8ClampedArray(outWidth * outHeight * 4);
    const shrink = Math.max(
      edgeLength(turned, 0, 1, sourceWidth, sourceHeight) / outWidth, edgeLength(turned, 3, 2, sourceWidth, sourceHeight) / outWidth,
      edgeLength(turned, 1, 2, sourceWidth, sourceHeight) / outHeight, edgeLength(turned, 0, 3, sourceWidth, sourceHeight) / outHeight);
    const samples = clamp(Math.ceil(shrink - 0.35), 1, 4), weight = 1 / (samples * samples);
    // Kurven fein vorberechnen, damit je Bildpunkt nur nachgeschlagen wird.
    const steps = 2048;
    const along = new Float32Array(steps + 1), upper = new Float32Array(steps + 1), lower = new Float32Array(steps + 1);
    for (let i = 0; i <= steps; i++) {
      along[i] = curveAt(bend.along, i / steps);
      upper[i] = curveAt(bend.top, along[i]);
      lower[i] = curveAt(bend.bottom, along[i]);
    }
    const quarter = ((rotation % 4) + 4) % 4;
    const inner = trim && computeHomography([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }], turnTrim(trim, rotation));
    const maxX = sourceWidth - 1, maxY = sourceHeight - 1, stride = sourceWidth * 4;
    for (let y = 0, o = 0; y < outHeight; y++) {
      for (let x = 0; x < outWidth; x++, o += 4) {
        let r = 0, g = 0, b = 0;
        for (let sy = 0; sy < samples; sy++) {
          const down01 = (y + (sy + 0.5) / samples) / outHeight;
          for (let sx = 0; sx < samples; sx++) {
            const across = (x + (sx + 0.5) / samples) / outWidth;
            const scale = inner ? inner[6] * across + inner[7] * down01 + 1 : 1;
            const u = inner ? (inner[0] * across + inner[1] * down01 + inner[2]) / scale : across;
            const v = inner ? (inner[3] * across + inner[4] * down01 + inner[5]) / scale : down01;
            // Zurück zur ungedrehten Seite, dann entlang der Wölbung ins Foto.
            const pu = quarter === 0 ? u : quarter === 1 ? v : quarter === 2 ? 1 - u : 1 - v;
            const pv = quarter === 0 ? v : quarter === 1 ? 1 - u : quarter === 2 ? 1 - v : u;
            const s = bend.turned ? pv : pu, t = bend.turned ? pu : pv;
            const at = s * steps, k = Math.min(steps - 1, at | 0), f = at - k;
            const a = along[k] + (along[k + 1] - along[k]) * f;
            const c = t + (1 - t) * (upper[k] + (upper[k + 1] - upper[k]) * f) + t * (lower[k] + (lower[k + 1] - lower[k]) * f);
            const qx = bend.turned ? c : a, qy = bend.turned ? a : c;
            const w = h[6] * qx + h[7] * qy + h[8];
            let px = (h[0] * qx + h[1] * qy + h[2]) / w - 0.5, py = (h[3] * qx + h[4] * qy + h[5]) / w - 0.5;
            if (!(px > 0)) px = 0; else if (px > maxX) px = maxX;
            if (!(py > 0)) py = 0; else if (py > maxY) py = maxY;
            const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0;
            const p00 = y0 * stride + x0 * 4, p10 = x0 < maxX ? p00 + 4 : p00, down = y0 < maxY ? stride : 0;
            const w11 = fx * fy, w10 = fx - w11, w01 = fy - w11, w00 = 1 - fx - w01;
            r += source[p00] * w00 + source[p10] * w10 + source[p00 + down] * w01 + source[p10 + down] * w11;
            g += source[p00 + 1] * w00 + source[p10 + 1] * w10 + source[p00 + down + 1] * w01 + source[p10 + down + 1] * w11;
            b += source[p00 + 2] * w00 + source[p10 + 2] * w10 + source[p00 + down + 2] * w01 + source[p10 + down + 2] * w11;
          }
        }
        out[o] = r * weight; out[o + 1] = g * weight; out[o + 2] = b * weight; out[o + 3] = 255;
      }
    }
    return out;
  }

  /* ---------- 1.6c Tischstreifen am Rand ----------
   * Der Rahmen ist mit Absicht etwas größer als das Blatt, damit kein Text fehlt. Außen
   * bleibt dadurch oft ein schmaler Streifen Tisch. Er wird hier gesucht und nur beim
   * Ausgeben weggeschnitten; der Rahmen selbst bleibt, wie er ist. Aufgefüllt wird nichts.
   * "trim" ist das innere Viereck in Anteilen der ungedrehten Seite, null = nichts zu tun.
   * ------------------------------------------------ */

  const TRIM_PLACES = 160;   // Messstellen entlang jeder Seite
  const TRIM_DEPTH = 34;     // Schritte nach innen und nach außen
  const TRIM_STEP = 0.0013;  // Schrittweite, gemessen an der Seitengröße
  const TRIM_CONTRAST = 0.12; // so stark muss sich der Tisch vom Papier abheben, gemessen an dessen Helligkeit

  /** Liefert zu einer Stelle der Seite (auch knapp außerhalb) die Stelle im Foto. */
  function pageToPhoto(corners, width, height, bend) {
    const h = computeHomography(
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
      corners.map((c) => ({ x: c.x * width, y: c.y * height }))
    );
    if (!h) return null;
    return (u, v) => {
      let x = u, y = v;
      if (bend) {
        const s = bend.turned ? v : u, t = bend.turned ? u : v, inside = clamp(s, 0, 1);
        const a = curveAt(bend.along, inside);
        const c = t + (1 - t) * curveAt(bend.top, a) + t * curveAt(bend.bottom, a);
        x = bend.turned ? c : a + s - inside;
        y = bend.turned ? a + s - inside : c;
      }
      const w = h[6] * x + h[7] * y + h[8];
      return { x: (h[0] * x + h[1] * y + h[2]) / w - 0.5, y: (h[3] * x + h[4] * y + h[5]) / w - 0.5 };
    };
  }

  /**
   * Tiefe des Tischstreifens an jeder Messstelle einer Seite, in Schritten. -1 = nicht zu erkennen.
   * ink: ab dieser Tiefe liegt etwas Gedrucktes, weiter darf der Schnitt dort nicht reichen.
   */
  function measureStrip(rgba, width, height, place) {
    const across = 2 * TRIM_DEPTH, raw = new Float32Array(TRIM_PLACES * across * 3).fill(-1);
    for (let i = 0; i < TRIM_PLACES; i++) {
      for (let k = 0; k < across; k++) {
        const p = place((i + 0.5) / TRIM_PLACES, k - TRIM_DEPTH + 0.5);
        if (!(p.x >= 0 && p.y >= 0 && p.x < width - 1 && p.y < height - 1)) continue;
        const x = p.x | 0, y = p.y | 0, fx = p.x - x, fy = p.y - y, a = (y * width + x) * 4, down = width * 4;
        for (let c = 0; c < 3; c++) {
          raw[(i * across + k) * 3 + c] = (rgba[a + c] * (1 - fx) + rgba[a + 4 + c] * fx) * (1 - fy) +
            (rgba[a + down + c] * (1 - fx) + rgba[a + down + 4 + c] * fx) * fy;
        }
      }
    }
    // Entlang der Seite über fünf Stellen mitteln: Das dämpft das Rauschen dunkler Fotos.
    const colors = raw.slice(), row = across * 3;
    for (let i = 0; i < TRIM_PLACES; i++) {
      for (let q = 0; q < row; q++) {
        if (raw[i * row + q] < 0) continue;
        let sum = 0, count = 0;
        for (let n = Math.max(0, i - 2); n <= Math.min(TRIM_PLACES - 1, i + 2); n++) if (raw[n * row + q] >= 0) { sum += raw[n * row + q]; count++; }
        colors[i * row + q] = sum / count;
      }
    }
    // Typische Farbe eines Bereichs: Tisch als Median, Papier aus der helleren Hälfte (ohne Schrift).
    const typical = (center, reach, from, to, share) => {
      const found = [];
      for (let i = Math.max(0, center - reach); i <= Math.min(TRIM_PLACES - 1, center + reach); i += 2) {
        for (let k = from; k < to; k += 2) {
          const q = (i * across + k) * 3;
          if (colors[q] >= 0) found.push([colors[q] * 77 + colors[q + 1] * 150 + colors[q + 2] * 29, q]);
        }
      }
      if (found.length < 12) return null;
      found.sort((a, b) => a[0] - b[0]);
      const at = Math.floor(found.length * share), near = found.slice(Math.max(0, at - 3), at + 4);
      return [0, 1, 2].map((c) => near.reduce((sum, [, q]) => sum + colors[q + c], 0) / near.length);
    };
    const depth = new Float32Array(TRIM_PLACES).fill(-1), ink = new Float32Array(TRIM_PLACES).fill(TRIM_DEPTH);
    const light = (i, k) => {
      const q = (i * across + TRIM_DEPTH + k) * 3;
      return colors[q] < 0 ? -1 : colors[q] * 77 + colors[q + 1] * 150 + colors[q + 2] * 29;
    };
    // Unter dem Blattrand liegt oft ein dunkler Schattenstrich. Er endet, wo es wieder hell wird.
    const shadowEnd = (i, from, white) => {
      let k = from;
      while (k <= from + 5 && !(light(i, k) >= 0 && light(i, k) < white * 0.8)) k++;
      if (k > from + 5) return -1;
      const start = k;
      while (k < start + 10 && light(i, k) < white * 0.9) k++;
      return k < start + 10 ? k : -1;
    };
    const shadow = new Float32Array(TRIM_PLACES).fill(-1), whites = new Float32Array(TRIM_PLACES);
    let paper = null, table = null;
    for (let i = 0; i < TRIM_PLACES; i++) {
      if (i % 4 === 0) {
        table = typical(i, 8, 0, TRIM_DEPTH - 8, 0.5);
        paper = typical(i, 12, TRIM_DEPTH + 10, across, 0.7);
      }
      if (!table || !paper) continue;
      const d = [0, 1, 2].map((c) => table[c] - paper[c]), size = Math.hypot(...d);
      const white = paper[0] * 77 + paper[1] * 150 + paper[2] * 29;
      whites[i] = white;
      if (size < Math.max(9, TRIM_CONTRAST * Math.hypot(...paper))) {
        depth[i] = 0; // Tisch so hell wie das Papier: Nur der Schatten dazwischen fällt auf.
        shadow[i] = shadowEnd(i, 0, white);
        continue;
      }
      // Anteil Tisch in der Mischfarbe: 0 = Papier, 1 = Tisch. Fremde Farben zählen nicht.
      const share = (k) => {
        const q = (i * across + k) * 3;
        if (colors[q] < 0) return -1;
        const e = [0, 1, 2].map((c) => colors[q + c] - paper[c]);
        const s = (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / (size * size);
        const off = Math.hypot(...e.map((v, c) => v - s * d[c]));
        return off > 0.5 * size + 12 ? -1 : s;
      };
      let end = 0, missed = 0;
      for (let k = 0; k < TRIM_DEPTH && missed < 2; k++) {
        if (share(TRIM_DEPTH + k) > 0.3) { end = k + 1; missed = 0; } else missed++;
      }
      // Ist auch kurz vor dem Rahmen kein Tisch, gehört die Farbe zur Seite.
      if (end > 0 && share(TRIM_DEPTH - 2) <= 0.3 && share(TRIM_DEPTH - 4) <= 0.3) end = 0;
      if (end > TRIM_DEPTH - 6) continue;
      depth[i] = end;
      shadow[i] = shadowEnd(i, end, white);
    }
    // Schrift wechselt entlang der Seite ständig zwischen hell und dunkel, ein Schatten nicht.
    let changes = 0;
    for (let i = 1; i < TRIM_PLACES; i++) if ((shadow[i] > 0) !== (shadow[i - 1] > 0)) changes++;
    for (let i = 0; i < TRIM_PLACES; i++) {
      if (depth[i] < 0) continue;
      if (changes <= 24 && shadow[i] > depth[i] && shadow[i] <= TRIM_DEPTH - 6) depth[i] = shadow[i];
      for (let k = depth[i] + 2; k < TRIM_DEPTH; k++) {
        if (light(i, k) >= 0 && light(i, k) < whites[i] * 0.78) { ink[i] = k; break; }
      }
    }
    return { depth, ink };
  }

  /** Gerader Schnitt [Anfang, Ende] in Schritten: Der Streifen soll weg, Gedrucktes muss bleiben. */
  function fitTrim({ depth, ink }) {
    const places = [];
    for (let i = 0; i < TRIM_PLACES; i++) if (depth[i] >= 0) places.push(i);
    if (places.length < TRIM_PLACES * 0.35) return [0, 0];
    const inner = places.filter((i) => i > TRIM_PLACES * 0.03 && i < TRIM_PLACES * 0.97);
    if (inner.filter((i) => depth[i] > 0).length < inner.length * 0.04) return [0, 0];
    const top = TRIM_DEPTH - 6;
    const cost = (a, b) => {
      let sum = 0;
      for (const i of inner) {
        const line = a + ((b - a) * (i + 0.5)) / TRIM_PLACES, over = line - depth[i] - (depth[i] ? 1 : 0);
        sum += over < 0 ? Math.min(12, 2 - 4 * over) : 0.35 * over;
        if (line > ink[i] - 1) sum += 40;
      }
      return sum;
    };
    let best = [0, 0], least = cost(0, 0);
    const search = (as, bs) => {
      for (const a of as) for (const b of bs) {
        if (a < 0 || b < 0 || a > top || b > top) continue;
        const value = cost(a, b);
        if (value < least - 1e-9) { least = value; best = [a, b]; }
      }
    };
    const all = Array.from({ length: top / 2 + 1 }, (_, i) => i * 2);
    search(all, all);
    const [a, b] = best;
    search([-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((v) => a + v), [-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((v) => b + v));
    return best;
  }

  function findTrim(rgba, width, height, corners, bend) {
    const place = pageToPhoto(corners, width, height, bend);
    if (!place) return null;
    const pixels = corners.map((c) => ({ x: c.x * width, y: c.y * height }));
    const step = TRIM_STEP * Math.sqrt(Math.abs(polygonArea(pixels)));
    if (step < 0.2) return null;
    const high = (edgeLength(corners, 1, 2, width, height) + edgeLength(corners, 0, 3, width, height)) / 2;
    const wide = (edgeLength(corners, 0, 1, width, height) + edgeLength(corners, 3, 2, width, height)) / 2;
    const dy = step / high, dx = step / wide;
    // Reihenfolge: oben, rechts, unten, links. Entlang läuft es immer von links nach rechts und von oben nach unten.
    const sides = [
      (t, k) => place(t, k * dy), (t, k) => place(1 - k * dx, t), (t, k) => place(t, 1 - k * dy), (t, k) => place(k * dx, t)
    ].map((side) => fitTrim(measureStrip(rgba, width, height, side)));
    if (sides.every(([a, b]) => a === 0 && b === 0)) return null;
    const [upper, right, lower, left] = sides;
    const meet = (across, atX, down, atY) => {
      let x = atX ? 1 : 0, y = atY ? 1 : 0;
      for (let round = 0; round < 4; round++) {
        const inX = (down[0] + (down[1] - down[0]) * y) * dx, inY = (across[0] + (across[1] - across[0]) * x) * dy;
        x = atX ? 1 - inX : inX;
        y = atY ? 1 - inY : inY;
      }
      return { x, y };
    };
    return [meet(upper, 0, left, 0), meet(upper, 1, right, 0), meet(lower, 1, right, 1), meet(lower, 0, left, 1)];
  }

  /** Das innere Viereck so, wie es auf der schon gedrehten Seite liegt. */
  function turnTrim(trim, rotation) {
    const quarter = ((rotation % 4) + 4) % 4;
    return rotateCorners(trim, rotation).map(({ x, y }) =>
      (quarter === 0 ? { x, y } : quarter === 1 ? { x: 1 - y, y: x } : quarter === 2 ? { x: 1 - x, y: 1 - y } : { x: y, y: 1 - x }));
  }

  /** Im Modus Original bleibt das Foto unverändert, für die Texterkennung zählt jeder Buchstabe am Rand. */
  const trimsEdges = (look) => look.mode !== "original" && look.mode !== "text";

  /* ---------- 1.7 Bildoptimierung ---------- */

  /**
   * Schätzt die Papierfarbe unter wechselnder Beleuchtung als grobes Raster.
   * Fotos und Farbflächen werden ausgespart und aus der Umgebung aufgefüllt.
   */
  function estimatePaper(rgba, width, height) {
    const cell = Math.max(4, Math.round(Math.min(width, height) / 64));
    const columns = Math.max(2, Math.ceil(width / cell));
    const rows = Math.max(2, Math.ceil(height / cell));
    const count = columns * rows;
    const color = new Float32Array(count * 3);
    const luma = new Float32Array(count);
    const step = Math.max(1, Math.floor(cell / 14));
    const histogram = new Uint16Array(64);

    for (let r = 0; r < rows; r++) {
      const y0 = Math.min(height - 1, r * cell), y1 = Math.min(height, y0 + cell);
      for (let c = 0; c < columns; c++) {
        const x0 = Math.min(width - 1, c * cell), x1 = Math.min(width, x0 + cell);
        histogram.fill(0);
        let n = 0;
        for (let y = y0; y < y1; y += step) {
          for (let x = x0; x < x1; x += step) {
            const i = (y * width + x) * 4;
            histogram[(rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 10]++;
            n++;
          }
        }
        let level = 63, above = 0;
        while (level > 0 && above + histogram[level] < n * 0.45) above += histogram[level--];
        let sr = 0, sg = 0, sb = 0, m = 0;
        for (let y = y0; y < y1; y += step) {
          for (let x = x0; x < x1; x += step) {
            const i = (y * width + x) * 4;
            if ((rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 10 < level) continue;
            sr += rgba[i]; sg += rgba[i + 1]; sb += rgba[i + 2]; m++;
          }
        }
        const k = r * columns + c;
        color[k * 3] = sr / m;
        color[k * 3 + 1] = sg / m;
        color[k * 3 + 2] = sb / m;
        luma[k] = (sr * 77 + sg * 150 + sb * 29) / (256 * m);
      }
    }

    // Referenz: typische Farbe der hellsten Zellen.
    const sorted = Float32Array.from(luma).sort();
    const bright = sorted[Math.floor(count * 0.9)] || 1;
    const chroma = [[], [], []];
    for (let k = 0; k < count; k++) {
      if (luma[k] < bright * 0.75) continue;
      for (let c = 0; c < 3; c++) chroma[c].push(color[k * 3 + c] / Math.max(1, luma[k]));
    }
    const tint = chroma.map((list) => median(list) || 1);

    const valid = new Uint8Array(count);
    let validCount = 0;
    for (let k = 0; k < count; k++) {
      let difference = 0;
      for (let c = 0; c < 3; c++) {
        difference += Math.abs(color[k * 3 + c] / Math.max(1, luma[k]) - tint[c]);
      }
      const r = Math.floor(k / columns), col = k % columns;
      let around = 0;
      for (let y = Math.max(0, r - 3); y <= Math.min(rows - 1, r + 3); y++) {
        for (let x = Math.max(0, col - 3); x <= Math.min(columns - 1, col + 3); x++) {
          around = Math.max(around, luma[y * columns + x]);
        }
      }
      if (luma[k] > bright * 0.22 && luma[k] > around * 0.62 && difference < 0.32) {
        valid[k] = 1;
        validCount++;
      }
    }
    if (validCount < count * 0.05) {
      for (let k = 0; k < count; k++) {
        for (let c = 0; c < 3; c++) color[k * 3 + c] = Math.max(60, bright * tint[c]);
      }
    } else {
      // Lücken schrittweise von den Rändern her schließen.
      const filled = Uint8Array.from(valid);
      let open = count - validCount;
      while (open > 0) {
        const additions = [];
        for (let k = 0; k < count; k++) {
          if (filled[k]) continue;
          const r = Math.floor(k / columns), col = k % columns;
          let n = 0, sr = 0, sg = 0, sb = 0;
          for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
            for (let x = Math.max(0, col - 1); x <= Math.min(columns - 1, col + 1); x++) {
              const q = y * columns + x;
              if (!filled[q]) continue;
              n++; sr += color[q * 3]; sg += color[q * 3 + 1]; sb += color[q * 3 + 2];
            }
          }
          if (n > 0) additions.push(k, sr / n, sg / n, sb / n);
        }
        if (additions.length === 0) break;
        for (let a = 0; a < additions.length; a += 4) {
          const k = additions[a];
          filled[k] = 1;
          color[k * 3] = additions[a + 1];
          color[k * 3 + 1] = additions[a + 2];
          color[k * 3 + 2] = additions[a + 3];
          open--;
        }
      }
    }

    // Glätten, damit keine Rasterkanten sichtbar werden.
    const map = new Float32Array(count * 3);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        let n = 0, sr = 0, sg = 0, sb = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const q = (clamp(r + dy, 0, rows - 1) * columns + clamp(c + dx, 0, columns - 1)) * 3;
            const weight = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
            n += weight; sr += color[q] * weight; sg += color[q + 1] * weight; sb += color[q + 2] * weight;
          }
        }
        const k = (r * columns + c) * 3;
        map[k] = Math.max(24, sr / n);
        map[k + 1] = Math.max(24, sg / n);
        map[k + 2] = Math.max(24, sb / n);
      }
    }
    return { map, columns, rows, cell };
  }

  /**
   * Gleicht die Beleuchtung aus. Es ändert sich nur die Helligkeit je Bildstelle,
   * nichts wird ergänzt oder entfernt.
   * Schatten: Teilen durch die örtliche Papierfarbe hebt dunkle Bereiche an.
   * Spiegelung: Sie legt einen hellen Schleier über Papier und Schrift. Ein Teil davon wird abgezogen.
   * soften = false: Schatten und Spiegelungen bleiben, nur der Farbstich des Papiers verschwindet.
   * gentle = true: Papierfarbe und ein Teil der Helligkeitsunterschiede bleiben erhalten (Modus Original).
   */
  function flattenLighting(rgba, width, height, soften = true, gentle = false) {
    const { map, columns, rows, cell } = estimatePaper(rgba, width, height);
    const count = columns * rows;
    const luma = new Float32Array(count);
    for (let k = 0; k < count; k++) luma[k] = (map[k * 3] * 77 + map[k * 3 + 1] * 150 + map[k * 3 + 2] * 29) / 256;
    const usual = Float32Array.from(luma).sort()[Math.floor(count * 0.6)];
    const typical = [0, 1, 2].map((c) => median(Array.from({ length: count }, (_, k) => map[k * 3 + c] / luma[k])) * usual);

    // Je Zelle und Farbkanal ein Abzug (Schleier) und ein Faktor (Aufhellung).
    const planes = new Float32Array(count * 6);
    for (let k = 0; k < count; k++) {
      const excess = luma[k] - usual;
      const glare = soften && luma[k] > 200 ? clamp((luma[k] / usual - 1.08) / 0.12, 0, 1) * 0.6 * Math.max(0, excess) : 0;
      for (let c = 0; c < 3; c++) {
        const local = Math.max(24, map[k * 3 + c] - glare);
        planes[k * 6 + c] = glare;
        // 238 als Papierweiß lässt Reserve für Glanzstellen.
        if (gentle) planes[k * 6 + 3 + c] = clamp(Math.pow(usual / Math.max(24, luma[k] - glare), 0.65), 0.7, 2.2);
        else planes[k * 6 + 3 + c] = 238 / (soften ? local : typical[c]);
      }
    }
    const line = new Float32Array(columns * 6);
    for (let y = 0; y < height; y++) {
      const gy = clamp((y + 0.5) / cell - 0.5, 0, rows - 1);
      const r0 = Math.floor(gy), r1 = Math.min(rows - 1, r0 + 1), fy = gy - r0;
      for (let k = 0; k < line.length; k++) {
        line[k] = planes[r0 * columns * 6 + k] * (1 - fy) + planes[r1 * columns * 6 + k] * fy;
      }
      let i = y * width * 4;
      for (let x = 0; x < width; x++, i += 4) {
        let gx = (x + 0.5) / cell - 0.5;
        if (gx < 0) gx = 0; else if (gx > columns - 1) gx = columns - 1;
        const c0 = gx | 0, c1 = c0 < columns - 1 ? c0 + 1 : c0, fx = gx - c0;
        const a = c0 * 6, b = c1 * 6;
        rgba[i] = (rgba[i] - line[a] - (line[b] - line[a]) * fx) * (line[a + 3] + (line[b + 3] - line[a + 3]) * fx);
        rgba[i + 1] = (rgba[i + 1] - line[a + 1] - (line[b + 1] - line[a + 1]) * fx) * (line[a + 4] + (line[b + 4] - line[a + 4]) * fx);
        rgba[i + 2] = (rgba[i + 2] - line[a + 2] - (line[b + 2] - line[a + 2]) * fx) * (line[a + 5] + (line[b + 5] - line[a + 5]) * fx);
      }
    }
  }

  /**
   * Zurückhaltender Lichtausgleich für Bons, Rechnungen und Verträge (Modus "gentle"), eine Weiterentwicklung
   * von flattenLighting(..., gentle = true). Es wird nur mit einem weich verlaufenden Helligkeitsfaktor
   * multipliziert, für alle drei Farbkanäle gleich: Nichts kommt hinzu, nichts verschwindet, Farben bleiben Farben.
   *  - Als Papier zählt nur, was die Farbe des Papiers hat. Stempel, Logos und Farbflächen verstellen die Schätzung nicht.
   *  - Schatten werden zu gut zwei Dritteln ausgeglichen, Glanzstellen höchstens um ein Fünftel abgedunkelt.
   *  - Auf dunklen Vorlagen (helle Schrift auf dunklem Grund) wird fast nichts geändert, dort gäbe es Flecken und Höfe.
   *  - Zum Weiß hin läuft der Faktor gegen 1, deshalb brennt nichts aus.
   */
  function evenLighting(rgba, width, height) {
    const KNEE = 226;
    const cell = Math.max(4, Math.round(Math.min(width, height) / 80));
    const columns = Math.max(2, Math.ceil(width / cell)), rows = Math.max(2, Math.ceil(height / cell)), count = columns * rows;
    const level = new Float32Array(count), color = new Float32Array(count * 3);
    const step = Math.max(1, Math.floor(cell / 14)), histogram = new Uint16Array(128);
    let lightInk = 0, darkInk = 0;
    for (let k = 0; k < count; k++) {
      const x0 = Math.min(width - 1, (k % columns) * cell), y0 = Math.min(height - 1, Math.floor(k / columns) * cell);
      const x1 = Math.min(width, x0 + cell), y1 = Math.min(height, y0 + cell);
      histogram.fill(0);
      let n = 0;
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step, n++) {
          const i = (y * width + x) * 4;
          histogram[(rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 9]++;
        }
      }
      const reach = (share) => {
        let v = 0, below = histogram[0];
        while (v < 127 && below <= n * share) below += histogram[++v];
        return v * 2 + 1;
      };
      // Die Mitte der Verteilung ist der Grund. Was weicht stärker davon ab: Dunkles (Schrift) oder Helles?
      const low = reach(0.05), middle = reach(0.5), high = reach(0.95), base = reach(0.55);
      darkInk += Math.max(0, middle - low - 6) / (middle + 20);
      lightInk += Math.max(0, high - middle - 6) / (middle + 20);
      let sr = 0, sg = 0, sb = 0, m = 0;
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const i = (y * width + x) * 4;
          if (((rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 9) * 2 + 1 < base) continue;
          sr += rgba[i]; sg += rgba[i + 1]; sb += rgba[i + 2]; m++;
        }
      }
      level[k] = Math.max(8, (sr * 77 + sg * 150 + sb * 29) / (256 * m));
      color[k * 3] = sr / m / level[k]; color[k * 3 + 1] = sg / m / level[k]; color[k * 3 + 2] = sb / m / level[k];
    }
    const sorted = Float32Array.from(level).sort();
    const bright = sorted[Math.floor(count * 0.8)];
    const tint = [0, 1, 2].map((c) => median(Array.from(level.keys()).filter((k) => level[k] > bright * 0.7).map((k) => color[k * 3 + c])));

    // Gewicht je Zelle: Ist das der Papiergrund? Ein Schatten ändert die Farbe kaum, eine Farbfläche schon.
    const trust = new Float32Array(count), value = new Float32Array(count);
    let paper = 0;
    for (let k = 0; k < count; k++) {
      const c = k % columns, r = Math.floor(k / columns);
      let around = 0;
      for (let y = Math.max(0, r - 3); y <= Math.min(rows - 1, r + 3); y++) {
        for (let x = Math.max(0, c - 3); x <= Math.min(columns - 1, c + 3); x++) around = Math.max(around, level[y * columns + x]);
      }
      const away = Math.abs(color[k * 3] - tint[0]) + Math.abs(color[k * 3 + 1] - tint[1]) + Math.abs(color[k * 3 + 2] - tint[2]);
      const dark = clamp((level[k] / around - 0.3) / 0.2, 0, 1);
      trust[k] = Math.max(1e-4, Math.exp(-((away / 0.16) ** 2)) * dark * clamp((level[k] / bright - 0.12) / 0.15, 0, 1));
      value[k] = Math.log(level[k]);
      if (trust[k] > 0.5) paper++;
    }
    /** Mittel der Nachbarn, gewichtet nach Papier. Liefert auch, wie viel Papier in der Nähe war. */
    const spread = (sigma) => {
      const support = Float32Array.from(trust), sum = support.map((t, k) => t * value[k]);
      return [gaussianBlur(sum, columns, rows, sigma), gaussianBlur(support, columns, rows, sigma)];
    };
    const [near, nearTrust] = spread(0.8), [far, farTrust] = spread(6);

    // Wie sicher ist das helles Papier mit dunkler Schrift? 0 = Bild unverändert lassen.
    const light = lightInk / Math.max(1e-6, lightInk + darkInk);
    const isPaper = clamp((0.62 - light) / 0.22, 0, 1) * clamp((paper / count - 0.25) / 0.25, 0, 1) * clamp((bright - 25) / 40, 0, 1);
    // Bezug ist das gut beleuchtete Papier. Ein insgesamt zu dunkles Foto wird maßvoll heller.
    const usual = Math.log(bright), lift = Math.log(clamp(222 / bright, 1, 2.2)) * 0.6;
    const factors = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      const share = nearTrust[k] / (nearTrust[k] + 0.12);
      const local = share * (near[k] / Math.max(1e-6, nearTrust[k])) + (1 - share) * (far[k] / Math.max(1e-6, farTrust[k]));
      const missing = usual - local;
      factors[k] = Math.exp(isPaper * (lift + clamp(missing > 0 ? missing * 0.72 : missing * 0.5, -0.25, 0.85)));
    }
    // Leicht glätten und zwischen den Zellmitten verlaufen lassen, sonst sieht man das Raster.
    const smooth = gaussianBlur(factors, columns, rows, 0.6);
    const line = new Float32Array(columns);
    for (let y = 0; y < height; y++) {
      const gy = clamp((y + 0.5) / cell - 0.5, 0, rows - 1), r0 = Math.floor(gy), r1 = Math.min(rows - 1, r0 + 1), fy = gy - r0;
      for (let c = 0; c < columns; c++) line[c] = smooth[r0 * columns + c] * (1 - fy) + smooth[r1 * columns + c] * fy;
      let i = y * width * 4;
      for (let x = 0; x < width; x++, i += 4) {
        let gx = (x + 0.5) / cell - 0.5;
        if (gx < 0) gx = 0; else if (gx > columns - 1) gx = columns - 1;
        const c0 = gx | 0, c1 = c0 < columns - 1 ? c0 + 1 : c0;
        const factor = line[c0] + (line[c1] - line[c0]) * (gx - c0);
        const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        // Oberhalb von KNEE läuft die Aufhellung weich aus: 255 bleibt 255, alles darunter bleibt darunter.
        let f = factor;
        const top = r > g ? (r > b ? r : b) : g > b ? g : b;
        if (factor > 1 && top * factor > KNEE) {
          const reach = (255 * factor - KNEE) / (255 - KNEE), part = (top * factor - KNEE) / (255 * factor - KNEE);
          f = (KNEE + ((255 - KNEE) * reach * part) / (1 + (reach - 1) * part)) / top;
        }
        rgba[i] = r * f; rgba[i + 1] = g * f; rgba[i + 2] = b * f;
      }
    }
  }

  /** Tonwertkurve aus Schwarzpunkt, Weißpunkt und den beiden Reglern (-100 bis 100). */
  function buildToneCurve(black, white, brightness, contrast) {
    const curve = new Uint8ClampedArray(256);
    const slope = contrast >= 0 ? 1 + contrast / 60 : 1 + contrast / 130;
    for (let i = 0; i < 256; i++) {
      let v = clamp((i - black) / (white - black), 0, 1);
      v = (v - 0.5) * slope + 0.5 + brightness / 220;
      curve[i] = v * 255;
    }
    return curve;
  }

  /**
   * Adaptiver Schwellenwert nach Sauvola mit gleitenden Summen.
   * Der Speicherbedarf bleibt dadurch auch bei 300 dpi klein.
   */
  function adaptiveThreshold(rgba, width, height, brightness, contrast) {
    const gray = new Uint8Array(width * height);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    }
    const radius = Math.max(5, Math.round(Math.min(width, height) * 0.0125));
    const sums = new Int32Array(width);
    const squares = new Int32Array(width);
    const addRow = (y, sign) => {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const g = gray[row + x];
        sums[x] += sign * g;
        squares[x] += sign * g * g;
      }
    };
    for (let y = 0; y < Math.min(radius, height); y++) addRow(y, 1);

    const k = clamp(0.2 - contrast * 0.0012, 0.06, 0.34);
    const shift = 1 - brightness * 0.0032;
    const ramp = 6 + Math.max(0, contrast) * 0.12;
    const solidInk = 96 - brightness * 0.35;
    for (let y = 0; y < height; y++) {
      if (y + radius < height) addRow(y + radius, 1);
      if (y - radius - 1 >= 0) addRow(y - radius - 1, -1);
      const rowsInside = Math.min(height - 1, y + radius) - Math.max(0, y - radius) + 1;
      let sum = 0, square = 0;
      for (let x = 0; x < Math.min(radius, width); x++) { sum += sums[x]; square += squares[x]; }
      const row = y * width;
      for (let x = 0; x < width; x++) {
        if (x + radius < width) { sum += sums[x + radius]; square += squares[x + radius]; }
        if (x - radius - 1 >= 0) { sum -= sums[x - radius - 1]; square -= squares[x - radius - 1]; }
        const n = rowsInside * (Math.min(width - 1, x + radius) - Math.max(0, x - radius) + 1);
        const mean = sum / n;
        const deviation = Math.sqrt(Math.max(0, square / n - mean * mean));
        const threshold = mean * (1 + k * (deviation / 128 - 1)) * shift;
        const g = gray[row + x];
        // Große schwarze Flächen bleiben gefüllt, statt innen auszubleichen.
        let v = g < solidInk ? 0 : (g - threshold) * ramp + 127.5;
        if (v < 0) v = 0; else if (v > 255) v = 255;
        const p = (row + x) * 4;
        rgba[p] = rgba[p + 1] = rgba[p + 2] = v;
      }
    }
  }

  /**
   * Bereitet eine Seite für die Texterkennung vor: Schatten entfernen, dann
   * Tabellenlinien löschen, weil sie sonst als Buchstaben gelesen werden.
   */
  /**
   * Helle Schrift auf dunklen Flächen (farbige Briefköpfe) für das Lesen umkehren. Sonst hält der
   * Lichtausgleich die Fläche für einen Schatten und die Schrift verschwindet mit ihm.
   */
  function invertDarkAreas(rgba, width, height) {
    const cell = 8, columns = Math.ceil(width / cell), rows = Math.ceil(height / cell), total = columns * rows;
    if (columns < 20 || rows < 20) return;
    const luma = (p) => (rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8;
    // Papierhelligkeit je Kachel, denn das Licht fällt selten gleichmäßig.
    const tile = Math.ceil(Math.max(width, height) / 8), across = Math.ceil(width / tile), down = Math.ceil(height / tile);
    const counts = Array.from({ length: across * down }, () => new Uint32Array(64)), all = new Uint32Array(64);
    for (let y = 0; y < height; y += 4) for (let x = 0; x < width; x += 4) {
      const bin = luma((y * width + x) * 4) >> 2;
      counts[Math.floor(y / tile) * across + Math.floor(x / tile)][bin]++;
      all[bin]++;
    }
    const levelOf = (bins) => {
      const sum = bins.reduce((a, b) => a + b, 0);
      let seen = 0;
      for (let i = 63; i >= 0; i--) { seen += bins[i]; if (seen > sum * 0.2) return i * 4 + 2; }
      return 0;
    };
    const usual = levelOf(all);
    if (usual < 60) return;
    const papers = counts.map((bins) => Math.max(levelOf(bins), usual * 0.62));
    const paperAt = (x, y) => papers[Math.floor(y / tile) * across + Math.floor(x / tile)];
    const mask = new Uint8Array(total);
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      let dark = 0, seen = 0;
      const limit = paperAt(c * cell, r * cell) * 0.6;
      for (let y = r * cell; y < Math.min(height, (r + 1) * cell); y += 2) for (let x = c * cell; x < Math.min(width, (c + 1) * cell); x += 2) { seen++; if (luma((y * width + x) * 4) < limit) dark++; }
      if (dark > seen * 0.7) mask[r * columns + c] = 1;
    }
    /** Fläche um n Zellen wachsen (value 1) oder schrumpfen (value 0) lassen. */
    const spread = (source, n, value) => {
      let from = source;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const to = new Uint8Array(from);
        for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) if (from[r * columns + c] === value) {
          for (let k = -n; k <= n; k++) {
            const cc = c + dx * k, rr = r + dy * k;
            if (cc >= 0 && rr >= 0 && cc < columns && rr < rows) to[rr * columns + cc] = value;
          }
        }
        from = to;
      }
      return from;
    };
    // Erst Reste schwarzer Schrift entfernen, dann Lücken durch die helle Schrift schließen.
    const core = spread(spread(mask, 2, 0), 2, 1);
    const reach = Math.max(4, Math.round(columns * 0.022));
    const closed = spread(spread(core, reach, 1), reach, 0);
    const queue = new Int32Array(total), state = new Uint8Array(total);
    let changed = false;
    for (let seed = 0; seed < total; seed++) {
      if (!closed[seed] || state[seed]) continue;
      let end = 0, left = columns, right = 0, top = rows, bottom = 0;
      queue[end++] = seed;
      state[seed] = 1;
      for (let head = 0; head < end; head++) {
        const i = queue[head], r = (i / columns) | 0, c = i - r * columns;
        left = Math.min(left, c); right = Math.max(right, c); top = Math.min(top, r); bottom = Math.max(bottom, r);
        for (const k of [c ? i - 1 : -1, c < columns - 1 ? i + 1 : -1, r ? i - columns : -1, r < rows - 1 ? i + columns : -1]) if (k >= 0 && closed[k] && !state[k]) { state[k] = 1; queue[end++] = k; }
      }
      const w = right - left + 1, h = bottom - top + 1;
      const fits = w > columns * 0.12 && h > rows * 0.045 && end > w * h * 0.55 && end < total * 0.6;
      for (let k = 0; k < end; k++) state[queue[k]] = fits ? 3 : 2;
      if (fits) {
        // Löcher durch dichte kleine Schrift füllen: alles, was in Zeile und Spalte zwischen den Rändern der Fläche liegt.
        const x0 = new Int32Array(h).fill(columns), x1 = new Int32Array(h), y0 = new Int32Array(w).fill(rows), y1 = new Int32Array(w);
        for (let k = 0; k < end; k++) {
          const i = queue[k], r = (i / columns) | 0, c = i - r * columns;
          x0[r - top] = Math.min(x0[r - top], c); x1[r - top] = Math.max(x1[r - top], c);
          y0[c - left] = Math.min(y0[c - left], r); y1[c - left] = Math.max(y1[c - left], r);
        }
        for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) if (c >= x0[r - top] && c <= x1[r - top] && r >= y0[c - left] && r <= y1[c - left]) state[r * columns + c] = 3;
      }
      changed = changed || fits;
    }
    if (!changed) return;
    const area = new Uint8Array(total);
    for (let i = 0; i < total; i++) area[i] = state[i] === 3 ? 1 : 0;
    // Farbe der Fläche rundherum, weich gemittelt über die dunklen Bildpunkte
    const sums = new Float64Array((columns + 1) * (rows + 1)), hits = new Float64Array((columns + 1) * (rows + 1));
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      let sum = 0, n = 0;
      if (area[r * columns + c]) {
        const limit = paperAt(c * cell, r * cell) * 0.6;
        for (let y = r * cell; y < Math.min(height, (r + 1) * cell); y += 2) for (let x = c * cell; x < Math.min(width, (c + 1) * cell); x += 2) { const v = luma((y * width + x) * 4); if (v < limit) { sum += v; n++; } }
      }
      const at = (r + 1) * (columns + 1) + c + 1;
      sums[at] = sum + sums[at - 1] + sums[at - columns - 1] - sums[at - columns - 2];
      hits[at] = n + hits[at - 1] + hits[at - columns - 1] - hits[at - columns - 2];
    }
    const ground = new Float32Array(total);
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) if (area[r * columns + c]) {
      const n = 7, a = Math.max(0, r - n) * (columns + 1), b = Math.min(rows, r + n + 1) * (columns + 1), x0 = Math.max(0, c - n), x1 = Math.min(columns, c + n + 1);
      const box = (f) => f[b + x1] - f[a + x1] - f[b + x0] + f[a + x0];
      ground[r * columns + c] = box(sums) / Math.max(1, box(hits));
    }
    const outer = spread(area, 1, 1), inner = spread(area, 1, 0);
    for (let y = 0; y < height; y++) for (let x = 0, r = (y / cell) | 0; x < width; x++) {
      const at = r * columns + ((x / cell) | 0);
      if (!outer[at]) continue;
      const p = (y * width + x) * 4, paper = paperAt(x, y), v = luma(p);
      let next;
      if (inner[at]) next = Math.max(0, Math.min(255, usual - Math.max(0, v - ground[at] - 6) * 1.3));
      else if (v < paper * 0.75) next = usual; // Rand der Fläche
      else continue;
      rgba[p] = rgba[p + 1] = rgba[p + 2] = next;
    }
  }

  function prepareForText(rgba, width, height) {
    invertDarkAreas(rgba, width, height);
    flattenLighting(rgba, width, height);
    const curve = buildToneCurve(40, 214, 0, 0);
    const count = width * height;
    const dark = new Uint8Array(count);
    for (let i = 0, p = 0; i < count; i++, p += 4) {
      const g = curve[(rgba[p] * 77 + rgba[p + 1] * 150 + rgba[p + 2] * 29) >> 8];
      rgba[p] = rgba[p + 1] = rgba[p + 2] = g;
      if (g < 175) dark[i] = 1;
    }
    // Zusammenhängende dunkle Formen suchen. Linien und Tabellengitter sind
    // lang und dünn, Buchstaben dagegen klein und kompakt.
    const unit = Math.min(width, height);
    const thinLimit = Math.max(6, Math.round(unit * 0.0055));
    const queue = new Int32Array(count);
    /** Sammelt die Form ab seed in queue und setzt sie in dark von before auf after. Liefert Größe und Lage. */
    const collect = (seed, before, after) => {
      let end = 0;
      queue[end++] = seed;
      dark[seed] = after;
      let left = width, right = 0, top = height, bottom = 0;
      for (let head = 0; head < end; head++) {
        const i = queue[head];
        const y = (i / width) | 0, x = i - y * width;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
        for (let dy = y > 0 ? -1 : 0; dy <= (y < height - 1 ? 1 : 0); dy++) {
          for (let dx = x > 0 ? -1 : 0; dx <= (x < width - 1 ? 1 : 0); dx++) {
            const k = i + dy * width + dx;
            if (dark[k] === before) {
              dark[k] = after;
              queue[end++] = k;
            }
          }
        }
      }
      return { seed, end, left, top, boxWidth: right - left + 1, boxHeight: bottom - top + 1 };
    };
    const shapes = [], suspects = [];
    for (let seed = 0; seed < count; seed++) {
      if (dark[seed] !== 1) continue;
      const shape = collect(seed, 1, 2);
      const { end, boxWidth, boxHeight } = shape;
      const long = Math.max(boxWidth, boxHeight), short = Math.min(boxWidth, boxHeight);
      const isStroke = end / long <= thinLimit &&
        ((long > unit * 0.022 && short <= thinLimit) || (long > unit * 0.04 && short < long * 0.12));
      const isGrid = long > unit * 0.05 && end < boxWidth * boxHeight * 0.12;
      if (isStroke || isGrid) suspects.push(shape);
      else if (boxHeight > unit * 0.01 && boxHeight < unit * 0.12) shapes.push(shape);
    }
    // Bei großer Schrift, etwa auf Bons und Karten, sind auch l, I und 1 lang und dünn. Steht dicht daneben
    // ein Zeichen von ähnlicher Höhe, gehört der Strich zu einem Wort und bleibt.
    const rows = new Map(), rowSize = Math.max(8, Math.round(unit * 0.03));
    for (const shape of shapes) {
      for (let r = Math.floor(shape.top / rowSize); r <= Math.floor((shape.top + shape.boxHeight) / rowSize); r++) {
        if (!rows.has(r)) rows.set(r, []);
        rows.get(r).push(shape);
      }
    }
    const isLetter = ({ left, top, boxWidth, boxHeight }) => {
      if (boxHeight < boxWidth * 3 || boxHeight > unit * 0.1) return false;
      const lowest = top + boxHeight, near = rows.get(Math.floor((lowest - 1) / rowSize)) || [];
      return near.some((other) => {
        const gap = Math.max(other.left - left - boxWidth, left - other.left - other.boxWidth);
        // Gleiche Grundlinie, bei g, p und q etwas tiefer. Eine Tabellenlinie ist deutlich höher als die Schrift daneben.
        const drop = other.top + other.boxHeight - lowest;
        return gap < boxHeight * 0.45 && other.boxHeight > boxHeight * 0.6 && other.boxHeight < boxHeight * 1.6 &&
          drop > -boxHeight * 0.12 && drop < boxHeight * 0.4 && other.top > top - boxHeight * 0.4;
      });
    };
    for (const shape of suspects) {
      if (isLetter(shape)) continue;
      const { end } = collect(shape.seed, 2, 3);
      for (let k = 0; k < end; k++) {
        // Den weichen Rand der Linie mitnehmen, fremde Schrift daneben stehen lassen.
        const i = queue[k];
        const y = (i / width) | 0, x = i - y * width;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue;
            const n = yy * width + xx;
            if (n !== i && dark[n]) continue;
            rgba[n * 4] = rgba[n * 4 + 1] = rgba[n * 4 + 2] = 255;
          }
        }
      }
    }
  }

  /** Quadratischer Ausschnitt mit der meisten Schrift, dazu dreimal weitergedreht (Reihenfolge wie rotation). */
  function pickTextWindow(rgba, width, height) {
    const cell = 24, size = Math.min(width, height, Math.max(520, Math.round(Math.min(width, height) * 0.5)));
    const columns = Math.max(1, Math.floor(width / cell)), rows = Math.max(1, Math.floor(height / cell));
    const sums = new Float64Array((columns + 1) * (rows + 1));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < columns; c++) {
        let dark = 0;
        for (let y = r * cell; y < (r + 1) * cell; y += 2) {
          for (let x = c * cell; x < (c + 1) * cell; x += 2) if (rgba[(y * width + x) * 4] < 140) dark++;
        }
        const share = dark / (cell * cell / 4);
        // Schrift bedeckt einen kleinen Teil des Papiers, Bilder und Flächen viel mehr.
        const text = share > 0.03 && share < 0.45 ? 1 : 0;
        const i = (r + 1) * (columns + 1) + c + 1;
        sums[i] = text + sums[i - 1] + sums[i - columns - 1] - sums[i - columns - 2];
      }
    }
    const span = Math.max(1, Math.floor(size / cell));
    let best = -1, left = 0, top = 0;
    for (let r = 0; r + span <= rows; r++) {
      for (let c = 0; c + span <= columns; c++) {
        const at = (y, x) => sums[y * (columns + 1) + x];
        const text = at(r + span, c + span) - at(r, c + span) - at(r + span, c) + at(r, c);
        if (text > best) { best = text; left = c * cell; top = r * cell; }
      }
    }
    left = Math.min(left, width - size);
    top = Math.min(top, height - size);
    const views = [0, 1, 2, 3].map((quarter) => {
      const out = new Uint8ClampedArray(size * size * 4).fill(255);
      for (let y = 0, o = 0; y < size; y++) {
        for (let x = 0; x < size; x++, o += 4) {
          const u = quarter === 0 ? x : quarter === 1 ? y : quarter === 2 ? size - 1 - x : size - 1 - y;
          const v = quarter === 0 ? y : quarter === 1 ? size - 1 - x : quarter === 2 ? size - 1 - y : x;
          const g = rgba[((v + top) * width + u + left) * 4];
          out[o] = out[o + 1] = out[o + 2] = g;
        }
      }
      return out.buffer;
    });
    return { size, views };
  }

  /** Wendet einen der fünf Modi samt Reglern direkt auf die Pixel an. */
  function applyLook(rgba, width, height, look) {
    const { mode, brightness, contrast, soften = true } = look;
    if (mode === "text") {
      prepareForText(rgba, width, height);
      return;
    }
    if (mode === "bw") {
      flattenLighting(rgba, width, height, soften);
      adaptiveThreshold(rgba, width, height, brightness, contrast);
      return;
    }
    if (mode === "original" || mode === "gentle") {
      if (soften && mode === "gentle") evenLighting(rgba, width, height);
      else if (soften) flattenLighting(rgba, width, height, true, true);
      if (brightness === 0 && contrast === 0) return;
      const curve = buildToneCurve(0, 255, brightness, contrast);
      for (let i = 0; i < rgba.length; i += 4) {
        rgba[i] = curve[rgba[i]];
        rgba[i + 1] = curve[rgba[i + 1]];
        rgba[i + 2] = curve[rgba[i + 2]];
      }
      return;
    }
    flattenLighting(rgba, width, height, soften);
    const curve = buildToneCurve(28, 216, brightness, contrast);
    if (mode === "gray") {
      for (let i = 0; i < rgba.length; i += 4) {
        const g = curve[(rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8];
        rgba[i] = rgba[i + 1] = rgba[i + 2] = g;
      }
      return;
    }
    for (let i = 0; i < rgba.length; i += 4) {
      const r = curve[rgba[i]], g = curve[rgba[i + 1]], b = curve[rgba[i + 2]];
      const l = (r * 77 + g * 150 + b * 29) / 256;
      rgba[i] = l + (r - l) * 1.18;
      rgba[i + 1] = l + (g - l) * 1.18;
      rgba[i + 2] = l + (b - l) * 1.18;
    }
  }

  /** Packt ein Schwarz-Weiß-Bild auf 1 Bit pro Pixel (1 = Weiß). */
  function packBits(rgba, width, height) {
    const stride = (width + 7) >> 3;
    const bits = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0, p = y * width * 4; x < width; x++, p += 4) {
        if (rgba[p] >= 128) bits[y * stride + (x >> 3)] |= 128 >> (x & 7);
      }
    }
    return bits;
  }

  /* ---------- 1.9 Hinweise zum Foto ---------- */

  const CUT_VIEW = 640; // lange Seite der Arbeitsfassung für den Blick auf angeschnittene Ränder

  /** Wie weit liegt jede Blattseite auf dem Bildrand? Anteile der Seite, null = gar nicht. */
  function findCutSides(corners) {
    const near = 0.012;
    const beyond = [(p) => p.y < near, (p) => p.x > 1 - near, (p) => p.y > 1 - near, (p) => p.x < near];
    const steps = 40;
    const cuts = corners.map((p, i) => {
      const q = corners[(i + 1) % 4];
      let best = null;
      for (const outside of beyond) {
        let from = -1, to = -1, hits = 0;
        for (let k = 0; k <= steps; k++) {
          if (!outside({ x: p.x + ((q.x - p.x) * k) / steps, y: p.y + ((q.y - p.y) * k) / steps })) continue;
          hits++;
          if (from < 0) from = k;
          to = k;
        }
        if (hits > steps * 0.35 && (!best || hits > best.hits)) best = { from: from / steps, to: to / steps, hits };
      }
      return best;
    });
    // Füllt das Blatt das Bild an allen vier Seiten, ist es meist schon ein fertiger Scan.
    return cuts.every(Boolean) ? [null, null, null, null] : cuts;
  }

  /** Schrift und Zeichnungen einer entzerrten Seite als Karte aus 0 und 1. */
  function mapInk(rgba, width, height, corners, alsoLight = false) {
    const wide = Math.max(edgeLength(corners, 0, 1, width, height), edgeLength(corners, 3, 2, width, height));
    const high = Math.max(edgeLength(corners, 1, 2, width, height), edgeLength(corners, 0, 3, width, height));
    const scale = CUT_VIEW / Math.max(wide, high);
    const w = Math.max(40, Math.round(wide * scale)), h = Math.max(40, Math.round(high * scale));
    const image = warpPerspective(rgba, width, height, corners, w, h);
    const luma = new Float32Array(w * h);
    for (let i = 0; i < luma.length; i++) {
      luma[i] = 290 * Math.log(((image[i * 4] * 77 + image[i * 4 + 1] * 150 + image[i * 4 + 2] * 29) / 256 + 60) / 60);
    }
    // Helle Schrift auf dunklem Grund wird für die Messung umgekehrt.
    if (alsoLight && median(Array.from(luma.filter((v, i) => i % 97 === 0))) < 175) for (let i = 0; i < luma.length; i++) luma[i] = 480 - luma[i];
    const closed = closeDarkDetails(luma, w, h, 7);
    const ink = new Uint8Array(w * h);
    for (let i = 0; i < ink.length; i++) ink[i] = closed[i] - luma[i] > 26 ? 1 : 0;
    return { ink, closed, w, h, letters: sortInk(ink, w, h) };
  }

  /**
   * Trennt Schrift von Papierkanten, Tisch und Schatten: Was am Rand hängt und sich lang an ihm
   * entlangzieht, wird aus ink gelöscht. Ergebnis: Lage aller Flecken in Buchstabengröße.
   */
  function sortInk(ink, w, h) {
    const long = Math.max(w, h);
    const seen = new Uint8Array(ink.length);
    const stack = new Int32Array(ink.length);
    const letters = [];
    for (let start = 0; start < ink.length; start++) {
      if (!ink[start] || seen[start]) continue;
      let top = 0, count = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      stack[top++] = start;
      seen[start] = 1;
      // stack bleibt vorn als Liste aller Punkte des Flecks stehen.
      for (let read = 0; read < top; read++) {
        const i = stack[read], x = i % w, y = (i / w) | 0;
        count++;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const k = ny * w + nx;
            if (ink[k] && !seen[k]) { seen[k] = 1; stack[top++] = k; }
          }
        }
      }
      const wide = x1 - x0 + 1, high = y1 - y0 + 1;
      const atTop = y0 < 5 || y1 > h - 6, atSide = x0 < 5 || x1 > w - 6;
      const alongTop = atTop && wide > 0.045 * long && wide > high * 1.8;
      const alongSide = atSide && high > 0.045 * long && high > wide * 1.8;
      // Auch eine schräg verlaufende Papierkante nahe am Rand ist keine Schrift.
      const outer = 0.08 * long;
      const thinLine = (wide > 0.12 * long && wide > high * 5 && (y1 < outer || y0 > h - outer)) ||
        (high > 0.12 * long && high > wide * 5 && (x1 < outer || x0 > w - outer));
      if (count < 4 || alongTop || alongSide || thinLine) {
        for (let k = 0; k < top; k++) ink[stack[k]] = 0;
      } else if (count >= 6 && Math.max(wide, high) < 0.12 * long) {
        letters.push({ x0: x0 / w, x1: x1 / w, y0: y0 / h, y1: y1 / h });
      }
    }
    return letters;
  }

  /**
   * Kennwerte für jede Seite des Blatts, die auf dem Bildrand liegt: Wie nah steht Schrift am Rand,
   * wie viel Rand wäre zu erwarten, und wie viel der Seite fehlt vermutlich?
   */
  function describeCuts(rgba, width, height, corners) {
    const cuts = findCutSides(corners);
    if (!cuts.some(Boolean)) return [];
    const page = mapInk(rgba, width, height, corners);
    const { ink, closed, w, h, letters } = page;
    // Zeile r in der Tiefe d hinter Seite i: Anteil Schrift auf dem Stück, das auf dem Bildrand liegt.
    const profile = (side, from, to) => {
      const across = side % 2 ? h : w, deep = side % 2 ? w : h;
      const a = Math.round(Math.max(0.04, from) * (across - 1)), b = Math.round(Math.min(0.96, to) * (across - 1));
      const rows = new Float32Array(deep), light = new Float32Array(deep);
      for (let d = 0; d < deep; d++) {
        let sum = 0, bright = 0, n = 0;
        for (let t = a; t <= b; t++) {
          const x = side === 0 ? t : side === 1 ? w - 1 - d : side === 2 ? w - 1 - t : d;
          const y = side === 0 ? d : side === 1 ? t : side === 2 ? h - 1 - d : h - 1 - t;
          sum += ink[y * w + x];
          bright += closed[y * w + x];
          n++;
        }
        rows[d] = n ? sum / n : 0;
        light[d] = n ? bright / n : 0;
      }
      return { rows, light, deep };
    };
    const mean = (list, from, to) => {
      let sum = 0, n = 0;
      for (let i = Math.max(0, Math.round(from)); i < Math.min(list.length, Math.round(to)); i++) { sum += list[i]; n++; }
      return n ? sum / n : 0;
    };
    const firstInk = (rows, limit) => {
      for (let d = 1; d < rows.length - 3; d++) if (rows[d] > limit && rows[d + 1] > limit * 0.6) return d;
      return rows.length;
    };
    const unit = CUT_VIEW;
    const margins = [0, 1, 2, 3].map((side) => (cuts[side] ? null : firstInk(profile(side, 0, 1).rows, 0.012) / unit)).filter((v) => v !== null && v > 0.012);
    const usual = margins.length ? median(margins) : 0.08;
    // Fehlt ein Stück, ist das Blatt kürzer als A4 im Verhältnis zu seiner anderen Seite.
    const aspect = estimateAspect(corners, width, height); // Breite zu Höhe
    let total = 0;
    for (const v of ink) total += v;
    const density = total / ink.length;
    return cuts.map((cut, side) => {
      if (!cut) return null;
      const { rows, light, deep } = profile(side, cut.from, cut.to);
      const near = firstInk(rows, 0.012), solid = firstInk(rows, 0.05);
      // Tisch oder Papierkante hinter dem Blatt ergeben nur am äußersten Rand Dunkles, danach bleibt es leer.
      let past = Math.round(0.022 * unit);
      while (past < rows.length && rows[past] > 0.012) past++;
      let next = past;
      while (next < rows.length - 1 && !(rows[next] > 0.012 && rows[next + 1] > 0.007)) next++;
      const lone = rows[Math.round(0.022 * unit)] <= 0.012 ? Math.min(0.3, (next - 0.022 * unit) / unit) : 0;
      const ratio = side % 2 ? aspect : 1 / aspect; // Länge in Schnittrichtung zu Länge der Schnittkante
      const upright = Math.abs(Math.log(ratio / 1.4142)) < Math.abs(Math.log(ratio * 1.4142));
      const missing = clamp(1 - ratio / (ratio > 0.72 ? 1.4142 : 0.7071), -0.3, 0.6);
      const band = (a, b) => mean(rows, a * unit, b * unit);
      // Buchstaben je Tiefe: Schrift besteht aus vielen kleinen Flecken, eine Kante nicht.
      const depths = letters.map((l) => {
        const t = side === 0 ? (l.x0 + l.x1) / 2 : side === 1 ? (l.y0 + l.y1) / 2 : side === 2 ? 1 - (l.x0 + l.x1) / 2 : 1 - (l.y0 + l.y1) / 2;
        if (t < cut.from || t > cut.to) return 9;
        return (side === 0 ? l.y0 : side === 1 ? 1 - l.x1 : side === 2 ? 1 - l.y1 : l.x0) * (deep / unit);
      }).sort((p, q) => p - q);
      const letterCount = [0.006, 0.02, 0.04, 0.07, 0.12].map((limit) => depths.filter((d) => d < limit).length);
      return {
        side, lone, letterCount, third: Math.min(0.3, depths[2] === undefined ? 0.3 : depths[2]), eighth: Math.min(0.3, depths[7] === undefined ? 0.3 : depths[7]), near: near / unit, solid: solid / unit, usual, missing, upright, density, share: cut.to - cut.from,
        bands: [band(0, 0.006), band(0.006, 0.02), band(0.02, 0.04), band(0.04, 0.07), band(0.07, 0.12), band(0.12, 0.25)],
        shade: (mean(light, 0.02 * unit, 0.06 * unit) - mean(light, 0, 0.012 * unit)) / 100,
        deep: deep / unit
      };
    }).filter(Boolean);
  }

  // Eingestellt an rund 4500 künstlich und 135 wirklich angeschnittenen Blatträndern.
  const CUT_WEIGHTS = [8.326, 1.582, 0.353, -0.322, -0.015, -0.064, 2.151, 1.117, 0.294, 0.691, -0.791, -0.357, -0.609, -1.403, 1.539, -1.664, 2.848, -0.194, -2.708, -0.491, -1.049, 0.604, 0.716, -1.01, 0.056, -0.143, -1.245, 0.607, -0.031, 1.689, -0.527, -0.249, 0.014, -0.255, 0.228, 0.207, -0.245];

  /**
   * Fehlt im Foto vermutlich Text? Ragt nur leerer Papierrand aus dem Bild, ist das kein Mangel.
   * Ergebnis 0 bis 1, 0 = das Blatt ist ganz im Bild.
   */
  function rateMissingText(rgba, width, height, corners) {
    const log = (v) => Math.log(v + 0.002) / 3;
    let worst = 0;
    for (const f of describeCuts(rgba, width, height, corners)) {
      const near = Math.min(f.near, 0.3), solid = Math.min(f.solid, 0.3), logNear = Math.log(near + 0.004);
      const values = [1, near * 10, solid * 10, logNear, Math.log(solid + 0.004), ...f.bands.map(log), f.usual * 10,
        Math.log((near + 0.004) / (f.usual + 0.01)), f.missing * 3, Math.max(0, f.missing) * 3, f.upright ? 1 : 0, f.upright ? f.missing * 3 : 0,
        f.density * 20, f.share, f.shade, f.deep, f.side === 0 ? 1 : 0, f.side === 2 ? 1 : 0, f.side % 2,
        f.side === 2 ? logNear : 0, f.side % 2 ? logNear : 0,
        f.lone * 10, Math.min(f.lone, 0.05) * 20, f.lone > 0.03 ? logNear : 0,
        ...f.letterCount.map((n) => Math.log(1 + n)), Math.log(f.third + 0.004), Math.log(f.eighth + 0.004), f.third * 10];
      const sum = values.reduce((total, v, k) => total + v * CUT_WEIGHTS[k], 0);
      worst = Math.max(worst, 1 / (1 + Math.exp(-sum)));
    }
    return worst;
  }

  /** Wie gelblich ist das Papier? Mittlere Differenz Rot minus Blau auf den hellen Stellen, geteilt durch die Helligkeit. */
  function paperTint(rgba, width, height, corners) {
    const values = [];
    for (let v = 1; v < 24; v++) {
      for (let u = 1; u < 24; u++) {
        const s = u / 24, t = v / 24;
        const at = (key) => (corners[0][key] * (1 - s) + corners[1][key] * s) * (1 - t) + (corners[3][key] * (1 - s) + corners[2][key] * s) * t;
        const x = clamp(Math.round(at("x") * width), 0, width - 1), y = clamp(Math.round(at("y") * height), 0, height - 1);
        const i = (y * width + x) * 4;
        values.push([rgba[i] + rgba[i + 1] + rgba[i + 2], rgba[i] - rgba[i + 2]]);
      }
    }
    const light = values.sort((a, b) => b[0] - a[0]).slice(0, values.length >> 1);
    return light.reduce((sum, [bright, tint]) => sum + (3 * tint) / Math.max(1, bright), 0) / light.length;
  }

  /**
   * Kennwerte für die wirkliche Größe eines Blatts: Seitenverhältnis und Schriftgröße im
   * Verhältnis zum Blatt. Gedruckte Schrift ist fast überall ähnlich groß, das Blatt nicht.
   */
  function describeSize(rgba, width, height, corners, aspect) {
    const { ink, w, h, letters } = mapInk(rgba, width, height, corners, true);
    // Laufen die Zeilen quer oder hochkant? Quer zu den Zeilen wechseln Schrift und Lücke am stärksten.
    const swing = (count, at) => {
      let sum = 0, before = 0, total = 0;
      for (let i = 0; i < count; i++) { const v = at(i); if (i) sum += Math.abs(v - before); before = v; total += v; }
      return sum / Math.max(1, total);
    };
    const rows = new Float32Array(h), columns = new Float32Array(w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) { rows[y] += 1 / w; columns[x] += 1 / h; }
    const across = swing(h, (y) => rows[y]) >= swing(w, (x) => columns[x]); // Zeilen laufen entlang der Breite
    const long = Math.max(w, h);
    const heights = letters.map((l) => (across ? (l.y1 - l.y0) * h : (l.x1 - l.x0) * w) + 1).filter((v) => v > 2 && v < long * 0.09).sort((a, b) => a - b);
    const lines = across ? rows : columns;
    // Zeilenabstand: Bei dieser Verschiebung passt das Zeilenmuster wieder auf sich selbst.
    let mean = 0;
    for (const v of lines) mean += v / lines.length;
    const match = (shift) => {
      let sum = 0;
      for (let i = 0; i + shift < lines.length; i++) sum += (lines[i] - mean) * (lines[i + shift] - mean);
      return sum / (lines.length - shift);
    };
    const own = match(0) || 1;
    let pitch = 0, best = 0.12;
    for (let shift = 4; shift < lines.length / 5; shift++) {
      const value = match(shift) / own;
      if (value > best * 1.15 && value >= match(shift - 1) / own && value >= match(shift + 1) / own) { best = value; pitch = shift; }
    }
    // Zeilenbild: Wo beginnt und endet jede Zeile, und wie breit ist ihre größte Lücke? Bons haben
    // links den Artikel und rechts den Preis, Buchseiten gleich lange, geschlossene Zeilen.
    const count = lines.length, reach = across ? w : h;
    const inkAt = (line, t) => (across ? ink[line * w + t] : ink[t * w + line]);
    const spans = [];
    let filled = 0;
    for (let i = 0; i < count; i++) {
      if (lines[i] <= 0.012) continue;
      let from = -1, to = -1, gap = 0;
      for (let t = 0; t < reach; t++) {
        if (!inkAt(i, t)) continue;
        if (from < 0) from = t;
        else gap = Math.max(gap, t - to);
        to = t;
      }
      filled++;
      spans.push([from / reach, to / reach, gap / reach]);
    }
    const average = (values) => values.reduce((sum, v) => sum + v, 0) / Math.max(1, values.length);
    const spread = (values) => { const m = average(values); return Math.sqrt(average(values.map((v) => (v - m) ** 2))); };
    const [starts, ends, gaps] = [0, 1, 2].map((k) => spans.map((span) => span[k]));
    // Mittelwert der mittleren Hälfte: genauer als ganze Punkte.
    const middle = heights.slice(heights.length >> 2, Math.ceil(heights.length * 0.75));
    return {
      aspect, across, count: letters.length,
      letter: middle.length ? middle.reduce((sum, v) => sum + v, 0) / middle.length / long : 0,
      pitch: pitch / long, rhythm: best,
      layout: [filled / count, average(starts), spread(starts), average(ends), spread(ends), average(gaps), spread(gaps),
        gaps.filter((gap) => gap > 0.2).length / Math.max(1, gaps.length)],
      chroma: paperTint(rgba, width, height, corners)
    };
  }

  const CARD_SHAPE = [85 / 55, 85.6 / 53.98]; // Visitenkarte bis Bankkarte
  const shapeOf = (kind) => (kind === "card" ? CARD_SHAPE : null);

  /** Karte oder Kassenbon? "" = etwas anderes oder nicht sicher genug. */
  function guessKind(rgba, width, height, corners) {
    const aspect = estimateAspect(corners, width, height);
    const long = Math.max(aspect, 1 / aspect);
    if (long < 1.47 || long > 9 || corners.every((c) => (c.x < 0.002 || c.x > 0.998) && (c.y < 0.002 || c.y > 0.998))) return "";
    return sortBySize(describeSize(rgba, width, height, corners, aspect));
  }

  // Eingestellt an rund 230 Bons, 120 Karten und 180 anderen schmalen Seiten, meist aus Büchern.
  const RECEIPT_WEIGHTS = [-14.352, 6.316, -2.03, 4.355, -2.689, 8.408, -3.425, -0.729, 0.741, 0.079, 0.775, 0.344, 0.589, 0.352];
  const CARD_WEIGHTS = [9.243, -4.684, 2.887, -1.18, 0.969, -2.707, 0.184, -2.144, -0.494, 2.001, 1.381];
  const KIND_ABOVE = 0.55;

  function sortBySize({ aspect, across, count, letter, layout }) {
    if (!letter) return "";
    const long = Math.max(aspect, 1 / aspect);
    const size = Math.max(letter * long, 0.004); // Schrifthöhe im Verhältnis zur kurzen Seite
    const isUpright = across === (aspect < 1);    // Zeilen laufen entlang der kurzen Seite
    const [filled, start, startSpread, end, endSpread, gap, gapSpread, wideGaps] = layout;
    const rate = (weights, values) => 1 / (1 + Math.exp(-values.reduce((sum, v, k) => sum + v * weights[k], 0)));
    const many = Math.log(1 + count) / 3;
    if (long < 1.68) {
      const scale = Math.log(size / 0.036);
      if (rate(CARD_WEIGHTS, [1, Math.abs(long - 1.566) * 10, scale, Math.abs(scale), many, filled * 3,
        start * 5, end * 5, endSpread * 5, wideGaps * 3, isUpright ? 0 : 1]) > KIND_ABOVE) return "card";
    }
    if (!isUpright) return "";
    const scale = Math.log(size / 0.028);
    const chance = rate(RECEIPT_WEIGHTS, [1, Math.log(long), Math.max(0, long - 1.9), scale, Math.abs(scale), many, filled * 3,
      start * 5, startSpread * 5, end * 5, endSpread * 5, gap * 5, gapSpread * 5, wideGaps * 3]);
    // Kassendrucker drucken immer gleich groß: Wirkt die Schrift groß, ist die Rolle schmal.
    return chance <= KIND_ABOVE ? "" : size > 0.036 ? "bon58" : "bon80";
  }

  /**
   * Schärfe der Schrift: Wie viel des örtlichen Kontrasts überwindet ein Schritt von
   * 1/1000 der Blattbreite? Scharfe Schrift liegt hoch, verwackelte niedrig.
   * null = zu wenig Schrift für eine Aussage.
   */
  function measureSharpness(rgba, width, height, corners) {
    const page = corners.map((p) => ({ x: p.x * width, y: p.y * height }));
    const size = Math.sqrt(Math.abs(polygonArea(page)));
    const at = (x, y) => {
      const i = (y * width + x) * 4;
      return (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
    };
    const reach = Math.max(4, Math.round(size * 0.008));
    const values = [[], []];
    for (let v = 1; v < 60; v++) {
      for (let u = 1; u < 60; u++) {
        const s = u / 60, t = v / 60;
        const x = Math.round((page[0].x * (1 - s) + page[1].x * s) * (1 - t) + (page[3].x * (1 - s) + page[2].x * s) * t);
        const y = Math.round((page[0].y * (1 - s) + page[1].y * s) * (1 - t) + (page[3].y * (1 - s) + page[2].y * s) * t);
        if (x < reach + 1 || y < reach + 1 || x > width - reach - 2 || y > height - reach - 2) continue;
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          let low = 255, high = 0, step = 0, before = at(x - dx * reach, y - dy * reach);
          for (let k = 1 - reach; k <= reach; k++) {
            const value = at(x + dx * k, y + dy * k);
            if (value < low) low = value;
            if (value > high) high = value;
            step = Math.max(step, Math.abs(value - before));
            before = value;
          }
          if (high - low > 24) values[dx ? 0 : 1].push(step / (high - low));
        }
      }
    }
    if (Math.min(values[0].length, values[1].length) < 30) return null;
    // Verwackeln verwischt nur eine Richtung: Es zählt die schlechtere.
    const upper = (list) => list.sort((a, b) => a - b)[Math.floor(list.length * 0.75)];
    return (Math.min(upper(values[0]), upper(values[1])) * size) / 1000;
  }

  /* ---------- 1.8 Aufträge (gleiche Schnittstelle in Worker und Hauptthread) ---------- */

  let editorSource = null;

  /** Entzerrt eine Seite und zieht sie glatt, sobald eine Wölbung (bend) bekannt ist. */
  function straighten(source, width, height, { corners, rotation = 0, format = "auto", dpi, bend = null, upscale = false, shape = null, trim = null }) {
    const turned = rotateCorners(corners, rotation);
    const linesUpright = bend && bend.turned !== (rotation % 2 === 1);
    const widening = !bend ? 1 : linesUpright ? 1 / bend.stretch : bend.stretch;
    const plan = planOutput(turned, width, height, format, dpi, upscale, widening, shape);
    let cut = turned;
    if (trim && !bend) {
      const place = pageToPhoto(corners, width, height, null);
      cut = rotateCorners(trim.map((p) => place(p.x, p.y)).map((p) => ({ x: (p.x + 0.5) / width, y: (p.y + 0.5) / height })), rotation);
    }
    const image = bend
      ? warpBent(source, width, height, corners, bend, rotation, plan.width, plan.height, trim)
      : warpPerspective(source, width, height, cut, plan.width, plan.height);
    return { plan, image };
  }

  /** Wölbung der Seite im Editor. Nur neue Ecken lösen eine neue Messung aus. */
  function editorBend(corners) {
    const key = JSON.stringify(corners);
    if (editorSource.bendKey !== key) {
      editorSource.bendKey = key;
      editorSource.bend = estimateBend(editorSource.pixels, editorSource.width, editorSource.height, corners);
    }
    return editorSource.bend;
  }

  const commands = {
    ping() {
      return { ok: true };
    },
    detect({ pixels, width, height, spread, thorough }) {
      return (thorough ? detectThoroughly : detectDocument)(new Uint8ClampedArray(pixels), width, height, Boolean(spread));
    },
    /** Erkennung plus entzerrte, noch ungefilterte Vorschau für jede gefundene Seite. */
    scan({ pixels, width, height, spread, dpi, flatten, thorough }) {
      const source = new Uint8ClampedArray(pixels);
      const detection = (thorough ? detectThoroughly : detectDocument)(source, width, height, spread);
      const proofs = detection.pages.map((corners) => {
        const bend = flatten && detection.found ? estimateBend(source, width, height, corners) : null;
        const kind = detection.found ? guessKind(source, width, height, corners) : "";
        const { plan, image } = straighten(source, width, height, { corners, dpi, bend, shape: shapeOf(kind) });
        const photo = detection.found
          ? { missingText: rateMissingText(source, width, height, corners), sharpness: measureSharpness(source, width, height, corners) } : null;
        const trim = detection.found ? findTrim(source, width, height, corners, bend) : null;
        return { corners, bend, trim, plan, photo, kind, pixels: image.buffer };
      });
      return { detection, proofs };
    },
    /** Neue Vorschau nach geänderten Ecken, Drehung oder umgeschaltetem Glattziehen. */
    proof({ pixels, width, height, corners, rotation, format, dpi, flatten, shape, tidy }) {
      const source = new Uint8ClampedArray(pixels);
      const bend = flatten ? estimateBend(source, width, height, corners) : null;
      const kind = guessKind(source, width, height, corners);
      const { plan, image } = straighten(source, width, height, { corners, rotation, format, dpi, bend, shape: shape === undefined ? shapeOf(kind) : shape });
      return { plan, bend, trim: tidy ? findTrim(source, width, height, corners, bend) : null, kind, pixels: image.buffer };
    },
    look({ pixels, width, height, look, trim, rotation = 0 }) {
      let image = new Uint8ClampedArray(pixels);
      if (trim && trimsEdges(look)) image = warpPerspective(image, width, height, turnTrim(trim, rotation), width, height);
      applyLook(image, width, height, look);
      return { pixels: image.buffer, width, height };
    },
    /** Endfassung für das PDF in voller Auflösung. */
    render({ pixels, width, height, corners, rotation, format, dpi, look, packed, upscale, bend, shape, trim }) {
      const { plan, image } = straighten(new Uint8ClampedArray(pixels), width, height,
        { corners, rotation, format, dpi, bend, shape, trim: trimsEdges(look) ? trim : null, upscale: upscale || look.mode === "bw" });
      applyLook(image, plan.width, plan.height, look);
      if (packed) return { plan, bits: packBits(image, plan.width, plan.height).buffer };
      return { plan, pixels: image.buffer };
    },
    /** Kleiner, schriftreicher Ausschnitt in allen vier Richtungen, um zu sehen, wie herum die Seite steht. */
    probe({ pixels, width, height, corners, rotation, format, bend }) {
      const { plan, image } = straighten(new Uint8ClampedArray(pixels), width, height, { corners, rotation, format, dpi: 200, bend, upscale: true });
      prepareForText(image, plan.width, plan.height);
      return pickTextWindow(image, plan.width, plan.height);
    },
    openEditor({ pixels, width, height }) {
      editorSource = { pixels: new Uint8ClampedArray(pixels), width, height };
      return { ok: true };
    },
    editorPreview({ corners, rotation, format, dpi, look, flatten, shape, tidy }) {
      if (!editorSource) return null;
      const { pixels, width, height } = editorSource;
      const bend = flatten ? editorBend(corners) : null;
      const trim = tidy && trimsEdges(look) ? findTrim(pixels, width, height, corners, bend) : null;
      const { plan, image } = straighten(pixels, width, height, { corners, rotation, format, dpi, bend, shape, trim });
      applyLook(image, plan.width, plan.height, look);
      return { plan, bent: Boolean(bend), pixels: image.buffer };
    },
    editorDetect({ spread, thorough }) {
      return editorSource ? (thorough ? detectThoroughly : detectDocument)(editorSource.pixels, editorSource.width, editorSource.height, spread) : null;
    },
    measure({ pixels, width, height, corners }) {
      return describeSize(new Uint8ClampedArray(pixels), width, height, corners, estimateAspect(corners, width, height));
    },
    closeEditor() {
      editorSource = null;
      return { ok: true };
    }
  };

  return {
    run(command, payload) {
      return commands[command](payload || {});
    }
  };
}
