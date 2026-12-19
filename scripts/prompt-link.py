"""Keeps the README's "Set up with Claude" button in step with the prompt in
its copy box. The button opens claude.ai/new with the prompt filled in.
Run: python3 scripts/prompt-link.py        (rewrites README.md)
     python3 scripts/prompt-link.py --check (fails if out of date; used in CI)"""
import re, sys, urllib.parse
from pathlib import Path

readme = Path(__file__).resolve().parent.parent / "README.md"
text = readme.read_text()
m = re.search(r"```text\n(.*?)\n```", text, re.S)
prompt = m.group(1)
link = "https://claude.ai/new?q=" + urllib.parse.quote(prompt, safe="")
new = re.sub(r"\]\(https://claude\.ai/new\?q=[^)]*\)", "](" + link + ")", text, count=1)
if "--check" in sys.argv:
    if new != text:
        sys.exit("README's Set up with Claude link doesn't match the prompt: run python3 scripts/prompt-link.py")
else:
    readme.write_text(new)
    print(f"prompt {len(prompt)} chars, link {len(link)} chars")
