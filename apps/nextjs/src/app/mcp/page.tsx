import type { Metadata } from 'next';
import '@/components/marketing/siteFonts';
import McpPage from '@/components/agents/McpPage';
import { prospectingLive } from '@/lib/prospectAccess';

const title = 'MCP Server for Local SEO: Claude & ChatGPT on Real 5G Phone Data | Stakeout Search';
const description = 'Connect Claude, ChatGPT, Cursor or your own agent to Stakeout Search: live 5G phone rank scans, Search Console, Analytics and Google Business Profile edits, with posts to Google, Facebook and LinkedIn. Every tool and playbook, and the limits an agent works inside.';

export const metadata: Metadata = { title, description, openGraph: { title, description, type: 'article' } };

/** The MCP page: how to connect an AI app, every tool, the playbooks, and what an agent can never do. */
export const revalidate = 300;
export default async function Mcp() {
  // POCKET_TEST=off takes the $1 test down, and its buttons here with it.
  return <McpPage pocket={process.env.POCKET_TEST !== 'off'} prospecting={await prospectingLive().catch(() => false)} />;
}
