import test from 'node:test';
import assert from 'node:assert/strict';
import {review, proposeRepair, testCall, editableRows, eventTypes} from './model.mjs';

const events = (...rows) => rows.map(([clock, team, type]) => ({clock,team,type}));
const states = results => results.map(({status,possession}) => [status,possession]);

test('checks normal change of possession, including same-clock rebound', () => {
  assert.deepEqual(states(review(events(
    ['12:00','HOME','start'],
    ['11:52','HOME','miss'],
    ['11:52','HOME','offensive rebound'],
    ['11:40','HOME','made'],
    ['11:31','AWAY','miss'],
    ['11:30','HOME','defensive rebound'],
    ['11:24','HOME','turnover']
  ))), [
    ['verified','HOME'],['verified','LOOSE'],['verified','HOME'],
    ['verified','AWAY'],['verified','LOOSE'],['verified','HOME'],['verified','AWAY']
  ]);
});

test('explains inferred initial possession, missing rebound, and missing miss', () => {
  const result = review(events(
    ['9:50','HOME','miss'],
    ['9:40','AWAY','turnover'],
    ['9:23','HOME','offensive rebound'],
    ['9:15','HOME','miss'],
    ['9:08','HOME','made']
  ));
  assert.deepEqual(states(result), [
    ['inferred','LOOSE'],['inferred','HOME'],['inferred','HOME'],
    ['verified','LOOSE'],['inferred','AWAY']
  ]);
  assert.match(result[0].detail,/initial HOME possession/);
  assert.match(result[1].detail,/missing defensive rebound/);
  assert.match(result[2].detail,/unlogged HOME miss/);
  assert.match(result[4].detail,/missing offensive rebound/);
});

test('invalid rows preserve the accepted clock and possession', () => {
  const result = review(events(
    ['12:00','HOME','start'],
    ['11:30','HOME','miss'],
    ['11:00','AWAY','offensive rebound'],
    ['11:20','AWAY','defensive rebound'],
    ['11:25','AWAY','made'],
    ['11:11','HOME','turnover'],
    ['11:01','HOME','start'],
    ['10:60','AWAY','made'],
    ['10:52','OTHER','made'],
    ['10:47','AWAY','timeout'],
    ['0:00','AWAY','made']
  ));
  assert.deepEqual(states(result), [
    ['verified','HOME'],['verified','LOOSE'],['conflict','LOOSE'],
    ['verified','AWAY'],['conflict','AWAY'],['conflict','AWAY'],
    ['conflict','AWAY'],['conflict','AWAY'],['conflict','AWAY'],
    ['conflict','AWAY'],['verified','HOME']
  ]);
});

test('empty review and missing initial event data produce stable results', () => {
  assert.deepEqual(review([]), []);
  assert.deepEqual(states(review([undefined, ...events(
    ['8:05','AWAY','defensive rebound'],
    ['8:00','AWAY','turnover'],
    ['7:58','AWAY','defensive rebound']
  )])), [
    ['conflict','UNKNOWN'],['inferred','AWAY'],['verified','HOME'],['inferred','AWAY']
  ]);
});

test('audit repair reproduces the accepted possessions without inferred transitions', () => {
  const original = events(
    ['10:11','AWAY','defensive rebound'],
    ['10:05','AWAY','miss'],
    ['10:06','AWAY','made'],
    ['9:50','HOME','turnover'],
    ['9:48','AWAY','offensive rebound'],
  );
  const preserved = structuredClone(original);
  const findings = review(original);
  const {changes, feed} = proposeRepair(original, findings);
  assert.deepEqual(original, preserved);
  assert.deepEqual(changes.map(({ action, row, event }) => [action,row,event.type]), [
    ['insert before',1,'start'], ['insert before',1,'miss'], ['exclude',3,'made'],
    ['insert before',4,'defensive rebound'], ['insert before',5,'miss'],
  ]);
  const repaired = review(feed);
  assert(repaired.every(row => row.status === 'verified'));
  const inserted = new Set(changes.filter(change => change.action === 'insert before').map(change => change.event));
  assert.deepEqual(repaired.filter((_, index) => !inserted.has(feed[index])).map(row => row.possession),
    findings.filter(row => row.status !== 'conflict').map(row => row.possession));
  assert.deepEqual(proposeRepair(feed).changes, []);
});

test('repair produces a stable feed for every three-event combination', () => {
  const kinds = ['start','made','miss','offensive rebound','defensive rebound','turnover'];
  const candidates = kinds.flatMap(type => ['HOME','AWAY'].map(team => ({team,type})));
  for (const a of candidates) for (const b of candidates) for (const c of candidates) {
    const original = [a,b,c].map((event,index) => ({...event,clock:`9:0${3-index}`}));
    const {feed} = proposeRepair(original);
    assert.deepEqual(proposeRepair(feed).changes, []);
  }
});

test('correcting a rebound can move the conflict to the next shot', () => {
  const source = events(['11:05','AWAY','made'], ['10:56','AWAY','offensive rebound'], ['10:48','HOME','made']);
  source[1].eventId = 125;
  const saved = structuredClone(source);
  const scenario = testCall(source,1,'defensive rebound');
  assert.deepEqual(source,saved);
  assert.equal(scenario.replacement.eventId,125);
  assert.deepEqual(scenario.changes.map(c=>[c.row,c.before.status,c.after.status]),
    [[2,'conflict','inferred'],[3,'verified','conflict']]);
  assert.deepEqual(scenario.changes[0].after.inserts,[{clock:'10:56',team:'HOME',type:'miss'}]);
  assert.equal(scenario.changes[1].after.possession,'AWAY');
});

test('review skips malformed rows and refuses invalid substitutions', () => {
  const feed = [null, [], {team:'HOME',clock:'8:60'}, {team:'HOME',clock:'1:00',type:'made'}];
  assert.deepEqual(editableRows(feed),[3]);
  for(const i of [-1,0,1,2,4,3.1]) assert.throws(()=>testCall(feed,i,'start'),RangeError);
  for(const type of ['made','dunk']) assert.throws(()=>testCall(feed,3,type),RangeError);
});

test('every substitution reports exactly the changed findings, even if possession stays the same', () => {
  const source = events(['9:10','HOME','start'],['9:00','HOME','miss'],['8:50','AWAY','made'],
    ['8:45','HOME','turnover'],['8:40','AWAY','defensive rebound']);
  const before = review(source);
  for (const index of editableRows(source)) for (const type of eventTypes) {
    if (type === source[index].type) continue;
    const {changes} = testCall(source,index,type);
    const after = review(source.map((e,i)=>i===index?{...e,type}:e));
    assert.deepEqual(changes.map(c=>c.row), after.flatMap((f,i)=>
      i===index||JSON.stringify(f)!==JSON.stringify(before[i])?[i+1]:[]));
    for (const change of changes) assert.deepEqual(change.after,after[change.row-1]);
  }
});
