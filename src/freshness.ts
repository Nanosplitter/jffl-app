/** Keep returning visitors on the current deploy instead of an older copy of the site. */

const ENTRY = /\/assets\/index-[\w-]+\.js/;
const RELOADED_KEY = 'jffl-reloaded-for';
const CHECK_INTERVAL_MS = 15 * 60_000;

/** The hashed entry script an index.html loads, or null when it has none. */
export function entryScript(html: string): string | null {
  return html.match(ENTRY)?.[0] ?? null;
}

/** True when the server's index.html loads a different build than this page. */
export function isNewerBuild(current: string | null, latest: string | null): boolean {
  return Boolean(current && latest && current !== latest);
}

function reloadOnce(marker: string) {
  try {
    if (sessionStorage.getItem(RELOADED_KEY) === marker) return;
    sessionStorage.setItem(RELOADED_KEY, marker);
  } catch { /* Reload anyway; the marker only stops loops. */ }
  location.reload();
}

/** Remove any service worker and cache left behind by an older version of the site. */
async function retireServiceWorkers() {
  try {
    const registrations = await navigator.serviceWorker?.getRegistrations() ?? [];
    await Promise.all(registrations.map(registration => registration.unregister()));
    if (typeof caches !== 'undefined') for (const key of await caches.keys()) await caches.delete(key);
  } catch { /* Nothing to remove. */ }
}

export function keepSiteFresh() {
  if (!import.meta.env.PROD) return;
  void retireServiceWorkers();

  // A chunk from the previous deploy is gone: load the new build instead of failing.
  window.addEventListener('vite:preloadError', event => {
    event.preventDefault();
    reloadOnce(`chunk:${location.pathname}`);
  });

  const current = [...document.scripts].map(script => entryScript(script.src)).find(Boolean) ?? null;
  let latest: string | null = null;
  const check = async () => {
    try {
      const response = await fetch('/index.html', { cache: 'no-store', credentials: 'omit' });
      if (response.ok) latest = entryScript(await response.text()) ?? latest;
    } catch { /* Try again later. */ }
  };
  const onVisible = async () => {
    if (document.visibilityState !== 'visible') return;
    await check();
    if (latest && isNewerBuild(current, latest)) reloadOnce(latest);
  };
  document.addEventListener('visibilitychange', () => { void onVisible(); });
  window.setInterval(() => { if (document.visibilityState === 'hidden') void check(); }, CHECK_INTERVAL_MS);
}
