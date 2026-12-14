import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAiAssistText } from '../src/services/aiProviderService.js';

const originalFetch = global.fetch;
const originalKey = process.env.GEMINI_API_KEY;

function mockFetch(impl) {
  process.env.GEMINI_API_KEY = 'test-key';
  global.fetch = impl;
}

test.afterEach(() => {
  global.fetch = originalFetch;
  process.env.GEMINI_API_KEY = originalKey;
});

test('Gemini 402 (credits depleted) maps to exposed sanitized 503 without leaking body', async () => {
  mockFetch(async () => ({
    ok: false,
    status: 402,
    text: async () => '{"error":{"code":402,"message":"secret-provider-detail"}}',
  }));

  await assert.rejects(parseAiAssistText('record a payment'), (err) => {
    assert.equal(err.statusCode, 503);
    assert.equal(err.expose, true);
    assert.match(err.message, /billing credits are depleted/i);
    assert.doesNotMatch(err.message, /secret-provider-detail/);
    return true;
  });
});

test('Gemini 429 (quota) maps to exposed sanitized 503', async () => {
  mockFetch(async () => ({
    ok: false,
    status: 429,
    text: async () => '{"error":{"code":429,"message":"quota secret"}}',
  }));

  await assert.rejects(parseAiAssistText('record a payment'), (err) => {
    assert.equal(err.statusCode, 503);
    assert.equal(err.expose, true);
    assert.match(err.message, /usage limit/i);
    assert.doesNotMatch(err.message, /quota secret/);
    return true;
  });
});

test('Gemini network/DNS failure maps to exposed sanitized 503', async () => {
  mockFetch(async () => {
    throw new TypeError('fetch failed', {
      cause: new Error('getaddrinfo ENOTFOUND generativelanguage.googleapis.com'),
    });
  });

  await assert.rejects(parseAiAssistText('record a payment'), (err) => {
    assert.equal(err.statusCode, 503);
    assert.equal(err.expose, true);
    assert.match(err.message, /could not be reached/i);
    return true;
  });
});

test('Missing GEMINI_API_KEY maps to exposed 503', async () => {
  process.env.GEMINI_API_KEY = '';
  global.fetch = originalFetch;

  await assert.rejects(parseAiAssistText('record a payment'), (err) => {
    assert.equal(err.statusCode, 503);
    assert.equal(err.expose, true);
    assert.match(err.message, /GEMINI_API_KEY is not configured/i);
    return true;
  });
});
