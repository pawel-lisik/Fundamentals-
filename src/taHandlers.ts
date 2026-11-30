import { ipcMain } from 'electron';

const chartCache = new Map<string, { ts: number; payload: any }>();
const quoteCache = new Map<string, { ts: number; payload: any }>();

function rangeToPeriod1(range: string): Date {
    const d = new Date();
    const map: Record<string, () => void> = {
        '1d': () => d.setDate(d.getDate() - 2),
        '5d': () => d.setDate(d.getDate() - 7),
        '1mo': () => d.setMonth(d.getMonth() - 1),
        '3mo': () => d.setMonth(d.getMonth() - 3),
        '6mo': () => d.setMonth(d.getMonth() - 6),
        '1y': () => d.setFullYear(d.getFullYear() - 1),
        '2y': () => d.setFullYear(d.getFullYear() - 2),
        '5y': () => d.setFullYear(d.getFullYear() - 5),
        '10y': () => d.setFullYear(d.getFullYear() - 10),
        'max': () => d.setFullYear(1970, 0, 1),
    };
    (map[range] || map['max'])();
    return d;
}

export function registerTaHandlers(yahooFinance: any) {
    // 1. Dane świecowe (zastępuje /api/chart)
    ipcMain.handle('ta-chart', async (_event, params: { symbol: string; interval?: string; range?: string }) => {
        const symbol = (params?.symbol || '').trim().toUpperCase();
        const interval = (params?.interval || '1d').trim();
        const range = (params?.range || 'max').trim();

        if (!symbol) {
            return { chart: { result: null, error: { description: 'Brak symbolu' } } };
        }

        const cacheKey = `${symbol}|${interval}|${range}`;
        const hit = chartCache.get(cacheKey);
        if (hit && Date.now() - hit.ts < 60_000) {
            return hit.payload;
        }

        try {
            const result = await yahooFinance.chart(symbol, {
                period1: rangeToPeriod1(range),
                period2: new Date(),
                interval,
                includePrePost: false,
            });

            const quotes = result.quotes || [];
            const payload = {
                chart: {
                    result: [
                        {
                            meta: {
                                gmtoffset: result.meta?.gmtoffset ?? 0,
                                exchangeName: result.meta?.exchangeName || '',
                                currency: result.meta?.currency || '',
                            },
                            timestamp: quotes.map((q: any) => Math.floor(new Date(q.date).getTime() / 1000)),
                            indicators: {
                                quote: [
                                    {
                                        open: quotes.map((q: any) => q.open),
                                        high: quotes.map((q: any) => q.high),
                                        low: quotes.map((q: any) => q.low),
                                        close: quotes.map((q: any) => q.close),
                                        volume: quotes.map((q: any) => q.volume ?? 0),
                                    },
                                ],
                            },
                        },
                    ],
                    error: null,
                },
            };

            chartCache.set(cacheKey, { ts: Date.now(), payload });
            return payload;
        } catch (err: any) {
            console.error('[TA CHART ERROR]', err?.message || err);
            return {
                chart: {
                    result: null,
                    error: { description: err?.message || 'Błąd pobierania danych z yahoo-finance2' },
                },
            };
        }
    });

    // 2. Aktualizacja LIVE (zastępuje /api/quote)
    ipcMain.handle('ta-quote', async (_event, symbolRaw: string) => {
        const symbol = (symbolRaw || '').trim().toUpperCase();
        if (!symbol) return { error: 'Brak symbolu' };

        const hit = quoteCache.get(symbol);
        if (hit && Date.now() - hit.ts < 2500) {
            return hit.payload;
        }

        try {
            const q = await yahooFinance.quote(symbol);
            const ms = q?.marketState || '';
            const preP = q?.preMarketPrice ?? null;
            const postP = q?.postMarketPrice ?? null;
            const preT = q?.preMarketTime ? new Date(q.preMarketTime).getTime() : 0;
            const postT = q?.postMarketTime ? new Date(q.postMarketTime).getTime() : 0;

            let extPrice = null;
            let extChangePct = null;
            let extLabel = '';

            if (ms !== 'REGULAR') {
                if ((ms === 'PRE' || ms === 'PREPRE') && preP != null) {
                    extPrice = preP;
                    extChangePct = q?.preMarketChangePercent ?? null;
                    extLabel = 'Pre';
                } else if ((ms === 'POST' || ms === 'POSTPOST') && postP != null) {
                    extPrice = postP;
                    extChangePct = q?.postMarketChangePercent ?? null;
                    extLabel = 'Post';
                } else if (postP != null && (!preP || postT >= preT)) {
                    extPrice = postP;
                    extChangePct = q?.postMarketChangePercent ?? null;
                    extLabel = 'Post';
                } else if (preP != null) {
                    extPrice = preP;
                    extChangePct = q?.preMarketChangePercent ?? null;
                    extLabel = 'Pre';
                }
            }

            const payload = {
                symbol,
                price: q?.regularMarketPrice ?? null,
                open: q?.regularMarketOpen ?? null,
                high: q?.regularMarketDayHigh ?? null,
                low: q?.regularMarketDayLow ?? null,
                volume: q?.regularMarketVolume ?? null,
                marketState: ms,
                extPrice,
                extChangePct,
                extLabel,
            };

            quoteCache.set(symbol, { ts: Date.now(), payload });
            return payload;
        } catch (err: any) {
            return { error: err?.message || 'Błąd quote' };
        }
    });

    // 3. Autocomplete tickerów (zastępuje /api/search)
    ipcMain.handle('ta-search', async (_event, queryRaw: string) => {
        const q = (queryRaw || '').trim();
        if (!q) return { quotes: [] };
        try {
            const resSearch = await yahooFinance.search(q, { quotesCount: 10, newsCount: 0 });
            return { quotes: resSearch.quotes || [] };
        } catch {
            return { quotes: [] };
        }
    });
}
