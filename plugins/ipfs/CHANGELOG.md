# Changelog — moss-plugin-ipfs

## 0.1.6

### Fixed

- A Pinata token that Pinata rejects is forgotten, so the next publish asks you to connect again. Before, the rejected token stayed stored and every publish failed the same way.

## 0.1.5

### Changed

- The icon is IPFS's own mark.

## 0.1.4

### Changed

- The bare `127.0.0.1` and `localhost` are gone from the hosts the plugin may reach, so it reaches only the local node's RPC (`:5001`) and gateway (`:8080`). Needs moss 0.15.30, the first that matches ports; older moss keeps 0.1.3.

## 0.1.3

### Changed

- The local node is listed with its ports (`127.0.0.1:5001`, `localhost:5001`, `*.ipfs.localhost:8080`), so a moss that matches ports reaches only the Kubo RPC and the gateway the reachability check opens, not every service on the computer. The bare `127.0.0.1` and `localhost` stay for older moss.

## 0.1.2

### Added

- The manifest lists the hosts the plugin contacts (`network`), so moss can refuse a request to any other host.

## 0.1.1

- The manifest declares `contributes.deploy_target`, so moss lists IPFS as a host from the registry index itself. The old `capabilities` list stays for older moss versions.

## 0.1.0

Initial release.

- `deploy` to IPFS via **Pinata** (v3 Files API) or a **local Kubo node** (RPC), behind
  one provider interface; byte-identical CIDs across backends.
- Structure verification on first deploy per provider (Pinata: from the upload response;
  local: via RPC `ls`); a proven-broken tree fails the deploy loudly — never a silent
  broken site.
- Stable **IPNS**: identity-backed names derived from a moss-held ed25519 key
  (`getKey`/`signWithKey`; record built and signed in-plugin, published via Kubo
  `routing/put`), falling back to the local node's keystore on older moss builds, with a
  unique per-project key name.
- **DNSLink** custom-domain support via the standard `dns_target` / `configure_domain`
  machinery.
- Gateway-portable sites: root-absolute HTML links rewritten to depth-relative on upload
  (default on), so the same build renders on subdomain and path-form gateways alike.
- Zero-click local node start: detects an installed `ipfs`, initializes and starts the
  daemon, and waits for it (never downloads binaries — missing installs get an in-app
  explanation with an install link); `node_rpc` supports always-on remote nodes.
- Optional **co-pin**: after a successful deploy, best-effort pin of the same CID to the
  other backend (never fails the deploy; only counted on an exact CID match).
