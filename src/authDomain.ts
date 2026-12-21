export function authDomainForHost(configured: string | undefined, hostname: string | undefined) {
  return hostname === 'jffl.org' ? hostname : configured;
}

/** Firebase Hosting preview channels (site--channel-hash.web.app) sign in through the project's auth domain,
 * which browsers treat as a third party. A redirect loses the result there, so those hosts always use a popup. */
export function needsPopupSignIn(hostname: string | undefined) {
  return !!hostname && hostname.includes('--') && hostname.endsWith('.web.app');
}
