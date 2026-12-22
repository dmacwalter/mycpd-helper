// Writes the rules text the Home Assistant integration uses, from src/rules.ts,
// so both versions give Claude the same rules. CI fails if it's out of date.
import { writeFileSync } from "node:fs";
import { RACGP_RULES, AVMO_RULES, ACASM_RULES, ACASM_REFERENCE, RULES_VERSION, YEAR_END_GUIDE, LIKELY, POSSIBLE, EMAIL_HINTS, PLR_WORDS, AI_TELLS } from "../src/rules";
import { VERSION } from "../src/version";
import { formFillerModule } from "./form-filler.mts";
writeFileSync(new URL("../custom_components/mycpd/rules.json", import.meta.url),
  JSON.stringify({ version: RULES_VERSION, helper: VERSION, racgp: RACGP_RULES, avmo: AVMO_RULES, acasm: ACASM_RULES, acasm_reference: ACASM_REFERENCE, year_end_guide: YEAR_END_GUIDE, aviation_likely: LIKELY, aviation_possible: POSSIBLE,
    email_hints: EMAIL_HINTS,
    // Regexes for the Python checks: [source, flags]
    plr_words: Object.fromEntries(Object.entries(PLR_WORDS).map(([k, v]) => [k, v.map((re) => [re.source, re.flags])])),
    ai_tells: AI_TELLS.map(([name, re]) => [name, re.source, re.flags]) }, null, 2) + "\n");

// And the form-filling script the Cloudflare version hands to the user's Claude.
writeFileSync(new URL("../src/form-filler.ts", import.meta.url), formFillerModule());
