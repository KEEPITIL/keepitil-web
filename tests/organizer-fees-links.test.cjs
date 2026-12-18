const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
for (const f of ["pricing/index.html", "create/index.html"])
  test(f + " links /organizer-fees", () => assert.match(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), /<a href="\/organizer-fees">Organizer fees<\/a>/));
