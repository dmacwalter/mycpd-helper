# CPD helper

**Log your RACGP CPD by talking to Claude.**

Tell Claude what you did, or drop in a certificate. It writes the entry,
checks it against the RACGP rules, shows it to you, and saves it to myCPD
when you say yes.

## Quickest start: let Claude walk you through it

Tap the copy button on the box below, paste it into a **new chat** on
[claude.ai](https://claude.ai) (the free plan is fine) and send it. Claude
guides you through setup one step at a time, backs up your CPD, then helps you
log activities. You do the clicking and signing in yourself; Claude never needs
your passwords. Easiest on a computer. Prefer to do it yourself? See
[Get started](#get-started) below.

```text
You are helping me, an Australian GP, set up and use the free "CPD helper" (github.com/dmacwalter/mycpd-helper), which lets you read and log my RACGP myCPD through a custom connector. I'm on the Claude free plan, which allows one custom connector. Guide me one short step at a time: give me one step, wait until I say it's done or send a screenshot, then give the next. Use plain language, Australian spelling, and no jargon. Never ask for my RACGP, Cloudflare, GitHub or Google passwords; I type those only into those sites' own sign-in pages.

PART 1: CHECK WHETHER IT'S ALREADY SET UP
If you can see a CPD connector tool called get_rules, skip to PART 3. Otherwise ask me which I want (most people want A):
A) Cloudflare (recommended, about 15 minutes, free).
B) Home Assistant, only if I already run Home Assistant and Claude already reaches it through ha-mcp.

PART 2A: CLOUDFLARE SETUP
1. Accounts: I need free Cloudflare (dash.cloudflare.com/sign-up) and GitHub (github.com/signup) accounts, made with my personal email. Quickest is "Continue with Google" or "Continue with Apple" on each (with Apple, pick Share My Email, not Hide My Email). Confirm each by its email link. Suggest turning on two-step sign-in for both.
2. Deploy: open https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper and sign in to Cloudflare. When it asks to connect GitHub, say yes ("Only select repositories" is fine). Press Deploy and wait. Then open the new Worker's address and press Copy on the "Nearly done" page.
3. Connect: in Claude, Settings, Connectors, Add custom connector. Name it CPD, paste the address, Add, then Connect, and sign in with my RACGP username and password on the page that opens.
4. Evidence uploads (optional, on claude.ai in a browser): Settings, Capabilities. Turn on "Code execution and file creation" and "Use the internet while making files". Under Allowed websites add the helper's address without https:// and without /mcp (for example cpd-helper.yourname.workers.dev). Without this I can still upload certificates through a link you give me.
5. Tell me to start a NEW chat, turn on the CPD connector there (the + or tools menu), and paste this same prompt again. That chat continues at PART 3.

PART 2B: HOME ASSISTANT SETUP
1. In Home Assistant: Settings, Marketplace (HACS), Add from link, https://github.com/dmacwalter/mycpd-helper, type Integration. Download "myCPD helper (RACGP)" and restart Home Assistant.
2. Settings, Devices & services, Add integration, myCPD helper. Sign in with my RACGP details and pick my role.
3. From then on, use the mycpd actions in Home Assistant with return_response, starting with mycpd.get_rules, wherever PART 3 names a tool.

PART 3: FIRST USE
1. Call get_rules and follow those rules from then on. They are the authority on RACGP rules; this prompt only covers setup and the order of things.
2. Call version to confirm sign-in works. If sign-in fails, say so plainly and don't retry (repeated tries can lock my RACGP account).
3. Call get_profile (on Home Assistant the role was chosen at install, so skip this). If no role is saved, ask me which I am: MO (no aviation credential), AVMO, SAVMO or RAVMO, and save it with set_profile.
4. BACK UP FIRST: before changing anything in myCPD, back up my CPD so far, at least this year's. Offer backup_all (this year, or all years), give me the file, and tell me to keep it somewhere safe such as my email or cloud storage. If I say no, carry on.
5. Show my progress for this year in a few lines: hours by type against the minimums, what's outstanding, and the PDP. Advanced Life Support 2 (ALS2) is optional for GPs: never call it outstanding or tell me I need it.
6. Then ask what I'd like to do. Examples: log an activity, attach a certificate, fix an entry, add to my PDP, download my statement, back up again, and for AVMOs, IAM progress or the year-end logbook.

ALWAYS
- Draft every entry first, run check_draft, show it, and save only after my clear yes. Never inflate hours or tick program-level requirements an activity doesn't support.
- Check for a duplicate before logging. Never log activities that RACGP or its accredited providers record for me.
- Keep replies short. Ask only for what you need.
- If the connector stops working (for example after a while), tell me to reconnect it in Settings, Connectors.
```


## What you can say

- "Log yesterday's 1 h practice meeting on asthma updates."
- *(attach a certificate)* "Log this course and attach the certificate."
- "Where am I up to for 2026? What's missing?"
- "Fix the date on my diabetes audit entry."
- "Add a paragraph to my PDP reflection."
- "Download my CPD statement."
- "Back up all my CPD." (do this before you first change anything)
- AVMOs: "How am I going against the IAM minimums?" and "Make my 2026 AVMO logbook for Bupa."

## Good to know

- **Nothing changes without your yes.** Claude always shows you the draft first.
- **Private.** It runs in your own free Cloudflare account (or your own Home
  Assistant). Your password and CPD go only between Claude, your helper and RACGP.
- **Free to run.** Claude's free plan allows one custom connector.

## Get started

There are two ways to install it. Pick **one**. Most people want option 1.

### Option 1: Cloudflare (recommended, about 15 minutes)

1. **Make three free accounts** (skip any you already have), using your personal email:
   - Claude: [claude.ai](https://claude.ai)
   - Cloudflare: [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up)
   - GitHub: [github.com/signup](https://github.com/signup)

   **Quickest:** on each sign-up page choose **Continue with Google** or
   **Continue with Apple**. All three accept both, so there are no new
   passwords. Your Google or Apple account then lists all three in one place
   (Google: [myaccount.google.com/connections](https://myaccount.google.com/connections);
   Apple: Settings, your name, Sign-In & Security, Sign in with Apple), so you
   can see them and stop them later. Stopping that sign-in doesn't delete the
   accounts; delete them in each service if you want them gone.
   With Apple, choose **Share My Email** rather than Hide My Email: Cloudflare
   can't recover an account made with a hidden email.
2. **Tap the button below** and follow [INSTALL.md](INSTALL.md).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)

### Option 2 (alternative): Home Assistant Marketplace

Only if you already run Home Assistant **and** your AI app already connects to
it (for example through ha-mcp). This works with **any** AI app or agent that
can run Home Assistant actions and read their answer: Claude, ChatGPT, Gemini,
a local model and so on (all untested except Claude). Home Assistant's built-in
MCP Server integration only offers Assist controls, so it can't run these
actions on its own; ha-mcp can. Handy when your one free Claude connector is
already used by Home Assistant. No Cloudflare account needed, but the
Marketplace needs a free GitHub account connected (a one-time sign-in on GitHub's site; it can only read public information) to add a repository that isn't in its catalogue
([github.com/signup](https://github.com/signup)).

1. In Home Assistant, open **Settings, Marketplace** (called HACS before
   November 2026). Choose **Add from link** and enter
   `https://github.com/dmacwalter/mycpd-helper` (type **Integration**).
2. Download **myCPD helper (RACGP)** and restart Home Assistant.
3. **Settings, Devices & services, Add integration, myCPD helper**: sign in
   with your RACGP details and pick your role.
4. In your AI app: "Use the mycpd actions in Home Assistant, starting with mycpd.get_rules."

Full steps and how evidence files work: [Home Assistant install](custom_components/README.md).

### Before you start: back up this year's CPD

The first time you use the helper, before you log or change anything, say
**"Back up this year's CPD"** (or "Back up all my CPD"). Claude gives you a ZIP
of your activities, notes, PDP and statement. Keep it somewhere safe, such as
your email or cloud storage. Claude will offer this anyway the first time.

### After installing: make Claude use it every time (optional)

Ask Claude once to make a skill, so every chat (and Claude Duet) uses the
helper for CPD without you naming it. Paste the line for your option:

- **Cloudflare:** "Make me a skill called log-cpd: whenever I talk about RACGP
  CPD, use my CPD helper connector and follow its rules."
- **Home Assistant:** "Make me a skill called log-cpd: whenever I talk about
  RACGP CPD, use the mycpd actions in Home Assistant with return_response,
  starting with mycpd.get_rules, and follow those rules."

Claude shows the skill on a card; tap **Save**. Skills come with your Claude
account settings (Settings, Capabilities); if you can't save one, say the line
at the start of a chat instead.

> Test build, shared between colleagues. Not made or endorsed by RACGP.

---

## Other AI apps (untested)

The helper is a standard remote MCP server with OAuth sign-in, so other AI apps
that accept a custom MCP connector by URL should work. **None of these has been
tested with the CPD helper.** Plans and availability change often; this was
checked in December 2026 from public guides, not the apps themselves.

| App | Custom connector? | Plan needed | Notes |
| --- | --- | --- | --- |
| Claude (web, desktop, phone) | Yes, tested | Free (one custom connector) or paid | Settings, Connectors, Add custom connector. |
| ChatGPT | Yes, via Developer Mode on the web | Paid (Plus, Pro, Business, Enterprise, Edu) | Changing entries (write tools) may be limited on personal plans. |
| Grok | Yes (web, iOS, Android) | Not confirmed | Add a custom connector by URL with OAuth. |
| Mistral Le Chat | Yes | Reportedly free | Custom MCP connectors. |
| Perplexity | Yes | Pro or Max | Custom remote connectors. |
| Gemini app | Limited | Free | US only, 18+, personal Google account, English, Keep Activity on. Not available in Australia. |
| Meta Muse | Indirectly | Not confirmed | Muse builds its own connection when given the URL; US only. |
| Microsoft Copilot | No for individuals | - | Only through Copilot Studio (work accounts). |
| Desktop and coding apps (Cursor, VS Code, Claude Code, Gemini CLI and others) | Yes | Varies | Usually need the address added to a settings file. |

If you try one, tell Duncan what worked so this table can be updated.

## Privacy

Your helper runs in **your own** Cloudflare account, and your CPD goes straight
between Claude, your helper and RACGP. Nobody else, including the maintainer,
can see it.

Kept in your Cloudflare account:

- your RACGP password, encrypted so that only your Claude connection can unlock
  it, and only ever sent to RACGP's sign-in;
- your role (MO, AVMO, SAVMO or RAVMO) and, for AVMOs, which entries you've
  marked as aviation-related. Your name and employer are asked only when you
  make year-end reports, and are never saved;
- files for up to an hour: evidence on its way to myCPD, and statements waiting
  to be downloaded.

Two things leave that path:

- What you type and attach in the chat is seen by Claude, as with any chat.
- Once a week your helper fetches the myCPD request formats from the
  maintainer's store, showing a RACGP sign-in pass that proves you signed in.
  The pass carries your RACGP username, but not your name, email or member
  number. The store only checks the pass is genuine; it keeps and logs nothing,
  and never sees your password or your CPD.

To remove everything, delete the connector in Claude and the Worker in
Cloudflare.

## Updates

A weekly GitHub Action in your copy pulls the latest release, and Cloudflare
redeploys it. Ask Claude "is my CPD helper up to date?" to check.
