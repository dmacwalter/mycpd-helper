# Install the CPD helper

About 15 minutes, on a phone or a computer. On a phone, open the Cloudflare
and GitHub links in your web browser (Safari or Chrome).

1. **Make two free accounts.** Sign up to [Cloudflare](https://dash.cloudflare.com/sign-up)
   and [GitHub](https://github.com/signup) with your personal email. Open the
   confirmation email from each and tap the link. We recommend turning on
   two-step sign-in for both.
2. **Set up your helper.** Tap **[Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)**. Sign in to Cloudflare when asked. It then asks to connect your GitHub: say yes, so it can put your own copy of the helper there (that's how updates reach you). If GitHub offers **Only select repositories**, that's fine. Then tap **Deploy** and wait for it to finish.
   Open your new Worker's address and tap **Copy** on the "Nearly done" page.
3. **Connect it to Claude.** Open **[claude.ai/settings/connectors](https://claude.ai/settings/connectors)**
   and tap **Add custom connector** (in the Claude iPhone app: **Settings,
   Plugins**, then **+**). Name it **CPD**, paste the address, tap
   **Add**, then **Connect**. Sign in with your RACGP username and password.
4. **Let Claude send evidence to your helper.** Open
   **[claude.ai/settings/capabilities](https://claude.ai/settings/capabilities)**. Make sure **Code execution and file
   creation** and **Use the internet while making files** are on. Under
   **Allowed websites**, add your helper's address without `https://` and
   without `/mcp`, for example `cpd-helper.yourname.workers.dev`. Without this,
   Claude gives you a link to upload certificates yourself instead.
5. **Check it works.** Start a new chat (the app is fine from now on), turn on
   the CPD connector in the + menu, and type: **check my CPD helper**.
6. **Back up before you start.** Before you log or change anything, type:
   **back up this year's CPD**. Save the ZIP somewhere safe.

Prefer to be walked through it? Paste the prompt at the [top of the README](README.md#quickest-start-let-claude-walk-you-through-it)
into a new Claude chat instead.

## Your privacy

Your helper runs in **your own** Cloudflare account. Your RACGP password is
kept there, encrypted so that only your Claude connection can unlock it, and it
is only ever sent to RACGP's own sign-in page. Your entries, certificates and
statements go straight between Claude, your helper and RACGP. Nobody else,
including Duncan, can see them.

Two things to know:
- What you type and attach in the chat is seen by Claude, as with any chat.
- Once a week, your helper fetches the myCPD request formats from Duncan's
  small server, showing a RACGP sign-in pass to prove you signed in. The pass
  carries your RACGP username, but not your name, email or member number. That
  server only checks the pass is genuine, keeps and logs nothing, and never
  sees your password or CPD.

Stuck? Send Duncan a photo of the screen. Never give anyone your RACGP password.
