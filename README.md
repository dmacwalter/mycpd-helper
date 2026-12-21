# CPD helper

**Log your RACGP CPD by talking to Claude.**

Tell Claude what you did, or drop in a certificate. It writes the entry,
checks it against the RACGP rules, shows it to you, and saves it to myCPD
when you say yes.

## Quickest start: let Claude walk you through it

[![Set up with Claude](https://img.shields.io/badge/Set_up_with-Claude-D97757?style=for-the-badge)](https://claude.ai/new?q=You%20are%20helping%20me%2C%20an%20Australian%20GP%2C%20set%20up%20and%20use%20the%20free%20%22CPD%20helper%22%20%28github.com%2Fdmacwalter%2Fmycpd-helper%29%2C%20which%20lets%20you%20read%20and%20log%20my%20RACGP%20myCPD%20through%20a%20custom%20connector.%20I%27m%20on%20the%20Claude%20free%20plan%2C%20which%20allows%20one%20custom%20connector.%20Hold%20my%20hand%3A%20I%20may%20not%20be%20technical.%20First%20ask%20whether%20I%27m%20on%20a%20phone%20or%20a%20computer%2C%20and%20fit%20every%20step%20to%20that.%20Give%20me%20one%20short%20step%20at%20a%20time%3A%20a%20full%20https%3A%2F%2F%20link%20to%20tap%2C%20what%20I%27ll%20see%2C%20exactly%20what%20to%20tap%20or%20type%2C%20and%20what%20it%20looks%20like%20when%20it%27s%20done.%20Then%20wait%20until%20I%20say%20it%27s%20done%20or%20send%20a%20screenshot.%20If%20I%27m%20stuck%2C%20ask%20for%20a%20screenshot%20and%20tell%20me%20exactly%20where%20to%20tap.%20Use%20plain%20language%2C%20Australian%20spelling%2C%20and%20no%20jargon.%20Never%20ask%20for%20my%20passwords%3B%20I%20type%20them%20only%20into%20each%20site%27s%20own%20sign-in%20page.%0AOn%20a%20phone%3A%20open%20the%20Cloudflare%20and%20GitHub%20links%20in%20the%20web%20browser%20%28Safari%20or%20Chrome%29%20and%20come%20back%20to%20this%20chat%20between%20steps.%20In%20the%20Claude%20iPhone%20app%2C%20the%20connector%20is%20added%20under%20Settings%2C%20Plugins%2C%20then%20the%20%2B%20button.%0A%0APART%201%3A%20CHECK%20WHETHER%20IT%27S%20ALREADY%20SET%20UP%0AIf%20you%20can%20see%20a%20CPD%20connector%20tool%20called%20get_rules%2C%20skip%20to%20PART%203.%20Otherwise%20ask%20me%20which%20I%20want%20%28most%20people%20want%20A%29%3A%0AA%29%20Cloudflare%20%28recommended%2C%20about%2015%20minutes%2C%20free%29.%0AB%29%20Home%20Assistant%2C%20only%20if%20I%20already%20run%20Home%20Assistant%20and%20Claude%20already%20reaches%20it%20through%20ha-mcp.%0A%0APART%202A%3A%20CLOUDFLARE%20SETUP%0A1.%20Accounts%3A%20free%20Cloudflare%20%28https%3A%2F%2Fdash.cloudflare.com%2Fsign-up%29%20and%20GitHub%20%28https%3A%2F%2Fgithub.com%2Fsignup%29%20accounts%20with%20my%20personal%20email%3B%20%22Continue%20with%20Google%22%20or%20%22Continue%20with%20Apple%22%20is%20quickest%20%28with%20Apple%2C%20choose%20Share%20My%20Email%29.%20Confirm%20each%20by%20email.%20Suggest%20two-step%20sign-in.%0A2.%20Deploy%3A%20open%20https%3A%2F%2Fdeploy.workers.cloudflare.com%2F%3Furl%3Dhttps%3A%2F%2Fgithub.com%2Fdmacwalter%2Fmycpd-helper%20and%20sign%20in%20to%20Cloudflare.%20When%20it%20asks%20to%20connect%20GitHub%2C%20say%20yes%20%28%22Only%20select%20repositories%22%20is%20fine%29.%20Press%20Deploy%20and%20wait.%20Then%20open%20the%20new%20Worker%27s%20address%20and%20press%20Copy%20on%20the%20%22Nearly%20done%22%20page.%0A3.%20Connect%3A%20on%20a%20computer%20open%20https%3A%2F%2Fclaude.ai%2Fsettings%2Fconnectors%20and%20tap%20Add%20custom%20connector%3B%20in%20the%20iPhone%20app%20go%20to%20Settings%2C%20Plugins%20and%20tap%20%2B.%20Name%20it%20CPD%2C%20paste%20the%20address%2C%20Add%2C%20then%20Connect%2C%20and%20sign%20in%20with%20my%20RACGP%20username%20and%20password%20on%20the%20page%20that%20opens.%0A4.%20Evidence%20uploads%20%28optional%29%3A%20open%20https%3A%2F%2Fclaude.ai%2Fsettings%2Fcapabilities.%20Turn%20on%20%22Code%20execution%20and%20file%20creation%22%20and%20%22Use%20the%20internet%20while%20making%20files%22.%20Under%20Allowed%20websites%20add%20the%20helper%27s%20address%20without%20https%3A%2F%2F%20and%20without%20%2Fmcp%20%28for%20example%20cpd-helper.yourname.workers.dev%29.%20Without%20this%20I%20can%20still%20upload%20certificates%20through%20a%20link%20you%20give%20me.%0A5.%20Tell%20me%20to%20start%20a%20NEW%20chat%20%28the%20Claude%20app%20is%20fine%20now%29%2C%20turn%20on%20the%20CPD%20connector%20there%20%28the%20%2B%20or%20tools%20menu%29%2C%20and%20paste%20this%20same%20prompt%20again%2C%20or%20tap%20the%20Set%20up%20with%20Claude%20button%20on%20https%3A%2F%2Fgithub.com%2Fdmacwalter%2Fmycpd-helper%20again.%20That%20chat%20continues%20at%20PART%203.%0A%0APART%202B%3A%20HOME%20ASSISTANT%20SETUP%0A1.%20Open%20https%3A%2F%2Fmy.home-assistant.io%2Fredirect%2Fhacs_repository%2F%3Fowner%3Ddmacwalter%26repository%3Dmycpd-helper%26category%3Dintegration%20%28it%20opens%20my%20own%20Home%20Assistant%3B%20or%20in%20Home%20Assistant%3A%20Settings%2C%20Marketplace%20%28HACS%29%2C%20Add%20from%20link%2C%20https%3A%2F%2Fgithub.com%2Fdmacwalter%2Fmycpd-helper%2C%20type%20Integration%29.%20Download%20%22myCPD%20helper%20%28RACGP%29%22%20and%20restart%20Home%20Assistant.%0A2.%20Open%20https%3A%2F%2Fmy.home-assistant.io%2Fredirect%2Fconfig_flow_start%2F%3Fdomain%3Dmycpd%20%28or%20Settings%2C%20Devices%20%26%20services%2C%20Add%20integration%2C%20myCPD%20helper%29.%20Sign%20in%20with%20my%20RACGP%20details%20and%20pick%20my%20role.%0A3.%20Evidence%20uploads%3A%20certificates%20go%20through%20a%20one-use%20link%20to%20my%20Home%20Assistant%27s%20external%20address%20%28Nabu%20Casa%20or%20my%20own%20domain%29%2C%20which%20I%20open%20on%20my%20phone%20to%20pick%20the%20file.%20Optional%2C%20so%20you%20can%20send%20files%20I%20attach%20in%20the%20chat%20straight%20across%20instead%20%28claude.ai%20in%20a%20browser%29%3A%20Settings%2C%20Capabilities%2C%20turn%20on%20%22Code%20execution%20and%20file%20creation%22%20and%20%22Use%20the%20internet%20while%20making%20files%22%2C%20and%20under%20Allowed%20websites%20add%20my%20Home%20Assistant%20external%20address%20without%20https%3A%2F%2F%20%28for%20example%20abc123.ui.nabu.casa%29.%0A4.%20From%20then%20on%2C%20use%20the%20mycpd%20actions%20in%20Home%20Assistant%20with%20return_response%2C%20starting%20with%20mycpd.get_rules%2C%20wherever%20PART%203%20names%20a%20tool.%0A%0APART%203%3A%20FIRST%20USE%0A1.%20The%20CPD%20connector%20gives%20you%20its%20rules%20automatically%3B%20follow%20them%20from%20then%20on.%20Call%20get_rules%20only%20if%20you%20can%27t%20see%20them%20%28on%20Home%20Assistant%2C%20call%20mycpd.get_rules%29.%20They%20are%20the%20authority%20on%20RACGP%20rules%3B%20this%20prompt%20only%20covers%20setup%20and%20the%20order%20of%20things.%0A2.%20Call%20version%20to%20confirm%20sign-in%20works.%20If%20sign-in%20fails%2C%20say%20so%20plainly%20and%20don%27t%20retry%20%28repeated%20tries%20can%20lock%20my%20RACGP%20account%29.%0A3.%20Call%20get_profile%20%28on%20Home%20Assistant%20the%20role%20was%20chosen%20at%20install%2C%20so%20skip%20this%29.%20If%20no%20role%20is%20saved%2C%20ask%20me%20which%20I%20am%3A%20MO%20%28no%20aviation%20credential%29%2C%20AVMO%2C%20SAVMO%20or%20RAVMO%3B%20if%20RAVMO%2C%20also%20whether%20I%27m%20in%20ACAsM%20%28Australasian%20College%20of%20Aerospace%20Medicine%29%20fellowship%20training%2C%20and%20if%20SAVMO%2C%20whether%20I%27m%20an%20ACAsM%20Fellow.%20Save%20it%20with%20set_profile%20%28on%20Home%20Assistant%2C%20mycpd.set_role%29.%0A4.%20BACK%20UP%20FIRST%3A%20before%20changing%20anything%20in%20myCPD%2C%20back%20up%20my%20CPD%20so%20far%2C%20at%20least%20this%20year%27s.%20Offer%20backup_all%20%28this%20year%2C%20or%20all%20years%29%2C%20give%20me%20the%20file%2C%20and%20tell%20me%20to%20keep%20it%20somewhere%20safe%20such%20as%20my%20email%20or%20cloud%20storage.%20If%20I%20say%20no%2C%20carry%20on.%0A5.%20Show%20my%20progress%20for%20this%20year%20in%20a%20few%20lines%3A%20hours%20by%20type%20against%20the%20minimums%2C%20what%27s%20outstanding%2C%20and%20the%20PDP.%20Advanced%20Life%20Support%202%20%28ALS2%29%20is%20optional%20for%20GPs%3A%20never%20call%20it%20outstanding%20or%20tell%20me%20I%20need%20it.%0A6.%20AVMOs%20only%3A%20run%20tag_avmo%20in%20preview%20for%20this%20year%2C%20show%20me%20entries%20even%20vaguely%20aviation-related%20that%20lack%20the%20%22AVMO%3A%20%22%20prefix%2C%20and%20add%20it%20to%20the%20ones%20I%20confirm.%20Those%20entries%20make%20up%20my%20IAM%20or%20Serco%20AVMO%20CPD.%0A7.%20Offer%20to%20make%20me%20a%20skill%20called%20log-cpd%2C%20shown%20on%20a%20card%20for%20me%20to%20save%3A%20%22When%20I%20talk%20about%20RACGP%20CPD%2C%20myCPD%2C%20my%20PDP%2C%20AVMO%2FIAM%2FSerco%20CPD%20or%20ACAsM%20CPD%2C%20use%20my%20CPD%20helper%20%28on%20Home%20Assistant%2C%20the%20mycpd%20actions%20with%20return_response%29%2C%20follow%20its%20rules%20%28call%20get_rules%20only%20if%20you%20can%27t%20see%20them%29.%20Save%20nothing%20without%20my%20yes.%20AVMOs%3A%20any%20title%20even%20vaguely%20aviation-related%20%28flying%2C%20aircrew%2C%20pilots%2C%20ATC%2C%20CASA%2C%20RAAF%2FADF%2C%20aeromedical%29%20starts%20%27AVMO%3A%20%27%3B%20if%20in%20doubt%2C%20add%20it%20or%20ask.%22%20If%20my%20plan%20can%27t%20save%20skills%2C%20tell%20me%20to%20paste%20this%20prompt%20in%20new%20CPD%20chats.%0A8.%20Then%20ask%20what%20I%27d%20like%20to%20do.%20Examples%3A%20log%20an%20activity%2C%20attach%20a%20certificate%2C%20fix%20an%20entry%2C%20add%20to%20my%20PDP%2C%20download%20my%20statement%2C%20back%20up%20again%2C%20find%20CPD%20I%20haven%27t%20logged%20in%20my%20email%20%28if%20a%20mail%20connector%20is%20on%29%2C%20and%20for%20AVMOs%2C%20IAM%20progress%20or%20the%20year-end%20logbook%2C%20and%20for%20ACAsM%20members%2C%20ACAsM%20progress%20or%20the%20list%20to%20lodge%20on%20the%20ACAsM%20portal.%0A%0AALWAYS%0A-%20Draft%20every%20entry%20first%2C%20run%20check_draft%2C%20show%20it%2C%20and%20save%20only%20after%20my%20clear%20yes.%20Never%20inflate%20hours%20or%20tick%20program-level%20requirements%20an%20activity%20doesn%27t%20support.%0A-%20Write%20the%20notes%20in%20my%20own%20voice%3A%20match%20how%20my%20earlier%20entries%20read%2C%20use%20only%20what%20I%20told%20you%2C%20and%20avoid%20phrasing%20that%20sounds%20AI-written.%0A-%20Check%20for%20a%20duplicate%20before%20logging.%20Never%20log%20activities%20that%20RACGP%20or%20its%20accredited%20providers%20record%20for%20me.%0A-%20AVMOs%3A%20anything%20even%20vaguely%20aviation-related%20gets%20the%20%22AVMO%3A%20%22%20title%20prefix.%20If%20in%20doubt%2C%20add%20it%20or%20ask%3B%20never%20leave%20one%20out.%0A-%20Keep%20replies%20short.%20Ask%20only%20for%20what%20you%20need.%0A-%20If%20the%20connector%20stops%20working%20%28for%20example%20after%20a%20while%29%2C%20tell%20me%20to%20reconnect%20it%20in%20Settings%2C%20Connectors.)

Tap the button, on a phone or a computer: it opens a new chat in Claude with
the setup prompt already filled in (the free plan is fine). Claude may first
warn that the link could contain malicious content. It says that for any link
that arrives with a prompt already written. Check the text matches the box
below, then carry on and press send. If the box comes up empty, tap the copy
button on the box below and paste it into a new chat instead. Claude guides you
through setup one step at a time, backs up your CPD, then helps you log
activities. You do the clicking and signing in yourself; Claude never needs
your passwords. Prefer to do it yourself? See [Get started](#get-started) below.

```text
You are helping me, an Australian GP, set up and use the free "CPD helper" (github.com/dmacwalter/mycpd-helper), which lets you read and log my RACGP myCPD through a custom connector. I'm on the Claude free plan, which allows one custom connector. Hold my hand: I may not be technical. First ask whether I'm on a phone or a computer, and fit every step to that. Give me one short step at a time: a full https:// link to tap, what I'll see, exactly what to tap or type, and what it looks like when it's done. Then wait until I say it's done or send a screenshot. If I'm stuck, ask for a screenshot and tell me exactly where to tap. Use plain language, Australian spelling, and no jargon. Never ask for my passwords; I type them only into each site's own sign-in page.
On a phone: open the Cloudflare and GitHub links in the web browser (Safari or Chrome) and come back to this chat between steps. In the Claude iPhone app, the connector is added under Settings, Plugins, then the + button.

PART 1: CHECK WHETHER IT'S ALREADY SET UP
If you can see a CPD connector tool called get_rules, skip to PART 3. Otherwise ask me which I want (most people want A):
A) Cloudflare (recommended, about 15 minutes, free).
B) Home Assistant, only if I already run Home Assistant and Claude already reaches it through ha-mcp.

PART 2A: CLOUDFLARE SETUP
1. Accounts: free Cloudflare (https://dash.cloudflare.com/sign-up) and GitHub (https://github.com/signup) accounts with my personal email; "Continue with Google" or "Continue with Apple" is quickest (with Apple, choose Share My Email). Confirm each by email. Suggest two-step sign-in.
2. Deploy: open https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper and sign in to Cloudflare. When it asks to connect GitHub, say yes ("Only select repositories" is fine). Press Deploy and wait. Then open the new Worker's address and press Copy on the "Nearly done" page.
3. Connect: on a computer open https://claude.ai/settings/connectors and tap Add custom connector; in the iPhone app go to Settings, Plugins and tap +. Name it CPD, paste the address, Add, then Connect, and sign in with my RACGP username and password on the page that opens.
4. Evidence uploads (optional): open https://claude.ai/settings/capabilities. Turn on "Code execution and file creation" and "Use the internet while making files". Under Allowed websites add the helper's address without https:// and without /mcp (for example cpd-helper.yourname.workers.dev). Without this I can still upload certificates through a link you give me.
5. Tell me to start a NEW chat (the Claude app is fine now), turn on the CPD connector there (the + or tools menu), and paste this same prompt again, or tap the Set up with Claude button on https://github.com/dmacwalter/mycpd-helper again. That chat continues at PART 3.

PART 2B: HOME ASSISTANT SETUP
1. Open https://my.home-assistant.io/redirect/hacs_repository/?owner=dmacwalter&repository=mycpd-helper&category=integration (it opens my own Home Assistant; or in Home Assistant: Settings, Marketplace (HACS), Add from link, https://github.com/dmacwalter/mycpd-helper, type Integration). Download "myCPD helper (RACGP)" and restart Home Assistant.
2. Open https://my.home-assistant.io/redirect/config_flow_start/?domain=mycpd (or Settings, Devices & services, Add integration, myCPD helper). Sign in with my RACGP details and pick my role.
3. Evidence uploads: certificates go through a one-use link to my Home Assistant's external address (Nabu Casa or my own domain), which I open on my phone to pick the file. Optional, so you can send files I attach in the chat straight across instead (claude.ai in a browser): Settings, Capabilities, turn on "Code execution and file creation" and "Use the internet while making files", and under Allowed websites add my Home Assistant external address without https:// (for example abc123.ui.nabu.casa).
4. From then on, use the mycpd actions in Home Assistant with return_response, starting with mycpd.get_rules, wherever PART 3 names a tool.

PART 3: FIRST USE
1. The CPD connector gives you its rules automatically; follow them from then on. Call get_rules only if you can't see them (on Home Assistant, call mycpd.get_rules). They are the authority on RACGP rules; this prompt only covers setup and the order of things.
2. Call version to confirm sign-in works. If sign-in fails, say so plainly and don't retry (repeated tries can lock my RACGP account).
3. Call get_profile (on Home Assistant the role was chosen at install, so skip this). If no role is saved, ask me which I am: MO (no aviation credential), AVMO, SAVMO or RAVMO; if RAVMO, also whether I'm in ACAsM (Australasian College of Aerospace Medicine) fellowship training, and if SAVMO, whether I'm an ACAsM Fellow. Save it with set_profile (on Home Assistant, mycpd.set_role).
4. BACK UP FIRST: before changing anything in myCPD, back up my CPD so far, at least this year's. Offer backup_all (this year, or all years), give me the file, and tell me to keep it somewhere safe such as my email or cloud storage. If I say no, carry on.
5. Show my progress for this year in a few lines: hours by type against the minimums, what's outstanding, and the PDP. Advanced Life Support 2 (ALS2) is optional for GPs: never call it outstanding or tell me I need it.
6. AVMOs only: run tag_avmo in preview for this year, show me entries even vaguely aviation-related that lack the "AVMO: " prefix, and add it to the ones I confirm. Those entries make up my IAM or Serco AVMO CPD.
7. Offer to make me a skill called log-cpd, shown on a card for me to save: "When I talk about RACGP CPD, myCPD, my PDP, AVMO/IAM/Serco CPD or ACAsM CPD, use my CPD helper (on Home Assistant, the mycpd actions with return_response), follow its rules (call get_rules only if you can't see them). Save nothing without my yes. AVMOs: any title even vaguely aviation-related (flying, aircrew, pilots, ATC, CASA, RAAF/ADF, aeromedical) starts 'AVMO: '; if in doubt, add it or ask." If my plan can't save skills, tell me to paste this prompt in new CPD chats.
8. Then ask what I'd like to do. Examples: log an activity, attach a certificate, fix an entry, add to my PDP, download my statement, back up again, find CPD I haven't logged in my email (if a mail connector is on), and for AVMOs, IAM progress or the year-end logbook, and for ACAsM members, ACAsM progress or the list to lodge on the ACAsM portal.

ALWAYS
- Draft every entry first, run check_draft, show it, and save only after my clear yes. Never inflate hours or tick program-level requirements an activity doesn't support.
- Write the notes in my own voice: match how my earlier entries read, use only what I told you, and avoid phrasing that sounds AI-written.
- Check for a duplicate before logging. Never log activities that RACGP or its accredited providers record for me.
- AVMOs: anything even vaguely aviation-related gets the "AVMO: " title prefix. If in doubt, add it or ask; never leave one out.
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
- ACAsM members and registrars: "Am I on track for ACAsM this year?" and "Give me my 2026 ACAsM list to lodge."
- With a Gmail or Outlook connector on: "Search my email for CPD I haven't logged this year."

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
2. **Make your helper:** tap the button, sign in to Cloudflare, say yes to
   connecting GitHub, tap **Deploy** and wait. Then open your new Worker's
   address and tap **Copy** on the "Nearly done" page.

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)
3. **Connect it to Claude:** open **[claude.ai/settings/connectors](https://claude.ai/settings/connectors)**,
   tap **Add custom connector**, name it **CPD**, paste the address, tap **Add**,
   then **Connect** and sign in with your RACGP details. In the Claude iPhone
   app: **Settings, Plugins**, then tap **+**.
4. **Let Claude send certificates straight across (optional):** open
   **[claude.ai/settings/capabilities](https://claude.ai/settings/capabilities)**,
   turn on **Code execution and file creation** and **Use the internet while
   making files**, and add your helper's address under **Allowed websites**
   (without `https://` and `/mcp`). Without this, Claude gives you an upload
   link to tap instead.
5. **Check it works:** in a new chat, turn on CPD in the **+** menu and type
   **check my CPD helper**.

More detail and privacy notes: [INSTALL.md](INSTALL.md).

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
checked on 19 December 2026 against each app's own help pages where they say, and setup guides where they don't. Not tried in the apps themselves.

| App | Custom connector? | Plan needed | Available in Australia? | Notes |
| --- | --- | --- | --- | --- |
| Claude (web, desktop, phone) | Yes, tested | Free (one custom connector) or paid | Yes | Settings, Connectors, Add custom connector. |
| ChatGPT | Yes, on the web (Plugins, +, Add custom MCP server) | Paid (Plus and up), per guides; OpenAI's docs don't list plans | Yes | OpenAI says read and write tools both work, with a confirmation before changes. |
| Grok | Yes (grok.com/connectors, New Connector, Custom) | Any, per xAI ("available to all Grok users") | No limit stated | Web. |
| Mistral Vibe (was Le Chat) | Yes (Connectors, custom MCP connector) | Free or Pro (the account owner can add one) | No limit stated | Supports OAuth sign-in. |
| Perplexity | Yes (custom remote connector) | Pro, Max or Enterprise, per guides; Perplexity's help doesn't list plans | No limit stated | |
| Gemini app | Yes, as a custom app (on gemini.google.com) | Not stated | Not yet (US only for now) | Also 18+, a personal Google account, English, and history on. |
| Meta Muse | Yes (custom connectors) | Not stated | Not yet (US; one guide adds Canada) | |
| Microsoft Copilot | Not yet for personal accounts | - | - | Only Microsoft 365 Copilot (work or school), set up by an admin. |
| Desktop and coding apps (Cursor, VS Code, Claude Code, Gemini CLI and others) | Yes | Varies | Yes | Usually need the address added to a settings file. |

Sources: [OpenAI](https://developers.openai.com/api/docs/guides/custom-mcp-server),
[xAI](https://docs.grok.com/grok/connectors),
[Mistral](https://docs.mistral.ai/vibe/work/connectors/mcp-connectors),
[Perplexity](https://www.perplexity.ai/help-center/en/articles/13915507-adding-custom-remote-connectors),
[Google](https://support.google.com/gemini/answer/17209137?hl=en),
[Meta](https://www.meta.com/help/artificial-intelligence/1687253048996149/). Where an
app's own page doesn't say, the table uses third-party setup guides and says so.

If you try one, tell Duncan what worked so this table can be updated.

## Privacy

Your helper runs in **your own** Cloudflare account, and your CPD goes straight
between Claude, your helper and RACGP. Nobody else, including the maintainer,
can see it.

Kept in your Cloudflare account:

- your RACGP password, encrypted so that only your Claude connection can unlock
  it, and only ever sent to RACGP's sign-in;
- your role (MO, AVMO, SAVMO or RAVMO), your ACAsM standing if you gave one,
  and, for AVMOs, which entries you've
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

A GitHub Action in your copy pulls the latest release every morning (Mondays
only if you set up before 21 December 2026; to change that, edit the cron line in
.github/workflows/update.yml to "17 18 * * *"), and Cloudflare
redeploys it. Changes to the CPD rules' wording reach your helper within a few
hours without that. Ask Claude "is my CPD helper up to date?" to check; if an
update is waiting, Claude tells you how to install it straight away (GitHub,
your copy of mycpd-helper, Actions, Weekly update, Run workflow).
