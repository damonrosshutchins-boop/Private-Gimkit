# Private Gimkit

A private, password-gated proxy for [the Gimkit join page](https://www.gimkit.com/join).

The gateway asks for the private password, then opens Gimkit through a
service-worker proxy. It uses its own dedicated Bare Worker
(`https://private-gimkit-bare.damonrosshutchins.workers.dev/`); GitHub Pages
only serves the static page and proxy assets.

## How it works

- `index.html` is the password gate. The password is checked against a SHA-256
  hash in the page, then the service worker is unlocked for this browser.
- `sw.js` stores the unlocked state in Cache Storage and refuses top-level
  navigation to the proxy prefix until it is unlocked.
- `services/dynamic/` contains the self-hosted Dynamic proxy worker and client.
  The Pages workflow copies it to `/work/`.

## Deploy

Push to `main`; `.github/workflows/pages.yml` rebuilds and deploys the Pages
site. GitHub Pages must be set to **GitHub Actions** as its source. Deploy the
Bare transport separately from `bare-worker/` with Wrangler.

## Valence cheat loader

The old paste-and-run JavaScript injector is gone. The proxied Gimkit page now
has a single **Valence** button. Nothing is loaded when the page opens: the
button opens a warning dialog, and the user must tick the acknowledgement and
press **Load Valence** before `valence.js` is requested.

The warning is intentionally blunt. Valence is third-party cheat software from
X-Network, not code written or audited by this project. Using cheats can get a
Gimkit account **banned, reset, or permanently lost**, can wipe progress, and
violates Gimkit's rules. Valence runs unsandboxed in the proxied page with access
to the Gimkit session, and it loads remote code from `valence.x-network.lol`.
Use a throwaway account, if you use it at all.

The gateway serves `cheats.js` (the warning-gated button) and `valence.js` (the
vendor-supplied bookmarklet body). `valence.js` is the free Valence script
published on X-Network's Gimkit product page, with only the leading
`javascript:` bookmarklet prefix removed. There is no longer any text area or
arbitrary script runner in the proxy.

The vendor's iframe loader only posts its bundle back to Gimkit origins. To make
that same payload work through the proxy, `sw.js` serves a same-origin loader
page for the vendor loader URL and a fixed, unlocked-only `valence-bundle.js`
endpoint that fetches the free vendor bundle. `cheats.js` appends a one-time
token to that loader iframe and presents the matching loader message with the
vendor origin the bootstrap expects. The proxy host allowlist stays limited to
Gimkit's own hosts plus the cover-photo CDN its compatibility page requires; it
cannot be used to browse other sites.

## Security note

The Bare Worker only accepts Gimkit targets: `gimkit.com`, `gimkit.net`,
`gimkitconnect.com` (the realtime game servers), and `images.pexels.com` (kit
cover photos). Its CORS policy is intentionally public for the protocol, but it
cannot be used to fetch arbitrary sites. The Worker serves Bare v2 and v3 for
HTTP and Bare v1 for the WebSocket handshake that Dynamic's client uses.

This is a casual access gate, not server-side authentication. Anyone who can
run JavaScript in the page, or write the same Cache Storage entry from the
browser console, can bypass the gate. The password hash is public in the page
source. Use a server-side login if the content needs real access control.

The Valence loader intentionally runs third-party cheat code in the proxied
page. The warning and checkbox are guardrails, not a sandbox. A user who loads
Valence can expose their own Gimkit session, and cheating can result in account
loss. Keep the script pinned to a known vendor build and review a new vendor
build before replacing `valence.js`.
