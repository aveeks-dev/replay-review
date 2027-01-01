import { review, proposeRepair, testCall, editableRows, eventTypes } from './model.mjs?v=3';

const sample = [
  {clock:'12:00',team:'HOME',type:'start'},
  {clock:'11:51',team:'HOME',type:'miss'},
  {clock:'11:47',team:'HOME',type:'offensive rebound'},
  {clock:'11:41',team:'HOME',type:'made'},
  {clock:'11:24',team:'AWAY',type:'miss'},
  {clock:'11:17',team:'HOME',type:'turnover'},
  {clock:'11:05',team:'AWAY',type:'made'},
  {clock:'10:56',team:'AWAY',type:'offensive rebound'},
  {clock:'10:48',team:'HOME',type:'made'}
];
const el = id => document.getElementById(id);
let events = [];
let findings = [];
let selectedEvent = 0;
let repair = { changes:[], feed:[] };
const possessionCodes = { HOME: 'H', AWAY: 'A', LOOSE: 'L', UNKNOWN: '?' };

function element(tag, content, className) {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}

function describeEvent(event) {
  const fields = [event?.clock, event?.team, event?.type];
  return fields.filter(value => typeof value === 'string').join(' · ') || 'Invalid event';
}

function selectEvent(index) {
  selectedEvent = index;
  for (const [buttonIndex, button] of [...el('trace').children].entries()) {
    button.setAttribute('aria-pressed', String(buttonIndex === index));
  }
  const finding = findings[index];
  el('inspection').textContent = finding
    ? `Event ${index + 1} · ${describeEvent(events[index])}. ${finding.detail} Possession: ${finding.possession}.`
    : '';
}

function renderTrace() {
  el('trace').replaceChildren(...findings.map((finding, index) => {
    const button = element('button', possessionCodes[finding.possession], finding.status);
    button.type = 'button';
    button.setAttribute('aria-label', `Event ${index + 1}, ${describeEvent(events[index])}, ${finding.status}`);
    button.addEventListener('click', () => selectEvent(index));
    return button;
  }));
  selectEvent(selectedEvent);
}

function render() {
  const categories = ['verified','inferred','conflict'];
  el('stats').replaceChildren(...categories.map(status => element('span',
    `${findings.filter(item => item.status === status).length} ${status}`, `badge ${status}`)));
  const list = findings.flatMap((item, index) => {
    if (el('issues').checked && item.status === 'verified') return [];
    const event = events[index] ?? {};
    const row = element('li', '');
    row.dataset.row = index + 1;
    row.append(element('time',typeof event.clock === 'string' ? event.clock : '—'), element('strong',
      [event.team, event.type].filter(value => typeof value === 'string').join(' · ') || 'Invalid event'),
      element('span',item.status,`badge ${item.status}`),
      element('p',`${item.detail} Possession: ${item.possession ?? 'Unknown'}.`));
    return [row];
  });
  if (!list.length) list.push(element('li','No matching events.'));
  el('timeline').replaceChildren(...list);
}

function renderRepair() {
  repair = proposeRepair(events, findings);
  const count = repair.changes.length;
  el('repair-count').textContent = count ? `· ${count} ${count === 1 ? 'change' : 'changes'}` : '';
  el('download-repair').disabled = findings.length === 0;
  el('repair-changes').replaceChildren(...repair.changes.map(change => {
    const row = element('li', '');
    const label = change.action === 'exclude' ? `Exclude row ${change.row}` : `Insert before row ${change.row}`;
    row.append(element('strong', label), element('span', describeEvent(change.event)));
    return row;
  }));
  if (!count) el('repair-changes').append(element('li', 'No proposed changes.'));
}

function downloadRepair() {
  download({version:2, original:events, ...repair}, 'replay-review-audit.json');
}

function download(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2) + '\n'], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function analyze() {
  try {
    const parsed = JSON.parse(el('feed').value);
    if (!Array.isArray(parsed) || !parsed.length || parsed.length > 500) {
      throw new Error('Enter an array of 1–500 events.');
    }
    const result = review(parsed);
    events = parsed;
    findings = result;
    el('error').textContent = '';
  } catch (error) {
    events = [];
    findings = [];
    el('error').textContent = error.message;
  }
  setStale(false);
  setupScenario();
  selectedEvent = 0;
  renderTrace();
  render();
  renderRepair();
}

function restore() {
  el('feed').value = '[\n' + sample.map(event => '  ' + JSON.stringify(event)).join(',\n') + '\n]';
  el('issues').checked = false;
  analyze();
}
function setStale(stale) {
  for (const id of ['timeline','stats','repair']) el(id).hidden = stale;
  document.querySelector('.trace').hidden = stale;
  el('issues').disabled = stale;
}
el('feed').addEventListener('input', () => {
  el('error').textContent = 'Feed edited. Analyze it to refresh the timeline and downloads.';
  setStale(true);
  el('scenario').hidden = true;
  el('download-repair').disabled = true;
});
el('run').addEventListener('click', analyze);
el('reset').addEventListener('click', restore);
el('issues').addEventListener('change', render);
el('download-repair').addEventListener('click', downloadRepair);

const sourceRow = el('source-row');
const alternative = el('alternative');
let scenario;

function setupScenario() {
  const choices = editableRows(events);
  el('scenario').hidden = choices.length === 0;
  scenario = null;
  if (!choices.length) return;
  sourceRow.replaceChildren(...choices.map(i=>new Option(
    '#'+(i+1)+' · '+events[i].clock+' · '+events[i].team, String(i))));
  const conflict = choices.find(i=>findings[i].status==='conflict');
  sourceRow.value = String(conflict ?? choices.find(i=>findings[i].status==='inferred') ?? choices[0]);
  chooseEvent();
}

function chooseEvent() {
  const current = events[Number(sourceRow.value)].type;
  alternative.replaceChildren(...eventTypes.filter(type=>type!==current).map(type=>new Option(type,type)));
  alternative.value = current==='offensive rebound' ? 'defensive rebound'
    : current==='defensive rebound' ? 'offensive rebound'
    : current==='miss' ? 'made' : 'miss';
  compareCall();
}

function findingCard(title, event, finding) {
  const card = element('div','','finding');
  card.append(element('small',title), element('span',finding.status,'badge '+finding.status),
    element('strong',describeEvent(event)), element('p',finding.detail));
  card.append(element('b','Ball after event · '+finding.possession));
  return card;
}

function compareCall() {
  scenario = testCall(events,Number(sourceRow.value),alternative.value);
  const later = scenario.changes.length-1;
  el('impact').textContent = later
    ? 'Changing row '+scenario.row+' affects '+later+' later '+(later===1?'event':'events')+'.'
    : 'Only row '+scenario.row+' changes. Later findings stay the same.';
  const [first, next] = scenario.changes;
  if (later===1 && first.before.status==='conflict' && first.after.status!=='conflict' &&
      next.before.status!=='conflict' && next.after.status==='conflict') {
    el('impact').textContent = 'The conflict moves from row '+first.row+' to row '+next.row+'.';
  }
  el('changes').scrollTop = 0;
  el('changes').replaceChildren(...scenario.changes.map(({row,before,after})=>{
    const group = element('section','','pair');
    const original = events[row-1];
    group.append(element('h3','Row '+row+(row===scenario.row?' · Changed call':' · Later event')),
      findingCard('Original',original,before),
      findingCard('What if',row===scenario.row?scenario.replacement:original,after));
    return group;
  }));
}
sourceRow.addEventListener('change',chooseEvent);
alternative.addEventListener('change',compareCall);
el('download-comparison').addEventListener('click',()=>{
  if (scenario && !el('scenario').hidden)
    download({version:1, original:events, hypothetical:scenario},'replay-review-comparison.json');
});
restore();
