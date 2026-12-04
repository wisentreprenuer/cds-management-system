export function toKobo(value, fieldName = 'Amount') {
  const amount = String(value).trim();

  if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) {
    throw new Error(`${fieldName} must be valid, with up to 2 decimal places.`);
  }

  const [naira, kobo = ''] = amount.split('.');

  return BigInt(naira) * 100n + BigInt(kobo.padEnd(2, '0'));
}

export function fromKobo(kobo) {
  const naira = kobo / 100n;
  const remainingKobo = String(kobo % 100n).padStart(2, '0');

  return `${naira}.${remainingKobo}`;
}
