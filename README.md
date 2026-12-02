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

## Manual script injector

The proxied Gimkit page has a small **Inject JS** button. It opens a paste box;
code runs only when the user presses **Run** or Ctrl/Cmd+Enter. Nothing is
auto-run, and the repository does not contain the obfuscated Gimkit script
supplied in chat.

The first time the injector is opened in a browser, it shows a warning that the
code runs unsandboxed with access to the proxied page and Gimkit session. The
user must acknowledge it before the paste box opens. Only run code you wrote or
fully trust. Running unauthorized scripts can violate Gimkit's rules and get
your account banned.

The runner accepts browser scripts, including top-level `await` and `return`.
Code with ES module syntax is executed as a blob module, so static/relative
imports may be limited by normal browser module rules. CommonJS `require` is
not available in browsers.

## Security note

The Bare Worker only accepts Gimkit targets. Its CORS policy is intentionally
public for the protocol, but it cannot be used to fetch arbitrary sites.

This is a casual access gate, not server-side authentication. Anyone who can
run JavaScript in the page, or write the same Cache Storage entry from the
browser console, can bypass the gate. The password hash is public in the page
source. Use a server-side login if the content needs real access control.

The manual injector intentionally executes pasted JavaScript in the proxied
page. Its warning and acknowledgement are guardrails, not a sandbox; a user who
runs malicious code can expose their own session.
