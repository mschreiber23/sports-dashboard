export function readAuthCallback(href) {
  const url = new URL(href, 'https://shribely.com');
  const hash = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : '');
  const query = url.searchParams;
  const pick = (key) => hash.get(key) || query.get(key) || '';
  return {
    accessToken: pick('access_token'),
    refreshToken: pick('refresh_token'),
    tokenHash: query.get('token_hash') || '',
    type: pick('type'),
    code: query.get('code') || '',
    error: pick('error_description') || pick('error'),
  };
}

export function hasAuthCallback(callback) {
  return Boolean(callback?.accessToken || callback?.tokenHash || callback?.code || callback?.error);
}

export function siteRedirectUrl() {
  if (typeof window === 'undefined') return 'https://shribely.com/';
  return `${window.location.origin}/`;
}
