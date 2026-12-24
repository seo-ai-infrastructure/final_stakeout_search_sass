/**
 * observe.sh (SEARCH_MODE=rpa). Args: scan pin max_secs
 * While the account's DuoPlus RPA template does the search, this only records the screen:
 * screenrecord uses no UI automation, so it can't collide with the template. When the
 * worker writes $D/stop (template finished), a read-only pass over the results list the
 * template ended on: back to the top, then a snapshot after each swipe down to the footer
 * (where Google prints "From your device"). Output matches run_pin.sh: dump_N.xml,
 * serp.xml, final.xml, meta.txt, video.mp4, status=done. When the worker also writes $D/abort
 * (the template failed or timed out), only the screen as it is now is kept, without scrolling.
 */
export const OBSERVE_SH = `#!/system/bin/sh
# observe v20
SCAN=$1; PIN=$2; MAXS=$3; RUN=$4; WAITREC=\${5:-0}; CAPTUREMODE=\${6:-rpa}; MOBILEGPS=\${7:-0}
[ -n "$MAXS" ] || MAXS=420
TS=$(date +%s)
T=/sdcard/stakeout
RT=/data/local/tmp/rt
D="$RT/$SCAN"_"$PIN"
mkdir -p "$D"; rm -f "$D"/*
S=$(wm size | tail -n1 | sed 's/.*: //'); W=$(echo "$S" | cut -dx -f1); H=$(echo "$S" | cut -dx -f2)
X=$((W/2)); SW=$((W/4*2)); SH=$((H/4*2))
{ echo "mode=$CAPTUREMODE"; echo "scan=$SCAN"; echo "pin=$PIN"; } > "$D/meta.txt"
# Android Location.et is based on SystemClock.elapsedRealtime, not necessarily
# /proc/uptime on a virtual Android phone. AlarmManager exposes that same clock.
# Retain the legacy kernel readings for old receipts and diagnostic fallback.
framework_elapsed_ms() {
  dumpsys -t 3 alarm 2>/dev/null | grep -oE 'nowELAPSED=[0-9]+' | head -n 1 | cut -d= -f2
}
record_framework_elapsed() {
  ELAPSED=$(framework_elapsed_ms)
  case "$ELAPSED" in ''|*[!0-9]*) return ;; esac
  echo "$1=$ELAPSED" >> "$D/meta.txt"
}
if [ "$CAPTUREMODE" = rpa ]; then
  echo "gps_capture_start_uptime=$(cut -d' ' -f1 /proc/uptime)" >> "$D/meta.txt"
  record_framework_elapsed gps_capture_start_elapsed_ms
fi
# Templates that mark the moment (v3.9+: "$T/$RUN.rec", right before typing the keyword)
# ordinarily fall back to recording after WAITREC. Apple RPA must never film its warm-up.
APPLE_MARKED=0
if [ "$CAPTUREMODE" = apple_rpa ] && [ -n "$RUN" ] && [ "$WAITREC" -gt 0 ]; then
  APPLE_MARKED=1
  WAITREC=$MAXS
fi
TRIG=launch
if [ "$APPLE_MARKED" = 1 ] || { [ -n "$RUN" ] && [ "$WAITREC" -gt 0 ] 2>/dev/null; }; then
  TRIG=timeout
  while [ $(( $(date +%s) - TS )) -lt "$WAITREC" ]; do
    if [ "$APPLE_MARKED" = 1 ] && { [ -f "$D/abort" ] || [ -f "$D/stop" ] || [ -f "$T/$RUN.done" ]; }; then
      TRIG=ended; break
    fi
    [ -e "$T/$RUN.rec" ] && { TRIG=marker; break; }
    [ -f "$D/stop" ] || [ -f "$T/$RUN.done" ] && { TRIG=ended; break; }
    sleep 0.3
  done
fi
echo "rec_trigger=$TRIG" >> "$D/meta.txt"; echo "rec_wait=$(( $(date +%s) - TS ))" >> "$D/meta.txt"
REC=
T0=$(date +%s)
if [ "$APPLE_MARKED" = 0 ] || [ "$TRIG" = marker ]; then
  screenrecord --size "$SW"x"$SH" --bit-rate 1200000 --time-limit 180 "$D/video.mp4" >"$D/rec.log" 2>&1 &
  REC=$!
  echo "rec_start=$T0" >> "$D/meta.txt"
fi
# Android's recorder can end by itself in the middle of a search (24 Dec 2026: 10 seconds before the
# full list was opened). What it said is noted, and it goes on in a new file; the worker joins them.
PART=1
keep_recording() {
  [ "$CAPTUREMODE" = rpa ] && [ -n "$REC" ] && [ $PART -lt 4 ] || return
  kill -0 "$REC" 2>/dev/null && return
  AT=$(( $(date +%s) - T0 ))
  [ $AT -lt 170 ] || return
  wait "$REC" 2>/dev/null
  echo "rec_ended_$PART=$AT exit $? $(tail -n 1 "$D/rec.log" 2>/dev/null | cut -c 1-120)" >> "$D/meta.txt"
  PART=$((PART+1))
  screenrecord --size "$SW"x"$SH" --bit-rate 1200000 --time-limit $((180-AT)) "$D/video_$PART.mp4" >"$D/rec.log" 2>&1 &
  REC=$!
}
# Read Android's own location around the keyword marker while recording continues.
# No UI automation, permissions, settings or configured coordinates are used.
record_search_fix() {
  record_framework_elapsed gps_search_started_elapsed_ms
  dumpsys -t 4 location 2>/dev/null | grep -E '^[[:space:]]*last location=Location\\[(gps|fused) ' | head -n 16 | cut -c 1-400 | sed 's/^[[:space:]]*/gps_search_fix=/' >> "$D/meta.txt"
  record_framework_elapsed gps_search_observed_elapsed_ms
}
GPS_SEARCH_SAMPLED=0
if [ "$MOBILEGPS" = 1 ] && [ "$TRIG" = marker ]; then
  GPS_SEARCH_SAMPLED=1
  record_search_fix
fi
# Keep watching for a late real keyword marker after fallback video begins.
# Never invent a marker, and only sample while that video is still recording.
# Hands off while the template runs (it ends by writing $T/$RUN.done).
while [ ! -f "$D/stop" ] && [ ! -f "$T/$RUN.done" ]; do
  [ "$APPLE_MARKED" = 1 ] && [ -f "$D/abort" ] && break
  [ $(( $(date +%s) - TS )) -ge "$MAXS" ] && break
  if [ "$MOBILEGPS" = 1 ] && [ "$TRIG" = timeout ] && [ "$GPS_SEARCH_SAMPLED" = 0 ] &&
     [ -n "$RUN" ] && [ -e "$T/$RUN.rec" ] && [ -n "$REC" ] &&
     [ $(( $(date +%s) - T0 )) -lt 175 ] && kill -0 "$REC" 2>/dev/null; then
    GPS_SEARCH_SAMPLED=1
    echo "gps_search_marker_late=1" >> "$D/meta.txt"
    record_search_fix
  fi
  keep_recording
  sleep 1
done
echo "rpa_end_t=$(( $(date +%s) - T0 ))" >> "$D/meta.txt"
# Read only the current Android GPS/fused provider locations at completion, before
# the worker releases the phone. No permission, GPS setting, or RPA UI changes.
if [ "$CAPTUREMODE" = rpa ] && { [ "$MOBILEGPS" = 1 ] || [ -e "$T/$RUN".location_refreshed ]; }; then
  dumpsys -t 4 location 2>/dev/null | grep -E '^[[:space:]]*last location=Location\\[(gps|fused) ' | head -n 16 | cut -c 1-400 | sed 's/^[[:space:]]*/gps_fix=/' >> "$D/meta.txt"
  record_framework_elapsed gps_observed_elapsed_ms
  echo "gps_observed_uptime=$(cut -d' ' -f1 /proc/uptime)" >> "$D/meta.txt"
fi
# The template's own verdict, recorded before cleanup (race-free for the worker).
if [ -n "$RUN" ]; then
  for x in blocked surface_error; do [ -s "$T/$RUN.$x" ] && echo "$x=$(head -c 160 "$T/$RUN.$x" | tr '\n' ' ')" >> "$D/meta.txt"; done
  [ -s "$T/$RUN.done" ] && echo "done_status=$(head -c 20 "$T/$RUN.done" | tr -d '\n ')" >> "$D/meta.txt"
  # The template refreshes Google's location and leaves this marker (v3.7+). Recorded here, before
  # the evidence is chosen: it is a fact about the run, whichever snapshots end up being used.
  # From v3.42 each line also names how it was refreshed ("footer", "precise", "top"...).
  if [ -e "$T/$RUN".location_refreshed ]; then
    echo "location_refreshed=1" >> "$D/meta.txt"
    P=''
    while read -r _ts how _rest; do case "$how" in [a-z]*) P="$P\${P:+,}$how";; esac; done < "$T/$RUN".location_refreshed
    [ -n "$P" ] && echo "location_path=$P" >> "$D/meta.txt"
  fi
  # v3.42: the worker asked this phone to skip the warm-up's footer hunt, and the template did.
  [ -e "$T/$RUN".hunt_skipped ] && echo "hunt_skipped=1" >> "$D/meta.txt"
fi
sleep 1
n=0
# The template saves the results page and the full business list itself: use those.
# Maps app templates save one snapshot per screen of the results list (<pin_id>_list_<time>.xml),
# because the app only exposes the listings on screen: keep them all, in order; the last is final.
if [ -n "$RUN" ] && [ ! -s "$T/$RUN"_finder.xml ] && ls "$T/$RUN"_list_*.xml >/dev/null 2>&1; then
  for f in $(ls "$T/$RUN"_list_*.xml | sort); do cp "$f" "$D/dump_$n.xml" && n=$((n+1)); done
  cp "$(ls "$T/$RUN"_list_*.xml | sort | tail -1)" "$T/$RUN"_finder.xml
fi
# Keep the Apple text-entry receipt separately from ordered results, including on failed attempts.
[ -n "$RUN" ] && [ -s "$T/$RUN"_apple_query.xml ] && cp "$T/$RUN"_apple_query.xml "$D/apple_query.xml"
if [ -f "$D/abort" ]; then
  # The template failed or ran out of time (the worker says so): keep what the phone shows right
  # now and whatever the template saved, without scrolling, so an admin can see where it stopped.
  echo "evidence=aborted" >> "$D/meta.txt"
  if [ -n "$RUN" ]; then
    [ -s "$T/$RUN"_serp.xml ] && cp "$T/$RUN"_serp.xml "$D/serp_page.xml"
    for x in error.xml rpa_status.json rpa_events.tsv location.xml; do [ -s "$T/$RUN"_$x ] && cp "$T/$RUN"_$x "$D/$x"; done
    for x in events.tsv captures.tsv capture.json; do [ -s "$T/$RUN.$x" ] && cp "$T/$RUN.$x" "$D/$x"; done
  fi
  uiautomator dump "$D/dump_$n.xml" >/dev/null 2>&1 && n=$((n+1))
elif [ -n "$RUN" ] && [ -s "$T/$RUN"_finder.xml ]; then
  [ -s "$T/$RUN"_serp.xml ] && cp "$T/$RUN"_serp.xml "$D/dump_$n.xml" && n=$((n+1))
  cp "$T/$RUN"_finder.xml "$D/dump_$n.xml" && n=$((n+1))
  # AI Overview: collapsed (inside the results page) and, when the template expanded it, the full view.
  [ -s "$T/$RUN"_serp.xml ] && cp "$T/$RUN"_serp.xml "$D/aio_initial.xml"
  [ -s "$T/$RUN"_aio.xml ] && cp "$T/$RUN"_aio.xml "$D/aio_expanded.xml"
  # Capture-only template extras: first screen, the page at the 3-pack, top of the Local Finder,
  # the AI Overview as first shown, and its own manifest and event log.
  [ -s "$T/$RUN"_serp_initial.xml ] && cp "$T/$RUN"_serp_initial.xml "$D/first_screen.xml"
  [ -s "$T/$RUN"_pack.xml ] && cp "$T/$RUN"_pack.xml "$D/pack.xml"
  [ -s "$T/$RUN"_finder_top.xml ] && cp "$T/$RUN"_finder_top.xml "$D/finder_top.xml"
  [ -s "$T/$RUN"_aio_initial.xml ] && cp "$T/$RUN"_aio_initial.xml "$D/aio_initial.xml"
  # The AI Overview copied with its own copy button (full text with links and Google business ids).
  [ -s "$T/$RUN"_aio_copy.txt ] && cp "$T/$RUN"_aio_copy.txt "$D/aio_copy.txt"
  for x in capture.json events.tsv captures.tsv; do [ -s "$T/$RUN.$x" ] && cp "$T/$RUN.$x" "$D/$x"; done
  # v4.0 diagnostics: location snapshot, failure snapshot, status receipt, event log.
  for x in location.xml error.xml rpa_status.json rpa_events.tsv; do [ -s "$T/$RUN"_$x ] && cp "$T/$RUN"_$x "$D/$x"; done
  # Screenshots: the full AI Overview, and the tracked business visible on the results page / in the Local Finder.
  [ -s "$T/$RUN"_aio.png ] && cp "$T/$RUN"_aio.png "$D/shot_ai.png"
  [ -s "$T/$RUN"_pack_target.png ] && cp "$T/$RUN"_pack_target.png "$D/shot_pack.png"
  [ -s "$T/$RUN"_finder_target.png ] && cp "$T/$RUN"_finder_target.png "$D/shot_finder.png"
  # Google states where it placed the search ("... - From your device") in the page footer, and
  # since Nov 2026 it only adds that footer once the page is scrolled to its end. When neither of
  # the template's web snapshots holds the line, go to the end of the page on screen and snapshot
  # it: that becomes the last snapshot. Web pages only (a Maps run saves no results page).
  if [ "$CAPTUREMODE" = rpa ] && [ -s "$T/$RUN"_serp.xml ] && ! grep -qE "From your|Based on your" "$T/$RUN"_finder.xml "$T/$RUN"_serp.xml 2>/dev/null; then
    input keyevent 123
    k=0
    while [ $k -lt 4 ]; do
      sleep 1.2
      rm -f "$D/foot.xml"; uiautomator dump "$D/foot.xml" >/dev/null 2>&1
      if grep -qE "From your|Based on your" "$D/foot.xml" 2>/dev/null; then
        mv "$D/foot.xml" "$D/dump_$n.xml" && n=$((n+1)) && echo "footer_pass=1" >> "$D/meta.txt"
        break
      fi
      j=0
      while [ $j -lt 5 ]; do input swipe $X $((H*78/100)) $X $((H*26/100)) 250; sleep 0.35; j=$((j+1)); done
      k=$((k+1))
    done
    rm -f "$D/foot.xml"
  fi
  if [ "$CAPTUREMODE" = rpa ]; then echo "evidence=template"; else echo "evidence=controlled_capture"; fi >> "$D/meta.txt"
elif [ -n "$RUN" ] && { [ -e "$T/$RUN".blocked ] || [ -e "$T/$RUN".surface_error ]; }; then
  # The template stopped itself (wrong page or blocked): keep its log, no scrolling.
  echo "evidence=template_blocked" >> "$D/meta.txt"
  for x in error.xml rpa_status.json rpa_events.tsv; do [ -s "$T/$RUN"_$x ] && cp "$T/$RUN"_$x "$D/$x"; done
  for x in events.tsv captures.tsv; do [ -s "$T/$RUN.$x" ] && cp "$T/$RUN.$x" "$D/$x"; done
elif [ "$CAPTUREMODE" = adb_chrome ] || [ "$CAPTUREMODE" = adb_focus ] || [ "$CAPTUREMODE" = apple_rpa ]; then
  # Apple owns its interactions. An absent/failed action or unfinished browser setup must
  # never fall through to the generic Google footer pass, including after a lost worker lease.
  echo "evidence=controlled_capture_empty" >> "$D/meta.txt"
  uiautomator dump "$D/dump_$n.xml" >/dev/null 2>&1 && n=$((n+1))
else
echo "evidence=observer_pass" >> "$D/meta.txt"
# The template's own snapshot of the results page (AI Overview, map pack, Google's location line)
# is kept even when its final snapshot is missing: a page with playing videos (Google's Places
# page, Nov 2026) can make that last snapshot fail.
[ -n "$RUN" ] && [ -s "$T/$RUN"_serp.xml ] && cp "$T/$RUN"_serp.xml "$D/serp_page.xml" && cp "$T/$RUN"_serp.xml "$D/aio_initial.xml"
# Fallback read-only pass: to the top of the list, then down to the footer. The Home key, not a
# drag: dragging down at the top of a page is Chrome's pull-to-refresh, which reloads it.
input keyevent 122
sleep 1.2
n=0
uiautomator dump "$D/dump_$n.xml" >/dev/null 2>&1 && n=$((n+1))
s=0
while [ $s -lt 14 ]; do
  input swipe $X $((H*78/100)) $X $((H*32/100)) $((400 + RANDOM % 300))
  sleep 1.6
  uiautomator dump "$D/dump_$n.xml" >/dev/null 2>&1 && n=$((n+1))
  s=$((s+1))
done
fi
[ -n "$RUN" ] && rm -rf "$T/$RUN"_* "$T/$RUN".*
if [ -n "$REC" ]; then kill -INT "$REC" 2>/dev/null; wait "$REC" 2>/dev/null; fi
[ $PART -gt 1 ] && [ ! -s "$D/video.mp4" ] && for k in 2 3 4; do [ -s "$D/video_$k.mp4" ] && mv "$D/video_$k.mp4" "$D/video.mp4" && break; done
L=$((n-1))
[ $L -ge 0 ] && cp "$D/dump_$L.xml" "$D/final.xml"
[ -f "$D/dump_0.xml" ] && cp "$D/dump_0.xml" "$D/serp.xml"
[ -s "$D/serp_page.xml" ] && mv "$D/serp_page.xml" "$D/serp.xml"
echo "dumps=$n" >> "$D/meta.txt"; echo "t_end=$(date +%s)" >> "$D/meta.txt"
if [ "$APPLE_MARKED" = 1 ] && [ "$TRIG" != marker ]; then
  # Preserve a pre-marker failure even when DuoPlus stopped before its own diagnostic step.
  grep -qE '^(done_status=failed|surface_error=.+|blocked=.+)$' "$D/meta.txt" ||
    echo "surface_error=Apple Maps recording marker was not received" >> "$D/meta.txt"
  if [ ! -s "$D/error.xml" ]; then
    if [ -s "$D/final.xml" ]; then cp "$D/final.xml" "$D/error.xml"
    else uiautomator dump "$D/error.xml" >/dev/null 2>&1; fi
  fi
fi
if [ ! -s "$D/video.mp4" ]; then
  # A refused Apple search can still have its original diagnostic screen even
  # when Android could not record. This archive can never establish a result.
  [ "$CAPTUREMODE" = apple_rpa ] && [ -s "$D/error.xml" ] &&
    grep -qE '^(done_status=failed|surface_error=.+|blocked=.+)$' "$D/meta.txt" || exit 1
fi
# Pack the evidence exactly as run_pin.sh does: the worker pulls $RT/<scan>_<pin>.tar.gz.
tar -czf "$D.tar.gz" -C "$RT" "$SCAN"_"$PIN" || exit 1
echo done > "$D/status"
`;
