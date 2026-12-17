# CPD helper

Log and manage your RACGP myCPD by talking to Claude. It runs on your own free
Cloudflare account: your RACGP sign-in and your data stay with you.

> Early test build. It can connect to Claude and check your RACGP sign-in;
> logging tools come later.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)

See [INSTALL.md](INSTALL.md) for the steps.

## What it keeps

Only your RACGP sign-in, locked so that only your Claude connection can open
it, in your own Cloudflare account. Nobody else, including the maintainer, can
see it. To remove everything, delete the connector in Claude and the Worker
in Cloudflare.

## Updates

A weekly GitHub Action in your copy pulls the latest release, and Cloudflare
redeploys it. Ask Claude "is my CPD helper up to date?" to check.
