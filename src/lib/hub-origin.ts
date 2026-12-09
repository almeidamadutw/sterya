const defaultHub = 'https://cc-one-hub.vercel.app';

export function hubOrigin(value = process.env.HUB_ORIGIN ?? defaultHub) {
  const url = new URL(value);
  const safeHostname = /^[a-z\d.-]+$/i.test(url.hostname) || /^\[[\da-f:]+\]$/i.test(url.hostname);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/' || !safeHostname) {
    throw new Error('Invalid Hub origin');
  }
  return url.origin;
}
