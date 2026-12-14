import { formatMonthLabel, formatNaira } from './format.js';

function csvEscape(value) {
  const str = String(value ?? '');
  return /[",\n\r]/.test(str) ? `"${str.replaceAll('"', '""')}"` : str;
}

function parseToKobo(value) {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? '0').trim());
  if (!match) return 0n;
  const kobo = BigInt(match[2]) * 100n + BigInt((match[3] || '').padEnd(2, '0'));
  return match[1] === '-' ? -kobo : kobo;
}

function fromKobo(kobo) {
  const sign = kobo < 0n ? '-' : '';
  const abs = kobo < 0n ? -kobo : kobo;
  return `${sign}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

function sumOutstanding(members) {
  return members.reduce((sum, m) => sum + parseToKobo(m.outstandingBalance), 0n);
}

export function buildDefaultersCsv(members = []) {
  const rows = [['State Code', 'Full Name', 'Amount Owed', 'Status', 'Breakdown']];
  for (const member of members) {
    const breakdown = (member.obligations || [])
      .map((o) => `${o.dueName}: ${o.outstandingBalance}`)
      .join('; ');
    rows.push([
      member.stateCode || '',
      member.fullName || '',
      member.outstandingBalance || '0.00',
      member.status || '',
      breakdown,
    ]);
  }
  return rows.map((row) => row.map(csvEscape).join(',')).join('\n') + '\n';
}

export function buildDefaultersWhatsAppMessage(members = [], month) {
  const monthLabel = formatMonthLabel(month, 'long');

  if (!members.length) {
    return `*Defaulters — ${monthLabel}*\n\nNo defaulters for this month.`;
  }

  const lines = [
    `*Defaulters — ${monthLabel}* (${members.length} member${members.length === 1 ? '' : 's'})`,
  ];
  members.forEach((member, idx) => {
    let line = `${idx + 1}. ${member.fullName || '—'} (${member.stateCode || '—'}) — ${formatNaira(member.outstandingBalance)}`;
    const obligations = member.obligations || [];
    const showBreakdown =
      obligations.length > 1 ||
      (obligations.length === 1 && obligations[0].dueType && obligations[0].dueType !== 'monthly');
    if (showBreakdown) {
      const breakdown = obligations
        .map((o) => `${o.dueName} ${formatNaira(o.outstandingBalance)}`)
        .join('; ');
      line += ` (${breakdown})`;
    }
    lines.push(line);
  });
  lines.push(`Total outstanding: ${formatNaira(fromKobo(sumOutstanding(members)))}`);

  return lines.join('\n');
}

export function downloadDefaultersCsv(members, month) {
  const blob = new Blob([buildDefaultersCsv(members)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `defaulters-${month}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
