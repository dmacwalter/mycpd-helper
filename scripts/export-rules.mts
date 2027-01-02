// Writes the rules text the Home Assistant integration uses, from src/rules.ts,
// so both versions give Claude the same rules. CI fails if it's out of date.
import { writeFileSync } from "node:fs";
import { RACGP_RULES, AVMO_RULES, ACASM_RULES, ACASM_REFERENCE, RULES_VERSION, YEAR_END_GUIDE, LIKELY, POSSIBLE, EMAIL_HINTS, PLR_WORDS, AI_TELLS, AVMO_PATTERNS } from "../src/rules";
import { COLLEGES, COLLEGE_RULES } from "../src/colleges";
import { ACASM_LOG } from "../src/acasm-log";
import { ACASM_FORMS } from "../src/acasm-forms";
import type { OwnFile } from "../src/store";
import { VERSION } from "../src/version";
import { body, LIBRARY } from "../src/fill-page";
import { formFiller, formFillerModule } from "./form-filler.mts";
import { bodiesModule } from "./bodies.mts";
writeFileSync(new URL("../custom_components/mycpd/rules.json", import.meta.url),
  JSON.stringify({ version: RULES_VERSION, helper: VERSION, racgp: RACGP_RULES, avmo: AVMO_RULES, acasm: ACASM_RULES, colleges: COLLEGE_RULES, college_data: COLLEGES, acasm_reference: ACASM_REFERENCE, acasm_log: ACASM_LOG, acasm_forms: ACASM_FORMS, year_end_guide: YEAR_END_GUIDE, aviation_likely: LIKELY, aviation_possible: POSSIBLE,
    email_hints: EMAIL_HINTS,
    // Regexes for the Python checks: [source, flags]
    plr_words: Object.fromEntries(Object.entries(PLR_WORDS).map(([k, v]) => [k, v.map((re) => [re.source, re.flags])])),
    avmo_patterns: Object.fromEntries(Object.entries(AVMO_PATTERNS).map(([k, re]) => [k, [re.source, re.flags]])),
    ai_tells: AI_TELLS.map(([name, re]) => [name, re.source, re.flags]) }, null, 2) + "\n");

// And the form-filling script the Cloudflare version hands to the user's Claude.
writeFileSync(new URL("../src/form-filler.ts", import.meta.url), formFillerModule());

// And the pages the Home Assistant version serves for ACAsM's log book and forms: the same page and scripts.
const { log, logMain, acasm, acasmMain } = formFiller();
const ownPage = (own: OwnFile, code: string, main: string) => ({ own, script: code + "\nDATA = @DATA@\n\n" + main, page: body({ title: "@TITLE@", own }, "@NONCE@", "@DATA@", "/api/mycpd/fill-lib/").replace("&#64;TITLE&#64;", "@TITLE@") });
writeFileSync(new URL("../custom_components/mycpd/fill_pages.json", import.meta.url), JSON.stringify({
  library: LIBRARY, log: ownPage(ACASM_LOG.page, log, logMain), form: ownPage(ACASM_FORMS.page, acasm, acasmMain),
}, null, 2) + "\n");

// And each body's requirements, from the same files the Home Assistant version reads.
writeFileSync(new URL("../src/bodies-data.ts", import.meta.url), bodiesModule());
