import { randomUUID } from 'node:crypto';

const DEFAULT_SEND_URL = 'https://api.sendbyte.africa/v1/emails';

function getEmailConfig() {
  const apiKey = (process.env.SENDBYTE_API_KEY || '').trim();
  const from = (process.env.SENDBYTE_FROM || '').trim();
  const sendUrl = (process.env.SENDBYTE_API_URL || DEFAULT_SEND_URL).trim();

  if (!apiKey || !from) {
    const err = new Error(
      'Email delivery is not configured. Set SENDBYTE_API_KEY and SENDBYTE_FROM on the server.'
    );
    err.statusCode = 503;
    throw err;
  }

  return { apiKey, from, sendUrl };
}

export function isEmailConfigured() {
  return Boolean(
    (process.env.SENDBYTE_API_KEY || '').trim() && (process.env.SENDBYTE_FROM || '').trim()
  );
}

function extractProviderMessage(body, status) {
  if (body && typeof body === 'object') {
    if (body.error && typeof body.error === 'object' && body.error.message) {
      return body.error.message;
    }
    if (typeof body.error === 'string' && body.error) {
      return body.error;
    }
    if (typeof body.message === 'string' && body.message) {
      return body.message;
    }
  }
  return `The email provider rejected the request (HTTP ${status}).`;
}

export async function sendEmail({ to, subject, html, text, tags = [], idempotencyKey }) {
  const { apiKey, from, sendUrl } = getEmailConfig();
  const recipients = Array.isArray(to) ? to : [to];

  const payload = {
    from,
    to: recipients,
    subject,
    ...(html ? { html } : {}),
    ...(text ? { text } : {}),
    ...(tags.length ? { tags } : {}),
    idempotency_key: idempotencyKey || randomUUID(),
  };

  let response;
  try {
    response = await fetch(sendUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (networkError) {
    const err = new Error(`Could not reach the email provider: ${networkError.message}`);
    err.statusCode = 502;
    throw err;
  }

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const err = new Error(`Failed to send email: ${extractProviderMessage(body, response.status)}`);
    err.statusCode = response.status === 429 ? 429 : 502;
    throw err;
  }

  return body;
}
