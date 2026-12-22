'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Limits that keep a small server safe from runaway data
const MAX_ROOMS = 500;
const MAX_PEOPLE = 20;
const MAX_ITEMS = 100;
const MAX_CENTS = 10_000_000;
const ROOM_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/** An error whose message is safe to show to the person using the app. */
class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const newId = (bytes = 6) => crypto.randomBytes(bytes).toString('base64url');

function cleanText(value, maxLength, what) {
  const text = typeof value === 'string' ? value.trim().slice(0, maxLength) : '';
  if (!text) throw new UserError(`Add ${what} first.`);
  return text;
}

function cleanCents(value, { allowNegative = false } = {}) {
  const lowest = allowNegative ? -MAX_CENTS : 1;
  if (!Number.isInteger(value) || value < lowest || value > MAX_CENTS) {
    throw new UserError('That price does not look right.');
  }
  return value;
}

/** Rooms live in memory and are saved to one JSON file so a restart keeps them. */
function createStore(file) {
  let rooms = new Map();
  try {
    rooms = new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  function save() {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // Write to a spare file first so a crash never leaves half a file behind
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(Object.fromEntries(rooms)));
    fs.renameSync(`${file}.tmp`, file);
  }

  function dropExpired() {
    const cutoff = Date.now() - ROOM_LIFETIME_MS;
    for (const [id, room] of rooms) if (room.createdAt < cutoff) rooms.delete(id);
  }

  function get(id) {
    dropExpired();
    const room = rooms.get(id);
    if (!room) throw new UserError('That bill is gone. Bills are kept for a week.', 404);
    return room;
  }

  function addItem(room, { name, cents }) {
    if (room.items.length >= MAX_ITEMS) throw new UserError('This bill is full.');
    room.items.push({ id: newId(), name: cleanText(name, 60, 'an item name'), cents: cleanCents(cents), claimedBy: [] });
  }

  function create({ items = [], extrasCents = 0, printedTotalCents = null }) {
    dropExpired();
    if (rooms.size >= MAX_ROOMS) throw new UserError('Too many open bills right now. Try later.', 503);
    const room = { id: newId(9), createdAt: Date.now(), items: [], people: [], extrasCents, printedTotalCents };
    items.slice(0, MAX_ITEMS).forEach((item) => addItem(room, item));
    rooms.set(room.id, room);
    save();
    return room;
  }

  /** Apply one change to a room, then save it. */
  function update(id, action, body = {}) {
    const room = get(id);
    let result;

    if (action === 'join') {
      const name = cleanText(body.name, 20, 'your name');
      // Joining with a name already at the table picks up where that person left off
      result = room.people.find((person) => person.name.toLowerCase() === name.toLowerCase());
      if (!result) {
        if (room.people.length >= MAX_PEOPLE) throw new UserError('This table is full.');
        result = { id: newId(), name };
        room.people.push(result);
      }
    } else if (action === 'claim') {
      const item = room.items.find((entry) => entry.id === body.itemId);
      if (!item) throw new UserError('Someone removed that item.', 404);
      if (!room.people.some((person) => person.id === body.personId)) throw new UserError('Join the table first.');
      item.claimedBy = item.claimedBy.filter((personId) => personId !== body.personId);
      if (body.claimed === true) item.claimedBy.push(body.personId);
    } else if (action === 'addItem') {
      addItem(room, body);
    } else if (action === 'removeItem') {
      room.items = room.items.filter((entry) => entry.id !== body.itemId);
    } else if (action === 'extras') {
      room.extrasCents = cleanCents(body.cents, { allowNegative: true });
    }

    save();
    return { room, result };
  }

  return { get, create, update };
}

module.exports = { createStore, UserError };
