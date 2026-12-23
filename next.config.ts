import type { NextConfig } from 'next';
import { hubOrigin } from './src/lib/hub-origin';

const config: NextConfig = {
  serverExternalPackages: ['pdfmake'],
  poweredByHeader: false,
  // These are PUBLIC client settings, protected by grants and RLS. They let
  // the first preview run after Git import. Environment variables override
  // them for other environments. Never put a privileged key in this object.
  env: {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://kxhawonmgcsqkdthakci.supabase.co',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_A-JKZC5J7Jw7bh1cFuQkDA_RpRePzAv'
  },
  async redirects() {
    return [{ source: '/painel/usuarios', destination: 'https://cc-one-hub.vercel.app/suporte/?aba=gerenciar-acessos&sistema=sterya', permanent: false }];
  },
  async headers() {
    const frameAncestors = { key: 'Content-Security-Policy', value: `frame-ancestors ${hubOrigin()}` };
    const hideHandoffUrl = { key: 'Referrer-Policy', value: 'no-referrer' };
    return [
      { source: '/(.*)', headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ] },
      { source: '/((?!(?:painel(?:/|$)|beta/suporte/?$|etiquetas/[^/]+/?$|hub/(?:start|callback|indisponivel)/?$)).*)',
        headers: [{ key: 'X-Frame-Options', value: 'DENY' }] },
      { source: '/beta/suporte', headers: [frameAncestors, { key: 'Cache-Control', value: 'private, no-store' }] },
      { source: '/painel/:path*', headers: [frameAncestors] },
      { source: '/etiquetas/:id', headers: [frameAncestors] },
      { source: '/hub/start', headers: [hideHandoffUrl] },
      { source: '/hub/callback', headers: [frameAncestors, hideHandoffUrl] },
      { source: '/hub/indisponivel', headers: [frameAncestors] },
    ];
  }
};
export default config;
