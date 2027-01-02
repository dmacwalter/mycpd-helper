# myCPD helper for Home Assistant

An alternative to the Cloudflare install: the same CPD helper, running inside your own Home Assistant. Use one or the other, not both. Use it when your AI app already reaches your Home Assistant, for example through [ha-mcp](https://github.com/homeassistant-ai/ha-mcp), and you don't want another connector.

Any AI app or agent that can run Home Assistant actions and read their answer can use it: Claude, ChatGPT, Gemini, a local model and others. Only Claude has been tested. Home Assistant's built-in MCP Server integration only offers Assist controls, so it can't run these actions by itself; ha-mcp can.

Use an app that asks you before it runs an action. Home Assistant can't tell which app is calling, so the approval pages the Cloudflare version gives Fred, Joey, MCP Agent and YamabikoChat users aren't available here.

Not made or endorsed by RACGP. Tested on one Home Assistant so far; please report problems as an issue.

## Install

You need a free GitHub account ([github.com/signup](https://github.com/signup)) connected to the Marketplace, because it adds custom repositories through GitHub. No Cloudflare account is needed.

Buttons (they open your own Home Assistant; the first time, it asks for its address):

[![Open in Home Assistant Marketplace (HACS)](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=dmacwalter&repository=mycpd-helper&category=integration) [![Add the myCPD helper integration](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=mycpd)

1. Tap the first button, or in Home Assistant open **Settings, Marketplace** (called HACS before November 2026): choose **Add from link** and enter `https://github.com/dmacwalter/mycpd-helper` (type **Integration**).
2. Find **myCPD helper (RACGP)** in the Marketplace, download it, and restart Home Assistant.
3. Tap the second button, or go to **Settings, Devices & services, Add integration, myCPD helper**. Sign in with your RACGP username and password, then pick your role (MO, AVMO, SAVMO or RAVMO).
   - The helper tries to sign in once. If RACGP says no, it tells you and never retries, so your account can't be locked.
   - It also asks who you submit year-end CPD to: the RAAF Institute of Aviation Medicine (IAM; on by default for AVMO, RAVMO and SAVMO) and your employer (Serco AHS has official forms; Bupa and Defence not yet), plus your ACAsM standing.
   - Change these later under the integration's **Configure**.
4. In your AI app, say: "Use the mycpd actions in Home Assistant. Start by reading mycpd.get_rules." Then talk as usual: "Log 1 hour of EA for today's hypoxia lecture", "How's my CPD going?".
5. Before you log or change anything for the first time, say "Back up this year's CPD" (`mycpd.backup_all`) and download the ZIP from **Media, My media, mycpd**.

## How it works

- Every action is in the `mycpd` domain (`mycpd.progress`, `mycpd.check_draft`, `mycpd.quick_log` and so on) and hands its answer back when called with `return_response`. ha-mcp's call-service tool does that.
- **Evidence from a chat**: Claude asks for a one-use upload link (`mycpd.evidence_upload_link`, 15 minutes, for one file and one entry). Its code sandbox sends the file straight to Home Assistant, or Claude gives you the link to open on your phone and pick the file. Then `mycpd.attach_uploads` checks it and puts it in myCPD. This needs Home Assistant's external address (Nabu Casa or your own domain, under **Settings, System, Network**). The phone page always works (tested 21 Dec with a 125 KB PDF). To let Claude send a file you attach in the chat straight across (any size up to 15 MB): on claude.ai, **Settings, Capabilities**, turn on **Code execution and file creation** and **Use the internet while making files**, then add your Home Assistant external address (without https://) under **Allowed websites**. Start a new chat afterwards. Tiny files can still go as base64 (`mycpd.attach_file`), and files you put in **Media** yourself through `mycpd.attach_files`. Evidence is deleted from Home Assistant once it's in myCPD.
- **Statements, forms and backups** are saved in **Media, My media, mycpd**, and each comes with a download link that works for an hour, so Claude can fetch the file to show or check it.
- **Year-end forms** (`mycpd.year_end_forms`): the official IAM coversheet and log and/or the official Serco AHS coversheet (AHS_CG_215) and log (AHS_CG_209), each made separately, from the forms in your profile. The helper's own layout is made only if you ask. Put the blank official forms in **Media, My media, mycpd, templates** (your copy wins); otherwise the maintainer's copy is used where available. `mycpd.blank_forms` gives you the blank forms themselves. A form the helper doesn't recognise (changed fields or a different form code) is refused rather than guessed at. For the Serco coversheet, a signature image saved as `mycpd/private/signature.png` in the config folder is used only when you say so. Filled forms are marked OFFICIAL: Sensitive and stay in your Home Assistant.
- **Other colleges** (`mycpd.tag_college`, `mycpd.college_cpd`): if you're in a legal medicine, cosmetic or aesthetic, or skin cancer college, pick it under **Configure**. Those entries get a flag at the start of the title, and you can pull a year's worth out as a PDF and a spreadsheet.
- **ACAsM registrar log book** (`mycpd.acasm_logbook`): sorts the period's entries by the "ACAsM log:" line in their notes, then gives you a link to a page (served by your Home Assistant, for an hour) that adds them to your log book in your browser. Choose the log book you keep on your phone or computer, or start a new one if your profile says you're a registrar. Type your pilot medicals straight into that file: each update keeps them, and the file is never sent to Home Assistant, the store or your AI app. Rows already in it aren't added twice. The page's free software (Python) comes from jsDelivr and PyPI through Home Assistant, which sends them nothing about you.
- **ACAsM registrar forms** (`mycpd.acasm_form`): lists what the registrar writes on each of the College's PDF forms and how much fits, then gives you the same kind of page, which types the agreed text into a blank or part-filled form in your browser. Text already in the form is kept, a signed form is left alone, and ratings, assessors' and supervisors' comments and signatures are never filled.
- **CASA DAME designation** (`mycpd.casa_progress`): CASA sets no hours. It finds entries since your last renewal that count at re-appointment (ASAM, IAASM or AsMA conference; state events; MRO, RDAQ or RFDS courses; CASA eLearning) and says what period they would likely give. Give it your last renewal date and period once; it remembers them.
- **Requirements**: built-in minimums for IAM, Serco, RACGP and ACAsM by year, each shown with its source. If you get new requirements, give them to Claude (`mycpd.set_requirements`): what you upload wins over your own overrides, which win over the defaults.
- **`sensor.mycpd_progress`** checks the year's progress every morning (states `complete`, `N outstanding` or `error`), and in November reminds you once to check you have the current year-end forms.

## Privacy

- Your RACGP username and password stay in this Home Assistant and are only sent to RACGP.
- Your CPD data goes only between Home Assistant and RACGP.
- The wording of the helper's myCPD requests comes from the maintainer's store, weekly and after a restart. Nothing about you is sent for that: no name, email, member number, username or sign-in.
- The blank official IAM and Serco forms, and the ACAsM registrar log book, are only for people who can sign in to RACGP. If you haven't added your own copies, then the first time you ask for a year-end form the helper shows the store the access token RACGP gave it at sign-in. RACGP puts your name, member number and username in that token, and until it expires (about an hour after sign-in) it could also open your myCPD. The store checks it's genuine, doesn't save or log it, and hands back a forms pass. After that only the pass is sent. It's the same for everyone, so it says nothing about who you are. The token is sent again only if you remove and re-add the helper, or if the maintainer withdraws the pass.
- To never send it at all, put your own blank forms in Media, mycpd, templates before asking for a year-end form.
- Versions before 0.6.7 send that token every time they contact the store, until you update.
- Your profile (role, who you submit to, ACAsM standing, and an employer address if you give one) is saved. Names and service numbers for year-end forms are printed on that document only and not kept. Upload and download links use their own random one-time tokens, never your Home Assistant login, and expire within an hour.
