"""Propose chapters for one authorized mobile recording. Local-only, never publishes.
Needs ffmpeg, Tesseract (eng), Python 3 with numpy and Pillow. Pipe JSON into
the evidence review queue. Require visual review of entity, attribution, and
scroll boundaries before promoting any observation into the report.
"""
import argparse
import io
import json
import os
import re
import subprocess
import numpy as np
from PIL import Image

def decode(path, rate, width, height, mode):
    out = subprocess.check_output(["ffmpeg","-v","error","-threads","1","-i",str(path),
        "-filter_threads","1","-vf",f"fps={rate},scale={width}:{height}",
        "-an","-pix_fmt",mode,"-f","rawvideo","-"])
    return np.frombuffer(out,np.uint8).reshape(-1,height,width,3 if mode=="rgb24" else 1)

def read_text(frame):
    buf=io.BytesIO()
    Image.fromarray(frame).save(buf,format="PNG")
    return subprocess.check_output(["tesseract","stdin","stdout","--psm","6","-l","eng"],
        env={**os.environ,"OMP_THREAD_LIMIT":"1"},input=buf.getvalue(),stderr=subprocess.DEVNULL).decode().lower()

def words(text):
    return re.findall(r"[a-z0-9]+",text.lower())

def visible(text,term):
    tokens=words(term)
    return bool(tokens) and (' '+' '.join(tokens)+' ') in (' '+' '.join(words(text))+' ')

def events(text,business,query):
    tags=[]
    if visible(text,query):tags.append('Search query')
    if re.search(r'\bsponsored\b|hide sponsored',text):tags.append('Sponsored results')
    if re.search(r'\bai overview\b',text):tags.append('AI Overview')
    if re.search(r'\bbusinesses\b|more businesses|show more places',text):tags.append('Local results')
    if re.search(r'\bpeople also ask\b',text):tags.append('People also ask')
    if re.search(r'\bhttps?[:/]|www\.',text):tags.append('Web links')
    if visible(text,business):
        tags.append('Business name')
        if re.search(r'\bcall\b',text):tags.append('Check call control')
        if re.search(r'\b(open|closed)\b',text):tags.append('Check hours')
        if re.search(r'\d{3}[-. )]+\d{3}[-. ]+\d{4}',text):tags.append('Check phone')
    return tags

def motion(path):
    # Movement includes loading and transitions. A reviewer must distinguish
    # scrolls from these other events before publishing a depth measurement.
    frames=decode(path,8,108,192,'gray')[:,31:187,:,0].astype(np.int16)
    diff=np.mean(np.abs(frames[1:]-frames[:-1])>25,axis=(1,2))
    clusters=[]
    for t in np.flatnonzero(diff>.075)/8:
        if clusters and t-clusters[-1][-1]<.7:
            clusters[-1].append(t)
        else:
            clusters.append([t])
    return [(round(c[0],2),round(c[-1],2)) for c in clusters if len(c)>1]

def analyze(path,business,query,review=None):
    # Ignore browser chrome. Retain the center of stable screens, using decoded time.
    frames=decode(path,2,540,960,'rgb24')
    low=frames[:,108:942:4,8:532:4].astype(np.int16).mean(axis=3)
    changes=np.mean(np.abs(low[1:]-low[:-1])>25,axis=(1,2))
    bounds=[0]+(np.flatnonzero(changes>.06)+1).tolist()+[len(frames)]
    results=[]
    for a,b in zip(bounds,bounds[1:]):
        if b-a<2:continue
        i=(a+b-1)//2
        text=read_text(frames[i])
        tags=events(text,business,query)
        if review:review(i/2+.25,frames[i],text)
        if tags:
            results.append({'time':i/2+.25,'tags':tags,'stableFrom':a/2,'until':b/2})
    return {'reviewed':False,'candidates':results,'motion':motion(path)}

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file")
    parser.add_argument("--query",required=True)
    parser.add_argument("--business",required=True,help="Distinctive business name as displayed on the phone")
    args=parser.parse_args()
    print(json.dumps(analyze(args.file,args.business,args.query)))
