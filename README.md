# CPD helper

Log and manage your RACGP myCPD by talking to Claude. It runs on your own free
Cloudflare account: your RACGP sign-in and your data stay with you.

> Test build for colleagues. Claude can read your progress and activities,
> check drafts against the rules, log and fix Quick Log entries, attach
> evidence, add to your PDP and fetch your statement. It always shows you a
> draft and waits for your yes before changing anything in myCPD.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)

See [INSTALL.md](INSTALL.md) for the steps.

## What it keeps

In your own Cloudflare account:

- your RACGP sign-in, locked so that only your Claude connection can open it;
- your profile (name for forms, aviation role, employers) and, for AVMOs, which
  entries you've marked as aviation-related;
- files for up to an hour: evidence you upload before Claude attaches it, and
  statements waiting to be downloaded.

To fetch the myCPD request formats, your helper shows the maintainer's store
the RACGP sign-in proof (id token) it gets when you sign in. That proof holds
your name, email and member number. The store only checks that it's genuine
RACGP, and keeps and logs nothing. Your password never leaves your account.

To remove everything, delete the connector in Claude and the Worker in
Cloudflare.

## Updates

A weekly GitHub Action in your copy pulls the latest release, and Cloudflare
redeploys it. Ask Claude "is my CPD helper up to date?" to check.
