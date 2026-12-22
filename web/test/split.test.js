'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { apportion, splitBill } = require('../split');

test('leftover cents are never lost', () => {
  assert.deepEqual(apportion(1000, [1, 1, 1]), [334, 333, 333]);
  assert.equal(apportion(-245, [550, 2450, 900]).reduce((a, b) => a + b, 0), -245);
});

test('shared dishes and surcharges add up to the bill', () => {
  const people = [{ id: 'jye' }, { id: 'demi' }];
  const items = [
    { cents: 2450, claimedBy: ['jye', 'demi'] },
    { cents: 900, claimedBy: ['demi'] },
    { cents: 550, claimedBy: [] },
  ];
  const result = splitBill({ items, people, extrasCents: 390 });
  const claimed = result.owes.reduce((sum, person) => sum + person.totalCents, 0);

  assert.equal(claimed + result.unclaimedCents, result.totalCents);
  assert.equal(result.totalCents, 4290);
});
