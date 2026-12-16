# Backtest design and validation

## Freeze the experiment

Record the point-in-time universe, hypothesis, available information, signal times, execution price and timing, sizing, cash treatment, costs and benchmark. Agree on a bounded trial budget. Separate training, validation and final held-out periods before selecting parameters. If labels overlap, document how you kept the same information out of both training and evaluation.

Respect publication delays, data vintages, delistings, corporate actions, trading calendars and eligibility. A signal using a finalized close normally needs a later eligible fill. Explain the information timing of any exception.

## Simulate execution and capital

Separate signals from order fills, cash, positions and valuation. Verify the engine’s actual delays, fees, lot sizes, liquidity and rebalance behavior. Use a shared cash and position ledger across assets. Keep unavailable prices and missing returns explicit. Report gross and net outcomes and mark final positions consistently with the equity curve.

## Verify before interpreting

Trace an entry, an exit, costs and a non-trading interval by hand. Reconcile equity against cash plus marked holdings and the trade ledger. Re-run on shorter prefixes. Adding future bars must leave previously finalized signals and fills unchanged.

Keep each search trial in the record. Document multiple testing, universe coverage, period selection, sensitivity to costs and timing, and any walk-forward design. Repeated tuning on a holdout turns it into validation data. Report results on a fresh holdout or disclose when none remains.

Compare outcomes and benchmark over common dates. Report the requested measures with definitions, including return basis and compounding. Retain inputs, engine version, code and parameters for replay.

## Attribution

Adapted from the Loupist rule-test reference. Signal, execution and account separation and cost-aware reporting draw on [Microsoft Qlib’s strategy documentation](https://github.com/microsoft/qlib/blob/54355232463878d2eebb91fe0ee5fa7fa1f5976c/docs/component/strategy.rst).

    MIT License

    Copyright (c) Microsoft Corporation.

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE
