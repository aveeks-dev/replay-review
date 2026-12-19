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
    const report = (status, detail) => ({status, possession, detail});
    const time = clockSeconds(clock);
    if (time === null) return report('conflict', 'Clock must use minutes and seconds, such as 9:04.');
    if (time > lastClock) return report('conflict', 'Clock increased after the previous accepted event.');
    if (!teams.has(team)) return report('conflict', 'Unknown team. Use HOME or AWAY.');
    if (!actions.has(type)) return report('conflict', 'Unrecognized event type.');

    const accept = (status, detail) => {
      lastClock = time;
      started = true;
      return report(status, detail);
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
      possession = team;
      return accept('inferred', `Inferred an unlogged ${offense} miss from the rebound type.`);
    }

    let inference;
    if (possession === 'UNKNOWN') {
      inference = `Inferred initial ${team} possession from the first action.`;
    } else if (possession === 'LOOSE') {
      const rebound = team === shootingTeam ? 'offensive' : 'defensive';
      inference = `Inferred ${team} control after a missing ${rebound} rebound.`;
    } else if (possession !== team) {
      return report('conflict', `${team} recorded a ${type} while ${possession} had possession.`);
    }

    shootingTeam = type === 'miss' ? team : undefined;
    possession = type === 'miss' ? 'LOOSE' : opponent(team);
    const transition = type === 'miss'
      ? `${team} misses. The ball is loose.`
      : type === 'made'
        ? `${team} scores. ${possession} gets the ball.`
        : `${team} turns it over. ${possession} gets the ball.`;
    return accept(inference ? 'inferred' : 'verified', inference ? `${inference} ${transition}` : transition);
  });
}
