// Writes the rules text the Home Assistant integration uses, from src/rules.ts,
// so both versions give Claude the same rules. CI fails if it's out of date.
import { writeFileSync } from "node:fs";
import { RACGP_RULES, AVMO_RULES, ACASM_RULES, ACASM_REFERENCE, RULES_VERSION, LIKELY, POSSIBLE } from "../src/rules";
import { VERSION } from "../src/version";
writeFileSync(new URL("../custom_components/mycpd/rules.json", import.meta.url),
  JSON.stringify({ version: RULES_VERSION, helper: VERSION, racgp: RACGP_RULES, avmo: AVMO_RULES, acasm: ACASM_RULES, acasm_reference: ACASM_REFERENCE, aviation_likely: LIKELY, aviation_possible: POSSIBLE }, null, 2) + "\n");
