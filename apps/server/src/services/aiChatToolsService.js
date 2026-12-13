import { supabase } from '../config/supabase.js';
import { toKobo, fromKobo } from '../utils/money.js';
import { getMemberFinancialSummary } from './paymentQueryService.js';
import { getMonthlyDuesAnalytics } from './monthlyDuesAnalyticsService.js';
import { getCustomDuesSummary } from './customDueService.js';
import { getClearanceMembers } from './memberQueryService.js';

// Read-only data tools for the AI chat. Every function is scoped to the
// caller's group (groupId comes from the authenticated route, never from the
// model), clamps result sizes, and returns plain JSON-serializable objects
// suitable for a Gemini functionResponse. Tool-level failures return
// { error } so the model can explain them instead of the chat erroring.

const VALID_MEMBER_STATUSES = new Set([
  'active',
  'completed',
  'inactive',
  'relocated',
  'withdrawn',
]);

const MONTH_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

function clampLimit(value, fallback = 20, max = 50) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Math.floor(n), max);
}

function clampPage(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1;
}

function escapeSearchTerm(value) {
  return String(value).replace(/[\\%_]/g, '\\$&').replace(/"/g, '\\"');
}

function normalizeStateCode(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

async function listMembersTool({ groupId, args }) {
  const limit = clampLimit(args.limit);
  const page = clampPage(args.page);
  const today = new Date().toISOString().slice(0, 10);

  let query = supabase
    .from('memberships')
    .select(
      `
        id,
        status,
        joined_on,
        service_end_date,
        cleared_at,
        members!inner (state_code, full_name, phone_number, batch)
      `,
      { count: 'exact' }
    )
    .eq('cds_group_id', groupId)
    .order('joined_on', { ascending: false })
    .range((page - 1) * limit, page * limit - 1);

  if (args.status) {
    const status = String(args.status).toLowerCase();
    if (!VALID_MEMBER_STATUSES.has(status)) {
      return { error: `Invalid status "${args.status}".` };
    }
    query = query.eq('status', status);
  }

  if (typeof args.batch === 'string' && args.batch.trim()) {
    const batch = args.batch.trim().toUpperCase();
    if (batch === 'UNASSIGNED') {
      query = query.is('members.batch', null);
    } else if (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(batch)) {
      query = query.eq('members.batch', batch);
    } else {
      return { error: `Invalid batch "${args.batch}".` };
    }
  }

  if (typeof args.cleared === 'boolean') {
    query = args.cleared
      ? query.not('cleared_at', 'is', null)
      : query.is('cleared_at', null);
  }

  if (typeof args.passedOut === 'boolean') {
    if (args.passedOut) {
      query = query.or(`status.eq.completed,service_end_date.lt.${today}`);
    } else {
      query = query
        .neq('status', 'completed')
        .or(`service_end_date.is.null,service_end_date.gte.${today}`);
    }
  }

  if (typeof args.search === 'string' && args.search.trim()) {
    const pattern = `"%${escapeSearchTerm(args.search.trim())}%"`;
    query = query.or(`state_code.ilike.${pattern},full_name.ilike.${pattern}`, {
      referencedTable: 'members',
    });
  }

  const { data, error, count } = await query;
  if (error) throw error;

  return {
    totalMembers: count ?? 0,
    page,
    limit,
    members: (data || []).map((m) => ({
      stateCode: m.members.state_code,
      fullName: m.members.full_name,
      phoneNumber: m.members.phone_number,
      batch: m.members.batch,
      status: m.status,
      joinedOn: m.joined_on,
      serviceEndDate: m.service_end_date,
      clearedAt: m.cleared_at,
      isCleared: Boolean(m.cleared_at),
    })),
  };
}

async function getMemberDetailsTool({ groupId, args }) {
  const stateCode = normalizeStateCode(args.stateCode);
  if (!stateCode) return { error: 'stateCode is required.' };

  const { data: member, error: memberError } = await supabase
    .from('members')
    .select('id, state_code, full_name, phone_number, call_up_number')
    .eq('state_code', stateCode)
    .maybeSingle();
  if (memberError) throw memberError;
  if (!member) return { found: false, stateCode };

  const { data: memberships, error: membershipError } = await supabase
    .from('memberships')
    .select('id, status, joined_on, service_end_date, left_on, cleared_at, monthly_dues_exempt')
    .eq('member_id', member.id)
    .eq('cds_group_id', groupId)
    .order('joined_on', { ascending: false })
    .limit(1);
  if (membershipError) throw membershipError;

  const membership = memberships?.[0];
  if (!membership) return { found: false, stateCode, inGroup: false };

  const { data: assignments, error: assignmentError } = await supabase
    .from('leadership_assignments')
    .select('position, starts_on, ends_on, monthly_dues_exempt')
    .eq('membership_id', membership.id)
    .eq('cds_group_id', groupId)
    .order('starts_on', { ascending: false });
  if (assignmentError) throw assignmentError;

  return {
    found: true,
    member: {
      stateCode: member.state_code,
      fullName: member.full_name,
      phoneNumber: member.phone_number,
      callUpNumber: member.call_up_number,
    },
    membership: {
      status: membership.status,
      joinedOn: membership.joined_on,
      serviceEndDate: membership.service_end_date,
      leftOn: membership.left_on,
      clearedAt: membership.cleared_at,
      monthlyDuesExempt: membership.monthly_dues_exempt,
    },
    leadershipAssignments: (assignments || []).map((a) => ({
      position: a.position,
      startsOn: a.starts_on,
      endsOn: a.ends_on,
      monthlyDuesExempt: a.monthly_dues_exempt,
    })),
  };
}

async function getMemberFinancialSummaryTool({ groupId, args }) {
  const stateCode = normalizeStateCode(args.stateCode);
  if (!stateCode) return { error: 'stateCode is required.' };

  let summary;
  try {
    summary = await getMemberFinancialSummary({ groupId, stateCode });
  } catch (error) {
    return { found: false, stateCode, error: error.message };
  }

  const outstandingKobo = summary.obligations.reduce((sum, o) => {
    const outstanding = toKobo(o.outstandingBalance ?? 0);
    return outstanding > 0n ? sum + outstanding : sum;
  }, 0n);

  return {
    found: true,
    member: summary.member,
    totalOutstanding: fromKobo(outstandingKobo),
    obligations: summary.obligations.map((o) => ({
      dueName: o.dueName,
      dueType: o.dueType,
      billingPeriod: o.billingPeriod,
      amountDue: o.amountDue,
      amountPaid: o.amountPaid,
      amountWaived: o.amountWaived,
      outstandingBalance: o.outstandingBalance,
      status: o.status,
    })),
    recentPayments: (summary.payments || []).slice(0, 10).map((p) => ({
      amountReceived: p.amountReceived,
      paymentMethod: p.paymentMethod,
      reference: p.reference,
      receivedAt: p.receivedAt,
      unappliedCredit: p.unappliedCredit,
    })),
  };
}

async function listRecentPaymentsTool({ groupId, args }) {
  const limit = clampLimit(args.limit, 20, 50);
  const stateCode = normalizeStateCode(args.stateCode);
  const month = typeof args.month === 'string' ? args.month.trim() : '';

  if (month && !MONTH_REGEX.test(month)) {
    return { error: `Invalid month "${month}". Expected YYYY-MM.` };
  }

  let query = supabase
    .from('payments')
    .select(
      'amount_received, payment_method, reference, received_at, memberships!inner(cds_group_id, members!inner(state_code, full_name))'
    )
    .eq('memberships.cds_group_id', groupId)
    .order('received_at', { ascending: false })
    .limit(limit);

  if (stateCode) {
    query = query.eq('memberships.members.state_code', stateCode);
  }

  if (month) {
    const [yearStr, monthStr] = month.split('-');
    const nextYear = Number(monthStr) === 12 ? Number(yearStr) + 1 : Number(yearStr);
    const nextMonth = Number(monthStr) === 12 ? 1 : Number(monthStr) + 1;
    query = query
      .gte('received_at', `${month}-01T00:00:00.000Z`)
      .lt('received_at', `${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00.000Z`);
  }

  const { data, error } = await query;
  if (error) throw error;

  return {
    payments: (data || []).map((p) => ({
      stateCode: p.memberships.members.state_code,
      fullName: p.memberships.members.full_name,
      amountReceived: fromKobo(toKobo(p.amount_received ?? 0)),
      paymentMethod: p.payment_method,
      reference: p.reference,
      receivedAt: p.received_at,
    })),
  };
}

async function getMonthlyDuesSummaryTool({ groupId, args }) {
  const month =
    typeof args.month === 'string' && MONTH_REGEX.test(args.month.trim())
      ? args.month.trim()
      : new Date().toISOString().slice(0, 7);

  const analytics = await getMonthlyDuesAnalytics({ groupId, month, page: 1, limit: 1 });

  return {
    period: analytics.period,
    financials: analytics.financials,
    compliance: analytics.compliance,
    totalMembers: analytics.pagination.totalMembers,
  };
}

async function getMonthlyDuesMembersTool({ groupId, args }) {
  const month =
    typeof args.month === 'string' && MONTH_REGEX.test(args.month.trim())
      ? args.month.trim()
      : new Date().toISOString().slice(0, 7);
  const validStatuses = ['paid', 'partially_paid', 'unpaid', 'waived'];
  const status = validStatuses.includes(args.status) ? args.status : undefined;
  const limit = clampLimit(args.limit, 20, 50);
  const page = clampPage(args.page);

  const analytics = await getMonthlyDuesAnalytics({ groupId, month, status, page, limit });

  return {
    period: analytics.period,
    statusFilter: status || 'all',
    totalMembers: analytics.pagination.totalMembers,
    page: analytics.pagination.currentPage,
    totalPages: analytics.pagination.totalPages,
    members: analytics.members,
  };
}

async function listCustomDuesTool({ groupId }) {
  const dues = await getCustomDuesSummary(groupId);
  return {
    customDues: dues.map((d) => ({
      name: d.dueName,
      description: d.description,
      configuredAmount: d.configuredAmount,
      dueDate: d.dueDate,
      assignedMembers: d.assignedMembers,
      totalAmountDue: d.totalAmountDue,
      totalAmountPaid: d.totalAmountPaid,
      totalAmountWaived: d.totalAmountWaived,
      totalOutstanding: d.totalOutstanding,
    })),
  };
}

async function getClearanceListTool({ groupId, args }) {
  const filter = ['all', 'upcoming', 'passed_out', 'cleared', 'not_cleared'].includes(args.filter)
    ? args.filter
    : 'all';

  const { members, summary } = await getClearanceMembers({ groupId, filter });

  return {
    summary,
    members: (members || []).slice(0, 20).map((m) => ({
      stateCode: m.stateCode,
      fullName: m.fullName,
      status: m.status,
      serviceEndDate: m.serviceEndDate,
      passingOutStage: m.passingOutStage,
      isCleared: m.isCleared,
      outstandingBalance: m.outstandingBalance,
    })),
  };
}

const TOOL_HANDLERS = {
  list_members: listMembersTool,
  get_member_details: getMemberDetailsTool,
  get_member_financial_summary: getMemberFinancialSummaryTool,
  list_recent_payments: listRecentPaymentsTool,
  get_monthly_dues_summary: getMonthlyDuesSummaryTool,
  get_monthly_dues_members: getMonthlyDuesMembersTool,
  list_custom_dues: listCustomDuesTool,
  get_clearance_list: getClearanceListTool,
};

export async function executeAiChatTool({ groupId, name, args = {} }) {
  const handler = TOOL_HANDLERS[name];
  if (!handler) {
    return { error: `Unknown tool "${name}".` };
  }
  try {
    return await handler({ groupId, args: args || {} });
  } catch (error) {
    console.error(`AI chat tool ${name} failed:`, error.message);
    return { error: error.message };
  }
}

// Gemini function declarations. Types use the Gemini/OpenAPI subset
// (OBJECT/STRING/INTEGER/BOOLEAN). groupId is never a parameter — it is
// bound server-side from the authenticated route.
export const AI_CHAT_TOOL_DECLARATIONS = [
  {
    name: 'list_members',
    description:
      'List members of this CDS group with optional filters. Use for questions like "who has not paid", "list passed-out members", "who is cleared".',
    parameters: {
      type: 'OBJECT',
      properties: {
        status: {
          type: 'STRING',
          description: 'One of: active, completed, inactive, relocated, withdrawn.',
        },
        search: { type: 'STRING', description: 'Search by state code or name fragment.' },
        batch: {
          type: 'STRING',
          description:
            'NYSC batch filter: A1, A2, B1, B2, C1 or C2, or UNASSIGNED for members whose batch stream is not yet recorded.',
        },
        cleared: { type: 'BOOLEAN', description: 'If true, only cleared members; if false, only not-cleared.' },
        passedOut: {
          type: 'BOOLEAN',
          description: 'If true, only members who have passed out; if false, only those who have not.',
        },
        limit: { type: 'INTEGER', description: 'Max rows to return (default 20, max 50).' },
        page: { type: 'INTEGER', description: 'Page number (default 1).' },
      },
    },
  },
  {
    name: 'get_member_details',
    description:
      'Get full details for one member by state code: contact info, membership status/dates, clearance, and leadership history.',
    parameters: {
      type: 'OBJECT',
      properties: {
        stateCode: { type: 'STRING', description: 'The member state code, e.g. AB/26A/4223.' },
      },
      required: ['stateCode'],
    },
  },
  {
    name: 'get_member_financial_summary',
    description:
      'Get one member\'s dues obligations (amounts due/paid/waived/outstanding per due) and recent payments by state code.',
    parameters: {
      type: 'OBJECT',
      properties: {
        stateCode: { type: 'STRING', description: 'The member state code, e.g. AB/26A/4223.' },
      },
      required: ['stateCode'],
    },
  },
  {
    name: 'list_recent_payments',
    description:
      'List recent payments in this group, optionally filtered by member state code and/or month (YYYY-MM).',
    parameters: {
      type: 'OBJECT',
      properties: {
        stateCode: { type: 'STRING', description: 'Optional member state code filter.' },
        month: { type: 'STRING', description: 'Optional month filter in YYYY-MM format.' },
        limit: { type: 'INTEGER', description: 'Max payments to return (default 20, max 50).' },
      },
    },
  },
  {
    name: 'get_monthly_dues_summary',
    description:
      'Get monthly dues totals for a month: expected, collected, waived, outstanding, collection rate, and compliance counts.',
    parameters: {
      type: 'OBJECT',
      properties: {
        month: { type: 'STRING', description: 'Month in YYYY-MM format. Defaults to current month.' },
      },
    },
  },
  {
    name: 'get_monthly_dues_members',
    description:
      'List members with their monthly-dues breakdown for a month (amount due/paid/outstanding and obligation status). Use for "who has not paid December", "who partially paid".',
    parameters: {
      type: 'OBJECT',
      properties: {
        month: { type: 'STRING', description: 'Month in YYYY-MM format. Defaults to current month.' },
        status: {
          type: 'STRING',
          description: 'Optional obligation status filter: paid, partially_paid, unpaid, waived.',
        },
        limit: { type: 'INTEGER', description: 'Max rows to return (default 20, max 50).' },
        page: { type: 'INTEGER', description: 'Page number (default 1).' },
      },
    },
  },
  {
    name: 'list_custom_dues',
    description:
      'List all custom dues (e.g. excursion levy, project dues) with amounts due/paid/waived/outstanding per due.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_clearance_list',
    description:
      'Get the passing-out and clearance list: members about to pass out or already passed out, with clearance status and outstanding balances.',
    parameters: {
      type: 'OBJECT',
      properties: {
        filter: {
          type: 'STRING',
          description: 'One of: all, upcoming, passed_out, cleared, not_cleared.',
        },
      },
    },
  },
];
