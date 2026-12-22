'use strict';

const path = require('node:path');
const express = require('express');
const { createStore, UserError } = require('./rooms');
const { splitBill } = require('./split');

const PORT = Number(process.env.PORT || 3100);
const READER_URL = process.env.READER_URL || 'http://127.0.0.1:8100';
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'rooms.json');
// How often to nudge open connections so proxies do not close them
const HEARTBEAT_MS = 25_000;

/** Send a photo to the Python reader and get the items back. */
async function readReceipt(photo) {
  let response;
  try {
    response = await fetch(`${READER_URL}/read`, { method: 'POST', body: photo, signal: AbortSignal.timeout(40_000) });
  } catch {
    throw new UserError('The receipt reader is not answering. Type the items in instead.', 502);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new UserError(data.detail || 'That photo could not be read.', response.status);
  return data;
}

function createApp({ store = createStore(DATA_FILE), read = readReceipt } = {}) {
  const app = express();
  // Every open page, grouped by the bill it is watching
  const watchers = new Map();
  // Reading photos is memory hungry, so they are processed one at a time
  let readingQueue = Promise.resolve();

  const view = (room) => ({ ...room, split: splitBill(room) });

  function broadcast(room) {
    const message = `data: ${JSON.stringify(view(room))}\n\n`;
    for (const response of watchers.get(room.id) || []) response.write(message);
  }

  function change(request, response, action, body) {
    const { room, result } = store.update(request.params.id, action, body);
    broadcast(room);
    response.json({ room: view(room), person: result });
  }

  app.use(express.static(path.join(__dirname, 'public')));
  app.use(express.json({ limit: '10kb' }));

  app.post('/api/rooms', (request, response) => {
    response.status(201).json(view(store.create({})));
  });

  app.post('/api/rooms/photo', express.raw({ type: 'image/*', limit: '6mb' }), async (request, response) => {
    if (!Buffer.isBuffer(request.body) || request.body.length === 0) throw new UserError('Choose a photo first.');
    const job = readingQueue.then(() => read(request.body));
    readingQueue = job.catch(() => {});
    const receipt = await job;
    const room = store.create({
      items: receipt.items,
      extrasCents: receipt.extras_cents,
      printedTotalCents: receipt.total_cents,
    });
    response.status(201).json(view(room));
  });

  app.get('/api/rooms/:id', (request, response) => response.json(view(store.get(request.params.id))));

  // Server-sent events keep every phone at the table in step
  app.get('/api/rooms/:id/events', (request, response) => {
    const room = store.get(request.params.id);
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    response.write(`data: ${JSON.stringify(view(room))}\n\n`);

    const roomWatchers = watchers.get(room.id) || new Set();
    watchers.set(room.id, roomWatchers.add(response));
    const heartbeat = setInterval(() => response.write(': still here\n\n'), HEARTBEAT_MS);

    request.on('close', () => {
      clearInterval(heartbeat);
      roomWatchers.delete(response);
      if (roomWatchers.size === 0) watchers.delete(room.id);
    });
  });

  app.post('/api/rooms/:id/people', (request, response) => change(request, response, 'join', request.body));
  app.post('/api/rooms/:id/claims', (request, response) => change(request, response, 'claim', request.body));
  app.post('/api/rooms/:id/items', (request, response) => change(request, response, 'addItem', request.body));
  app.delete('/api/rooms/:id/items/:itemId', (request, response) =>
    change(request, response, 'removeItem', { itemId: request.params.itemId }),
  );
  app.put('/api/rooms/:id/extras', (request, response) => change(request, response, 'extras', request.body));

  // A shared link such as /b/abc123 opens the same single page
  app.get('/b/:id', (request, response) => response.sendFile(path.join(__dirname, 'public', 'index.html')));

  // Every error leaves as JSON so the page can always show a sensible message
  app.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    const status = error.status || 500;
    if (status === 500) console.error(error);
    let message = error instanceof UserError ? error.message : 'Something went wrong. Try again.';
    if (error.type === 'entity.too.large') message = 'The photo must be under 6 MB.';
    response.status(status).json({ error: message });
  });

  return app;
}

if (require.main === module) {
  createApp().listen(PORT, '127.0.0.1', () => console.log(`Tabby is on http://127.0.0.1:${PORT}`));
}

module.exports = { createApp };
