import { hubOnly } from '@/lib/hub-entry';
import { redirect } from 'next/navigation';
import { hubUrl } from '@/lib/hub-protocol';
import { AuthShell } from '@/components/auth-shell';
import { CodeForm } from '@/components/auth-forms';
export const metadata = { title: 'Recuperar acesso' };
export default async function Recover() { if (await hubOnly()) redirect(hubUrl('/acesso/').href); return <AuthShell><CodeForm kind="reset" /></AuthShell>; }
