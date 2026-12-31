/* Flauve: hält die App für den Flugmodus auf dem Gerät. */
"use strict";

const APP_CACHE = "autodocscanner-app-@@VERSION@@";
const LANGUAGE_CACHE = "autodocscanner-sprachen-1";
const APP_FILES = [
  "./", "manifest.webmanifest", "icon-180.png", "icon-512.png",
  "ocr/worker.js", "ocr/tesseract-core-simd-lstm.wasm.js",
  // Für "Über Flauve", auch ohne Internet.
  "lizenzen/Texterkennung-Apache-2.0.txt", "lizenzen/Texterkennung-Bibliotheken.txt", "lizenzen/Source-Serif-4-OFL-1.1.txt",
  "lizenzen/Unbounded-OFL-1.1.txt", "lizenzen/Schrift-OFL-1.1.txt", "lizenzen/Blattmodell-Trainingsdaten.txt", "lizenzen/Sprachmodell-Quellen.txt"
];
// Eigenes Modell und Wortliste für Verträge in "Gesichertes". Groß, deshalb lädt es nur neu, wenn es sich geändert hat.
const SENTENCES = "sprache.json?v=@@SPRACHE@@";
const FIRST_LANGUAGES = ["lang/deu.traineddata.gz", "lang/eng.traineddata.gz"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const app = await caches.open(APP_CACHE);
    // "reload" umgeht den Zwischenspeicher des Browsers, damit Updates wirklich neu sind.
    await app.addAll(APP_FILES.map((url) => new Request(url, { cache: "reload" })));
    const languages = await caches.open(LANGUAGE_CACHE);
    for (const url of FIRST_LANGUAGES) {
      if (!(await languages.match(url))) await languages.add(url);
    }
    if (!(await languages.match(SENTENCES))) {
      const response = await fetch(new Request(SENTENCES, { cache: "reload" }));
      if (!response.ok) throw new Error(String(response.status));
      // Die alte Fassung erst löschen, wenn die neue ganz da ist.
      const blob = await response.blob();
      await languages.delete("sprache.json", { ignoreSearch: true });
      await languages.put(SENTENCES, new Response(blob, { headers: { "Content-Type": "application/json" } }));
    }
    // Sofort übernehmen. Sonst wartet die neue Version, bis die App wirklich beendet wurde,
    // und auf dem iPad schläft sie meist nur im Hintergrund.
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("autodocscanner-app-") && name !== APP_CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    if (request.mode === "navigate") {
      const page = await caches.match("./", { ignoreSearch: true });
      return page || fetch(request);
    }
    const stored = await caches.match(request, { ignoreSearch: true });
    if (stored) return stored;
    const response = await fetch(request);
    if (response.ok && /\/lang\/[a-z_]+\.traineddata\.gz$/.test(url.pathname)) {
      const languages = await caches.open(LANGUAGE_CACHE);
      await languages.put(request, response.clone());
    }
    return response;
  })());
});
