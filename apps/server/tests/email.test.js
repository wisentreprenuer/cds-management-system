import test from 'node:test';
import assert from 'node:assert/strict';
import { sendEmail } from '../src/services/emailService.js';
import { buildInviteEmail, buildPasswordResetEmail } from '../src/services/emailTemplates.js';
import { buildPasswordSetupUrl } from '../src/utils/authLinks.js';

function withEnv(overrides, fn) {
  const previous = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  return Promise.resolve(fn()).finally(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  });
}

test('sendEmail requires SendByte configuration', async () => {
  await withEnv({ SENDBYTE_API_KEY: undefined, SENDBYTE_FROM: undefined }, async () => {
    await assert.rejects(
      () => sendEmail({ to: 'a@b.co', subject: 'x', html: '<p>x</p>' }),
      /not configured/i
    );
  });
});

test('sendEmail posts the expected payload to SendByte', async () => {
  const originalFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    return {
      ok: true,
      status: 201,
      json: async () => ({ id: 'em_123', status: 'queued' }),
    };
  };

  try {
    await withEnv(
      {
        SENDBYTE_API_KEY: 'sk_test_example',
        SENDBYTE_FROM: 'CDS <no-reply@cds.ng>',
        SENDBYTE_API_URL: undefined,
      },
      async () => {
        const result = await sendEmail({
          to: 'member@example.ng',
          subject: 'Hello',
          html: '<p>Hello</p>',
          text: 'Hello',
          tags: ['invite'],
        });

        assert.equal(result.id, 'em_123');
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(captured.url, 'https://api.sendbyte.africa/v1/emails');
  assert.equal(captured.init.method, 'POST');
  assert.equal(captured.init.headers.Authorization, 'Bearer sk_test_example');

  const body = JSON.parse(captured.init.body);
  assert.equal(body.from, 'CDS <no-reply@cds.ng>');
  assert.deepEqual(body.to, ['member@example.ng']);
  assert.equal(body.subject, 'Hello');
  assert.equal(body.html, '<p>Hello</p>');
  assert.equal(body.text, 'Hello');
  assert.deepEqual(body.tags, ['invite']);
  assert.match(body.idempotency_key, /^[0-9a-f-]{36}$/i);
});

test('sendEmail surfaces provider errors', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 422,
    json: async () => ({ error: { code: 'validation_error', message: 'Bad recipient' } }),
  });

  try {
    await withEnv(
      { SENDBYTE_API_KEY: 'sk_test_example', SENDBYTE_FROM: 'CDS <no-reply@cds.ng>' },
      async () => {
        await assert.rejects(
          () => sendEmail({ to: 'bad', subject: 'x', html: '<p>x</p>' }),
          /Failed to send email: Bad recipient/
        );
      }
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('email templates embed the action link and escape the recipient name', () => {
  const invite = buildInviteEmail({
    recipientName: 'Ada <admin>',
    actionLink: 'https://example.com/verify?token=abc',
  });

  assert.match(invite.subject, /invited/i);
  assert.match(invite.html, /https:\/\/example\.com\/verify\?token=abc/);
  assert.ok(invite.html.includes('Ada &lt;admin&gt;'));
  assert.ok(invite.text.includes('https://example.com/verify?token=abc'));

  const reset = buildPasswordResetEmail({
    recipientName: 'Ada',
    actionLink: 'https://example.com/reset?token=xyz',
  });

  assert.match(reset.subject, /reset/i);
  assert.ok(reset.html.includes('https://example.com/reset?token=xyz'));
  assert.ok(reset.text.includes('https://example.com/reset?token=xyz'));
});

test('password setup links point at the app domain with a hashed token', () => {
  const url = new URL(
    buildPasswordSetupUrl({
      redirectTo: 'https://cdsreport.ng/?view=set-password',
      hashedToken: 'abc123',
      type: 'recovery',
    })
  );

  assert.equal(url.origin, 'https://cdsreport.ng');
  assert.equal(url.pathname, '/');
  assert.equal(url.searchParams.get('view'), 'set-password');
  assert.equal(url.searchParams.get('token_hash'), 'abc123');
  assert.equal(url.searchParams.get('type'), 'recovery');

  const inviteUrl = new URL(
    buildPasswordSetupUrl({
      redirectTo: 'https://staging.cdsreport.ng/some/path',
      hashedToken: 'xyz',
      type: 'invite',
    })
  );
  assert.equal(inviteUrl.origin, 'https://staging.cdsreport.ng');
  assert.equal(inviteUrl.searchParams.get('type'), 'invite');

  assert.throws(() => buildPasswordSetupUrl({ redirectTo: 'https://cdsreport.ng' }));
});

test('invite email includes CDS group and local government details', () => {
  const invite = buildInviteEmail({
    recipientName: 'Ada',
    actionLink: 'https://example.com/verify?token=abc',
    groupName: 'Unity CDS',
    lgaName: 'Ikeja',
    stateName: 'Lagos',
  });

  assert.match(invite.subject, /Unity CDS/);
  assert.match(invite.html, /Unity CDS/);
  assert.match(invite.html, /Ikeja Local Government Area/);
  assert.match(invite.html, /Lagos/);
  assert.match(
    invite.html,
    /Your CDS Leadership has invited you to the CDS Management System for <strong>Unity<\/strong> in Ikeja Local Government Area, Lagos State\./
  );
  assert.match(invite.text, /CDS Group: Unity CDS/);
  assert.match(invite.text, /Local Government: Ikeja\n/);
  assert.match(invite.text, /State: Lagos\n/);
  assert.match(
    invite.text,
    /Your CDS Leadership has invited you to the CDS Management System for Unity in Ikeja Local Government Area, Lagos State\./
  );
});
