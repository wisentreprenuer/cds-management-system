export function normalizeFullName(name) {
  if (typeof name !== 'string') return '';
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(?:^|[\s'-])\p{L}/gu, (ch) => ch.toUpperCase());
}

export function normalizeCallUpNumber(callUpNumber) {
  if (typeof callUpNumber !== 'string') return '';
  return callUpNumber.trim().toUpperCase();
}
