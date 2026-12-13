const BRAND_TEAL = '#0f766e';
const BRAND_TEAL_DARK = '#115e59';

function escapeHtml(value) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char]
  );
}

function renderDetails(details) {
  const rows = (details || []).filter((item) => item && item.value);
  if (!rows.length) return '';

  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;">
    ${rows
      .map((item, index) => {
        const border = index < rows.length - 1 ? 'border-bottom:1px solid #e2e8f0;' : '';
        return `<tr>
      <td style="padding:9px 16px;width:42%;font-size:12px;line-height:1.5;color:#64748b;${border}">${escapeHtml(
        item.label
      )}</td>
      <td style="padding:9px 16px;font-size:13px;font-weight:600;line-height:1.5;color:#0f172a;${border}">${escapeHtml(
        item.value
      )}</td>
    </tr>`;
      })
      .join('')}
  </table>`;
}

function renderLayout({
  preheader,
  heading,
  introHtml,
  details,
  beforeActionHtml = '',
  actionLabel,
  actionLink,
  outroHtml,
}) {
  const safePreheader = escapeHtml(preheader);
  const safeHeading = escapeHtml(heading);
  const safeActionLabel = escapeHtml(actionLabel);
  const safeLink = escapeHtml(actionLink);
  const detailsHtml = renderDetails(details);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${safeHeading}</title>
  </head>
  <body style="margin:0;padding:0;background:#f1f5f9;color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safePreheader}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:${BRAND_TEAL};padding:22px 32px;">
                <span style="font-size:17px;font-weight:700;letter-spacing:-0.01em;color:#ffffff;">CDS Management System</span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;">
                <h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#0f172a;">${safeHeading}</h1>
                <div style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#334155;">${introHtml}</div>
                ${detailsHtml}
                ${beforeActionHtml ? `<div style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#334155;">${beforeActionHtml}</div>` : ''}
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="border-radius:10px;background:${BRAND_TEAL_DARK};">
                      <a href="${safeLink}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 24px;border-radius:10px;background:${BRAND_TEAL};font-size:14px;font-weight:600;line-height:1;color:#ffffff;text-decoration:none;">${safeActionLabel}</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:24px 0 0;font-size:12px;line-height:1.65;color:#64748b;">
                  If the button does not work, copy and paste this link into your browser:<br />
                  <a href="${safeLink}" target="_blank" rel="noopener" style="color:${BRAND_TEAL_DARK};word-break:break-all;">${safeLink}</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;background:#f8fafc;border-top:1px solid #e2e8f0;">
                <div style="font-size:12px;line-height:1.65;color:#64748b;">${outroHtml}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function greetingName(recipientName) {
  const name = String(recipientName || '').trim();
  return name || null;
}

function formatLocalGovernment(lgaName) {
  const value = String(lgaName || '').trim();
  if (!value) return null;
  return /(local government area|lga)$/i.test(value) ? value : `${value} Local Government Area`;
}

function formatState(stateName) {
  const value = String(stateName || '').trim();
  if (!value) return null;
  return /state$/i.test(value) ? value : `${value} State`;
}

export function buildInviteEmail({ recipientName, actionLink, groupName, lgaName, stateName }) {
  const name = greetingName(recipientName);
  const safeName = name ? escapeHtml(name) : 'there';

  const group = String(groupName || '').trim() || null;
  // In prose, read "for Digital Literacy" rather than "for Digital Literacy CDS".
  const groupInSentence = group ? group.replace(/\s+CDS$/i, '').trim() || group : null;
  const rawLga = String(lgaName || '').trim() || null;
  const rawState = String(stateName || '').trim() || null;
  const lga = formatLocalGovernment(rawLga);
  const state = formatState(rawState);

  const safeGroupInSentence = groupInSentence ? escapeHtml(groupInSentence) : null;
  const safeLga = lga ? escapeHtml(lga) : null;
  const safeState = state ? escapeHtml(state) : null;

  const htmlLocation = [safeLga, safeState].filter(Boolean).join(', ');
  const textLocation = [lga, state].filter(Boolean).join(', ');

  const invitationSentence = safeGroupInSentence
    ? `Your CDS Leadership has invited you to the CDS Management System for <strong>${safeGroupInSentence}</strong>${
        htmlLocation ? ` in ${htmlLocation}` : ''
      }.`
    : 'Your CDS Leadership has invited you to the CDS Management System.';

  const invitationText = groupInSentence
    ? `Your CDS Leadership has invited you to the CDS Management System for ${groupInSentence}${
        textLocation ? ` in ${textLocation}` : ''
      }.`
    : 'Your CDS Leadership has invited you to the CDS Management System.';

  const details = [
    { label: 'CDS Group', value: group },
    { label: 'Local Government', value: rawLga },
    { label: 'State', value: rawState },
  ];

  const textLines = [`Hi ${name || 'there'},`, '', invitationText, ''];

  if (group || rawLga || rawState) {
    if (group) textLines.push(`CDS Group: ${group}`);
    if (rawLga) textLines.push(`Local Government: ${rawLga}`);
    if (rawState) textLines.push(`State: ${rawState}`);
    textLines.push('');
  }

  textLines.push(
    'Click the button below to set your password and activate your account.',
    '',
    actionLink,
    '',
    'This link can only be used once and expires shortly. If you were not expecting this invitation, you can safely ignore this email.'
  );

  return {
    subject: group
      ? `You have been invited to join ${group}`
      : 'You have been invited to the CDS Management System',
    html: renderLayout({
      preheader: group
        ? `Set your password to join ${group}.`
        : 'Set your password to activate your CDS Management System account.',
      heading: 'You have been invited',
      introHtml: `Hi ${safeName},<br /><br />${invitationSentence}`,
      details,
      beforeActionHtml: 'Click the button below to set your password and activate your account.',
      actionLabel: 'Set my password',
      actionLink,
      outroHtml:
        'This link can only be used once and expires shortly. If you were not expecting this invitation, you can safely ignore this email.',
    }),
    text: textLines.join('\n'),
  };
}

export function buildPasswordResetEmail({ recipientName, actionLink }) {
  const name = greetingName(recipientName);
  const safeName = name ? escapeHtml(name) : 'there';

  return {
    subject: 'Reset your CDS Management System password',
    html: renderLayout({
      preheader: 'Use this secure link to choose a new password for your account.',
      heading: 'Reset your password',
      introHtml: `Hi ${safeName},<br /><br />We received a request to reset the password for your CDS Management System account. Click the button below to choose a new password.`,
      actionLabel: 'Reset my password',
      actionLink,
      outroHtml:
        'This link can only be used once and expires shortly. If you did not request a password reset, you can safely ignore this email — your password will not change.',
    }),
    text: [
      `Hi ${name || 'there'},`,
      '',
      'We received a request to reset the password for your CDS Management System account. Open the link below to choose a new password:',
      '',
      actionLink,
      '',
      'This link can only be used once and expires shortly. If you did not request a password reset, you can safely ignore this email — your password will not change.',
    ].join('\n'),
  };
}
