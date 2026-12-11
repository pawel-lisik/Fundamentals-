import { ipcMain } from 'electron';

export interface EconForecastDeps {
    yahooFinance: any;
}

const CACHE_TTL = 15 * 60 * 1000;
const ecfcCache = new Map<string, { ts: number; data: any }>();
const wirpCache = new Map<string, { ts: number; data: any }>();

const SIMPLE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
};

// ==========================================
// 1. HELPERY SIECIOWE
// ==========================================

async function fetchTextWithTimeout(url: string, timeoutMs = 15000): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const resp = await fetch(url, { headers: SIMPLE_HEADERS, signal: controller.signal });
        if (!resp.ok) {
            console.warn(`[EconForecast] HTTP ${resp.status} -> ${url}`);
            return null;
        }
        return await resp.text();
    } catch (err: any) {
        console.warn(`[EconForecast] Błąd (${err?.name || err?.message}) -> ${url}`);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
    return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                resolve(fallback);
            }
        }, timeoutMs);

        promise
            .then((val) => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(val);
                }
            })
            .catch(() => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(fallback);
                }
            });
    });
}

async function fetchFredCsv(seriesId: string): Promise<{ date: string; value: number }[]> {
    const text = await fetchTextWithTimeout(
        `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`,
        15000
    );
    if (!text) return [];
    const lines = text.trim().split(/\r?\n/).slice(1);
    const out: { date: string; value: number }[] = [];
    for (const line of lines) {
        const parts = line.split(',');
        if (parts.length < 2) continue;
        const val = parseFloat(parts[1]);
        if (parts[0] && Number.isFinite(val)) {
            out.push({ date: parts[0].trim(), value: val });
        }
    }
    console.log(`[EconForecast] FRED ${seriesId}: ${out.length} pkt`);
    return out;
}

async function fetchImfIndicator(indicator: string, iso3: string): Promise<Record<string, number>> {
    const text = await fetchTextWithTimeout(
        `https://www.imf.org/external/datamapper/api/v1/${indicator}/${iso3}`,
        15000
    );
    if (!text) return {};
    try {
        const json: any = JSON.parse(text);
        const raw = json?.values?.[indicator]?.[iso3] || {};
        const out: Record<string, number> = {};
        for (const [yr, v] of Object.entries(raw)) {
            const num = Number(v);
            if (Number.isFinite(num)) out[yr] = num;
        }
        console.log(`[EconForecast] IMF ${indicator}/${iso3}: ${Object.keys(out).length} lat`);
        return out;
    } catch {
        return {};
    }
}

// ==========================================
// 2. ECFC — ECONOMIC FORECASTS
// ==========================================

const ECFC_COUNTRIES: Record<string, { name: string; imf: string; hasFomc?: boolean }> = {
    US: { name: 'United States',  imf: 'USA', hasFomc: true },
    PL: { name: 'Poland',         imf: 'POL' },
    EA: { name: 'Euro Area',      imf: 'EURO' },
    DE: { name: 'Germany',        imf: 'DEU' },
    UK: { name: 'United Kingdom', imf: 'GBR' },
    JP: { name: 'Japan',          imf: 'JPN' },
    AU: { name: 'Australia',      imf: 'AUS' },
    CN: { name: 'China',          imf: 'CHN' },
    CA: { name: 'Canada',         imf: 'CAN' }
};

async function buildFomcSepPayload(countryCode: string, countryName: string) {
    const nowYear = new Date().getFullYear();

    // Pobieranie sekwencyjne/w małych paczkach, żeby FRED nie ucinał równoległych połączeń
    const gdp = await fetchFredCsv('GDPC1MD');
    const unemp = await fetchFredCsv('UNRATEMD');
    const pce = await fetchFredCsv('PCECTPIMD');
    const corePce = await fetchFredCsv('JCXFEMD');
    const fedRate = await fetchFredCsv('FEDTARMD');

    const toYearMap = (pts: { date: string; value: number }[]) => {
        const m: Record<string, number> = {};
        for (const p of pts) m[p.date.slice(0, 4)] = p.value;
        return m;
    };

    const maps = {
        gdp: toYearMap(gdp),
        unemp: toYearMap(unemp),
        pce: toYearMap(pce),
        corePce: toYearMap(corePce),
        fedRate: toYearMap(fedRate)
    };

    const yearSet = new Set<string>();
    Object.values(maps).forEach(m => Object.keys(m).forEach(y => yearSet.add(y)));
    const years = Array.from(yearSet).sort().slice(-8);

    return {
        countryCode,
        countryName,
        contributor: 'fomc',
        contributorLabel: 'FOMC SEP (Federal Reserve Median via FRED)',
        actualCutoffYear: nowYear - 1,
        years,
        sections: [
            {
                title: 'Economic Activity (FOMC SEP Median)',
                rows: [
                    { id: 'gdp',      label: 'Real GDP (Q4/Q4 %)',     values: maps.gdp },
                    { id: 'pce',      label: 'PCE Inflation (Q4/Q4 %)', values: maps.pce },
                    { id: 'core_pce', label: 'Core PCE Inflation (%)',  values: maps.corePce },
                    { id: 'unemp',    label: 'Unemployment Rate (%)',   values: maps.unemp }
                ]
            },
            {
                title: 'Interest Rates (Dot Plot Median)',
                rows: [
                    { id: 'fed_rate', label: 'Federal Funds Rate (%)',  values: maps.fedRate }
                ]
            }
        ]
    };
}

async function buildEcfcPayload(countryCode: string, contributor: 'imf' | 'fomc') {
    const meta = ECFC_COUNTRIES[countryCode] || ECFC_COUNTRIES.US;
    const nowYear = new Date().getFullYear();

    if (contributor === 'fomc' && meta.hasFomc) {
        return buildFomcSepPayload(countryCode, meta.name);
    }

    const [gdp, cpi, unemp] = await Promise.all([
        fetchImfIndicator('NGDP_RPCH', meta.imf),
        fetchImfIndicator('PCPIPCH', meta.imf),
        fetchImfIndicator('LUR', meta.imf)
    ]);
    const [ca, budget, fomcRate] = await Promise.all([
        fetchImfIndicator('BCA_NGDPD', meta.imf),
        fetchImfIndicator('GGXCNL_NGDP', meta.imf),
        countryCode === 'US' ? fetchFredCsv('FEDTARMD') : Promise.resolve([])
    ]);

    const hasImfData = Object.keys(gdp).length > 0 || Object.keys(cpi).length > 0;
    if (!hasImfData && meta.hasFomc) {
        return buildFomcSepPayload(countryCode, meta.name);
    }

    const years: string[] = [];
    for (let y = nowYear - 4; y <= nowYear + 4; y++) years.push(String(y));

    const rateMap: Record<string, number> = {};
    for (const p of fomcRate) rateMap[p.date.slice(0, 4)] = p.value;

    const sections: any[] = [
        {
            title: 'Economic Activity',
            rows: [
                { id: 'gdp',   label: 'Real GDP (YoY%)',  values: gdp },
                { id: 'cpi',   label: 'CPI (YoY%)',       values: cpi },
                { id: 'unemp', label: 'Unemployment (%)', values: unemp }
            ]
        },
        {
            title: 'External Balance',
            rows: [{ id: 'ca', label: 'Curr. Acct. (% of GDP)', values: ca }]
        },
        {
            title: 'Fiscal Balance',
            rows: [{ id: 'budget', label: 'Budget (% of GDP)', values: budget }]
        }
    ];

    if (Object.keys(rateMap).length > 0) {
        sections.push({
            title: 'Interest Rates (FOMC Median)',
            rows: [{ id: 'cb_rate', label: 'Central Bank Rate (%)', values: rateMap }]
        });
    }

    return {
        countryCode,
        countryName: meta.name,
        contributor: 'imf',
        contributorLabel: hasImfData ? 'IMF World Economic Outlook (Official)' : 'IMF API niedostępne',
        actualCutoffYear: nowYear - 1,
        years,
        sections
    };
}

// ==========================================
// 3. WIRP — WORLD INTEREST RATE PROBABILITY
// ==========================================

const FOMC_MEETINGS = [
    '2026-12-09',
    '2027-01-27',
    '2027-03-17',
    '2027-04-28',
    '2027-06-09',
    '2027-07-28',
    '2027-09-15',
    '2027-10-27',
    '2027-12-08',
    '2028-01-26'
];

const FOMC_MONTH_SET = new Set(FOMC_MEETINGS.map(d => d.slice(0, 7)));
const FUTURES_MONTH_CODES = ['F', 'G', 'H', 'J', 'K', 'M', 'N', 'Q', 'U', 'V', 'X', 'Z'];

function ymToZqSymbol(year: number, month1Based: number): string {
    const yy = String(year).slice(-2);
    return `ZQ${FUTURES_MONTH_CODES[month1Based - 1]}${yy}.CBT`;
}

function shiftMonth(isoDate: string, delta: number): { year: number; month: number; ym: string; symbol: string } {
    const [yStr, mStr] = isoDate.split('-');
    const d = new Date(Date.UTC(parseInt(yStr, 10), parseInt(mStr, 10) - 1 + delta, 1));
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const ym = `${year}-${String(month).padStart(2, '0')}`;
    return { year, month, ym, symbol: ymToZqSymbol(year, month) };
}

function daysInMonth(year: number, month1Based: number): number {
    return new Date(year, month1Based, 0).getDate();
}

function impliedPostMeetingRate(avgMonthRate: number, startRate: number, isoDate: string): number {
    const [yStr, mStr, dStr] = isoDate.split('-');
    const y = parseInt(yStr, 10);
    const m = parseInt(mStr, 10);
    const day = parseInt(dStr, 10);
    const totalDays = daysInMonth(y, m);
    const daysAfter = Math.max(1, totalDays - day);
    const daysBefore = totalDays - daysAfter;

    // Zabezpieczenie przed amplifikacją błędu, gdy posiedzenie jest pod sam koniec miesiąca
    if (daysAfter < 7) return avgMonthRate;
    const raw = (avgMonthRate * totalDays - startRate * daysBefore) / daysAfter;
    // Clamp ±0.75% względem średniej miesiąca, żeby uniknąć artefaktów
    return Math.max(avgMonthRate - 0.75, Math.min(avgMonthRate + 0.75, raw));
}

function computeStepProbabilities(impliedRate: number, gridRates: number[]): Record<string, number> {
    const probs: Record<string, number> = {};
    const step = 0.25;
    const lower = Math.floor(impliedRate / step) * step;
    const upper = lower + step;
    const pUpper = Math.min(1, Math.max(0, (impliedRate - lower) / step));
    const pLower = 1 - pUpper;

    for (const r of gridRates) {
        const key = r.toFixed(2);
        if (Math.abs(r - lower) < 0.001) probs[key] = Number((pLower * 100).toFixed(1));
        else if (Math.abs(r - upper) < 0.001) probs[key] = Number((pUpper * 100).toFixed(1));
        else probs[key] = 0;
    }
    return probs;
}

async function buildWirpPayload(yahooFinance: any) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const upcoming = FOMC_MEETINGS.filter(d => d >= todayIso).slice(0, 8);

    const lowerPts = await fetchFredCsv('DFEDTARL');
    const upperPts = await fetchFredCsv('DFEDTARU');
    const effPts = await fetchFredCsv('DFF');

    const targetLower = lowerPts.length > 0 ? lowerPts[lowerPts.length - 1].value : 3.50;
    const targetUpper = upperPts.length > 0 ? upperPts[upperPts.length - 1].value : targetLower + 0.25;
    const currentEffective = effPts.length > 0 ? effPts[effPts.length - 1].value : (targetLower + targetUpper) / 2;
    const currentMid = (targetLower + targetUpper) / 2;

    // Dla każdego posiedzenia dobieramy najlepszy kontrakt ZQ:
    // Jeśli następny miesiąc NIE ma posiedzenia FOMC, używamy czystego kontraktu M+1 (metodologia CME FedWatch)
    const meetingPlans = upcoming.map((isoDate) => {
        const curM = shiftMonth(isoDate, 0);
        const nextM = shiftMonth(isoDate, 1);
        const prevM = shiftMonth(isoDate, -1);
        const useNextCleanMonth = !FOMC_MONTH_SET.has(nextM.ym);
        return {
            isoDate,
            primarySymbol: useNextCleanMonth ? nextM.symbol : curM.symbol,
            fallbackSymbol: curM.symbol,
            prevCleanSymbol: !FOMC_MONTH_SET.has(prevM.ym) ? prevM.symbol : null,
            useNextCleanMonth
        };
    });

    const allSymbols = Array.from(
        new Set(
            meetingPlans.flatMap(p =>
                [p.primarySymbol, p.fallbackSymbol, p.prevCleanSymbol].filter(Boolean) as string[]
            )
        )
    );

    const quoteMap = new Map<string, number>();
    const quotesRaw = await withTimeout<any>(
        yahooFinance.quote(allSymbols, {}, { validateResult: false }),
        8000,
        []
    );
    const arr: any[] = Array.isArray(quotesRaw) ? quotesRaw : (quotesRaw ? [quotesRaw] : []);
    for (const q of arr) {
        if (q?.symbol && q?.regularMarketPrice != null) {
            quoteMap.set(String(q.symbol).toUpperCase(), Number(q.regularMarketPrice));
        }
    }

    // Historia 3M dla pierwszych 4 posiedzeń
    const end = new Date();
    const start = new Date();
    start.setDate(start.getDate() - 100);
    const p1 = start.toISOString().slice(0, 10);
    const p2 = end.toISOString().slice(0, 10);

    const histMap = new Map<string, { date: string; price: number }[]>();
    const histTargets = Array.from(new Set(meetingPlans.slice(0, 4).map(p => p.primarySymbol)));

    await Promise.all(
        histTargets.map(async (sym) => {
            const res: any = await withTimeout(
                yahooFinance.chart(sym, { period1: p1, period2: p2, interval: '1d' }),
                6000,
                null
            );
            const pts = (res?.quotes || [])
                .filter((q: any) => q?.date && q?.close != null)
                .map((q: any) => ({
                    date: new Date(q.date).toISOString().slice(0, 10),
                    price: Number(q.close)
                }));
            histMap.set(sym, pts);
        })
    );

    const rawImplied: number[] = [];
    let runningRate = currentEffective;

    const meetingCalcs = meetingPlans.map((plan) => {
        const primaryPrice = quoteMap.get(plan.primarySymbol);
        const fallbackPrice = quoteMap.get(plan.fallbackSymbol);
        const prevCleanPrice = plan.prevCleanSymbol ? quoteMap.get(plan.prevCleanSymbol) : undefined;
        const startRateForMonth =
            prevCleanPrice != null && prevCleanPrice > 80 && prevCleanPrice < 100.5
                ? 100 - prevCleanPrice
                : runningRate;

        let implied = runningRate;
        let usedSymbol = plan.primarySymbol;
        let usedPrice: number | null = primaryPrice ?? null;

        if (plan.useNextCleanMonth && primaryPrice != null && primaryPrice > 80 && primaryPrice < 100.5) {
            // Czysty miesiąc bez posiedzenia FOMC -> stopa wprost z 100 - cena
            implied = 100 - primaryPrice;
        } else if (fallbackPrice != null && fallbackPrice > 80 && fallbackPrice < 100.5) {
            usedSymbol = plan.fallbackSymbol;
            usedPrice = fallbackPrice;
            const avgRate = 100 - fallbackPrice;
            implied = impliedPostMeetingRate(avgRate, startRateForMonth, plan.isoDate);
        }

        runningRate = implied;
        rawImplied.push(implied);

        return {
            isoDate: plan.isoDate,
            symbol: usedSymbol,
            futuresPrice: usedPrice,
            impliedRate: implied,
            useNextCleanMonth: plan.useNextCleanMonth,
            startRateForMonth
        };
    });

    const minRate = Math.floor((Math.min(currentMid, ...rawImplied) - 0.25) / 0.25) * 0.25;
    const maxRate = Math.ceil((Math.max(currentMid, ...rawImplied) + 0.25) / 0.25) * 0.25;
    const rateColumns: number[] = [];
    for (let r = Math.max(0, minRate); r <= maxRate + 0.001; r += 0.25) {
        rateColumns.push(Number(r.toFixed(2)));
    }

    const meetings = meetingCalcs.map((mc) => {
        const probs = computeStepProbabilities(mc.impliedRate, rateColumns);
        const histPts = histMap.get(mc.symbol) || [];

        const topRates = Object.entries(probs)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([k]) => Number(k));

        const history = histPts.map((pt) => {
            const avgR = 100 - pt.price;
            const imp = mc.useNextCleanMonth
                ? avgR
                : impliedPostMeetingRate(avgR, mc.startRateForMonth, mc.isoDate);
            const pMap = computeStepProbabilities(imp, rateColumns);
            return {
                date: pt.date,
                impliedRate: Number(imp.toFixed(3)),
                probs: topRates.reduce((acc: Record<string, number>, r) => {
                    acc[r.toFixed(2)] = pMap[r.toFixed(2)] ?? 0;
                    return acc;
                }, {})
            };
        });

        const hikesCuts25 = (mc.impliedRate - currentEffective) / 0.25;

        return {
            meetingDate: mc.isoDate,
            symbol: mc.symbol,
            futuresPrice: mc.futuresPrice,
            impliedRate: Number(mc.impliedRate.toFixed(3)),
            hikesCuts25: Number(hikesCuts25.toFixed(2)),
            probs,
            topRates: topRates.map(r => r.toFixed(2)),
            history
        };
    });

    return {
        country: 'United States',
        instrument: 'Futures: 30-Day Fed Funds (CBOT ZQ)',
        calculatedDate: todayIso,
        currentRange: `${targetLower.toFixed(2)}–${targetUpper.toFixed(2)}%`,
        currentEffective: Number(currentEffective.toFixed(2)),
        rateColumns: rateColumns.map(r => r.toFixed(2)),
        meetings
    };
}

export function registerEconForecastHandlers({ yahooFinance }: EconForecastDeps) {
    ipcMain.handle(
        'get-ecfc-data',
        async (_event, params?: { country?: string; contributor?: 'imf' | 'fomc'; forceRefresh?: boolean }) => {
            const country = String(params?.country || 'US').toUpperCase();
            const contributor = params?.contributor === 'fomc' ? 'fomc' : 'imf';
            const cacheKey = `${country}_${contributor}`;

            const cached = ecfcCache.get(cacheKey);
            if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) {
                return cached.data;
            }

            const data = await buildEcfcPayload(country, contributor);
            if (data.years && data.years.length > 0) {
                ecfcCache.set(cacheKey, { ts: Date.now(), data });
            }
            return data;
        }
    );

    ipcMain.handle('get-wirp-data', async (_event, params?: { forceRefresh?: boolean }) => {
        const cached = wirpCache.get('US');
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) {
            return cached.data;
        }

        const data = await buildWirpPayload(yahooFinance);
        wirpCache.set('US', { ts: Date.now(), data });
        return data;
    });
}
