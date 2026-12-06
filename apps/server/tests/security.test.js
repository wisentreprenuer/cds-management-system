import 'dotenv/config';
import test from 'node:test';
import assert from 'node:assert/strict';
import { authenticateUser } from '../src/middleware/authenticateUser.js';
import { authorizeGroupRole } from '../src/middleware/authorizeGroupRole.js';
import { requirePlatformAdmin } from '../src/middleware/requirePlatformAdmin.js';
import { findMemberForPublicLookup } from '../src/services/publicMemberLookupService.js';

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

test('authenticateUser rejects missing or invalid bearer token with 401', async () => {
  const reqNoHeader = { headers: {} };
  const resNoHeader = createMockRes();
  let nextCalled = false;

  await authenticateUser(reqNoHeader, resNoHeader, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(resNoHeader.statusCode, 401);
  assert.equal(resNoHeader.body.status, 'error');

  const reqBadToken = { headers: { authorization: 'Bearer invalid.jwt.token' } };
  const resBadToken = createMockRes();
  await authenticateUser(reqBadToken, resBadToken, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(resBadToken.statusCode, 401);
});

test('authorizeGroupRole blocks user without membership or group role with 403', async () => {
  const middleware = authorizeGroupRole('president', 'admin');
  const req = {
    params: { groupId: '11111111-1111-1111-1111-111111111111' },
    user: { id: '00000000-0000-0000-0000-000000000000' },
  };
  const res = createMockRes();
  let nextCalled = false;

  await middleware(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.status, 'error');
});

test('public lookup rejects unknown member without leaking internal errors', async () => {
  await assert.rejects(
    () =>
      findMemberForPublicLookup({
        stateCode: 'DOES_NOT_EXIST_999',
        lastFourDigits: '1234',
      }),
    /Corp Member not found/i
  );
});

test('requirePlatformAdmin blocks non-platform-admin users with 403', async () => {
  const req = {
    user: { id: '00000000-0000-0000-0000-000000000000' },
  };
  const res = createMockRes();
  let nextCalled = false;

  await requirePlatformAdmin(req, res, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, false);
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.status, 'error');
});
