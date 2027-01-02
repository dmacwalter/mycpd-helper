# Install the CPD helper

About 15 minutes, on a phone or a computer. On a phone, open the Cloudflare
and GitHub links in your web browser (Safari or Chrome).

1. **Make two free accounts.** Sign up to [Cloudflare](https://dash.cloudflare.com/sign-up)
   and [GitHub](https://github.com/signup) with your personal email. Open the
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

**Signs in, but then won't connect?** Remove the CPD connector in Claude and add
it again with the first Copy button on the "Nearly done" page. Tapping
Reconnect isn't enough, because it keeps the old address. Then start a new chat.

**No Claude account?** Do steps 1 and 2, then follow the steps for your app on the
"Nearly done" page: [Fred](README.md#another-option-no-claude-account), which needs no AI account or key but hasn't been tried for logging,
or [MCP Agent or Joey](README.md#another-option-bring-your-own-ai-key) with your own AI key.

Prefer to be walked through it? Paste the prompt at the [top of the README](README.md#quickest-start-let-claude-walk-you-through-it)
into a new Claude chat instead.

## Your privacy

Your helper runs in **your own** Cloudflare account. Your RACGP password is
kept there, encrypted so that only your Claude connection can unlock it, and it
is only ever sent to RACGP's own sign-in page. Your entries, certificates and
statements go straight between Claude, your helper and RACGP. Nobody else,
including Duncan, can see them. The [README](README.md#privacy) lists what your
helper keeps.

Three things to know:
- What you type and attach in the chat is seen by Claude, as with any chat.
- Once a week, your helper fetches the wording of its myCPD requests from
  Duncan's small server. Nothing about you goes with it: no name, email, member
  number, username or sign-in. (Versions before 0.6.7 did show the server your
  RACGP sign-in pass, which has your name in it.)
- AVMOs only: the first time you ask for the blank IAM or Serco forms, or make
  a year-end logbook, that pass is shown to the server once to check you can
  sign in to RACGP. It isn't saved or logged. The [README](README.md#privacy)
  has the details.

Stuck? Send Duncan a photo of the screen. Never give anyone your RACGP password.
