export function normalizePhone(phone: string): string {
  return phone.replace(/[\s\-().]/g, '').toLowerCase();
}

export function normalizeUsername(username: string): string {
  const trimmed = username.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

export function getInitials(name: string): string {
  const initials = name
    .trim()
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return initials || 'RB';
}
