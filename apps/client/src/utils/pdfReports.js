import { formatDate, formatMonthLabel } from './format.js';

function formatPdfNaira(amount) {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return 'NGN 0.00';
  return `NGN ${num.toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function netDueNumber(amountDue, amountWaived) {
  const due = Number(amountDue ?? 0);
  const waived = Number(amountWaived ?? 0);
  return Number.isFinite(due) && Number.isFinite(waived) ? Math.max(0, due - waived) : 0;
}

function safeFilename(value) {
  return String(value || 'report')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function downloadMonthlyGroupPdf({
  groupName,
  lgaName,
  stateName,
  month,
  financials,
  compliance,
  members,
}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const monthLabel = formatMonthLabel(`${month}-01`, 'long');
  const generatedOn = new Date().toLocaleDateString('en-NG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const locationParts = [
    lgaName ? `LGA: ${lgaName}` : null,
    stateName ? `State: ${stateName}` : null,
  ].filter(Boolean);
  const defaultedCount = (compliance.unpaidMembers ?? 0) + (compliance.partiallyPaidMembers ?? 0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text('CDS Monthly Financial Report', 40, 42);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  doc.text(`${groupName}  |  Month: ${monthLabel}  |  Generated: ${generatedOn}`, 40, 59);
  if (locationParts.length > 0) {
    doc.text(locationParts.join('  |  '), 40, 74);
  }

  autoTable(doc, {
    startY: locationParts.length > 0 ? 88 : 74,
    head: [['Expected', 'Collected', 'Rate', 'Outstanding', 'Paid', 'Waived', 'Defaulted']],
    body: [
      [
        formatPdfNaira(financials.expectedAmount),
        formatPdfNaira(financials.collectedAmount),
        `${financials.collectionRate ?? 0}%`,
        formatPdfNaira(financials.outstandingAmount),
        String(compliance.fullyPaidMembers ?? 0),
        String(compliance.waivedMembers ?? 0),
        String(defaultedCount),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 118, 110], fontSize: 8.5 },
    bodyStyles: { fontSize: 9, fontStyle: 'bold' },
    margin: { left: 40, right: 40 },
  });

  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 18,
    head: [['State Code', 'Full Name', 'Amount Due', 'Paid', 'Outstanding', 'Status']],
    body: (members || []).map((m) => [
      m.stateCode || '',
      m.fullName || '—',
      formatPdfNaira(netDueNumber(m.amountDue, m.amountWaived)),
      formatPdfNaira(m.amountPaid),
      formatPdfNaira(m.outstandingBalance),
      String(m.status || '').replace(/_/g, ' ').toUpperCase(),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    margin: { left: 40, right: 40 },
  });

  doc.save(`${safeFilename(groupName)}-${month}-monthly-report.pdf`);
}

// Fetches every page of monthly analytics via the caller-supplied `fetchPage`
// (month, page) => Promise<{data}>, then downloads the combined PDF report.
export async function downloadMonthlyGroupReport({
  fetchPage,
  groupName,
  lgaName,
  stateName,
  month,
}) {
  const firstPage = await fetchPage(month, 1);
  const { financials, compliance, pagination } = firstPage.data;
  let allMembers = [...(firstPage.data.members || [])];
  for (let p = 2; p <= (pagination?.totalPages || 1); p++) {
    const nextRes = await fetchPage(month, p);
    allMembers = allMembers.concat(nextRes.data.members || []);
  }
  await downloadMonthlyGroupPdf({
    groupName,
    lgaName,
    stateName,
    month,
    financials,
    compliance,
    members: allMembers,
  });
}

export async function downloadMemberStatementPdf({
  groupName,
  lgaName,
  stateName,
  member,
  obligations,
  payments,
}) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const generatedOn = new Date().toLocaleDateString('en-NG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  const totalDue = (obligations || []).reduce(
    (sum, o) => sum + netDueNumber(o.amountDue, o.amountWaived),
    0
  );
  const totalPaid = (obligations || []).reduce((sum, o) => sum + Number(o.amountPaid || 0), 0);
  const totalOutstanding = (obligations || []).reduce(
    (sum, o) => sum + Number(o.outstandingBalance || 0),
    0
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 118, 110);
  doc.text('CDS Report', 40, 44);

  const metaLine = [
    `Status: ${String(member.membershipStatus || '').toUpperCase()}`,
    `Generated: ${generatedOn}`,
    lgaName ? `LGA: ${lgaName}` : null,
    stateName ? `State: ${stateName}` : null,
  ]
    .filter(Boolean)
    .join('  |  ');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  const memberLabel = member.fullName
    ? `${member.stateCode} (${member.fullName})`
    : member.stateCode;
  doc.text(`${groupName}  |  Member: ${memberLabel}`, 40, 60);
  doc.text(metaLine, 40, 75);

  autoTable(doc, {
    startY: 90,
    head: [['Total Due', 'Total Paid', 'Total Outstanding', 'Payments Recorded']],
    body: [
      [
        formatPdfNaira(totalDue),
        formatPdfNaira(totalPaid),
        formatPdfNaira(totalOutstanding),
        String((payments || []).length),
      ],
    ],
    theme: 'grid',
    headStyles: { fillColor: [15, 118, 110], fontSize: 8.5 },
    bodyStyles: { fontSize: 9, fontStyle: 'bold' },
    margin: { left: 40, right: 40 },
  });

  autoTable(doc, {
    startY: doc.lastAutoTable.finalY + 18,
    head: [['Due', 'Period / Date', 'Amount Due', 'Paid', 'Outstanding', 'Status']],
    body: (obligations || []).map((o) => [
      o.dueName || '',
      o.billingPeriod ? formatMonthLabel(o.billingPeriod) : formatDate(o.dueDate),
      formatPdfNaira(netDueNumber(o.amountDue, o.amountWaived)),
      formatPdfNaira(o.amountPaid),
      formatPdfNaira(o.outstandingBalance),
      String(o.status || '').replace(/_/g, ' ').toUpperCase(),
    ]),
    theme: 'striped',
    headStyles: { fillColor: [30, 41, 59], fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    margin: { left: 40, right: 40 },
  });

  if ((payments || []).length > 0) {
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 18,
      head: [['Date', 'Amount Paid', 'Method', 'Reference']],
      body: payments.map((p) => [
        formatDate(p.receivedAt),
        formatPdfNaira(p.amountReceived),
        String(p.paymentMethod || '').replace(/_/g, ' ').toUpperCase(),
        p.reference || '—',
      ]),
      theme: 'striped',
      headStyles: { fillColor: [51, 65, 85], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5 },
      margin: { left: 40, right: 40 },
    });
  }

  doc.save(`${safeFilename(groupName)}-${safeFilename(member.stateCode)}-statement.pdf`);
}
