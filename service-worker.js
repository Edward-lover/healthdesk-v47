"use strict";

const cacheName = "healthdesk-shell-v4";
const shellUrls = ["./", "./app.js", "./styles.css", "./icon-192.png", "./icon-512.png", "./manifest.json"]
  .map((path) => new URL(path, self.registration.scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shellUrls)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(
    names.filter((name) => name.startsWith("healthdesk-shell-") && name !== cacheName)
      .map((name) => caches.delete(name)),
  )));
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || !shellUrls.includes(event.request.url)) return;
  event.respondWith(fetch(event.request, { cache: "no-store" }).catch(async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(event.request)) ?? Response.error();
  }));
});
