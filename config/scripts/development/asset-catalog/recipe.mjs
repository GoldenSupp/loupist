// Preserve the order of the five-job mapping requests. Check instrument types after mapping.
function equities(exchCode, tickers, securityType = 'Common Stock') {
  return tickers.split(/\s+/).map((idValue) => ({
    request: { idType: 'TICKER', idValue, exchCode, marketSecDes: 'Equity' },
    securityType
  }))
}

export const jobs = [
  ...equities('KS', '005930'),
  ...equities('KS', '005935', 'Preference'),
  ...equities('KS', '000660 035420 035720 005380 247540'),
  ...equities('KS', '069500 360750 102110', 'ETP'),
  ...equities(
    'KS',
    `373220 207940 068270 000270 005490 006400 051910 028260 105560 055550
    012330 086790 032830 066570 010130 012450 000810 003670 096770 033780
    017670 030200 034020 009540 000720 003550 018260 352820 329180 042660
    010140 259960 042700 000100 011200 015760 086520 068760 277810 196170`
  ),
  ...equities('KS', '133690 379800 305720 229200 114800 122630 252670 278530 148070 132030', 'ETP'),
  ...equities('US', 'NVDA AAPL MSFT TSLA GOOGL GOOG'),
  ...equities('US', 'TSM', 'ADR'),
  ...equities('US', 'SPY QQQ IBIT', 'ETP'),
  ...equities('US', 'AMZN META AVGO AMD INTC MU QCOM'),
  ...equities('US', 'ASML', 'NY Reg Shrs'),
  ...equities('US', 'ARM', 'ADR'),
  ...equities(
    'US',
    `AMAT ORCL CRM ADBE IBM CSCO PLTR SNOW CRWD PANW NET
    NFLX DIS UBER ABNB DASH SPOT PINS RBLX SHOP RDDT WMT COST TGT HD MCD SBUX KO PEP NKE PG
    JPM BAC GS MS C V MA AXP BLK SCHW UNH LLY JNJ ABBV MRK PFE TMO ISRG`
  ),
  ...equities('US', 'NVO', 'ADR'),
  ...equities('US', 'GILD XOM CVX COP OXY NEE GE CAT BA DE LMT COIN MSTR HOOD SOFI MARA RIOT'),
  ...equities('US', 'BABA JD PDD NIO', 'ADR'),
  ...equities(
    'US',
    `VOO IVV VTI IWM DIA QQQM SCHD JEPI JEPQ VT
    TLT BND SGOV SHY GLD SLV IAU USO HYG LQD SMH SOXX XLK XLE XLF XLV ARKK TQQQ SQQQ SOXL
    IEMG VEA VWO EFA EWY EWJ EEM FXI IEF ETHA`,
    'ETP'
  ),
  ...equities(
    'JP',
    `7203 6758 9984 8306 7974 6861 8035 6501 8001 8058
    8316 7267 9983 9432 9433 6098 4063 4519 4502 8766
    6367 6954 6902 7741 7751 8031 7011 8411 6981 7970
    4661 6702 6752 6503 8591 2914 8801 7201`
  ),
  ...equities('JP', '1321 1306', 'ETP'),
  ...equities('HK', '700 9988 3690 1810 5 1211 9999 9618 388 2318'),
  ...equities('TT', '2330'),
  ...equities('CH', '600519 000001'),
  ...equities('LN', 'HSBA AZN'),
  ...equities('GR', 'SAP'),
  ...equities('FP', 'MC'),
  ...equities('NA', 'ASML'),
  ...equities('CN', 'SHOP'),
  ...equities('AU', 'BHP'),
  ...equities('IN', 'RELIANCE'),
  ...equities('BZ', 'PETR4', 'Preference'),
  ...equities('SW', 'NESN'),
  ...equities('SP', 'DBS'),
  ...equities('SS', 'VOLVB'),
  ...Object.entries({
    BTC: 'bitcoin',
    ETH: 'ethereum',
    SOL: 'solana',
    USDT: 'tether',
    USDC: 'USD Coin'
  }).map(([idValue, name]) => ({
    request: { idType: 'TICKER', idValue, marketSecDes: 'Curncy' },
    securityType: 'Crypto',
    name
  }))
]

export const batches = Array.from({ length: Math.ceil(jobs.length / 5) }, (_, i) =>
  jobs.slice(i * 5, i * 5 + 5)
)
