// /signup must tell people what they agree to by creating an account, and its footer must link both Terms and Privacy
// (2026-12-03 live sweep D3). No checkbox: the line sits next to the SIGN UP button.
// Run: node --test tests/signup-legal-links.test.cjs
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");
const ROOT = path.resolve(__dirname, "..");
const doc = (html) => new JSDOM(html).window.document;
const page = () => doc(fs.readFileSync(path.join(ROOT, "signup.html"), "utf8"));
const text = (el) => el.textContent.replace(/\s+/g, " ").trim();

function agreement(d) {
  const btn = d.getElementById("signup-btn");
  if (!btn) return null;
  return [...btn.parentElement.children].find((el) => /^By creating an account you agree to the Terms and the Privacy Policy\.$/.test(text(el))) || null;
}

test("an agreement line sits in the sign-up card, after the SIGN UP button, linking Terms and Privacy Policy in the same tab", () => {
  const d = page(), line = agreement(d);
  assert.ok(line, "agreement line missing");
  const btn = d.getElementById("signup-btn");
  assert.ok(btn.compareDocumentPosition(line) & 4, "line comes after the button");
  const links = [...line.querySelectorAll("a")].map((a) => [text(a), a.getAttribute("href"), a.getAttribute("target")]);
  assert.deepEqual(links, [["Terms", "/terms", null], ["Privacy Policy", "/privacy", null]]);
  assert.equal(d.querySelectorAll('input[type="checkbox"]').length, 0, "no checkbox");
});

test("the /signup footer links Privacy and Terms", () => {
  const hrefs = [...page().querySelectorAll("footer a")].map((a) => a.getAttribute("href"));
  assert.ok(hrefs.includes("/privacy"), "Privacy");
  assert.ok(hrefs.includes("/terms"), "Terms");
});

test("control: the finder rejects a card without the line", () => {
  assert.equal(agreement(doc('<div><button id="signup-btn">x</button><div class="row">Already have an account?</div></div>')), null);
  assert.ok(agreement(doc('<div><button id="signup-btn">x</button><p>By creating an account you agree to the <a href="/terms">Terms</a> and the <a href="/privacy">Privacy Policy</a>.</p></div>')));
});
