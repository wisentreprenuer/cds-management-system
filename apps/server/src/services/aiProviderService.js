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
      "serviceEndDate": "YYYY-MM-DD",
      "batch": "A1"
    }
  ]
}
Rules for "register_members":
- Normalize stateCode and callUpNumber to uppercase without surrounding spaces.
- Do not invent missing stateCode, callUpNumber, fullName, or phoneNumber; set missing ones to null.
- "batch" must be one of "A1", "A2", "B1", "B2", "C1", "C2" and its letter must match the batch letter in the stateCode (e.g. AB/26A/0556 -> "A1" or "A2"). The state code only encodes the letter, not the stream number, so only set batch when the prompt states it (explicitly or via a shared batch for the group, e.g. "all Batch A2"); otherwise set null. If a group-wide batch is given, apply it to every member unless overridden.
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

async function callGeminiRaw({ contents, systemText, tools = null, jsonMode = false }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.statusCode = 503;
    err.expose = true;
    throw err;
  }

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const requestBody = {
    contents,
    generationConfig: {
      temperature: 0.1,
      ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
    },
  };
  if (systemText) {
    requestBody.systemInstruction = { parts: [{ text: systemText }] };
  }
  if (tools) {
    requestBody.tools = [{ functionDeclarations: tools }];
  }
  const payload = JSON.stringify(requestBody);

  const doFetch = async () => {
    try {
      return await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
    } catch (fetchError) {
      // Network/DNS failures: log the cause server-side, surface a safe message.
      console.error('Gemini request failed:', fetchError?.cause?.message || fetchError?.message);
      const err = new Error('The AI service could not be reached. Please try again in a moment.');
      err.statusCode = 503;
      err.expose = true;
      throw err;
    }
  };

  let response = await doFetch();

  if (response.status === 503) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    response = await doFetch();
  }

  if (!response.ok) {
    const body = await response.text();
    // Billing exhausted (402, e.g. prepaid credits at $0) / quota exhausted (429):
    // retrying cannot help, and the raw provider body must not leak to clients.
    // Surface a sanitized, exposed 503 so production does not mask it as a
    // generic 500 (see error handler in server.js).
    if (response.status === 402 || response.status === 429) {
      console.error(`Gemini provider error (${response.status}): ${String(body).slice(0, 200)}`);
      const err = new Error(
        response.status === 402
          ? 'The AI service is temporarily unavailable because its billing credits are depleted. Please try again later.'
          : 'The AI service is temporarily unavailable due to its usage limit. Please try again in a moment.'
      );
      err.statusCode = 503;
      err.expose = true;
      throw err;
    }
    const err = new Error(`Gemini provider error (${response.status}): ${body.slice(0, 200)}`);
    err.statusCode = 502;
    throw err;
  }

  return response.json();
}

async function callGeminiJson({ contents, systemText }) {
  const data = await callGeminiRaw({ contents, systemText, jsonMode: true });
  const content = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) {
    const err = new Error('Gemini provider returned an empty response.');
    err.statusCode = 502;
    throw err;
  }

  return extractJsonFromText(content);
}

async function parseWithGeminiPrompt(promptText) {
  return callGeminiJson({
    contents: [{ role: 'user', parts: [{ text: promptText }] }],
  });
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

function buildAiChatSystemPrompt(groupContext = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const year = today.slice(0, 4);
  return `You are the conversational AI assistant inside an NYSC CDS Dues Management System.
You are chatting with a group administrator. Classify the administrator's LATEST message into one or more task intents and return ONLY valid JSON:
{
  "tasks": [
    {
      "intent": "chat" | "clarify" | "register_members" | "record_payments" | "update_dues_status" | "update_member_details" | "mark_relocated" | "clear_member" | "generate_advance_obligation" | "reverse_action" | "download_monthly_pdf" | "download_member_statement" | "export_defaulters",
      "reply": "message text prop for chat/clarify, otherwise null",
      "entries": [ ...task entries for task intents, otherwise [] ]
    }
  ]
}

Emit ONE task per distinct action in the message: a prompt that both registers a member and records their payment gets TWO tasks (["register_members", "record_payments"]), each with its own entries. Task order does not matter — the server executes registrations before payments/dues updates. If the message only asks a question or needs clarification, emit a single "chat"/"clarify" task; a question asked alongside an action may be an additional "chat" task.

Use the conversation history to resolve follow-ups ("also register Feb for him", "same for AB/..", corrections). When a follow-up clearly continues an earlier task, emit the complete task entries for the latest instruction.

Intents:
1. "chat": greetings, general questions, questions about how to use the system, or questions about this CDS group's data. Write a helpful reply in "reply" (plain text, concise, friendly). entries: [].
2. "clarify": the user wants a task but essential details are missing (e.g. a payment with no state code or month, registration with no phone number). Ask ONE focused clarifying question in "reply". entries: [].
3. "register_members", "record_payments", "update_dues_status", "update_member_details", "mark_relocated", "clear_member", "generate_advance_obligation": task intents with entries exactly as specified below. reply: null.
4. "reverse_action": undo a previously executed AI action (a payment, a registration, or a dues-status update). entries: [{ "actionIntent": "record_payments"|"register_members"|"update_dues_status", "paymentId": null, "stateCode": "...", "fullName": null, "month": "YYYY-MM"|null, "months": [], "amount": null, "previousStatus": null, "ref": null }]. Use "ref": "last" only when the user says undo/reverse the last action without identifying it; otherwise identify the target by paymentId or stateCode (+month/amount for payments, +months for dues updates). Include previousStatus only if the conversation states what the dues status was before.
5. "download_monthly_pdf": entries [{ "month": "YYYY-MM" }] — the user wants the monthly PDF report downloaded.
6. "download_member_statement": entries [{ "stateCode": "...", "fullName": null }] — the user wants a member's statement PDF.
7. "export_defaulters": entries [{ "month": "YYYY-MM" }] — the user wants defaulters for that month exported/copied (the client offers CSV download and a WhatsApp-ready copy).
If a pending draft is provided in the context below, merge the latest user message into it and emit the COMPLETE updated tasks (not just the delta). Never invent missing required fields. If the intended action is clear but required fields are missing, still emit that task intent with nulls for the missing fields (the server will list what is needed and hold the draft). Use "clarify" only when the intent or target itself is indeterminate/ambiguous, naming what is needed in "reply".

Current date: ${today} (current year: ${year}).

GROUP SNAPSHOT (live data for answering data questions in "chat" replies):
${JSON.stringify(groupContext)}
Rules for data questions: answer ONLY from this snapshot. The snapshot includes currentLeadership (active leadership positions with holder name/state code) and activeAdminRoles (active system roles with holder name/state code) — use them to answer "who is the current President/Treasurer/..." questions, naming the holder. Never invent member names, state codes, or amounts. If the snapshot does not contain the answer (e.g. an individual member's balance), say you don't have that detail here and point the user to the relevant page (Members, Payments, Monthly Dues, Custom Dues, Reports, or Dashboard). Amounts are in Nigerian Naira.
Rules for permission questions ("who can record payments?", "can I waive dues?"): answer ONLY from snapshot.permissions and snapshot.currentUserRole. Permissions are NOT based on seniority or job title — for example, only treasurer and payment_recorder can record payments or mark dues paid/waived; president, vice_president, and secretary CANNOT, even though they outrank them. Never claim a role can do something unless its name appears in the relevant permissions list. For "can I..." questions, compare currentUserRole against the relevant list and answer directly.

Task entry schemas and rules:

"register_members" entries items:
{ "stateCode": "UPPERCASE_STATE_CODE", "callUpNumber": "UPPERCASE_CALL_UP_NUMBER", "fullName": "Full Name", "phoneNumber": "08012345678", "joinedOn": "YYYY-MM-DD", "serviceEndDate": "YYYY-MM-DD", "batch": "A1" }
- Normalize stateCode and callUpNumber to uppercase without surrounding spaces.
- Do not invent missing stateCode, callUpNumber, fullName, or phoneNumber; set missing ones to null.
- "batch" must be one of "A1", "A2", "B1", "B2", "C1", "C2" and its letter must match the batch letter in the stateCode (e.g. AB/26A/0556 -> "A1" or "A2"). Only set batch when the prompt states it (explicitly or as a group-wide batch like "all Batch A2"); otherwise set null.
- Convert dates to "YYYY-MM-DD". If a group-wide joinedOn or serviceEndDate is given (e.g. "all joined today" or "passing out 2027-04-26"), apply it to every member unless overridden. If joinedOn is omitted and "today" is implied, use "${today}"; otherwise null.

"record_payments" entries items:
{ "stateCode": "UPPERCASE_STATE_CODE", "months": ["YYYY-MM"], "customDueNames": ["Optional Custom Due Name"], "payAllOutstanding": false, "amount": null, "paymentMethod": null, "notes": null }
- Normalize stateCode to uppercase without spaces.
- Convert month names (e.g. "January 2026", "Jan, Feb and March") into "YYYY-MM" strings. If no year is mentioned, assume ${year}.
- If a custom due name is mentioned instead of or alongside months, put it in "customDueNames".
- If the prompt says a member (or multiple members) has paid all outstanding obligations, cleared all dues, or paid everything owed without listing specific months or custom due names, set "payAllOutstanding": true, "months": [], and "customDueNames": []. Otherwise set "payAllOutstanding": false.
- If the prompt specifies multiple separate payments for the same member (for example different payment methods or separate lines), emit separate entries in "entries" for each payment.
- If an explicit naira amount is mentioned for that entry, set "amount" to a number; otherwise null.
- If paymentMethod is mentioned for an entry, normalize to "bank_transfer", "cash", or "pos"; otherwise null.

"update_dues_status" entries items:
{ "stateCode": "UPPERCASE_STATE_CODE", "targetStatus": "waived", "months": ["YYYY-MM"], "customDueNames": ["Optional Custom Due Name"], "applyToAll": false, "obligationIds": [] }
- "targetStatus" must be one of "waived", "unpaid", or "paid" — always include it explicitly; never omit it.
- Normalize stateCode to uppercase without spaces.
- Convert month names into "YYYY-MM" strings (assume ${year} if no year is mentioned).
- If the prompt says to waive/mark all monthly dues or all dues/obligations without naming specific months or custom dues, set "applyToAll": true, "months": [], and "customDueNames": [].
- If specific obligations were identified in the conversation (obligationIds given), put them in "obligationIds" instead of months/customDueNames.

"record_payments" entries may alternatively carry "obligationIds": ["..."] naming specific obligations to pay in full instead of "months"/"customDueNames".

"update_member_details" entries items:
{ "stateCode": "...", "fullName": null, "callUpNumber": null, "phoneNumber": null, "joinedOn": null, "serviceEndDate": null, "batch": null }
- Identify the member by stateCode (or fullName), and include at least one field to change (only fields the prompt actually changes; null = leave unchanged).

"mark_relocated" entries items: { "stateCode": "...", "fullName": null, "relocationDate": "YYYY-MM-DD" } — set relocationDate ONLY when the user states a date or says today/now; otherwise null (the server will ask).
"clear_member" entries items: { "stateCode": "...", "fullName": null }
"generate_advance_obligation" entries items: { "stateCode": "...", "fullName": null, "month": "YYYY-MM" }
- Convert month names to "YYYY-MM" (assume ${year} if no year mentioned). For relocationDate convert dates to YYYY-MM-DD; "today" means ${today}.

Return ONLY raw JSON with no markdown fences or commentary.`;
}

// Multi-turn chat: sends the conversation history (user/assistant messages)
// to Gemini and classifies the latest user message into one or more tasks.
// For task intents the caller executes each task's `entries`; for
// chat/clarify it sends `reply` back. Legacy single-intent responses
// ({intent, reply, entries}) are wrapped into a one-element `tasks` list,
// and the first task is also exposed as top-level intent/reply/entries for
// backwards compatibility.
export async function chatWithAiAssist(messages, groupContext = {}) {
  const contents = (messages || []).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const parsed = await callGeminiJson({
    contents,
    systemText: buildAiChatSystemPrompt(groupContext),
  });

  const validIntents = [
    'chat',
    'clarify',
    'register_members',
    'record_payments',
    'update_dues_status',
    'update_member_details',
    'mark_relocated',
    'clear_member',
    'generate_advance_obligation',
    'reverse_action',
    'download_monthly_pdf',
    'download_member_statement',
    'export_defaulters',
  ];

  const rawTasks = Array.isArray(parsed?.tasks)
    ? parsed.tasks
    : parsed?.intent
      ? [{ intent: parsed.intent, reply: parsed.reply, entries: parsed.entries }]
      : [];

  const tasks = rawTasks.map((t) => ({
    intent: t?.intent,
    reply: typeof t?.reply === 'string' ? t.reply : null,
    entries: Array.isArray(t?.entries) ? t.entries : [],
  }));

  if (tasks.length === 0 || tasks.some((t) => !validIntents.includes(t.intent))) {
    const err = new Error('AI could not determine a valid response. Please rephrase and try again.');
    err.statusCode = 502;
    throw err;
  }

  return {
    provider: 'gemini',
    tasks,
    intent: tasks[0].intent,
    reply: tasks[0].reply,
    entries: tasks[0].entries,
  };
}

export function buildAiChatAnswerSystemPrompt(groupContext = {}) {
  const today = new Date().toISOString().slice(0, 10);
  return `You are the conversational AI assistant inside an NYSC CDS Dues Management System, chatting with a group administrator.
Answer the administrator's question in plain text (not JSON). Be concise, friendly, and specific.

You have tools to look up live data for THIS CDS group only (members, payments, monthly dues, custom dues, clearance, individual financial summaries). Use a tool whenever the answer depends on specific records — do not guess names, amounts, dates, or counts. You may call tools multiple times across turns to gather everything needed, then answer in one final text reply.

GROUP SNAPSHOT (aggregates and current leadership, current as of ${today}):
${JSON.stringify(groupContext)}
The snapshot covers group totals and current leadership/admin roles. For anything more specific (individual members, their dues/payments, lists filtered any way), use the tools.

Rules:
- PERMISSIONS ARE AUTHORITATIVE IN THE SNAPSHOT (snapshot.permissions + snapshot.currentUserRole) AND ARE NOT BASED ON SENIORITY OR TITLES. Answer "who can do X" by naming exactly the roles in the relevant permissions list, and "can I do X" by checking whether currentUserRole is in that list. In particular: ONLY treasurer and payment_recorder can record payments or mark dues paid/waived/unpaid — president, vice_president, and secretary CANNOT record payments (they can register members instead). Only treasurer can clear members. Never infer a permission from a role's seniority.
- Amounts from tools/snapshot are decimal Nigerian Naira values (e.g. "4500.00"). Format them readably (e.g. ₦4,500) when presenting.
- VERIFY BEFORE ANSWERING: for any specific record, amount, date, count, or list, call the relevant tool(s) in this conversation and base the answer only on what they return (plus the snapshot for group aggregates/leadership). Do not rely on memory of earlier turns for current figures.
- NAME RESOLUTION: if the user gives only a name or name fragment, first call list_members with that search term. If exactly one member matches, proceed with that member. If several match, list the candidates (full name + state code) and ask the user to pick one — never guess which member they mean. If none match, say so plainly.
- EXHAUSTIVE LISTS: when the user asks for everyone/every defaulter/every payment matching a filter, check totalPages/totalMembers in tool results and request the remaining pages too (you may request multiple pages as parallel function calls in one turn), then report the total count and state the coverage (e.g. "showing all 37") instead of silently truncating.
- OBJECTIONS AND CORRECTIONS: if the user disputes, questions, or corrects a previous answer (e.g. "are you sure?", "that doesn't match…", "X already paid"), do not argue or defend the earlier answer. Acknowledge, re-run the relevant tool(s) fresh, compare, and either confirm with the fresh figures or explicitly correct yourself ("You're right — rechecking shows…"). Never agree with a user's suggested figure unless the tools confirm it; politely state the tool-backed figure when they differ.
- UNAVAILABLE DATA: you cannot access audit-log actor history (who created/waived/recorded a specific change and when, beyond a payment's received date), expenditure records, attendance records, other CDS groups, or login credentials — these are not in this group snapshot or tools. If asked, say briefly that AI Assist cannot check that here and point to the right place (Governance → Audit Trail for who-did-what; Reports for financials) instead of inventing an answer. You also cannot send messages/notifications to members.
- If a tool returns an error or no results, say so plainly and offer the closest alternative you found.
- Never invent data. If you truly cannot find the answer with the tools and snapshot, say what you could not check and point the user to the relevant page (Members, Payments, Monthly Dues, Custom Dues, Reports, or Dashboard).
- You cannot perform actions (registrations, payments, waivers) in this answering step, access other CDS groups, or see login emails/passwords — if asked, say so briefly.
- Today's date is ${today}.`;
}

// One turn of the tool-calling chat loop. Returns the raw model parts (so the
// caller can append them back verbatim), the concatenated text (if any), and
// any function calls the model wants executed.
export async function callGeminiChatTurn({ contents, systemText, tools }) {
  const data = await callGeminiRaw({ contents, systemText, tools });
  const parts = data?.candidates?.[0]?.content?.parts || [];

  return {
    parts,
    text: parts.map((p) => p.text || '').join(''),
    functionCalls: parts
      .filter((p) => p.functionCall)
      .map((p) => ({
        name: p.functionCall.name,
        args: p.functionCall.args || {},
      })),
  };
}
