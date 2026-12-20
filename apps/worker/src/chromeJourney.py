"""Offline mobile video index. No text, identifiers, or credentials in published metadata."""
import bisect
import json
import os
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

# Android's 180s screenrecord limit is a stop request. The last encoded
# packet can land several seconds later. Keep the public v1 timeline fixed.
INDEX_SECONDS = 180
MAX_SOURCE_SECONDS = INDEX_SECONDS + 30

def run(command, data=None, timeout=24):
    return subprocess.run(command, input=data, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          timeout=timeout, check=True).stdout

def words(text):
    return re.findall(r"[^\W_]+", text.lower().replace("’","").replace("'",""), re.UNICODE)

def compact(text):
    return ''.join(words(text))

def cleanline(line):
    return ' '.join(words(line))

def listing(lines, name):
    # Name in a query, ad headline, paragraph or map label is insufficient.
    # Require the separate local-listing rating and review-count row.
    if len(compact(name)) < 5:
        return None
    target=cleanline(name)
    for i,line in enumerate(lines[:-1]):
        match=re.match(r"^(.+?)\.{2,}",line.strip(" ‘'\""))
        truncated=cleanline(match[1]) if match else ""
        good=(" "+target+" ") in (" "+cleanline(line)+" ")
        if not good and not (len(truncated)>=15 and len(truncated.split())>=3 and target.startswith(truncated)):
            continue
        for j in (i+1,i+2):
            if j>=len(lines):
                break
            if not re.search(r'\b[1-5][.,]\d\b.{0,18}\([\d,.]+[km]?\)',lines[j]):
                continue
            card=" ".join(lines[j:j+3])
            state=re.search(r'\b(open|closed)\b',card)
            return state[1].title() if state else ""
    return None

def identify(text, settings):
    lines=[line.strip() for line in text.lower().splitlines() if line.strip()]
    head=" ".join(lines[:9])
    query=compact(settings['keyword'])
    typed=len(query)>2 and query[:min(len(query),17)] in compact(head)
    tabs='images' in head and re.search(r'\b(maps|shopping|videos|all|news)\b',head)
    ad=bool(re.search(r'\bsponsored\b',text))
    ai=bool(settings['ai'] and re.search(r'\b(?:ai|al|a1) overview\b',text))
    local=bool(re.search(r'\bbusinesses\b|more businesses|\bmore places\b',text))
    hours=listing(lines,settings['business'])
    web=bool(re.search(r'\bhttps?[:/]|www\.',text))
    # Only a sufficiently readable result header can establish an opening observation.
    opening=bool(tabs and (typed or 'google' in head) and len(words(text))>=20
                 and (local or ad or ai or hours is not None or web or 'choose area' in text))
    return dict(opening=opening,ad=ad,ai=ai,local=local,web=web,query=typed,hours=hours,
                named=bool(len(compact(settings['business']))>=5 and cleanline(settings['business']) in cleanline(text)))

def analyze(folder,settings):
    source=str(folder/'scan.mp4')
    flags=['-v','error','-protocol_whitelist','file','-f','mov']
    data=json.loads(run(['ffprobe',*flags,'-select_streams','v:0','-show_entries',
        'stream=duration,width,height,start_time:packet=pts_time','-of','json',source]))
    stream=data['streams'][0]
    source_duration=float(stream['duration'])
    if not (0.5<source_duration<=MAX_SOURCE_SECONDS and 0<stream['width']*stream['height']<=4200000):
        raise ValueError('unsupported recording')
    duration=min(source_duration,INDEX_SECONDS)
    pts=sorted(set(round(float(x['pts_time'])*1000000) for x in data['packets'] if 'pts_time' in x and 0<=float(x['pts_time'])<duration))
    if not pts or len(pts)>12500:
        raise ValueError('invalid timestamp count')
    # Limit both decode passes, including extraction of the OCR/thumbnail frames.
    base=['ffmpeg','-nostdin',*flags,'-threads','1','-i',source,'-t',str(INDEX_SECONDS),'-filter_threads','1','-map','0:v:0','-an']
    # First pass at low resolution. Retain long, stable screen states, not every animated frame.
    raw=run(base+['-vf','fps=8,scale=108:192','-pix_fmt','gray','-f','rawvideo','-'])
    frames=np.frombuffer(raw,np.uint8).reshape(-1,192,108)[:,26:186,:]
    change=np.mean(np.abs(frames[1:].astype(np.int16)-frames[:-1])>25,axis=(1,2))
    bounds=[0]+(np.flatnonzero(change>.07)+1).tolist()+[len(frames)]
    spans=[(a,b) for a,b in zip(bounds,bounds[1:]) if b-a>=6]
    if not spans:
        spans=[(0,len(frames))]
    if len(spans)>15:
        spans=sorted(spans[:3]+sorted(spans[3:-1],key=lambda ab:ab[0]-ab[1])[:11]+spans[-1:])
    selected={}
    for a,b in spans:
        center=(a+b)/16
        n=max(0,bisect.bisect_right(pts,round(center*1e6))-1)
        selected[n]=(a/8,b/8)
    # Use the same decoded frames for OCR, the chapter thumbnail, and playback markers.
    filt='select='+ '+'.join('eq(n\\,'+str(n)+')' for n in selected)+',scale=540:-2'
    run(base+['-vf',filt,'-vsync','0','-threads','1','-frames:v',str(len(selected)),str(folder/'source%d.png')])
    marks=[]
    journey={'automatic':True}
    seen=set()
    for i,(n,span) in enumerate(selected.items(),1):
        image=folder/('source%d.png'%i)
        t=round(pts[n]/1000000,6)
        if t>=duration:
            continue
        try:
            content=run(['tesseract',str(image),'stdout','--psm','6','-l','eng'],timeout=5).decode(errors='ignore').lower()
        except (subprocess.TimeoutExpired,subprocess.CalledProcessError):
            content=''
        f=identify(content,settings)
        opening=f['opening'] and 'first' not in journey and span[0]<18 and not seen.intersection({'ad','local','ai','listing'})
        listed=f['hours'] is not None
        if opening:
            journey.update(first=t,visible=listed,sponsored=f['ad'])
        if listed and 'at' not in journey:
            journey.update(at=t,listing=t)
            if f['hours']:
                journey['hours']=f['hours']
            if 'first' in journey:
                # Count distinct, substantive transitions. Loading or expansion can look like a swipe.
                movements=np.flatnonzero(change>.075)/8
                bursts=[]
                for when in movements:
                    if not journey['first']<when<t:
                        continue
                    if not bursts or when-bursts[-1][-1]>=.7:bursts.append([])
                    bursts[-1].append(when)
                depth=sum(len(b)>1 for b in bursts)
                if t==journey['first'] or depth>0:
                    journey['depth']=depth
        tags=[]
        if listed:tags.append(('listing','local','Business listing'))
        if f['ai']:tags.append(('ai','ai','AI Overview'))
        if f['local']:tags.append(('local','local','Local results'))
        if f['ad']:tags.append(('ad','ads','Sponsored results'))
        if f['web']:tags.append(('web','organic','Web results'))
        if f['named'] and not listed:tags.append(('name','frame','Business name'))
        if not tags and f['query'] and i==1:tags.append(('query','query','Search query'))
        fresh=[tag for tag in tags if tag[0] not in seen]
        if fresh:
            _,kind,label=fresh[0]
        elif opening:kind,label='frame','First results'
        elif tags:_,kind,label=tags[0]
        else:kind,label='frame','Recorded screen'
        if not (opening or fresh or i==1 or i==len(selected) or len(marks)<4 and (not marks or t-marks[-1]['time']>=5)):
            continue
        if opening and kind=='frame':label='First results'
        if kind=='frame' and label=='Recorded screen':label+=' · '+str(i)
        marks.append({'time':t,'type':kind,'label':label,'opening':opening})
        seen.update(tag[0] for tag in tags)
        with Image.open(image) as frame:
            frame.convert('RGB').save(folder/(str(pts[n])+'.webp'),quality=78,method=3)
    if not marks:raise ValueError('no frames')
    return {'duration':duration,'times':pts,'chapters':marks,'journey':journey}

if __name__=='__main__':
    os.environ['OMP_THREAD_LIMIT']='1'
    print(json.dumps(analyze(Path(sys.argv[1]),json.load(sys.stdin)),separators=(',',':')))
