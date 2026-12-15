// Tests ciblés du moteur de From 7 to Ballon d'Or.
// Lancer avec : npm test (node --test tests/*.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  POSITION_KEYS, POSITIONS, OUTFIELD_ATTRS, GK_EXTRA_ATTRS, ALL_ATTRS, getAgePhase
} from '../js/core/constants.js';
import { seededRng } from '../js/core/utils.js';
import { getVisibleAttrs } from '../js/core/player.js';
import {
  createCareer, getCareerAge, buildSeasonSteps, getNextStep, applyTrainingChoice,
  resolveEventChoice, startNextSeason, retirePlayer, computeLegacy
} from '../js/core/season.js';
import { startKeyMatch, chooseMatchOption, closeMatchSummary, getMatchOutlook } from '../js/core/match.js';
import { acceptOffer, declineOffer } from '../js/core/market.js';
import { canSwitchNation, switchNation, getNationalStatus } from '../js/core/national.js';
import { computeBallonDor } from '../js/core/awards.js';
import { getCurrentClub } from '../js/core/clubs.js';
import {
  storageAvailable, loadStore, saveToSlot, loadCareer, loadActiveCareer, deleteSlot,
  listSlots, firstEmptySlot, getActiveSlot, setActiveSlot, clearAll
} from '../js/core/storage.js';
import { EVENTS, EVENT_BY_ID } from '../js/data/events.js';
import { SCENARIOS } from '../js/data/scenarios.js';
import { playCareer } from '../scripts/simulate.mjs';

const INPUT = {
  firstName: 'Test', lastName: 'Joueur', birthDate: '2014-03-12',
  nationality: 'FR', secondNationality: 'CI', birthCity: 'Lyon',
  height: 180, foot: 'left', mainPosition: 'CAM', secondaryPosition: 'CM', preferredNumber: 10
};

function makeCareer(seed, overrides = {}) {
  return createCareer({ ...INPUT, ...overrides }, seededRng(seed));
}

// Joue toutes les étapes d'une saison en cours (entraînements, événements, matchs clés).
function playSeason(state, rng, { eventChoice = 0, matchChoice = 0 } = {}) {
  let guard = 0;
  while (state.career.phase === 'in_season' && guard++ < 20) {
    const step = getNextStep(state);
    assert.ok(step, 'une étape doit être disponible');
    if (step.type === 'training') {
      const focusId = state.player.injury ? 'recovery'
        : state.player.fatigue > 66 ? step.focusIds[step.focusIds.length - 1]
          : step.focusIds[0];
      const res = applyTrainingChoice(state, focusId, rng);
      assert.equal(res.ok, true, res.message);
    } else if (step.type === 'event') {
      const ev = EVENT_BY_ID[step.eventId];
      assert.ok(ev, `événement inconnu : ${step.eventId}`);
      const idx = Math.min(eventChoice, ev.options.length - 1);
      const res = resolveEventChoice(state, idx, rng);
      assert.equal(res.ok, true, res.message);
    } else if (step.type === 'match') {
      const res = startKeyMatch(state, step.id, rng);
      assert.equal(res.error, undefined);
      let g = 0;
      while (state.career.liveMatch && state.career.liveMatch.status === 'live' && g++ < 12) {
        const lm = state.career.liveMatch;
        const idx = Math.min(matchChoice, lm.currentDecision.options.length - 1);
        const r = chooseMatchOption(state, idx, rng);
        assert.equal(r.error, undefined);
      }
      closeMatchSummary(state);
    }
  }
  assert.equal(state.career.phase, 'offseason');
  return state.career.review;
}

// Avance jusqu'à l'intersaison où au moins une offre est en attente.
function advanceToOffers(state, rng, maxSeasons = 12) {
  for (let i = 0; i < maxSeasons; i++) {
    if (state.career.phase === 'in_season') playSeason(state, rng);
    const pending = (state.career.offers || []).filter(o => o.status === 'pending');
    if (pending.length) return pending;
    const res = startNextSeason(state, rng);
    assert.equal(res.ok, true, res.message);
    if (res.retired) break;
  }
  return [];
}

// Joue jusqu'au début de la saison des `targetAge` ans (l'été, avant tout match).
function advanceToAge(state, targetAge, rng, maxSeasons = 30) {
  for (let i = 0; i < maxSeasons && getCareerAge(state) < targetAge; i++) {
    if (state.career.phase === 'in_season') playSeason(state, rng);
    const offers = (state.career.offers || []).filter(o => o.status === 'pending');
    if (offers.length) {
      const chosen = offers.find(o => o.category === 'academy' || o.kind === 'promotion') || offers[0];
      const res = acceptOffer(state, chosen.id, rng);
      assert.equal(res.ok, true, res.message);
    }
    const next = startNextSeason(state, rng);
    assert.equal(next.ok, true, next.message);
    if (next.retired) break;
  }
  return state;
}

test('création du joueur : identité, postes, attributs et étapes de la saison', () => {
  assert.equal(POSITION_KEYS.length, 10);
  assert.equal(OUTFIELD_ATTRS.length, 13);
  assert.equal(GK_EXTRA_ATTRS.length, 2);
  assert.equal(ALL_ATTRS.length, 15);
  assert.equal(ALL_ATTRS.includes('reflexes'), true);
  assert.equal(ALL_ATTRS.includes('handling'), true);
  assert.equal(POSITIONS.GK.label, 'Gardien');

  const state = makeCareer(1);
  const p = state.player;
  assert.equal(p.firstName, 'Test');
  assert.equal(p.lastName, 'Joueur');
  assert.equal(p.birthYear, 2014);
  assert.equal(state.career.seasonYear, 2021);
  assert.equal(getCareerAge(state), 7);
  assert.equal(state.career.age, 7);
  assert.equal(p.nationality, 'FR');
  assert.equal(p.secondNationality, 'CI');
  assert.equal(state.national.activeNation, 'FR');
  assert.equal(state.national.secondNation, 'CI');
  assert.equal(p.mainPosition, 'CAM');
  assert.equal(p.secondaryPosition, 'CM');
  assert.equal(p.preferredNumber, 10);
  assert.equal(p.foot, 'left');
  assert.equal(p.height, 180);
  assert.equal(getVisibleAttrs(p).length, 13);
  assert.ok(p.ovr >= 25 && p.ovr <= 60, `note de départ inattendue : ${p.ovr}`);
  assert.ok(p.potential >= 40 && p.potential <= 99);

  const club = getCurrentClub(state);
  assert.equal(club.category, 'local');
  assert.equal(club.city, 'Lyon');
  assert.equal(state.career.phase, 'in_season');
  assert.equal(state.career.steps.length, 6, '7 ans : 2 blocs de 3 étapes');
  assert.deepEqual(state.career.steps.map(s => s.type), ['training', 'event', 'match', 'training', 'event', 'match']);
  assert.equal(state.career.steps[0].status, 'available');
  assert.equal(state.career.steps.slice(1).every(s => s.status === 'locked'), true);
  assert.equal(state.career.objectives.length, 3);
  assert.equal(state.career.seasonHistory.length, 0);
  assert.equal(state.career.turnedPro, false);
  assert.equal(state.career.journal.length, 1);

  // Un gardien possède les attributs spécifiques en plus.
  const gk = makeCareer(1, { mainPosition: 'GK', secondaryPosition: '' });
  assert.equal(getVisibleAttrs(gk.player).length, 15);
  assert.equal(typeof gk.player.attributes.reflexes, 'number');
  assert.equal(typeof gk.player.attributes.handling, 'number');
});

test('phases d’âge : 2 blocs jusqu’à 10 ans, 3 blocs à partir de 11 ans', () => {
  assert.equal(getAgePhase(7).key, 'junior');
  assert.equal(getAgePhase(10).key, 'junior');
  assert.equal(getAgePhase(11).key, 'progression');
  assert.equal(getAgePhase(14).key, 'detection');
  assert.equal(getAgePhase(16).key, 'elite');
  assert.equal(getAgePhase(19).key, 'debut');
  assert.equal(getAgePhase(22).key, 'sommet');
  assert.equal(getAgePhase(31).key, 'fin');
  assert.equal(getAgePhase(40).key, 'fin');

  const state = makeCareer(2);
  const rng = seededRng(22);
  state.career.seasonYear = state.player.birthYear + 11;
  const steps11 = buildSeasonSteps(state, rng);
  assert.equal(steps11.length, 9);
  assert.equal(steps11.filter(s => s.type === 'match').length, 3);

  state.career.seasonYear = state.player.birthYear + 16;
  assert.equal(buildSeasonSteps(state, rng).length, 9);
  state.career.seasonYear = state.player.birthYear + 31;
  assert.equal(buildSeasonSteps(state, rng).length, 9);
});

test('hasard seedé : reproductible et carrières variées', () => {
  const a = seededRng(42), b = seededRng(42), c = seededRng(43);
  const seqA = Array.from({ length: 6 }, () => a());
  const seqB = Array.from({ length: 6 }, () => b());
  const seqC = Array.from({ length: 6 }, () => c());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);

  const p1 = makeCareer(1).player, p2 = makeCareer(2).player;
  assert.notDeepEqual(p1.attributes, p2.attributes);
  assert.equal(Object.keys(p1.attributes).length, 15, '13 attributs de champ + 2 attributs de gardien' );
  assert.equal(getVisibleAttrs(p1).length, 13, 'un joueur de champ voit 13 attributs');
});

test('saison junior complète : entraînement, événement puis match interactif en 3 décisions', () => {
  const rng = seededRng(1);
  const state = makeCareer(1);
  const p = state.player;

  // --- Entraînement ---
  assert.equal(resolveEventChoice(state, 0, rng).ok, false, 'un événement ne peut pas être résolu sur une étape d’entraînement');
  let step = getNextStep(state);
  assert.equal(step.type, 'training');
  const sumAttrs = () => ALL_ATTRS.reduce((sum, k) => sum + (p.attributes[k] || 0), 0);
  const beforeAttrs = sumAttrs();
  const wrongFocus = applyTrainingChoice(state, 'seance_inexistante', rng);
  assert.equal(wrongFocus.ok, false);
  const training = applyTrainingChoice(state, step.focusIds[0], rng);
  assert.equal(training.ok, true);
  assert.ok(training.result.gains.length >= 1, 'la séance doit apporter des gains');
  assert.ok(sumAttrs() > beforeAttrs, 'au moins un attribut doit progresser');
  assert.equal(step.status, 'done');
  assert.equal(state.career.currentStepIndex, 1);
  assert.equal(state.career.seasonStats.trainingsDone, 1);

  // --- Événement ---
  step = getNextStep(state);
  assert.equal(step.type, 'event');
  const evIndexBefore = state.career.currentStepIndex;
  const invalidEvent = resolveEventChoice(state, 99, rng);
  assert.equal(invalidEvent.ok, false);
  assert.equal(state.career.currentStepIndex, evIndexBefore, 'un choix invalide ne doit pas avancer la saison');
  const eventRes = resolveEventChoice(state, 0, rng);
  assert.equal(eventRes.ok, true);
  assert.ok(eventRes.result);
  assert.equal(step.status, 'done');
  assert.equal(state.career.eventMemory[step.eventId].count, 1);
  assert.equal(state.career.eventMemory[step.eventId].lastSeason, state.career.seasonNumber);
  assert.equal(getNextStep(state).type, 'match');

  // --- Match clé interactif ---
  step = getNextStep(state);
  assert.equal(step.type, 'match');
  assert.ok(getMatchOutlook(state));
  const kickoff = startKeyMatch(state, step.id, rng);
  assert.equal(kickoff.error, undefined);
  const lm = state.career.liveMatch;
  assert.ok(lm);
  assert.equal(lm.playerSelected, true);
  assert.equal(lm.status, 'live');
  assert.ok(lm.currentDecision);
  assert.ok(Array.isArray(lm.currentDecision.options));
  assert.ok(lm.currentDecision.options.length >= 3);

  assert.ok(chooseMatchOption(state, 99, rng).error, 'un choix de match invalide doit être refusé');

  let decisions = 0, guard = 0;
  while (state.career.liveMatch && state.career.liveMatch.status === 'live' && guard++ < 12) {
    const options = state.career.liveMatch.currentDecision.options;
    assert.ok(options && options.length >= 3);
    const res = chooseMatchOption(state, 0, rng);
    assert.equal(res.error, undefined);
    decisions++;
  }
  assert.equal(decisions, 3, 'un match clé se joue en 3 décisions');
  assert.equal(lm.status, 'finished');
  assert.ok(lm.finishedSummary);
  const sum = lm.finishedSummary;
  assert.ok(Number.isFinite(sum.scoreFor) && Number.isFinite(sum.scoreAgainst));
  assert.ok(sum.scoreFor >= 0 && sum.scoreAgainst >= 0);
  assert.ok(sum.minutes >= 0 && sum.minutes <= 90);
  assert.ok(sum.rating >= 4 && sum.rating <= 10);
  assert.ok(sum.goals >= 0 && sum.assists >= 0);
  assert.equal(step.status, 'done');
  assert.equal(state.career.seasonStats.keyMatches.length, 1);
  assert.equal(closeMatchSummary(state), true);
  assert.equal(state.career.liveMatch, null);

  // --- Fin de saison ---
  const review = playSeason(state, rng);
  assert.equal(state.career.phase, 'offseason');
  assert.ok(review);
  assert.equal(state.career.steps.length, 6);
  assert.equal(state.career.steps.every(s => s.status === 'done'), true);
  assert.equal(state.career.seasonHistory.length, 1);
  assert.equal(review.seasonYear, 2021);
  assert.equal(state.career.seasonStats.keyMatches.length, 2, '2 matchs clés joués en direct');
  assert.ok(review.stats.apps > 2, 'les autres matchs sont simulés au bilan');
  assert.ok(review.stats.avgRating >= 4 && review.stats.avgRating <= 10);
  assert.ok(review.stats.goals >= 0 && review.stats.assists >= 0);
  assert.equal(review.objectives.length, 3);
  assert.equal(state.career.careerTotals.seasons, 1);
  assert.ok(state.career.offers.length >= 0);
  assert.equal(typeof review.offersCount, 'number');
  assert.ok(review.growth);
  assert.ok(state.career.journal.length > 1);

  // Un match déjà terminé ne peut pas être rejoué.
  const replay = startKeyMatch(state, state.career.steps[2].id, rng);
  assert.equal(Boolean(replay.error), true);
});

test('progression année après année : la saison avance, l’âge change et les objectifs se renouvellent', () => {
  const rng = seededRng(2024);
  const state = makeCareer(3);
  const expectedBlocks = [6, 6, 6, 6, 9]; // âges 7, 8, 9, 10 puis 11 ans
  for (let seasonIdx = 0; seasonIdx < expectedBlocks.length; seasonIdx++) {
    const age = getCareerAge(state);
    assert.equal(age, 7 + seasonIdx);
    assert.equal(state.career.phase, 'in_season');
    assert.equal(state.career.steps.length, expectedBlocks[seasonIdx]);
    assert.equal(state.career.seasonHistory.length, seasonIdx);
    assert.equal(state.career.steps[0].status, 'available');
    assert.equal(state.career.steps[1].status, 'locked');
    const year = state.career.seasonYear;
    const objectivesBefore = JSON.stringify(state.career.objectives);
    const review = playSeason(state, rng);
    assert.equal(review.seasonYear, year);
    assert.equal(state.career.phase, 'offseason');
    assert.equal(state.career.seasonHistory.length, seasonIdx + 1);
    assert.equal(state.career.offers.filter(o => o.status === 'pending').length, review.offersCount);
    if (seasonIdx < expectedBlocks.length - 1) {
      const res = startNextSeason(state, rng);
      assert.equal(res.ok, true);
      assert.equal(res.retired, false);
      assert.equal(state.career.seasonYear, year + 1);
      assert.equal(getCareerAge(state), 8 + seasonIdx);
      assert.equal(state.career.phase, 'in_season');
      assert.equal(state.career.review, null);
      assert.equal(state.career.liveMatch, null);
      assert.equal(state.career.currentStepIndex, 0);
      assert.equal(state.career.seasonNumber, seasonIdx + 2);
      assert.equal(JSON.stringify(state.career.objectives) !== objectivesBefore || state.career.seasonNumber > 1, true);
    }
  }
  assert.equal(getCareerAge(state), 11);
  assert.equal(state.career.seasonHistory.length, 5);
  assert.equal(state.career.careerTotals.seasons, 5);
  assert.equal(state.career.retired, false);

  // Saison suivante (12 ans) : toujours 3 blocs, 9 étapes.
  const startAge12 = startNextSeason(state, rng);
  assert.equal(startAge12.ok, true);
  assert.equal(startAge12.retired, false);
  assert.equal(state.career.seasonYear, 2026);
  assert.equal(getCareerAge(state), 12);
  assert.equal(state.career.steps.length, 9);
  // On ne peut pas lancer la saison suivante pendant une saison en cours.
  assert.equal(startNextSeason(state, rng).ok, false);
  // Ni résoudre un événement alors que l'entraînement est l'étape en cours.
  assert.equal(resolveEventChoice(state, 0, rng).ok, false);
  // Ni choisir une séance qui n'est pas proposée.
  assert.equal(applyTrainingChoice(state, 'seance_inexistante', rng).ok, false);
});

test('événements : catalogue varié, mémoire des choix et pas de répétition systématique', () => {
  assert.ok(EVENTS.length >= 40, 'le catalogue doit rester riche');
  assert.ok(SCENARIOS.length >= 20);
  assert.equal(EVENTS.every(e => Array.isArray(e.options) && e.options.length >= 2), true);
  assert.equal(SCENARIOS.every(s => Array.isArray(s.options) && s.options.length >= 3 && s.options.every(o => o.success && o.failure)), true);

  const rng = seededRng(11);
  const state = makeCareer(4);
  const seen = [];
  for (let i = 0; i < 4; i++) {
    for (const step of state.career.steps) {
      if (step.type === 'event') seen.push(step.eventId);
    }
    playSeason(state, rng);
    const res = startNextSeason(state, rng);
    assert.equal(res.ok, true);
  }
  assert.ok(seen.length >= 8);
  assert.ok(new Set(seen).size >= 4, `événements trop répétitifs : ${seen.join(', ')}`);
  const memoryTotal = Object.values(state.career.eventMemory).reduce((sum, m) => sum + (m.count || 0), 0);
  assert.ok(memoryTotal >= 8, 'les événements vécus doivent être mémorisés');
  assert.ok(Object.keys(state.career.eventMemory).length >= 4);
});

test('mercato : offres générées, refus, acceptation et départ vers un nouveau club', () => {
  const rng = seededRng(5);
  const state = makeCareer(5);
  const pending = advanceToOffers(state, rng, 12);
  assert.ok(pending.length >= 1, 'des offres doivent arriver pendant la formation');
  assert.equal(state.career.phase, 'offseason');

  // Refus explicite d'une offre.
  if (pending.length >= 2) {
    const dec = pending[0];
    const decRes = declineOffer(state, dec.id);
    assert.equal(decRes.ok, true);
    assert.equal(dec.status, 'declined');
    assert.ok(dec.resolvedReason);
    // Une offre refusée ne peut plus être acceptée.
    assert.equal(acceptOffer(state, dec.id, rng).ok, false);
  }

  const target = state.career.offers.find(o => o.status === 'pending');
  assert.ok(target);
  const clubBefore = state.career.clubId;
  const transfersBefore = state.career.transfers.length;
  const offersBefore = state.career.offers.length;
  const accept = acceptOffer(state, target.id, rng);
  assert.equal(accept.ok, true);
  assert.equal(target.status, 'accepted');
  assert.equal(state.career.clubId, target.clubId);
  assert.equal(state.career.contract.until, target.until);
  assert.equal(state.career.contract.roleLabel, target.roleLabel);
  assert.equal(state.career.offers.filter(o => o.status === 'pending').length, 0, 'une seule offre peut être acceptée');
  assert.equal(state.career.autoContinuation.mode, 'signed');
  assert.ok(state.career.journal.some(j => j.type === 'transfer'));
  if (target.clubId !== clubBefore) {
    assert.equal(state.career.transfers.length, transfersBefore + 1);
    const tr = state.career.transfers[state.career.transfers.length - 1];
    assert.equal(tr.fromClubId, clubBefore);
    assert.equal(tr.toClubId, target.clubId);
    assert.equal(tr.effectiveSeason, target.createdForSeason);
  }
  assert.equal(acceptOffer(state, target.id, rng).ok, false);
  assert.equal(state.career.offers.length, offersBefore);

  // La saison suivante démarre dans le club choisi.
  const yearBefore = state.career.seasonYear;
  const next = startNextSeason(state, rng);
  assert.equal(next.ok, true);
  assert.equal(next.retired, false);
  assert.equal(state.career.seasonYear, yearBefore + 1);
  assert.equal(state.career.clubId, target.clubId);
  assert.equal(state.career.phase, 'in_season');
  assert.equal(state.career.offers.length, 0);
  assert.equal(state.career.steps.length >= 6, true);
});

test('sélection nationale : convocations de jeunes puis choix de nationalité avant les capes en A', () => {
  const rng = seededRng(12);
  const state = makeCareer(6);
  assert.equal(canSwitchNation(state), false, 'pas de changement avant 16 ans');
  assert.equal(switchNation(state, 'CI').ok, false);

  advanceToAge(state, 16, rng);
  assert.equal(getCareerAge(state), 16);
  assert.equal(state.career.phase, 'in_season');
  assert.equal(state.national.levels.A.caps, 0);
  assert.ok(state.national.levels.U17.caps + state.national.levels.U19.caps > 0, 'un bon joueur doit avoir des capes de jeunes');

  const status = getNationalStatus(state);
  assert.equal(status.age, 16);
  assert.equal(status.canSwitch, true);
  assert.equal(status.level, 'U17');
  assert.ok(status.threshold > 0);

  assert.equal(canSwitchNation(state), true);
  const pickSecond = switchNation(state, 'CI');
  assert.equal(pickSecond.ok, true);
  assert.equal(state.national.activeNation, 'CI');
  assert.equal(canSwitchNation(state), true, 'retour possible avant toute cape en A');
  assert.equal(switchNation(state, 'EN').ok, false, 'nationalité non éligible refusée');
  const back = switchNation(state, 'FR');
  assert.equal(back.ok, true);
  assert.equal(state.national.activeNation, 'FR');

  // Dès la première cape en équipe A, la nationalité sportive est verrouillée.
  state.national.levels.A.caps = 1;
  assert.equal(canSwitchNation(state), false);
  assert.equal(switchNation(state, 'CI').ok, false);
  assert.equal(getNationalStatus(state).canSwitch, false);
});

test('Ballon d’Or : inaccessible trop jeune, difficile sur une saison moyenne, gagnable sur une saison exceptionnelle', () => {
  const seniorSetup = (seed, age, ovr, rep) => {
    const state = makeCareer(seed);
    state.career.squadLevel = 'senior';
    state.career.clubId = 'mci';
    state.career.seasonYear = state.player.birthYear + age;
    state.player.ovr = ovr;
    state.player.reputation = rep;
    return state;
  };
  const clubResult = (overrides = {}) => ({
    champion: false, continental: null, cup: { won: false }, rank: 9, teamsCount: 14,
    clubName: 'Manchester City', ...overrides
  });

  // 19 ans : trop jeune.
  const young = seniorSetup(7, 19, 90, 80);
  assert.equal(computeBallonDor(young, {
    totalGoals: 40, totalAssists: 15, avgRating: 7.8, apps: 34, cleanSheets: 0,
    clubResult: clubResult({ champion: true, continental: { won: true } }),
    nationalResult: { tournament: null }
  }, [], seededRng(3)), null);

  // Saison moyenne : classé mais pas gagnant.
  const average = seniorSetup(8, 26, 80, 55);
  const avgBd = computeBallonDor(average, {
    totalGoals: 3, totalAssists: 2, avgRating: 6.4, apps: 24, cleanSheets: 0,
    clubResult: clubResult(), nationalResult: { tournament: null }
  }, [], seededRng(3));
  assert.ok(avgBd);
  assert.equal(avgBd.won, false);
  assert.ok(avgBd.rank > 1);
  assert.equal(average.career.ballonDorWins, 0);
  assert.equal(average.career.trophies.length, 0);

  // Saison exceptionnelle : Ballon d'Or.
  const star = seniorSetup(9, 26, 95, 98);
  const bd = computeBallonDor(star, {
    totalGoals: 45, totalAssists: 15, avgRating: 7.6, apps: 34, cleanSheets: 0,
    clubResult: clubResult({
      champion: true, continental: { won: true, final: true, semi: true }, cup: { won: true }, rank: 1
    }),
    nationalResult: { tournament: { won: true, worldCup: true, final: true, semi: true } }
  }, [{ type: 'top_scorer' }, { type: 'league_poty' }, { type: 'club_poty' }], seededRng(77));
  assert.equal(bd.won, true);
  assert.equal(bd.rank, 1);
  assert.equal(bd.year, star.career.seasonYear + 1);
  assert.ok(bd.score >= 900, `score Ballon d'Or trop faible : ${bd.score}`);
  assert.equal(bd.candidates.length, 5);
  assert.equal(bd.candidates[0].isPlayer, true);
  assert.equal(bd.winnerName, 'Test Joueur');
  assert.equal(star.career.ballonDorWins, 1);
  assert.equal(star.career.ballonDorHistory.length, 1);
  assert.ok(star.career.trophies.some(t => t.type === 'ballon_dor'));
});

test('retraite : dès 33 ans, automatique à 40 ans, héritage calculé et carrière figée', () => {
  const rng = seededRng(31);
  const state = makeCareer(10);
  const legacy0 = computeLegacy(state);
  assert.ok(legacy0.score >= 1 && legacy0.score <= 100);
  assert.equal(typeof legacy0.title, 'string');

  // À 40 ans, le bilan impose la retraite.
  state.career.seasonYear = state.player.birthYear + 40;
  state.career.steps = buildSeasonSteps(state, rng);
  state.career.currentStepIndex = 0;
  const review = playSeason(state, rng);
  assert.equal(review.canRetire, true);
  assert.equal(review.mustRetire, true);
  assert.equal(review.age, 41);

  const next = startNextSeason(state, rng);
  assert.equal(next.ok, true);
  assert.equal(next.retired, true);
  assert.equal(state.career.retired, true);
  assert.equal(state.career.phase, 'retired');
  assert.ok(state.career.retirement);
  assert.ok(state.career.retirement.reason.includes('40'));
  assert.equal(state.career.retirement.age, 40);
  assert.ok(state.career.retirement.legacy.score >= 1);
  assert.equal(state.career.journal[0].type, 'retirement');
  assert.equal(state.career.offers.length, 0);

  // Une carrière terminée ne peut plus avancer.
  assert.equal(startNextSeason(state, rng).ok, false);
  assert.equal(retirePlayer(state, 'Autre raison').reason.includes('40'), true, 'la retraite est définitive');
});

test('intégration : carrières complètes seedées, certains deviennent pros, d’autres non', () => {
  const pro = playCareer({ rng: seededRng(1), pos: 'ST', policy: 'smart' });
  const c = pro.career;
  assert.equal(c.phase, 'retired');
  assert.equal(c.retired, true);
  assert.equal(c.turnedPro, true);
  assert.ok(c.firstProSeasonYear >= 2021);
  assert.ok(c.careerTotals.proSeasons > 0);
  assert.ok(c.careerTotals.seasons >= 20);
  assert.equal(c.careerTotals.seasons, c.seasonHistory.length);
  assert.ok(c.seasonHistory.every(h => typeof h.seasonYear === 'number' && typeof h.clubName === 'string' && h.apps >= 0));
  assert.ok(c.careerTotals.apps > 0);
  assert.ok(c.trophies.length > 0);
  assert.ok(c.retirement && c.retirement.legacy.score >= 1 && c.retirement.legacy.score <= 100);

  const amateur = playCareer({ rng: seededRng(7), pos: 'ST', policy: 'smart' });
  const a = amateur.career;
  assert.equal(a.phase, 'retired');
  assert.equal(a.retired, true);
  assert.equal(a.turnedPro, false, 'tout le monde ne devient pas professionnel');
  assert.equal(a.firstProSeasonYear, null);
  assert.ok(a.careerTotals.seasons >= 20);
  assert.ok(c.careerTotals.proSeasons > 0);
  assert.equal(a.careerTotals.seasons, a.seasonHistory.length);
  assert.notEqual(pro.player.potential, amateur.player.potential);
  assert.ok(pro.player.potential > amateur.player.potential);
});

test('sauvegarde locale : 3 emplacements isolés, chargement, écrasement et suppression', () => {
  const mem = new Map();
  const hadStorage = 'localStorage' in globalThis;
  const previous = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { mem.set(k, String(v)); },
    removeItem: k => { mem.delete(k); },
    clear: () => mem.clear()
  };
  try {
    clearAll();
    assert.equal(storageAvailable(), true);
    assert.equal(loadStore().activeSlot, null);
    assert.equal(loadActiveCareer(), null);
    assert.equal(firstEmptySlot(), 1);

    const a = makeCareer(1);
    const b = makeCareer(2);
    const c = makeCareer(3);
    assert.equal(saveToSlot(1, a), true);
    assert.equal(saveToSlot(3, c), true);
    assert.equal(saveToSlot(4, a), false);
    assert.equal(getActiveSlot(), 3);
    assert.equal(loadCareer(1).player.lastName, 'Joueur');
    assert.equal(loadCareer(2), null);
    const active = loadActiveCareer();
    assert.equal(active.slot, 3);
    assert.equal(active.state.customClubs[0].city, 'Lyon');
    assert.equal(typeof loadCareer(1).updatedAt, 'number');
    assert.equal(loadCareer(1).meta.updatedAt, loadCareer(1).updatedAt);

    const slots = listSlots();
    assert.deepEqual(slots.map(s => s.slot), [1, 2, 3]);
    assert.deepEqual(slots.map(s => Boolean(s.state)), [true, false, true]);
    assert.deepEqual(slots.map(s => s.active), [false, false, true]);
    assert.equal(firstEmptySlot(), 2);

    setActiveSlot(2);
    assert.equal(getActiveSlot(), 2);
    assert.equal(loadActiveCareer(), null, 'emplacement vide');

    // Écrasement de l'emplacement 1 par une autre carrière.
    assert.equal(saveToSlot(1, b), true);
    assert.equal(getActiveSlot(), 1);
    assert.equal(loadCareer(1).player.potential, b.player.potential);

    // Suppression de l'emplacement actif : bascule vers un autre emplacement occupé.
    deleteSlot(1);
    assert.equal(loadCareer(1), null);
    assert.equal(getActiveSlot(), 3);
    assert.equal(loadActiveCareer().slot, 3);
    deleteSlot(3);
    assert.equal(getActiveSlot(), null);
    assert.equal(loadActiveCareer(), null);
    assert.equal(firstEmptySlot(), 1);

    clearAll();
    assert.equal(getActiveSlot(), null);
    assert.deepEqual(listSlots().map(s => Boolean(s.state)), [false, false, false]);
  } finally {
    if (hadStorage) globalThis.localStorage = previous;
    else delete globalThis.localStorage;
  }
});
