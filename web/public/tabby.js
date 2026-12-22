'use strict';

// Each person keeps one colour for the whole meal, in the order they sat down
const SEAT_COLOURS = ['#e4572e', '#2e86ab', '#7a9e3a', '#8d5fc0', '#d1498b', '#c98a00', '#0f8b7e', '#5566d9'];
const TOAST_MS = 3500;

const $ = (selector) => document.querySelector(selector);
const money = (cents) => `${cents < 0 ? '-' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`;
const toCents = (text) => Math.round(Number(String(text).replace(/[$,\s]/g, '')) * 100);

const roomId = location.pathname.startsWith('/b/') ? location.pathname.slice(3) : null;
let room = null;
let myId = remember(`tabby:${roomId}`);
// Claims already on screen, so only new ones get the pop animation
let shownClaims = new Set();
let toastTimer;

/** Read or write a small note in this browser. Storage can be blocked, so failures are ignored. */
function remember(key, value) {
  try {
    if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return value ?? null;
  }
}

function toast(message) {
  const box = $('#toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (box.hidden = true), TOAST_MS);
}

async function api(path, { method = 'GET', json, body, headers } = {}) {
  const options = { method, body, headers };
  if (json !== undefined) {
    options.body = JSON.stringify(json);
    options.headers = { 'Content-Type': 'application/json' };
  }
  const response = await fetch(`/api/rooms${path}`, options);
  // A restarting server can answer with an HTML page, so parsing is allowed to fail
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || 'Tabby is not answering. Try again shortly.');
  return data;
}

/** Run an action and show any problem as a message. */
const attempt = (action) => action().catch((error) => toast(error.message));

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const colourOf = (personId) => SEAT_COLOURS[room.people.findIndex((p) => p.id === personId) % SEAT_COLOURS.length];

function chip(person, fresh) {
  const node = element('span', fresh ? 'chip pop' : 'chip', person.name);
  node.style.setProperty('--seat', colourOf(person.id));
  return node;
}

function itemRow(item) {
  const row = element('li');
  const mine = item.claimedBy.includes(myId);
  const button = element('button', mine ? 'item mine-item' : 'item');
  button.setAttribute('aria-pressed', String(mine));
  button.append(element('span', 'item-name', item.name), element('span', 'leader'), element('span', 'item-price', money(item.cents)));

  const claimers = element('span', 'chips');
  for (const personId of item.claimedBy) {
    const person = room.people.find((p) => p.id === personId);
    if (person) claimers.append(chip(person, !shownClaims.has(`${item.id}:${personId}`)));
  }
  button.append(claimers);
  button.addEventListener('click', () => {
    if (!myId) {
      $('#name').focus();
      return toast('Sit down first: add your name up top.');
    }
    attempt(() => api(`/${roomId}/claims`, { method: 'POST', json: { itemId: item.id, personId: myId, claimed: !mine } }));
  });

  const remove = element('button', 'remove', '×');
  remove.setAttribute('aria-label', `Remove ${item.name}`);
  remove.addEventListener('click', () => {
    if (confirm(`Remove ${item.name} from the bill?`)) attempt(() => api(`/${roomId}/items/${item.id}`, { method: 'DELETE' }));
  });
  row.append(button, remove);
  return row;
}

function render(next) {
  room = next;
  if (myId && !room.people.some((p) => p.id === myId)) myId = null;
  const me = room.people.find((p) => p.id === myId);
  const { split } = room;

  $('#join').hidden = Boolean(me);
  $('#seated').replaceChildren(
    ...room.people.map((person) => {
      const seat = element('button', 'seat', `I'm ${person.name}`);
      seat.type = 'button';
      seat.addEventListener('click', () => sit(person.name));
      return seat;
    }),
  );

  $('#hint').textContent = room.items.length
    ? 'Tap what you had. Shared something? Everyone who shared it taps it.'
    : 'Nothing on the bill yet. Add the first item below.';
  $('#items').replaceChildren(...room.items.map(itemRow));
  shownClaims = new Set(room.items.flatMap((item) => item.claimedBy.map((personId) => `${item.id}:${personId}`)));

  if (document.activeElement !== $('#extras')) $('#extras').value = room.extrasCents ? (room.extrasCents / 100).toFixed(2) : '';
  $('#total').textContent = money(split.totalCents);

  // Flag a likely misread when the items do not match the total printed on the receipt
  const printed = room.printedTotalCents;
  $('#mismatch').hidden = printed === null || printed === split.totalCents;
  $('#mismatch').textContent = `The receipt says ${money(printed || 0)}. Check for a missed or misread line.`;

  const settled = room.items.length > 0 && room.people.length > 0 && split.unclaimedCents === 0;
  $('#stamp').hidden = !settled;

  const rows = split.owes.map((share) => {
    const row = element('li');
    row.append(chip(room.people.find((p) => p.id === share.personId)), element('span', 'leader'), element('strong', '', money(share.totalCents)));
    return row;
  });
  if (split.unclaimedCents !== 0) {
    const open = element('li', 'open');
    open.append(element('span', '', 'Not claimed yet'), element('span', 'leader'), element('strong', '', money(split.unclaimedCents)));
    rows.push(open);
  }
  $('#owes').replaceChildren(...rows);

  $('#mine').hidden = !me;
  $('#my-total').textContent = money(split.owes.find((share) => share.personId === myId)?.totalCents || 0);
}

function sit(name) {
  attempt(async () => {
    const data = await api(`/${roomId}/people`, { method: 'POST', json: { name } });
    myId = remember(`tabby:${roomId}`, data.person.id);
    render(data.room);
  });
}

function startRoom() {
  $('#room').hidden = false;
  $('#share').hidden = false;

  const events = new EventSource(`/api/rooms/${roomId}/events`);
  events.onmessage = (event) => render(JSON.parse(event.data));
  // The browser reconnects by itself; only a missing bill needs a message
  events.onerror = () => attempt(async () => void (await api(`/${roomId}`)));

  $('#join').addEventListener('submit', (event) => {
    event.preventDefault();
    sit($('#name').value);
  });
  $('#add').addEventListener('submit', (event) => {
    event.preventDefault();
    attempt(async () => {
      await api(`/${roomId}/items`, { method: 'POST', json: { name: $('#item-name').value, cents: toCents($('#item-price').value) } });
      event.target.reset();
      $('#item-name').focus();
    });
  });
  const saveExtras = () =>
    attempt(() => api(`/${roomId}/extras`, { method: 'PUT', json: { cents: toCents($('#extras').value || 0) } }));
  $('#extras').addEventListener('change', saveExtras);
  $('#extras-form').addEventListener('submit', (event) => {
    event.preventDefault();
    $('#extras').blur();
  });
  $('#share').addEventListener('click', () =>
    navigator.clipboard.writeText(location.href).then(
      () => toast('Link copied. Send it to the table.'),
      () => toast('Copy the address from your browser and send it to the table.'),
    ),
  );
}

function startHome() {
  $('#home').hidden = false;
  const open = (data) => location.assign(`/b/${data.id}`);

  $('#manual').addEventListener('click', () => attempt(async () => open(await api('', { method: 'POST', json: {} }))));
  $('#photo').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    $('#reading').hidden = false;
    try {
      open(await api('/photo', { method: 'POST', body: file, headers: { 'Content-Type': file.type || 'image/jpeg' } }));
    } catch (error) {
      $('#reading').hidden = true;
      event.target.value = '';
      toast(error.message);
    }
  });
}

if (roomId) startRoom();
else startHome();
