export type TemplateInfo = { id: string; name: string; version: string | null };

export type AppleCaptureHealth = {
  ready: boolean;
  reason: string | null;
  captureMode: string;
};

export function AppleTemplateStatus({ template, capture }: {
  template?: TemplateInfo | null;
  capture?: AppleCaptureHealth | null;
}) {
  const mode = capture?.captureMode;
  const method = mode === 'rpa' ? 'DuoPlus RPA'
    : mode === 'adb_focus' ? 'Built-in Firefox Focus'
    : mode === 'adb_chrome' ? 'Built-in Chrome'
    : mode === 'unsupported' ? 'Unsupported configuration' : 'Awaiting worker status';

  return (
    <>
      {template ? <>
        <a href={`https://my.duoplus.net/task-flow?id=${encodeURIComponent(template.id)}`}
          target="_blank" rel="noreferrer" className="text-sky-300 underline"
          aria-label={`Open Apple Maps template ${template.id} in DuoPlus`}>{template.id}</a>
        {template.name && ` · ${template.name}`}
        {` · ${template.version ? 'version ' + template.version : 'version unavailable'}`}
      </> : 'DuoPlus template details unavailable'}
      <span className="block text-xs text-slate-400">Capture mode · {method}</span>
      {capture?.ready === false && <span className="block text-xs text-amber-300">{capture.reason || 'Apple Maps capture needs attention.'}</span>}
    </>
  );
}
