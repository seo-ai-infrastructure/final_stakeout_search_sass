'use client';
import {useRef, useState, type MouseEvent} from 'react';
const explanations=['Google displays Lakeshore, Lakeland as the search area.', 'Stuart’s is first among nine AI business cards.', 'Three other businesses appear in the local pack.'];
export default function Landing({open}:{open:(pack:boolean)=>void}){
  const [frame,setFrame]=useState(1);
  const dialog=useRef<HTMLDialogElement>(null),video=useRef<HTMLVideoElement>(null);
  function seek(n:number) {
    const el=video.current;
    if(!el)return;
    el.currentTime=n;
    void el.play().catch(()=>{});
  }
  function play(){dialog.current?.showModal();seek(0)}
  function start(e:MouseEvent){e.preventDefault();open(false)}
  function audit(e:MouseEvent){e.preventDefault();open(true)}
  return <>
<header><nav className="wrap" aria-label="Main"><a href="/"><img src="/brand/stakeout-header-3d.svg" alt="Stakeout Search"/></a><div><a className="bigonly" href="#compare">How to compare</a><a className="mini" href="#start" onClick={start}>Try it for $1 ↗</a></div></nav></header>
<main><div className="hero"><div className="wrap pair"><div className="copy">
<div className="label">The $1 Pocket Test</div>
<h1>Eighth locally.<br/><span className="hl">First in Google’s AI answer.</span></h1>
<p className="lead">A Lakeland plumber missed the local top three. On that same search, Google put the business first in its expanded AI answer, with a Call button. Watch the recording, then check your own search.</p>
<div className="actions"><a className="mainButton" href="#start" onClick={start}>Test my search for $1 <span aria-hidden="true">→</span></a><button type="button" onClick={play} className="textBtn watch"><i className="play"></i>Watch 1:25</button></div>
<small className="terms">One U.S. location · One recorded Android search · No subscription</small>
<p className="refund">Results way off? Compare on cellular in a private tab and email your uncropped screenshot within 10 minutes of the scan for a $1 refund. <a href="#compare">See steps</a></p>
</div>
<figure className="card">
<div className="head"><b>DEC 09, 2026</b> LAKELAND, FL &nbsp; / &nbsp; R2 · C3</div>
<div className="sample"><div className="still">
<img src="/pocket-assets/location.jpg" alt="The phone shows Lakeshore, Lakeland and a Google AI Overview." hidden={frame !== 0}/>
<img src="/pocket-assets/answer.jpg" alt="Stuart’s Plumbing appears first in the expanded AI list with a Call button." hidden={frame !== 1}/>
<img src="/pocket-assets/pack.jpg" alt="The local pack shows 1 Time Plumbing, Nest Plumbing and OC’s Plumbing and Septic." hidden={frame !== 2}/>
</div><div className="moments">
<button className="moment" aria-pressed={frame === 0} onClick={()=>setFrame(0)}><span>00:06</span>Location</button>
<button className="moment" aria-pressed={frame === 1} onClick={()=>setFrame(1)}><span>00:20</span>AI answer</button>
<button className="moment" aria-pressed={frame === 2} onClick={()=>setFrame(2)}><span>01:03</span>Local top three</button>
<div className="explain" aria-live="polite">{explanations[frame]}</div>
<button type="button" onClick={play} className="textBtn watch"><i className="play"></i>Play full video</button></div></div>
<figcaption className="footcard">Frames from the same phone recording. Local position #8 comes from the <a href="/home/lakeland-sample.pdf" target="_blank" rel="noopener noreferrer">scan report</a>.</figcaption>
</figure></div></div>
<div className="light" id="compare"><div className="wrap padded"><div className="intro"><div className="label">Check us from where you are</div><h2>Try the same search on two phones.</h2></div>
<div className="steps">
<section><div className="number">01 / YOUR SEARCH</div><h3>Pick a keyword.</h3><p>Enter the words you’d use to find a local business. Drop the pin where you’re sitting. Add your email so we can send the recording.</p></section>
<section><div className="number">02 / OUR PHONE</div><h3>Watch the search.</h3><p>A real Android phone on 5G runs Google Search in Chrome with its location set to your pin. Your result usually takes about five minutes.</p></section>
<section><div className="number">03 / YOUR PHONE</div><h3>Compare the screens.</h3><p>Turn off Wi-Fi. From the same spot, use a fresh private browser tab on cellular and search the exact phrase. Compare the area, businesses, ads and AI answer.</p></section></div>
<div className="promise"><strong>If the two results aren’t close, we’ll refund your $1.</strong> Email an uncropped screenshot with the time and status bar visible to <a href="mailto:support@stakeoutsearch.com">support@stakeoutsearch.com</a> within 10 minutes of the scan. Check for private notifications before taking it.</div>
</div></div>
<div className="wrap padded result"><div><span className="label">Stuart’s Plumbing · 25 locations</span><h2>What did the other pins show?</h2><p>For “emergency plumber near me,” Stuart’s made the local top three at nine locations. Google’s AI Overview cited the business at 21. At 13 of those locations, Stuart’s was outside the local top three.</p><a href="/home/lakeland-sample.pdf" target="_blank" rel="noopener noreferrer">See the two-page report ↗</a></div>
<div className="chart"><h3>One search term in Lakeland</h3><small style={{marginTop:0}}>December 9, 2026 · 5 × 5 grid · 2-mile spacing</small>
<div className="slot">Local top three <b>9 / 25</b></div><div className="bar" aria-hidden="true">{Array.from({length:25},(_,i)=><i key={i} className={i<9?"on":""} />)}</div>
<div className="slot">Cited in the AI Overview <b className="hl">21 / 25</b></div><div className="bar ai" aria-hidden="true">{Array.from({length:25},(_,i)=><i key={i} className={i<21?"on":""} />)}</div>
<small>Each block represents one location in the total. Eight locations counted in both groups. The scan shows visibility. Call data would tell us whether anyone called.</small></div>
</div>
<div className="light"><div className="wrap padded faq"><div><span className="label">Before you test</span><h2>Common questions</h2><a className="mainButton" href="#start" onClick={start}>Run my $1 Pocket Test <span aria-hidden="true">→</span></a></div>
<div><details open><summary>Will the results match exactly?</summary><p>They can differ. Timing, device, location signals and account history affect results. We use a signed-in Android phone. The private tab on your phone gives you a comparison. A recording shows what appeared in that session.</p></details>
<details><summary>Can I compare on my iPhone?</summary><p>Yes. You can run your side of the comparison on an iPhone. The Stakeout Pocket Test recording comes from Android. <a href="/device-integrity">See the Android device checks.</a></p></details>
<details><summary>Does the dollar start a subscription?</summary><p>No. The $1 buys one search and a recording. The limit is two paid Pocket Tests per person every 30 days, in the United States. You can choose a plan separately.</p></details>
<details><summary>What if my client is in another city?</summary><p>Use the Pocket Test at your own location to compare phones. For the client’s market, the $19 Proof Audit below gives you 50 phone sessions to distribute across the points you select.</p></details>
</div></div></div>
<div className="wrap padded sales"><span className="label">For agencies</span><h2>Have a client meeting coming up?</h2><p>Use 25 sessions to check one keyword across the client’s service area. Repeat the same 25 points during another business period. Bring both recordings from the point your client cares about.</p><a className="audit" href="#audit" onClick={audit}>Start the $19 Live 5G Proof Audit ↗</a><div className="minor">50 phone sessions and one Revenue Report · One per account · No subscription</div></div></main>
<footer><div className="wrap"><span>© 2026 Marketing Divine LLC d/b/a Stakeout Search. Independent of Google.</span><div><a href="/pricing">Monthly plans</a><a href="mailto:support@stakeoutsearch.com">Support</a></div></div></footer>
<dialog aria-label="Lakeland phone recording" id="player" ref={dialog} onClose={()=>video.current?.pause()}><div className="row">Original search · 1 min 25 sec <button id="close" onClick={()=>dialog.current?.close()} aria-label="Close video">×</button></div>
<video ref={video} playsInline controls muted preload="none" poster="/home/stuarts-dec9-r2c3.webp" aria-label="Silent, complete Android screen recording of the Lakeland search" src="/home/stuarts-dec9-r2c3.mp4"></video>
<div className="chapters"><button onClick={()=>seek(0)}>Start</button><button onClick={()=>seek(20)}>AI · 0:20</button><button onClick={()=>seek(63)}>Pack · 1:03</button></div><small><a href="/home/stuarts-dec9-r2c3.mp4" target="_blank" rel="noopener noreferrer">Open the original recording ↗</a></small></dialog>
</>;
}
