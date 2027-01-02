import { describe, expect, it } from 'vitest';
import { buildCardKeys } from '../../functions/cards';
import { shuffleKeys } from '../../functions/deck';
import { seededRandom } from '../../functions/random';
import { cards } from './testHelpers';
import { bruteForceScore, cardRank, cardSuit, decodeScore, describeScore, encodeCard, evaluateHand, scoreEncoded } from './evaluate';


const score = (text: string): number => evaluateHand(cards(text)).score;

describe('evaluateHand', () => {
  it.each([
    ['As Ks Qs Js 10s', 'Straight flush', 'Royal flush'],
    ['9h 8h 7h 6h 5h', 'Straight flush', 'Straight flush, Nine high'],
    ['5d 4d 3d 2d Ad', 'Straight flush', 'Straight flush, Five high'],
    ['Kc Kd Kh Ks 2c', 'Four of a kind', 'Four of a kind, Kings'],
    ['Ac Ad Ah 10s 10c', 'Full house', 'Full house, Aces over Tens'],
    ['Ah Jh 8h 6h 2h', 'Flush', 'Flush, Ace high'],
    ['10c 9d 8h 7s 6c', 'Straight', 'Straight, Ten high'],
    ['Ac 2d 3h 4s 5c', 'Straight', 'Straight, Five high'],
    ['6c 6d 6h Ks 2c', 'Three of a kind', 'Three of a kind, Sixes'],
    ['Kc Kd 7h 7s 2c', 'Two pair', 'Two pair, Kings and Sevens'],
    ['Qc Qd 9h 7s 2c', 'Pair', 'Pair of Queens'],
    ['Ac Jd 9h 7s 2c', 'High card', 'Ace high'],
  ])('names %s as %s', (hand, category, name) => {
    const rank = evaluateHand(cards(hand));
    expect(rank.category).toBe(category);
    expect(rank.name).toBe(name);
    expect(rank.cards).toHaveLength(5);
  });

  it('ranks the categories in order', () => {
    const ordered = [
      'Ac Jd 9h 7s 2c',
      'Qc Qd 9h 7s 2c',
      'Kc Kd 7h 7s 2c',
      '6c 6d 6h Ks 2c',
      'Ac 2d 3h 4s 5c',
      'Ah Jh 8h 6h 2h',
      'Ac Ad Ah 10s 10c',
      'Kc Kd Kh Ks 2c',
      '5d 4d 3d 2d Ad',
    ].map(score);
    expect([...ordered].sort((a, b) => a - b)).toEqual(ordered);
    expect(new Set(ordered).size).toBe(ordered.length);
  });

  it('breaks ties on kickers', () => {
    expect(score('Ac Ad Kh 7s 2c')).toBeGreaterThan(score('As Ah Qh 7d 2d'));
    expect(score('Kc Kd 7h 7s Ac')).toBeGreaterThan(score('Ks Kh 7d 7c Qc'));
    expect(score('Ah Jh 8h 6h 3h')).toBeGreaterThan(score('Ad Jd 8d 6d 2d'));
    expect(score('6c 5d 4h 3s 2c')).toBeGreaterThan(score('5c 4d 3h 2s Ac'));
    expect(score('Ac Kd Qh Js 9c')).toBe(score('Ad Kh Qs Jc 9d'));
  });

  it('finds the best five of seven cards', () => {
    // two trips make a full house, the higher trips on top
    expect(evaluateHand(cards('9c 9d 9h 4s 4c 4d Ks')).name).toBe('Full house, Nines over Fours');
    // three pairs play the top two with the best kicker
    const threePairs = evaluateHand(cards('Kc Kd 7h 7s 3c 3d As'));
    expect(threePairs.name).toBe('Two pair, Kings and Sevens');
    expect(decodeScore(threePairs.score).ranks.slice(0, 3)).toEqual([13, 7, 14]);
    // a flush beats the straight in the same cards
    expect(evaluateHand(cards('Ah Kh 9h 4h 2h Qs Jd 10c').slice(0, 7)).category).toBe('Flush');
    // six to a straight plays the top five
    expect(evaluateHand(cards('4c 5d 6h 7s 8c 9d Ks')).name).toBe('Straight, Nine high');
    // the five cards named are the ones that make the hand
    const flush = evaluateHand(cards('Ah Kh 9h 4h 2h Qs Jd'));
    expect(flush.cards.every((card) => cardSuit(card) === 'Heart')).toBe(true);
    // quads take the best remaining card as the kicker, even from a pair
    expect(decodeScore(evaluateHand(cards('8c 8d 8h 8s Kc Kd 2s')).score).ranks.slice(0, 2)).toEqual([8, 13]);
  });

  it('scores fewer than five cards on pairs and high cards', () => {
    expect(evaluateHand(cards('Ac Ad')).name).toBe('Pair of Aces');
    expect(evaluateHand(cards('Ac Kd')).name).toBe('Ace high');
    expect(evaluateHand(cards('Ac Kd')).cards).toHaveLength(2);
    expect(describeScore(0)).toBe('0 high');
  });

  it('agrees with trying every five-card combination, over many random seven-card hands', () => {
    const rng = seededRandom(20260102);
    const deck = buildCardKeys(1);
    for (let trial = 0; trial < 3000; trial++) {
      const seven = shuffleKeys(deck, rng).slice(0, 7).map(encodeCard);
      expect(scoreEncoded(seven)).toBe(bruteForceScore(seven));
    }
    const five = deck.slice(0, 5).map(encodeCard);
    expect(bruteForceScore(five)).toBe(scoreEncoded(five));
  });

  it('reads a card key', () => {
    expect(cardRank('Spade_14')).toBe(14);
    expect(cardSuit('Spade_14')).toBe('Spade');
    expect(encodeCard('Club_2')).toBe(8);
    expect(encodeCard('Spade_14')).toBe(59);
  });
});
