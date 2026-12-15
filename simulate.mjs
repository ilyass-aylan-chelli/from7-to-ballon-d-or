// Harnais de simulation pour vérifier l'équilibrage du moteur.
import { createCareer, getNextStep, resolveEventChoice, applyTrainingChoice, startNextSeason, getCareerAge, getCurrentPhase, retirePlayer } from '../js/core/season.js';
import { startKeyMatch, chooseMatchOption } from '../js/core/match.js';
import { acceptOffer } from '../js/core/market.js';
import { getCurrentClub, getMarketScore } from '../js/core/clubs.js';
import { POSITION_KEYS } from '../js/core/constants.js';
import { EVENT_BY_ID } from '../js/data/events.js';

function randomInput(rng, pos = null, nat = 'FR') {
  const positions = POSITION_KEYS;
  const main = pos || positions[Math.floor(rng() * positions.length)];
  const sec = positions[Math.floor(rng() * positions.length)];
  const year = 2019;
  return {
    firstName: 'Test', lastName: 'Joueur', birthDate: `${year}-03-15`,
    nationality: nat, secondNationality: '', birthCity: 'Lyon',
    height: 178, foot: rng() < 0.7 ? 'right' : 'left', mainPosition: main,
    secondaryPosition: sec === main ? '' : sec, preferredNumber: 10
  };
}

export function playCareer({ rng = Math.random, pos = null, nat = 'FR', policy = 'smart', verbose = false, maxAge = 39 } = {}) {
  let state = createCareer(randomInput(rng, pos, nat), rng);
  let safety = 0;
  while (!state.career.retired && safety < 2000) {
    safety++;
    if (state.career.phase === 'in_season') {
      const step = getNextStep(state);
      if (!step) break;
      if (step.type === 'training') {
        let focusId = step.focusIds[step.focusIds.length - 1];
        if (!state.player.injury) {
          if (policy === 'smart') focusId = state.player.fatigue > 65 ? step.focusIds[step.focusIds.length - 1] : step.focusIds[0];
          else focusId = step.focusIds[Math.floor(rng() * (step.focusIds.length - 1))];
        }
        applyTrainingChoice(state, focusId, rng);
      } else if (step.type === 'event') {
        const ev = EVENT_BY_ID[step.eventId];
        let idx = 0;
        if (policy === 'smart') {
          // Choisir l'option avec le meilleur effet total estimé (approximation simple).
          const score = (opt) => {
            const b = opt.success || opt.effects || {};
            const eff = b.effects || b;
            let s = 0;
            for (const [k, v] of Object.entries(eff)) {
              if (typeof v !== 'number') continue;
              if (['coachTrust', 'morale', 'reputation', 'form', 'studies', 'familySupport', 'teammateTrust', 'socialFollowers'].includes(k)) s += v * 0.4;
              if (k === 'fatigue') s -= v * 0.25;
            }
            return s;
          };
          let best = -Infinity;
          ev.options.forEach((o, i) => { const sc = score(o) + (o.agent ? 25 * (o.agent.quality / 100) : 0); if (sc > best) { best = sc; idx = i; } });
          if (ev.id === 'agent_first') idx = 2;
        } else idx = Math.floor(rng() * ev.options.length);
        resolveEventChoice(state, idx, rng);
      } else if (step.type === 'match') {
        const res = startKeyMatch(state, step.id, rng);
        let guard = 0;
        while (state.career.liveMatch && state.career.liveMatch.status === 'live' && guard < 10) {
          guard++;
          const lm = state.career.liveMatch;
          const opts = lm.currentDecision.options;
          let idx;
          if (policy === 'smart') {
            const p = state.player;
            const sc = opts.map(o => {
              if (o.tone === 'safe') return 1;
              if (o.tone === 'risky') return p.ovr > 65 ? 2 : 0.5;
              return 1.5;
            });
            idx = sc.indexOf(Math.max(...sc));
          } else idx = Math.floor(rng() * opts.length);
          chooseMatchOption(state, idx, rng);
        }
      } else break;
    } else if (state.career.phase === 'offseason') {
      const age = getCareerAge(state);
      if (age >= maxAge) break;
      // Choisir la meilleure offre (plus haut niveau, sauf si l'offre actuelle est un renouvellement correct).
      const offers = (state.career.offers || []).filter(o => o.status === 'pending');
      if (offers.length) {
        let chosen;
        if (policy === 'smart') {
          const p = state.player;
          // Priorité au club le plus huppé accessible, mais on évite de descendre.
          chosen = [...offers].sort((a, b) => (b.matchLevel + (b.kind === 'promotion' ? 4 : 0) + (b.kind === 'renewal' ? 2 : 0)) - (a.matchLevel + (a.kind === 'promotion' ? 4 : 0) + (a.kind === 'renewal' ? 2 : 0)))[0];
          // Un jeune qui a une offre pro la prend ; sinon l'offre la plus élevée.
          if (p.ovr < 45 && chosen.category !== 'academy' && offers.some(o => o.category === 'academy')) {
            chosen = offers.find(o => o.category === 'academy');
          }
        } else chosen = offers.sort((a, b) => b.matchLevel - a.matchLevel)[Math.floor(rng() * Math.min(2, offers.length))];
        acceptOffer(state, chosen.id, rng);
      }
      const r = startNextSeason(state, rng);
      if (r.retired) break;
    } else break;
  }
  if (!state.career.retired) {
    retirePlayer(state, 'Fin de carrière');
  }
  return state;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const N = Number(process.argv[2] || 40);
  const stats = { pro: 0, bd: 0, bdWinsTotal: 0, titles: 0, peakSum: 0, seasonsSum: 0, maxOvr: 0 };
  const details = [];
  for (let i = 0; i < N; i++) {
    const seedRng = Math.random;
    const pos = POSITION_KEYS[i % POSITION_KEYS.length];
    const state = playCareer({ rng: seedRng, pos, policy: i % 3 === 0 ? 'random' : 'smart' });
    const p = state.player, c = state.career;
    const peak = Math.max(0, ...c.seasonHistory.map(s => s.ovrEnd || 0), p.ovr);
    if (c.turnedPro) stats.pro++;
    if ((c.ballonDorWins || 0) > 0) stats.bd++;
    stats.bdWinsTotal += c.ballonDorWins || 0;
    stats.titles += c.trophies.filter(t => t.type === 'league_title').length;
    stats.peakSum += peak;
    stats.seasonsSum += c.careerTotals.seasons;
    stats.maxOvr = Math.max(stats.maxOvr, peak);
    if (verboseEnabled()) {
      details.push(`#${i + 1} ${pos} pot ${p.potential} peak ${Math.round(peak)} pro=${c.turnedPro} club=${state.career.seasonHistory.at(-1)?.clubName} BD=${c.ballonDorWins || 0} trophies=${c.trophies.length} firstPro=${c.firstProSeasonYear || '-'} hist=${c.ballonDorHistory.map(b => `${b.year}:${b.rank}`).join(',')}`);
    }
    if (c.turnedPro) stats.maxOvr = Math.max(stats.maxOvr, peak);
  }
  function verboseEnabled() { return process.argv.includes('--verbose'); }
  console.log(JSON.stringify({
    careers: N, percentPro: Math.round(100 * stats.pro / N), percentBallonDor: Math.round(100 * stats.bd / N),
    ballonDorTotal: stats.bdWinsTotal, avgPeakOvr: Math.round(10 * stats.peakSum / N) / 10,
    avgSeasons: Math.round(10 * stats.seasonsSum / N) / 10, avgLeagueTitles: Math.round(10 * stats.titles / N) / 10,
    maxOvr: stats.maxOvr
  }, null, 2));
  if (verboseEnabled()) console.log(details.join('\n'));
}
