'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const stats = require('../js/data/stats.js');
const inbox = require('../js/data/inbox.js');
const planning = require('../js/data/planning.js');
const playerPlanning = require('../js/data/player-planning.js');

test('room aliases share an identity across statistics and the review inbox', () => {
  for (const [a,b] of [
    ['Metro Card Club', 'Metrocard Club at Metrowalk Pasig'],
    ['METRO CARD CLUB', 'Metro Card Club, Pasig'],
    ['Okada Manila', 'PokerStars LIVE Manila at Okada Manila, Parañaque'],
    ['Prime Poker Club', 'Prime Poker Club, Makati'],
    ['Newport World Resorts', 'Resorts World Manila']
  ]) {
    assert.equal(stats.sameVenue(a,b), true);
    assert.equal(inbox.venueMatches(a,b), true);
    assert.equal(stats.byVenue([{venue:a},{venue:b}]).length, 1);
  }
});

test('different rooms and branches remain distinct even in one destination', () => {
  for (const [a,b] of [
    ['Red Space, Taipei', 'Asia Poker Arena, Taipei'],
    ['Royal Poker Club, Hanoi', 'Royal Poker Club, Taipei'],
    ['Solaire Resort, Parañaque', 'Solaire Resort North, Quezon City'],
    ['City of Dreams, Manila', 'City of Dreams, Macau'],
    ['Metro Card Club', 'Metro Poker Club'],
    ['', ''], ['', 'Okada']
  ]) {
    assert.equal(stats.sameVenue(a,b), false);
    assert.equal(inbox.venueMatches(a,b), false);
  }
  assert.equal(stats.venueKey('Red Space, Taipei'), stats.venueKey('Asia Poker Arena, Taipei'), 'calendar destination grouping is retained');
});

test('calendar cleanup does not merge matching events in different rooms of one city', () => {
  const event = {date:'2026-10-01',name:'Sunday Main',venue:'Red Space, Taipei',buyin:1000};
  assert.equal(planning.likelyDuplicate(event,{...event,venue:'Asia Poker Arena, Taipei'}),false);
  assert.equal(planning.likelyDuplicate({...event,venue:'Metro Card Club'},{...event,venue:'Metro Card Club, Pasig'}),true);
});

test('re-entry guard releases only the current room commitment, protecting the other room', () => {
  const event = {date:'2026-10-01',name:'Sunday Main',venue:'Red Space, Taipei',buyin:1000,planning:true};
  const result = playerPlanning.reentry([{...event,id:1},{...event,id:2,venue:'Asia Poker Arena, Taipei'}],[],event,{today:'2026-10-01',bankroll:10000});
  assert.equal(result.reserved,1000);
});
