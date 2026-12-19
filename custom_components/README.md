# myCPD helper for Home Assistant

An alternative to the Cloudflare install: the same CPD helper, running inside your own Home Assistant. Use one or the other, not both. Use it when your AI app already reaches your Home Assistant, for example through [ha-mcp](https://github.com/homeassistant-ai/ha-mcp), and you don't want another connector.

Any AI app or agent that can run Home Assistant actions and read their answer can use it: Claude, ChatGPT, Gemini, a local model and others. Only Claude has been tested. Home Assistant's built-in MCP Server integration only offers Assist controls, so it can't run these actions by itself; ha-mcp can.

Not made or endorsed by RACGP. Tested on one Home Assistant so far; please report problems as an issue.

## Install

You need a free GitHub account ([github.com/signup](https://github.com/signup)) connected to the Marketplace, because it adds custom repositories through GitHub. No Cloudflare account is needed.

Buttons (they open your own Home Assistant; the first time, it asks for its address):

[![Open in Home Assistant Marketplace (HACS)](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=dmacwalter&repository=mycpd-helper&category=integration) [![Add the myCPD helper integration](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=mycpd)

1. Tap the first button, or in Home Assistant open **Settings, Marketplace** (called HACS before November 2026): choose **Add from link** and enter `https://github.com/dmacwalter/mycpd-helper` (type **Integration**).
2. Find **myCPD helper (RACGP)** in the Marketplace, download it, and restart Home Assistant.
3. Tap the second button, or go to **Settings, Devices & services, Add integration, myCPD helper**. Sign in with your RACGP username and password, then pick your role (MO, AVMO, SAVMO or RAVMO).
   - The helper tries to sign in once. If RACGP says no, it tells you and never retries, so your account can't be locked.
   - Change the role later under the integration's **Configure**.
4. In your AI app, say: "Use the mycpd actions in Home Assistant. Start by reading mycpd.get_rules." Then talk as usual: "Log 1 hour of EA for today's hypoxia lecture", "How's my CPD going?".
5. Before you log or change anything for the first time, say "Back up this year's CPD" (`mycpd.backup_all`) and download the ZIP from **Media, My media, mycpd**.

## How it works

- Every action is in the `mycpd` domain (`mycpd.progress`, `mycpd.check_draft`, `mycpd.quick_log` and so on) and hands its answer back when called with `return_response`. ha-mcp's call-service tool does that.
- **Evidence**: small files from the chat go through `mycpd.attach_file`. For bigger ones (certificates, photos), upload them in Home Assistant (**Media, My media, Upload**), then ask Claude to attach them; it passes the file name to `mycpd.attach_files`. Only files in Media or the config folder's `mycpd/evidence` folder can be attached. Once a file is safely in myCPD it's deleted from Home Assistant.
- **Statements, logbooks and backups** are saved in **Media, My media, mycpd**. Download them from there.

## Privacy

- Your RACGP username and password stay in this Home Assistant and are only sent to RACGP.
- Your CPD data goes only between Home Assistant and RACGP.
- To get the myCPD query texts, the helper shows its RACGP access token to the maintainer's store, which checks it's a genuine RACGP sign-in and reads nothing else from it.
- Your role is the only thing saved about you. Names and service numbers for year-end logbooks are used for that one document and not kept.
