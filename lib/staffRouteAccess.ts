/** Customer intake/status links remain public; operational screens require staff. */
export function isProtectedStaffPath(path: string, publicMode = false) {
  if (path === '/') return !publicMode;
  if (path === '/intake') return true;
  return ['/admin', '/search', '/scan', '/board', '/butcher', '/reports', '/overnight/review', '/staff/account', '/staff/team', '/staff/label-printing', '/faq']
    .some(prefix => path === prefix || path.startsWith(prefix + '/'));
}

/** Accept only root-relative destinations, never external URLs or script schemes. */
export function safeStaffDestination(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020\u007f]/.test(value)) return '/';
  try {
    const url = new URL(value, 'https://staff.invalid');
    // Normalization can turn /folder/..//host into a protocol-relative path.
    // Reject encoded separators/control characters in paths as well.
    if (url.origin !== 'https://staff.invalid' || url.pathname.startsWith('//') || /%(?:2f|5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(url.pathname)) return '/';
    return url.pathname + url.search + url.hash;
  } catch {
    return '/';
  }
}

export function staffLoginUrl(path: string, search = '') {
  const next = safeStaffDestination(path + search);
  return '/staff/login?next=' + encodeURIComponent(next);
}
