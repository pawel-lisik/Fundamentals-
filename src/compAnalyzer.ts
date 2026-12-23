import { ipcMain } from 'electron';

export type CompPeriod = 'daily' | 'weekly' | 'monthly';

export interface CompSecurityInput {
    symbol: string;
    currency: string; // 'LOCAL' | 'USD' | 'EUR' | 'PLN' | 'GBP' | 'HKD' | 'JPY' | 'CHF'
}

export interface CompRequestParams {
    securities: CompSecurityInput[];
    startDate: string; // YYYY-MM-DD
    endDate: string;   // YYYY-MM-DD
    period: CompPeriod;
    baseIndex?: number; // indeks aktywa bazowego dla kolumny Difference (domyślnie 0)
    forceRefresh?: boolean;
}

interface DailyBar {
    date: string; // YYYY-MM-DD
    close: number;
    adjClose: number;
}

interface CachedHistory {
    ts: number;
    bars: DailyBar[];
    nativeCurrency: string;
    name: string;
    quote: {
        price: number | null;
        change: number | null;
        changePct: number | null;
        open: number | null;
        high: number | null;
        low: number | null;
        prevClose: number | null;
        volume: number | null;
        marketTime: string;
    };
}

const COMP_CACHE_TTL = 15 * 60 * 1000; // 15 min
const compHistoryCache = new Map<string, CachedHistory>();
const compFxCache = new Map<string, { ts: number; rates: { date: string; rate: number }[] }>();

const COMP_ALIAS_MAP: Record<string, string> = {
    SPX: '^GSPC',
    SP500: '^GSPC',
    NDX: '^IXIC',
    NASDAQ: '^IXIC',
    DJI: '^DJI',
    DOW: '^DJI',
    RUT: '^RUT',
    DAX: '^GDAXI',
    FTSE: '^FTSE',
    CAC: '^FCHI',
    NKY: '^N225',
    HSI: '^HSI',
    WIG20: 'WIG20.WA',
    MWIG40: 'MWIG40.WA',
    SWIG80: 'SWIG80.WA',
    GOLD: 'GC=F',
    SILVER: 'SI=F',
    OIL: 'CL=F',
    BRENT: 'BZ=F',
    EURUSD: 'EURUSD=X',
    USDPLN: 'USDPLN=X',
    EURPLN: 'EURPLN=X'
};

function normalizeCompSymbol(raw: string): string {
    const clean = String(raw || '').trim().toUpperCase();
    return COMP_ALIAS_MAP[clean] || clean;
}

function toIsoDate(d: any): string | null {
    const dt = d instanceof Date ? d : new Date(d);
    return isNaN(dt.getTime()) ? null : dt.toISOString().slice(0, 10);
}

function formatTimeShort(raw: any): string {
    if (!raw) return '—';
    const d = raw instanceof Date ? raw : new Date(typeof raw === 'number' && raw < 1e12 ? raw * 1000 : raw);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

async function fetchSymbolDailyHistory(
    yahooFinance: any,
    rawSymbol: string,
    forceRefresh = false
): Promise<CachedHistory | null> {
    const symbol = normalizeCompSymbol(rawSymbol);
    if (!symbol) return null;

    const cached = compHistoryCache.get(symbol);
    if (!forceRefresh && cached && Date.now() - cached.ts < COMP_CACHE_TTL) {
        return cached;
    }

    try {
        const end = new Date();
        const start = new Date();
        start.setFullYear(end.getFullYear() - 20);

        const [chartRes, quoteRes] = await Promise.all([
            yahooFinance.chart(symbol, {
                period1: start.toISOString().split('T')[0],
                period2: end.toISOString().split('T')[0],
                interval: '1d'
            }),
            yahooFinance.quote(symbol).catch(() => null)
        ]);

        const rawQuotes = Array.isArray(chartRes?.quotes) ? chartRes.quotes : [];
        const rawCurrency = String(quoteRes?.currency || chartRes?.meta?.currency || 'USD');
        const isPence = rawCurrency === 'GBp';
        const nativeCurrency = isPence ? 'GBP' : rawCurrency.toUpperCase();
        const scale = isPence ? 0.01 : 1;

        const barMap = new Map<string, DailyBar>();
        for (const q of rawQuotes) {
            if (q?.close == null || !Number.isFinite(Number(q.close))) continue;
            const iso = toIsoDate(q.date);
            if (!iso) continue;
            const close = Number(q.close) * scale;
            const adjClose = (q.adjclose != null && Number.isFinite(Number(q.adjclose)) ? Number(q.adjclose) : Number(q.close)) * scale;
            if (close > 0 && adjClose > 0) {
                barMap.set(iso, { date: iso, close, adjClose });
            }
        }

        const bars = Array.from(barMap.values()).sort((a, b) => a.date.localeCompare(b.date));
        if (bars.length < 2) return null;

        const entry: CachedHistory = {
            ts: Date.now(),
            bars,
            nativeCurrency,
            name: String(quoteRes?.shortName || quoteRes?.longName || chartRes?.meta?.shortName || symbol),
            quote: {
                price: quoteRes?.regularMarketPrice != null ? Number(quoteRes.regularMarketPrice) * scale : bars[bars.length - 1].close,
                change: quoteRes?.regularMarketChange != null ? Number(quoteRes.regularMarketChange) * scale : null,
                changePct: quoteRes?.regularMarketChangePercent != null ? Number(quoteRes.regularMarketChangePercent) : null,
                open: quoteRes?.regularMarketOpen != null ? Number(quoteRes.regularMarketOpen) * scale : null,
                high: quoteRes?.regularMarketDayHigh != null ? Number(quoteRes.regularMarketDayHigh) * scale : null,
                low: quoteRes?.regularMarketDayLow != null ? Number(quoteRes.regularMarketDayLow) * scale : null,
                prevClose: quoteRes?.regularMarketPreviousClose != null ? Number(quoteRes.regularMarketPreviousClose) * scale : null,
                volume: quoteRes?.regularMarketVolume != null ? Number(quoteRes.regularMarketVolume) : null,
                marketTime: formatTimeShort(quoteRes?.regularMarketTime)
            }
        };

        compHistoryCache.set(symbol, entry);
        return entry;
    } catch (err) {
        console.error(`[COMP] Błąd pobierania historii dla ${symbol}:`, err);
        return null;
    }
}

async function fetchFxSeries(
    yahooFinance: any,
    fromCcy: string,
    toCcy: string,
    forceRefresh = false
): Promise<{ date: string; rate: number }[] | null> {
    const f = fromCcy.toUpperCase();
    const t = toCcy.toUpperCase();
    if (f === t) return null;

    const key = `${f}_${t}`;
    const cached = compFxCache.get(key);
    if (!forceRefresh && cached && Date.now() - cached.ts < COMP_CACHE_TTL) {
        return cached.rates;
    }

    const end = new Date();
    const start = new Date();
    start.setFullYear(end.getFullYear() - 20);
    const p1 = start.toISOString().split('T')[0];
    const p2 = end.toISOString().split('T')[0];

    const tryPair = async (pair: string, invert: boolean) => {
        try {
            const res = await yahooFinance.chart(pair, { period1: p1, period2: p2, interval: '1d' });
            const quotes = Array.isArray(res?.quotes) ? res.quotes : [];
            const rates: { date: string; rate: number }[] = [];
            for (const q of quotes) {
                const iso = toIsoDate(q.date);
                const val = Number(q?.close);
                if (iso && Number.isFinite(val) && val > 0) {
                    rates.push({ date: iso, rate: invert ? 1 / val : val });
                }
            }
            return rates.length > 10 ? rates.sort((a, b) => a.date.localeCompare(b.date)) : null;
        } catch {
            return null;
        }
    };

    let rates = await tryPair(`${f}${t}=X`, false);
    if (!rates) rates = await tryPair(`${t}${f}=X`, true);

    if (rates) {
        compFxCache.set(key, { ts: Date.now(), rates });
    }
    return rates;
}

function applyFxToBars(bars: DailyBar[], fxRates: { date: string; rate: number }[] | null): DailyBar[] {
    if (!fxRates || fxRates.length === 0) return bars;
    const out: DailyBar[] = [];
    let fxIdx = 0;
    let lastRate = fxRates[0].rate;

    for (const b of bars) {
        while (fxIdx < fxRates.length && fxRates[fxIdx].date <= b.date) {
            lastRate = fxRates[fxIdx].rate;
            fxIdx++;
        }
        out.push({
            date: b.date,
            close: b.close * lastRate,
            adjClose: b.adjClose * lastRate
        });
    }
    return out;
}

function resampleBars(bars: DailyBar[], period: CompPeriod): DailyBar[] {
    if (period === 'daily' || bars.length <= 2) return bars;

    const buckets = new Map<string, DailyBar>();
    for (const b of bars) {
        let key: string;
        if (period === 'monthly') {
            key = b.date.slice(0, 7); // YYYY-MM
        } else {
            // Tygodniowe: klucz = poniedziałek danego tygodnia
            const d = new Date(`${b.date}T12:00:00Z`);
            const day = d.getUTCDay() || 7;
            d.setUTCDate(d.getUTCDate() - day + 1);
            key = d.toISOString().slice(0, 10);
        }
        // Nadpisujemy, aby zachować ostatni dzień handlowy w tygodniu/miesiącu
        buckets.set(key, b);
    }
    return Array.from(buckets.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function registerCompHandlers({ yahooFinance }: { yahooFinance: any }) {
    ipcMain.handle('get-comp-data', async (_event, params: CompRequestParams) => {
        const inputs = (params?.securities || []).slice(0, 5);
        const period: CompPeriod = params?.period || 'daily';
        const forceRefresh = Boolean(params?.forceRefresh);

        const todayIso = new Date().toISOString().slice(0, 10);
        const endDate = params?.endDate || todayIso;
        const startDate = params?.startDate || new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);

        const calendarDays = Math.max(
            1,
            Math.round((Date.parse(`${endDate}T12:00:00Z`) - Date.parse(`${startDate}T12:00:00Z`)) / 86400000)
        );

        const rawItems = await Promise.all(
            inputs.map(async (inp, idx) => {
                const rawSym = String(inp?.symbol || '').trim();
                if (!rawSym) return null;

                const resolvedSym = normalizeCompSymbol(rawSym);
                const hist = await fetchSymbolDailyHistory(yahooFinance, resolvedSym, forceRefresh);
                if (!hist) {
                    return {
                        slotIndex: idx,
                        symbol: resolvedSym,
                        name: resolvedSym,
                        nativeCurrency: 'USD',
                        currency: inp.currency === 'LOCAL' ? 'USD' : inp.currency,
                        error: 'Nie znaleziono notowań',
                        quote: null,
                        bars: [] as DailyBar[],
                        priceChangePct: null as number | null,
                        totalReturnPct: null as number | null,
                        annualEqPct: null as number | null
                    };
                }

                const targetCcy =
                    !inp.currency || inp.currency === 'LOCAL'
                        ? hist.nativeCurrency
                        : inp.currency.toUpperCase();

                let convertedBars = hist.bars;
                if (targetCcy !== hist.nativeCurrency) {
                    const fxRates = await fetchFxSeries(yahooFinance, hist.nativeCurrency, targetCcy, forceRefresh);
                    if (fxRates) {
                        convertedBars = applyFxToBars(hist.bars, fxRates);
                    }
                }

                // Filtr do wybranego zakresu dat
                const windowed = convertedBars.filter(b => b.date >= startDate && b.date <= endDate);
                const sampled = resampleBars(windowed, period);

                let priceChangePct: number | null = null;
                let totalReturnPct: number | null = null;
                let annualEqPct: number | null = null;

                if (sampled.length >= 2) {
                    const first = sampled[0];
                    const last = sampled[sampled.length - 1];
                    priceChangePct = ((last.close - first.close) / first.close) * 100;
                    totalReturnPct = ((last.adjClose - first.adjClose) / first.adjClose) * 100;

                    const actualDays = Math.max(
                        1,
                        Math.round((Date.parse(`${last.date}T12:00:00Z`) - Date.parse(`${first.date}T12:00:00Z`)) / 86400000)
                    );
                    const totalFactor = 1 + totalReturnPct / 100;
                    if (actualDays >= 30 && totalFactor > 0) {
                        annualEqPct = (Math.pow(totalFactor, 365.25 / actualDays) - 1) * 100;
                    }
                }

                return {
                    slotIndex: idx,
                    symbol: resolvedSym,
                    name: hist.name,
                    nativeCurrency: hist.nativeCurrency,
                    currency: targetCcy,
                    error: sampled.length < 2 ? 'Brak danych w wybranym zakresie' : null,
                    quote: hist.quote,
                    bars: sampled,
                    priceChangePct,
                    totalReturnPct,
                    annualEqPct
                };
            })
        );

        const validItems = rawItems.filter((x): x is NonNullable<typeof x> => Boolean(x));

        // Wspólna oś dat dla wszystkich aktywów (z forward-fill dla dni świątecznych na różnych giełdach)
        const dateSet = new Set<string>();
        validItems.forEach(it => it.bars.forEach(b => dateSet.add(b.date)));
        const dates = Array.from(dateSet).sort();

        const baseIdx = params?.baseIndex ?? 0;
        const baseItem = validItems.find(it => it.slotIndex === baseIdx && it.totalReturnPct != null) || validItems.find(it => it.totalReturnPct != null) || null;
        const baseTotalReturn = baseItem?.totalReturnPct ?? null;

        const rows = validItems.map(it => {
            const barMap = new Map<string, DailyBar>();
            it.bars.forEach(b => barMap.set(b.date, b));

            const firstBar = it.bars[0] || null;
            let lastKnown: DailyBar | null = null;

            const totalReturnSeries: (number | null)[] = [];
            const priceReturnSeries: (number | null)[] = [];

            for (const dt of dates) {
                const hit = barMap.get(dt);
                if (hit) lastKnown = hit;

                if (firstBar && lastKnown) {
                    totalReturnSeries.push(Number((((lastKnown.adjClose - firstBar.adjClose) / firstBar.adjClose) * 100).toFixed(2)));
                    priceReturnSeries.push(Number((((lastKnown.close - firstBar.close) / firstBar.close) * 100).toFixed(2)));
                } else {
                    totalReturnSeries.push(null);
                    priceReturnSeries.push(null);
                }
            }

            const isBase = baseItem != null && it.slotIndex === baseItem.slotIndex;
            const differencePct =
                !isBase && it.totalReturnPct != null && baseTotalReturn != null
                    ? it.totalReturnPct - baseTotalReturn
                    : null;

            return {
                slotIndex: it.slotIndex,
                symbol: it.symbol,
                name: it.name,
                nativeCurrency: it.nativeCurrency,
                currency: it.currency,
                error: it.error,
                quote: it.quote,
                isBase,
                priceChangePct: it.priceChangePct,
                totalReturnPct: it.totalReturnPct,
                differencePct,
                annualEqPct: it.annualEqPct,
                totalReturnSeries,
                priceReturnSeries
            };
        });

        return {
            startDate,
            endDate,
            period,
            calendarDays,
            tradingPeriods: dates.length,
            dates,
            primaryQuote: validItems[0]?.quote || null,
            primarySymbol: validItems[0]?.symbol || '',
            primaryName: validItems[0]?.name || '',
            primaryCurrency: validItems[0]?.nativeCurrency || 'USD',
            rows
        };
    });
}
