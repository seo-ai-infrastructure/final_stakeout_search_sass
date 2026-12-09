import { createHash } from 'node:crypto';
import { SAFE_ID, exactPrompts, CONVERSATION_VERSION, FINAL_XML_VERSION, type ConversationVersion } from '@stakeout/core/conversationCapture';
import { adbShellOnce, shell, push } from './deviceShell';
import type { LeasedDevice } from './duoplus';

// Per-attempt installation, not a shared mutable script. No shell interpolation of prompts.
export const CONVERSATION_DISPATCH = `#!/system/bin/sh
P="$1"; action="$2"; t="$3"; phase="$4"
V="$5"
case "$P" in ''|*[!A-Za-z0-9_-]*) exit 1;; esac
[ "$(printf %s "$P" | wc -c)" -le 96 ] || exit 1
B="/sdcard/stakeout/$P"_conversation
S="/data/local/tmp/stakeout-conversation/$P"
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
mono() { cut -d' ' -f1 /proc/uptime 2>/dev/null || printf unknown; }
if [ "$action" = init ]; then
  case "$V" in ${CONVERSATION_VERSION}|${FINAL_XML_VERSION}) ;; *) exit 1;; esac
  [ ! -e "$B/current.txt" ] || exit 1
  mkdir -p "$B" || exit 1
  D="$B/run_$(date +%s)_$$"
  mkdir "$D" || exit 1
  printf 'timestamp_utc\\tuptime_seconds\\tturn\\tphase\\tevent\\n' > "$D/events.tsv" || exit 1
  printf 'screenshot_utc\\tscreenshot_uptime\\txml_utc\\txml_uptime\\tturn\\tphase\\tstem\\tpng\\txml\\n' > "$D/captures.tsv" || exit 1
  printf 'schema=stakeout.conversation.raw.v2\\npin_id=%s\\nsurface=GOOGLE_APP\\nprepared_utc=%s\\nvideo_mode=worker\\ntemplate_version=%s\\n' "$P" "$(now)" "$V" > "$D/session.meta" || exit 1
  { wm size; wm density; getprop ro.build.version.release; dumpsys package com.google.android.googlequicksearchbox | grep -m 1 'versionName='; } > "$D/device.meta" 2>/dev/null
  printf '%s\\n' "$D" > "$B/current.txt.tmp" && mv "$B/current.txt.tmp" "$B/current.txt" || exit 1
  echo REPORT_INIT_OK; exit 0
fi
D=$(cat "$B/current.txt" 2>/dev/null)
case "$D" in "$B"/run_*) ;; *) echo REPORT_NO_ATTEMPT_DIRECTORY; exit 1;; esac
[ -d "$D" ] || exit 1
log() { printf '%s\\t%s\\t%s\\t%s\\t%s\\n' "$(now)" "$(mono)" "$t" "$phase" "$1" >> "$D/events.tsv"; }
mark() { printf '%s\\t%s\\n' "$(now)" "$2" > "$D/$1.tmp" && mv "$D/$1.tmp" "$D/$1"; }
beat() { date +%s > "$D/heartbeat.tmp" && mv "$D/heartbeat.tmp" "$D/heartbeat"; }
publish() {
  f="$1"; [ -s "$D/$f" ] || return 1
  bytes=$(wc -c < "$D/$f" | tr -d '[:space:]')
  hash=$(sha256sum "$D/$f" | cut -d' ' -f1)
  [ "$(printf %s "$hash" | wc -c)" -eq 64 ] || return 1
  printf '%s\\t%s\\t%s\\t%s\\n' "$(now)" "$hash" "$bytes" "$f" > "$D/$f.ready.tmp" && mv "$D/$f.ready.tmp" "$D/$f.ready"
}
modern=0
if grep -qx 'template_version=${FINAL_XML_VERSION}' "$D/session.meta"; then
  modern=1
  case "$action" in check|start|stop|submitted|prompt|observed|finish_xml|final_dump|recover_xml) ;; *) exit 1;; esac
fi
case "$action" in
  recover_xml)
    [ "$modern" = 1 ] || exit 1
    [ ! -e "$D/conversation.done" ] && [ -s "$D/t01.submitted" ] || exit 0
    action=finish_xml; t=session; phase=partial;;
  check) [ -f "$D/observer_armed" ] && [ -s "$D/session.meta" ] || exit 1; echo REPORT_INIT_OK; exit 0;;
  start) t=t01; phase=initial_keyword_submitted
    if [ -e "$D/t01.submitted" ]; then
      [ "$modern" = 1 ] && [ ! -e "$D/conversation.done" ] || exit 1
    else mark t01.submitted "$phase" || exit 1; fi
    beat && touch "/sdcard/stakeout/$P.rec" || exit 1
    log SUBMITTED; sh "$0" "$P" prompt t01 || exit 1; echo REPORT_T1_SUBMITTED; exit 0;;
  stop) touch "$D/stop_recording"; exit $?;;
esac
case "$action" in finish|finish_xml|final_dump) [ "$t" = session ] || exit 1;; *) case "$t" in t01|t02|t03|t04) ;; *) exit 1;; esac;; esac
case "$phase" in *[!a-z0-9_]*) exit 1;; esac
beat
case "$action" in
  submitted)
    if [ "$modern" = 1 ]; then
      [ "$phase" = followup_submitted ] && [ ! -e "$D/conversation.done" ] || exit 1
      case "$t" in t02) prev=t01;; t03) prev=t02;; t04) prev=t03;; *) exit 1;; esac
      [ -s "$D/$prev.submitted" ] && [ -f "$D/$prev.prompt.txt.ready" ] || exit 1
      [ -s "$D/$t.submitted" ] || mark "$t.submitted" "$phase" || exit 1
    else mark "$t.submitted" "$phase" || exit 1; fi
    log SUBMITTED; sh "$0" "$P" prompt "$t" || exit 1;;
  prompt) [ -f "$D/$t.submitted" ] || exit 1
    if [ ! -e "$D/$t.prompt.txt.ready" ]; then
      cp "$S/$t.prompt.txt" "$D/$t.prompt.txt.tmp" && mv "$D/$t.prompt.txt.tmp" "$D/$t.prompt.txt" && publish "$t.prompt.txt" || exit 1
    fi; log PROMPT_CONFIG_SAVED;;
  xml|final_dump)
    # A single bounded dump at the turn boundary, following the Chrome retry pattern.
    if [ "$action" = final_dump ]; then
      [ "$t" = session ] && grep -qx 'template_version=${FINAL_XML_VERSION}' "$D/session.meta" || exit 1
      stem=conversation_final
    else
      stem="$t"_0001_"$phase"
    fi
    F="$D/$stem"
    if [ -f "$F.xml.ready" ]; then exit 0; fi
    stamp=$(now); smono=$(mono); xml=FAILED; dump_timeout=7s
    if [ "$action" = final_dump ] && [ "$phase" = partial ]; then dump_timeout=5s; fi
    for i in 1 2 3; do
      rm -f "$F.xml.tmp"
      if command -v timeout >/dev/null 2>&1; then timeout "$dump_timeout" uiautomator dump "$F.xml.tmp" >/dev/null 2>&1
      elif command -v toybox >/dev/null 2>&1; then toybox timeout "$dump_timeout" uiautomator dump "$F.xml.tmp" >/dev/null 2>&1
      else break; fi
      if [ -s "$F.xml.tmp" ] && grep -q '<hierarchy' "$F.xml.tmp" && grep -q '</hierarchy>' "$F.xml.tmp"; then
        if mv "$F.xml.tmp" "$F.xml" && publish "$stem.xml"; then xml=OK; break; fi
      fi
      [ "$i" -eq 3 ] || sleep 1
    done
    rm -f "$F.xml.tmp"
    printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$stamp" "$smono" "$(now)" "$(mono)" "$t" "$phase" "$stem" NOT_REQUESTED "$xml" >> "$D/captures.tsv"
    log "XML:$stem:$xml"
    [ "$xml" = OK ] || exit 1;;
  capture)
    [ -f "$D/$t.submitted" ] || exit 1
    sh "$0" "$P" candidate "$t" || exit 1
    sh "$0" "$P" xml "$t" "$phase" || { sh "$0" "$P" gate "$t" capture_not_confirmed; exit 1; }
    sh "$0" "$P" gate "$t" candidate_obtained || exit 1
    grep -q 'CANDIDATE_SAVED_UNVERIFIED$' "$D/$t.turn_ready" || exit 1;;
  candidate)
    incoming="$B/$t.candidate.incoming"
    if [ ! -e "$D/$t.copy_candidate.txt.ready" ] && [ -s "$incoming" ] && grep -q '[^[:space:]]' "$incoming"; then
      size=$(wc -c < "$incoming"); [ "$size" -le 4194304 ] || exit 1
      cp "$incoming" "$D/$t.copy_candidate.txt.tmp" && mv "$D/$t.copy_candidate.txt.tmp" "$D/$t.copy_candidate.txt" && publish "$t.copy_candidate.txt" || exit 1
      state=UNVERIFIED_CLIPBOARD_CANDIDATE
      for tt in t01 t02 t03 t04; do
        [ "$tt" = "$t" ] && break
        if [ -s "$D/$tt.copy_candidate.txt" ] && cmp -s "$D/$tt.copy_candidate.txt" "$D/$t.copy_candidate.txt"; then state=REPEATED_CANDIDATE_REVIEW_REQUIRED; break; fi
      done
      mark "$t.candidate_ready" "$state" || exit 1; log "$state"
      rm -f "$incoming"
    else log CANDIDATE_MISSING_OR_EMPTY; fi;;
  gate|partial)
    status=CAPTURE_NOT_CONFIRMED
    if [ "$action" = gate ] && [ "$phase" = candidate_obtained ] && [ -f "$D/$t.copy_candidate.txt.ready" ] && [ -f "$D/$t.candidate_ready" ]; then status=CANDIDATE_SAVED_UNVERIFIED; fi
    mark "$t.terminal" "$status" && mark "$t.turn_ready" "$status" || exit 1
    log "$status"
    if [ "$action" = partial ]; then sh "$0" "$P" xml "$t" missing_or_blocked || true; touch "$D/stop_recording"; touch "/sdcard/stakeout/$P.done"; mark session_terminal PARTIAL && mark conversation.done PARTIAL || exit 1; fi;;
  observed)
    grep -qx 'template_version=${FINAL_XML_VERSION}' "$D/session.meta" || exit 1
    [ "$phase" = reply_visible ] && [ ! -e "$D/conversation.done" ] && [ -s "$D/$t.submitted" ] && [ -f "$D/$t.prompt.txt.ready" ] || exit 1
    case "$t" in t01) next=t02;; t02) next=t03;; t03) next=t04;; t04) next=none;; esac
    [ ! -e "$D/$next.submitted" ] || exit 1
    if [ ! -e "$D/$t.observed" ]; then mark "$t.observed" REPLY_VISIBLE && log REPLY_VISIBLE || exit 1; fi;;
  finish_xml)
    grep -qx 'template_version=${FINAL_XML_VERSION}' "$D/session.meta" || exit 1
    case "$phase" in all_turns_reached|partial) ;; *) exit 1;; esac
    [ ! -e "$D/conversation.done" ] || exit 0
    status=PARTIAL
    if sh "$0" "$P" final_dump session "$phase" && [ "$phase" = all_turns_reached ]; then
      status=FINAL_XML_SAVED
      for tt in t01 t02 t03 t04; do
        [ -s "$D/$tt.submitted" ] && [ -f "$D/$tt.prompt.txt.ready" ] || status=PARTIAL
      done
    fi
    touch "$D/stop_recording" && touch "/sdcard/stakeout/$P.done" && log "$status" &&
      mark session_terminal "$status" && mark conversation.done "$status" || exit 1;;
  finish)
    status=PARTIAL
    if [ "$phase" = all_turns_reached ]; then
      status=ALL_CANDIDATES_SAVED_UNVERIFIED
      for tt in t01 t02 t03 t04; do
        [ -f "$D/$tt.turn_ready" ] && grep -q 'CANDIDATE_SAVED_UNVERIFIED$' "$D/$tt.turn_ready" && [ -f "$D/$tt.copy_candidate.txt.ready" ] || status=PARTIAL
      done
    fi
    touch "$D/stop_recording"; touch "/sdcard/stakeout/$P.done"; log "$status"; mark session_terminal "$status" && mark conversation.done "$status" || exit 1;;
  *) exit 1;;
esac
beat
exit 0
`;

// Worker starts this BEFORE the RPA. The same marker convention as Chrome triggers
// recording immediately after T1 submit. The recorder never scrolls or touches the UI.
export const CONVERSATION_RECORD = `#!/system/bin/sh
P="$1"; max="$2"
B="/sdcard/stakeout/$P"_conversation
D=$(cat "$B/current.txt" 2>/dev/null)
case "$D" in "$B"/run_*) ;; *) exit 1;; esac
now() { date -u +%Y-%m-%dT%H:%M:%SZ; }
mono() { cut -d' ' -f1 /proc/uptime 2>/dev/null || printf unknown; }
start=$(date +%s); deadline=$((start+max)); i=0; ok=0; bad=0; reason=LIMIT
terminal() { printf '%s\\t%s\\t%s\\t%s\\n' "$(now)" "$reason" "$ok" "$bad" > "$D/recording_terminal.tmp" && mv "$D/recording_terminal.tmp" "$D/recording_terminal"; }
stopwhy() { if [ -f "$D/stop_recording" ] || [ -f "/sdcard/stakeout/$P.done" ]; then reason=STOPPED; return 0; elif [ "$(date +%s)" -ge "$deadline" ]; then reason=LIMIT; return 0; fi; return 1; }
printf 'start_utc\\tstart_uptime\\tend_utc\\tend_uptime\\tfile\\tstatus\\n' > "$D/video_segments.tsv"
touch "$D/observer_armed" || exit 1
while [ ! -f "/sdcard/stakeout/$P.rec" ]; do
  if stopwhy; then terminal; exit 0; fi
  sleep 0.3
done
while [ "$i" -lt 12 ]; do
  stopwhy && break
  i=$((i+1)); stem=$(printf 'video_%03d' "$i"); at=$(now); am=$(mono)
  screenrecord --size 720x1280 --bit-rate 1200000 --time-limit 180 "$D/$stem.partial.mp4" > "$D/$stem.log" 2>&1 &
  child=$!; interrupted=0
  while kill -0 "$child" 2>/dev/null; do
    if stopwhy; then kill -INT "$child" 2>/dev/null; interrupted=1; break; fi
    sleep 1
  done
  j=0; while kill -0 "$child" 2>/dev/null && [ "$j" -lt 8 ]; do sleep 1; j=$((j+1)); done
  forced=0
  if kill -0 "$child" 2>/dev/null; then forced=1; kill -TERM "$child" 2>/dev/null; sleep 1; fi
  if kill -0 "$child" 2>/dev/null; then kill -KILL "$child" 2>/dev/null; fi
  wait "$child"; rc=$?
  state=FAILED; file="$stem.partial.mp4"
  if [ "$forced" = 0 ] && [ -s "$D/$file" ] && { [ "$rc" = 0 ] || [ "$interrupted" = 1 ]; }; then
    if mv "$D/$file" "$D/$stem.mp4"; then
      file="$stem.mp4"; bytes=$(wc -c < "$D/$file" | tr -d '[:space:]'); hash=$(sha256sum "$D/$file" | cut -d' ' -f1)
      if [ "$(printf %s "$hash" | wc -c)" -eq 64 ] && printf '%s\\t%s\\t%s\\t%s\\n' "$(now)" "$hash" "$bytes" "$file" > "$D/$file.ready.tmp" && mv "$D/$file.ready.tmp" "$D/$file.ready"; then state=FILE_PRESENT_UNVERIFIED; ok=$((ok+1)); fi
    fi
  fi
  if [ "$state" = FAILED ]; then bad=$((bad+1)); reason=RECORDER_ERROR; fi
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s:%s\\n' "$at" "$am" "$(now)" "$(mono)" "$file" "$state" "$rc" >> "$D/video_segments.tsv"
  [ "$state" != FAILED ] || break
  stopwhy && break
done
terminal
`;

const installRoot=(id:string)=>{
  if(!SAFE_ID.test(id)||!/^[a-f0-9]{24}$/.test(id))throw Error('CONVERSATION_WORKER_ATTEMPT_REQUIRED');
  return '/data/local/tmp/stakeout-conversation/'+id;
};
export async function installConversationObserver(d:LeasedDevice,id:string,input:unknown,deadline:number,version:ConversationVersion){
  const root=installRoot(id),prompts=exactPrompts(input);
  async function verifiedPush(path:string,contents:string){
    await d.assertOwned();await push(d,path,contents,'600');await d.assertOwned();
    const expected=createHash('sha256').update(contents).digest('hex');
    const found=(await shell(d,'sha256sum '+path,10000)).trim().split(/\s+/)[0];
    if(found!==expected)throw Error('CONVERSATION_HELPER_HASH_MISMATCH');
  }
  await d.assertOwned();
  // Unique attempt directories, with no shared cleanup or global process killing.
  const check=await shell(d,'[ ! -e '+root+' ] && mkdir -p '+root+' && echo OK',10000);
  if(check.trim()!=='OK')throw Error('CONVERSATION_INSTALL_DIR_EXISTS');
  try{
    await verifiedPush(root+'/dispatch.sh',CONVERSATION_DISPATCH);
    await verifiedPush(root+'/record.sh',CONVERSATION_RECORD);
    for(let i=0;i<4;i++)await verifiedPush(root+'/t0'+(i+1)+'.prompt.txt',prompts[i]);
    await d.assertOwned();
    const init=await shell(d,'sh -n '+root+'/dispatch.sh && sh -n '+root+'/record.sh && sh '+root+'/dispatch.sh '+id+' init session prepare '+version,20000);
    if(!init.split(/\r?\n/).includes('REPORT_INIT_OK'))throw Error('CONVERSATION_WORKER_INIT_FAILED');
    const max=Math.floor((deadline-Date.now())/1000);
    if(max<60)throw Error('CONVERSATION_INSUFFICIENT_TIME');
    await d.assertOwned();
    await shell(d,'nohup sh '+root+'/record.sh '+id+' '+max+' </dev/null >'+root+'/observer.log 2>&1 &',10000);
    for(let i=0;i<20;i++){
      await d.assertOwned();
      const result=await shell(d,'sh '+root+'/dispatch.sh '+id+' check 2>/dev/null || true',10000);
      if(result.trim()==='REPORT_INIT_OK')return;
      await new Promise(r=>setTimeout(r,250));
    }
    throw Error('CONVERSATION_OBSERVER_NOT_ARMED');
  }catch(e){await stopConversationObserver(d,id).catch(()=>{});throw e;}
}
export async function stopConversationObserver(d:LeasedDevice,id:string){
  const root=installRoot(id);
  await d.assertOwned();
  await shell(d,'sh '+root+'/dispatch.sh '+id+' stop 2>/dev/null || true',10000);
}

/** A provider-confirmed terminal task can skip its final RPA step if a required selector fails. */
export async function recoverConversationXml(d:LeasedDevice, attempt:string, deadline:number) {
  const root=installRoot(attempt);
  await adbShellOnce(d, 'sh '+root+'/dispatch.sh '+attempt+' recover_xml',deadline);
}

/** Called only after recorder exit, verified R2 writes and persistence of the terminal point snapshot. */
export async function cleanupConversationAttempt(d: LeasedDevice, attempt: string) {
  const root = installRoot(attempt);
  const base = '/sdcard/stakeout/' + attempt;
  await adbShellOnce(d, 'rm -rf ' + root + ' ' + base + '_conversation && rm -f ' + base + '.rec ' + base + '.done', Date.now()+10000);
}
