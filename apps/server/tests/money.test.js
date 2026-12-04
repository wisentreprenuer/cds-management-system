import test from 'node:test';
import assert from 'node:assert/strict';
import { toKobo, fromKobo } from '../src/utils/money.js';

test('toKobo converts integer and decimal naira values accurately', () => {
  assert.equal(toKobo(0), 0n);
  assert.equal(toKobo('500'), 50000n);
  assert.equal(toKobo('500.5'), 50050n);
  assert.equal(toKobo('1500.75'), 150075n);
  assert.equal(toKobo('0.01'), 1n);
});

test('toKobo rejects invalid amounts and more than 2 decimal places', () => {
  assert.throws(() => toKobo('-100'), /must be valid/i);
  assert.throws(() => toKobo('100.123'), /must be valid/i);
  assert.throws(() => toKobo('abc'), /must be valid/i);
  assert.throws(() => toKobo(''), /must be valid/i);
});

test('fromKobo formats kobo values back to fixed 2-decimal naira strings', () => {
  assert.equal(fromKobo(0n), '0.00');
  assert.equal(fromKobo(50000n), '500.00');
  assert.equal(fromKobo(50050n), '500.50');
  assert.equal(fromKobo(1n), '0.01');
  assert.equal(fromKobo(123456789012n), '1234567890.12');
});
