'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server');
const { createStore } = require('../rooms');

test('a photo becomes a bill two people can split', async (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tabby-')), 'rooms.json');
  const read = async () => ({ items: [{ name: 'Pizza', cents: 2000 }], extras_cents: 200, total_cents: 2200 });
  const server = createApp({ store: createStore(file), read }).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/rooms`;
  const send = (url, body) =>
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(
      (response) => response.json(),
    );

  const room = await fetch(`${base}/photo`, {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: 'pretend photo',
  }).then((response) => response.json());

  for (const name of ['Tracey', 'Frankie']) {
    const { person } = await send(`${base}/${room.id}/people`, { name });
    await send(`${base}/${room.id}/claims`, { itemId: room.items[0].id, personId: person.id, claimed: true });
  }
  const saved = createStore(file).get(room.id);
  const latest = await fetch(`${base}/${room.id}`).then((response) => response.json());

  assert.deepEqual(latest.split.owes.map((person) => person.totalCents), [1100, 1100]);
  assert.equal(saved.people.length, 2);
  assert.equal((await fetch(`${base}/missing`)).status, 404);
});
