export * from '../../supabase/functions/_shared/cpe-hub-protocol';

const defaultHub = 'https://cc-one-hub.vercel.app';

function hubOrigin(value = process.env.HUB_ORIGIN ?? defaultHub) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.href !== url.origin + '/') throw new Error('Invalid Hub origin');
  return url.origin;
}

export function hubUrl(path: '/espaco/' | '/acesso/' | '/api/hub') {
  return new URL(path, hubOrigin());
}
