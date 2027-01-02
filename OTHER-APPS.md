# Using the helper without Claude

[Back to the README](README.md)

Claude's the easiest way in, and its free plan's enough. These are for anyone who'd
rather use something else. They're all other people's apps.

## Fred: free, no AI account

**[Fred MCP Client](https://apps.apple.com/au/app/fred-mcp-client/id6813252497)**
is a free app that runs on Apple's own AI, so there's no AI account or key to sort out. You need iOS 27 and an iPhone or iPad with Apple Intelligence.

- **Works:** looking up your hours, saving an entry, and links to your IAM and Serco forms.
- **Not tested yet:** adding a certificate.

1. Make your helper with the **Deploy to Cloudflare** button, as in step 1 of
   [the next section](#bring-your-own-ai-key).
2. Open Fred's settings and tap **Cloud**. It's Apple's bigger AI. **Device** is a much smaller one.
3. Next to **MCP Servers**, tap **+**, name it **CPD Helper** and add your helper's address.
4. If it says **Not Connected**, tap the blue arrow and sign in with your RACGP details.
5. Start a chat and say "I'm an MO, save my role" (or AVMO, SAVMO or RAVMO), then
   ask "How many CPD hours do I have this year?"

If you ask it to change anything, your helper sends you a link first. Nothing in
myCPD changes until you've checked that page and tapped yes.

## Bring your own AI key

You can also use the helper from a phone app that runs on your own AI account
instead of a Claude plan. You pay for what you use, and you pick the model. Two
apps can do it:

- **[MCP Agent](https://apps.apple.com/au/app/mcp-agent/id6784016652)**
  is free, for iPhone and iPad (iOS 26 or later). Looking up your
  hours works with an Anthropic key and Claude Haiku 5.5. **Logging doesn't work yet:** the app stops with an error (its own, not
  the helper's) before it gets to a draft, so use Claude for that. The app's free
  On-device AI isn't up to looking things up either (more below). There's
  a paid Pro version, but you only need that for voice chats or lots of servers.
- **Joey** is for iPhone and Android and costs about $8 ($7.99 on iPhone, $6.99
  on Android in January 2027). Its connection to the helper works, but it
  hasn't been tested on a real phone yet.

1. **Make your helper.** Tap the button, sign in to Cloudflare (free), say yes
   to connecting GitHub, tap **Deploy** and wait.

   [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/dmacwalter/mycpd-helper)
2. **Open your helper's address on your phone.** The "Nearly done" page has a
   **Copy** button for the address, and these steps for both apps.

**MCP Agent**

1. Get [MCP Agent](https://apps.apple.com/au/app/mcp-agent/id6784016652) and open it.
2. Tap **☰**, then **Engine**, and pick who does the thinking. **Cloud** uses your
   own Anthropic or OpenAI key, and is the one to go for. **On-device** is free and
   stays on your phone, but it's a much smaller model and can't
   find your CPD hours.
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
like Ollama or LM Studio, and then there's nothing to pay per chat. It hasn't
been tested with the helper. Your computer has to be on and your phone has to be able to
reach it (don't open it up to the whole internet to do that), and smaller models
are more likely to get things muddled, so read each change before you tap yes.

**Saving works a wee bit differently.** Claude shows you a draft and waits for
your yes. Joey doesn't make the AI ask. MCP Agent says it does, but that hasn't
been checked with the helper. So with either one your helper asks: you get a link,
check what's about to change, tap the button, then go back and say "done".
Nothing in myCPD changes until you've tapped it.

Certificates go through an upload link instead of the chat. This is all new, so if
you try either app, [let me know how it went](https://github.com/dmacwalter/mycpd-helper/issues).
It's a public page, so keep patients and your own CPD out of it.

## Every app I've looked at

The helper is a standard MCP connector, so other AI apps that let you add a
custom connector by web address should work. Apart from Fred, Joey and MCP Agent, none
has been tested. Checked 19 December 2026 (those three: 2 January 2027); plans change often.

| App | Custom connectors | Plan | In Australia? |
| --- | --- | --- | --- |
| **Claude** | Yes, tested | Free (one) or paid | Yes |
| [Fred](#fred-free-no-ai-account) (iPhone, iPad) | Looking up hours, saving an entry and links to the IAM and Serco forms work; adding a certificate not tested yet | Free app, no AI account or key | Yes |
| [Joey](#bring-your-own-ai-key) | Connection works; not tested on a phone yet | Paid app, your own AI key | Yes |
| [MCP Agent](#bring-your-own-ai-key) (iPhone, iPad) | Looking up hours works with your own key, but not with the free On-device AI; logging stops with an error in the app | Free app, your own AI key or on-device | Yes |
| ChatGPT | Yes, on the web | Paid | Yes |
| Grok | Yes | Any | No limit stated |
| Mistral Vibe | Yes | Free or Pro | No limit stated |
| Perplexity | Yes | Pro and up | No limit stated |
| Gemini, Meta Muse | Yes | Not stated | Not yet (US only) |
| Microsoft Copilot | Work accounts only | - | - |

If you try one, [let me know how it went](https://github.com/dmacwalter/mycpd-helper/issues).
