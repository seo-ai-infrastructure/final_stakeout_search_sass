/**
 * What a person should expect before they connect Google, Facebook or LinkedIn: whose name is on the
 * sign-in screen, and how far the connection reaches here.
 */
export const CONNECT_NOTE = 'Sign-in runs through our multi-network connection gateway, shown as “Social Media Linker” on the Google, Facebook and LinkedIn screens. Stakeout only works on the listings you put on a plan and the one Page you pick for each.';

export function ConnectNote({ className = '' }: { className?: string }) {
  return <p className={'text-xs leading-relaxed text-slate-500 ' + className}>{CONNECT_NOTE}</p>;
}
