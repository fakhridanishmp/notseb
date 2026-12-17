# notSEB — SEB Config Key Helper

A Manifest V3 Chrome/Chromium extension that lets a regular browser satisfy the
config-key check used by [Safe Exam Browser (SEB)](https://safeexambrowser.org)
exams. It computes the SEB config key hash locally and injects the headers an SEB
client would send.

> **Educational use only.** See [Disclaimer](#disclaimer).

## What it does

When you click a `seb://` / `sebs://` link or download a `.seb` config, the
extension:

1. Fetches the config from the exam server.
2. Parses it and computes the SEB config key hash:
   `SHA256(startURL + SHA256(whitespace-stripped JSON of the config))`.
3. Installs a `declarativeNetRequest` rule for the exam host that sends the
   headers an SEB client would send:
   - `X-SafeExamBrowser-ConfigKeyHash: <computed hash>`
   - `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 SEB/3.7.0`
   - `Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8`
   - `Accept-Language: en-US,en;q=0.5`
4. Asks for the config password when the config is password-encrypted.
5. Opens the exam's `startURL` with those headers in place.

The SEB identity headers are also sent when no config key hash could be
computed, so exam platforms that check only the user agent still see an SEB
client.

## Supported config types

| Type | Supported | Notes |
| --- | --- | --- |
| Plain XML / CK | Yes | Top-level `<dict>` key/value pairs |
| Compressed config key (`plnd`) | Yes | Gzip container |
| Password-encrypted config key (`pswd`) | Yes | Password prompted in a popup |
| Password-encrypted client config (`pwcc`) | No | Client config, not exam config |
| Public-key encrypted (`pkhs`, `phsk`) | No | Requires a private key |
| Server/Browser exam keys (`SEK`, `BEK`, `ABEK`, `ASK`) | No | Out of scope |

The XML parser is intentionally flat: nested dictionaries and arrays are not
fully parsed.

## Install (unpacked)

Requires a recent Chromium-based browser with Manifest V3 support (Chrome 88
or newer).

1. Clone or download this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select this `extension/` directory.
5. The extension appears as **notSEB - SEB Config Key Helper**.

There is no build step and no npm dependencies — the extension is plain ES
modules, so loading the folder is enough.

## Usage

1. Open the page that offers the exam configuration (the one that tells you SEB
   is required).
2. Click the `seb://` / `sebs://` link, or let the browser start the `.seb`
   download — the extension cancels the download and processes the config.
3. If prompted, enter the config password and press **OK**.
4. The extension navigates to the exam's `startURL` with the SEB headers
   attached. A small error page is shown if the config cannot be processed.

The injected headers are scoped to the exam host derived from the config, and
apply to all request types (documents, scripts, XHR, images, etc.) on that host.

## Project layout

| File | Purpose |
| --- | --- |
| `manifest.json` | Manifest V3 declaration, permissions, content script |
| `background.js` | Service worker: URL interception, config handling, DNR header rules |
| `content.js` | Catches `seb://` link clicks on exam pages |
| `config.js` | Config parsing/decryption and config key hash calculation |
| `plist.js` | Minimal flat SEB plist XML parser |
| `prompt.html` / `prompt.js` | Password prompt popup |
| `error.html` | Error page for failed config processing |

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `declarativeNetRequest` | Inject the `X-SafeExamBrowser-*` and SEB identity headers into exam requests |
| `storage` | Persist dynamic rule IDs, per-tab status and the last result |
| `webNavigation` | Detect `seb://` / `sebs://` navigations started by the page |
| `tabs` | Navigate the tab to the config's `startURL` after processing |
| `downloads` | Intercept and cancel automatic `.seb` downloads |
| `<all_urls>` | Fetch configs from arbitrary hosts and inject content script / headers |

## Debugging

- Open `chrome://extensions`, find notSEB, and choose **Inspect views: service
  worker** to read console output.
- Runtime state is in `chrome.storage.local`: `status:<tabId>`, `lastResult`,
  and `nextRuleId`.
- Active header rules can be inspected from the service worker console with
  `chrome.declarativeNetRequest.getDynamicRules()`.
- If a header does not appear, check that the request goes to the same host as
  the config's `startURL` — rules are host-scoped by design.

## Credits

Only the config-key logic below was ported from
[nSEA](https://github.com/Chiogros/nSEA) ("(not) Safe Exam Addon"), which follows
the [SEB config key documentation](https://safeexambrowser.org/developer/seb-config-key.html).

| Source in `nsea.py` | Ported here as |
| --- | --- |
| `seb_hash_from_config()` and `make_http_header_hash()` — hash the config, then `SHA256(startURL + configHash)` | `config.js` → `computeConfigKeyHash()` |
| `get_plain_config()`, `get_config_from_gzip()` and `decrypt_password()` — gzip detection, `plnd` / `pswd` containers, PBKDF2-SHA1 + AES-256-CBC decryption | `config.js` → `getPlainConfigBytes()`, `getConfigFromGzip()`, `decryptPassword()` |
| `seb_xml_to_dict()`, `sort_elements()` and `json_dumps_without_whitespaces()` — flat XML parsing, case-insensitive sorting, whitespace-free JSON | `plist.js` → `parseSebPlistXml()`; `config.js` → `sortElementsCaseInsensitive()`, `jsonDumpsWithoutWhitespace()` |

The browser-facing parts — `seb://` / `.seb` download interception, the password
popup, the `declarativeNetRequest` rules and the SEB identity headers — were
written for this extension and are not from nSEA.

## Disclaimer

This project is for educational purposes (especially about software-protection
mechanisms) and must not be used without permission. No guarantee is given and
the authors are not responsible for any usage of this tool.

Well, any online exam has a loophole somewhere — if you actually want a secure
assessment, go paper-based at a supervised physical test site, not online. Use
paid, human-supervised exams whenever possible.

## License

[MIT](LICENSE) — see `LICENSE` for the full text.
