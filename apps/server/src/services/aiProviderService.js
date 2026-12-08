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

function buildAiAssistPrompt() {
  const today = new Date().toISOString().slice(0, 10);
  const year = today.slice(0, 4);
  return `You are an AI assistant for an NYSC CDS Management System.
Classify the administrator's prompt into ONE of three intents and return ONLY valid JSON:
1. "register_members": registering one or more Corp Members.
2. "record_payments": recording one or more payments (for one member or multiple members).
3. "update_dues_status": waiving dues, marking dues as unpaid, or changing dues/obligation status (e.g. "waive monthly dues for ...", "waive April 2026 for ...", "mark March 2026 unpaid for ...").

Current date: ${today} (current year: ${year}).

If intent is "register_members", return:
{
  "intent": "register_members",
  "entries": [
    {
      "stateCode": "UPPERCASE_STATE_CODE",
      "callUpNumber": "UPPERCASE_CALL_UP_NUMBER",
      "fullName": "Full Name",
      "phoneNumber": "08012345678",
      "joinedOn": "YYYY-MM-DD",
      "serviceEndDate": "YYYY-MM-DD"
    }
  ]
}
Rules for "register_members":
- Normalize stateCode and callUpNumber to uppercase without surrounding spaces.
- Do not invent missing stateCode, callUpNumber, fullName, or phoneNumber; set missing ones to null.
- Convert dates to "YYYY-MM-DD". If a group-wide joinedOn or serviceEndDate is given (e.g. "all joined today" or "passing out 2027-04-26"), apply it to every member unless overridden. If joinedOn is omitted and "today" is implied, use "${today}"; otherwise null.

If intent is "record_payments", return:
{
  "intent": "record_payments",
  "entries": [
    {
      "stateCode": "UPPERCASE_STATE_CODE",
      "months": ["YYYY-MM"],
      "customDueNames": ["Optional Custom Due Name"],
      "payAllOutstanding": false,
      "amount": null,
      "paymentMethod": null,
      "notes": null
    }
  ]
}
Rules for "record_payments":
- Normalize stateCode to uppercase without spaces.
- Convert month names (e.g. "January 2026", "Jan, Feb and March") into "YYYY-MM" strings. If no year is mentioned, assume ${year}.
- If a custom due name is mentioned instead of or alongside months, put it in "customDueNames".
- If the prompt says a member (or multiple members) has paid all outstanding obligations, cleared all dues, or paid everything owed without listing specific months or custom due names, set "payAllOutstanding": true, "months": [], and "customDueNames": []. Otherwise set "payAllOutstanding": false.
- If the prompt specifies multiple separate payments for the same member (for example different payment methods or separate lines), emit separate entries in "entries" for each payment.
- If an explicit naira amount is mentioned for that entry, set "amount" to a number; otherwise null.
- If paymentMethod is mentioned for an entry, normalize to "bank_transfer", "cash", or "pos"; otherwise null.

If intent is "update_dues_status", return:
{
  "intent": "update_dues_status",
  "entries": [
    {
      "stateCode": "UPPERCASE_STATE_CODE",
      "targetStatus": "waived",
      "months": ["YYYY-MM"],
      "customDueNames": ["Optional Custom Due Name"],
      "applyToAll": false
    }
  ]
}
Rules for "update_dues_status":
- "targetStatus" must be one of "waived", "unpaid", or "paid".
- Normalize stateCode to uppercase without spaces.
- Convert month names into "YYYY-MM" strings (assume ${year} if no year is mentioned).
- If the prompt says to waive/mark all monthly dues or all dues/obligations without naming specific months or custom dues, set "applyToAll": true, "months": [], and "customDueNames": [].
- Return ONLY raw JSON with no markdown fences or commentary.`;
}

async function parseWithGeminiPrompt(promptText) {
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
        parts: [{ text: promptText }],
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

async function parseWithGemini(text) {
  return parseWithGeminiPrompt(`${SYSTEM_PROMPT}\n\nText to parse:\n${text}`);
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

export async function parseAiAssistText(text) {
  const prompt = `${buildAiAssistPrompt()}\n\nAdministrator prompt:\n${text}`;
  const parsed = await parseWithGeminiPrompt(prompt);

  if (
    !parsed ||
    !['register_members', 'record_payments', 'update_dues_status'].includes(parsed.intent) ||
    !Array.isArray(parsed.entries)
  ) {
    const err = new Error(
      'AI could not determine a valid task (register_members, record_payments, or update_dues_status) from the prompt.'
    );
    err.statusCode = 502;
    throw err;
  }

  return {
    provider: 'gemini',
    intent: parsed.intent,
    entries: parsed.entries,
  };
}
