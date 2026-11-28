import type {
  Call,
  QuestionKind,
  SettlementRule,
  Side,
} from './types.ts';

export const MIN_PRICE = 1;
export const MAX_PRICE = 99;

// Every settled call earns this on top of its result, win or lose. A fair
// crowd means the average call scores 0, so without it about half of players
// would sit below zero; with it, regular players drift up and the order of
// the leaderboard still comes from calling better than the crowd.
export const CALL_BONUS = 5;

export const otherSide = (side: Side): Side => (side === 'yes' ? 'no' : 'yes');

export const sideLabel = (kind: QuestionKind, side: Side): string => {
  if (kind === 'overUnder') return side === 'yes' ? 'Over' : 'Under';
  return side === 'yes' ? 'Yes' : 'No';
};

export const sidePct = (yesPct: number, side: Side): number =>
  side === 'yes' ? yesPct : 100 - yesPct;

// Clamped to 1-99 so every call can both win and lose points.
export const priceFor = (yesPct: number, side: Side): number => {
  const pct = Math.round(sidePct(yesPct, side));
  return Math.min(MAX_PRICE, Math.max(MIN_PRICE, pct));
};

export const leaningSide = (yesPct: number): Side | null => {
  if (yesPct > 50) return 'yes';
  if (yesPct < 50) return 'no';
  return null;
};

// Net points for the call, bonus included. `risk` is what a loss costs, and is
// 0 or less when the bonus covers it (a price of 5 or under).
export type Payout = {
  win: number;
  risk: number;
};

export const payoutFor = (price: number): Payout => ({
  win: 100 - price + CALL_BONUS,
  risk: price - CALL_BONUS,
});

export type CrowdStance = 'with' | 'against' | 'even';

export const crowdStance = (price: number): CrowdStance => {
  if (price > 50) return 'with';
  if (price < 50) return 'against';
  return 'even';
};

export const resolveRule = (rule: SettlementRule, actual: number): Side => {
  switch (rule.comparison) {
    case 'gt':
      return actual > rule.value ? 'yes' : 'no';
    case 'gte':
      return actual >= rule.value ? 'yes' : 'no';
    case 'lt':
      return actual < rule.value ? 'yes' : 'no';
    case 'lte':
      return actual <= rule.value ? 'yes' : 'no';
  }
};

export const scoreCall = (call: Call, winningSide: Side): number => {
  const { win, risk } = payoutFor(call.price);
  return call.side === winningSide ? win : -risk;
};

export type DayTally = {
  points: number;
  correct: number;
  total: number;
};

// A call is right when its side won, not when it scored above zero: the bonus
// can make a cheap losing call score a point or two.
export const tallyDay = (
  results: ReadonlyArray<{
    points: number;
    call: { side: Side };
    settlement: { winningSide: Side };
  }>
): DayTally => ({
  points: results.reduce((sum, r) => sum + r.points, 0),
  correct: results.filter((r) => r.call.side === r.settlement.winningSide)
    .length,
  total: results.length,
});
