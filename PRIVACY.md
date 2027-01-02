# Privacy

[Back to the README](README.md)

Your helper runs in **your own** Cloudflare account, and your CPD goes straight
between Claude, your helper and RACGP. Nobody else, including the maintainer,
can see it.

Kept in your Cloudflare account:

- your RACGP password, encrypted so that only your Claude connection can unlock
  it, and only ever sent to RACGP's sign-in;
- your role (MO, AVMO, SAVMO or RAVMO), your ACAsM standing if you gave one,
  any minimum hours you set yourself, and which years you've seen myCPD's
  declaration in;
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
