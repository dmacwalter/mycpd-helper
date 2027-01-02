# CPD helper

**Log your RACGP CPD by just having a chat with Claude.**

> "Did an hour's practice meeting on asthma updates yesterday - can you log that?"

Logging CPD is one of those wee jobs that piles up. This makes it a lot
quicker. Tell Claude what you did, or drop in the certificate or the
course details, and it uses that to help you write the entry. It'll ask for
anything that's missing, give you a hand with the reflection, and suggest
whether the hours are EA, MO or RP. You check the draft, and once you say yes,
it'll log it for you in myCPD, with the evidence uploaded.

It's free, it's private, and it was built by a GP who'd rather be doing
anything else than typing up CPD.

## What it'll do for you

- **Log it hands-free.** Use voice mode in the Claude app and talk instead of
  typing, so you can sort it on the drive home. On an iPhone you can even
  [get Siri to open it](#hey-siri-put-claude-on).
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

## Another option: no Claude account

Claude's still the one to go for, but there's a free iPhone app that needs no AI
account and no key. **[Fred MCP Client](https://apps.apple.com/au/app/fred-mcp-client/id6813252497)**
(someone else's app) runs on Apple's own AI. You need iOS 27 and an iPhone or iPad with Apple Intelligence.

Duncan asked it for the year's CPD hours and it got them right. Nobody has tried
logging with it yet, so for now it's a handy wee way to look things up.

1. Make your helper with the **Deploy to Cloudflare** button, as in step 1 of
   [the next section](#another-option-bring-your-own-ai-key).
2. Open Fred's settings and tap **Cloud**. It's Apple's bigger AI. **Device** is a much smaller one.
3. Next to **MCP Servers**, tap **+**, name it **CPD Helper** and add your helper's address.
4. If it says **Not Connected**, tap the blue arrow and sign in with your RACGP details.
5. Start a chat and say "I'm an MO, save my role" (or AVMO, SAVMO or RAVMO), then
   ask "How many CPD hours do I have this year?"

If you ask it to change anything, your helper sends you a link first. Nothing in
myCPD changes until you've checked that page and tapped yes.

## Another option: bring your own AI key

Claude's still the easiest way in, and the free plan's enough, so skip this
unless you're curious.

You can also use the helper from a phone app that runs on your own AI account
instead of a Claude plan. You pay for what you use, and you pick the model. Two
apps can do it, and both are someone else's:

- **[MCP Agent](https://apps.apple.com/au/app/mcp-agent/id6784016652)**
  is free, for iPhone and iPad (iOS 26 or later). Duncan tried it
  with an Anthropic key and Claude Haiku 5.5, and it looked up the year's hours
  correctly. **Logging doesn't work yet:** the app stops with an error (its own, not
  the helper's) before it gets to a draft, so use Claude for that. The app's free
  On-device AI isn't up to looking things up either (more below). There's
  a paid Pro version, but you only need that for voice chats or lots of servers.
- **Joey** is for iPhone and Android and costs about $8 ($7.99 on iPhone, $6.99
  on Android in January 2027). Nobody has tried it with the helper on a real phone yet.

1. **Make your helper.** Tap the button, sign in to Cloudflare (free), say yes
   to connecting GitHub, tap **Deploy** and wait.

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)
2. **Open your helper's address on your phone.** The "Nearly done" page has a
   **Copy** button for the address, and these steps for both apps.

**MCP Agent**

1. Get [MCP Agent](https://apps.apple.com/au/app/mcp-agent/id6784016652) and open it.
2. Tap **☰**, then **Engine**, and pick who does the thinking. **Cloud** uses your
   own Anthropic or OpenAI key, and is the one to go for. **On-device** is free and
   stays on your phone, but it's a much smaller model. Duncan asked it three
   times for the year's CPD hours, and it never found them.
3. Back on the front screen, tap **+**, name it **myCPD** and paste your helper's
   address.
4. When your helper's sign-in page opens, use your RACGP details. If it doesn't
   open, tap the refresh arrow at the top.
5. Open **Chat with the agent** and say "I'm an MO, save my role" (or AVMO, SAVMO
   or RAVMO). Then try "show my CPD progress".

If it says it can't see your CPD, check there's no red error under myCPD on the
front screen, then ask for the tool by name, such as `get_profile` (your role) or
`progress` (your hours).

**Joey**

Get it for [iPhone](https://apps.apple.com/au/app/joey-mcp-client/id6759186174)
or [Android](https://play.google.com/store/apps/details?id=com.kaiserapps.joey),
then follow the Joey steps on the "Nearly done" page. In Joey you connect an [OpenRouter](https://openrouter.ai) account, or your own
key for a service that works the same way as OpenAI's.

Whichever app you pick, set a spending limit on your AI account while you're at it.

**What would a year cost?** For about 40 entries plus the year-end bits, my rough
guess is under US$5 with Claude Haiku, or US$15 to US$70 with Claude Sonnet.
That's worked out from [January 2027 prices](https://platform.claude.com/docs/en/about-claude/pricing),
not measured, and OpenRouter (Joey only) may add a fee. Long chats cost more, so start a new
one each time.

**Got a model running at home?** Joey can also connect to one through something
like Ollama or LM Studio, and then there's nothing to pay per chat. I haven't
tried it with the helper. Your computer has to be on and your phone has to be able to
reach it (don't open it up to the whole internet to do that), and smaller models
are more likely to get things muddled, so read each change before you tap yes.

**Saving works a wee bit differently.** Claude shows you a draft and waits for
your yes. Joey doesn't make the AI ask. MCP Agent says it does, but that hasn't
been checked with the helper. So with either one your helper asks: you get a link,
check what's about to change, tap the button, then go back and say "done".
Nothing in myCPD changes until you've tapped it.

Certificates go through an upload link instead of the chat. This is all new, so if
you try either app, tell Duncan how it went.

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
- ACAsM registrars: "Fill in my ACAsM logbook from this term's CPD." [Here's how that works](#acasm-registrars-your-logbook).

## "Hey Siri, put Claude on"

Got an iPhone? A wee shortcut lets you start talking to Claude without touching
your phone. It takes about a minute, and the free plan's fine.

1. Open Apple's **Shortcuts** app and tap **+**.
2. Search for **Claude** and choose **Start Voice Conversation**. (Not "Open
   App", which opens Claude but doesn't start listening.)
3. Tap the name at the top, choose **Rename** and call it **Put Claude on**.

Now say "Hey Siri, put Claude on", then tell Claude what you did: "Log an hour's
practice meeting on asthma from yesterday." The shortcut's name is what Siri
listens for, so call it whatever you like.

Try it once before you rely on it in the car. Siri may ask you to unlock your
phone first, and if Claude can't see your CPD, open a chat and check CPD is
turned on in the **+** menu. Can't find the action? Update the Claude app.

## Which Claude model on the free plan?

Go with **Sonnet** if you can, but it's not critical. It's the more capable of
the two models you get for free, so the drafts may need less fixing. **Haiku**
is lighter and will do the job too, so switch to it if you keep hitting your
usage limit. Talking counts towards the same limit as typing.

Whichever you use, you still see the draft before anything's saved.

If you'll be dictating in the car, pick the model before you set off. Voice mode
starts with whichever one you last used in a typed chat, so choose Sonnet there
once. Use hands-free rather than push-to-talk, so there's no button to hold.

### Only add the connectors you'll use

The free plan gives you one custom connector, and that's the spot CPD takes. You
can still add ready-made ones from Claude's own list, like Gmail, but don't add
a pile of them just because you can. Connectors can eat into your usage limit,
so stick to the ones you actually use, and switch off any you don't need for
that chat in the **+** menu.

## ACAsM registrars: your logbook

Log it once in myCPD, and let the logbook sort itself out.

1. **Tell it you're a registrar:** "I'm an ACAsM registrar, save that." You only
   do this once.
2. **Log things as you go.** Courses, site visits, talks, mini-CEXs: chat about
   them like any other CPD and attach the signed form or certificate. Claude
   adds a wee line to the notes saying where it belongs in the logbook.
3. **At the end of term, or the year,** say "Fill in my ACAsM logbook". Claude
   shows you what's going where and what's missing, then gives you a link.
4. **Open the link and pick your logbook,** or start a new one if you haven't
   got one yet. Save the updated copy, and use that one next time.

Your pilot medicals go straight into that file, on your own phone or computer.
Each update keeps them. Please don't put applicants' names or reference numbers
in myCPD or the chat. The logbook never needs them there.

Have a read through before you send it to anyone. Ratings, comments and
signatures are still for you and your supervisor.

### The College's forms too

Training plan, learning needs, reflection, mini-CEX, case-based discussion,
critical appraisal, supervisor report: ask for one by name. "Help me with my
mini-CEX form for Tuesday's case", say.

Claude asks what happened, helps you write your bits, and gives you a link that
types them into the form. Your assessor's and supervisor's parts stay blank,
because those are theirs to write. Once everyone's signed, send the form back to
Claude to attach to the activity, and it's all in the one place.

Keep patients out of it: no names, numbers or anything that gives them away.

## Is it safe?

- Nothing gets saved without your yes. You always see the draft first. (In Fred, Joey or MCP Agent, you tap yes on a page of your own helper.)
- It runs in your own free Cloudflare account, not on anyone else's server.
  Your password and your CPD only ever go between Claude, your helper and
  RACGP. More under [Privacy](#privacy).
- It costs nothing. Claude's free plan allows one custom connector, and that's
  all this needs.

> Shared between colleagues. Not made or endorsed by RACGP.

---

## Set it up yourself

Rather do it yourself? Here are the same steps.

1. **Make free accounts** with your personal email (skip any you have):
   [Claude](https://claude.ai), [Cloudflare](https://dash.cloudflare.com/sign-up)
   and [GitHub](https://github.com/signup). **Continue with Google** or
   **Continue with Apple** is quickest. With Apple, choose **Share My Email**,
   because Cloudflare can't recover an account made with a hidden email.
2. **Make your helper:** tap the button below, sign in to Cloudflare, say yes
   to connecting GitHub, tap **Deploy** and wait. Open your new helper's
   address and tap the first **Copy** button on the "Nearly done" page.

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)
3. **Connect it to Claude:** on a computer, open
   [claude.ai/settings/connectors](https://claude.ai/settings/connectors) and
   tap **Add custom connector**. In the iPhone app, go to **Settings, Plugins**
   and tap **+**. Name it **CPD**, paste the address, tap **Add**, then
   **Connect**, and sign in with your RACGP details. The address works with or
   without `/mcp` on the end, so there's nothing to check or type.
4. **Let Claude reach your helper:** open
   [claude.ai/settings/capabilities](https://claude.ai/settings/capabilities),
   turn on **Code execution and file creation** and **Use the internet while
   making files**, and add your own helper's address under **Allowed websites**
   (without `https://` and `/mcp`). That lets Claude send certificates and
   fetch year-end forms by itself. Nowhere to add a website? The free plan may
   only allow package managers. Skip it, and Claude gives you a link to tap
   instead.
5. **Tell it your role:** start a new chat, turn on CPD in the **+** menu and
   type **I'm an MO, save my role** (or AVMO, SAVMO or RAVMO). It decides which
   rules and tools you get. AVMOs who send CPD to Serco, say that too.
6. **Check it works:** type **check my CPD helper**.

**Make Claude use it every time (optional).** Say: "Make me a skill called
log-cpd: whenever I talk about RACGP CPD, use my CPD helper connector and
follow its rules." Tap **Save** on the card Claude shows.

More detail: [INSTALL.md](INSTALL.md).

<details>
<summary><b>Already run Home Assistant? Install it there instead</b></summary>


For people who already run Home Assistant and connect their AI app to it
through ha-mcp. Handy when your one free Claude connector is already used by
Home Assistant, and it also works with other AI apps that can run Home
Assistant actions (untested). No Cloudflare account needed, but the
Marketplace asks you to connect a free [GitHub account](https://github.com/signup)
once, read-only.

Buttons (they open your own Home Assistant; the first time, it asks for its address):

[![Open in Home Assistant Marketplace (HACS)](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=dmacwalter&repository=mycpd-helper&category=integration) [![Add the myCPD helper integration](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=mycpd)

1. Tap the first button, or in Home Assistant open **Settings, Marketplace** (called HACS before
   November 2026). Choose **Add from link** and enter
   `https://github.com/dmacwalter/mycpd-helper` (type **Integration**).
2. Download **myCPD helper (RACGP)** and restart Home Assistant.
3. Tap the second button, or go to **Settings, Devices & services, Add integration, myCPD helper**: sign in
   with your RACGP details and pick your role.
4. In your AI app: "Use the mycpd actions in Home Assistant, starting with mycpd.get_rules."

Full steps and how evidence files work: [Home Assistant install](custom_components/README.md).

For a skill, say: "Make me a skill called log-cpd: whenever I talk about RACGP
CPD, use the mycpd actions in Home Assistant with return_response, starting
with mycpd.get_rules, and follow those rules."

</details>

<details>
<summary><b>Other AI apps (untested)</b></summary>

The helper is a standard MCP connector, so other AI apps that let you add a
custom connector by web address should work. Apart from Fred, Joey and MCP Agent, none
has been tested. Checked 19 December 2026 (those three: 2 January 2027); plans change often.

| App | Custom connectors | Plan | In Australia? |
| --- | --- | --- | --- |
| **Claude** | Yes, tested | Free (one) or paid | Yes |
| [Fred](#another-option-no-claude-account) (iPhone, iPad) | Looks up hours on an iPhone with Apple's cloud AI; logging not tried yet | Free app, no AI account or key | Yes |
| [Joey](#another-option-bring-your-own-ai-key) | Yes, its connection tested, not yet on a phone | Paid app, your own AI key | Yes |
| [MCP Agent](#another-option-bring-your-own-ai-key) (iPhone, iPad) | Looks up hours on an iPhone with your own key (Claude Haiku 5.5); free On-device AI doesn't manage it; logging stops with an error in the app | Free app, your own AI key or on-device | Yes |
| ChatGPT | Yes, on the web | Paid | Yes |
| Grok | Yes | Any | No limit stated |
| Mistral Vibe | Yes | Free or Pro | No limit stated |
| Perplexity | Yes | Pro and up | No limit stated |
| Gemini, Meta Muse | Yes | Not stated | Not yet (US only) |
| Microsoft Copilot | Work accounts only | - | - |

If you try one, tell Duncan how it went.

</details>

## Privacy

Your helper runs in **your own** Cloudflare account, and your CPD goes straight
between Claude, your helper and RACGP. Nobody else, including the maintainer,
can see it.

Kept in your Cloudflare account:

- your RACGP password, encrypted so that only your Claude connection can unlock
  it, and only ever sent to RACGP's sign-in;
- your role (MO, AVMO, SAVMO or RAVMO), your ACAsM standing if you gave one,
  and any minimum hours you set yourself;
- for AVMOs: which entries you've marked as aviation-related, IAM flags you've
  said are fine, how long each attached reflection is, whether you send CPD to
  IAM or an employer such as Serco (and the address, if you gave one), and when
  CASA last renewed you as a DAME, if you said. Your name is asked only when
  you make year-end reports, and is never saved;
- files for up to an hour: evidence on its way to myCPD, and statements waiting
  to be downloaded.

If you use Fred, Joey, MCP Agent or YamabikoChat, a change waiting for your yes is kept there too, for up to an hour.

Two things leave that path:

- What you type and attach in the chat is seen by Claude, as with any chat. In
  Joey, it and the CPD it looks up go to the AI service you chose instead:
  OpenRouter and the company behind the model, unless you set up another (or
  your own computer, if you run a model at home). In MCP Agent, that's Anthropic
  or OpenAI, or nobody if you pick On-device. In Fred, it's Apple's Private Cloud
  Compute, or nobody if you pick Device. Each
  has its own privacy rules, so have a look before you start, and keep patients
  out of it.
- Once a week your helper fetches the wording of its myCPD requests from the
  maintainer's store. Nothing about you goes with it: no name, email, member
  number, username or sign-in. The store keeps and logs nothing.

That's from version 0.6.7. Older versions show the store the pass RACGP gave
them at sign-in, which has your name, member number and username in it, and
they carry on doing that until they update. The store doesn't look at it,
save it or log it.

AVMOs only: the blank official IAM and Serco forms are kept for people who can
sign in to RACGP. The first time you ask for them, or make a year-end logbook,
your helper shows the store the pass RACGP gave it at sign-in. RACGP puts your
name, member number and username in that pass, and until it expires (about an
hour after sign-in) it could also open your myCPD. The store checks it's
genuine, doesn't save or log it, and hands back a forms pass. After that only
the forms pass is sent. It's the same for everyone, so it says nothing about
who you are. Your sign-in pass is sent again only if you set the helper up from
scratch, or if the maintainer withdraws the forms pass.

Claude then fills the forms in itself, using a small script from your helper
that works offline. So Claude sees what goes on the form, including your PMKeyS
number if you give it. You can leave that blank and write it in yourself. The
blank forms and the script stay on your helper for an hour, then they're gone.

If Claude can't fetch the forms, it gives you a link to a page on your own
helper that fills them in your browser. The filled forms, and any blank
forms you choose there, stay on your phone or computer. Your helper fetches the free software that page runs
on (Python) from two public sites, jsDelivr and PyPI, and sends them nothing
about you.

ACAsM registrars: the same kind of page updates your logbook and fills the
College's forms. The file you pick, pilot medicals and all, is opened in your browser and never sent anywhere.
If you've told the helper you're a registrar, it also fetches the College's blank
logbook or form from the store (if it's there), using the same forms pass as above.

To remove everything, delete the connector in Claude and the Worker in
Cloudflare.

## Updates

A GitHub Action in your copy pulls the latest release every morning (Mondays
only if you set up before 21 December 2026; to change that, edit the cron line in
.github/workflows/update.yml to "17 18 * * *"), and Cloudflare
redeploys it. Changes to the CPD rules' wording reach your helper within a few
hours without that. Ask Claude "is my CPD helper up to date?" to check; if an
update is waiting, Claude tells you how to install it straight away (GitHub,
your copy of mycpd-helper, Actions, Weekly update, Run workflow).

If you'd rather choose when to update, open your copy on GitHub, tap Actions,
then Weekly update, then the "..." menu and **Disable workflow**. You'd then
miss fixes until you turn it back on.
