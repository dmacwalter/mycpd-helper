# CPD helper

**Log your RACGP CPD by just having a chat with Claude.**

> "Did an hour's practice meeting on asthma updates yesterday - can you log that?"

Logging CPD is one of those wee jobs that piles up. This makes it a lot
quicker. Tell Claude what you did, or drop in the certificate or the
course details, and it uses that to help you write the entry. It'll ask for
anything that's missing, give you a hand with the reflection, and suggest
whether the hours are EA, MO or RP. You check the draft, and once you say yes,
it'll log it for you in myCPD, with the evidence uploaded.

It's free and it's private. I'm a GP, and I built it because I'd rather be doing
anything else than typing up CPD.

## What it'll do for you

- **Log it hands-free.** Use voice mode in the Claude app and talk instead of
  typing, so you can sort it on the drive home. On an iPhone you can even
  [get Siri to open it](TIPS.md#hey-siri-put-claude-on).
- Turn a certificate or course page into an entry, with the evidence attached.
- Tell you where you're up to: hours by type, what's still missing, and your PDP.
- Fix old entries, add to your PDP reflection, download your statement, and
  back it all up.
- Dig through your email for CPD you forgot to log (if you have a Gmail or
  Outlook connector on).
- **For aviation medical officers:** it flags aviation-related entries in myCPD, pulls
  them together and exports them for the Institute of Aviation Medicine (IAM),
  Serco and ACAsM. It'll keep an eye on your CASA DAME renewal too.
- **For ACAsM registrars:** it fills in the College's logbook from what you've
  already logged in myCPD, so you only write things up once. It'll help with
  your parts of the assessment forms too.

### Log it once, use it for your other college

myCPD is the one place you log and store everything, so you only write things up
once. Tell the helper you're also in one of these colleges and it starts the
titles of that CPD with a flag. When the college wants to see it, ask for the
year and you get the entries and hours as a PDF and a spreadsheet.

| Flag | For | College |
|---|---|---|
| `LEGAL:` | anything legal or forensic | ACLM |
| `AESTHETIC:` | anything cosmetic or aesthetic | ACCSM, ACAM |
| `SKIN CANCER:` | anything to do with skin cancer | SCCA |
| `AVMO:` | anything to do with aviation | IAM, Serco, ACAsM, CASA |

For ACLM it also counts up to their 5 hours a year. I couldn't find a separate
number for the cosmetic, aesthetic or skin cancer colleges, so check with yours.
You still send it in yourself, on the college's own form if it has one. The
first three flags are new, and I've only tested them on made-up entries.

## Setting it up (about 15 minutes)

Tap the button below on your phone or computer. Claude opens with a setup
prompt ready to go (the free plan's fine) and walks you through it a step at a
time.

[![Set up with Claude](https://img.shields.io/badge/Set_up_with-Claude-D97757?style=for-the-badge)](https://claude.ai/new?q=You%20are%20helping%20me%2C%20an%20Australian%20GP%2C%20set%20up%20and%20use%20the%20free%20%22CPD%20helper%22%20%28github.com%2Fdmacwalter%2Fmycpd-helper%29%2C%20which%20lets%20you%20read%20and%20log%20my%20RACGP%20myCPD%20through%20a%20custom%20connector.%20I%27m%20on%20the%20Claude%20free%20plan%2C%20which%20allows%20one%20custom%20connector.%20Hold%20my%20hand%3A%20I%20may%20not%20be%20technical.%20First%20ask%20whether%20I%27m%20on%20a%20phone%20or%20a%20computer%2C%20and%20fit%20every%20step%20to%20that.%20Give%20me%20one%20short%20step%20at%20a%20time%3A%20a%20full%20https%3A%2F%2F%20link%20to%20tap%2C%20what%20I%27ll%20see%2C%20exactly%20what%20to%20tap%20or%20type%2C%20and%20what%20it%20looks%20like%20when%20it%27s%20done.%20Then%20wait%20until%20I%20say%20it%27s%20done%20or%20send%20a%20screenshot.%20If%20I%27m%20stuck%2C%20ask%20for%20a%20screenshot%20and%20tell%20me%20exactly%20where%20to%20tap.%20Use%20plain%20language%2C%20Australian%20spelling%2C%20and%20no%20jargon.%20Never%20ask%20for%20my%20passwords%3B%20I%20type%20them%20only%20into%20each%20site%27s%20own%20sign-in%20page.%0AOn%20a%20phone%3A%20open%20the%20Cloudflare%20and%20GitHub%20links%20in%20the%20web%20browser%20%28Safari%20or%20Chrome%29%20and%20come%20back%20to%20this%20chat%20between%20steps.%20In%20the%20Claude%20iPhone%20app%2C%20the%20connector%20is%20added%20under%20Settings%2C%20Plugins%2C%20then%20the%20%2B%20button.%0A%0APART%201%3A%20CHECK%20WHETHER%20IT%27S%20ALREADY%20SET%20UP%0AIf%20you%20can%20see%20a%20CPD%20connector%20tool%20called%20get_rules%2C%20skip%20to%20PART%203.%20Otherwise%20ask%20me%20which%20I%20want%20%28most%20people%20want%20A%29%3A%0AA%29%20Cloudflare%20%28recommended%2C%20about%2015%20minutes%2C%20free%29.%0AB%29%20Home%20Assistant%2C%20only%20if%20I%20already%20run%20Home%20Assistant%20and%20Claude%20already%20reaches%20it%20through%20ha-mcp.%0A%0APART%202A%3A%20CLOUDFLARE%20SETUP%0A1.%20Accounts%3A%20free%20Cloudflare%20%28https%3A%2F%2Fdash.cloudflare.com%2Fsign-up%29%20and%20GitHub%20%28https%3A%2F%2Fgithub.com%2Fsignup%29%20accounts%20with%20my%20personal%20email%3B%20%22Continue%20with%20Google%22%20or%20%22Continue%20with%20Apple%22%20is%20quickest%20%28with%20Apple%2C%20choose%20Share%20My%20Email%29.%20Confirm%20each%20by%20email.%20Suggest%20two-step%20sign-in.%0A2.%20Deploy%3A%20open%20https%3A%2F%2Fdeploy.workers.cloudflare.com%2F%3Furl%3Dhttps%3A%2F%2Fgithub.com%2Fdmacwalter%2Fmycpd-helper%20and%20sign%20in%20to%20Cloudflare.%20When%20it%20asks%20to%20connect%20GitHub%2C%20say%20yes%20%28%22Only%20select%20repositories%22%20is%20fine%29.%20Press%20Deploy%20and%20wait.%20Then%20open%20the%20new%20Worker%27s%20address%20and%20press%20the%20first%20Copy%20button%20on%20the%20%22Nearly%20done%22%20page.%0A3.%20Connect%3A%20on%20a%20computer%20open%20https%3A%2F%2Fclaude.ai%2Fsettings%2Fconnectors%20and%20tap%20Add%20custom%20connector%3B%20in%20the%20iPhone%20app%20go%20to%20Settings%2C%20Plugins%20and%20tap%20%2B.%20Name%20it%20CPD%2C%20paste%20the%20address%20%28with%20or%20without%20%2Fmcp%20on%20the%20end%2C%20both%20work%29%2C%20Add%2C%20then%20Connect%2C%20and%20sign%20in%20with%20my%20RACGP%20username%20and%20password%20on%20the%20page%20that%20opens.%0A4.%20Allowed%20website%3A%20open%20https%3A%2F%2Fclaude.ai%2Fsettings%2Fcapabilities.%20Turn%20on%20%22Code%20execution%20and%20file%20creation%22%20and%20%22Use%20the%20internet%20while%20making%20files%22.%20Under%20Allowed%20websites%20add%20my%20own%20helper%27s%20address%20without%20https%3A%2F%2F%20or%20%2Fmcp%20%28like%20cpd-helper.yourname.workers.dev%29%2C%20so%20you%20can%20send%20certificates%20and%20fetch%20forms%20yourself.%20If%20my%20plan%20can%27t%20add%20websites%20%28free%20may%20not%29%2C%20skip%20this%3A%20you%27ll%20give%20me%20links%20instead.%0A5.%20Tell%20me%20to%20start%20a%20NEW%20chat%20%28the%20Claude%20app%20is%20fine%20now%29%2C%20turn%20on%20the%20CPD%20connector%20there%20%28the%20%2B%20or%20tools%20menu%29%2C%20and%20paste%20this%20same%20prompt%20again%2C%20or%20tap%20the%20Set%20up%20with%20Claude%20button%20on%20https%3A%2F%2Fgithub.com%2Fdmacwalter%2Fmycpd-helper%20again.%20That%20chat%20continues%20at%20PART%203.%0A%0APART%202B%3A%20HOME%20ASSISTANT%20SETUP%0A1.%20Open%20https%3A%2F%2Fmy.home-assistant.io%2Fredirect%2Fhacs_repository%2F%3Fowner%3Ddmacwalter%26repository%3Dmycpd-helper%26category%3Dintegration%20%28it%20opens%20my%20own%20Home%20Assistant%3B%20or%20in%20Home%20Assistant%3A%20Settings%2C%20Marketplace%20%28HACS%29%2C%20Add%20from%20link%2C%20https%3A%2F%2Fgithub.com%2Fdmacwalter%2Fmycpd-helper%2C%20type%20Integration%29.%20Download%20%22myCPD%20helper%20%28RACGP%29%22%20and%20restart%20Home%20Assistant.%0A2.%20Open%20https%3A%2F%2Fmy.home-assistant.io%2Fredirect%2Fconfig_flow_start%2F%3Fdomain%3Dmycpd%20%28or%20Settings%2C%20Devices%20%26%20services%2C%20Add%20integration%2C%20myCPD%20helper%29.%20Sign%20in%20with%20my%20RACGP%20details%20and%20pick%20my%20role.%0A3.%20Evidence%20uploads%3A%20certificates%20go%20through%20a%20one-use%20link%20to%20my%20Home%20Assistant%27s%20external%20address%20%28Nabu%20Casa%20or%20my%20own%20domain%29%2C%20which%20I%20open%20on%20my%20phone%20to%20pick%20the%20file.%20Optional%2C%20so%20you%20can%20send%20files%20I%20attach%20in%20the%20chat%20straight%20across%20instead%20%28claude.ai%20in%20a%20browser%29%3A%20Settings%2C%20Capabilities%2C%20turn%20on%20%22Code%20execution%20and%20file%20creation%22%20and%20%22Use%20the%20internet%20while%20making%20files%22%2C%20and%20under%20Allowed%20websites%20add%20my%20Home%20Assistant%20external%20address%20without%20https%3A%2F%2F%20%28for%20example%20abc123.ui.nabu.casa%29.%0A4.%20From%20then%20on%2C%20use%20the%20mycpd%20actions%20in%20Home%20Assistant%20with%20return_response%2C%20starting%20with%20mycpd.get_rules%2C%20wherever%20PART%203%20names%20a%20tool.%0A%0APART%203%3A%20FIRST%20USE%0A1.%20Call%20get_rules%20once%20%28on%20Home%20Assistant%2C%20mycpd.get_rules%29%20before%20anything%20else%2C%20and%20follow%20it%20from%20then%20on.%20Those%20rules%20are%20the%20authority%20on%20RACGP%20CPD%3B%20this%20prompt%20only%20covers%20setup%20and%20the%20order%20of%20things.%0A2.%20Call%20version%20to%20confirm%20sign-in%20works.%20If%20sign-in%20fails%2C%20say%20so%20plainly%20and%20don%27t%20retry%20%28repeated%20tries%20can%20lock%20my%20RACGP%20account%29.%0A3.%20SET%20MY%20ROLE%3A%20call%20get_profile%20%28Home%20Assistant%20asked%20at%20install%2C%20so%20skip%20this%29.%20If%20none%20is%20saved%2C%20ask%20which%20I%20am%3A%20MO%20%28no%20aviation%20credential%29%2C%20AVMO%2C%20SAVMO%20or%20RAVMO%3B%20if%20RAVMO%2C%20also%20whether%20I%27m%20in%20ACAsM%20fellowship%20training%2C%20and%20if%20SAVMO%2C%20whether%20I%27m%20an%20ACAsM%20Fellow.%20Save%20it%20with%20set_profile%20%28on%20Home%20Assistant%2C%20mycpd.set_role%29%20and%20tell%20me%20it%27s%20saved.%20AVMOs%3A%20also%20ask%20if%20I%20send%20CPD%20to%20Serco.%0A4.%20BACK%20UP%20FIRST%3A%20before%20changing%20anything%20in%20myCPD%2C%20back%20up%20my%20CPD%20so%20far%2C%20at%20least%20this%20year%27s.%20Offer%20backup_all%20%28this%20year%2C%20or%20all%20years%29%2C%20give%20me%20the%20file%2C%20and%20tell%20me%20to%20keep%20it%20somewhere%20safe%20such%20as%20my%20email%20or%20cloud%20storage.%20If%20I%20say%20no%2C%20carry%20on.%0A5.%20Show%20my%20progress%20for%20this%20year%20in%20a%20few%20lines%3A%20hours%20by%20type%20against%20the%20minimums%2C%20what%27s%20outstanding%2C%20and%20the%20PDP.%20Advanced%20Life%20Support%202%20%28ALS2%29%20is%20optional%20for%20GPs%3A%20never%20call%20it%20outstanding%20or%20tell%20me%20I%20need%20it.%0A6.%20AVMOs%20only%3A%20run%20tag_avmo%20in%20preview%20for%20this%20year%2C%20show%20me%20entries%20even%20vaguely%20aviation-related%20that%20lack%20the%20%22AVMO%3A%20%22%20prefix%2C%20and%20add%20it%20to%20the%20ones%20I%20confirm.%20Those%20entries%20make%20up%20my%20IAM%20or%20Serco%20AVMO%20CPD.%0A7.%20Offer%20to%20make%20me%20a%20skill%20called%20log-cpd%2C%20shown%20on%20a%20card%20for%20me%20to%20save%3A%20%22When%20I%20talk%20about%20RACGP%20CPD%2C%20myCPD%2C%20my%20PDP%2C%20AVMO%2FIAM%2FSerco%20CPD%20or%20ACAsM%20CPD%2C%20use%20my%20CPD%20helper%20%28on%20Home%20Assistant%2C%20the%20mycpd%20actions%20with%20return_response%29%2C%20call%20get_rules%20once%20first%20and%20follow%20it.%20Save%20nothing%20without%20my%20yes.%20AVMOs%3A%20any%20title%20even%20vaguely%20aviation-related%20%28flying%2C%20aircrew%2C%20pilots%2C%20ATC%2C%20CASA%2C%20RAAF%2FADF%2C%20aeromedical%29%20starts%20%27AVMO%3A%20%27%3B%20if%20in%20doubt%2C%20add%20it%20or%20ask.%22%20If%20my%20plan%20can%27t%20save%20skills%2C%20tell%20me%20to%20paste%20this%20prompt%20in%20new%20CPD%20chats.%0A8.%20Then%20ask%20what%20I%27d%20like%20to%20do.%20Examples%3A%20log%20an%20activity%2C%20attach%20a%20certificate%2C%20fix%20an%20entry%2C%20add%20to%20my%20PDP%2C%20download%20my%20statement%2C%20back%20up%20again%2C%20find%20CPD%20I%20haven%27t%20logged%20in%20my%20email%20%28if%20a%20mail%20connector%20is%20on%29%2C%20and%20for%20AVMOs%2C%20IAM%20progress%20or%20the%20year-end%20logbook%2C%20and%20for%20ACAsM%20members%2C%20ACAsM%20progress%20or%20the%20list%20to%20lodge%20on%20the%20ACAsM%20portal.%0A%0AALWAYS%0A-%20Draft%20every%20entry%20first%2C%20run%20check_draft%2C%20show%20it%2C%20and%20save%20only%20after%20my%20clear%20yes.%20Never%20inflate%20hours%20or%20tick%20program-level%20requirements%20an%20activity%20doesn%27t%20support.%0A-%20Write%20the%20notes%20in%20my%20own%20voice%3A%20match%20how%20my%20earlier%20entries%20read%2C%20use%20only%20what%20I%20told%20you%2C%20and%20avoid%20phrasing%20that%20sounds%20AI-written.%0A-%20Check%20for%20a%20duplicate%20before%20logging.%20Never%20log%20activities%20that%20RACGP%20or%20its%20accredited%20providers%20record%20for%20me.%0A-%20AVMOs%3A%20anything%20even%20vaguely%20aviation-related%20gets%20the%20%22AVMO%3A%20%22%20title%20prefix.%20If%20in%20doubt%2C%20add%20it%20or%20ask%3B%20never%20leave%20one%20out.%0A-%20Keep%20replies%20short.%20Ask%20only%20for%20what%20you%20need.%0A-%20If%20the%20connector%20stops%20working%20%28for%20example%20after%20a%20while%29%2C%20tell%20me%20to%20reconnect%20it%20in%20Settings%2C%20Connectors.%20If%20it%20signs%20in%20but%20won%27t%20connect%20%28for%20example%20a%20502%20error%29%2C%20have%20me%20remove%20it%20and%20add%20it%20again%20with%20the%20first%20Copy%20button%20on%20the%20%22Nearly%20done%22%20page.)

A couple of things to know first:

- Claude might warn you the link "could contain malicious content". It says
  that for any link with a prompt already written in. The prompt is the one
  under "Read the setup prompt" below, so go ahead and press send.
- You do the tapping and signing in yourself. Claude never asks for your passwords.

If the chat opens empty, copy the prompt below and paste it into a new chat instead.

<details>
<summary><b>Read the setup prompt</b></summary>

```text
You are helping me, an Australian GP, set up and use the free "CPD helper" (github.com/dmacwalter/mycpd-helper), which lets you read and log my RACGP myCPD through a custom connector. I'm on the Claude free plan, which allows one custom connector. Hold my hand: I may not be technical. First ask whether I'm on a phone or a computer, and fit every step to that. Give me one short step at a time: a full https:// link to tap, what I'll see, exactly what to tap or type, and what it looks like when it's done. Then wait until I say it's done or send a screenshot. If I'm stuck, ask for a screenshot and tell me exactly where to tap. Use plain language, Australian spelling, and no jargon. Never ask for my passwords; I type them only into each site's own sign-in page.
On a phone: open the Cloudflare and GitHub links in the web browser (Safari or Chrome) and come back to this chat between steps. In the Claude iPhone app, the connector is added under Settings, Plugins, then the + button.

PART 1: CHECK WHETHER IT'S ALREADY SET UP
If you can see a CPD connector tool called get_rules, skip to PART 3. Otherwise ask me which I want (most people want A):
A) Cloudflare (recommended, about 15 minutes, free).
B) Home Assistant, only if I already run Home Assistant and Claude already reaches it through ha-mcp.

PART 2A: CLOUDFLARE SETUP
1. Accounts: free Cloudflare (https://dash.cloudflare.com/sign-up) and GitHub (https://github.com/signup) accounts with my personal email; "Continue with Google" or "Continue with Apple" is quickest (with Apple, choose Share My Email). Confirm each by email. Suggest two-step sign-in.
2. Deploy: open https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper and sign in to Cloudflare. When it asks to connect GitHub, say yes ("Only select repositories" is fine). Press Deploy and wait. Then open the new Worker's address and press the first Copy button on the "Nearly done" page.
3. Connect: on a computer open https://claude.ai/settings/connectors and tap Add custom connector; in the iPhone app go to Settings, Plugins and tap +. Name it CPD, paste the address (with or without /mcp on the end, both work), Add, then Connect, and sign in with my RACGP username and password on the page that opens.
4. Allowed website: open https://claude.ai/settings/capabilities. Turn on "Code execution and file creation" and "Use the internet while making files". Under Allowed websites add my own helper's address without https:// or /mcp (like cpd-helper.yourname.workers.dev), so you can send certificates and fetch forms yourself. If my plan can't add websites (free may not), skip this: you'll give me links instead.
5. Tell me to start a NEW chat (the Claude app is fine now), turn on the CPD connector there (the + or tools menu), and paste this same prompt again, or tap the Set up with Claude button on https://github.com/dmacwalter/mycpd-helper again. That chat continues at PART 3.

PART 2B: HOME ASSISTANT SETUP
1. Open https://my.home-assistant.io/redirect/hacs_repository/?owner=dmacwalter&repository=mycpd-helper&category=integration (it opens my own Home Assistant; or in Home Assistant: Settings, Marketplace (HACS), Add from link, https://github.com/dmacwalter/mycpd-helper, type Integration). Download "myCPD helper (RACGP)" and restart Home Assistant.
2. Open https://my.home-assistant.io/redirect/config_flow_start/?domain=mycpd (or Settings, Devices & services, Add integration, myCPD helper). Sign in with my RACGP details and pick my role.
3. Evidence uploads: certificates go through a one-use link to my Home Assistant's external address (Nabu Casa or my own domain), which I open on my phone to pick the file. Optional, so you can send files I attach in the chat straight across instead (claude.ai in a browser): Settings, Capabilities, turn on "Code execution and file creation" and "Use the internet while making files", and under Allowed websites add my Home Assistant external address without https:// (for example abc123.ui.nabu.casa).
4. From then on, use the mycpd actions in Home Assistant with return_response, starting with mycpd.get_rules, wherever PART 3 names a tool.

PART 3: FIRST USE
1. Call get_rules once (on Home Assistant, mycpd.get_rules) before anything else, and follow it from then on. Those rules are the authority on RACGP CPD; this prompt only covers setup and the order of things.
2. Call version to confirm sign-in works. If sign-in fails, say so plainly and don't retry (repeated tries can lock my RACGP account).
3. SET MY ROLE: call get_profile (Home Assistant asked at install, so skip this). If none is saved, ask which I am: MO (no aviation credential), AVMO, SAVMO or RAVMO; if RAVMO, also whether I'm in ACAsM fellowship training, and if SAVMO, whether I'm an ACAsM Fellow. Save it with set_profile (on Home Assistant, mycpd.set_role) and tell me it's saved. AVMOs: also ask if I send CPD to Serco.
4. BACK UP FIRST: before changing anything in myCPD, back up my CPD so far, at least this year's. Offer backup_all (this year, or all years), give me the file, and tell me to keep it somewhere safe such as my email or cloud storage. If I say no, carry on.
5. Show my progress for this year in a few lines: hours by type against the minimums, what's outstanding, and the PDP. Advanced Life Support 2 (ALS2) is optional for GPs: never call it outstanding or tell me I need it.
6. AVMOs only: run tag_avmo in preview for this year, show me entries even vaguely aviation-related that lack the "AVMO: " prefix, and add it to the ones I confirm. Those entries make up my IAM or Serco AVMO CPD.
7. Offer to make me a skill called log-cpd, shown on a card for me to save: "When I talk about RACGP CPD, myCPD, my PDP, AVMO/IAM/Serco CPD or ACAsM CPD, use my CPD helper (on Home Assistant, the mycpd actions with return_response), call get_rules once first and follow it. Save nothing without my yes. AVMOs: any title even vaguely aviation-related (flying, aircrew, pilots, ATC, CASA, RAAF/ADF, aeromedical) starts 'AVMO: '; if in doubt, add it or ask." If my plan can't save skills, tell me to paste this prompt in new CPD chats.
8. Then ask what I'd like to do. Examples: log an activity, attach a certificate, fix an entry, add to my PDP, download my statement, back up again, find CPD I haven't logged in my email (if a mail connector is on), and for AVMOs, IAM progress or the year-end logbook, and for ACAsM members, ACAsM progress or the list to lodge on the ACAsM portal.

ALWAYS
- Draft every entry first, run check_draft, show it, and save only after my clear yes. Never inflate hours or tick program-level requirements an activity doesn't support.
- Write the notes in my own voice: match how my earlier entries read, use only what I told you, and avoid phrasing that sounds AI-written.
- Check for a duplicate before logging. Never log activities that RACGP or its accredited providers record for me.
- AVMOs: anything even vaguely aviation-related gets the "AVMO: " title prefix. If in doubt, add it or ask; never leave one out.
- Keep replies short. Ask only for what you need.
- If the connector stops working (for example after a while), tell me to reconnect it in Settings, Connectors. If it signs in but won't connect (for example a 502 error), have me remove it and add it again with the first Copy button on the "Nearly done" page.
```

</details>

Rather do it yourself? The same steps are in [INSTALL.md](INSTALL.md). Already run
Home Assistant? [Install it there instead](custom_components/README.md).

**No Claude account?** There's a [free iPhone app that needs no AI account](OTHER-APPS.md#fred-free-no-ai-account).
Looking up your hours works. Saving an entry hasn't been tested yet. You can also
[bring your own AI key](OTHER-APPS.md#bring-your-own-ai-key).

## Before you change anything, back up

Say **"Back up this year's CPD"** and pop the ZIP somewhere safe, like your
email. Claude will offer the first time anyway.

## Things you can say

- "Where am I up to for 2026? What's missing?"
- *(attach a certificate)* "Log this course and attach the certificate."
- "Fix the date on my diabetes audit entry."
- "Add a paragraph to my PDP reflection."
- "Download my CPD statement."
- "Search my email for any CPD I haven't logged this year."
- AVMOs: "How am I going against the IAM minimums?", "Give me the blank IAM forms" or "Make my 2026 AVMO logbook for Serco." Claude fills in the official forms for you (or gives you a page that does), and you check and sign them.
- DAMEs: "CASA last renewed me in March 2025 for 3 years. What counts so far?"
- ACAsM: "Am I on track for ACAsM this year?"
- ACAsM registrars: "Fill in my ACAsM logbook from this term's CPD." [Here's how that works](ACASM.md).

**Logging something from 2027?** myCPD now also asks for an activity type and a
declaration. Claude suggests the type, and explains the declaration once a
year. After that, each draft just ends with "Declare and save?".

## Is it safe?

- **Nothing gets saved without your yes.** You always see the draft first.
- **It's yours.** The helper runs in your own free Cloudflare account, and I
  can't see your CPD. Your password is encrypted and only ever goes to RACGP's
  sign-in.
- **Claude sees what's in the chat,** as with any chat, so keep patients out of it.
- **AVMOs and ACAsM registrars:** to fetch the blank official forms, your helper first
  shows my small server (the store) your RACGP sign-in pass. It has your name and member
  number in it, and could open your myCPD for about an hour. The store doesn't save it.

All the detail, including how to remove everything, is in [PRIVACY.md](PRIVACY.md).

## More

- [Tips](TIPS.md): Siri, which free Claude model to pick, and making your usage go further
- [ACAsM registrars](ACASM.md): your logbook and the College's forms
- [Other apps](OTHER-APPS.md): Fred, MCP Agent, Joey and the rest
- [Updates](INSTALL.md#updates): they arrive by themselves

> Shared between colleagues. Not made or endorsed by RACGP.
