'use strict';

/** Share out whole cents by weight, giving leftover cents to the largest remainders. */
function apportion(totalCents, weights) {
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  if (weightSum === 0) return weights.map(() => 0);

  const exact = weights.map((weight) => (totalCents * weight) / weightSum);
  const shares = exact.map(Math.floor);
  let leftover = totalCents - shares.reduce((sum, share) => sum + share, 0);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);

  for (const { index } of byRemainder) {
    if (leftover <= 0) break;
    shares[index] += 1;
    leftover -= 1;
  }
  return shares;
}

/** Work out what each person owes, and what nobody has claimed yet. */
function splitBill({ items, people, extrasCents }) {
  const foodCents = new Map(people.map((person) => [person.id, 0]));
  let unclaimedCents = 0;

  for (const item of items) {
    const claimants = item.claimedBy.filter((id) => foodCents.has(id));
    if (claimants.length === 0) {
      unclaimedCents += item.cents;
      continue;
    }
    // A shared dish is divided evenly between the people who claimed it
    const shares = apportion(item.cents, claimants.map(() => 1));
    claimants.forEach((id, index) => foodCents.set(id, foodCents.get(id) + shares[index]));
  }

  // Surcharges and discounts follow what each person ordered; unclaimed food keeps its part
  const weights = [...people.map((person) => foodCents.get(person.id)), unclaimedCents];
  const extraShares = apportion(extrasCents, weights);

  return {
    owes: people.map((person, index) => ({
      personId: person.id,
      foodCents: foodCents.get(person.id),
      extrasCents: extraShares[index],
      totalCents: foodCents.get(person.id) + extraShares[index],
    })),
    unclaimedCents: unclaimedCents + extraShares[people.length],
    totalCents: items.reduce((sum, item) => sum + item.cents, 0) + extrasCents,
  };
}

module.exports = { apportion, splitBill };
