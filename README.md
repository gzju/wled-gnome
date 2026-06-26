# WLED Control GNOME Extension

GNOME Shell extension to control a WLED device directly from the top panel.

## Overview

This project provides a lightweight panel menu for WLED with:
- Power toggle (on/off)
- Brightness slider
- Quick color actions
- Device URL update from the menu

This package is intended for GNOME users who want fast local control of WLED without opening a browser.

## Package Status

- Status: development
- Release target: personal/community usage
- Not deprecated
- UUID: `wled-control@gzju`
- Supported GNOME Shell versions: 48, 49

## Points Of Contact

- Maintainer: gzju
- Repository: https://github.com/gzju/wled-gnome
- Issues: https://github.com/gzju/wled-gnome/issues

## Repository Layout

- `src/metadata.json`: extension manifest
- `src/extension.js`: runtime panel/menu logic
- `src/prefs.js`: preferences controller
- `src/ui/prefs.ui`: GTK/libadwaita preferences UI
- `src/schemas/org.gnome.shell.extensions.wled.gschema.xml`: GSettings schema
- `scripts/dev-install.sh`: local sync/install helper
- `dist/`: packaged zip artifacts

## Build And Package

From repository root:

```bash
gnome-extensions pack src --out-dir dist --force
```

Expected output:

- `dist/wled-control@gzju.shell-extension.zip`

## Local Install And Enable

Install package:

```bash
gnome-extensions install --force dist/wled-control@gzju.shell-extension.zip
```

Enable extension:

```bash
gnome-extensions enable wled-control@gzju
```

If GNOME does not immediately pick changes on Wayland, logout/login.

## Development Workflow

Fast local deploy:

```bash
./scripts/dev-install.sh
```

What it does:
- syncs `src/` to `~/.local/share/gnome-shell/extensions/wled-control@gzju/`
- compiles schemas
- attempts disable/enable

## Basic Usage

1. Open extension preferences and set your WLED URL, for example `http://192.168.1.50`.
2. Open panel menu.
3. Use Power, Brightness, and Quick Colors.

## Troubleshooting

Check GNOME Shell logs:

```bash
journalctl --user -f /usr/bin/gnome-shell
```

Verify extension visibility:

```bash
gnome-extensions list | grep -i wled
```

## Documentation Links

- WLED JSON API: https://kno.wled.ge/interfaces/json-api/
- GNOME extension review guidelines: https://gjs.guide/extensions/review-guidelines/review-guidelines.html
- GNOME extensions CLI: `gnome-extensions help`

## License

This project is licensed under the MIT License.
See [LICENSE](LICENSE).

## AI Assistance

This extension was built with AI assistance for design, implementation, debugging, and documentation.
All functional choices, tests, and release decisions remain under maintainer responsibility.
