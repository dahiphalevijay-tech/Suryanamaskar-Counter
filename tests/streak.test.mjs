import assert from 'node:assert';
import { currentStreakOf, bestStreak, monthDays } from '../web/stats.js';
const D = (n) => `2026-12-${String(n).padStart(2, '0')}`;
const now = (n) => new Date(2026, 11, n, 9);
const days = (...ns) => Object.fromEntries(ns.map((n) => [D(n), 24]));

// plain run, today still open
assert.equal(currentStreakOf(days(5, 6, 7), now(8)).n, 3);
assert.equal(currentStreakOf(days(5, 6, 7, 8), now(8)).n, 4);
// one missed day keeps the streak (a rest day), and does not add to it
assert.equal(currentStreakOf(days(1, 2, 3, 5, 6), now(7)).n, 5);
// yesterday was the rest day, today open: kept, and flagged
const r = currentStreakOf(days(3, 4, 5, 6), now(8));
assert.equal(r.n, 4); assert.equal(r.restYesterday, true);
// two rest days less than a week apart: the streak stops at the second
assert.equal(currentStreakOf(days(1, 2, 4, 5, 7, 8), now(8)).n, 4);
// rest days a week apart: both kept
assert.equal(currentStreakOf(days(1, 3, 4, 5, 6, 7, 8, 9, 11), now(11)).n, 9);
// two missed days in a row end it
assert.equal(currentStreakOf(days(1, 2, 3, 6, 7), now(7)).n, 2);
assert.equal(currentStreakOf(days(1, 2, 3), now(6)).n, 0);
// best streak survives a break
assert.equal(bestStreak(days(1, 2, 3, 4, 5, 6, 7, 10, 11), now(11)), 7);
assert.equal(monthDays({ ...days(1, 2, 9), '2026-11-30': 12 }, now(9)), 3);
console.log('streak tests passed');
