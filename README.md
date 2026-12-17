# CPD helper

Log and manage your RACGP myCPD by talking to Claude. It runs on your own free
Cloudflare account: your RACGP sign-in and your data stay with you.

> Test build for colleagues. Claude can read your progress and activities,
> check drafts against the rules, log and fix Quick Log entries, attach
> evidence, add to your PDP and fetch your statement. It always shows you a
> draft and waits for your yes before changing anything in myCPD.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)

See [INSTALL.md](INSTALL.md) for the steps.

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
