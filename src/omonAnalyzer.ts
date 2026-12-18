import { ipcMain } from 'electron';

const OMON_CACHE_TTL = 60 * 1000; // 1 min (dane opcyjne zmieniają się dynamicznie)
const omonCache = new Map<string, { ts: number; data: any }>();

let cachedRiskFreeRate: { ts: number; rate: number } | null = null;

// --- BLACK-SCHOLES (GREEKS) ---

function normPdf(x: number): number {
    return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function normCdf(x: number): number {
    const sign = x < 0 ? -1 : 1;
    const ax = Math.abs(x) / Math.sqrt(2);
    const t = 1 / (1 + 0.3275911 * ax);
    const a1 = 0.254829592;
    const a2 = -0.284496736;
    const a3 = 1.421413741;
    const a4 = -1.453152027;
    const a5 = 1.061405429;
    const erf = 1 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-ax * ax);
    return 0.5 * (1 + sign * erf);
}

function calcBsGreeks(
    type: 'call' | 'put',
    S: number,
    K: number,
    T: number,
    r: number,
    q: number,
    sigma: number
) {
    if (!(S > 0 && K > 0 && T > 0 && sigma > 0.0001 && sigma < 10)) {
        return { delta: null, gamma: null, theta: null, vega: null };
    }

    const sqrtT = Math.sqrt(T);
    const d1 = (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
    const d2 = d1 - sigma * sqrtT;
    const pdfD1 = normPdf(d1);
    const discQ = Math.exp(-q * T);
    const discR = Math.exp(-r * T);

    const gamma = (discQ * pdfD1) / (S * sigma * sqrtT);
    const vega = (S * discQ * pdfD1 * sqrtT) / 100; // zmiana ceny na +1% IV

    let delta: number;
    let thetaAnnual: number;

    if (type === 'call') {
        delta = discQ * normCdf(d1);
        thetaAnnual =
            -(S * discQ * pdfD1 * sigma) / (2 * sqrtT) -
            r * K * discR * normCdf(d2) +
            q * S * discQ * normCdf(d1);
    } else {
        delta = discQ * (normCdf(d1) - 1);
        thetaAnnual =
            -(S * discQ * pdfD1 * sigma) / (2 * sqrtT) +
            r * K * discR * normCdf(-d2) -
            q * S * discQ * normCdf(-d1);
    }

    return {
        delta,
        gamma,
        theta: thetaAnnual / 365, // dzienny rozpad czasu
        vega
    };
}

function toIsoDate(raw: any): string | null {
    if (!raw) return null;
    const d = raw instanceof Date
        ? raw
        : typeof raw === 'number'
            ? new Date(raw < 1e12 ? raw * 1000 : raw)
            : new Date(raw);
    return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function numOrNull(v: any): number | null {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
}

async function getRiskFreeRate(yahooFinance: any): Promise<number> {
    if (cachedRiskFreeRate && Date.now() - cachedRiskFreeRate.ts < 60 * 60 * 1000) {
        return cachedRiskFreeRate.rate;
    }
    try {
        const q = await yahooFinance.quote('^IRX');
        const val = numOrNull(q?.regularMarketPrice);
        if (val != null && val > 0 && val < 20) {
            const rate = val / 100;
            cachedRiskFreeRate = { ts: Date.now(), rate };
            return rate;
        }
    } catch {}
    return 0.0425;
}

function mapOptionContract(
    raw: any,
    type: 'call' | 'put',
    spot: number,
    T: number,
    r: number,
    divYield: number
) {
    const strike = numOrNull(raw?.strike) ?? 0;
    const last = numOrNull(raw?.lastPrice);
    const bid = numOrNull(raw?.bid);
    const ask = numOrNull(raw?.ask);
    const mid = bid != null && ask != null && (bid > 0 || ask > 0)
        ? (bid + ask) / 2
        : last;
    const change = numOrNull(raw?.change);
    const changePct = numOrNull(raw?.percentChange);
    const volume = numOrNull(raw?.volume) ?? 0;
    const openInterest = numOrNull(raw?.openInterest) ?? 0;
    const ivRaw = numOrNull(raw?.impliedVolatility);
    const ivPct = ivRaw != null && ivRaw > 0 ? ivRaw * 100 : null;
    const inTheMoney = Boolean(raw?.inTheMoney ?? (type === 'call' ? spot > strike : spot < strike));

    const greeks = ivRaw != null && ivRaw > 0
        ? calcBsGreeks(type, spot, strike, T, r, divYield, ivRaw)
        : { delta: null, gamma: null, theta: null, vega: null };

    const intrinsic = type === 'call' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
    const extrinsic = mid != null ? Math.max(0, mid - intrinsic) : null;

    return {
        contractSymbol: String(raw?.contractSymbol || ''),
        strike,
        last,
        bid,
        ask,
        mid,
        change,
        changePct,
        volume,
        openInterest,
        ivPct,
        inTheMoney,
        intrinsic,
        extrinsic,
        delta: greeks.delta,
        gamma: greeks.gamma,
        theta: greeks.theta,
        vega: greeks.vega
    };
}

function calcMaxPainStrike(calls: any[], puts: any[]): number | null {
    const strikes = Array.from(new Set([...calls.map(c => c.strike), ...puts.map(p => p.strike)])).sort((a, b) => a - b);
    if (strikes.length === 0) return null;

    let bestStrike: number | null = null;
    let minPain = Infinity;

    for (const testPrice of strikes) {
        let pain = 0;
        for (const c of calls) {
            if (testPrice > c.strike && c.openInterest > 0) {
                pain += (testPrice - c.strike) * c.openInterest;
            }
        }
        for (const p of puts) {
            if (testPrice < p.strike && p.openInterest > 0) {
                pain += (p.strike - testPrice) * p.openInterest;
            }
        }
        if (pain < minPain) {
            minPain = pain;
            bestStrike = testPrice;
        }
    }
    return bestStrike;
}

export function registerOmonHandlers(deps: { yahooFinance: any }) {
    const { yahooFinance } = deps;

    ipcMain.handle('omon-get-chain', async (_event, params: { ticker: string; expirationIso?: string; forceRefresh?: boolean }) => {
        const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
        if (!cleanTicker) return { error: 'Nie podano tickera.' };

        const expKey = params?.expirationIso || 'nearest';
        const cacheKey = `${cleanTicker}::${expKey}`;
        const cached = omonCache.get(cacheKey);
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < OMON_CACHE_TTL) {
            return cached.data;
        }

        try {
            const opts: any = {};
            if (params?.expirationIso) {
                opts.date = new Date(`${params.expirationIso}T00:00:00Z`);
            }

            const [chainRes, riskFreeRate] = await Promise.all([
                yahooFinance.options(cleanTicker, opts, { validateResult: false }),
                getRiskFreeRate(yahooFinance)
            ]);

            const quote = chainRes?.quote || {};
            const spot = numOrNull(quote.regularMarketPrice) ?? numOrNull(quote.regularMarketPreviousClose) ?? 0;
            const rawDivYield = numOrNull(quote.trailingAnnualDividendYield) ?? numOrNull(quote.dividendYield) ?? 0;
            const divYield = rawDivYield > 1 ? rawDivYield / 100 : rawDivYield;

            const expirations: string[] = (chainRes?.expirationDates || [])
                .map((d: any) => toIsoDate(d))
                .filter((d: string | null): d is string => Boolean(d));

            const optBlock = Array.isArray(chainRes?.options) ? chainRes.options[0] : null;
            if (!optBlock || expirations.length === 0) {
                return {
                    ticker: cleanTicker,
                    error: `Brak dostępnych opcji giełdowych w Yahoo Finance dla ${cleanTicker}.`
                };
            }

            const activeExp = toIsoDate(optBlock.expirationDate) || expirations[0];
            const expMs = Date.parse(`${activeExp}T21:00:00Z`); // zamknięcie sesji USA
            const dte = Math.max(0, Math.ceil((expMs - Date.now()) / 86400000));
            const T = Math.max((expMs - Date.now()) / (365 * 86400000), 1 / 365);

            const calls = (optBlock.calls || [])
                .map((c: any) => mapOptionContract(c, 'call', spot, T, riskFreeRate, divYield))
                .sort((a: any, b: any) => a.strike - b.strike);

            const puts = (optBlock.puts || [])
                .map((p: any) => mapOptionContract(p, 'put', spot, T, riskFreeRate, divYield))
                .sort((a: any, b: any) => a.strike - b.strike);

            // Straddle map (Strike -> { call, put })
            const strikeMap = new Map<number, { strike: number; call: any | null; put: any | null }>();
            for (const c of calls) {
                strikeMap.set(c.strike, { strike: c.strike, call: c, put: null });
            }
            for (const p of puts) {
                const entry = strikeMap.get(p.strike) || { strike: p.strike, call: null, put: null };
                entry.put = p;
                strikeMap.set(p.strike, entry);
            }
            const straddleRows = Array.from(strikeMap.values()).sort((a, b) => a.strike - b.strike);

            // Najbliższy strike ATM
            let atmRow: { strike: number; call: any | null; put: any | null } | null = null;
            let bestDiff = Infinity;
            for (const row of straddleRows) {
                const diff = Math.abs(row.strike - spot);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    atmRow = row;
                }
            }

            const atmCallIv = atmRow?.call?.ivPct ?? null;
            const atmPutIv = atmRow?.put?.ivPct ?? null;
            const atmIvPct = atmCallIv != null && atmPutIv != null
                ? (atmCallIv + atmPutIv) / 2
                : (atmCallIv ?? atmPutIv);

            const atmStraddleMid =
                atmRow?.call?.mid != null && atmRow?.put?.mid != null
                    ? atmRow.call.mid + atmRow.put.mid
                    : (spot > 0 && atmIvPct != null ? spot * (atmIvPct / 100) * Math.sqrt(T) : null);

            const expectedMovePct = atmStraddleMid != null && spot > 0
                ? (atmStraddleMid / spot) * 100
                : null;

            const totalCallVol = calls.reduce((s: number, c: any) => s + (c.volume || 0), 0);
            const totalPutVol = puts.reduce((s: number, p: any) => s + (p.volume || 0), 0);
            const totalCallOi = calls.reduce((s: number, c: any) => s + (c.openInterest || 0), 0);
            const totalPutOi = puts.reduce((s: number, p: any) => s + (p.openInterest || 0), 0);

            const payload = {
                ticker: cleanTicker,
                companyName: quote.longName || quote.shortName || cleanTicker,
                currency: quote.currency || 'USD',
                spot,
                change: numOrNull(quote.regularMarketChange),
                changePct: numOrNull(quote.regularMarketChangePercent),
                bid: numOrNull(quote.bid),
                ask: numOrNull(quote.ask),
                riskFreeRatePct: riskFreeRate * 100,
                divYieldPct: divYield * 100,
                expirations,
                activeExpiration: activeExp,
                dte,
                atmStrike: atmRow?.strike ?? null,
                atmIvPct,
                expectedMoveUsd: atmStraddleMid,
                expectedMovePct,
                maxPainStrike: calcMaxPainStrike(calls, puts),
                summary: {
                    totalCallVol,
                    totalPutVol,
                    pcrVol: totalCallVol > 0 ? totalPutVol / totalCallVol : null,
                    totalCallOi,
                    totalPutOi,
                    pcrOi: totalCallOi > 0 ? totalPutOi / totalCallOi : null
                },
                calls,
                puts,
                straddleRows
            };

            omonCache.set(cacheKey, { ts: Date.now(), data: payload });
            return payload;
        } catch (err: any) {
            console.error(`[OMON] Error fetching options for ${cleanTicker}:`, err?.message || err);
            return {
                ticker: cleanTicker,
                error: err?.message || `Nie udało się pobrać łańcucha opcji dla ${cleanTicker}.`
            };
        }
    });
}
