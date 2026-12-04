const SYSTEM_PROMPT = `You are a structured payment-text parser for an NYSC CDS Dues Management System.
Extract payment instructions from the administrator's text and return ONLY valid JSON matching this exact schema:
{
  "entries": [
    {
      "stateCode": "UPPERCASE_STATE_CODE",
      "months": ["YYYY-MM"],
      "customDueNames": ["Optional Custom Due Name"],
      "amount": null,
      "notes": null
    }
  ]
}
Rules:
- Normalize stateCode to uppercase without spaces.
- Convert month names (e.g. "January 2026", "Jan, Feb and March 2026") into "YYYY-MM" strings. If no year is mentioned, assume the current year.
- If a custom due name is mentioned instead of or alongside months, put it in "customDueNames".
- If an explicit naira amount is mentioned for that member, set "amount" to a number; otherwise null.
- Return ONLY raw JSON with no markdown fences or commentary.`;

function extractJsonFromText(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return JSON.parse(cleaned);
}

async function parseWithGemini(text) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const payload = JSON.stringify({
    contents: [
      {
        role: 'user',
        parts: [{ text: `${SYSTEM_PROMPT}\n\nText to parse:\n${text}` }],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
    },
  });

  let response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
  });

  if (response.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
  }

  if (!response.ok) {
    const body = await response.text();
    const err = new Error(`Gemini provider error (${response.status}): ${body.slice(0, 200)}`);
    err.statusCode = 502;
    throw err;
  }

  const data = await response.json();
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) {
    const err = new Error('Gemini provider returned an empty response.');
    err.statusCode = 502;
    throw err;
  }

  return extractJsonFromText(content);
}

async function parseWithGroq(text) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    const err = new Error('GROQ_API_KEY is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const model = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: text },
      ],
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    const err = new Error(`Groq provider error (${response.status}): ${body.slice(0, 200)}`);
    err.statusCode = 502;
    throw err;
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    const err = new Error('Groq provider returned an empty response.');
    err.statusCode = 502;
    throw err;
  }

  return extractJsonFromText(content);
}

async function parseWithCloudflare(text) {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !apiToken) {
    const err = new Error('CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN is not configured.');
    err.statusCode = 503;
    throw err;
  }

  const model = process.env.CLOUDFLARE_AI_MODEL || '@cf/meta/llama-3.1-8b-instruct';
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${model}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiToken}`,
    },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: text },
      ],
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    const err = new Error(`Cloudflare AI error (${response.status}): ${body.slice(0, 200)}`);
    err.statusCode = 502;
    throw err;
  }

  const data = await response.json();
  const content = data?.result?.response;
  if (!content) {
    const err = new Error('Cloudflare AI returned an empty response.');
    err.statusCode = 502;
    throw err;
  }

  return extractJsonFromText(content);
}

const PROVIDERS = {
  gemini: parseWithGemini,
  groq: parseWithGroq,
  cloudflare: parseWithCloudflare,
};

export async function parsePaymentTextWithAI(text, providerOverride) {
  const providerName = (providerOverride || process.env.AI_PROVIDER || 'gemini')
    .trim()
    .toLowerCase();

  const handler = PROVIDERS[providerName];
  if (!handler) {
    const err = new Error(
      `Unsupported AI provider "${providerName}". Supported: ${Object.keys(PROVIDERS).join(', ')}.`
    );
    err.statusCode = 400;
    throw err;
  }

  const parsed = await handler(text);

  if (!parsed || !Array.isArray(parsed.entries)) {
    const err = new Error('AI provider returned an invalid structure (missing entries array).');
    err.statusCode = 502;
    throw err;
  }

  return {
    provider: providerName,
    entries: parsed.entries,
  };
}
