# Changelog

All notable changes to this extension are documented here.

## Unreleased

### Added

- SEB identity headers on every request to the exam host: `User-Agent`
  (with `SEB/3.7.0`), `Accept` and `Accept-Language`.
- SEB identity headers are now installed even when config processing fails and
  no config key hash is available.
- `Credits` section in the README mapping the borrowed ideas to the code that
  implements them.

### Changed

- Renamed the extension to notSEB; internal message names and file names were
  updated accordingly. See the README for upstream attribution.

## 0.1.0

### Added

- Initial Manifest V3 extension.
- `seb://` / `sebs://` link interception and `.seb` download interception.
- Plain XML, `plnd` and `pswd` config support with password prompt.
- `X-SafeExamBrowser-ConfigKeyHash` header injection via
  `declarativeNetRequest`.
- Automatic navigation to the config's `startURL`.
