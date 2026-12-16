---
name: rule-test
description: Design or audit backtests, historical screening rules, rebalance simulations and parameter searches. Check Chart Script signals for look-ahead bias and overfitting.
---

# Strategy research and backtesting

Use the user’s hypothesis and decision rules. Skip this workflow for an isolated return calculation. A historical result cannot authorize trades.

For a signal on one series, read `loupist skills get loupist-chart`. Check the Chart Script with `loupist chart script check --file signal.study --json`. Pipe synthetic bars, updates and expected outputs to `loupist chart script test --file signal.study --json`. Include warm-up, a revised last bar and a new bar. Compare earlier values on the same unchanged prefix. Preview a selected chart with `loupist chart script preview --object <id> --file signal.study --json`. A plotted signal alone says nothing about achievable fills.

Before implementing or auditing a simulation or optimization, read `loupist skills get rule-test --reference references/backtest-design.md`. Use a reproducible workspace script or an available engine whose accounting and execution match the stated rules. Keep data revisions, code, parameters and every trial, including losses. Hand-trace a small example first.

Report held-out performance, sample and trade counts, sensitivity to costs and timing, and what remains untested. If the user wants the experiment recorded and Knowledge is enabled, read `loupist skills get loupist-research`. Keep isolated results on their own page, with source evidence and limitations. Never treat a successful backtest or a previous wiki conclusion as independent primary support for a general rule.
