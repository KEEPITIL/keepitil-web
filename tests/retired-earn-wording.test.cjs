const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");

test("Home hero word cycle no longer shows EARN (retired 12-05)", () => {
  const h = read("index.html");
  assert.doesNotMatch(h, /'CULTURE','EARN'/);
  assert.equal((h.match(/\['DISCOVER','CONNECT','CREATE','CULTURE'\]/g) || []).length, 2);
});

test("Echo / radio chat copy no longer promises earnings", () => {
  assert.doesNotMatch(read("assets/js/keepitil-radio.js"), /submissions and earnings/);
  assert.doesNotMatch(read("assets/js/keepitil-ai.js"), /see your own earnings/);
});
