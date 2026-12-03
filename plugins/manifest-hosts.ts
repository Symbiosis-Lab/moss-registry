/**
 * For a test's stand-ins of moss's network calls: throws what moss answers for
 * a host the plugin's manifest does not list. `site` is the address the site
 * is served at.
 */
export function refuseUnlisted(manifest: { name: string; network: { hosts: string[]; site?: boolean } }, url: string, site = "notes.example.org"): void {
  const { hostname } = new URL(url);
  const listed = (host: string) => (host.startsWith("*.") ? hostname.endsWith(host.slice(1)) : host === hostname);
  if (manifest.network.hosts.some(listed) || (manifest.network.site && hostname === site)) return;
  throw new Error(`${manifest.name} tried to reach ${hostname}, which it does not list in its manifest.`);
}
