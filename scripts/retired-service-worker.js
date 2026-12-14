// jffl.org no longer uses a service worker. A browser that still has one from an
// older version of the site picks this file up as its update, which clears the old
// cache, removes the worker and reloads open tabs so they get the current site.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key);
    await self.registration.unregister();
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const tab of tabs) tab.navigate(tab.url).catch(() => {});
  })());
});
