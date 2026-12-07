(() => {
  'use strict';

  const office = () => window.TeamOffice;
  const esc = value => office().esc(String(value ?? ''));
  const icon = (name, size = 16) => office().icons(name, size);
  const runtimes = ['Claude', 'OpenAI'];
  const policies = ['Draft only', 'Approval required', 'Allowed within scope'];
  const deskTabs = [['assignment', 'Assignment'], ['output', 'Work product'], ['access', 'Access']];
  let active = null;

  function action(cmd, title, options = {}) {
    const cls = options.cls || 'su-btn';
    const attrs = Object.entries(options.attrs || {}).map(([name, value]) => ' ' + name + '="' + esc(value) + '"').join('');
    return '<button type="button" class="' + cls + '" data-su="' + cmd + '"' + attrs + '>' +
      (options.icon ? icon(options.icon) : '') + esc(title) + '</button>';
  }

  function stepState(person, state) {
    if (state.decision === 'changes') return {name:'Changes requested', tone:'changes', done:1};
    if (state.decision === 'approved') return {name:'Approved', tone:'ready', done:3};
    if (person.approval || person.status === 'review') return {name:'Needs approval', tone:'review', done:2};
    if (person.status === 'ready') return {name:'Ready for handoff', tone:'ready', done:3};
    return {name:'In progress', tone:'working', done:1};
  }

  function badge(status) {
    return '<span class="su-badge su-' + status.tone + '"><i aria-hidden="true"></i>' + esc(status.name) + '</span>';
  }

  function receipts(person) {
    const points = window.SCAN?.points || [];
    const pins = (person.pins || []).filter(i => points[i]);
    if (!pins.length) return '';
    const labels = {20:'AI #1 · no local pack', 15:'Local #1 · AI card #1', 16:'Local #1 · no AI answer'};
    const buttons = pins.map(i => {
      const point = points[i];
      const coord = 'R' + (point.row + 1) + ' · C' + (point.col + 1);
      const text = labels[i] || ((point.rank ? 'Local #' + point.rank : 'Local rank unavailable') + (point.aiAnswer ? ' · AI answer' : ' · no AI answer'));
      return '<button type="button" class="su-pin" data-su="receipt" data-pin-index="' + i + '"><span class="su-pin-icon">' + icon('pin', 15) + '</span><span><b>' + esc(coord) + '</b><small>' + esc(text) + '</small></span></button>';
    }).join('');
    return '<section class="su-section"><div class="su-split"><h3>Pin receipts</h3>' +
      action('grid', 'Open 5 × 5 grid', {cls:'su-link'}) + '</div><div class="su-pins">' + buttons +
      '</div><p class="su-caption">Brooklyn, NY · Real device capture · Dec 5, 2026</p></section>';
  }

  const handoffTo = {'data-scientist':['cro'],cro:['data-scientist','manager'],manager:['analyst','researcher'], analyst:['researcher','reporter'], strategist:['analyst'], researcher:['reporter'], reporter:['manager'], 'ops-manager':['fleet','success','briefing'], fleet:['ops-manager'], briefing:['growth'], success:['ops-manager'], growth:['ops-manager']};
  const delivery = {
    cro:{id:'data-scientist',label:'Approved mobile form experiment'} ,
    strategist:{id:'analyst',label:'Approved Brooklyn repeat-scan plan'},
    reporter:{id:'manager',label:'Client outbox · approved Brooklyn brief'},
    fleet:{id:'ops-manager',label:'Runbook · approved diagnostic plan'},
    success:{id:'ops-manager',label:'Support outbox · approved first-scan reply'}
  };
  function colleagues(id) {
    return '<div class="su-routes">'+(handoffTo[id]||[]).map(key=>{
      const p=office().person(key);
      return p?action('colleague',p.name,{cls:'su-route',attrs:{'data-person':key}}):'';
    }).join('')+'</div>';
  }
  function inbox(person) {
    const incoming=office().people().filter(p=>delivery[p.id]?.id===person.id&&office().state(p.id).decision==='approved');
    if (!incoming.length) return '';
    return '<section class="su-section"><h3>Received handoffs</h3><div class="su-routes">'+incoming.map(p=>action('delivered',delivery[p.id].label,{cls:'su-route',attrs:{'data-person':p.id}})).join('')+'</div></section>';
  }
  function assignment(person, state) {
    const status = stepState(person, state);
    const steps = (person.steps || []).map((step, i) => {
      const done = i < status.done;
      return '<li class="' + (done ? 'su-done' : i === status.done ? 'su-current' : 'su-todo') + '">' +
       '<span class="su-step-mark" aria-label="' + (done ? 'Completed' : i === status.done ? 'Current step' : 'Upcoming') + '">' + (done ? '✓' : String(i + 1)) + '</span><span>' + esc(step) + '</span></li>';
    }).join('');
    return '<section class="su-assignment"><div class="su-line-label">Current assignment</div><h3>' + esc(person.task) + '</h3><p>' + esc(person.assignment) + '</p></section>' + window.specialistPanel(person.id) +
      receipts(person) +
      '<div class="su-work-cols"><section class="su-section"><h3>Work log</h3><ol class="su-steps">' + steps + '</ol></section>' +
      '<section class="su-section"><h3>Handoff</h3><p class="su-body">' + esc(person.handoff) + '</p>' + colleagues(person.id) +
      action('tab', 'Open work product', {cls:'su-link su-spaced', attrs:{'data-tab':'output'}}) +
      '</section></div>' + inbox(person) +
      (state.decision === 'changes' ? '<div class="su-decision-note"><strong>Requested revision</strong><p>' + esc(state.note || 'Review the work product and prepare another draft.') + '</p></div>' : '');
  }

  function workProduct(person, state) {
    const paragraphs = String(person.outputText || '').split(/\n\s*\n/).filter(Boolean).map(p => '<p>' + esc(p) + '</p>').join('');
    const auth = !!person.approval, resolved = state.decision === 'approved' || state.decision === 'changes';
    let review = '';
    if (auth) {
      review = '<section class="su-review-box"><div><div class="su-line-label">Manager review</div><h3>' + esc(person.approval.title) + '</h3><p>' + esc(person.approval.detail) + '</p></div>' +
        action('review', resolved ? 'View decision' : 'Review decision', {cls:'su-btn su-solid'}) + '</section>';
    }
    return '<article class="su-paper"><div class="su-line-label">' + icon('file',14) +
      ' Work product · ' + (state.decision === 'approved' ? 'Approved' : state.decision === 'changes' ? 'Revision requested' : 'Draft') +
      '</div><h3>' + esc(person.outputTitle) + '</h3>' + paragraphs + (person.id==='reporter'?'<a href="brooklyn-client-brief.pdf" target="_blank" rel="noopener" class="su-pdf">'+icon('file',16)+' Open client PDF</a>':'') + '</article>' + window.specialistPanel(person.id) + receipts(person) + review;
  }

  function access(person, state) {
    const currentEngine = state.engine || person.engine;
    const currentPolicy = state.permission || person.defaultPermission;
    const choices = (items, selected) => items.map(value => '<option' + (value === selected ? ' selected' : '') + '>' + esc(value) + '</option>').join('');
    return '<form data-su-access class="su-settings"><div class="su-line-label">Employee configuration</div><h3>Runtime & permissions</h3><p>Set who handles this desk’s work and which actions need your approval.</p>' +
      '<label for="su-engine">Model provider</label><select id="su-engine" name="engine">' + choices(runtimes,currentEngine) +
      '</select><label for="su-policy">Action permission</label><select id="su-policy" name="permission">' + choices(policies,currentPolicy) + '</select>' +
      '<p class="su-policy-help" id="su-policy-help">' + policyHelp(currentPolicy) + '</p>' +
      '<div class="su-settings-foot"><button type="submit" class="su-btn su-solid">Save settings</button><span>Preview settings stay in this browser.</span></div></form>';
  }

  function policyHelp(policy) {
    if (policy === 'Draft only') return 'The employee prepares work for a person to carry out.';
    if (policy === 'Approval required') return 'The employee stages actions in Needs you before execution.';
    return 'The employee can complete actions covered by the assigned role. Out-of-scope decisions go to Needs you.';
  }

  function live(text) {
    return '<div class="su-live" role="status" aria-live="polite">' + (text ? esc(text) : '') + '</div>';
  }

  function deskView() {
    const model = active;
    const person = office().person(model.id);
    if (!person) return;
    const state = office().state(person.id) || {};
    const status = stepState(person, state);
    const tabButtons = deskTabs.map(([id,label]) =>
      action('tab',label,{cls:'su-tab',attrs:{'data-tab':id,'aria-pressed':String(id===model.tab)}})
    ).join('');
    let content = model.tab === 'assignment' ? assignment(person, state) : model.tab === 'output' ? workProduct(person, state) : access(person, state);
    const head = '<div class="su-person">' + office().avatar(person,48) + '<div><b>' + esc(person.role) +
      '</b><small>' + esc(state.engine || person.engine) + ' · ' + esc(state.permission || person.defaultPermission) +
      '</small></div>' + badge(status) + '</div>';
    office().modal({eyebrow:(office().mode === 'ops' ? 'Internal operations' : 'Agency office') + ' / Employee desk',
      title:person.name,html:'<div class="su-view">' + head + '<div class="su-tabs" role="group" aria-label="Desk views">' + tabButtons + '</div>'+ live(model.notice) + content + '</div>',
      back:model.back || undefined,backLabel:model.back ? 'Back' : undefined});
  }

  function openDesk(id, back, firstTab='assignment') {
    active = {type:'desk',id,tab:firstTab==='output'?'output':'assignment',notice:'',back:typeof back === 'function' ? back : undefined};
    deskView();
  }

  function queueCards(people, resolved) {
    return people.map(person => {
      const item = person.approval, state = office().state(person.id) || {};
      const selected = active.noteId === person.id;
      const textId='su-note-' + String(person.id).replace(/[^a-zA-Z0-9_-]/g,'');
      const who = '<button type="button" class="su-who" data-su="queue-desk" data-person="' + esc(person.id) + '">' +
        office().avatar(person,32) + '<span><b>' + esc(person.name) + '</b><small>' + esc(person.shortRole || person.role) + '</small></span></button>';
      let controls = '';
      if (resolved) {
        controls = '<div class="su-closed">' + badge(stepState(person,state)) +
        (state.note ? '<p><strong>Review note</strong> ' + esc(state.note) + '</p>' : '') + action('reopen','Reopen decision',{cls:'su-link',attrs:{'data-person':person.id}}) + '</div>';
      } else if (selected) {
        controls = '<form class="su-note" data-su-revision="' + esc(person.id) + '"><label for="' + textId + '">What should change? <small>(optional)</small></label>' +
          '<textarea id="' + textId + '" name="note" maxlength="600" rows="3" placeholder="Add a note for ' + esc(person.name.split(' ')[0]) + '"></textarea><div class="su-actions"><button type="submit" class="su-btn su-solid">Return for edits</button>' +
          action('cancel-note','Cancel',{cls:'su-btn'}) + '</div></form>';
      } else {
        controls = '<div class="su-actions">' + action('approve',item.approveLabel || 'Approve', {cls:'su-btn su-solid',attrs:{'data-person':person.id}}) +
          action('changes','Request changes',{cls:'su-btn',attrs:{'data-person':person.id}}) + '</div>';
      }
      return '<article class="su-request" data-approval-for="' + esc(person.id) + '"><div class="su-queue-owner">' + who +
        '<span class="su-queue-label">' + (resolved ? 'Decision' : 'Sign-off') + '</span></div><h3>' + esc(item.title) +
        '</h3><p class="su-body">' + esc(item.detail) + '</p>' + controls + '</article>';
    }).join('');
  }

  function queueView() {
    const requesters = office().people().filter(p=>p.approval);
    const pending = requesters.filter(p => !['approved','changes'].includes((office().state(p.id)||{}).decision));
    const resolved = requesters.filter(p => !pending.includes(p));
    const showHistory = active.section === 'resolved';
    const items = showHistory ? resolved : pending;
    const summary = office().mode === 'ops' ? 'Internal operations' : 'Agency office';
    const toggle = (id,label,n) => action('queue-tab',label + ' (' + n + ')',{cls:'su-tab',attrs:{'data-tab':id,'aria-pressed':String(active.section === id)}});
    const body = items.length ? queueCards(items, showHistory) : '<div class="su-empty"><div class="su-empty-icon">' + icon('check',22) + '</div><h3>' +
      (showHistory ? 'No decisions yet' : 'You’re caught up') + '</h3><p>' +
      (showHistory ? 'Your decisions will appear here as you review requests.' : 'There are no pending requests in this office.') + '</p></div>';
    office().modal({eyebrow:summary + ' / Manager inbox',title:'Needs you',variant:'drawer',back:active.back || undefined,backLabel:active.back ? 'Employee desk' : undefined,
      html:'<div class="su-view su-queue"><p class="su-intro">Review the decisions your team has handed to you.</p><div class="su-tabs" role="group" aria-label="Approval status">' +
        toggle('pending','Pending',pending.length) + toggle('resolved','Resolved',resolved.length) + '</div>'+live(active.notice) +
        '<div class="su-queue-list">' + body + '</div><p class="su-caption">Decisions update this preview. External actions are simulated.</p></div>'});
  }

  function openApprovals(back, section='pending') {
    active = {type:'queue',section:section === 'resolved' ? 'resolved' : 'pending',notice:'',noteId:null,back:typeof back==='function' ? back : undefined};
    queueView();
  }

  function returnDesk(model) {
    const snapshot = {...model,notice:''};
    return () => { active={...snapshot};deskView(); };
  }

  function decide(id, decision, note='') {
    const person=office().person(id);
    if (!person?.approval) return;
    const current=office().state(id)||{};
    if (['approved','changes'].includes(current.decision)) return;
    office().update(id,{decision,note});
    active.noteId = null;
    active.notice = decision==='approved' ? 'Approved · ' + person.approval.title : 'Returned to ' + person.name + ' for edits.';
    queueView();
  }

  document.addEventListener('click', event=>{
    const button=event.target.closest('button[data-su]');
    if (!button || !active) return;
    const cmd=button.dataset.su, id=button.dataset.person;
    if (active.type==='desk') {
      if (cmd==='tab'){
        if(!deskTabs.some(([key])=>key===button.dataset.tab))return;
        active.tab=button.dataset.tab;active.notice='';deskView();
      } else if(cmd==='colleague'||cmd==='delivered'){
        openDesk(id,returnDesk(active),cmd==='delivered'?'output':'assignment');
      } else if(cmd==='receipt')office().openEvidence(Number(button.dataset.pinIndex),returnDesk(active));
      else if(cmd==='grid')office().openGrid(returnDesk(active));
      else if(cmd==='review'){
        const decision = (office().state(active.id)||{}).decision;
        openApprovals(returnDesk(active),['approved','changes'].includes(decision)?'resolved':'pending');
      }
    } else if(active.type==='queue'){
      if(cmd==='queue-tab'){active.section=button.dataset.tab;active.notice='';active.noteId=null;queueView();}
      else if(cmd==='queue-desk'){
        const before={...active,notice:'',noteId:null};
        openDesk(id,()=>{active={...before};queueView();});
      } else if(cmd==='reopen'){
        if(!office().person(id)?.approval)return;
        office().update(id,{decision:'pending',note:''});active.section='pending';active.noteId=null;active.notice='Decision reopened for review.';queueView();
      }
      else if(cmd==='approve')decide(id,'approved');
      else if(cmd==='changes'){
        active.noteId=id;active.notice='';queueView();
        requestAnimationFrame(()=>document.querySelector('[data-su-revision] textarea')?.focus());
      } else if(cmd==='cancel-note'){active.noteId=null;queueView();}
    }
  });

  document.addEventListener('change',event=>{
    if(event.target.id==='su-policy'){
      const help=document.getElementById('su-policy-help');
      if(help)help.textContent=policyHelp(event.target.value);
    }
  });
  document.addEventListener('submit',event=>{
    const form=event.target;
    if(!active)return;
    if(form.matches('form[data-su-access]') && active.type==='desk'){
      event.preventDefault();
      const data=new FormData(form), engine=data.get('engine'), permission=data.get('permission');
      if(!runtimes.includes(engine)||!policies.includes(permission))return;
      office().update(active.id,{engine,permission});
      active.notice='Settings saved for ' + office().person(active.id).name + '.';
      deskView();
    }else if(form.matches('form[data-su-revision]') && active.type==='queue'){
      event.preventDefault();
      decide(form.dataset.suRevision,'changes',String(new FormData(form).get('note')||'').trim().slice(0,600));
    }
  });
  window.StaffUI = {openDesk,openApprovals};
})();
