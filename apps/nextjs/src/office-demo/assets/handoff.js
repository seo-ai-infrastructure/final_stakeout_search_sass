(() => {
  'use strict';

  const stories = {
    agency: {
      journey: 'Brooklyn scan to client brief',
      steps: [
        { owner: 'manager', action: 'Routes the Brooklyn scan', detail: 'The manager asks the audit desk to compare the local result and the AI Overview for the same keyword.' },
        { owner: 'analyst', action: 'Checks two neighboring pins', detail: 'Both pins held local #1. Google showed an AI Overview at only one of them.', pins: [[15, 'R4 · C1'], [16, 'R4 · C2']] },
        { owner: 'researcher', action: 'Verifies the AI-only result', detail: 'At R5 · C1 the firm appeared first among ten AI cards. The phone captured no local pack.', pins: [[20, 'R5 · C1']] },
        { owner: 'reporter', action: 'Prepares the client handoff', detail: 'The reporter brings the three receipts into one brief and flags it for an agency decision.', decision: true }
      ]
    },
    performance: {
      journey: 'Search traffic to form experiment',
      steps: [
        {owner:'data-scientist',action:'Compares the three data sources',detail:'Nina finds more mobile organic sessions but a lower qualified submission rate on two pages in the illustrative Lakeland account. Her desk keeps listing interactions separate.'},
        {owner:'cro',action:'Finds the drop after form start',detail:'Leah checks the water heater form: 40 sessions started and 8 qualified. She prepares a field-length experiment and a measurable outcome.'},
        {owner:'cro',action:'Requests a decision on the test',detail:'Open Needs you to review the experiment. Approval hands the measurement plan back to Nina.',decision:true}
      ]
    },
    ops: {
      journey: 'Queue alert to owner decision',
      steps: [
        { owner: 'ops-manager', action: 'Routes an incoming alert', detail: 'A sample queue alert arrives at the manager’s desk. Fleet gets the investigation.' },
        { owner: 'fleet', action: 'Checks the capture queue', detail: 'The engineer compares the sample queue event with the state of the assigned device.' },
        { owner: 'fleet', action: 'Stages a diagnostic for review', detail: 'The engineer leaves the proposed diagnostic in Needs you. The owner can approve it for the demo runbook or return it with changes.', decision: true }
      ]
    }
  };

  const iconPaths = {
    play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8 5v14m8-14v14" stroke-width="3.5"/>',
    next: '<path d="m6.5 6 9 6-9 6z" fill="currentColor" stroke="none"/><path d="M18 6v12" stroke-width="2.2"/>',
    close: '<path d="m6 6 12 12m0-12L6 18"/>',
    pin: '<path d="M18 10c0 4-6 10-6 10S6 14 6 10a6 6 0 1 1 12 0Z"/><circle cx="12" cy="10" r="2"/>',
    review: '<path d="M5 4h14v15H9l-4 3z"/><path d="m8 12 3 3 5-6"/>'
  };
  const icon = (name, size=15) => '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + iconPaths[name] + '</svg>';
  const host = () => document.getElementById('handoff-player');
  const api = () => window.TeamOffice;
  const stepTime = 8200;
  let mode = null, index = -1, playing = false, timer = null, due = 0, remaining = stepTime;
  const escape = value => api().esc(value);
  let agencyStory='performance';
  const story = () => stories[mode==='agency'?agencyStory:mode];

  function suspend() {
    if (timer === null) return;
    clearTimeout(timer);
    remaining = Math.max(0, due - Date.now());
    timer = null;
  }

  function blocked() {
    return !host() || document.hidden || api().mode !== mode ||
      (typeof api().isModalOpen === 'function' ? api().isModalOpen() : !!document.querySelector('dialog[open]'));
  }

  function syncTimer() {
    if (!playing || index < 0 || blocked()) {
      suspend();
      return;
    }
    if (timer !== null) return;
    due = Date.now() + remaining;
    timer = setTimeout(() => {
      timer = null;
      if (blocked()) return;
      setStep(index + 1);
    }, Math.max(1, remaining));
  }

  function render() {
    const node = host();
    if (!node || !story()) return;
    const focusAction = node.contains(document.activeElement) ? document.activeElement.dataset.hoAction : null;
    const replayLabel = 'Replay a handoff';
    if (index < 0) {
      const choices = mode==='agency'?['performance','agency']:['ops'];
      node.innerHTML='<div class="ho-picks">'+choices.map(key=>'<button type="button" class="ho-launch" data-ho-action="replay" data-story="'+key+'"><span class="ho-launch-icon">'+icon('play',16)+'</span><span><strong>'+stories[key].journey+'</strong><small>Replay team handoff</small></span></button>').join('')+'</div>';
    } else {
      const s = story().steps[index];
      const person = api().person(s.owner), name = person?.name || s.owner;
      const atEnd = index === story().steps.length - 1;
      const controls = '<div class="ho-controls">' +
        (!atEnd ? '<button type="button" class="ho-icon" data-ho-action="toggle" aria-label="' + (playing?'Pause':'Resume') + ' replay" title="' + (playing?'Pause':'Resume') + ' replay">' + icon(playing?'pause':'play') + '</button><button type="button" class="ho-icon" data-ho-action="next" aria-label="Next handoff step" title="Next handoff step">' + icon('next') + '</button>' : '<button type="button" class="ho-again" data-ho-action="replay">Replay</button>') +
        '<button type="button" class="ho-icon" data-ho-action="stop" aria-label="Close replay" title="Close replay">' + icon('close') + '</button></div>';
      const links = (s.pins || []).map(([pin,label]) => '<button type="button" class="ho-pin" data-ho-action="evidence" data-ho-pin="' + pin + '">' + icon('pin',13) + label + '</button>').join('');
      node.innerHTML = '<div class="ho-panel"><div class="ho-line"><span class="ho-eyebrow">Handoff replay · ' + (index + 1) + ' / ' + story().steps.length + '</span>' + controls + '</div><div class="ho-progress" aria-hidden="true">' + story().steps.map((_,i) => '<i class="' + (i<=index?'ho-on':'') + '"></i>').join('') + '</div>' +
        '<div class="ho-story" aria-live="polite"><strong>' + s.action + '</strong><p>' + s.detail + '</p></div><div class="ho-links"><button type="button" class="ho-owner" data-ho-action="desk">' + escape(name) + '’s desk</button>' + links +
        (s.decision ? '<button type="button" class="ho-pin" data-ho-action="approval">' + icon('review',14) + 'Needs you</button>' : '') + '</div></div>';
    }
    if (focusAction) {
      const available = [...node.querySelectorAll('[data-ho-action]')];
      const target = available.find(el => el.dataset.hoAction === focusAction) || available[0];
      target?.focus({preventScroll:true});
    }
  }

  function setStep(next) {
    suspend();
    index = Math.min(next, story().steps.length - 1);
    remaining = stepTime;
    if (index === story().steps.length - 1) playing = false;
    api().selectOwner(story().steps[index].owner);
    render();
    syncTimer();
  }

  function reset() {
    suspend();
    const wasActive = index !== -1;
    index = -1;
    playing = false;
    mode = api()?.mode ?? null;
    remaining = stepTime;
    if (wasActive && api()) api().selectOwner(null);
    render();
  }

  function mount() {
    if (api().mode !== mode || !story()) {
      reset();
      return;
    }
    render();
    syncTimer();
  }

  document.addEventListener('click', e => {
    const button = e.target.closest('#handoff-player [data-ho-action]');
    if (!button) return;
    const action = button.dataset.hoAction;
    if (action === 'replay') { if(mode==='agency' && ['agency','performance'].includes(button.dataset.story))agencyStory=button.dataset.story; playing=true; setStep(0); return; }
    if (action === 'stop') { reset(); return; }
    if (index < 0) return;
    if (action === 'next') { setStep(index+1); return; }
    if (action === 'toggle') { playing=!playing; syncTimer(); render(); return; }
    if (action === 'desk' || action === 'approval' || action === 'evidence') {
      suspend();
      if (action === 'desk') window.StaffUI.openDesk(story().steps[index].owner);
      else if (action === 'approval') window.StaffUI.openApprovals();
      else api().openEvidence(Number(button.dataset.hoPin),() => api().close());
      syncTimer();
    }
  });

  document.addEventListener('visibilitychange',syncTimer);
  window.addEventListener('pagehide',suspend);
  window.addEventListener('pageshow',() => { if (api()) syncTimer(); });
  new MutationObserver(() => { if (api()) syncTimer(); }).observe(document.documentElement,{subtree:true,attributes:true,attributeFilter:['open']});
  window.HandoffUI = {mount,reset};
})();
