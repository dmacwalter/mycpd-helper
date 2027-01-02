# Install the CPD helper

About 15 minutes, on a phone or a computer. On a phone, open the Cloudflare
and GitHub links in your web browser (Safari or Chrome).

1. **Make two free accounts.** Sign up to [Cloudflare](https://dash.cloudflare.com/sign-up)
   and [GitHub](https://github.com/signup) with your personal email. **Continue with Google** or **Continue with Apple** is
   quickest. With Apple, choose **Share My Email**, because Cloudflare can't recover
   an account made with a hidden email. Open the
   confirmation email from each and tap the link. We recommend turning on
   two-step sign-in for both.
2. **Set up your helper.** Tap **[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)**. Sign in to Cloudflare when asked. It then asks to connect your GitHub: say yes, so it can put your own copy of the helper there (that's how updates reach you). If GitHub offers **Only select repositories**, that's fine. Then tap **Deploy** and wait for it to finish.
   Open your new Worker's address and tap the first **Copy** button on the "Nearly done" page.
3. **Connect it to Claude.** Open **[claude.ai/settings/connectors](https://claude.ai/settings/connectors)**
   and tap **Add custom connector** (in the Claude iPhone app: **Settings,
   Plugins**, then **+**). Name it **CPD**, paste the address, tap
   **Add**, then **Connect**. Sign in with your RACGP username and password.
   (The address works with or without `/mcp` on the end.)
4. **Let Claude reach your helper.** Open
   **[claude.ai/settings/capabilities](https://claude.ai/settings/capabilities)**. Make sure **Code execution and file
   creation** and **Use the internet while making files** are on. Under
   **Allowed websites**, add your own helper's address without `https://` and
   without `/mcp`, for example `cpd-helper.yourname.workers.dev`. That lets
   Claude send your certificates across and, for AVMOs, fetch and fill in your
   year-end forms.
   **Nowhere to add a website?** The free plan may only allow package managers.
   Skip this step. Claude gives you a link to upload certificates, and a link
   to a page that fills in your year-end forms.
5. **Tell it your role.** Start a new chat (the app is fine from now on), turn on
   the CPD connector in the + menu, and type **I'm an MO, save my role** (or
   AVMO, SAVMO or RAVMO). Don't skip this: it decides which rules and tools you
   get. AVMOs who also send CPD to Serco, say that too.
6. **Check it works.** Type: **check my CPD helper**. It should say the sign-in
   works.
7. **Back up before you start.** Before you log or change anything, type:
   **back up this year's CPD**. Save the ZIP somewhere safe.

**Make Claude use it every time (optional).** Say: "Make me a skill called
log-cpd: whenever I talk about RACGP CPD, use my CPD helper connector and
follow its rules." Tap **Save** on the card Claude shows.

**Signs in, but then won't connect?** Remove the CPD connector in Claude and add
it again with the first Copy button on the "Nearly done" page. Tapping
Reconnect isn't enough, because it keeps the old address. Then start a new chat.

**No Claude account?** Do steps 1 and 2, then follow the steps for your app on the
"Nearly done" page: [Fred](OTHER-APPS.md#fred-free-no-ai-account), which needs no AI account or key but is only tested for looking things up so far,
or [MCP Agent or Joey](OTHER-APPS.md#bring-your-own-ai-key) with your own AI key.

Prefer to be walked through it? Paste the prompt at the [top of the README](README.md#setting-it-up-about-15-minutes)
into a new Claude chat instead.

## Your privacy

Your helper runs in **your own** Cloudflare account. Your RACGP password is
kept there, encrypted so that only your Claude connection can unlock it, and it
is only ever sent to RACGP's own sign-in page. Your entries, certificates and
statements go straight between Claude, your helper and RACGP. Nobody else,
including me, can see them. The [privacy page](PRIVACY.md) lists what your
helper keeps.

Three things to know:
- What you type and attach in the chat is seen by Claude, as with any chat.
- Once a week, your helper fetches the wording of its myCPD requests from
  my small server. Nothing about you goes with it: no name, email, member
  number, username or sign-in. (Versions before 0.6.7 did show the server your
  RACGP sign-in pass, which has your name in it.)
- AVMOs only: the first time you ask for the blank IAM or Serco forms, or make
  a year-end logbook, that pass is shown to the server once to check you can
  sign in to RACGP. It isn't saved or logged. The [privacy page](PRIVACY.md)
  has the details.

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

Stuck? Send me a photo of the screen. Never give anyone your RACGP password.
