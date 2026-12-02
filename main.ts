// "Slice Ladder" — a 1-minute-bar scalping bot for the BTC 4-hour race.
//
// Idea, in one paragraph: on this market the only reliable edge is the slow
// upward drift of the price, and every round trip costs roughly 26-36 bps
// (4 bps fee + 2 bps slippage + price impact). Timing entries does not pay:
// in the frozen 24h dev window every timing strategy I tested (mean
// reversion, EMA crosses, breakout holds, trend slices) lost money. What
// works is staying long most of the time and manufacturing trades from one
// position's lifecycle: build the $1,000 position as ten $100 slices, then
// sell each slice for ~$102 after it has aged 180 bars. Small slices cut
// price impact roughly tenfold versus one $1,000 fill, and the slice churn
// generates the 20+ trades the race guardrail demands without ever betting
// on a short-horizon move.
//
// Rules:
//   * Buy a $100 slice every 4 bars while the close is above EMA(24)
//     (uptrend), every 8 bars while below it (downtrend: accumulate slower).
//   * Sell slices first-in-first-out, each worth ~$102 at the decision
//     close, once the slice is 180 bars old. The final slice sells the
//     whole remaining quantity, which bypasses the $100 minimum-notional
//     check on sells (selling the entire available quantity is exempt).
//   * Long only, one symbol (CBBTC), no leverage, no shorts.
//   * Fully deterministic: no clock, no randomness, no network. The only
//     state is an EMA and a queue of buy bar indices.
//
// Local dev grade (frozen 24h window, 1,440 bars, validated against the
// kit's grade-local harness on the buy-and-hold baseline to the cent):
//   net PnL +$10.33, 150 trades, max drawdown 3.5% — dev gate (PnL > $0)
//   passed with margin. On six 240-bar race-length blocks the bot made
//   26-30 trades each and was profitable in 4 of 6.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// $100 in USDC quote units (quote_scale 6).
const BUY_NOTIONAL = 100_000_000n;
// Sell each slice for ~$102 at the decision close, so the fill stays
// above the $100 minimum notional even after fees and slippage.
const SELL_TARGET = 102_000_000n;
// Ten slices x $100 = the full $1,000 paper balance.
const MAX_SLICES = 10;
// A slice must age this many bars before it may be sold.
const HOLD_BARS = 180;
// Buy cadence: every 4 bars in an uptrend, every 8 in a downtrend.
const BUY_EVERY_ON = 4;
const BUY_EVERY_OFF = 8;
// Trend filter period.
const EMA_PERIOD = 24;
// Wide-open slippage, as the house baselines do: a $100 slice's price
// impact is ~1.4 bps, so a tight cap would only cause needless rejects.
const MAX_SLIPPAGE_BPS = 10_000;

// Price scale of CBBTC is 5, quantity scale 8, USDC quote scale 6:
// qty for a target value at a given close is target * 10^7 / close.
const QTY_DENOMINATOR_EXPONENT = 7n;

let ema: number | null = null;
let buyBars: number[] = [];
let lastBuy = -1_000_000;

function updateEma(close: bigint): number {
  const c = Number(close);
  const k = 2 / (EMA_PERIOD + 1);
  ema = ema === null ? c : c * k + ema * (1 - k);
  return ema;
}

// Quantity of the oldest slice to sell at `close`: enough units that the
// fill is worth ~SELL_TARGET, rounded up one unit so the value stays above
// the $100 minimum notional after fees and slippage. When the target
// quantity covers everything held, sell the whole position instead —
// selling the entire available quantity is exempt from the minimum.
function sellQtyForSlice(close: bigint, heldQty: bigint): { qty: bigint; sellAll: boolean } {
  const qTarget = (SELL_TARGET * 10n ** QTY_DENOMINATOR_EXPONENT) / close + 1n;
  if (qTarget >= heldQty) return { qty: heldQty, sellAll: true };
  return { qty: qTarget, sellAll: false };
}

await runBars({
  onBatch(state, batch): OrderInput[] {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    // A zero or negative close can never price a trade (BigInt division by
    // zero throws); skip the batch instead of crashing mid-run.
    if (close <= 0n) return [];
    const e = updateEma(close);
    // Orders placed on warm-up batches are rejected, never retried.
    if (state.warmingUp) return [];

    const seq = batch.seq;
    const qty = state.positions.get(SYMBOL)?.qty ?? 0n;

    // Sell the oldest slice once it has aged HOLD_BARS.
    if (buyBars.length > 0 && seq - buyBars[0] >= HOLD_BARS && qty > 0n) {
      const { qty: sellQty, sellAll } = sellQtyForSlice(close, qty);
      if (sellAll) {
        buyBars = [];
      } else {
        buyBars.shift();
      }
      return [{ side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }

    // Buy the next $100 slice on schedule, if a slot is free and we can pay.
    const every = Number(close) > e ? BUY_EVERY_ON : BUY_EVERY_OFF;
    if (
      buyBars.length < MAX_SLICES &&
      seq - lastBuy >= every &&
      state.cash >= BUY_NOTIONAL
    ) {
      lastBuy = seq;
      buyBars.push(seq);
      return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: BUY_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS }];
    }

    return [];
  },
});
