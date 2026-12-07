// Live walk KIL-W17 (2026-12-07): on /signup, /login (apply.html and its copies) and the forgot / reset forms, an empty press showed the message
// ("Enter a valid email." / "Enter your email.") but left focus on the button. Focus now moves to the field that needs fixing.
// METHOD: the REAL page scripts run in jsdom on the REAL page markup, with a stub Supabase client that is never reached (every case stops first).
// NEGATIVE CONTROL: the same presses on the scripts without the .focus() calls leave focus on the button.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { JSDOM, VirtualConsole } = require("jsdom");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
const unfocus = (code) => code.replace(/ \$\('[\w-]+'\)\.focus\(\);/g, "");

function page(html, script) {
  const body = read(html).replace(/<script\b[\s\S]*?<\/script>/g, "");
  const dom = new JSDOM(body, { url: "https://keepitil.com/" + html.replace(/\.html$/, ""), runScripts: "outside-only", pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const w = dom.window, calls = [];
  const never = () => { calls.push("network"); return new Promise(() => {}); };
  w.supabase = { createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: null } }), signUp: never, signInWithPassword: never, resetPasswordForEmail: never, updateUser: never, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signInWithOAuth: never } }) };
  w.eval(script);
  return { w, d: w.document, calls };
}
function press(p, btnId, fill) {
  for (const [id, v] of Object.entries(fill || {})) p.d.getElementById(id).value = v;
  const b = p.d.getElementById(btnId); b.focus(); b.click();
  return p.d.activeElement && p.d.activeElement.id;
}

const CASES = [
  ["signup.html", "assets/js/pages/signup-main.js", "signup-btn", {}, "email"],
  ["signup.html", "assets/js/pages/signup-main.js", "signup-btn", { email: "a@b.co" }, "pw"],
  ["signup.html", "assets/js/pages/signup-main.js", "signup-btn", { email: "a@b.co", pw: "12345678", pw2: "x" }, "pw2"],
  ["apply.html", "assets/js/pages/apply-main.js", "login-btn", {}, "login-id"],
  ["apply.html", "assets/js/pages/apply-main.js", "login-btn", { "login-id": "nobody" }, "login-id"],
  ["apply.html", "assets/js/pages/apply-main.js", "login-btn", { "login-id": "a@b.co" }, "password"],
  ["apply.html", "assets/js/pages/apply-main.js", "reset-btn", {}, "reset-email"],
  ["reset-password.html", "assets/js/pages/reset-password-main.js", "send", {}, "email"],
  ["reset-password.html", "assets/js/pages/reset-password-main.js", "save", {}, "pw"],
  ["reset-password.html", "assets/js/pages/reset-password-main.js", "save", { pw: "12345678", pw2: "x" }, "pw2"],
];

test("KIL-W17: an empty or invalid press moves focus to the field that needs fixing (and sends nothing)", () => {
  for (const [html, js, btn, fill, want] of CASES) {
    const p = page(html, read(js));
    if (html === "apply.html" && btn === "reset-btn") p.d.getElementById("reset-box").style.display = "block";
    assert.equal(press(p, btn, fill), want, html + " " + btn + " " + JSON.stringify(fill));
    assert.deepEqual(p.calls, [], "no request was made");
  }
});

test("the copies of the login page load the same script (login.html, signin.html)", () => {
  for (const f of ["login.html", "signin.html"]) assert.match(read(f), /<script src="\/assets\/js\/pages\/apply-main\.js\?v=h[0-9a-f]{8}"><\/script>/, f);
});

test("NEGATIVE CONTROL: without the focus calls every press leaves focus on the button", () => {
  for (const [html, js, btn, fill] of CASES) {
    const code = unfocus(read(js)); assert.notEqual(code, read(js));
    const p = page(html, code);
    if (html === "apply.html" && btn === "reset-btn") p.d.getElementById("reset-box").style.display = "block";
    assert.equal(press(p, btn, fill), btn, html + " " + btn);
  }
});
