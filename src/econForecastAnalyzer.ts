import { ipcMain } from 'electron';

export interface EconForecastDeps {
    yahooFinance: any;
}

const CACHE_TTL = 15 * 60 * 1000;
const ecfcCache = new Map<string, { ts: number; data: any }>();
const wirpCache = new Map<string, { ts: number; data: any }>();

const ifmoCache = new Map<string, { ts: number; data: any }>();
const crisCache = new Map<string, { ts: number; data: any }>();
const ecsuCache = new Map<string, { ts: number; data: any }>();


const SIMPLE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
};

// ==========================================
// 1. HELPERY SIECIOWE
// ==========================================

async function fetchTextWithTimeout(
    url: string,
    timeoutMs = 15000,
    extraHeaders?: Record<string, string>
): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const resp = await fetch(url, {
            headers: { ...SIMPLE_HEADERS, ...(extraHeaders || {}) },
            signal: controller.signal
        });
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

    ipcMain.handle('get-ifmo-data', async (_event, params?: { forceRefresh?: boolean }) => {
        const cached = ifmoCache.get('G10');
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) return cached.data;
        const data = await buildIfmoPayload();
        ifmoCache.set('G10', { ts: Date.now(), data });
        return data;
    });

    ipcMain.handle('get-cris-data', async (_event, params?: { forceRefresh?: boolean }) => {
        const cached = crisCache.get('EU');
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) return cached.data;
        const data = await buildCrisPayload(yahooFinance);
        crisCache.set('EU', { ts: Date.now(), data });
        return data;
    });

    ipcMain.handle('get-ecsu-data', async (_event, params?: { country?: string; forceRefresh?: boolean }) => {
        const country = String(params?.country || 'US').toUpperCase();
        const cached = ecsuCache.get(country);
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) return cached.data;
        const data = await buildEcsuPayload(yahooFinance, country);
        if (data.sectors && data.sectors.length > 0) {
            ecsuCache.set(country, { ts: Date.now(), data });
        }
        return data;
    });


}

// ==========================================
// 4. IFMO — INFLATION MONITOR
// ==========================================
// ==========================================
// 4. IFMO — INFLATION MONITOR
// ==========================================

interface IfmoCountryDef {
    code: string;
    name: string;
    imf: string;
    oecdArea: string;
    oecdFreq: 'M' | 'Q';
    oecdMethodology: 'N' | 'H';
    cpiSeries: string;
    cpiIsIndex: boolean; // true -> liczymy YoY z indeksu; false -> seria już jest w % YoY
    rateSeries: string;
    targetLabel: string;
    targetMid: number;
    targetTol: number;
}

const IFMO_COUNTRIES: IfmoCountryDef[] = [
    { code: 'US', name: 'U.S.',        imf: 'USA',  oecdArea: 'USA',  oecdFreq: 'M', oecdMethodology: 'N', cpiSeries: 'CPIAUCSL',           cpiIsIndex: true, rateSeries: 'FEDFUNDS',        targetLabel: '2.0',       targetMid: 2.0, targetTol: 0.2 },
    { code: 'EA', name: 'Euro Area',   imf: 'EURO', oecdArea: 'EA20', oecdFreq: 'M', oecdMethodology: 'H', cpiSeries: 'CP0000EZ19M086NEST', cpiIsIndex: true, rateSeries: 'ECBDFR',          targetLabel: '2.0',       targetMid: 2.0, targetTol: 0.2 },
    { code: 'JP', name: 'Japan',       imf: 'JPN',  oecdArea: 'JPN',  oecdFreq: 'M', oecdMethodology: 'N', cpiSeries: 'JPNCPIALLMINMEI',    cpiIsIndex: true, rateSeries: 'IRSTCI01JPM156N', targetLabel: '2.0',       targetMid: 2.0, targetTol: 0.2 },
    { code: 'UK', name: 'U.K.',        imf: 'GBR',  oecdArea: 'GBR',  oecdFreq: 'M', oecdMethodology: 'N', cpiSeries: 'CP0000GBM086NEST',   cpiIsIndex: true, rateSeries: 'IUDSOIA',         targetLabel: '2.0',       targetMid: 2.0, targetTol: 0.2 },
    { code: 'CA', name: 'Canada',      imf: 'CAN',  oecdArea: 'CAN',  oecdFreq: 'M', oecdMethodology: 'N', cpiSeries: 'CANCPIALLMINMEI',    cpiIsIndex: true, rateSeries: 'IRSTCI01CAM156N', targetLabel: '2.0(+/-1)', targetMid: 2.0, targetTol: 1.0 },
    { code: 'AU', name: 'Australia',   imf: 'AUS',  oecdArea: 'AUS',  oecdFreq: 'Q', oecdMethodology: 'N', cpiSeries: 'AUSCPIALLQINMEI',    cpiIsIndex: true, rateSeries: 'IRSTCI01AUM156N', targetLabel: '2.0-3.0',   targetMid: 2.5, targetTol: 0.5 },
    { code: 'CH', name: 'Switzerland', imf: 'CHE',  oecdArea: 'CHE',  oecdFreq: 'M', oecdMethodology: 'N', cpiSeries: 'CP0000CHM086NEST',   cpiIsIndex: true, rateSeries: 'IRSTCI01CHM156N', targetLabel: '<2.0',      targetMid: 1.0, targetTol: 1.0 },
    { code: 'PL', name: 'Poland',      imf: 'POL',  oecdArea: 'POL',  oecdFreq: 'M', oecdMethodology: 'N', cpiSeries: 'CP0000PLM086NEST',   cpiIsIndex: true, rateSeries: 'IR3TIB01PLM156N', targetLabel: '2.5(+/-1)', targetMid: 2.5, targetTol: 1.0 }
];

function normalizeOecdDate(period: string): string | null {
    const p = period.trim();
    if (/^\d{4}-\d{2}$/.test(p)) return `${p}-01`;
    const q = p.match(/^(\d{4})-Q([1-4])$/i);
    if (q) {
        const monthMap: Record<string, string> = { '1': '03', '2': '06', '3': '09', '4': '12' };
        return `${q[1]}-${monthMap[q[2]]}-01`;
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return p;
    return null;
}

async function fetchOecdCpiYoY(
    area: string,
    freq: 'M' | 'Q',
    methodology: 'N' | 'H'
): Promise<{ date: string; value: number }[]> {
    const startYear = new Date().getFullYear() - 10;
    const url =
        `https://sdmx.oecd.org/public/rest/data/OECD.SDD.TPS,DSD_PRICES@DF_PRICES_ALL,1.0/` +
        `${area}.${freq}.${methodology}.CPI.PA._T.N.GY?startPeriod=${startYear}-01&format=csvfile`;

    const text = await fetchTextWithTimeout(url, 12000, { Accept: 'text/csv' });
    if (!text) return [];

    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) return [];

    const headers = lines[0].split(',').map(h => h.replace(/^"|"$/g, '').trim().toUpperCase());
    const timeIdx = headers.indexOf('TIME_PERIOD');
    const valIdx = headers.indexOf('OBS_VALUE');
    if (timeIdx === -1 || valIdx === -1) return [];

    const out: { date: string; value: number }[] = [];
    for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',');
        if (cols.length <= Math.max(timeIdx, valIdx)) continue;
        const date = normalizeOecdDate(cols[timeIdx].replace(/^"|"$/g, ''));
        const val = parseFloat(cols[valIdx].replace(/^"|"$/g, ''));
        if (date && Number.isFinite(val)) {
            out.push({ date, value: Number(val.toFixed(2)) });
        }
    }

    out.sort((a, b) => a.date.localeCompare(b.date));
    return out;
}

function calcIndexYoY(pts: { date: string; value: number }[], isQuarterly = false): { date: string; value: number }[] {
    const step = isQuarterly ? 4 : 12;
    const out: { date: string; value: number }[] = [];
    for (let i = step; i < pts.length; i++) {
        const prev = pts[i - step].value;
        if (prev > 0) {
            out.push({
                date: pts[i].date,
                value: Number((((pts[i].value - prev) / prev) * 100).toFixed(2))
            });
        }
    }
    return out;
}

async function fetchGoogleNewsSimple(query: string, limit = 6): Promise<{ title: string; link: string; time: string }[]> {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
    const xml = await fetchTextWithTimeout(url, 8000);
    if (!xml) return [];
    const items: { title: string; link: string; time: string }[] = [];
    const re = /<item>([\s\S]*?)<\/item>/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml)) !== null && items.length < limit) {
        const block = m[1];
        const getTag = (t: string) => {
            const r = block.match(new RegExp(`<${t}>([\\s\\S]*?)<\\/${t}>`));
            return r ? r[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '').trim() : '';
        };
        const title = getTag('title');
        const link = getTag('link');
        const pub = getTag('pubDate');
        const dt = pub ? new Date(pub) : null;
        const time = dt && !isNaN(dt.getTime())
            ? dt.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })
            : '';
        if (title && link) items.push({ title, link, time });
    }
    return items;
}

async function buildIfmoPayload() {
    const nowYear = String(new Date().getFullYear());
    const nextYear = String(new Date().getFullYear() + 1);

    const rows: any[] = [];
    const CHUNK = 4;

    for (let i = 0; i < IFMO_COUNTRIES.length; i += CHUNK) {
        const slice = IFMO_COUNTRIES.slice(i, i + CHUNK);
        const batch = await Promise.all(
            slice.map(async (c) => {
                const [oecdCpi, fredRaw, rateRaw, imfCpi, imfGap] = await Promise.all([
                    fetchOecdCpiYoY(c.oecdArea, c.oecdFreq, c.oecdMethodology),
                    fetchFredCsv(c.cpiSeries),
                    fetchFredCsv(c.rateSeries),
                    fetchImfIndicator('PCPIPCH', c.imf),
                    fetchImfIndicator('NGAP_NPGDP', c.imf)
                ]);

                const isQuarterly = c.cpiSeries.includes('QINMEI');
                const fredSeries = c.cpiIsIndex ? calcIndexYoY(fredRaw, isQuarterly) : fredRaw;

                const lastOecdDate = oecdCpi.length > 0 ? oecdCpi[oecdCpi.length - 1].date : '';
                const lastFredDate = fredSeries.length > 0 ? fredSeries[fredSeries.length - 1].date : '';
                const cpiSeries = lastOecdDate >= lastFredDate && oecdCpi.length > 0 ? oecdCpi : fredSeries;

                const latestCpi = cpiSeries.length > 0 ? cpiSeries[cpiSeries.length - 1].value : (imfCpi[nowYear] ?? null);
                const nominalRate = rateRaw.length > 0 ? rateRaw[rateRaw.length - 1].value : null;
                const realRate = nominalRate != null && latestCpi != null ? Number((nominalRate - latestCpi).toFixed(2)) : null;

                const forecast = imfCpi[nextYear] ?? imfCpi[nowYear] ?? null;
                const outputGap = imfGap[nowYear] ?? imfGap[String(Number(nowYear) - 1)] ?? null;

                const diffTarget = latestCpi != null ? Number((latestCpi - c.targetMid).toFixed(2)) : null;
                const inRangeActual = latestCpi != null && Math.abs(latestCpi - c.targetMid) <= c.targetTol;
                const diffFcst = forecast != null ? Number((forecast - c.targetMid).toFixed(2)) : null;
                const inRangeFcst = forecast != null && Math.abs(forecast - c.targetMid) <= c.targetTol;

                return {
                    code: c.code,
                    name: c.name,
                    headline: latestCpi,
                    targetLabel: c.targetLabel,
                    diffTarget,
                    inRangeActual,
                    forecast,
                    diffFcst,
                    inRangeFcst,
                    nominalRate: nominalRate != null ? Number(nominalRate.toFixed(2)) : null,
                    realRate,
                    outputGap: outputGap != null ? Number(outputGap.toFixed(2)) : null,
                    history: cpiSeries.slice(-120) // ostatnie 10 lat do wykresu
                };
            })
        );
        rows.push(...batch);
    }

    const news = await fetchGoogleNewsSimple('inflation OR CPI OR "central bank" interest rates when:7d', 6);
    return { updatedAt: new Date().toISOString(), rows, news };
}

// ==========================================
// 5. CRIS — CRISIS MONITOR
// ==========================================

const CRIS_COUNTRIES = [
    { code: 'DE', name: 'Germany',  imf: 'DEU', idxSym: '^GDAXI',     bondSeries: 'IRLTLT01DEM156N' },
    { code: 'FR', name: 'France',   imf: 'FRA', idxSym: '^FCHI',      bondSeries: 'IRLTLT01FRM156N' },
    { code: 'IT', name: 'Italy',    imf: 'ITA', idxSym: 'FTSEMIB.MI', bondSeries: 'IRLTLT01ITM156N' },
    { code: 'ES', name: 'Spain',    imf: 'ESP', idxSym: '^IBEX',      bondSeries: 'IRLTLT01ESM156N' },
    { code: 'GR', name: 'Greece',   imf: 'GRC', idxSym: 'GD.AT',      bondSeries: 'IRLTLT01GRM156N' },
    { code: 'PT', name: 'Portugal', imf: 'PRT', idxSym: 'PSI20.LS',   bondSeries: 'IRLTLT01PTM156N' },
    { code: 'IE', name: 'Ireland',  imf: 'IRL', idxSym: '^ISEQ',      bondSeries: 'IRLTLT01IEM156N' },
    { code: 'PL', name: 'Poland',   imf: 'POL', idxSym: 'WIG20.WA',   bondSeries: 'IRLTLT01PLM156N' },
    { code: 'HU', name: 'Hungary',  imf: 'HUN', idxSym: '^BUX.BD',    bondSeries: 'IRLTLT01HUM156N' },
    { code: 'US', name: 'U.S.',     imf: 'USA', idxSym: '^GSPC',      bondSeries: 'IRLTLT01USM156N' }
];

async function buildCrisPayload(yahooFinance: any) {
    const nowYear = String(new Date().getFullYear());
    const prevYear = String(new Date().getFullYear() - 1);

    const syms = CRIS_COUNTRIES.map(c => c.idxSym);
    const quotesRaw = await withTimeout<any>(
        yahooFinance.quote(syms, {}, { validateResult: false }),
        8000,
        []
    );
    const qArr: any[] = Array.isArray(quotesRaw) ? quotesRaw : (quotesRaw ? [quotesRaw] : []);
    const qMap = new Map<string, any>();
    for (const q of qArr) {
        if (q?.symbol) qMap.set(String(q.symbol).toUpperCase(), q);
    }

    const rows: any[] = [];
    const CHUNK = 4;

    for (let i = 0; i < CRIS_COUNTRIES.length; i += CHUNK) {
        const slice = CRIS_COUNTRIES.slice(i, i + CHUNK);
        const batch = await Promise.all(
            slice.map(async (c) => {
                const [bondPts, imfGdp, imfDebt, imfBudget, imfCpi] = await Promise.all([
                    fetchFredCsv(c.bondSeries),
                    fetchImfIndicator('NGDP_RPCH', c.imf),
                    fetchImfIndicator('GGXWDG_NGDP', c.imf),
                    fetchImfIndicator('GGXCNL_NGDP', c.imf),
                    fetchImfIndicator('PCPIPCH', c.imf)
                ]);

                const q = qMap.get(c.idxSym.toUpperCase());
                const yield10y = bondPts.length > 0 ? bondPts[bondPts.length - 1].value : null;
                const prevYield = bondPts.length > 1 ? bondPts[bondPts.length - 2].value : null;
                const chgBps = yield10y != null && prevYield != null ? Math.round((yield10y - prevYield) * 100) : null;

                return {
                    code: c.code,
                    name: c.name,
                    idxSym: c.idxSym,
                    idxLast: q?.regularMarketPrice != null ? Number(q.regularMarketPrice) : null,
                    idxChgPct: q?.regularMarketChangePercent != null ? Number(q.regularMarketChangePercent) : null,
                    yield10y: yield10y != null ? Number(yield10y.toFixed(2)) : null,
                    yieldChgBps: chgBps,
                    spreadBundBps: null as number | null,
                    gdp: imfGdp[nowYear] ?? imfGdp[prevYear] ?? null,
                    debtGdp: imfDebt[nowYear] ?? imfDebt[prevYear] ?? null,
                    budgetGdp: imfBudget[nowYear] ?? imfBudget[prevYear] ?? null,
                    cpi: imfCpi[nowYear] ?? imfCpi[prevYear] ?? null,
                    bondHistory: bondPts.slice(-60) // ostatnie 5 lat (miesięcznie)
                };
            })
        );
        rows.push(...batch);
    }

    // Wyliczenie spreadu 10Y vs Niemcy (Bund) w punktach bazowych
    const deYield = rows.find(r => r.code === 'DE')?.yield10y ?? null;
    if (deYield != null) {
        for (const r of rows) {
            if (r.yield10y != null) {
                r.spreadBundBps = Math.round((r.yield10y - deYield) * 100);
            }
        }
    }

    const news = await fetchGoogleNewsSimple('Europe sovereign debt OR bond yields OR ECB crisis when:7d', 6);
    return { updatedAt: new Date().toISOString(), rows, news };
}


// ==========================================
// 6. ECSU — ECONOMIC SURPRISE MONITOR
// ==========================================

function classifyEcsuSector(title: string): { sector: string; invert: boolean } {
    const t = (title || '').toLowerCase();
    const invert = /\b(unemployment|jobless claims|continuing claims|layoffs|cpi|ppi|pce|inflation)\b/i.test(t);

    if (/\b(home|housing|building permits|mortgage|real estate|nahb|construction)\b/i.test(t)) {
        return { sector: 'Housing & Real Estate', invert };
    }
    if (/\b(payroll|employment|unemployment|jobless|jolts|adp|wage|hourly earnings|labor)\b/i.test(t)) {
        return { sector: 'Labor Market', invert };
    }
    if (/\b(industrial|manufacturing|durable goods|factory orders|capacity utilization|ism manufacturing)\b/i.test(t)) {
        return { sector: 'Industrial Sector', invert };
    }
    if (/\b(cpi|ppi|pce|inflation|import price|export price)\b/i.test(t)) {
        return { sector: 'Inflation & Prices', invert };
    }
    if (/\b(retail sales|personal income|personal spending|consumer credit|consumer confidence|michigan|sentiment)\b/i.test(t)) {
        return { sector: 'Personal & Retail', invert };
    }
    return { sector: 'Surveys & General', invert };
}

async function buildEcsuPayload(yahooFinance: any, country: string) {
    const toDate = new Date();
    const fromDate = new Date(Date.now() - 60 * 86400000);

    const qs = new URLSearchParams({
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        countries: country.toUpperCase()
    });

        const text = await fetchTextWithTimeout(
        `https://economic-calendar.tradingview.com/events?${qs.toString()}`,
        12000,
        {
            'Origin': 'https://www.tradingview.com',
            'Referer': 'https://www.tradingview.com/',
            'Accept': 'application/json'
        }
    );

    const json: any = text ? JSON.parse(text) : {};
    const rawList: any[] = Array.isArray(json?.result) ? json.result : [];

    const releases: any[] = [];
    for (const ev of rawList) {
        if (ev?.actual == null || ev?.forecast == null || !ev?.title || !ev?.date) continue;
        const actual = Number(ev.actual);
        const forecast = Number(ev.forecast);
        const previous = ev.previous != null ? Number(ev.previous) : null;
        if (!Number.isFinite(actual) || !Number.isFinite(forecast)) continue;

        const { sector, invert } = classifyEcsuSector(String(ev.title));
        const denom = Math.max(Math.abs(forecast), Math.abs(previous ?? 0), 0.5);
        let rawSurprise = ((actual - forecast) / denom) * 5; // skala zbliżona do standardowych odchyleń
        if (invert) rawSurprise = -rawSurprise;
        const surprise = Number(Math.max(-5, Math.min(5, rawSurprise)).toFixed(2));

        releases.push({
            date: new Date(ev.date).toISOString().slice(0, 10),
            title: String(ev.title),
            sector,
            actual,
            forecast,
            previous,
            unit: String(ev.unit || ''),
            scale: String(ev.scale || ''),
            surprise,
            importance: ev.importance === 1 ? 3 : ev.importance === 0 ? 2 : 1
        });
    }

    releases.sort((a, b) => a.date.localeCompare(b.date));

    // Skumulowany indeks zaskoczeń (dziennie)
    const byDate = new Map<string, number>();
    for (const r of releases) {
        byDate.set(r.date, (byDate.get(r.date) || 0) + r.surprise);
    }
    const sortedDates = Array.from(byDate.keys()).sort();
    let cum = 0;
    const history: { date: string; index: number }[] = [];
    for (const d of sortedDates) {
        cum = Number((cum * 0.92 + (byDate.get(d) || 0) * 0.25).toFixed(3));
        history.push({ date: d, index: cum });
    }

    // Benchmark (S&P 500 dla porównania na wykresie)
    const benchRes: any = await withTimeout(
        yahooFinance.chart('^GSPC', {
            period1: fromDate.toISOString().slice(0, 10),
            period2: toDate.toISOString().slice(0, 10),
            interval: '1d'
        }),
        6000,
        null
    );
    const benchPts = (benchRes?.quotes || [])
        .filter((q: any) => q?.date && q?.close != null)
        .map((q: any) => ({ date: new Date(q.date).toISOString().slice(0, 10), close: Number(q.close) }));

    // Średnie zaskoczenie per sektor (do dolnego wykresu Surprise Snapshot)
    const secAgg = new Map<string, { sum: number; count: number; items: any[] }>();
    for (const r of [...releases].reverse()) {
        if (!secAgg.has(r.sector)) secAgg.set(r.sector, { sum: 0, count: 0, items: [] });
        const b = secAgg.get(r.sector)!;
        b.sum += r.surprise;
        b.count += 1;
        b.items.push(r);
    }

    const sectors = Array.from(secAgg.entries()).map(([name, b]) => ({
        name,
        avgSurprise: Number((b.sum / Math.max(1, b.count)).toFixed(2)),
        count: b.count,
        items: b.items.slice(0, 12)
    }));

    const overallIndex = history.length > 0 ? history[history.length - 1].index : 0;

    return {
        country: country.toUpperCase(),
        updatedAt: toDate.toISOString().slice(0, 10),
        overallIndex,
        sectors,
        history,
        benchmark: benchPts
    };
}
