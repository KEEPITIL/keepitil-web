const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
test('the event password box hides what is typed', () => {
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'create-event.html'), 'utf8'), /<input id="ev_password" type="password"/);
});
