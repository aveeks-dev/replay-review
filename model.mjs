const teams = new Set(['HOME', 'AWAY']);
const actions = new Set(['start', 'made', 'miss', 'offensive rebound', 'defensive rebound', 'turnover']);
const opponent = team => team === 'HOME' ? 'AWAY' : 'HOME';

function clockSeconds(clock) {
  if (typeof clock !== 'string') return null;
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(clock);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * Replay a single period in recorded order. Each result reports possession
 * immediately after its event. A missed shot leaves the ball loose.
 * Conflicting rows do not change basketball state or the accepted clock.
 */
export function review(events) {
  let possession = 'UNKNOWN';
  let shootingTeam;
  let lastClock = Infinity;
  let started = false;

  return events.map(event => {
    const { clock, team, type } = event ?? {};
    const report = (status, detail, inserts = []) => ({status, possession, detail, inserts});
    const time = clockSeconds(clock);
    if (time === null) return report('conflict', 'Clock must use minutes and seconds, such as 9:04.');
    if (time > lastClock) return report('conflict', 'Clock increased after the previous accepted event.');
    if (!teams.has(team)) return report('conflict', 'Unknown team. Use HOME or AWAY.');
    if (!actions.has(type)) return report('conflict', 'Unrecognized event type.');

    const accept = (status, detail, inserts) => {
      lastClock = time;
      started = true;
      return report(status, detail, inserts);
    };

    if (type === 'start') {
      if (started) return report('conflict', 'A start can only set possession before play begins.');
      possession = team;
      return accept('verified', `${team} starts with the ball.`);
    }

    if (type === 'offensive rebound' || type === 'defensive rebound') {
      const offense = type === 'offensive rebound' ? team : opponent(team);
      if (possession === 'LOOSE') {
        if (shootingTeam !== offense) {
          return report('conflict', `${team} cannot record a ${type} after a ${shootingTeam} miss.`);
        }
        possession = team;
        shootingTeam = undefined;
        return accept('verified', `${team} controls the ball after the rebound.`);
      }
      if (possession !== 'UNKNOWN' && possession !== offense) {
        return report('conflict', `This rebound implies a ${offense} miss, but ${possession} had the ball.`);
      }
      const inserts = [];
      const opening = possession === 'UNKNOWN';
      if (opening) inserts.push({clock, team:offense, type:'start'});
      inserts.push({clock, team:offense, type:'miss'});
      possession = team;
      return accept('inferred', `${opening ? `Inferred initial ${offense} possession. ` : ''}Inferred an unlogged ${offense} miss from the rebound type.`, inserts);
    }

    let inference;
    let insertedEvent;
    if (possession === 'UNKNOWN') {
      inference = `Inferred initial ${team} possession from the first action.`;
      insertedEvent = {clock, team, type:'start'};
    } else if (possession === 'LOOSE') {
      const rebound = team === shootingTeam ? 'offensive' : 'defensive';
      inference = `Inferred ${team} control after a missing ${rebound} rebound.`;
      insertedEvent = {clock, team, type:`${rebound} rebound`};
    } else if (possession !== team) {
      const action = type === 'turnover' ? 'turned it over' : type === 'miss' ? 'missed a shot' : 'scored';
      return report('conflict', `${team} ${action} while ${possession} had possession.`);
    }

    shootingTeam = type === 'miss' ? team : undefined;
    possession = type === 'miss' ? 'LOOSE' : opponent(team);
    const transition = type === 'miss'
      ? `${team} misses. The ball is loose.`
      : type === 'made'
        ? `${team} scores. ${possession} gets the ball.`
        : `${team} turns it over. ${possession} gets the ball.`;
    return accept(inference ? 'inferred' : 'verified', inference ? `${inference} ${transition}` : transition, insertedEvent ? [insertedEvent] : []);
  });
}

/** Project the accepted timeline into a feed and record each hypothetical edit. */
export function proposeRepair(events, findings = review(events)) {
  const changes = [];
  const feed = [];
  findings.forEach((finding, index) => {
    const row = index + 1;
    if (finding.status === 'conflict') {
      changes.push({action:'exclude', row, event:events[index], reason:finding.detail});
      return;
    }
    for (const event of finding.inserts) {
      changes.push({action:'insert before', row, event, reason:finding.detail});
      feed.push(event);
    }
    feed.push(events[index]);
  });
  return {changes, feed};
}

// Test one event label without editing the supplied data. Compare every
// downstream finding, including changes to inferred steps and explanations.
export const eventTypes = Object.freeze([...actions]);

export function testCall(events, index, type) {
  const source = events[index];
  if (!Number.isInteger(index) || index < 0 || !source || !teams.has(source.team) ||
      clockSeconds(source.clock) === null || !actions.has(type) || source.type === type) {
    throw new RangeError('Choose a timed team event and a different event type.');
  }
  const candidate = events.slice();
  candidate[index] = {...source, type};
  const original = review(events);
  const proposed = review(candidate);
  const changes = [];
  for (let i = index; i < events.length; i++) {
    const before = original[i], after = proposed[i];
    if (i === index || before.status !== after.status || before.possession !== after.possession ||
        before.detail !== after.detail || JSON.stringify(before.inserts) !== JSON.stringify(after.inserts)) {
      changes.push({row:i+1, before, after});
    }
  }
  return {row:index+1, replacement:candidate[index], changes};
}

export function editableRows(events) {
  return events.flatMap((event,index) =>
    teams.has(event?.team) && clockSeconds(event.clock) !== null ? [index] : []);
}
