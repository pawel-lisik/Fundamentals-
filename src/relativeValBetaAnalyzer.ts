import { ipcMain } from 'electron';

interface Deps {
    yahooFinance: any;
}

const CACHE_TTL = 15 * 60 * 1000;
const rvCache = new Map<string, { ts: number; data: any }>();
const eqrvCache = new Map<string, { ts: number; data: any }>();
const betaCache = new Map<string, { ts: number; data: any }>();

const TV_HEADERS = {
    'Content-Type': 'application/json',
    'Origin': 'https://www.tradingview.com',
    'Referer': 'https://www.tradingview.com/',
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
};

interface TvMetricRow {
    ticker: string;
    yahooTicker: string;
    name: string;
    exchange: string;
    sector: string;
    industry: string;
    currency: string;
    price: number | null;
    change1d: number | null;
    change1m: number | null;
    changeYtd: number | null;
    marketCap: number | null;
    pe: number | null;
    fwdPe: number | null;
    evEbitda: number | null;
    evEbit: number | null;
    evRev: number | null;
    pb: number | null;
    ps: number | null;
    pfcf: number | null;
    roe: number | null;
    roa: number | null;
    roic: number | null;
    grossMargin: number | null;
    ebitdaMargin: number | null;
    opMargin: number | null;
    netMargin: number | null;
    revGrowth1y: number | null;
    epsGrowth1y: number | null;
    divYield: number | null;
    debtToEquity: number | null;
    debtToEbitda: number | null;
    currentRatio: number | null;
    beta: number | null;
    revenue: number | null;
    ebitda: number | null;
    netIncome: number | null;
    totalDebt: number | null;
    cash: number | null;
}

const TV_RV_COLUMNS = [
    'name',                                   // 0
    'description',                            // 1
    'exchange',                               // 2
    'sector',                                 // 3
    'industry',                               // 4
    'currency',                               // 5
    'close',                                  // 6
    'change',                                 // 7
    'Perf.1M',                                // 8
    'Perf.YTD',                               // 9
    'market_cap_basic',                       // 10
    'price_earnings_ttm',                     // 11
    'price_earnings_forward_fy',              // 12
    'enterprise_value_ebitda_ttm',            // 13
    'enterprise_value_to_ebit_ttm',           // 14
    'enterprise_value_to_revenue_ttm',        // 15
    'price_book_fq',                          // 16
    'price_sales_current',                    // 17
    'price_free_cash_flow_ttm',               // 18
    'return_on_equity',                       // 19
    'return_on_assets',                       // 20
    'return_on_invested_capital_fq',          // 21
    'gross_margin_ttm',                       // 22
    'ebitda_margin_ttm',                      // 23
    'operating_margin_ttm',                   // 24
    'net_margin_ttm',                         // 25
    'total_revenue_yoy_growth_ttm',           // 26
    'earnings_per_share_diluted_yoy_growth_ttm', // 27
    'dividends_yield_current',                // 28
    'debt_to_equity',                         // 29
    'total_debt',                             // 30
    'ebitda',                                 // 31
    'current_ratio',                          // 32
    'beta_1_year',                            // 33
    'total_revenue',                          // 34
    'net_income_ttm',                         // 35
    'cash_n_short_term_invest_fq'             // 36
];

function numOrNull(v: any): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

function mapTvRow(item: any): TvMetricRow {
    const d = item.d || [];
    const ticker = String(d[0] || '').toUpperCase();
    const exchange = String(d[2] || '');
    const totalDebt = numOrNull(d[30]);
    const ebitda = numOrNull(d[31]);
    const debtToEbitda = totalDebt != null && ebitda != null && ebitda > 0 ? totalDebt / ebitda : null;
    const yahooTicker = (exchange === 'GPW' || exchange === 'NEWCONNECT')
        ? `${ticker}.WA`
        : ticker.replace(/\./g, '-');

    const rawEbitdaMargin = numOrNull(d[23]);
    const rev = numOrNull(d[34]);
    const calcEbitdaMargin = rawEbitdaMargin ?? (ebitda != null && rev != null && rev > 0 ? (ebitda / rev) * 100 : null);

    return {
        ticker,
        yahooTicker,
        name: String(d[1] || ticker),
        exchange,
        sector: String(d[3] || '—'),
        industry: String(d[4] || '—'),
        currency: String(d[5] || (exchange === 'GPW' ? 'PLN' : 'USD')),
        price: numOrNull(d[6]),
        change1d: numOrNull(d[7]),
        change1m: numOrNull(d[8]),
        changeYtd: numOrNull(d[9]),
        marketCap: numOrNull(d[10]),
        pe: numOrNull(d[11]),
        fwdPe: numOrNull(d[12]),
        evEbitda: numOrNull(d[13]),
        evEbit: numOrNull(d[14]),
        evRev: numOrNull(d[15]),
        pb: numOrNull(d[16]),
        ps: numOrNull(d[17]),
        pfcf: numOrNull(d[18]),
        roe: numOrNull(d[19]),
        roa: numOrNull(d[20]),
        roic: numOrNull(d[21]),
        grossMargin: numOrNull(d[22]),
        ebitdaMargin: calcEbitdaMargin,
        opMargin: numOrNull(d[24]),
        netMargin: numOrNull(d[25]),
        revGrowth1y: numOrNull(d[26]),
        epsGrowth1y: numOrNull(d[27]),
        divYield: numOrNull(d[28]),
        debtToEquity: numOrNull(d[29]),
        debtToEbitda,
        currentRatio: numOrNull(d[32]),
        beta: numOrNull(d[33]),
        revenue: rev,
        ebitda,
        netIncome: numOrNull(d[35]),
        totalDebt,
        cash: numOrNull(d[36])
    };
}

async function fetchTvMetricsByTickers(tickers: string[], isPoland = false) {
    const out = new Map<string, TvMetricRow>();
    const cleanList = Array.from(new Set(tickers.map(t => t.trim().toUpperCase()).filter(Boolean)));
    if (cleanList.length === 0) return out;

    const market = isPoland ? 'poland' : 'america';
    const baseNames = cleanList.map(t => t.replace(/\.WA$/i, '').replace(/-/g, '.'));

    const payload = {
        filter: [
            { left: 'name', operation: 'in_range', right: baseNames },
            { left: 'type', operation: 'in_range', right: ['stock', 'dr'] }
        ],
        options: { lang: 'en' },
        markets: [market],
        columns: TV_RV_COLUMNS,
        sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
        range: [0, Math.max(50, baseNames.length * 3)]
    };

    try {
        const resp = await fetch(`https://scanner.tradingview.com/${market}/scan`, {
            method: 'POST',
            headers: TV_HEADERS,
            body: JSON.stringify(payload)
        });
        if (!resp.ok) return out;
        const json: any = await resp.json();
        const rows: any[] = Array.isArray(json?.data) ? json.data : [];
        for (const item of rows) {
            const mapped = mapTvRow(item);
            if (!out.has(mapped.yahooTicker)) out.set(mapped.yahooTicker, mapped);
            if (!out.has(mapped.ticker)) out.set(mapped.ticker, mapped);
        }
    } catch (err) {
        console.warn('[RV/EQRV] TradingView batch fetch failed:', err);
    }
    return out;
}

async function fetchTvIndustryPeers(industry: string, sector: string, excludeTicker: string, isPoland = false, limit = 10): Promise<TvMetricRow[]> {
    const market = isPoland ? 'poland' : 'america';
    const filters: any[] = [
        { left: 'type', operation: 'in_range', right: ['stock', 'dr'] },
        { left: 'is_primary', operation: 'equal', right: true }
    ];
    if (industry && industry !== '—') {
        filters.push({ left: 'industry', operation: 'equal', right: industry });
    } else if (sector && sector !== '—') {
        filters.push({ left: 'sector', operation: 'equal', right: sector });
    }

    try {
        const resp = await fetch(`https://scanner.tradingview.com/${market}/scan`, {
            method: 'POST',
            headers: TV_HEADERS,
            body: JSON.stringify({
                filter: filters,
                options: { lang: 'en' },
                markets: [market],
                columns: TV_RV_COLUMNS,
                sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
                range: [0, limit + 5]
            })
        });
        if (!resp.ok) return [];
        const json: any = await resp.json();
        const rows: any[] = Array.isArray(json?.data) ? json.data : [];
        const ex = excludeTicker.replace(/\.WA$/i, '').toUpperCase();
        return rows
            .map(mapTvRow)
            .filter(r => r.ticker !== ex && r.yahooTicker !== excludeTicker.toUpperCase())
            .slice(0, limit);
    } catch {
        return [];
    }
}

async function buildPeerMetricsGroup(
    yahooFinance: any,
    cleanTicker: string,
    customPeers?: string[],
    maxPeers = 10
): Promise<{ target: TvMetricRow; peers: TvMetricRow[]; peerSource: string }> {
    const isPoland = cleanTicker.endsWith('.WA');
    const customList = Array.isArray(customPeers)
        ? customPeers.map(t => String(t || '').trim().toUpperCase()).filter(t => t && t !== cleanTicker)
        : [];

    let peerSource = customList.length > 0 ? 'Custom Peer List' : 'Industry & Yahoo Peers';
    let seedTickers: string[] = [cleanTicker, ...customList];

    if (customList.length === 0) {
        const recs = await yahooFinance.recommendationsBySymbol(cleanTicker).catch(() => null);
        const recSymbols: string[] = (recs?.recommendedSymbols || [])
            .map((r: any) => String(r.symbol || '').toUpperCase())
            .filter((s: string) => s && s !== cleanTicker && !s.startsWith('^') && !s.includes('='));
        seedTickers.push(...recSymbols.slice(0, 8));
    }

    const tvMap = await fetchTvMetricsByTickers(seedTickers, isPoland);

    // Fallback target z Yahoo jeśli nie ma go w TV
    let target = tvMap.get(cleanTicker) || tvMap.get(cleanTicker.replace(/\.WA$/i, ''));
    if (!target) {
        const [q, sum] = await Promise.all([
            yahooFinance.quote(cleanTicker).catch(() => null),
            yahooFinance.quoteSummary(cleanTicker, {
                modules: ['summaryDetail', 'defaultKeyStatistics', 'financialData', 'assetProfile']
            }).catch(() => null)
        ]);
        const sd = sum?.summaryDetail || {};
        const ks = sum?.defaultKeyStatistics || {};
        const fd = sum?.financialData || {};
        const ap = sum?.assetProfile || {};
        target = {
            ticker: cleanTicker.replace(/\.WA$/i, ''),
            yahooTicker: cleanTicker,
            name: q?.longName || q?.shortName || cleanTicker,
            exchange: q?.exchange || '',
            sector: ap.sector || '—',
            industry: ap.industry || '—',
            currency: q?.currency || 'USD',
            price: numOrNull(q?.regularMarketPrice),
            change1d: numOrNull(q?.regularMarketChangePercent),
            change1m: null,
            changeYtd: null,
            marketCap: numOrNull(q?.marketCap),
            pe: numOrNull(sd.trailingPE ?? q?.trailingPE),
            fwdPe: numOrNull(sd.forwardPE ?? ks.forwardPE),
            evEbitda: numOrNull(ks.enterpriseToEbitda),
            evEbit: null,
            evRev: numOrNull(ks.enterpriseToRevenue),
            pb: numOrNull(ks.priceToBook),
            ps: numOrNull(sd.priceToSalesTrailing12Months),
            pfcf: null,
            roe: fd.returnOnEquity != null ? Number(fd.returnOnEquity) * 100 : null,
            roa: fd.returnOnAssets != null ? Number(fd.returnOnAssets) * 100 : null,
            roic: null,
            grossMargin: fd.grossMargins != null ? Number(fd.grossMargins) * 100 : null,
            ebitdaMargin: fd.ebitdaMargins != null ? Number(fd.ebitdaMargins) * 100 : null,
            opMargin: fd.operatingMargins != null ? Number(fd.operatingMargins) * 100 : null,
            netMargin: fd.profitMargins != null ? Number(fd.profitMargins) * 100 : null,
            revGrowth1y: fd.revenueGrowth != null ? Number(fd.revenueGrowth) * 100 : null,
            epsGrowth1y: fd.earningsGrowth != null ? Number(fd.earningsGrowth) * 100 : null,
            divYield: sd.dividendYield != null ? Number(sd.dividendYield) * 100 : null,
            debtToEquity: numOrNull(fd.debtToEquity),
            debtToEbitda: null,
            currentRatio: numOrNull(fd.currentRatio),
            beta: numOrNull(ks.beta ?? sd.beta),
            revenue: numOrNull(fd.totalRevenue),
            ebitda: numOrNull(fd.ebitda),
            netIncome: null,
            totalDebt: numOrNull(fd.totalDebt),
            cash: numOrNull(fd.totalCash)
        };
    }

    const peersMap = new Map<string, TvMetricRow>();
    for (const tk of seedTickers.slice(1)) {
        const m = tvMap.get(tk) || tvMap.get(tk.replace(/\.WA$/i, ''));
        if (m && m.yahooTicker !== target.yahooTicker) {
            peersMap.set(m.yahooTicker, m);
        }
    }

    // Dopełniamy listę peerami z tej samej branży w TradingView (jeśli użytkownik nie podał własnej listy)
    if (customList.length === 0 && peersMap.size < maxPeers) {
        const indPeers = await fetchTvIndustryPeers(target.industry, target.sector, target.yahooTicker, isPoland, maxPeers);
        for (const p of indPeers) {
            if (!peersMap.has(p.yahooTicker) && peersMap.size < maxPeers) {
                peersMap.set(p.yahooTicker, p);
            }
        }
    }

    return {
        target,
        peers: Array.from(peersMap.values()).slice(0, maxPeers),
        peerSource
    };
}

function calcMean(vals: (number | null)[]): number | null {
    const valid = vals.filter((v): v is number => v !== null && Number.isFinite(v));
    if (valid.length === 0) return null;
    return valid.reduce((a, b) => a + b, 0) / valid.length;
}

function calcMedian(vals: (number | null)[]): number | null {
    const valid = vals.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
    if (valid.length === 0) return null;
    const mid = Math.floor(valid.length / 2);
    return valid.length % 2 === 0 ? (valid[mid - 1] + valid[mid]) / 2 : valid[mid];
}

function calcStdDev(vals: number[], mean: number): number {
    if (vals.length < 2) return 0;
    const variance = vals.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (vals.length - 1);
    return Math.sqrt(variance);
}

// Przybliżenie dystrybuanty rozkładu normalnego (do p-value dla dwustronnego t-testu)
function twoTailedPValue(tStat: number): number {
    const z = Math.abs(tStat);
    if (!Number.isFinite(z)) return 1;
    // Abramowitz & Stegun 7.1.26
    const p = 0.2316419;
    const b1 = 0.31938153;
    const b2 = -0.356563782;
    const b3 = 1.781477937;
    const b4 = -1.821255978;
    const b5 = 1.330274429;
    const t = 1 / (1 + p * z);
    const pdf = Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
    const cdf = 1 - pdf * (b1 * t + b2 * t ** 2 + b3 * t ** 3 + b4 * t ** 4 + b5 * t ** 5);
    return Math.max(0, Math.min(1, 2 * (1 - cdf)));
}

function pearsonCorr(xs: number[], ys: number[]): number | null {
    if (xs.length < 5 || xs.length !== ys.length) return null;
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0, dx2 = 0, dy2 = 0;
    for (let i = 0; i < xs.length; i++) {
        const dx = xs[i] - mx;
        const dy = ys[i] - my;
        num += dx * dy;
        dx2 += dx * dx;
        dy2 += dy * dy;
    }
    const den = Math.sqrt(dx2 * dy2);
    return den > 0 ? num / den : null;
}

async function fetchWeeklyOrDailySeries(
    yahooFinance: any,
    symbol: string,
    startDateIso: string,
    interval: '1d' | '1wk' | '1mo'
): Promise<{ date: string; close: number }[]> {
    try {
        const resp = await yahooFinance.chart(symbol, {
            period1: startDateIso,
            period2: new Date().toISOString().slice(0, 10),
            interval
        });
        const quotes = Array.isArray(resp?.quotes) ? resp.quotes : [];
        return quotes
            .filter((q: any) => q?.date && (q.adjclose ?? q.close) != null)
            .map((q: any) => ({
                date: new Date(q.date).toISOString().slice(0, 10),
                close: Number(q.adjclose ?? q.close)
            }))
            .filter((q: any) => Number.isFinite(q.close) && q.close > 0);
    } catch {
        return [];
    }
}

export function registerRelativeValBetaHandlers({ yahooFinance }: Deps) {
    // ====================================================
    // 1. RV — RELATIVE VALUATION
    // ====================================================
    ipcMain.handle('get-rv-data', async (_event, params: { ticker: string; customPeers?: string[]; forceRefresh?: boolean }) => {
        const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
        if (!cleanTicker) return null;

        const customKey = Array.isArray(params?.customPeers) ? params.customPeers.join(',') : '';
        const cacheKey = `${cleanTicker}::${customKey}`;
        const cached = rvCache.get(cacheKey);
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) {
            return cached.data;
        }

        const { target, peers, peerSource } = await buildPeerMetricsGroup(yahooFinance, cleanTicker, params?.customPeers, 12);
        const allRows = [target, ...peers];

        const numericKeys: (keyof TvMetricRow)[] = [
            'marketCap', 'price', 'change1d', 'change1m', 'changeYtd',
            'pe', 'fwdPe', 'evEbitda', 'evEbit', 'evRev', 'pb', 'ps', 'pfcf',
            'roe', 'roa', 'roic', 'grossMargin', 'ebitdaMargin', 'opMargin', 'netMargin',
            'revGrowth1y', 'epsGrowth1y', 'divYield', 'debtToEquity', 'debtToEbitda', 'currentRatio', 'beta'
        ];

        const average: Record<string, number | null> = {};
        const median: Record<string, number | null> = {};
        for (const k of numericKeys) {
            const vals = allRows.map(r => r[k] as number | null);
            average[k] = calcMean(vals);
            median[k] = calcMedian(vals);
        }

        const summaryDefs: { key: keyof TvMetricRow; label: string; suffix: string }[] = [
            { key: 'pe',           label: 'P/E (TTM)',           suffix: 'x' },
            { key: 'evEbitda',     label: 'EV / EBITDA',         suffix: 'x' },
            { key: 'revGrowth1y',  label: 'Sales Growth YoY (%)', suffix: '%' },
            { key: 'ebitdaMargin', label: 'EBITDA Margin (%)',   suffix: '%' },
            { key: 'opMargin',     label: 'Operating Margin (%)', suffix: '%' }
        ];

        const rangeSummary = summaryDefs.map(def => {
            const vals = allRows
                .map(r => r[def.key] as number | null)
                .filter((v): v is number => v !== null && Number.isFinite(v));
            return {
                key: def.key,
                label: def.label,
                suffix: def.suffix,
                targetVal: target[def.key] as number | null,
                low: vals.length > 0 ? Math.min(...vals) : null,
                high: vals.length > 0 ? Math.max(...vals) : null,
                median: calcMedian(vals),
                mean: calcMean(vals)
            };
        });

        const payload = {
            ticker: cleanTicker,
            peerSource,
            target,
            peers,
            average,
            median,
            rangeSummary
        };

        rvCache.set(cacheKey, { ts: Date.now(), data: payload });
        return payload;
    });

    // ====================================================
    // 2. EQRV — EQUITY RELATIVE VALUATION
    // ====================================================
    ipcMain.handle('get-eqrv-data', async (_event, params: {
        ticker: string;
        customPeers?: string[];
        horizon?: '3M' | '6M' | '1Y' | '2Y' | '5Y';
        forceRefresh?: boolean;
    }) => {
        const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
        if (!cleanTicker) return null;

        const horizon = params?.horizon || '2Y';
        const customKey = Array.isArray(params?.customPeers) ? params.customPeers.join(',') : '';
        const cacheKey = `${cleanTicker}::${horizon}::${customKey}`;
        const cached = eqrvCache.get(cacheKey);
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) {
            return cached.data;
        }

        const { target, peers, peerSource } = await buildPeerMetricsGroup(yahooFinance, cleanTicker, params?.customPeers, 7);
        const group = [target, ...peers];

        const horizonDays: Record<typeof horizon, number> = {
            '3M': 92,
            '6M': 184,
            '1Y': 365,
            '2Y': 730,
            '5Y': 1826
        };
        const interval: '1d' | '1wk' = horizon === '3M' || horizon === '6M' ? '1d' : '1wk';
        const startDt = new Date(Date.now() - horizonDays[horizon] * 86400000).toISOString().slice(0, 10);

        // Pobieramy szereg cenowy dla targetu i wszystkich peerów równolegle
        const priceEntries = await Promise.all(
            group.map(async (m) => ({
                symbol: m.yahooTicker,
                series: await fetchWeeklyOrDailySeries(yahooFinance, m.yahooTicker, startDt, interval)
            }))
        );

        const priceMap = new Map<string, Map<string, number>>();
        for (const entry of priceEntries) {
            const m = new Map<string, number>();
            for (const pt of entry.series) m.set(pt.date, pt.close);
            priceMap.set(entry.symbol, m);
        }

        const targetSeries = priceEntries[0]?.series || [];
        const dates = targetSeries.map(p => p.date);

        // Funkcja budująca historyczny szereg mnożnika dla spółki (skalowanie względem bieżącego mnożnika i historii kursu)
        const getMultipleSeries = (member: TvMetricRow, currentMult: number | null): (number | null)[] => {
            if (currentMult == null || !Number.isFinite(currentMult) || currentMult <= 0) {
                return dates.map(() => null);
            }
            const pMap = priceMap.get(member.yahooTicker);
            if (!pMap || pMap.size === 0) return dates.map(() => null);

            // Ostatnia znana cena z szeregu
            const allP = Array.from(pMap.values());
            const latestP = allP[allP.length - 1];
            if (!latestP || latestP <= 0) return dates.map(() => null);

            let lastSeen: number | null = null;
            return dates.map(dt => {
                const p = pMap.get(dt);
                if (p != null) lastSeen = p;
                if (lastSeen == null) return null;
                return currentMult * (lastSeen / latestP);
            });
        };

        // Korelacja 2Y (stopy zwrotu vs target)
        const targetRetMap = new Map<string, number>();
        for (let i = 1; i < targetSeries.length; i++) {
            const r = (targetSeries[i].close - targetSeries[i - 1].close) / targetSeries[i - 1].close;
            targetRetMap.set(targetSeries[i].date, r);
        }

        const corrBySymbol: Record<string, number | null> = {};
        for (const p of peers) {
            const pSeries = priceEntries.find(e => e.symbol === p.yahooTicker)?.series || [];
            const xs: number[] = [];
            const ys: number[] = [];
            for (let i = 1; i < pSeries.length; i++) {
                const tr = targetRetMap.get(pSeries[i].date);
                if (tr != null) {
                    const pr = (pSeries[i].close - pSeries[i - 1].close) / pSeries[i - 1].close;
                    xs.push(tr);
                    ys.push(pr);
                }
            }
            corrBySymbol[p.yahooTicker] = pearsonCorr(xs, ys);
        }

        const metricsDef: { key: 'pe' | 'evEbitda' | 'evEbit' | 'evRev' | 'pb'; label: string }[] = [
            { key: 'pe',       label: 'P/E' },
            { key: 'evEbitda', label: 'EV/EBITDA' },
            { key: 'evEbit',   label: 'EV/EBIT' },
            { key: 'evRev',    label: 'EV/Rev' },
            { key: 'pb',       label: 'P/BV' }
        ];

        const vsCompsRows: any[] = [];
        const vsSelfRows: any[] = [];
        const groupDynamicsByMetric: Record<string, { groupMeanCurrent: number | null; rows: any[] }> = {};
        const selfSeriesByMetric: Record<string, { dates: string[]; values: (number | null)[]; mean: number | null; plus1Sd: number | null; minus1Sd: number | null }> = {};

        const trend3MSliceCount = interval === '1d' ? 63 : 13;

        for (const mDef of metricsDef) {
            const memberSeries = group.map(member => ({
                member,
                current: member[mDef.key] as number | null,
                series: getMultipleSeries(member, member[mDef.key] as number | null)
            }));

            const targetEntry = memberSeries[0];
            const peerEntries = memberSeries.slice(1);

            // Średnia grupy w każdym punkcie czasu (włącznie z targetem, jak w Bloomberg EQRV)
            const groupMeanSeries: (number | null)[] = dates.map((_dt, idx) => {
                const vals = memberSeries
                    .map(ms => ms.series[idx])
                    .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0);
                return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
            });

            const currentGroupMean = calcMean(memberSeries.map(ms => (ms.current != null && ms.current > 0 ? ms.current : null)));

            // --- A. VS COMPS (Premia targetu względem średniej grupy) ---
            const premSeries: (number | null)[] = dates.map((_dt, idx) => {
                const tv = targetEntry.series[idx];
                const gm = groupMeanSeries[idx];
                if (tv == null || gm == null || gm <= 0) return null;
                return ((tv / gm) - 1) * 100;
            });
            const validPrem = premSeries.filter((v): v is number => v !== null && Number.isFinite(v));
            const curPrem = targetEntry.current != null && currentGroupMean != null && currentGroupMean > 0
                ? ((targetEntry.current / currentGroupMean) - 1) * 100
                : null;
            const histAvgPrem = validPrem.length > 0 ? validPrem.reduce((a, b) => a + b, 0) / validPrem.length : null;
            const premSd = histAvgPrem != null ? calcStdDev(validPrem, histAvgPrem) : 0;
            const premDiff = curPrem != null && histAvgPrem != null ? curPrem - histAvgPrem : null;
            const premZ = premDiff != null && premSd > 0 ? premDiff / premSd : null;
            const impliedMultComps = currentGroupMean != null && histAvgPrem != null
                ? currentGroupMean * (1 + histAvgPrem / 100)
                : null;
            const impliedPriceComps =
                target.price != null && impliedMultComps != null && targetEntry.current != null && targetEntry.current > 0
                    ? target.price * (impliedMultComps / targetEntry.current)
                    : null;

            vsCompsRows.push({
                key: mDef.key,
                label: mDef.label,
                currentPrem: curPrem,
                histAvgPrem,
                diff: premDiff,
                zScore: premZ,
                low: validPrem.length > 0 ? Math.min(...validPrem) : null,
                high: validPrem.length > 0 ? Math.max(...validPrem) : null,
                trend3M: premSeries.slice(-trend3MSliceCount).filter((v): v is number => v !== null),
                impliedMultiple: impliedMultComps,
                impliedPrice: impliedPriceComps
            });

            // --- B. VS SELF (Bieżący mnożnik vs własna historia) ---
            const validSelf = targetEntry.series.filter((v): v is number => v !== null && Number.isFinite(v));
            const selfAvg = validSelf.length > 0 ? validSelf.reduce((a, b) => a + b, 0) / validSelf.length : null;
            const selfSd = selfAvg != null ? calcStdDev(validSelf, selfAvg) : 0;
            const selfDiffPct = targetEntry.current != null && selfAvg != null && selfAvg > 0
                ? ((targetEntry.current / selfAvg) - 1) * 100
                : null;
            const selfZ = targetEntry.current != null && selfAvg != null && selfSd > 0
                ? (targetEntry.current - selfAvg) / selfSd
                : null;
            const impliedPriceSelf =
                target.price != null && selfAvg != null && targetEntry.current != null && targetEntry.current > 0
                    ? target.price * (selfAvg / targetEntry.current)
                    : null;

            vsSelfRows.push({
                key: mDef.key,
                label: mDef.label,
                current: targetEntry.current,
                histAvg: selfAvg,
                diffPct: selfDiffPct,
                zScore: selfZ,
                low: validSelf.length > 0 ? Math.min(...validSelf) : null,
                high: validSelf.length > 0 ? Math.max(...validSelf) : null,
                trend3M: targetEntry.series.slice(-trend3MSliceCount).filter((v): v is number => v !== null),
                impliedPrice: impliedPriceSelf
            });

            selfSeriesByMetric[mDef.key] = {
                dates,
                values: targetEntry.series,
                mean: selfAvg,
                plus1Sd: selfAvg != null ? selfAvg + selfSd : null,
                minus1Sd: selfAvg != null ? Math.max(0, selfAvg - selfSd) : null
            };

            // --- C. GROUP DYNAMICS (Każdy peer benchmarkowany do średniej grupy) ---
            const gdRows = memberSeries.map(ms => {
                const pPremSeries: (number | null)[] = dates.map((_dt, idx) => {
                    const mv = ms.series[idx];
                    const gm = groupMeanSeries[idx];
                    if (mv == null || gm == null || gm <= 0) return null;
                    return ((mv / gm) - 1) * 100;
                });
                const validP = pPremSeries.filter((v): v is number => v !== null && Number.isFinite(v));
                const curP = ms.current != null && currentGroupMean != null && currentGroupMean > 0
                    ? ((ms.current / currentGroupMean) - 1) * 100
                    : null;
                const avgP = validP.length > 0 ? validP.reduce((a, b) => a + b, 0) / validP.length : null;
                const sdP = avgP != null ? calcStdDev(validP, avgP) : 0;
                const diffP = curP != null && avgP != null ? curP - avgP : null;
                const zP = diffP != null && sdP > 0 ? diffP / sdP : null;

                return {
                    ticker: ms.member.yahooTicker,
                    name: ms.member.name,
                    isTarget: ms.member.yahooTicker === target.yahooTicker,
                    currentMetric: ms.current,
                    currentPrem: curP,
                    histAvgPrem: avgP,
                    diff: diffP,
                    zScore: zP,
                    low: validP.length > 0 ? Math.min(...validP) : null,
                    high: validP.length > 0 ? Math.max(...validP) : null,
                    trend3M: pPremSeries.slice(-trend3MSliceCount).filter((v): v is number => v !== null)
                };
            });

            groupDynamicsByMetric[mDef.key] = {
                groupMeanCurrent: currentGroupMean,
                rows: gdRows
            };
        }

        const currentSummary = {
            target: {
                ticker: target.yahooTicker,
                name: target.name,
                marketCap: target.marketCap,
                price: target.price,
                currency: target.currency,
                pe: target.pe,
                evEbitda: target.evEbitda,
                evEbit: target.evEbit,
                evRev: target.evRev,
                pb: target.pb
            },
            mean: {
                marketCap: calcMean(group.map(g => g.marketCap)),
                pe: calcMean(group.map(g => g.pe)),
                evEbitda: calcMean(group.map(g => g.evEbitda)),
                evEbit: calcMean(group.map(g => g.evEbit)),
                evRev: calcMean(group.map(g => g.evRev)),
                pb: calcMean(group.map(g => g.pb))
            },
            peers: peers.map(p => ({
                ticker: p.yahooTicker,
                name: p.name,
                corr2y: corrBySymbol[p.yahooTicker] ?? null,
                marketCap: p.marketCap,
                pe: p.pe,
                evEbitda: p.evEbitda,
                evEbit: p.evEbit,
                evRev: p.evRev,
                pb: p.pb
            }))
        };

        const payload = {
            ticker: cleanTicker,
            companyName: target.name,
            currency: target.currency,
            currentPrice: target.price,
            horizon,
            peerSource,
            vsCompsRows,
            vsSelfRows,
            selfSeriesByMetric,
            groupDynamicsByMetric,
            currentSummary
        };

        eqrvCache.set(cacheKey, { ts: Date.now(), data: payload });
        return payload;
    });

    // ====================================================
    // 3. BETA — HISTORICAL BETA REGRESSION
    // ====================================================
    ipcMain.handle('get-beta-data', async (_event, params: {
        ticker: string;
        benchmark?: string;
        range?: '6M' | '1Y' | '2Y' | '3Y' | '5Y';
        interval?: '1d' | '1wk' | '1mo';
        winsorize?: boolean;
        forceRefresh?: boolean;
    }) => {
        const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
        if (!cleanTicker) return null;

        const benchmark = String(params?.benchmark || '^GSPC').trim().toUpperCase();
        const range = params?.range || '2Y';
        const interval = params?.interval || '1wk';
        const winsorize = Boolean(params?.winsorize);

        const cacheKey = `${cleanTicker}::${benchmark}::${range}::${interval}::${winsorize}`;
        const cached = betaCache.get(cacheKey);
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) {
            return cached.data;
        }

        const rangeDays: Record<typeof range, number> = {
            '6M': 184,
            '1Y': 365,
            '2Y': 730,
            '3Y': 1095,
            '5Y': 1826
        };
        const startDt = new Date(Date.now() - rangeDays[range] * 86400000).toISOString().slice(0, 10);

        const [stockSeries, benchSeries, stockQuote, benchQuote] = await Promise.all([
            fetchWeeklyOrDailySeries(yahooFinance, cleanTicker, startDt, interval),
            fetchWeeklyOrDailySeries(yahooFinance, benchmark, startDt, interval),
            yahooFinance.quote(cleanTicker).catch(() => null),
            yahooFinance.quote(benchmark).catch(() => null)
        ]);

        const benchMap = new Map<string, number>();
        for (const b of benchSeries) benchMap.set(b.date, b.close);

        // Dopasowanie wspólnych dat
        const aligned: { date: string; stock: number; bench: number }[] = [];
        for (const s of stockSeries) {
            const bVal = benchMap.get(s.date);
            if (bVal != null) {
                aligned.push({ date: s.date, stock: s.close, bench: bVal });
            }
        }


        if (aligned.length < 5) {
            return {
                ticker: cleanTicker,
                benchmark,
                error: 'Za mało wspólnych punktów notowań do wyznaczenia regresji Beta.'
            };
        }

        // Procentowe stopy zwrotu (w %)
        let points: { x: number; y: number; date: string }[] = [];
        for (let i = 1; i < aligned.length; i++) {
            const rx = ((aligned[i].bench - aligned[i - 1].bench) / aligned[i - 1].bench) * 100;
            const ry = ((aligned[i].stock - aligned[i - 1].stock) / aligned[i - 1].stock) * 100;
            if (Number.isFinite(rx) && Number.isFinite(ry)) {
                points.push({ x: rx, y: ry, date: aligned[i].date });
            }
        }

        // Opcjonalna winsoryzacja 2 SD (identycznie jak checkbox Winsorize 2 Std Dev w Bloomberg BETA)
        if (winsorize && points.length >= 10) {
            const xsRaw = points.map(p => p.x);
            const ysRaw = points.map(p => p.y);
            const mx0 = xsRaw.reduce((a, b) => a + b, 0) / xsRaw.length;
            const my0 = ysRaw.reduce((a, b) => a + b, 0) / ysRaw.length;
            const sx0 = calcStdDev(xsRaw, mx0);
            const sy0 = calcStdDev(ysRaw, my0);
            const clamp = (v: number, m: number, s: number) => Math.max(m - 2 * s, Math.min(m + 2 * s, v));
            points = points.map(p => ({
                date: p.date,
                x: sx0 > 0 ? clamp(p.x, mx0, sx0) : p.x,
                y: sy0 > 0 ? clamp(p.y, my0, sy0) : p.y
            }));
        }

        const n = points.length;
        const meanX = points.reduce((a, p) => a + p.x, 0) / n;
        const meanY = points.reduce((a, p) => a + p.y, 0) / n;

        let sxx = 0, syy = 0, sxy = 0;
        for (const p of points) {
            const dx = p.x - meanX;
            const dy = p.y - meanY;
            sxx += dx * dx;
            syy += dy * dy;
            sxy += dx * dy;
        }

        const rawBeta = sxx > 0 ? sxy / sxx : 0;
        const adjustedBeta = (2 / 3) * rawBeta + (1 / 3);
        const alpha = meanY - rawBeta * meanX;
        const r = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
        const rSquared = r * r;

        let sse = 0;
        let lastResidual = 0;
        for (const p of points) {
            const res = p.y - (rawBeta * p.x + alpha);
            sse += res * res;
            lastResidual = res;
        }

        const dof = Math.max(1, n - 2);
        const stdDevError = Math.sqrt(sse / dof);
        const stdErrorBeta = sxx > 0 ? stdDevError / Math.sqrt(sxx) : 0;
        const stdErrorAlpha = sxx > 0 ? stdDevError * Math.sqrt((1 / n) + (meanX * meanX) / sxx) : 0;
        const tTest = stdErrorBeta > 0 ? rawBeta / stdErrorBeta : 0;
        const significance = twoTailedPValue(tTest);
        const lastTValue = stdDevError > 0 ? lastResidual / stdDevError : 0;
        const lastPValue = twoTailedPValue(lastTValue);

        const lastAligned = aligned[aligned.length - 1];
        const lastSpread = lastAligned.stock - lastAligned.bench;
        const lastRatio = lastAligned.bench > 0 ? lastAligned.stock / lastAligned.bench : null;

        const minX = Math.min(...points.map(p => p.x));
        const maxX = Math.max(...points.map(p => p.x));

        const payload = {
            ticker: cleanTicker,
            companyName: stockQuote?.longName || stockQuote?.shortName || cleanTicker,
            benchmark,
            benchmarkName: benchQuote?.shortName || benchQuote?.longName || benchmark,
            range,
            interval,
            winsorize,
            startDate: aligned[0].date,
            endDate: lastAligned.date,
            points,
            regressionLine: [
                { x: minX, y: rawBeta * minX + alpha },
                { x: maxX, y: rawBeta * maxX + alpha }
            ],
            stats: {
                rawBeta,
                adjustedBeta,
                alpha,
                rSquared,
                r,
                stdDevError,
                stdErrorAlpha,
                stdErrorBeta,
                tTest,
                significance,
                lastTValue,
                lastPValue,
                numberOfPoints: n,
                lastSpread,
                lastRatio
            },
            history: {
                dates: aligned.map(a => a.date),
                stockPrices: aligned.map(a => a.stock),
                benchPrices: aligned.map(a => a.bench)
            }
        };

        betaCache.set(cacheKey, { ts: Date.now(), data: payload });
        return payload;
    });
}
