import { review, proposeRepair } from './model.mjs';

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
  const blob = new Blob([JSON.stringify({version:1, ...repair}, null, 2) + '\n'], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'replay-review-audit.json';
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
el('run').addEventListener('click', analyze);
el('reset').addEventListener('click', restore);
el('issues').addEventListener('change', render);
el('download-repair').addEventListener('click', downloadRepair);
restore();
