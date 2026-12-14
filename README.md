<p align="center"><img src="resources/icon.png" width="96" alt="Loupist"></p>

# Loupist · v0.3.0

Loupist is a local-first desktop workspace for investment research. Follow assets, track a portfolio, and keep research notes alongside the sources behind them. Use your own CLI agents to review documents or run recurring workflows. No Loupist server or account is required.

## Install

The v0.3.0 release targets the following channels. Check the version on the download page before installing.

| Platform            | Download                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| macOS 13.4 or later | [DMG for Apple silicon or Intel](https://github.com/loupistai/loupist/releases/tag/v0.3.0)                             |
| Windows x64         | [Per-user NSIS installer](https://github.com/loupistai/loupist/releases/download/v0.3.0/Loupist-Windows-x64-setup.exe) |
| Microsoft Store     | [Loupist · 9PNDL3CWJSB4](https://apps.microsoft.com/detail/9PNDL3CWJSB4)                                               |

For standalone downloads, compare the file's SHA-256 with the release checksums. Install updates from the same channel. The built-in updater is disabled.

## Coming from v0.2.x

Version 0.3.0 starts with a clean `loupist-desktop` profile. Your legacy databases, settings and credentials in `~/.loupist` stay untouched. There is no automatic import. To read existing notes, open **Knowledge Hub → Connect Markdown Folder** and select the folder containing your Markdown files.

## Privacy

Loupist stores your workspace data locally. Telemetry, hosted Loupist services and mobile pairing are disabled. Agents, remote hosts and data providers you configure can receive information you share with them. Review their permissions and terms before connecting.

## Development

See the [development guide](docs/development.md) for setup and [security policy](.github/SECURITY.md) for private reporting.

Loupist is a fork of [Orca](https://github.com/stablyai/orca) by Lovecast Inc. The desktop source is [MIT licensed](LICENSE). See [NOTICE](NOTICE) and [third-party notices](THIRD_PARTY_NOTICES.md) for attribution, data sources and separate terms.
