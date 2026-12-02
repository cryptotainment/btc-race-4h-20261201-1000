# Slice Ladder — BTC 4-hour race bot

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/cryptotainment/btc-race-4h-20261201-1000/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/cryptotainment/btc-race-4h-20261201-1000/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A 1-minute-bar scalping bot for the [BTC scalp race on 1-minute bars](https://make.fun/bounty/btc-race-4h-20261201-1000) (make.fun, $100 prize pool, 4-hour live race on CBBTC).

## Strategy

On this market the only reliable edge is the slow upward drift, and every
round trip costs ~26–36 bps (4 bps fee + 2 bps slippage + price impact).
Timing entries does not pay — in the frozen 24h dev window every timing
strategy tested (mean reversion, EMA crosses, breakout holds, trend slices)
lost money. So this bot stays long most of the time and manufactures trades
from one position's lifecycle:

- **Build** the $1,000 position as ten $100 slices of CBBTC: a slice every
  4 bars while the close is above EMA(24), every 8 bars while below it
  (accumulate slower in a downtrend). Small slices cut price impact roughly
  tenfold versus a single $1,000 fill.
- **Exit** slices first-in-first-out, each worth ~$102 at the decision
  close, once the slice is 180 bars old. The final slice sells the whole
  remaining quantity (selling everything bypasses the $100 minimum-notional
  check on sells).
- **Long only**, one symbol, no leverage, no shorts. Fully deterministic:
  no clock, no randomness, no network.

## Local dev grade (frozen 24h window, 1,440 bars)

| Metric | Value |
| --- | --- |
| Net PnL | **+$10.33** (dev gate: PnL > $0 — passed) |
| Trades | 150 |
| Max drawdown | 3.5% (guardrail: 25%) |

On six 240-bar race-length blocks the bot made 26–30 trades each and was
profitable in 4 of 6. The offline simulator used for research reproduces the
kit harness's fill math exactly (validated to the cent on the buy-and-hold
baseline: +$25.315108, 1 trade, max DD 0.033054878).

## Run

```sh
node <kit>/cli/makefun.mjs grade-local --kit . --bot <repo> --driver process
```

## License

MIT — see [LICENSE](LICENSE).
