(() => {
  'use strict';

  const period = 'Nov 2–29, 2026';
  const previous = 'Oct 5–Nov 1, 2026';
  const account = 'Demo Plumbing Co. · Lakeland, FL';
  const surfaces = {
    gsc: {
      label:'Search Console', heading:'Organic search visibility',
      scope:'Google web search · mobile · US · the two service URLs',
      metrics:[
        ['Impressions','8,000','10,000','+25.0%'],
        ['Clicks','400','450','+12.5%'],
        ['Click-through rate','5.0%','4.5%','−0.5 pp']
      ],
      finding:'The two pages earned 50 more clicks. Impressions grew twice as fast as clicks, bringing click-through rate down half a percentage point.'
    },
    ga4: {
      label:'Analytics', heading:'Organic landing sessions',
      scope:'GA4 · mobile organic search · sessions landing on either service page',
      metrics:[
        ['Landing sessions','320','400','+25.0%'],
        ['Sessions with a qualified submission','32','36','+12.5%'],
        ['Session conversion rate','10.0%','9.0%','−1.0 pp']
      ],
      finding:'Four more sessions produced qualified submissions, yet the conversion rate fell to 9%. The conversion specialist can inspect where visitors stopped.'
    },
    gbp: {
      label:'Business Profile', heading:'Listing interactions',
      scope:'One Lakeland business profile · all devices',
      metrics:[
        ['Call-button clicks','80','92','+15.0%'],
        ['Website clicks','70','77','+10.0%'],
        ['Direction requests','24','30','+25.0%']
      ],
      finding:'Call-button clicks increased by 12. A visitor can take multiple actions, so the three rows describe separate interactions. Confirm completed calls and leads in call tracking or your CRM.'
    }
  };
  const paths = [
    {key:'heater', name:'Water heaters', url:'/water-heaters', sessions:160,starts:40,submits:8},
    {key:'drain', name:'Drain cleaning', url:'/drain-cleaning', sessions:240,starts:60,submits:28}
  ];
  const rate = (n, d) => (100 * n / d).toFixed(1) + '%';
  const shell = (title, sub, content) =>
    '<section class="sp-desk" aria-label="'+title+'">'+
      '<div class="sp-head"><span class="sp-overline">Illustrative dataset</span><span class="sp-loc">'+account+'</span></div>'+
      '<h3>'+title+'</h3><p class="sp-sub">'+sub+'</p>'+content+'</section>';

  function sourceView(key) {
    const s = surfaces[key];
    return '<div class="sp-source-title"><strong>'+s.heading+'</strong><span>'+s.scope+'</span></div>'+
      '<div class="sp-table-wrap"><table class="sp-table" aria-label="'+s.heading+' period comparison">'+
      '<thead><tr><th scope="col">Metric</th><th scope="col">Prior 28d</th><th scope="col">Current 28d</th><th scope="col">Change</th></tr></thead><tbody>'+
      s.metrics.map(m=>'<tr><th scope="row">'+m[0]+'</th><td>'+m[1]+'</td><td><b>'+m[2]+'</b></td><td class="sp-change">'+m[3]+'</td></tr>').join('')+
      '</tbody></table></div><div class="sp-insight"><strong>Analyst’s finding</strong><p>'+s.finding+'</p></div>';
  }
  function scientist() {
    const buttons = Object.entries(surfaces).map(([key,s])=>'<button type="button" class="sp-source-tab" data-sp-source="'+key+'" aria-pressed="'+(key==='gsc')+'">'+s.label+'</button>').join('');
    return shell('Search performance review',period+' compared with '+previous+'.',
      '<div class="sp-source-tabs" role="group" aria-label="Measurement source">'+buttons+'</div><div data-sp-results aria-live="polite">'+sourceView('gsc')+'</div>');
  }

  function funnel(path) {
    return '<article class="sp-funnel"><div class="sp-funnel-head"><h4>'+path.name+'</h4><span>'+path.url+'</span></div>'+
      '<dl>'+[['Landing sessions',path.sessions],['Form starts',path.starts],['Qualified submits',path.submits]].map(([label,n],i)=>
      '<div><dt>'+label+'</dt><dd>'+n+'</dd><span class="sp-track" aria-hidden="true"><i style="width:'+rate(n,path.sessions)+'" class="sp-depth-'+i+'"></i></span></div>').join('')+'</dl>'+
      '<div class="sp-funnel-rate"><span>Session conversion</span><strong>'+rate(path.submits,path.sessions)+'</strong></div></article>';
  }
  function projection(percent) {
    const heater=paths[0], drain=paths[1];
    const expected=Math.round(heater.starts*percent/100);
    const total=expected+drain.submits;
    const difference=expected-heater.submits;
    return '<div><span>Water heater submits</span><strong>'+expected+' <small>'+(difference>0?'+':'')+difference+' vs. 8</small></strong></div>'+
      '<div><span>Both pages combined</span><strong>'+rate(total,heater.sessions+drain.sessions)+' <small>'+total+' / 400</small></strong></div>';
  }
  function conversion() {
    return shell('Mobile conversion review',period+' · GA4 mobile organic sessions. A qualified submit is a recorded service request with a valid contact and service area. Each session counts once per step.',
      '<div class="sp-funnels">'+paths.map(funnel).join('')+'</div>'+
      '<div class="sp-insight"><strong>Test the water heater form</strong><p>Both pages started forms in 25% of sessions. Only 8 of 40 starts finished on the water heater page, compared with 28 of 60 on drain cleaning. Test making the service-details field optional. Use qualified submits per landing session as the primary measure.</p></div>'+
      '<div class="sp-model"><div class="sp-model-head"><h4>Model a completion rate</h4><span>Scenario</span></div>'+
      '<p>Keep 40 water heater form starts and the other page fixed. Move the slider to see the projected result.</p>'+
      '<label class="sp-target"><span>Water heater form completion</span><output data-sp-output>35%</output><input data-sp-slider type="range" min="0" max="100" value="35" step="5" aria-label="Projected water heater form completion rate" aria-valuetext="35 percent"></label>'+
      '<div class="sp-model-results" data-sp-projection aria-live="polite">'+projection(35)+'</div><small class="sp-model-base">Observed baseline: 20% form completion · 9.0% combined session conversion.</small></div>');
  }
  window.specialistPanel = function(personId) {
    if(personId==='data-scientist')return scientist();
    if(personId==='cro')return conversion();
    return '';
  };
  document.addEventListener('click',event=>{
    const b=event.target.closest('button[data-sp-source]');
    if(!b || !surfaces[b.dataset.spSource])return;
    const panel=b.closest('.sp-desk');
    panel.querySelectorAll('button[data-sp-source]').forEach(tab=>tab.setAttribute('aria-pressed',String(tab===b)));
    panel.querySelector('[data-sp-results]').innerHTML=sourceView(b.dataset.spSource);
  });
  document.addEventListener('input',event=>{
    const slider=event.target;
    if(!slider.matches('input[data-sp-slider]'))return;
    const panel=slider.closest('.sp-model');
    const value=Number(slider.value);
    panel.querySelector('[data-sp-output]').textContent=value+'%';
    slider.setAttribute('aria-valuetext',value+' percent');
    panel.querySelector('[data-sp-projection]').innerHTML=projection(value);
  });
})();
