import { app, BrowserWindow, ipcMain, shell, WebContentsView } from 'electron';
import * as path from 'path';

import { registerTaHandlers } from './taHandlers';
import { registerTranscriptHandlers } from './transcriptAnalyzer';
import { registerEsgHandlers } from './esgAnalyzer';
import { registerKpicHandlers } from './kpicAnalyzer';
import { registerWeiHandlers } from './weiAnalyzer';
import { registerPortfolioHandlers } from './portfolioHandlers';
import { registerRelativeValBetaHandlers } from './relativeValBetaAnalyzer';


import { registerCorporateActionsHandlers } from './corporateActions';

import * as cheerio from 'cheerio';
import * as https from 'https';

import {
    fetchAndSyncVisaEps,
    runSupplyChainFallback,
    fetchBatchMarketMetrics,
    getLocalLlamaStatus,
    downloadLocalLlamaModelFile,
    unloadLocalLlamaFromRam,
    sanitizeTicker,
    SplcLlmConfig,
    SplcNodeRaw
} from './fallbackScraper';

import { registerRiskHandlers } from './riskAnalyzer';

// w sekcji rejestracji handlerów:
registerRiskHandlers({
    resolveSecCik: (tk: string) => resolveSecCik(tk)
});


import { registerEconForecastHandlers } from './econForecastAnalyzer';




// --- INICJALIZACJA YAHOO FINANCE 2 (POPRAWIONA) ---
const yfModule = require('yahoo-finance2');
const YahooFinanceClass = yfModule.default || yfModule;
const yahooFinance = new YahooFinanceClass();
registerTaHandlers(yahooFinance);
registerTranscriptHandlers({
    yahooFinance,
    resolveSecCik: (tk: string) => resolveSecCik(tk)
});

registerEsgHandlers({
    yahooFinance,
    resolveSecCik: (tk: string) => resolveSecCik(tk)
});

registerPortfolioHandlers(yahooFinance);

registerWeiHandlers({ yahooFinance });
registerCorporateActionsHandlers({
    yahooFinance,
    resolveSecCik: (tk: string) => resolveSecCik(tk)
});
registerRelativeValBetaHandlers({ yahooFinance });

registerKpicHandlers({
    yahooFinance,
    resolveSecCik: (tk: string) => resolveSecCik(tk)
});
registerEconForecastHandlers({ yahooFinance });

import { registerIpHandlers } from './ipAnalyzer';

// w sekcji rejestracji handlerów:
registerIpHandlers({ yahooFinance });


import { registerOmonHandlers } from './omonAnalyzer';

// obok pozostałych register*Handlers:
registerOmonHandlers({ yahooFinance });

import { registerSegmentsHandlers } from './segmentsAnalyzer';

// w sekcji rejestracji handlerów:
registerSegmentsHandlers({
    resolveSecCik: (tk: string) => resolveSecCik(tk)
});

import { registerCompHandlers } from './compAnalyzer';

// w sekcji rejestracji handlerów:
registerCompHandlers({ yahooFinance });

import {
    fetchSec8KNormalizedIncome,
    NormalizedIncomeSourceMode
} from './normalizedIncomeAnalyzer';


function createWindow() {
    const mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        icon: path.join(__dirname, '../../build/icon.png'),
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        }
    });

    mainWindow.webContents.session.webRequest.onBeforeSendHeaders(
        { urls: ['https://www.sec.gov/*', 'https://data.sec.gov/*'] },
        (details, callback) => {
            details.requestHeaders['User-Agent'] = SEC_HEADERS['User-Agent'];
            callback({ requestHeaders: details.requestHeaders });
        }
    );

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (url.startsWith('http://') || url.startsWith('https://')) {
            shell.openExternal(url);
            return { action: 'deny' };
        }
        return { action: 'allow' };
    });



    mainWindow.loadFile(path.join(__dirname, '../public/index.html'));
}

async function fetchHistoricalData(ticker: string) {
    const cleanTicker = ticker.toUpperCase();
    if (priceHistoryCache[cleanTicker]) return priceHistoryCache[cleanTicker];

    try {
        const dzis = new Date();
        const start = new Date();
        start.setFullYear(dzis.getFullYear() - 20);

        const response = await yahooFinance.chart(cleanTicker, {
            period1: start.toISOString().split('T')[0],
            period2: dzis.toISOString().split('T')[0],
            interval: '1d'
        });

        const quotes = response?.quotes || [];
        const sanitizedQuotes = quotes
            .filter((q: any) => q.close !== null && q.close !== undefined)
            .map((q: any) => ({
                date: q.date,
                close: q.close,
                adjClose: q.adjclose ?? q.close,
                volume: q.volume || 0
            }));

        priceHistoryCache[cleanTicker] = sanitizedQuotes;
        return sanitizedQuotes;
    } catch (e: any) {
        console.error(`Błąd pobierania historii wykresu dla "${cleanTicker}":`, e.message || e);
        return [];
    }
}

app.whenReady().then(() => {
    createWindow();

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});

// Obsługa zapytań do SEC API
ipcMain.handle('fetch-sec-data', async (event, ticker: string) => {
    try {
        const headers = {
            // SEC bezwzględnie wymaga poprawnego User-Agenta z nazwą aplikacji i mailem
            'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)' 
        };

        // 1. Pobranie mapowania Ticker -> CIK
        const tickersResponse = await fetch('https://www.sec.gov/files/company_tickers.json', { headers });
        const tickersData: Record<string, any> = await tickersResponse.json();
        
        let cik = '';
        for (const key in tickersData) {
            if (tickersData[key].ticker.toUpperCase() === ticker.toUpperCase()) {
                // CIK w API SEC musi być dopełniony zerami do 10 znaków
                cik = tickersData[key].cik_str.toString().padStart(10, '0');
                break;
            }
        }

        if (!cik) throw new Error('Nie znaleziono spółki o podanym tickerze.');

        // 2. Pobranie wszystkich faktów XBRL dla spółki (Company Facts)
        const factsResponse = await fetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, { headers });
        const factsData = await factsResponse.json();

        return factsData.facts['us-gaap'];
    } catch (error) {
        console.error('Błąd pobierania danych SEC:', error);
        throw error;
    }
});

// Pobieranie aktualnego kursu i nazwy spółki z Yahoo Finance
// Handler 1: Podstawowe pobieranie kursu (jeśli go używasz)
// Pamięć podręczna na historię cen (ticker -> tablica notowań)
const SECTOR_ETF_MAP: Record<string, string> = {
    "technology": "XLK",
    "healthcare": "XLV",
    "financial services": "XLF",
    "consumer cyclical": "XLY",
    "consumer defensive": "XLP",
    "industrials": "XLI",
    "energy": "XLE",
    "utilities": "XLU",
    "basic materials": "XLB",
    "real estate": "XLRE",
    "communication services": "XLC"
};

const priceHistoryCache: Record<string, any[]> = {};

// 1. HURTOWE POBIERANIE DLA WATCHLISTY (Zamiast N zapytań w pętli -> tylko 1 zapytanie)
ipcMain.handle('fetch-watchlist-quotes', async (event, tickers: string[]) => {
    if (!tickers || tickers.length === 0) return [];
    try {
        // Yahoo Finance potrafi przyjąć tablicę tickerów w jednym strzale HTTP
        const results = await yahooFinance.quote(tickers);
        const quotesArray = Array.isArray(results) ? results : [results];

        return quotesArray.map((quote: any) => ({
            ticker: quote.symbol,
            name: quote.shortName || quote.longName || quote.symbol,
            price: quote.regularMarketPrice,
            changePercent: quote.regularMarketChangePercent || 0
        }));
    } catch (error: any) {
        console.error('Błąd hurtowego pobierania Watchlisty:', error.message || error);
        return [];
    }
});

// 2. POBIERANIE HISTORII Z CACHE'EM RAM
ipcMain.handle('get-historical-prices', async (event, ticker: string) => {
    const cleanTicker = ticker.toUpperCase();

    if (priceHistoryCache[cleanTicker]) {
        return priceHistoryCache[cleanTicker];
    }

    try {
        const dzis = new Date();
        const start = new Date();
        start.setFullYear(dzis.getFullYear() - 20);

        // chart() pobiera te same dane bez rygorystycznej walidacji nulli
        const response = await yahooFinance.chart(cleanTicker, {
            period1: start.toISOString().split('T')[0],
            period2: dzis.toISOString().split('T')[0],
            interval: '1d'
        });

        const quotes = response?.quotes || [];

        // Odrzucamy dni z trwającą sesją lub pustymi wartościami close
        const sanitizedQuotes = quotes
            .filter((q: any) => q.close !== null && q.close !== undefined)
            .map((q: any) => ({
                date: q.date,
                close: q.close,
                adjClose: q.adjclose ?? q.close,
                volume: q.volume || 0
            }));

        priceHistoryCache[cleanTicker] = sanitizedQuotes;
        return sanitizedQuotes;

    } catch (e: any) {
        console.error(`Błąd pobierania historii wykresu dla "${cleanTicker}":`, e.message || e);
        return [];
    }
});

ipcMain.handle('get-yahoo-quote', async (event, ticker: string) => {
    try {
        const quote = await yahooFinance.quote(ticker);
        const summary = await yahooFinance.quoteSummary(ticker, { 
            modules: ['summaryDetail', 'defaultKeyStatistics', 'assetProfile', 'calendarEvents', 'financialData'] 
        }).catch(() => null);
        
        // Szukamy daty wypłaty dywidendy LUB daty odcięcia (ex-dividend) w 4 różnych miejscach API
        const rawDivDate = quote.dividendDate 
            || summary?.calendarEvents?.dividendDate 
            || summary?.calendarEvents?.exDividendDate 
            || summary?.summaryDetail?.exDividendDate 
            || null;
            
        let finalDivDateStr = null;
        if (rawDivDate) {
            const parsedDate = new Date(rawDivDate);
            // Sprawdzamy czy data jest poprawna (zabezpieczenie przed błędami z API)
            if (!isNaN(parsedDate.getTime())) {
                finalDivDateStr = parsedDate.toISOString();
            }
        }

        // Dividend Yield w Yahoo bywa ułamkiem dziesiętnym (np. 0.015 dla 1.5%) lub gotowym procentem
        const rawDivYield = summary?.summaryDetail?.dividendYield ?? quote.trailingAnnualDividendYield ?? null;
        let dividendYield: number | null = null;
        if (rawDivYield !== null && rawDivYield !== undefined) {
            dividendYield = rawDivYield <= 1 ? rawDivYield * 100 : rawDivYield;
        }

        let earningsDateStr = null;
        if (summary?.calendarEvents?.earnings?.earningsDate) {
            const eDates = summary.calendarEvents.earnings.earningsDate;
            if (Array.isArray(eDates) && eDates.length > 0) {
                // Czasami Yahoo zwraca przedział dat, bierzemy pierwszą (początkową)
                earningsDateStr = new Date(eDates[0]).toISOString();
            } else if (eDates) {
                earningsDateStr = new Date(eDates).toISOString();
            }
        } else if (quote.earningsTimestamp) {
            // Awaryjne pobieranie bezpośrednio ze statystyk aktualnego kursu
            earningsDateStr = new Date(quote.earningsTimestamp * 1000).toISOString();
        }

        return {
            price: quote.regularMarketPrice ?? null,
            change: quote.regularMarketChange ?? null,
            changePercent: quote.regularMarketChangePercent ?? null,
            name: quote.longName || quote.shortName || ticker,
            quoteType: quote.quoteType || null, // 'EQUITY' | 'INDEX' | 'FUTURE' | 'CURRENCY' | 'ETF'
            currency: quote.currency || null,
            exchange: quote.fullExchangeName || quote.exchange || null,
            marketState: quote.marketState || null,
            open: quote.regularMarketOpen ?? null,
            dayHigh: quote.regularMarketDayHigh ?? null,
            dayLow: quote.regularMarketDayLow ?? null,
            prevClose: quote.regularMarketPreviousClose ?? null,
            volume: quote.regularMarketVolume ?? null,
            fiftyTwoWeekHigh: quote.fiftyTwoWeekHigh ?? null,
            fiftyTwoWeekLow: quote.fiftyTwoWeekLow ?? null,
            fiftyDayAverage: quote.fiftyDayAverage ?? null,
            twoHundredDayAverage: quote.twoHundredDayAverage ?? null,
            bid: quote.bid ?? null,
            ask: quote.ask ?? null,
            openInterest: (quote as any).openInterest ?? null,
            expireIsoDate: (quote as any).expireIsoDate ?? null,

            // Dotychczasowe pola spółkowe:
            pe: summary?.summaryDetail?.trailingPE || quote.trailingPE || null,
            peg: summary?.defaultKeyStatistics?.pegRatio || null,
            sector: summary?.assetProfile?.sector || 'Inne',
            marketCap: quote.marketCap || null,
            dividendDate: finalDivDateStr,
            targetPrice: summary?.financialData?.targetMeanPrice || summary?.financialData?.targetMedianPrice || null,
            description: summary?.assetProfile?.longBusinessSummary || '',
            beta: summary?.defaultKeyStatistics?.beta ?? summary?.summaryDetail?.beta ?? null,
            dividendYield: dividendYield,
            recommendationKey: summary?.financialData?.recommendationKey ?? null,
            recommendationMean: summary?.financialData?.recommendationMean ?? null,
            earningsDate: earningsDateStr,
        };

    } catch (e) {
        console.error("Błąd pobierania danych z Yahoo dla:", ticker, e);
        return null;
    }
});

ipcMain.handle('get-company-news', async (event, ticker: string) => {
    try {
        // Bezpośrednie odpytanie RSS Yahoo daje gwarancję istnienia opisu (zajawki)
        const url = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${ticker}&region=US&lang=en-US`;
        const response = await fetch(url);
        const xmlText = await response.text();

        const items: any[] = [];
        const itemRegex = /<item>([\s\S]*?)<\/item>/g;
        let match;

        // Pobieramy max 6 najnowszych newsów
        while ((match = itemRegex.exec(xmlText)) !== null && items.length < 6) {
            const itemXml = match[1];

            // Funkcja pomocnicza do wyciągania tagów
            const getTag = (tag: string) => {
                const regex = new RegExp(`<${tag}>(.*?)<\/${tag}>`, 's');
                const res = itemXml.match(regex);
                if (!res) return '';
                let text = res[1].trim();
                
                // Usuwamy ewentualne otoczki CDATA oraz znaczniki HTML
                text = text.replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1');
                text = text.replace(/<[^>]+>/g, ''); 
                return text.trim();
            };

            items.push({
                title: getTag('title'),
                link: getTag('link'),
                description: getTag('description'), // Mamy gwarantowany tekst!
                pubDate: getTag('pubDate')
            });
        }
        return items;
    } catch (e) {
        console.error("Błąd pobierania RSS dla:", ticker, e);
        return [];
    }
});

ipcMain.handle('get-sector-historical-prices', async (event, sectorName: string) => {
    if (!sectorName) return [];
    const normalized = sectorName.toLowerCase().trim();
    const etfTicker = SECTOR_ETF_MAP[normalized];
    
    // Jeśli nie rozpoznamy sektora, zwracamy pustą tablicę
    if (!etfTicker) return []; 
    return fetchHistoricalData(etfTicker);
});

ipcMain.handle('get-similar-companies', async (event, ticker: string) => {
    try {
        // 1. Pobieramy polecane/podobne spółki
        const recommendations = await yahooFinance.recommendationsBySymbol(ticker);
        
        // Zabezpieczenie na wypadek braku rekomendacji i bierzemy tylko 4 pierwsze spółki
        if (!recommendations || !recommendations.recommendedSymbols || recommendations.recommendedSymbols.length === 0) {
            return [];
        }
        const symbols = recommendations.recommendedSymbols.slice(0, 5).map((r: any) => r.symbol);
        
        // 2. Hurtowo pobieramy aktualne ceny i wskaźniki (P/E)
        const quotes = await yahooFinance.quote(symbols);
        const quotesArray = Array.isArray(quotes) ? quotes : [quotes];
        
        const result = [];
        
        // Okienko czasowe do mini-wykresu - ostatni miesiąc
        const dzis = new Date();
        const start = new Date();
        start.setMonth(dzis.getMonth() - 1); 
        
        for (const q of quotesArray) {
            try {
                // 3. Pobieramy wykres z 1 miesiąca dla każdej spółki
                const history = await yahooFinance.chart(q.symbol, {
                    period1: start.toISOString().split('T')[0],
                    period2: dzis.toISOString().split('T')[0],
                    interval: '1d'
                });
                
                const prices = history.quotes
                    .filter((hq: any) => hq.close !== null)
                    .map((hq: any) => hq.close);
                
                result.push({
                    ticker: q.symbol,
                    name: q.shortName || q.longName || q.symbol,
                    pe: q.trailingPE || null, // Pobieramy wskaźnik P/E
                    prices: prices // Tablica notowań do wyrysowania
                });
            } catch(e) {
                console.error(`Błąd historii wykresu dla ${q.symbol}:`, e);
            }
        }
        
        return result;
    } catch (e) {
        console.error("Błąd pobierania podobnych spółek:", e);
        return [];
    }
});

// --- NOWE: POBIERANIE DANYCH MAKRO Z ECONDB ---
// --- NOWE: POBIERANIE DANYCH MAKRO Z FRED (Bank Rezerwy Federalnej) ---
// --- NOWE: POBIERANIE DANYCH MAKRO Z FRED (Bank Rezerwy Federalnej) ---
// --- POBIERANIE DANYCH MAKRO Z FRED (Bank Rezerwy Federalnej) ---
ipcMain.handle('get-macro-data', async (event, countryCode: string) => {
    const results: any = {};
    
    // Mapowanie naszych wskaźników na identyfikatory baz FRED

    const seriesMap: Record<string, Record<string, string>> = {
        'US': {
            'RGDP': 'GDPC1',             
            'Y10YD': 'FEDFUNDS',         
            'CPI': 'CPIAUCSL',           
            'URATE': 'UNRATE',           
            'EMP': 'PAYEMS',             
            'PMI': 'INDPRO',             // ZMIENIONE: Produkcja Przemysłowa (Industrial Production)
            'CCI': 'UMCSENT',            
            'JCLAIMS': 'ICSA',           
            'TRADE': 'BOPGSTB'           
        },
        'PL': {
            'RGDP': 'CLVMNACSCAB1GQPL',  
            'Y10YD': 'IR3TIB01PLM156N',  
            'CPI': 'CPALTT01PLM659N',    
            'URATE': 'LRHUTTTTPLM156S',  
            'EMP': 'LFEMTTTTPQM647S',    
            'PMI': 'PRINTO01PLQ659S',    // ZMIENIONE: Produkcja Przemysłowa PL (wzrost r/r)
            'CCI': 'CSCICP03PLM665S',    
            'JCLAIMS': 'LFUNTTTTPLM647S',
            'TRADE': 'XTNTVA01PLM667S'   
        }
    };

    const countrySeries = seriesMap[countryCode];
    if (!countrySeries) return results;

    const headers = { 
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
    };

    for (const [indicator, seriesId] of Object.entries(countrySeries)) {
        try {
            const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}`;
            const response = await fetch(url, { headers });
            
            if (response.ok) {
                const text = await response.text();
                const lines = text.trim().split('\n').slice(1); 
                
                let dates: string[] = [];
                let values: number[] = [];

                for (const line of lines) {
                    const parts = line.split(',');
                    if (parts.length === 2) {
                        const val = parseFloat(parts[1]);
                        if (!isNaN(val)) {
                            dates.push(parts[0]);
                            values.push(val);
                        }
                    }
                }

               if ((countryCode === 'US' || countryCode === 'PL') && indicator === 'CPI') {
                    const yoyDates = [];
                    const yoyVals = [];
                    for (let i = 12; i < values.length; i++) {
                        yoyDates.push(dates[i]);
                        const v = ((values[i] - values[i-12]) / values[i-12]) * 100;
                        yoyVals.push(v);
                    }
                    dates = yoyDates;
                    values = yoyVals;
                } else if ((countryCode === 'US' || countryCode === 'PL') && indicator === 'EMP') {
                    const diffDates = [];
                    const diffVals = [];
                    for (let i = 1; i < values.length; i++) {
                        diffDates.push(dates[i]);
                        diffVals.push(values[i] - values[i-1]); 
                    }
                    dates = diffDates;
                    values = diffVals;
                }

                // Amerykańskie Jobless Claims są cotygodniowe. 
                // Zeby mieć 10 lat na wykresie, potrzebujemy 520 punktów zamiast standardowych 120.
                const limit = (countryCode === 'US' && indicator === 'JCLAIMS') ? 520 : 120;

                results[indicator] = {
                    dates: dates.slice(-limit),
                    values: values.slice(-limit)
                };
            } else {
                results[indicator] = null;
                console.error(`FRED odrzucił zapytanie dla ${indicator}: ${response.status}`);
            }
        } catch (e) {
            console.error(`Błąd sieciowy FRED dla ${indicator}:`, e);
            results[indicator] = null;
        }
    }

    return results;
});


// --- NOWE: POBIERANIE HISTORII ZYSKÓW ORAZ PROGNOZ ---
ipcMain.handle('get-earnings-data', async (event, ticker: string) => {
    try {
        const summary = await yahooFinance.quoteSummary(ticker, { 
            modules: ['earningsHistory', 'earningsTrend'] 
        }).catch(() => null);
        
        return {
            history: summary?.earningsHistory?.history || [],
            trend: summary?.earningsTrend?.trend || []
        };
    } catch (e) {
        console.error("Błąd pobierania historii Earnings dla:", ticker, e);
        return { history: [], trend: [] };
    }
});

ipcMain.handle('getSplits', async (event, ticker) => {
    try {
        // Używamy nowej, wspieranej metody chart() zamiast przestarzałego historical()
        const result = await yahooFinance.chart(ticker, { 
            period1: '2000-01-01' 
        });

        // YahooFinance.chart() zwraca obiekt, w którym splity są głęboko zagnieżdżone: result.events.splits
        // Jest to "słownik" (obiekt), którego kluczami są timestampy. My potrzebujemy zwykłej tablicy.
        if (result && result.events && result.events.splits) {
            const splitsArray = Object.values(result.events.splits);
            return splitsArray; // Zwróci tablicę obiektów np. { date: Date, numerator: 4, denominator: 1 }
        }
        
        return [];
    } catch (error) {
        console.error(`Błąd podczas pobierania splitów dla ${ticker}:`, error);
        return [];
    }
});

ipcMain.handle('get-fallback-eps', async (event, ticker: string) => {
    // Fallback uruchamiany jest wyłącznie dla spółki Visa
    if (ticker.toUpperCase() === 'V') {
        try {
            return await fetchAndSyncVisaEps();
        } catch (error) {
            console.error("Błąd zapasowego scrapowania Visa EPS:", error);
        }
    }
    return null;
});

ipcMain.handle('getDividends', async (event, ticker) => {
    try {
        // Używamy metody chart, która zwraca zagnieżdżone eventy
        const result = await yahooFinance.chart(ticker, { 
            period1: '2000-01-01' 
        });

        // YahooFinance zwraca dywidendy w obiekcie result.events.dividends
        if (result && result.events && result.events.dividends) {
            // Zamiana słownika na tablicę
            return Object.values(result.events.dividends); 
        }
        
        return [];
    } catch (error) {
        console.error(`Błąd podczas pobierania dywidend dla ${ticker}:`, error);
        return [];
    }
});

/* to jest wersja dla pliku .py
ipcMain.handle('get-finviz-data', async (event, ticker: string) => {
    try {
        // Pełna ścieżka do Twojego środowiska Pythona
        const pythonPath = '/Library/Frameworks/Python.framework/Versions/3.14/bin/python3';
        
        // Ścieżka do skryptu (dostosuj jeśli plik leży w innym miejscu)
        const scriptPath = path.join(__dirname, '../finviz_script.py'); 
        
        // Wywołanie z użyciem absolutnej ścieżki
        const { stdout } = await execPromise(`"${pythonPath}" "${scriptPath}" ${ticker}`);
        
        return JSON.parse(stdout.trim());
    } catch (error) {
        console.error(`Błąd podczas pobierania danych z Finviz dla ${ticker}:`, error);
        return { error: 'Błąd pobierania danych' };
    }
});

*/

// Upewnij się, że masz zaimportowany obiekt app na górze pliku:
// import { app, BrowserWindow, ipcMain } from 'electron';

ipcMain.handle('get-finviz-data', async (event, ticker: string) => {
    try {
        // Natywne żądanie fetch bezpośrednio do Finviz (z odpowiednim User-Agentem, żeby nas nie zablokowali)
        const response = await fetch(`https://finviz.com/quote.ashx?t=${ticker}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.5'
            }
        });

        if (!response.ok) {
            throw new Error(`Finviz HTTP Error: ${response.status}`);
        }

        const html = await response.text();
        const $ = cheerio.load(html);
        
        const result: Record<string, string> = {
            "PEG": "Brak",
            "EPS next 5Y": "Brak",
            "EPS past 3/5Y": "Brak",
            "EPS this Y": "Brak"
        };

        // Finviz trzyma te dane w tabeli o klasie .snapshot-table2
        // Przeszukujemy wszystkie komórki <td> i łapiemy wartość z komórki obok
        $('.snapshot-table2 td').each((i, el) => {
            const text = $(el).text().trim();
            if (Object.keys(result).includes(text)) {
                // Wartość znajduje się w następnym tagu <td>
                const val = $(el).next('td').text().trim();
                result[text] = val !== '-' ? val : 'Brak';
            }
        });

        return result;

    } catch (error: any) {
        console.error(`Błąd Cheerio przy pobieraniu Finviz dla ${ticker}:`, error.message);
        return { error: error.message || 'Nieznany błąd Finviz' };
    }
});


ipcMain.handle(
    'get-normalized-income',
    async (
        _event,
        arg: string | { ticker: string; source?: NormalizedIncomeSourceMode; maxYears?: number; forceRefresh?: boolean }
    ) => {
        const ticker = typeof arg === 'string' ? arg : arg?.ticker || '';
        const source: NormalizedIncomeSourceMode = typeof arg === 'string' ? 'yahoo' : arg?.source || 'yahoo';
        const maxYears = typeof arg === 'string' ? 10 : arg?.maxYears || 10;
        const forceRefresh = typeof arg === 'string' ? false : Boolean(arg?.forceRefresh);

        const emptyResult = {
            source: 'none' as const,
            annualValues: [] as number[],
            quarterlyValues: [] as number[],
            annualByPeriod: {} as Record<string, number>,
            quarterlyByPeriod: {} as Record<string, number>,
            ttm: null as number | null
        };

        const cleanTicker = ticker.toUpperCase();
        if (!cleanTicker) return emptyResult;

        // 1. Jawny tryb SEC 8-K (EX-99.1 Non-GAAP)
        if (source === 'sec_8k') {
            return await fetchSec8KNormalizedIncome(cleanTicker, tk => resolveSecCik(tk), maxYears, forceRefresh);
        }

        // 2. Tryb Yahoo (lub Auto -> najpierw Yahoo, potem fallback SEC 8-K)
        let hiddenWin: BrowserWindow | null = null;
        const parseYahooVal = (str: string): number | null => {
            if (!str || str === '--' || str === '-') return null;
            const clean = str.replace(/,/g, '').trim();
            const match = clean.match(/^(-?[0-9]+(?:\.[0-9]+)?)([BMKT]?)$/i);
            if (!match) return null;

            const val = parseFloat(match[1]);
            const suf = match[2].toUpperCase();
            if (suf === 'T') return val * 1e12;
            if (suf === 'B') return val * 1e9;
            if (suf === 'M') return val * 1e6;
            if (suf === 'K') return val * 1e3;
            return val * 1e3;
        };

        let yahooResult: any = emptyResult;

        try {
            hiddenWin = new BrowserWindow({
                show: false,
                width: 1440,
                height: 3500,
                webPreferences: {
                    partition: 'yahoo-scraper',
                    offscreen: true,
                    contextIsolation: true,
                    nodeIntegration: false
                }
            });

            hiddenWin.webContents.setAudioMuted(true);
            hiddenWin.webContents.session.webRequest.onBeforeRequest(
                { urls: ['*://*/*'] },
                (details, callback) => {
                    if (['image', 'media', 'font'].includes(details.resourceType)) {
                        return callback({ cancel: true });
                    }
                    callback({ cancel: false });
                }
            );

            await hiddenWin.loadURL(`https://finance.yahoo.com/quote/${cleanTicker}/financials/`, {
                userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
            });

            if (hiddenWin.webContents.getURL().includes('consent.yahoo.com')) {
                await hiddenWin.webContents.executeJavaScript(`
                    (() => {
                        const btn = Array.from(document.querySelectorAll('button'))
                            .find(b => /accept|agree|akceptuj|zgadzam/i.test(b.textContent || '') || b.name === 'agree');
                        if (btn) btn.click();
                    })();
                `).catch(() => {});

                await new Promise<void>(resolve => {
                    const timer = setTimeout(resolve, 6000);
                    hiddenWin?.webContents.once('did-finish-load', () => {
                        clearTimeout(timer);
                        resolve();
                    });
                });
            }

            const scraped: any = await hiddenWin.webContents.executeJavaScript(`
                (async () => {
                    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                    const hasDigit = (str) => /[0-9]/.test(str);

                    const expandAndScroll = () => {
                        window.scrollTo(0, document.body.scrollHeight);
                        const allNodes = Array.from(document.querySelectorAll('button, span, div'));
                        const expandAll = allNodes.find(el => (el.textContent || '').trim() === 'Expand All');
                        if (expandAll) {
                            expandAll.click();
                        } else {
                            const supp = allNodes.find(el => el.children.length === 0 && (el.textContent || '').trim() === 'Income Statement, Supplemental');
                            if (supp) supp.click();
                        }
                    };

                    const getRowText = async (previousText = null) => {
                        for (let i = 0; i < 24; i++) {
                            expandAndScroll();
                            const labelEl = Array.from(document.querySelectorAll('*'))
                                .find(el => el.children.length === 0 && (el.textContent || '').trim() === 'Normalized Income');
                            if (labelEl) {
                                let parent = labelEl.parentElement;
                                for (let lvl = 0; lvl < 6 && parent; lvl++) {
                                    const txt = (parent.innerText || '').trim();
                                    if (txt.length > 'Normalized Income'.length + 3 && hasDigit(txt)) {
                                        if (!previousText || txt !== previousText) return txt;
                                    }
                                    parent = parent.parentElement;
                                }
                            }
                            await sleep(500);
                        }
                        return null;
                    };

                    const annualRowText = await getRowText();
                    let quarterlyRowText = null;
                    const qBtn = Array.from(document.querySelectorAll('button, [role="tab"], span'))
                        .find(el => el.children.length === 0 && (el.textContent || '').trim() === 'Quarterly');
                    if (qBtn) {
                        qBtn.click();
                        await sleep(800);
                        quarterlyRowText = await getRowText(annualRowText);
                    }

                    return { annualRowText, quarterlyRowText };
                })();
            `);

            const extractNumbers = (rowText: string | null): number[] => {
                if (!rowText) return [];
                return rowText
                    .split(/[\n\t]+/)
                    .map((s: string) => s.trim())
                    .filter((s: string) => s && s !== 'Normalized Income' && /^-?[0-9,.]+[BMKT]?$/i.test(s))
                    .map((s: string) => parseYahooVal(s))
                    .filter((n: number | null): n is number => n !== null);
            };

            const annualNums = extractNumbers(scraped?.annualRowText);
            const quarterlyNums = extractNumbers(scraped?.quarterlyRowText);
            const ttm = annualNums.length > 0 ? annualNums[annualNums.length - 1] : null;
            const annualValues = annualNums.length > 1 ? annualNums.slice(0, -1) : [];
            const quarterlyValues = quarterlyNums.length > 1 ? quarterlyNums.slice(0, -1) : quarterlyNums;

            yahooResult = {
                source: annualValues.length > 0 || quarterlyValues.length > 0 ? 'yahoo' : 'none',
                annualValues,
                quarterlyValues,
                annualByPeriod: {},
                quarterlyByPeriod: {},
                ttm
            };
        } catch (error) {
            console.error(`Błąd pobierania Yahoo Normalized Income dla ${ticker}:`, error);
        } finally {
            if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy();
        }

        // W trybie 'auto', jeśli Yahoo nic nie zwróciło, odpalamy fallback SEC 8-K EX-99.1
        if (source === 'auto' && yahooResult.annualValues.length === 0 && yahooResult.quarterlyValues.length === 0) {
            return await fetchSec8KNormalizedIncome(cleanTicker, tk => resolveSecCik(tk), maxYears, forceRefresh);
        }

        return yahooResult;
    }
);



// ==========================================
// --- KALENDARZ WYNIKÓW (EVTS) I MAKRO (ECO) ---
// ==========================================

const CALENDAR_CACHE_TTL = 15 * 60 * 1000; // 15 min
const calendarEarningsCache = new Map<string, { ts: number; data: any }>();
const calendarMacroCache = new Map<string, { ts: number; data: any[] }>();

function classifyMacroEvent(title: string): 'cpi' | 'gdp' | 'central_bank' | 'labor' | 'other' {
    const t = (title || '').toLowerCase();
    if (/\b(interest rate|fomc|fed funds|rate decision|monetary policy|nbp|rpp|ecb press|powell|glapinski)\b/i.test(t)) {
        return 'central_bank';
    }
    if (/\b(cpi|inflation|consumer price|pce price|core pce|hicp)\b/i.test(t)) {
        return 'cpi';
    }
    if (/\b(gdp|gross domestic product)\b/i.test(t)) {
        return 'gdp';
    }
    if (/\b(non farm payrolls|nonfarm payrolls|unemployment rate|jobless claims)\b/i.test(t)) {
        return 'labor';
    }
    return 'other';
}

function formatTvMacroValue(val: any, unit?: string | null, scale?: string | null): string | null {
    if (val === null || val === undefined || val === '') return null;
    const num = Number(val);
    if (!Number.isFinite(num)) return String(val);

    const formatted = Math.abs(num) >= 100
        ? num.toFixed(1).replace(/\.0$/, '')
        : num.toFixed(2).replace(/\.?0+$/, '');

    const s = scale ? String(scale) : '';
    const u = unit ? String(unit) : '';

    if (u === '%') return `${formatted}%`;
    if (s && u && u !== s) return `${formatted}${s} ${u}`;
    if (s) return `${formatted}${s}`;
    if (u) return `${formatted} ${u}`;
    return formatted;
}

// 1. EVTS: Nadchodzące wyniki spółek z watchlist (Yahoo Finance)
ipcMain.handle('get-calendar-earnings', async (_event, tickers: string[], forceRefresh = false) => {
    const uniqueTickers = Array.from(
        new Set(
            (tickers || [])
                .map(t => String(t || '').trim().toUpperCase())
                .filter(t => t && !t.includes('=') && !t.startsWith('^'))
        )
    );

    if (uniqueTickers.length === 0) return [];

    const now = Date.now();
    const results: any[] = [];
    const toFetch: string[] = [];

    for (const tk of uniqueTickers) {
        const cached = calendarEarningsCache.get(tk);
        if (!forceRefresh && cached && now - cached.ts < CALENDAR_CACHE_TTL) {
            if (cached.data) results.push(cached.data);
        } else {
            toFetch.push(tk);
        }
    }

    if (toFetch.length > 0) {
        // Szybki batch quote dla nazw i podstawowych timestampów
        const quoteMap = new Map<string, any>();
        try {
            const quotes = await yahooFinance.quote(toFetch);
            const arr = Array.isArray(quotes) ? quotes : [quotes];
            for (const q of arr) {
                if (q?.symbol) quoteMap.set(String(q.symbol).toUpperCase(), q);
            }
        } catch (err) {
            console.error('Błąd batch quote dla kalendarza EVTS:', err);
        }

        // Ograniczona współbieżność (po 5 spółek), aby uniknąć rate-limitu Yahoo
        const CHUNK_SIZE = 5;
        for (let i = 0; i < toFetch.length; i += CHUNK_SIZE) {
            const chunk = toFetch.slice(i, i + CHUNK_SIZE);
            await Promise.all(
                chunk.map(async (tk) => {
                    try {
                        const q = quoteMap.get(tk);
                        const summary = await yahooFinance.quoteSummary(tk, {
                            modules: ['calendarEvents', 'earningsTrend']
                        }).catch(() => null);

                        const earnObj = summary?.calendarEvents?.earnings;
                        const rawDates = earnObj?.earningsDate;

                        let startDate: Date | null = null;
                        let endDate: Date | null = null;

                        if (Array.isArray(rawDates) && rawDates.length > 0) {
                            startDate = new Date(rawDates[0]);
                            if (rawDates.length > 1) endDate = new Date(rawDates[1]);
                        } else if (rawDates) {
                            startDate = new Date(rawDates);
                        } else if (q?.earningsTimestampStart) {
                            startDate = new Date(q.earningsTimestampStart * 1000);
                        } else if (q?.earningsTimestamp) {
                            startDate = new Date(q.earningsTimestamp * 1000);
                        }

                        if (!startDate || isNaN(startDate.getTime())) {
                            calendarEarningsCache.set(tk, { ts: now, data: null });
                            return;
                        }

                        // Konsensus EPS i przychodów (calendarEvents z fallbackiem na earningsTrend '0q')
                        const trend0q = (summary?.earningsTrend?.trend || []).find((t: any) => t.period === '0q');
                        const epsEstimate = earnObj?.earningsAverage ?? trend0q?.earningsEstimate?.avg ?? null;
                        const epsLow = earnObj?.earningsLow ?? trend0q?.earningsEstimate?.low ?? null;
                        const epsHigh = earnObj?.earningsHigh ?? trend0q?.earningsEstimate?.high ?? null;
                        const revenueEstimate = earnObj?.revenueAverage ?? trend0q?.revenueEstimate?.avg ?? null;

                        // Szacowanie sesji (BMO = przed otwarciem USA, AMC = po zamknięciu USA)
                        let sessionLabel = 'Est.';
                        const callTs = q?.earningsCallTimestampStart || q?.earningsTimestamp;
                        if (callTs) {
                            const callDate = new Date(callTs * 1000);
                            const utcHour = callDate.getUTCHours();
                            if (utcHour >= 9 && utcHour < 15) sessionLabel = 'BMO';
                            else if (utcHour >= 20 || utcHour < 3) sessionLabel = 'AMC';
                        }

                        const item = {
                            kind: 'EVTS',
                            ticker: tk,
                            name: q?.shortName || q?.longName || tk,
                            dateIso: startDate.toISOString(),
                            endDateIso: endDate && !isNaN(endDate.getTime()) ? endDate.toISOString() : null,
                            isEstimate: Boolean(earnObj?.isEarningsDateEstimate || (endDate && endDate.getTime() !== startDate.getTime())),
                            session: sessionLabel,
                            epsEstimate: epsEstimate != null ? Number(epsEstimate) : null,
                            epsLow: epsLow != null ? Number(epsLow) : null,
                            epsHigh: epsHigh != null ? Number(epsHigh) : null,
                            revenueEstimate: revenueEstimate != null ? Number(revenueEstimate) : null,
                            price: q?.regularMarketPrice ?? null
                        };

                        calendarEarningsCache.set(tk, { ts: now, data: item });
                        results.push(item);
                    } catch (err) {
                        console.error(`Błąd kalendarza EVTS dla ${tk}:`, err);
                        calendarEarningsCache.set(tk, { ts: now, data: null });
                    }
                })
            );
        }
    }

    return results.sort((a, b) => a.dateIso.localeCompare(b.dateIso));
});

// 2. ECO: Kalendarz makroekonomiczny z konsensusem (TradingView + fallback ForexFactory)
ipcMain.handle('get-calendar-macro', async (_event, params: { fromIso: string; toIso: string; countries: string[]; forceRefresh?: boolean }) => {
    const countries = (params?.countries && params.countries.length > 0 ? params.countries : ['US', 'PL']).map(c => c.toUpperCase());
    const fromIso = params?.fromIso || new Date().toISOString();
    const toIso = params?.toIso || new Date(Date.now() + 30 * 86400000).toISOString();

    const cacheKey = `${fromIso.slice(0, 10)}_${toIso.slice(0, 10)}_${countries.join(',')}`;
    const cached = calendarMacroCache.get(cacheKey);
    if (!params?.forceRefresh && cached && Date.now() - cached.ts < CALENDAR_CACHE_TTL) {
        return cached.data;
    }

    // Źródło 1: TradingView Economic Calendar API (pełne wsparcie dla US, PL, EU i dowolnego zakresu dat)
    try {
        const qs = new URLSearchParams({
            from: fromIso,
            to: toIso,
            countries: countries.join(',')
        });

        const resp = await fetch(`https://economic-calendar.tradingview.com/events?${qs.toString()}`, {
            headers: {
                'Origin': 'https://www.tradingview.com',
                'Referer': 'https://www.tradingview.com/',
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept': 'application/json'
            }
        });

        if (resp.ok) {
            const json: any = await resp.json();
            const rawList = Array.isArray(json?.result) ? json.result : [];

            const mapped = rawList
                .filter((ev: any) => ev && ev.date && ev.title)
                .map((ev: any) => {
                    const title = String(ev.title);
                    const category = classifyMacroEvent(title);
                    // TradingView importance: 1 = High, 0 = Medium, -1 = Low
                    const importance = ev.importance === 1 ? 3 : ev.importance === 0 ? 2 : 1;

                    return {
                        kind: 'ECO',
                        id: String(ev.id || `${ev.country}_${ev.date}_${title}`),
                        country: String(ev.country || '').toUpperCase(),
                        currency: String(ev.currency || ''),
                        title,
                        period: ev.period ? String(ev.period) : '',
                        category,
                        importance,
                        dateIso: new Date(ev.date).toISOString(),
                        forecast: formatTvMacroValue(ev.forecast, ev.unit, ev.scale),
                        previous: formatTvMacroValue(ev.previous, ev.unit, ev.scale),
                        actual: formatTvMacroValue(ev.actual, ev.unit, ev.scale),
                        rawForecast: ev.forecast != null ? Number(ev.forecast) : null,
                        rawActual: ev.actual != null ? Number(ev.actual) : null,
                        source: 'TradingView'
                    };
                })
                .sort((a: any, b: any) => a.dateIso.localeCompare(b.dateIso));

            calendarMacroCache.set(cacheKey, { ts: Date.now(), data: mapped });
            return mapped;
        }
    } catch (err) {
        console.error('Błąd TradingView Economic Calendar, przełączam na fallback:', err);
    }

    // Źródło 2 (Fallback): ForexFactory public JSON (ten tydzień + przyszły tydzień)
    try {
        const currencyAllow = new Set<string>();
        if (countries.includes('US')) currencyAllow.add('USD');
        if (countries.includes('PL')) currencyAllow.add('PLN');
        if (countries.includes('EU')) currencyAllow.add('EUR');

        const urls = [
            'https://nfs.faireconomy.media/ff_calendar_thisweek.json',
            'https://nfs.faireconomy.media/ff_calendar_nextweek.json'
        ];
        const allFf: any[] = [];
        for (const u of urls) {
            const r = await fetch(u).catch(() => null);
            if (r && r.ok) {
                const arr = await r.json().catch(() => []);
                if (Array.isArray(arr)) allFf.push(...arr);
            }
        }

        const ccyToCountry: Record<string, string> = { USD: 'US', PLN: 'PL', EUR: 'EU' };
        const mapped = allFf
            .filter((ev: any) => ev && ev.date && currencyAllow.has(String(ev.country || '').toUpperCase()))
            .map((ev: any, idx: number) => {
                const ccy = String(ev.country || '').toUpperCase();
                const title = String(ev.title || '');
                const impStr = String(ev.impact || '').toLowerCase();
                const importance = impStr === 'high' ? 3 : impStr === 'medium' ? 2 : 1;

                return {
                    kind: 'ECO',
                    id: `ff_${idx}_${ev.date}`,
                    country: ccyToCountry[ccy] || ccy,
                    currency: ccy,
                    title,
                    period: '',
                    category: classifyMacroEvent(title),
                    importance,
                    dateIso: new Date(ev.date).toISOString(),
                    forecast: ev.forecast || null,
                    previous: ev.previous || null,
                    actual: null,
                    rawForecast: null,
                    rawActual: null,
                    source: 'ForexFactory'
                };
            })
            .sort((a: any, b: any) => a.dateIso.localeCompare(b.dateIso));

        calendarMacroCache.set(cacheKey, { ts: Date.now(), data: mapped });
        return mapped;
    } catch (err) {
        console.error('Błąd fallbacku ForexFactory:', err);
        return [];
    }
});



// ==========================================
// --- EQUITY SCREENER (FUNDAMENTAL + TA) ---
// ==========================================

interface ScreenerRule {
    field: string;
    op: 'gt' | 'gte' | 'lt' | 'lte';
    value: number;
}

interface ScreenerParams {
    universe: 'SP500' | 'NASDAQ100' | 'NASDAQ' | 'US_ALL' | 'GPW' | 'WIG20';
    rules: ScreenerRule[];
    priceVsSma200?: 'any' | 'above' | 'below';
    macdBullish?: boolean;
    sector?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    limit?: number;
}

const TV_OP_MAP: Record<ScreenerRule['op'], string> = {
    gt: 'greater',
    gte: 'egreater',
    lt: 'less',
    lte: 'eless'
};

// Mapowanie kluczy UI -> natywne kolumny TradingView (pola 'computed' są liczone i filtrowane w main.ts)
const SCREENER_FIELD_MAP: Record<string, { tvCol?: string; scale?: number; computed?: boolean }> = {
    roic: { tvCol: 'return_on_invested_capital_fq' },
    roe: { tvCol: 'return_on_equity' },
    pe: { tvCol: 'price_earnings_ttm' },
    peg: { tvCol: 'price_earnings_growth_ttm' },
    ev_ebitda: { tvCol: 'enterprise_value_ebitda_ttm' },
    debt_ebitda: { computed: true },
    net_debt_ebitda: { computed: true },
    gross_margin: { tvCol: 'gross_margin_ttm' },
    op_margin: { tvCol: 'operating_margin_ttm' },
    net_margin: { tvCol: 'net_margin_ttm' },
    rev_growth: { tvCol: 'total_revenue_yoy_growth_ttm' },
    div_yield: { tvCol: 'dividends_yield_current' },
    market_cap_m: { tvCol: 'market_cap_basic', scale: 1e6 }, // w mln waluty notowania
    rsi: { tvCol: 'RSI' },
    change_pct: { tvCol: 'change' },
    rel_vol: { tvCol: 'relative_volume_10d_calc' }
};

function compareNum(actual: number | null, op: ScreenerRule['op'], target: number): boolean {
    if (actual === null || !Number.isFinite(actual)) return false;
    if (op === 'gt') return actual > target;
    if (op === 'gte') return actual >= target;
    if (op === 'lt') return actual < target;
    if (op === 'lte') return actual <= target;
    return true;
}

ipcMain.handle('run-equity-screener', async (_event, params: ScreenerParams) => {
    const universe = params?.universe || 'SP500';
    const rules = Array.isArray(params?.rules) ? params.rules : [];
    const limit = Math.min(Math.max(Number(params?.limit) || 100, 10), 300);

    const isPoland = universe === 'GPW' || universe === 'WIG20';
    const market = isPoland ? 'poland' : 'america';
    const url = `https://scanner.tradingview.com/${market}/scan`;

    const columns = [
        'name',                                  // 0
        'description',                           // 1
        'exchange',                              // 2
        'sector',                                // 3
        'currency',                              // 4
        'close',                                 // 5
        'change',                                // 6
        'market_cap_basic',                      // 7
        'price_earnings_ttm',                    // 8
        'price_earnings_growth_ttm',             // 9
        'enterprise_value_ebitda_ttm',           // 10
        'return_on_invested_capital_fq',         // 11
        'return_of_invested_capital_percent_ttm',// 12 (fallback dla ROIC)
        'return_on_equity',                      // 13
        'total_debt',                            // 14
        'net_debt',                              // 15
        'ebitda',                                // 16
        'gross_margin_ttm',                      // 17
        'operating_margin_ttm',                  // 18
        'net_margin_ttm',                        // 19
        'total_revenue_yoy_growth_ttm',          // 20
        'dividends_yield_current',               // 21
        'RSI',                                   // 22
        'SMA50',                                 // 23
        'SMA200',                                // 24
        'MACD.macd',                             // 25
        'MACD.signal',                           // 26
        'Recommend.All',                         // 27
        'relative_volume_10d_calc'               // 28
    ];

    const tvFilters: any[] = [
        { left: 'type', operation: 'in_range', right: ['stock', 'dr'] },
        { left: 'is_primary', operation: 'equal', right: true }
    ];

    let symbolsConfig: any = { query: { types: [] }, tickers: [] };

    if (universe === 'SP500') {
        symbolsConfig = { symbolset: ['SYML:SP;SPX'] };
    } else if (universe === 'NASDAQ100') {
        symbolsConfig = { symbolset: ['SYML:NASDAQ;NDX'] };
    } else if (universe === 'NASDAQ') {
        tvFilters.push({ left: 'exchange', operation: 'equal', right: 'NASDAQ' });
    } else if (universe === 'US_ALL') {
        tvFilters.push({ left: 'exchange', operation: 'in_range', right: ['NYSE', 'NASDAQ'] });
    } else if (universe === 'GPW') {
        tvFilters.push({ left: 'exchange', operation: 'equal', right: 'GPW' });
    } else if (universe === 'WIG20') {
        symbolsConfig = { symbolset: ['SYML:GPW;WIG20'] };
    }

    if (params?.sector && params.sector !== 'ALL') {
        tvFilters.push({ left: 'sector', operation: 'equal', right: params.sector });
    }

    // Rozdzielamy filtry serwerowe (TradingView) od lokalnych (Debt/EBITDA, Net Debt/EBITDA, SMA200, MACD)
    const computedRules: ScreenerRule[] = [];
    let needsPositiveEbitda = false;

    for (const rule of rules) {
        const val = Number(rule.value);
        if (!Number.isFinite(val)) continue;

        const meta = SCREENER_FIELD_MAP[rule.field];
        if (!meta) continue;

        if (meta.computed) {
            computedRules.push({ ...rule, value: val });
            if (rule.field === 'debt_ebitda' || rule.field === 'net_debt_ebitda') {
                needsPositiveEbitda = true;
            }
        } else if (meta.tvCol) {
            const scaledVal = meta.scale ? val * meta.scale : val;
            tvFilters.push({
                left: meta.tvCol,
                operation: TV_OP_MAP[rule.op],
                right: scaledVal
            });
        }
    }

    if (needsPositiveEbitda) {
        tvFilters.push({ left: 'ebitda', operation: 'greater', right: 0 });
    }

    const hasLocalFilters =
        computedRules.length > 0 ||
        (params?.priceVsSma200 && params.priceVsSma200 !== 'any') ||
        Boolean(params?.macdBullish);

    // Gdy filtrujemy lokalnie (np. Debt/EBITDA), pobieramy szerszą pulę z TradingView
    const fetchMax = hasLocalFilters ? 1500 : Math.max(limit, 250);

    const payload = {
        filter: tvFilters,
        options: { lang: 'en' },
        markets: [market],
        symbols: symbolsConfig,
        columns,
        sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
        range: [0, fetchMax]
    };

    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Origin': 'https://www.tradingview.com',
                'Referer': 'https://www.tradingview.com/',
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
            },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            const errTxt = await response.text().catch(() => '');
            throw new Error(`TradingView Scanner HTTP ${response.status}: ${errTxt.slice(0, 160)}`);
        }

        const json: any = await response.json();
        const rawRows = Array.isArray(json?.data) ? json.data : [];

        const mapped = rawRows.map((item: any) => {
            const d = item.d || [];
            const ticker = String(d[0] || '');
            const exchange = String(d[2] || '');
            const close = d[5] != null ? Number(d[5]) : null;
            const totalDebt = d[14] != null ? Number(d[14]) : null;
            const netDebt = d[15] != null ? Number(d[15]) : null;
            const ebitda = d[16] != null ? Number(d[16]) : null;
            const sma200 = d[24] != null ? Number(d[24]) : null;
            const macd = d[25] != null ? Number(d[25]) : null;
            const macdSignal = d[26] != null ? Number(d[26]) : null;

            const roic = d[11] != null ? Number(d[11]) : (d[12] != null ? Number(d[12]) : null);
            const debtToEbitda = (totalDebt != null && ebitda != null && ebitda > 0) ? totalDebt / ebitda : null;
            const netDebtToEbitda = (netDebt != null && ebitda != null && ebitda > 0) ? netDebt / ebitda : null;
            const distSma200Pct = (close != null && sma200 != null && sma200 > 0) ? ((close - sma200) / sma200) * 100 : null;

            // Ticker dopasowany pod Yahoo Finance (spółki GPW wymagają końcówki .WA)
            const yahooTicker = (exchange === 'GPW' || exchange === 'NEWCONNECT')
                ? `${ticker}.WA`
                : ticker.replace(/\./g, '-');

            return {
                tvSymbol: item.s,
                ticker,
                yahooTicker,
                name: String(d[1] || ticker),
                exchange,
                sector: String(d[3] || '—'),
                currency: String(d[4] || (isPoland ? 'PLN' : 'USD')),
                price: close,
                changePct: d[6] != null ? Number(d[6]) : null,
                marketCap: d[7] != null ? Number(d[7]) : null,
                pe: d[8] != null ? Number(d[8]) : null,
                peg: d[9] != null ? Number(d[9]) : null,
                evEbitda: d[10] != null ? Number(d[10]) : null,
                roic,
                roe: d[13] != null ? Number(d[13]) : null,
                debtToEbitda,
                netDebtToEbitda,
                grossMargin: d[17] != null ? Number(d[17]) : null,
                opMargin: d[18] != null ? Number(d[18]) : null,
                netMargin: d[19] != null ? Number(d[19]) : null,
                revGrowth: d[20] != null ? Number(d[20]) : null,
                divYield: d[21] != null ? Number(d[21]) : null,
                rsi: d[22] != null ? Number(d[22]) : null,
                sma50: d[23] != null ? Number(d[23]) : null,
                sma200,
                distSma200Pct,
                macdBullish: macd != null && macdSignal != null ? macd > macdSignal : null,
                taRating: d[27] != null ? Number(d[27]) : null,
                relVol: d[28] != null ? Number(d[28]) : null
            };
        });

        // Filtrowanie lokalne (Debt/EBITDA, Net Debt/EBITDA, SMA200, MACD)
        const filtered = mapped.filter((row: any) => {
            for (const rule of computedRules) {
                if (rule.field === 'debt_ebitda' && !compareNum(row.debtToEbitda, rule.op, rule.value)) return false;
                if (rule.field === 'net_debt_ebitda' && !compareNum(row.netDebtToEbitda, rule.op, rule.value)) return false;
            }
            if (params?.priceVsSma200 === 'above' && !(row.price != null && row.sma200 != null && row.price > row.sma200)) {
                return false;
            }
            if (params?.priceVsSma200 === 'below' && !(row.price != null && row.sma200 != null && row.price < row.sma200)) {
                return false;
            }
            if (params?.macdBullish && row.macdBullish !== true) {
                return false;
            }
            return true;
        });

        // Sortowanie wyników
        const sortKey = params?.sortBy || 'marketCap';
        const sortDir = params?.sortOrder === 'asc' ? 1 : -1;
        filtered.sort((a: any, b: any) => {
            const va = a[sortKey];
            const vb = b[sortKey];
            if (va == null && vb == null) return 0;
            if (va == null) return 1;
            if (vb == null) return -1;
            if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * sortDir;
            return (Number(va) - Number(vb)) * sortDir;
        });

        return {
            totalMatched: filtered.length,
            totalScanned: json?.totalCount ?? mapped.length,
            rows: filtered.slice(0, limit)
        };
    } catch (err: any) {
        console.error('Błąd Equity Screener:', err);
        return { error: err?.message || 'Błąd połączenia ze skanerem rynku', totalMatched: 0, totalScanned: 0, rows: [] };
    }
});



// ==========================================
// --- ANALYST RECOMMENDATIONS (ANR <GO>) ---
// ==========================================

const ANR_CACHE_TTL = 15 * 60 * 1000; // 15 min
const anrCache = new Map<string, { ts: number; data: any }>();

function classifyAnrGrade(grade: string): 'buy' | 'hold' | 'sell' {
    const g = (grade || '').toLowerCase().trim();
    if (/(strong buy|buy|outperform|overweight|accumulate|positive|add|top pick|conviction)/i.test(g)) {
        return 'buy';
    }
    if (/(strong sell|sell|underperform|underweight|reduce|negative|avoid)/i.test(g)) {
        return 'sell';
    }
    return 'hold';
}

function normalizeFirmKey(firm: string): string {
    return (firm || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .replace(/(securities|capital|markets|research|group|llc|inc|corp|co|bank|financial)$/g, '');
}

function parseFinvizPriceTarget(raw: string): { prior: number | null; current: number | null } {
    const matches = (raw || '').match(/\d+(?:\.\d+)?/g);
    if (!matches || matches.length === 0) return { prior: null, current: null };
    if (matches.length === 1) return { prior: null, current: parseFloat(matches[0]) };
    return {
        prior: parseFloat(matches[0]),
        current: parseFloat(matches[matches.length - 1])
    };
}

function normalizeYahooAction(action: string): string {
    switch ((action || '').toLowerCase()) {
        case 'up': return 'Upgrade';
        case 'down': return 'Downgrade';
        case 'init': return 'Initiated';
        case 'main': return 'Maintained';
        case 'reit': return 'Reiterated';
        default: return action || 'Rating';
    }
}



function unwrapVal(v: any): any {
    return v && typeof v === 'object' && 'raw' in v ? v.raw : v;
}

function unwrapNum(v: any): number | null {
    const raw = unwrapVal(v);
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
}

function parseFinvizDate(raw: string): Date | null {
    const s = (raw || '').trim();
    const m = s.match(/^([A-Za-z]{3})-(\d{2})-(\d{2})$/);
    if (m) {
        const d = new Date(`${m[1]} ${m[2]}, 20${m[3]} 12:00:00 UTC`);
        return isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
}

async function fetchFinvizRatings(ticker: string): Promise<any[]> {
    if (!ticker || ticker.includes('.') || ticker.includes('=')) return [];

    try {
        const resp = await fetch(`https://finviz.com/quote.ashx?t=${encodeURIComponent(ticker)}`, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });
        if (!resp.ok) return [];

        const html = await resp.text();
        const $ = cheerio.load(html);
        const rows: any[] = [];

        $('table.js-table-ratings tr, table.fullview-ratings-outer tr').each((_i, tr) => {
            const tds = $(tr).find('td');
            if (tds.length < 5) return;

            const dateStr = $(tds[0]).text().trim();
            const actionStr = $(tds[1]).text().trim();
            const firmStr = $(tds[2]).text().trim();
            const ratingStr = $(tds[3]).text().trim();
            const priceStr = $(tds[4]).text().trim();

            const parsedDate = parseFinvizDate(dateStr);
            if (!firmStr || !parsedDate) return;

            const ratingParts = ratingStr.split(/→|->/).map(s => s.trim()).filter(Boolean);
            const fromGrade = ratingParts.length > 1 ? ratingParts[0] : '';
            const toGrade = ratingParts.length > 0 ? ratingParts[ratingParts.length - 1] : ratingStr;
            const { prior, current } = parseFinvizPriceTarget(priceStr);

            rows.push({
                dateIso: parsedDate.toISOString(),
                firm: firmStr,
                action: actionStr || 'Rating',
                fromGrade,
                toGrade,
                bucket: classifyAnrGrade(toGrade),
                targetPrice: current,
                priorTargetPrice: prior,
                source: 'Finviz'
            });
        });

        return rows;
    } catch (err) {
        console.error(`Błąd Finviz ratings dla ${ticker}:`, err);
        return [];
    }
}

ipcMain.handle('get-analyst-recommendations', async (_event, ticker: string) => {
    const cleanTicker = String(ticker || '').trim().toUpperCase();
    if (!cleanTicker) return null;

    const cached = anrCache.get(cleanTicker);
    if (cached && Date.now() - cached.ts < ANR_CACHE_TTL) {
        return cached.data;
    }

    try {
        const [summary, finvizRatings] = await Promise.all([
            yahooFinance
                .quoteSummary(
                    cleanTicker,
                    { modules: ['financialData', 'recommendationTrend', 'upgradeDowngradeHistory', 'price'] },
                    { validateResult: false }
                )
                .catch((err: any) => {
                    console.warn(`[ANR] Yahoo quoteSummary warning dla ${cleanTicker}:`, err?.message || err);
                    return err?.result || null;
                }),
            fetchFinvizRatings(cleanTicker)
        ]);

        const fd = (summary as any)?.financialData || {};
        const priceObj = (summary as any)?.price || {};
        const trendRaw = Array.isArray((summary as any)?.recommendationTrend?.trend)
            ? (summary as any).recommendationTrend.trend
            : [];
        const historyRaw = Array.isArray((summary as any)?.upgradeDowngradeHistory?.history)
            ? (summary as any).upgradeDowngradeHistory.history
            : [];

        const yahooHistory = historyRaw
            .map((item: any) => {
                const rawDate = unwrapVal(item.epochGradeDate);
                let dt: Date | null = null;
                if (rawDate instanceof Date) {
                    dt = rawDate;
                } else if (typeof rawDate === 'number') {
                    dt = new Date(rawDate < 1e12 ? rawDate * 1000 : rawDate);
                } else if (rawDate) {
                    dt = new Date(rawDate);
                }
                if (!dt || isNaN(dt.getTime()) || !item.firm) return null;

                const curTarget = unwrapNum(item.currentPriceTarget);
                const prevTarget = unwrapNum(item.priorPriceTarget);

                return {
                    dateIso: dt.toISOString(),
                    firm: String(item.firm).trim(),
                    action: normalizeYahooAction(String(unwrapVal(item.action) || '')),
                    fromGrade: String(unwrapVal(item.fromGrade) || '').trim(),
                    toGrade: String(unwrapVal(item.toGrade) || '').trim(),
                    bucket: classifyAnrGrade(String(unwrapVal(item.toGrade) || '')),
                    targetPrice: curTarget != null && curTarget > 0 ? curTarget : null,
                    priorTargetPrice: prevTarget != null && prevTarget > 0 ? prevTarget : null,
                    source: 'Yahoo'
                };
            })
            .filter(Boolean);

        const mergedHistory = [...yahooHistory];
        for (const fv of finvizRatings) {
            const fvKey = normalizeFirmKey(fv.firm);
            const fvTime = new Date(fv.dateIso).getTime();

            const match = mergedHistory.find((yh: any) => {
                const yhKey = normalizeFirmKey(yh.firm);
                const timeDiff = Math.abs(new Date(yh.dateIso).getTime() - fvTime);
                const firmMatch = yhKey === fvKey || yhKey.includes(fvKey) || fvKey.includes(yhKey);
                return firmMatch && timeDiff <= 7 * 86400000;
            });

            if (match) {
                if (match.targetPrice == null && fv.targetPrice != null) {
                    match.targetPrice = fv.targetPrice;
                }
                if (match.priorTargetPrice == null && fv.priorTargetPrice != null) {
                    match.priorTargetPrice = fv.priorTargetPrice;
                }
            } else {
                mergedHistory.push(fv);
            }
        }

        mergedHistory.sort((a: any, b: any) => b.dateIso.localeCompare(a.dateIso));

        const payload = {
            ticker: cleanTicker,
            name: unwrapVal(priceObj.longName) || unwrapVal(priceObj.shortName) || cleanTicker,
            currency: unwrapVal(priceObj.currency) || unwrapVal(fd.financialCurrency) || 'USD',
            lastPrice: unwrapNum(priceObj.regularMarketPrice) ?? unwrapNum(fd.currentPrice),
            targetMean: unwrapNum(fd.targetMeanPrice),
            targetMedian: unwrapNum(fd.targetMedianPrice),
            targetHigh: unwrapNum(fd.targetHighPrice),
            targetLow: unwrapNum(fd.targetLowPrice),
            numberOfAnalysts: unwrapNum(fd.numberOfAnalystOpinions),
            recommendationKey: unwrapVal(fd.recommendationKey) ?? null,
            recommendationMeanYahoo: unwrapNum(fd.recommendationMean),
            trend: trendRaw.map((t: any) => ({
                period: unwrapVal(t.period),
                strongBuy: unwrapNum(t.strongBuy) ?? 0,
                buy: unwrapNum(t.buy) ?? 0,
                hold: unwrapNum(t.hold) ?? 0,
                sell: unwrapNum(t.sell) ?? 0,
                strongSell: unwrapNum(t.strongSell) ?? 0
            })),
            history: mergedHistory
        };

        const hasUsefulData =
            payload.targetMean != null ||
            payload.trend.length > 0 ||
            payload.history.length > 0;

        if (hasUsefulData) {
            anrCache.set(cleanTicker, { ts: Date.now(), data: payload });
        }

        return payload;
    } catch (err) {
        console.error(`Błąd pobierania Analyst Recommendations dla ${cleanTicker}:`, err);
        return null;
    }
});



// ==========================================
// --- SECURITY OWNERSHIP (FORM 4 + 13F) ---
// ==========================================

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

const OWNERSHIP_CACHE_TTL = 15 * 60 * 1000; // 15 min
const ownershipCache = new Map<string, { ts: number; data: any }>();
let secTickerCikMap: Map<string, string> | null = null;

async function resolveSecCik(ticker: string): Promise<string | null> {
    const clean = ticker.toUpperCase();
    if (clean.includes('.') || clean.includes('=') || clean.startsWith('^')) return null;

    if (!secTickerCikMap) {
        const resp = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: SEC_HEADERS });
        if (!resp.ok) return null;
        const json: Record<string, any> = await resp.json();
        secTickerCikMap = new Map();
        for (const key in json) {
            const item = json[key];
            if (item?.ticker && item?.cik_str != null) {
                secTickerCikMap.set(
                    String(item.ticker).toUpperCase(),
                    String(item.cik_str).padStart(10, '0')
                );
            }
        }
    }

    return secTickerCikMap.get(clean) || null;
}

function parseForm4Xml(xmlText: string, meta: { filingDate: string; accessionNumber: string; filingUrl: string }) {
    const $ = cheerio.load(xmlText, { xmlMode: true });

    const ownerName = $('reportingOwner rptOwnerName').first().text().trim() || 'Unknown';
    const isDirector = /^(1|true)$/i.test($('reportingOwner isDirector').first().text().trim());
    const isOfficer = /^(1|true)$/i.test($('reportingOwner isOfficer').first().text().trim());
    const isTenPct = /^(1|true)$/i.test($('reportingOwner isTenPercentOwner').first().text().trim());
    const officerTitle = $('reportingOwner officerTitle').first().text().trim();

    const roles: string[] = [];
    if (officerTitle) roles.push(officerTitle);
    else if (isOfficer) roles.push('Officer');
    if (isDirector && !/director/i.test(officerTitle)) roles.push('Director');
    if (isTenPct) roles.push('10% Owner');
    const role = roles.join(' · ') || 'Insider';

    // Detekcja planu 10b5-1: oficjalny tag XML (od 2023) + fallback po przypisach
    const aff10b5Tag = $('aff10b5One').first().text().trim();
    const footnotesText = $('footnote').map((_i, el) => $(el).text()).get().join(' ');
    const is10b51 = /^(1|true)$/i.test(aff10b5Tag) || /10b5-1/i.test(footnotesText);

    // Grupowanie transakcji w obrębie jednego zgłoszenia (data + kod + A/D) z VWAP
    const grouped = new Map<string, {
        date: string;
        filingDate: string;
        ownerName: string;
        role: string;
        isOfficer: boolean;
        isDirector: boolean;
        code: string;
        adCode: string;
        is10b51: boolean;
        shares: number;
        pricedShares: number;
        totalValue: number;
        sharesAfter: number | null;
        filingUrl: string;
    }>();

    $('nonDerivativeTransaction').each((_i, el) => {
        const tx = $(el);
        const date = tx.find('transactionDate value').first().text().trim() || meta.filingDate;
        const code = tx.find('transactionCoding transactionCode').first().text().trim().toUpperCase();
        const adCode = tx.find('transactionAcquiredDisposedCode value').first().text().trim().toUpperCase();
        const shares = parseFloat(tx.find('transactionShares value').first().text().trim());
        const priceRaw = parseFloat(tx.find('transactionPricePerShare value').first().text().trim());
        const afterRaw = parseFloat(tx.find('sharesOwnedFollowingTransaction value').first().text().trim());

        if (!code || !Number.isFinite(shares) || shares <= 0) return;

        const key = `${date}|${code}|${adCode}`;
        const existing = grouped.get(key) || {
            date,
            filingDate: meta.filingDate,
            ownerName,
            role,
            isOfficer,
            isDirector,
            code,
            adCode,
            is10b51,
            shares: 0,
            pricedShares: 0,
            totalValue: 0,
            sharesAfter: null,
            filingUrl: meta.filingUrl
        };

        existing.shares += shares;
        if (Number.isFinite(priceRaw) && priceRaw > 0) {
            existing.pricedShares += shares;
            existing.totalValue += shares * priceRaw;
        }
        if (Number.isFinite(afterRaw)) {
            existing.sharesAfter = afterRaw;
        }
        grouped.set(key, existing);
    });

    return Array.from(grouped.values()).map(g => ({
        date: g.date,
        filingDate: g.filingDate,
        ownerName: g.ownerName,
        role: g.role,
        isOfficer: g.isOfficer,
        isDirector: g.isDirector,
        code: g.code, // P = Buy, S = Sell, A = Award/Grant, M = Option Exercise, F = Tax, G = Gift
        adCode: g.adCode,
        is10b51: g.is10b51,
        shares: g.shares,
        avgPrice: g.pricedShares > 0 ? g.totalValue / g.pricedShares : null,
        value: g.totalValue > 0 ? g.totalValue : null,
        sharesAfter: g.sharesAfter,
        filingUrl: g.filingUrl
    }));
}

async function fetchSecForm4Transactions(ticker: string, maxFilings = 24): Promise<{ cik: string | null; transactions: any[] }> {
    try {
        const cikPadded = await resolveSecCik(ticker);
        if (!cikPadded) return { cik: null, transactions: [] };

        const cikInt = cikPadded.replace(/^0+/, '');
        const subResp = await fetch(`https://data.sec.gov/submissions/CIK${cikPadded}.json`, { headers: SEC_HEADERS });
        if (!subResp.ok) return { cik: cikPadded, transactions: [] };

        const subJson: any = await subResp.json();
        const recent = subJson?.filings?.recent;
        if (!recent || !Array.isArray(recent.form)) return { cik: cikPadded, transactions: [] };

        const targets: { accn: string; xmlFile: string; filingDate: string; filingUrl: string }[] = [];
        for (let i = 0; i < recent.form.length && targets.length < maxFilings; i++) {
            if (recent.form[i] !== '4') continue;
            const accn = String(recent.accessionNumber[i] || '');
            const primaryDoc = String(recent.primaryDocument[i] || '');
            const filingDate = String(recent.filingDate[i] || '');
            if (!accn || !primaryDoc) continue;

            // Zdejmujemy prefiks XSLT (np. "xslF345X05/form4.xml" -> "form4.xml"), żeby pobrać czysty XML
            const xmlFile = primaryDoc.includes('/') ? primaryDoc.split('/').pop()! : primaryDoc;
            if (!xmlFile.toLowerCase().endsWith('.xml')) continue;

            const accnNoDashes = accn.replace(/-/g, '');
            targets.push({
                accn,
                xmlFile,
                filingDate,
                filingUrl: `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${accn}-index.html`
            });
        }

        const allTx: any[] = [];
        const CHUNK_SIZE = 4; // Limit SEC: max 10 req/s

        for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
            const chunk = targets.slice(i, i + CHUNK_SIZE);
            const results = await Promise.all(
                chunk.map(async (f) => {
                    try {
                        const accnNoDashes = f.accn.replace(/-/g, '');
                        const xmlUrl = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${f.xmlFile}`;
                        const r = await fetch(xmlUrl, { headers: SEC_HEADERS });
                        if (!r.ok) return [];
                        const xml = await r.text();
                        return parseForm4Xml(xml, {
                            filingDate: f.filingDate,
                            accessionNumber: f.accn,
                            filingUrl: f.filingUrl
                        });
                    } catch {
                        return [];
                    }
                })
            );
            for (const list of results) allTx.push(...list);

            if (i + CHUNK_SIZE < targets.length) {
                await new Promise(res => setTimeout(res, 150));
            }
        }

        allTx.sort((a, b) => b.date.localeCompare(a.date) || b.filingDate.localeCompare(a.filingDate));
        return { cik: cikPadded, transactions: allTx };
    } catch (err) {
        console.error(`Błąd SEC Form 4 dla ${ticker}:`, err);
        return { cik: null, transactions: [] };
    }
}

function mapYahooHoldersList(rawList: any[]): any[] {
    if (!Array.isArray(rawList)) return [];
    return rawList.map((h: any) => {
        const rawDate = unwrapVal(h.reportDate);
        let reportDateIso: string | null = null;
        if (rawDate instanceof Date) reportDateIso = rawDate.toISOString();
        else if (typeof rawDate === 'number') reportDateIso = new Date(rawDate < 1e12 ? rawDate * 1000 : rawDate).toISOString();
        else if (rawDate) {
            const d = new Date(rawDate);
            if (!isNaN(d.getTime())) reportDateIso = d.toISOString();
        }

        const pctHeld = unwrapNum(h.pctHeld);
        const pctChange = unwrapNum(h.pctChange);

        return {
            organization: String(unwrapVal(h.organization) || '—'),
            pctHeld: pctHeld != null ? (pctHeld <= 1 ? pctHeld * 100 : pctHeld) : null,
            position: unwrapNum(h.position),
            value: unwrapNum(h.value),
            pctChange: pctChange != null ? pctChange * 100 : null,
            reportDate: reportDateIso
        };
    });
}

ipcMain.handle('get-security-ownership', async (_event, ticker: string) => {
    const cleanTicker = String(ticker || '').trim().toUpperCase();
    if (!cleanTicker) return null;

    const cached = ownershipCache.get(cleanTicker);
    if (cached && Date.now() - cached.ts < OWNERSHIP_CACHE_TTL) {
        return cached.data;
    }

    try {
        const [summary, secForm4] = await Promise.all([
            yahooFinance
                .quoteSummary(
                    cleanTicker,
                    {
                        modules: [
                            'majorHoldersBreakdown',
                            'institutionOwnership',
                            'fundOwnership',
                            'defaultKeyStatistics',
                            'price'
                        ]
                    },
                    { validateResult: false }
                )
                .catch((err: any) => {
                    console.warn(`[Ownership] Yahoo quoteSummary warning dla ${cleanTicker}:`, err?.message || err);
                    return err?.result || null;
                }),
            fetchSecForm4Transactions(cleanTicker, 24)
        ]);

        const mh = (summary as any)?.majorHoldersBreakdown || {};
        const ks = (summary as any)?.defaultKeyStatistics || {};
        const priceObj = (summary as any)?.price || {};

        const normPct = (val: number | null) => (val == null ? null : val <= 1 ? val * 100 : val);

        const rawShortDate = unwrapVal(ks.dateShortInterest);
        let shortDateIso: string | null = null;
        if (rawShortDate instanceof Date) shortDateIso = rawShortDate.toISOString();
        else if (typeof rawShortDate === 'number') shortDateIso = new Date(rawShortDate < 1e12 ? rawShortDate * 1000 : rawShortDate).toISOString();

        const sharesShort = unwrapNum(ks.sharesShort);
        const sharesShortPrior = unwrapNum(ks.sharesShortPriorMonth);
        const shortChangeMomPct =
            sharesShort != null && sharesShortPrior != null && sharesShortPrior > 0
                ? ((sharesShort - sharesShortPrior) / sharesShortPrior) * 100
                : null;

        const payload = {
            ticker: cleanTicker,
            name: unwrapVal(priceObj.longName) || unwrapVal(priceObj.shortName) || cleanTicker,
            currency: unwrapVal(priceObj.currency) || 'USD',
            lastPrice: unwrapNum(priceObj.regularMarketPrice),
            marketCap: unwrapNum(priceObj.marketCap),
            secCik: secForm4.cik,
            majorHolders: {
                insidersPct: normPct(unwrapNum(mh.insidersPercentHeld)),
                institutionsPct: normPct(unwrapNum(mh.institutionsPercentHeld)),
                institutionsFloatPct: normPct(unwrapNum(mh.institutionsFloatPercentHeld)),
                institutionsCount: unwrapNum(mh.institutionsCount)
            },
            shortInterest: {
                shortPercentOfFloat: normPct(unwrapNum(ks.shortPercentOfFloat)),
                shortPercentOfSharesOut: normPct(unwrapNum(ks.sharesPercentSharesOut)),
                shortRatio: unwrapNum(ks.shortRatio), // Days to Cover
                sharesShort,
                sharesShortPrior,
                shortChangeMomPct,
                floatShares: unwrapNum(ks.floatShares),
                sharesOutstanding: unwrapNum(ks.sharesOutstanding),
                date: shortDateIso
            },
            institutions: mapYahooHoldersList((summary as any)?.institutionOwnership?.ownershipList),
            funds: mapYahooHoldersList((summary as any)?.fundOwnership?.ownershipList),
            insiders: secForm4.transactions
        };

        ownershipCache.set(cleanTicker, { ts: Date.now(), data: payload });
        return payload;
    } catch (err) {
        console.error(`Błąd get-security-ownership dla ${cleanTicker}:`, err);
        return null;
    }
});

// ==========================================
// --- COMPANY DOCUMENT SEARCH (SEC EDGAR) ---
// ==========================================

const FILINGS_CACHE_TTL = 15 * 60 * 1000; // 15 min
const filingsCache = new Map<string, { ts: number; data: any }>();

const FORM_8K_ITEMS: Record<string, string> = {
    '1.01': 'Material Agreement',
    '1.02': 'Termination of Agreement',
    '2.01': 'Acquisition / Disposition',
    '2.02': 'Earnings / Results of Operations',
    '2.03': 'Direct Financial Obligation',
    '2.05': 'Exit / Restructuring Costs',
    '2.06': 'Material Impairments',
    '3.01': 'Delisting / Listing Notice',
    '3.02': 'Unregistered Equity Sales',
    '4.01': 'Changes in Accountant',
    '4.02': 'Non-Reliance on Financials',
    '5.02': 'Departure / Election of Officers',
    '5.03': 'Amendments to Bylaws',
    '5.07': 'Shareholder Vote Results',
    '7.01': 'Regulation FD Disclosure',
    '8.01': 'Other Events',
    '9.01': 'Financial Statements & Exhibits'
};

function mapSecFilingsBlock(block: any, cikInt: string): any[] {
    if (!block || !Array.isArray(block.form)) return [];

    const count = block.form.length;
    const rows: any[] = [];

    for (let i = 0; i < count; i++) {
        const form = String(block.form[i] || '').trim();
        const accn = String(block.accessionNumber?.[i] || '').trim();
        const filingDate = String(block.filingDate?.[i] || '').trim();
        const reportDate = String(block.reportDate?.[i] || '').trim();
        const primaryDoc = String(block.primaryDocument?.[i] || '').trim();
        const primaryDesc = String(block.primaryDocDescription?.[i] || '').trim();
        const size = Number(block.size?.[i] || 0);
        const rawItems = Array.isArray(block.items?.[i]) ? block.items[i] : [];

        if (!form || !accn) continue;

        const accnNoDashes = accn.replace(/-/g, '');
        const indexUrl = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${accn}-index.html`;
        const directUrl = primaryDoc
            ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${primaryDoc}`
            : indexUrl;

        const itemLabels = rawItems
            .map((code: any) => {
                const c = String(code).trim();
                return FORM_8K_ITEMS[c] ? `${c} ${FORM_8K_ITEMS[c]}` : c;
            })
            .filter(Boolean);

        rows.push({
            form,
            filingDate,
            reportDate,
            accessionNumber: accn,
            description: primaryDesc,
            items: itemLabels,
            size: Number.isFinite(size) && size > 0 ? size : null,
            directUrl,
            indexUrl
        });
    }

    return rows;
}

ipcMain.handle('get-sec-filings', async (_event, ticker: string) => {
    const cleanTicker = String(ticker || '').trim().toUpperCase();
    if (!cleanTicker) return null;

    const cached = filingsCache.get(cleanTicker);
    if (cached && Date.now() - cached.ts < FILINGS_CACHE_TTL) {
        return cached.data;
    }

    try {
        const cikPadded = await resolveSecCik(cleanTicker);
        if (!cikPadded) {
            return { ticker: cleanTicker, cik: null, companyName: cleanTicker, filings: [] };
        }

        const cikInt = cikPadded.replace(/^0+/, '');
        const resp = await fetch(`https://data.sec.gov/submissions/CIK${cikPadded}.json`, {
            headers: SEC_HEADERS
        });

        if (!resp.ok) {
            throw new Error(`SEC Submissions HTTP ${resp.status}`);
        }

        const json: any = await resp.json();
        const filings = mapSecFilingsBlock(json?.filings?.recent, cikInt);

        const payload = {
            ticker: cleanTicker,
            cik: cikPadded,
            companyName: json?.name || cleanTicker,
            sicDescription: json?.sicDescription || '',
            filings
        };

        filingsCache.set(cleanTicker, { ts: Date.now(), data: payload });
        return payload;
    } catch (err: any) {
        console.error(`Błąd get-sec-filings dla ${cleanTicker}:`, err);
        return {
            ticker: cleanTicker,
            cik: null,
            companyName: cleanTicker,
            filings: [],
            error: err?.message || 'Błąd pobierania dokumentów z SEC EDGAR'
        };
    }
});


// ==========================================
// ==========================================
// --- SUPPLY CHAIN ANALYSIS (SPLC <GO>) ---
// ==========================================

const fsSplc = require('fs') as typeof import('fs');

const SPLC_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const splcCache = new Map<string, { ts: number; data: any }>();
let splcDiskCacheLoaded = false;

function getSplcDiskCachePath(): string {
    return path.join(app.getPath('userData'), 'splc-disk-cache-v10.json');
}

function loadSplcDiskCacheOnce() {
    if (splcDiskCacheLoaded) return;
    splcDiskCacheLoaded = true;
    try {
        const p = getSplcDiskCachePath();
        if (fsSplc.existsSync(p)) {
            const raw = JSON.parse(fsSplc.readFileSync(p, 'utf-8'));
            for (const [k, v] of Object.entries(raw || {})) {
                const entry = v as { ts: number; data: any };
                if (entry?.ts && entry?.data && Date.now() - entry.ts < SPLC_CACHE_TTL) {
                    splcCache.set(k, entry);
                }
            }
        }
    } catch (err) {
        console.warn('[SPLC] Failed to read disk cache:', err);
    }
}

function persistSplcDiskCache() {
    try {
        const obj: Record<string, any> = {};
        splcCache.forEach((val, key) => {
            obj[key] = val;
        });
        fsSplc.writeFileSync(getSplcDiskCachePath(), JSON.stringify(obj), 'utf-8');
    } catch (err) {
        console.warn('[SPLC] Failed to write disk cache:', err);
    }
}

ipcMain.handle('splc-llama-status-get', async () => getLocalLlamaStatus());

ipcMain.handle('splc-llama-download', async () => {
    await downloadLocalLlamaModelFile();
    return { ok: true, downloaded: getLocalLlamaStatus().downloaded };
});

ipcMain.handle('splc-llama-unload', async () => {
    await unloadLocalLlamaFromRam();
    return { ok: true };
});

app.on('before-quit', () => {
    unloadLocalLlamaFromRam();
});

// tu bylo jak cos --- SUPPLY CHAIN ANALYSIS (SPLC <GO>)

// ==========================================
// --- SCRAPER MACROPLANE.COM (PRIMARY)   ---
// ==========================================

const MACROPLANE_BASE = 'https://' + 'macroplane.com';

const MACROPLANE_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
};

type MacroplaneBucketRole = 'supplier' | 'customer' | 'partner';

const MACROPLANE_IGNORE_SECTION_RE =
    /\b(related|similar|competitor|peer|popular|trending|explore|featured|more companies|compare|recently viewed|top companies|browse|directory|all companies|quick lookup|examples|other companies)\b/i;

function extractPercentFromText(txt: string): number | null {
    const m = (txt || '').match(/\b(\d{1,2}(?:\.\d+)?)\s*%/);
    if (!m) return null;
    const n = parseFloat(m[1]);
    return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

function classifyHeadingRole(headingText: string): MacroplaneBucketRole | 'ignore' | null {
    const h = (headingText || '').replace(/\s+/g, ' ').trim();
    if (!h) return null;
    if (MACROPLANE_IGNORE_SECTION_RE.test(h)) return 'ignore';

    const hasSup = /\b(suppliers?|vendors?|upstream)\b/i.test(h);
    const hasCust = /\b(customers?|clients?|buyers?|downstream)\b/i.test(h);
    const hasPart = /\b(partners?|alliances?|ecosystem)\b/i.test(h);

    // Nagłówek zbiorczy (np. "Suppliers & Customers") nie rozstrzyga pojedynczej roli
    const matchesCount = Number(hasSup) + Number(hasCust) + Number(hasPart);
    if (matchesCount !== 1) return null;

    if (hasSup) return 'supplier';
    if (hasCust) return 'customer';
    if (hasPart) return 'partner';
    return null;
}

function parseMacroplaneHtmlDom(
    html: string,
    forcedRole: MacroplaneBucketRole | null,
    sourceUrl: string,
    centralTicker: string
): { suppliers: SplcNodeRaw[]; customers: SplcNodeRaw[]; partners: SplcNodeRaw[] } {
    const out = {
        suppliers: [] as SplcNodeRaw[],
        customers: [] as SplcNodeRaw[],
        partners: [] as SplcNodeRaw[]
    };
    const seen = new Set<string>();

    const pushNode = (
        role: MacroplaneBucketRole,
        name: string,
        ticker: string | null,
        note: string,
        evidence = ''
    ) => {
        const cleanTk = sanitizeTicker(ticker);
        const cleanName = (name || cleanTk || '').replace(/\s+/g, ' ').trim();
        if (!cleanName || cleanName.length < 2) return;
        if (cleanTk && cleanTk === centralTicker) return;
        if (/^(suppliers?|customers?|partners?|companies|overview|tools?|macroplane|sign in|log in|view all|see all)$/i.test(cleanName)) {
            return;
        }

        const key = `${role}::${(cleanTk || cleanName).toUpperCase()}`;
        if (seen.has(key)) return;
        seen.add(key);

        let cleanNote = (note || '')
            .replace(new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 260);
        if (cleanTk && cleanNote.toUpperCase() === cleanTk) cleanNote = '';

        const node: SplcNodeRaw = {
            name: cleanName,
            ticker: cleanTk,
            exposurePct: extractPercentFromText(cleanNote || evidence),
            exposureNote: cleanNote || `Listed on Macroplane as a ${role}.`,
            criticality: /\b(critical|sole|single|high|primary|major|key)\b/i.test(cleanNote) ? 'high' : 'medium',
            evidence: evidence || 'Macroplane.com',
            sourceType: 'MACROPLANE',
            filingUrl: sourceUrl
        };

        if (role === 'supplier') out.suppliers.push(node);
        else if (role === 'partner') out.partners.push(node);
        else out.customers.push(node);
    };

    const $ = cheerio.load(html);

    // Wycinamy nawigację, stopki, panele boczne i sekcje "Related / Popular"
    $('nav, header, footer, aside, script, style, noscript').remove();

    const $root = $('main').length > 0 ? $('main').first() : $('body');

    const isInsideIgnoredSection = ($el: cheerio.Cheerio<any>): boolean => {
        // Sprawdzamy nagłówki przodków i sekcji
        let curr = $el;
        for (let depth = 0; depth < 7 && curr.length; depth++) {
            const directHeading = curr.children('h1, h2, h3, h4').first().text().trim();
            if (directHeading && MACROPLANE_IGNORE_SECTION_RE.test(directHeading)) return true;

            const prevHeading = curr.prevAll('h1, h2, h3, h4').first().text().trim();
            if (prevHeading && MACROPLANE_IGNORE_SECTION_RE.test(prevHeading)) return true;

            curr = curr.parent();
        }
        return false;
    };

    const findNearestHeadingRole = ($el: cheerio.Cheerio<any>): MacroplaneBucketRole | 'ignore' | null => {
        let curr = $el;
        for (let depth = 0; depth < 7 && curr.length; depth++) {
            const directH = curr.children('h1, h2, h3, h4').first().text().trim();
            const r1 = classifyHeadingRole(directH);
            if (r1) return r1;

            const prevH = curr.prevAll('h1, h2, h3, h4').first().text().trim();
            const r2 = classifyHeadingRole(prevH);
            if (r2) return r2;

            curr = curr.parent();
        }
        return null;
    };

    // --- KROK 1: Tabele (najbardziej wiarygodna struktura na Macroplane) ---
    let parsedFromTables = 0;
    $root.find('table').each((_ti, tableEl) => {
        const $table = $(tableEl);
        if (isInsideIgnoredSection($table)) return;

        const tableHeadingRole = findNearestHeadingRole($table);
        if (tableHeadingRole === 'ignore') return;
        const tableRole = tableHeadingRole || forcedRole;

        $table.find('tbody tr').each((_ri, tr) => {
            const $tr = $(tr);
            const tds = $tr.find('td');
            if (tds.length < 2) return;

            const rowText = $tr.text().replace(/\s+/g, ' ').trim();
            let rowRole = tableRole;

            // Jeśli tabela ma kolumnę typu/relacji (np. Supplier / Customer / Partner), odczytujemy z niej rolę
            if (!rowRole) {
                if (/\bpartner\b/i.test(rowText)) rowRole = 'partner';
                else if (/\bcustomer\b/i.test(rowText)) rowRole = 'customer';
                else if (/\bsupplier\b/i.test(rowText)) rowRole = 'supplier';
            }
            if (!rowRole) return;

            const $link = $tr.find('a[href*="/companies/"]').first();
            let tk: string | null = null;
            if ($link.length) {
                const m = ($link.attr('href') || '').match(/\/companies\/([a-zA-Z0-9.-]{1,10})(?:\/|$|\?)/);
                if (m) tk = sanitizeTicker(m[1]);
            }

            const firstCell = $(tds[0]).text().replace(/\s+/g, ' ').trim();
            if (!tk) {
                const tkMatch = firstCell.match(/\(([A-Z]{1,5}(?:\.[A-Z]{1,2})?)\)/) || firstCell.match(/^([A-Z]{1,5})$/);
                if (tkMatch) tk = sanitizeTicker(tkMatch[1]);
            }

            let name = firstCell;
            if (tk) {
                name = name.replace(new RegExp(`\\(?\\b${tk}\\b\\)?`, 'g'), '').replace(/^[\s·|-]+|[\s·|-]+$/g, '').trim() || tk;
            }
            const note = tds
                .slice(1)
                .map((_j, c) => $(c).text().replace(/\s+/g, ' ').trim())
                .get()
                .filter(Boolean)
                .join(' · ');

            if (name.length >= 2) {
                pushNode(rowRole, name, tk, note, 'Macroplane.com');
                parsedFromTables++;
            }
        });
    });

    // Jeśli dedykowana podstrona (/suppliers, /customers, /partners) miała tabelę, NIE zgarniamy już luźnych linków z reszty strony!
    if (forcedRole && parsedFromTables > 0) {
        return out;
    }

    // --- KROK 2: Karty / elementy list w jawnych sekcjach (dla stron bez <table>) ---
    $root.find('a[href*="/companies/"]').each((_i, aEl) => {
        const $a = $(aEl);
        const href = $a.attr('href') || '';

        // Pomijamy linki prowadzące bezpośrednio do zakładek tej samej spółki (/companies/mcd/suppliers itd.)
        const m = href.match(/\/companies\/([a-zA-Z0-9.-]{1,10})(?:\/([^/?#]+))?/);
        if (!m) return;
        const linkedTk = sanitizeTicker(m[1]);
        if (!linkedTk || linkedTk === centralTicker) return;
        // Jeśli link prowadzi do konkretnej podstrony innej spółki (np. /companies/aapl/suppliers), to link nawigacyjny/SEO — pomijamy
        if (m[2] && /^(suppliers|customers|partners|financials|news)$/i.test(m[2])) return;

        if (isInsideIgnoredSection($a)) return;

        // Szukamy bezpośredniego kontenera karty (bez szerokiego "div", żeby nie wciągać całej strony)
        const $card = $a.closest('tr, li, article');
        const $scope = $card.length > 0 ? $card : $a.parent();

        const headingRole = findNearestHeadingRole($scope);
        if (headingRole === 'ignore') return;

        const role = headingRole || forcedRole;
        if (!role) return;

        const cardText = $scope.text().replace(/\s+/g, ' ').trim();
        // Odrzucamy gołe chmury tagów / listy samych tickerów bez żadnego opisu ani kontekstu relacji
        if (!forcedRole && cardText.length < linkedTk.length + 12) return;

        let name = $a.find('h3, h4, strong, span').first().text().replace(/\s+/g, ' ').trim()
            || $a.text().replace(/\s+/g, ' ').trim();
        name = name.replace(new RegExp(`\\(?\\b${linkedTk}\\b\\)?`, 'g'), '').replace(/^[\s·|-]+|[\s·|-]+$/g, '').trim() || linkedTk;

        pushNode(role, name, linkedTk, cardText, 'Macroplane.com');
    });

    return out;
}

async function fetchMacroplaneUrlHtml(url: string): Promise<string | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const resp = await fetch(url, { headers: MACROPLANE_HEADERS, signal: controller.signal });
        if (!resp.ok) {
            console.warn(`[SPLC Macroplane] HTTP ${resp.status} for ${url}`);
            return null;
        }
        return await resp.text();
    } catch (err: any) {
        console.warn(`[SPLC Macroplane] fetch error for ${url}:`, err?.message || err);
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function parseMacroplanePartnersFromLookupHtml(
    html: string,
    sourceUrl: string,
    centralTicker: string,
    afterTabClick = false
): SplcNodeRaw[] {
    const out: SplcNodeRaw[] = [];
    const seen = new Set<string>();

    const pushPartner = (name: string, ticker: string | null, note: string) => {
        const cleanTk = sanitizeTicker(ticker);
        const cleanName = (name || cleanTk || '').replace(/\s+/g, ' ').trim();
        if (!cleanName || cleanName.length < 2) return;
        if (cleanTk && cleanTk === centralTicker) return;
        if (/^(suppliers?|customers?|partners?|companies|overview|tools?|macroplane|sign in|log in|view all|see all|try|popular|examples?)$/i.test(cleanName)) {
            return;
        }

        const key = (cleanTk || cleanName).toUpperCase();
        if (seen.has(key)) return;
        seen.add(key);

        let cleanNote = (note || '')
            .replace(new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i'), '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 260);
        if (cleanTk && cleanNote.toUpperCase() === cleanTk) cleanNote = '';

        out.push({
            name: cleanName,
            ticker: cleanTk,
            exposurePct: extractPercentFromText(cleanNote),
            exposureNote: cleanNote || 'Listed on Macroplane as a partner.',
            criticality: /\b(critical|strategic|primary|major|key)\b/i.test(cleanNote) ? 'high' : 'medium',
            evidence: 'Macroplane.com',
            sourceType: 'MACROPLANE',
            filingUrl: sourceUrl
        });
    };

    const $ = cheerio.load(html);
    $('nav, header, footer, aside, script, style, noscript').remove();
    const $root = $('main').length > 0 ? $('main').first() : $('body');

    const isIgnored = ($el: cheerio.Cheerio<any>): boolean => {
        let curr = $el;
        for (let d = 0; d < 7 && curr.length; d++) {
            const h1 = curr.children('h1, h2, h3, h4').first().text().trim();
            if (h1 && MACROPLANE_IGNORE_SECTION_RE.test(h1)) return true;
            const h2 = curr.prevAll('h1, h2, h3, h4').first().text().trim();
            if (h2 && MACROPLANE_IGNORE_SECTION_RE.test(h2)) return true;
            curr = curr.parent();
        }
        return false;
    };

    const nearestRole = ($el: cheerio.Cheerio<any>): MacroplaneBucketRole | 'ignore' | null => {
        let curr = $el;
        for (let d = 0; d < 7 && curr.length; d++) {
            const r1 = classifyHeadingRole(curr.children('h1, h2, h3, h4').first().text().trim());
            if (r1) return r1;
            const r2 = classifyHeadingRole(curr.prevAll('h1, h2, h3, h4').first().text().trim());
            if (r2) return r2;
            curr = curr.parent();
        }
        return null;
    };

    // 1. Tabele (wiersze pod nagłówkiem Partners, po kliknięciu zakładki Partners lub z etykietą Partner w wierszu)
    $root.find('table').each((_ti, tableEl) => {
        const $table = $(tableEl);
        if (isIgnored($table)) return;
        const hRole = nearestRole($table);
        if (hRole === 'ignore' || hRole === 'supplier' || hRole === 'customer') return;

        $table.find('tbody tr').each((_ri, tr) => {
            const $tr = $(tr);
            const tds = $tr.find('td');
            if (tds.length < 2) return;

            const rowText = $tr.text().replace(/\s+/g, ' ').trim();
            const isPartnerRow = hRole === 'partner' || afterTabClick || /\bpartner\b/i.test(rowText);
            if (!isPartnerRow) return;

            const $link = $tr.find('a[href*="/companies/"]').first();
            let tk: string | null = null;
            if ($link.length) {
                const m = ($link.attr('href') || '').match(/\/companies\/([a-zA-Z0-9.-]{1,10})(?:\/|$|\?)/);
                if (m) tk = sanitizeTicker(m[1]);
            }

            const firstCell = $(tds[0]).text().replace(/\s+/g, ' ').trim();
            if (!tk) {
                const tkMatch = firstCell.match(/\(([A-Z]{1,5}(?:\.[A-Z]{1,2})?)\)/) || firstCell.match(/^([A-Z]{1,5})$/);
                if (tkMatch) tk = sanitizeTicker(tkMatch[1]);
            }

            let name = firstCell;
            if (tk) {
                name = name.replace(new RegExp(`\\(?\\b${tk}\\b\\)?`, 'g'), '').replace(/^[\s·|-]+|[\s·|-]+$/g, '').trim() || tk;
            }
            const note = tds.slice(1).map((_j, c) => $(c).text().replace(/\s+/g, ' ').trim()).get().filter(Boolean).join(' · ');
            pushPartner(name, tk, note);
        });
    });

    if (out.length > 0) return out;

    // 2. Karty / elementy list w sekcji Partners (lub aktywnym panelu po kliknięciu zakładki Partners)
    $root.find('a[href*="/companies/"]').each((_i, aEl) => {
        const $a = $(aEl);
        const href = $a.attr('href') || '';
        const m = href.match(/\/companies\/([a-zA-Z0-9.-]{1,10})(?:\/([^/?#]+))?/);
        if (!m) return;

        const linkedTk = sanitizeTicker(m[1]);
        if (!linkedTk || linkedTk === centralTicker) return;
        if (m[2] && /^(suppliers|customers|partners|financials|news)$/i.test(m[2])) return;
        if (isIgnored($a)) return;

        const $card = $a.closest('tr, li, article, [class*="card"], [class*="row"]');
        const $scope = $card.length > 0 ? $card : $a.parent();

        const hRole = nearestRole($scope);
        if (hRole === 'ignore' || hRole === 'supplier' || hRole === 'customer') return;

        const cardText = $scope.text().replace(/\s+/g, ' ').trim();
        const isPartnerCard = hRole === 'partner' || (afterTabClick && cardText.length >= linkedTk.length + 10) || /\bpartner\b/i.test(cardText);
        if (!isPartnerCard) return;

        // Odrzucamy gołe przyciski szybkiego wyboru bez opisu
        if (cardText.length < linkedTk.length + 10) return;

        let name = $a.find('h3, h4, strong, span').first().text().replace(/\s+/g, ' ').trim()
            || $a.text().replace(/\s+/g, ' ').trim();
        name = name.replace(new RegExp(`\\(?\\b${linkedTk}\\b\\)?`, 'g'), '').replace(/^[\s·|-]+|[\s·|-]+$/g, '').trim() || linkedTk;

        pushPartner(name, linkedTk, cardText);
    });

    return out;
}

function hasShowMorePartnersButton(html: string): boolean {
    const $ = cheerio.load(html);
    let found = false;
    $('button, [role="button"]').each((_i, el) => {
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (/(show|load|view)\s+.*(more|all)/i.test(txt) && !/\b(suppliers?|customers?)\b/i.test(txt)) {
            found = true;
            return false;
        }
    });
    return found;
}

async function scrapeMacroplanePartnersViaHiddenWindow(cleanTicker: string): Promise<SplcNodeRaw[]> {
    const lookupUrl = `${MACROPLANE_BASE}/tools/supplier-lookup?ticker=${encodeURIComponent(cleanTicker)}`;
    let hiddenWin: BrowserWindow | null = null;

    try {
        hiddenWin = new BrowserWindow({
            show: false,
            width: 1440,
            height: 2200,
            webPreferences: {
                partition: 'macroplane-scraper',
                offscreen: true,
                contextIsolation: true,
                nodeIntegration: false
            }
        });
        hiddenWin.webContents.setAudioMuted(true);
        hiddenWin.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
            if (['image', 'media', 'font'].includes(details.resourceType)) return callback({ cancel: true });
            callback({ cancel: false });
        });

        await hiddenWin.loadURL(lookupUrl, { userAgent: MACROPLANE_HEADERS['User-Agent'] });

        const res: { html: string; clickedPartnersTab: boolean; zeroPartners: boolean; expandedClicks: number } | null =
            await hiddenWin.webContents.executeJavaScript(`
                (async () => {
                    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                    const findPartnersTab = () => {
                        const els = Array.from(document.querySelectorAll('main button, main [role="tab"], button, [role="tab"]'));
                        return els.find(el => /^partners?(\\s*\\(?\\d+\\)?)?$/i.test((el.textContent || '').replace(/\\s+/g, ' ').trim()));
                    };

                    for (let i = 0; i < 12; i++) {
                        if (findPartnersTab() || document.querySelectorAll('main table tbody tr').length > 0) break;
                        await sleep(300);
                    }

                    const pTab = findPartnersTab();
                    if (pTab) {
                        const lbl = (pTab.textContent || '').trim();
                        if (/\\b0\\b/.test(lbl)) {
                            return { html: '', clickedPartnersTab: true, zeroPartners: true, expandedClicks: 0 };
                        }
                        pTab.click();
                        await sleep(450);
                    }

                    const findShowMorePartnersBtn = (clickedTab) => {
                        const btns = Array.from(document.querySelectorAll('main button, button, [role="button"]'));
                        return btns.find(el => {
                            const style = window.getComputedStyle(el);
                            if (style.display === 'none' || style.visibility === 'hidden' || el.disabled) return false;
                            const txt = (el.textContent || '').replace(/\\s+/g, ' ').trim();
                            if (!/(show|load|view)\\s+.*(more|all)/i.test(txt)) return false;
                            if (/\\b(suppliers?|customers?)\\b/i.test(txt)) return false;
                            if (clickedTab || /\\bpartners?\\b/i.test(txt)) return true;

                            let curr = el.parentElement;
                            for (let d = 0; d < 6 && curr; d++) {
                                const h = curr.querySelector('h1, h2, h3, h4');
                                if (h && /\\bpartners?\\b/i.test(h.textContent || '')) return true;
                                curr = curr.parentElement;
                            }
                            return false;
                        });
                    };

                    let expandedClicks = 0;
                    for (let k = 0; k < 10; k++) {
                        const moreBtn = findShowMorePartnersBtn(Boolean(pTab));
                        if (!moreBtn) break;
                        moreBtn.click();
                        expandedClicks++;
                        await sleep(400);
                    }

                    return {
                        html: document.documentElement.outerHTML,
                        clickedPartnersTab: Boolean(pTab),
                        zeroPartners: false,
                        expandedClicks
                    };
                })();
            `).catch(() => null);

        if (!res || res.zeroPartners || !res.html) return [];
        if (res.expandedClicks > 0) {
            console.log(`[SPLC Macroplane] ${cleanTicker} clicked "Show more partners" x${res.expandedClicks}`);
        }
        return parseMacroplanePartnersFromLookupHtml(res.html, lookupUrl, cleanTicker, res.clickedPartnersTab);
    } catch (err: any) {
        console.warn(`[SPLC Macroplane] hiddenWin partners failed for ${cleanTicker}:`, err?.message || err);
        return [];
    } finally {
        if (hiddenWin && !hiddenWin.isDestroyed()) {
            hiddenWin.destroy();
        }
    }
}

async function fetchMacroplaneSupplyChain(cleanTicker: string): Promise<{
    suppliers: SplcNodeRaw[];
    customers: SplcNodeRaw[];
    partners: SplcNodeRaw[];
    sourceUrl: string;
}> {
    const tkLower = cleanTicker.toLowerCase();
    const urls = {
        suppliers: `${MACROPLANE_BASE}/companies/${tkLower}/suppliers`,
        customers: `${MACROPLANE_BASE}/companies/${tkLower}/customers`,
        lookup: `${MACROPLANE_BASE}/tools/supplier-lookup?ticker=${encodeURIComponent(cleanTicker)}`
    };

    const [supHtml, custHtml, lookupHtml] = await Promise.all([
        fetchMacroplaneUrlHtml(urls.suppliers),
        fetchMacroplaneUrlHtml(urls.customers),
        fetchMacroplaneUrlHtml(urls.lookup)
    ]);

    const merged = {
        suppliers: [] as SplcNodeRaw[],
        customers: [] as SplcNodeRaw[],
        partners: [] as SplcNodeRaw[]
    };

    const mergeUnique = (target: SplcNodeRaw[], items: SplcNodeRaw[]) => {
        const seen = new Set(target.map(x => (x.ticker || x.name).toUpperCase()));
        for (const it of items) {
            const k = (it.ticker || it.name).toUpperCase();
            if (!seen.has(k)) {
                seen.add(k);
                target.push(it);
            }
        }
    };

    if (supHtml) {
        const p = parseMacroplaneHtmlDom(supHtml, 'supplier', urls.suppliers, cleanTicker);
        console.log(`[SPLC Macroplane] ${cleanTicker} /suppliers -> ${p.suppliers.length}`);
        mergeUnique(merged.suppliers, p.suppliers);
    }
    if (custHtml) {
        const p = parseMacroplaneHtmlDom(custHtml, 'customer', urls.customers, cleanTicker);
        console.log(`[SPLC Macroplane] ${cleanTicker} /customers -> ${p.customers.length}`);
        mergeUnique(merged.customers, p.customers);
    }
    if (lookupHtml) {
        const fastPartners = parseMacroplanePartnersFromLookupHtml(lookupHtml, urls.lookup, cleanTicker, false);
        console.log(`[SPLC Macroplane] ${cleanTicker} /lookup (SSR) partners -> ${fastPartners.length}`);
        mergeUnique(merged.partners, fastPartners);
    }

    // Jeśli brak partnerów w SSR LUB na stronie jest przycisk "Show more partners", otwieramy ukryte okno i rozwijamy pełną listę
    const needsExpandPartners =
        merged.partners.length === 0 ||
        Boolean(lookupHtml && hasShowMorePartnersButton(lookupHtml));

    if (needsExpandPartners) {
        const jsPartners = await scrapeMacroplanePartnersViaHiddenWindow(cleanTicker);
        console.log(`[SPLC Macroplane] ${cleanTicker} /lookup (JS) partners -> ${jsPartners.length}`);
        mergeUnique(merged.partners, jsPartners);
    }

    console.log(
        `[SPLC Macroplane] ${cleanTicker} FINAL: suppliers=${merged.suppliers.length}, customers=${merged.customers.length}, partners=${merged.partners.length}`
    );

    return { ...merged, sourceUrl: urls.lookup };
}





ipcMain.handle('get-supply-chain', async (_event, params: { ticker: string; llmConfig?: SplcLlmConfig; forceRefresh?: boolean }) => {
    loadSplcDiskCacheOnce();

    const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
    if (!cleanTicker) return null;

    const llmConfig: SplcLlmConfig = {
        provider: params?.llmConfig?.provider || 'macroplane',
        autoFallback: params?.llmConfig?.autoFallback ?? false,
        fallbackEngine: params?.llmConfig?.fallbackEngine || 'none'
    };

    const cacheKey = `${cleanTicker}_${llmConfig.provider}_${llmConfig.autoFallback ? llmConfig.fallbackEngine : 'no_fb'}`;
    const cached = splcCache.get(cacheKey);
    if (!params?.forceRefresh && cached && Date.now() - cached.ts < SPLC_CACHE_TTL) {
        return cached.data;
    }

    let companyName = cleanTicker;
    let secAvailable = false;
    let filingMeta: { form: string; filingDate: string; directUrl: string } | null = null;
    let reverseHitsCount = 0;
    let llmProviderUsed: string = llmConfig.provider;
    let llmError: string | null = null;
    let summary = '';
    let unnamedConcentrations: any[] = [];
    let suppliers: SplcNodeRaw[] = [];
    let customers: SplcNodeRaw[] = [];
    let partners: SplcNodeRaw[] = [];

    if (llmConfig.provider === 'macroplane') {
        const mp = await fetchMacroplaneSupplyChain(cleanTicker);
        const totalMp = mp.suppliers.length + mp.customers.length + mp.partners.length;

        if (totalMp > 0) {
            // Tryb czysty Macroplane — ZERO mieszania z fallbackiem (SEC / Web / Llama)
            suppliers = mp.suppliers;
            customers = mp.customers;
            partners = mp.partners;
            llmProviderUsed = 'macroplane';
            filingMeta = {
                form: 'Macroplane',
                filingDate: new Date().toISOString().slice(0, 10),
                directUrl: mp.sourceUrl
            };
            summary = `Macroplane.com: znaleziono ${suppliers.length} dostawców, ${customers.length} klientów oraz ${partners.length} partnerów dla ${cleanTicker}.`;
        } else if (llmConfig.autoFallback) {
            // Macroplane nie ma tej spółki -> uruchamiamy wybrany fallback z fallbackScraper.ts
            const fbMode = llmConfig.fallbackEngine === 'local_llama' ? 'local_llama' : 'none';
            const fb = await runSupplyChainFallback(cleanTicker, fbMode, { yahooFinance, resolveSecCik });
            companyName = fb.companyName;
            secAvailable = fb.secAvailable;
            filingMeta = fb.filing;
            reverseHitsCount = fb.reverseHitsCount;
            llmProviderUsed = `${fb.llmProviderUsed} (fallback)`;
            llmError = fb.llmError;
            summary = fb.summary;
            unnamedConcentrations = fb.unnamedConcentrations;
            suppliers = fb.suppliers;
            customers = fb.customers;
            partners = fb.partners;
        } else {
            llmProviderUsed = 'macroplane';
            filingMeta = {
                form: 'Macroplane',
                filingDate: new Date().toISOString().slice(0, 10),
                directUrl: mp.sourceUrl
            };
            summary = `Brak danych dla ${cleanTicker} na Macroplane.com. Możesz użyć przycisku fallbacku lub przełączyć źródło w ustawieniach.`;
        }
    } else {
        // Jawny tryb fallbackowy: 'none' (surowy TS) lub 'local_llama' (Llama + surowe dane)
        const fbMode = llmConfig.provider === 'local_llama' ? 'local_llama' : 'none';
        const fb = await runSupplyChainFallback(cleanTicker, fbMode, { yahooFinance, resolveSecCik });
        companyName = fb.companyName;
        secAvailable = fb.secAvailable;
        filingMeta = fb.filing;
        reverseHitsCount = fb.reverseHitsCount;
        llmProviderUsed = fb.llmProviderUsed;
        llmError = fb.llmError;
        summary = fb.summary;
        unnamedConcentrations = fb.unnamedConcentrations;
        suppliers = fb.suppliers;
        customers = fb.customers;
        partners = fb.partners;
    }

    const peersRecs = await yahooFinance.recommendationsBySymbol(cleanTicker).catch(() => null);
    const peerTickers: string[] = (peersRecs?.recommendedSymbols || [])
        .slice(0, 6)
        .map((r: any) => String(r.symbol).toUpperCase());

    const allTickers = [
        cleanTicker,
        ...(suppliers.map(s => s.ticker).filter(Boolean) as string[]),
        ...(customers.map(c => c.ticker).filter(Boolean) as string[]),
        ...(partners.map(p => p.ticker).filter(Boolean) as string[]),
        ...peerTickers
    ];
    const marketMap = await fetchBatchMarketMetrics(yahooFinance, allTickers);

    if (companyName === cleanTicker && marketMap[cleanTicker]?.name) {
        companyName = marketMap[cleanTicker].name;
    }

    const enrich = (list: SplcNodeRaw[]) =>
        list.map(node => {
            const m = node.ticker ? marketMap[node.ticker] : null;
            return {
                ...node,
                filingUrl: node.filingUrl || filingMeta?.directUrl || null,
                price: m?.price ?? null,
                changePercent: m?.changePercent ?? null,
                marketCap: m?.marketCap ?? null,
                pe: m?.pe ?? null,
                currency: m?.currency ?? 'USD'
            };
        });

    const payload = {
        ticker: cleanTicker,
        companyName,
        secAvailable,
        filing: filingMeta,
        reverseHitsCount,
        llmProviderUsed,
        llmError,
        summary,
        unnamedConcentrations,
        suppliers: enrich(suppliers),
        customers: enrich(customers),
        partners: enrich(partners),
        peers: peerTickers.map(tk => marketMap[tk] || { ticker: tk, name: tk, price: null, changePercent: null, marketCap: null, pe: null })
    };

    const hasResults = payload.suppliers.length > 0 || payload.customers.length > 0 || payload.partners.length > 0;
    if (!llmError && hasResults) {
        splcCache.set(cacheKey, { ts: Date.now(), data: payload });
        persistSplcDiskCache();
    }
    return payload;
});

ipcMain.handle('get-supply-chain-quotes', async (_event, tickers: string[]) => {
    return fetchBatchMarketMetrics(yahooFinance, Array.isArray(tickers) ? tickers : []);
});

// ==========================================
// --- NEWS MODULE (COMPANY CN + TOP NEWS) ---
// ==========================================

interface TerminalNewsItem {
    id: string;
    title: string;
    link: string;
    publisher: string;
    sourceCode: string;   // np. YH, GN, SA, FV, CNBC, MW
    provider: 'Yahoo' | 'Google News' | 'Seeking Alpha' | 'Nasdaq' | 'Bing' | 'CNBC' | 'MarketWatch';
    publishedIso: string;
    publishedTs: number;
    section?: 'top' | 'featured' | 'opinion';
    categories?: string[];
    description?: string;

}

const NEWS_CACHE_TTL = 10 * 60 * 1000; // 10 min
const companyNewsFullCache = new Map<string, { ts: number; data: TerminalNewsItem[] }>();
let topNewsCache: { ts: number; data: TerminalNewsItem[] } | null = null;

const NEWS_FETCH_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'application/rss+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
};

function decodeNewsEntities(str: string): string {
    return (str || '')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
}

function normalizeNewsTitleKey(title: string): string {
    return title
        .toLowerCase()
        .replace(/[^a-z0-9ąćęłńóśźż]/g, '')
        .slice(0, 48);
}

function classifyNewsCategories(title: string): string[] {
    const t = title.toLowerCase();
    const cats: string[] = [];
    if (/\b(m&a|merger|acquir|acquisition|buyout|takeover|ipo|deal|stake|bid|spinoff)\b/i.test(t)) cats.push('Deals');
    if (/\b(esg|climate|carbon|emission|renewable|green|solar|ev|sustainability|wind|net zero)\b/i.test(t)) cats.push('ESG');
    if (/\b(bank|credit|bond|yield|treasury|hedge fund|private equity|wall street|goldman|jpmorgan|morgan stanley|blackrock|earnings|dividend|buyback)\b/i.test(t)) cats.push('Finance');
    if (/\b(fed|fomc|powell|cpi|inflation|gdp|tariff|recession|jobs|payroll|unemployment|central bank|ecb|boe|china|russia|senate|white house|trump|economy|rates)\b/i.test(t)) cats.push('Eco & Gov');
    if (/\b(ai|artificial intelligence|nvidia|apple|microsoft|google|alphabet|meta|amazon|chip|semiconductor|cloud|software|cyber|openai|tesla|tech)\b/i.test(t)) cats.push('Tech');
    return cats;
}

function makePublisherCode(publisher: string, fallback: string): string {
    const p = (publisher || '').toLowerCase();
    if (p.includes('bloomberg')) return 'BN';
    if (p.includes('reuters')) return 'RTRS';
    if (p.includes('wall street journal') || p.includes('wsj')) return 'WSJ';
    if (p.includes('financial times')) return 'FT';
    if (p.includes('cnbc')) return 'CNBC';
    if (p.includes('marketwatch')) return 'MW';
    if (p.includes('barron')) return 'BARR';
    if (p.includes('seeking alpha')) return 'SA';
    if (p.includes('motley fool')) return 'FOOL';
    if (p.includes('zacks')) return 'ZCKS';
    if (p.includes('yahoo')) return 'YH';
    if (p.includes('investing.com')) return 'INV';
    if (p.includes('benzinga')) return 'BZ';
    if (p.includes('forbes')) return 'FRBS';
    if (p.includes('tipranks')) return 'TIPR';
    return fallback;
}

async function fetchRssFeed(
    url: string,
    provider: TerminalNewsItem['provider'],
    defaultCode: string,
    section?: TerminalNewsItem['section'],
    maxItems = 35,
): Promise<TerminalNewsItem[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);

    try {
        const resp = await fetch(url, { headers: NEWS_FETCH_HEADERS, signal: controller.signal });
        if (!resp.ok) return [];
        const xml = await resp.text();
        const $ = cheerio.load(xml, { xmlMode: true });
        const items: TerminalNewsItem[] = [];

        $('item').each((idx, el) => {
            if (items.length >= maxItems) return false;
            const $el = $(el);
            let title = decodeNewsEntities($el.find('title').first().text());
            const link = decodeNewsEntities($el.find('link').first().text());
            const pubDateRaw = decodeNewsEntities($el.find('pubDate').first().text());
            let publisher = decodeNewsEntities($el.find('source').first().text());

            if (!title || !link) return;

            // Google News dokleja wydawcę po ostatnim " - "
            if (provider === 'Google News') {
                const dashIdx = title.lastIndexOf(' - ');
                if (dashIdx > 20) {
                    if (!publisher) publisher = title.slice(dashIdx + 3).trim();
                    title = title.slice(0, dashIdx).trim();
                }
            }

            if (!publisher) publisher = provider;
            const dt = pubDateRaw ? new Date(pubDateRaw) : new Date();
            const ts = isNaN(dt.getTime()) ? Date.now() - idx * 60000 : dt.getTime();

            items.push({
                id: `${defaultCode}_${ts}_${idx}`,
                title,
                link,
                publisher,
                sourceCode: makePublisherCode(publisher, defaultCode),
                provider,
                publishedIso: new Date(ts).toISOString(),
                publishedTs: ts,
                section,
                categories: classifyNewsCategories(title),
                description: decodeNewsEntities($el.find('description').first().text()).slice(0, 600),

            });
        });

        return items;
    } catch {
        return [];
    } finally {
        clearTimeout(timer);
    }
}


function dedupeAndSortNews(lists: TerminalNewsItem[][]): TerminalNewsItem[] {
    const merged: TerminalNewsItem[] = [];
    const seen = new Set<string>();

    for (const list of lists) {
        for (const item of list) {
            const key = normalizeNewsTitleKey(item.title);
            if (!key || seen.has(key)) continue;
            seen.add(key);
            merged.push(item);
        }
    }

    return merged.sort((a, b) => b.publishedTs - a.publishedTs);
}

// 1. COMPANY NEWS (CN) — Yahoo + Google News + Seeking Alpha + Finviz
function isRelevantToCompany(title: string, ticker: string, companyName: string): boolean {
    const t = title.toLowerCase();
    const cleanTk = ticker.replace(/\.[A-Z]+$/i, '').toLowerCase();
    const cleanName = companyName
        .replace(/,?\s*(Inc\.?|Corp\.?|Corporation|Ltd\.?|PLC|S\.A\.|NV|AG|Holdings?|Group|Company|Co\.?)$/gi, '')
        .trim()
        .toLowerCase();

    // Nazwa spółki (lub jej pierwszy wyraz, jeśli ma min. 4 znaki, np. "Alphabet", "Microsoft", "Nvidia")
    const firstWord = cleanName.split(/\s+/)[0] || '';
    if (cleanName.length >= 3 && t.includes(cleanName)) return true;
    if (firstWord.length >= 4 && new RegExp(`\\b${firstWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(t)) {
        return true;
    }

    // Ticker jako osobne słowo (dla bardzo krótkich 1-2 znakowych tickerów jak V, C, F wymagamy nawiasu lub $V)
    if (cleanTk.length >= 3) {
        return new RegExp(`\\b${cleanTk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(title);
    }
    return new RegExp(`(\\$${cleanTk}\\b|\\(${cleanTk}\\)|:${cleanTk}\\b)`, 'i').test(title);
}

ipcMain.handle('get-company-news-full', async (_event, params: { ticker: string; companyName?: string; forceRefresh?: boolean }) => {
    const tk = String(params?.ticker || '').trim().toUpperCase();
    if (!tk) return [];

    const cached = companyNewsFullCache.get(tk);
    if (!params?.forceRefresh && cached && Date.now() - cached.ts < NEWS_CACHE_TTL) {
        return cached.data;
    }

    const isPolish = tk.endsWith('.WA');
    const cleanBaseName = String(params?.companyName || tk)
        .replace(/,?\s*(Inc\.?|Corp\.?|Corporation|Ltd\.?|PLC|S\.A\.|NV|AG)$/i, '')
        .trim();

    // Zaostrzone zapytanie Google News (intitle wymusza, żeby artykuł był faktycznie o spółce)
    const gQuery = isPolish
        ? `intitle:"${cleanBaseName}" when:30d`
        : `(intitle:"${cleanBaseName}" OR intitle:${tk}) stock when:30d`;

    const gUrl = isPolish
        ? `https://news.google.com/rss/search?q=${encodeURIComponent(gQuery)}&hl=pl&gl=PL&ceid=PL:pl`
        : `https://news.google.com/rss/search?q=${encodeURIComponent(gQuery)}&hl=en-US&gl=US&ceid=US:en`;

    const bingQuery = isPolish ? `"${cleanBaseName}" akcje` : `"${cleanBaseName}" ${tk} stock`;
    const bingUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(bingQuery)}&format=rss`;

    const yahooUrl = `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(tk)}&region=US&lang=en-US`;
    const saUrl = !tk.includes('.') ? `https://seekingalpha.com/api/sa/combined/${encodeURIComponent(tk)}.xml` : '';
    const nasdaqUrl = !tk.includes('.') ? `https://www.nasdaq.com/feed/rssoutbound?symbol=${encodeURIComponent(tk)}` : '';

    const [yahooItems, googleItems, bingItems, saItems, nasdaqItems] = await Promise.all([
        fetchRssFeed(yahooUrl, 'Yahoo', 'YH', undefined, 30),
        fetchRssFeed(gUrl, 'Google News', 'GN', undefined, 35),
        fetchRssFeed(bingUrl, 'Bing', 'BING', undefined, 30),
        saUrl ? fetchRssFeed(saUrl, 'Seeking Alpha', 'SA', undefined, 25) : Promise.resolve([]),
        nasdaqUrl ? fetchRssFeed(nasdaqUrl, 'Nasdaq', 'NSDQ', undefined, 25) : Promise.resolve([])
    ]);

    // Filtr trafności dla wszystkich źródeł (odsiewa newsy sektorowe/poboczne)
    const filterRel = (arr: TerminalNewsItem[]) =>
        arr.filter(item => isRelevantToCompany(item.title, tk, cleanBaseName));

    const merged = dedupeAndSortNews([
        filterRel(yahooItems),
        filterRel(nasdaqItems),
        filterRel(googleItems),
        filterRel(bingItems),
        filterRel(saItems)
    ]);

    companyNewsFullCache.set(tk, { ts: Date.now(), data: merged });
    return merged;
});


// 2. TOP NEWS (TOP) — Ogólne newsy rynkowe w 3 sekcjach jak Bloomberg TOP
ipcMain.handle('get-top-news', async (_event, forceRefresh = false) => {
    if (!forceRefresh && topNewsCache && Date.now() - topNewsCache.ts < NEWS_CACHE_TTL) {
        return topNewsCache.data;
    }

    const [
        cnbcTop,
        mwTop,
        gBusiness,
        cnbcMarkets,
        cnbcEcon,
        cnbcTech,
        saAnalysis,
        saCurrents
    ] = await Promise.all([
        // Sekcja 1: Top Stories
        fetchRssFeed('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114', 'CNBC', 'CNBC', 'top', 15),
        fetchRssFeed('https://feeds.content.dowjones.io/public/rss/mw_topstories', 'MarketWatch', 'MW', 'top', 15),
        fetchRssFeed('https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-US&gl=US&ceid=US:en', 'Google News', 'GN', 'top', 20),

        // Sekcja 2: Featured Stories (Markets / Economy / Tech)
        fetchRssFeed('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'CNBC', 'CNBC', 'featured', 18),
        fetchRssFeed('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664', 'CNBC', 'CNBC', 'featured', 15),
        fetchRssFeed('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910', 'CNBC', 'CNBC', 'featured', 12),

        // Sekcja 3: Opinion, Research & Analysis
        fetchRssFeed('https://seekingalpha.com/feed.xml', 'Seeking Alpha', 'SA', 'opinion', 18),
        fetchRssFeed('https://seekingalpha.com/market_currents.xml', 'Seeking Alpha', 'SA', 'opinion', 18)
    ]);

    const merged = dedupeAndSortNews([
        cnbcTop,
        mwTop,
        gBusiness,
        cnbcMarkets,
        cnbcEcon,
        cnbcTech,
        saAnalysis,
        saCurrents
    ]);

    topNewsCache = { ts: Date.now(), data: merged };
    return merged;
});

// ==========================================
// --- READER MODE: PODGLĄD ARTYKUŁU ---
// ==========================================

interface ArticlePreviewResult {
    ok: boolean;
    finalUrl: string;
    title: string;
    byline: string;
    image: string | null;
    paragraphs: string[];
    blockedReason?: string;
}

const ARTICLE_CACHE_TTL = 30 * 60 * 1000; // 30 min
const articlePreviewCache = new Map<string, { ts: number; data: ArticlePreviewResult }>();

const BOILERPLATE_RE =
    /^(advertisement|subscribe|sign up|log in|sign in|read more|related:|copyright|all rights reserved|terms of service|privacy policy|cookie|follow us|share this|comments|already a subscriber|get the latest)/i;

function extractArticleFromHtml(html: string, url: string): ArticlePreviewResult {
    const $ = cheerio.load(html);

    const title =
        $('meta[property="og:title"]').attr('content')?.trim() ||
        $('h1').first().text().replace(/\s+/g, ' ').trim() ||
        $('title').first().text().replace(/\s+/g, ' ').trim() ||
        '';

    const byline =
        $('meta[name="author"]').attr('content')?.trim() ||
        $('[rel="author"], .author, .byline, [class*="byline"], [class*="author-name"]')
            .first()
            .text()
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120) ||
        '';

    const rawImg = $('meta[property="og:image"]').attr('content')?.trim() || null;
    const image = rawImg && /^https?:\/\//i.test(rawImg) ? rawImg : null;

    // Usuwamy szum przed ekstrakcją akapitów
    $(
        'script, style, noscript, iframe, svg, form, nav, header, footer, aside, button, ' +
        '[class*="cookie"], [class*="consent"], [class*="newsletter"], [class*="promo"], ' +
        '[class*="related"], [class*="recommend"], [class*="sidebar"], [class*="ad-"], [id*="ad-"]'
    ).remove();

    // Szukamy głównego kontenera treści artykułu
    const bodySelectors = [
        '.caas-body',                     // Yahoo Finance
        '.ArticleBody-articleBody',       // CNBC
        '.article__body',                 // MarketWatch
        '[data-test-id="content-container"]', // Seeking Alpha
        '[itemprop="articleBody"]',
        'article',
        'main'
    ];

    let $scope: cheerio.Cheerio<any> = $('body');
    for (const sel of bodySelectors) {
        const found = $(sel).first();
        if (found.length && found.find('p').length >= 2) {
            $scope = found;
            break;
        }
    }

    const paragraphs: string[] = [];
    const seen = new Set<string>();

    $scope.find('p, h2, h3').each((_i, el) => {
        const tag = (el as any).tagName?.toLowerCase() || 'p';
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (!txt) return;

        if (tag === 'p' && txt.length < 35) return;
        if ((tag === 'h2' || tag === 'h3') && (txt.length < 8 || txt.length > 140)) return;
        if (BOILERPLATE_RE.test(txt)) return;

        const key = txt.toLowerCase().slice(0, 60);
        if (seen.has(key)) return;
        seen.add(key);

        paragraphs.push(tag === 'p' ? txt : `## ${txt}`);
    });

    const totalChars = paragraphs.join(' ').length;
    const isConsentOrPaywall =
        /consent\.yahoo\.com|guce\.yahoo/i.test(url) ||
        /enable javascript|subscribe to read|create a free account to continue/i.test(paragraphs.slice(0, 3).join(' '));

    return {
        ok: !isConsentOrPaywall && paragraphs.length >= 2 && totalChars >= 280,
        finalUrl: url,
        title,
        byline,
        image,
        paragraphs: paragraphs.slice(0, 60)
    };
}

async function scrapeArticleViaHiddenWindow(url: string): Promise<ArticlePreviewResult | null> {
    let hiddenWin: BrowserWindow | undefined;

    try {
        const win = new BrowserWindow({
            show: false,
            width: 1280,
            height: 1600,
            webPreferences: {
                partition: 'news-reader-scraper',
                offscreen: true,
                contextIsolation: true,
                nodeIntegration: false
            }
        });
        hiddenWin = win;
        win.webContents.setAudioMuted(true);

        win.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
            if (['image', 'media', 'font', 'stylesheet'].includes(details.resourceType)) {
                return callback({ cancel: true });
            }
            callback({ cancel: false });
        });

        await Promise.race([
            win.loadURL(url, { userAgent: NEWS_FETCH_HEADERS['User-Agent'] }).catch(() => {}),
            new Promise<void>(res => setTimeout(res, 6500))
        ]);

        // Jeśli Google News / przekierowanie JS nadal trwa, czekamy chwilę na docelowy URL
        for (let i = 0; i < 6; i++) {
            const curUrl = win.webContents.getURL();
            if (!/news\.google\.com\/rss\/articles/i.test(curUrl)) break;
            await new Promise(res => setTimeout(res, 450));
        }

        // Obsługa ewentualnej zgody RODO Yahoo
        if (/consent\.yahoo\.com|guce\.yahoo/i.test(win.webContents.getURL())) {
            await win.webContents.executeJavaScript(`
                (() => {
                    const btn = Array.from(document.querySelectorAll('button'))
                        .find(b => /accept|agree|akceptuj|zgadzam/i.test(b.textContent || '') || b.name === 'agree');
                    if (btn) btn.click();
                })();
            `).catch(() => {});
            await new Promise(res => setTimeout(res, 2200));
        } else {
            await new Promise(res => setTimeout(res, 900));
        }

        const finalUrl = win.webContents.getURL() || url;
        const html: string = await win.webContents
            .executeJavaScript('document.documentElement.outerHTML')
            .catch(() => '');

        if (!html) return null;
        return extractArticleFromHtml(html, finalUrl);
    } catch {
        return null;
    } finally {
        if (hiddenWin && !hiddenWin.isDestroyed()) {
            hiddenWin.destroy();
        }
    }
}

ipcMain.handle('get-news-article', async (_event, rawUrl: string) => {
    const url = String(rawUrl || '').trim();
    if (!url) {
        return { ok: false, finalUrl: '', title: '', byline: '', image: null, paragraphs: [], blockedReason: 'Brak adresu URL.' };
    }

    const cached = articlePreviewCache.get(url);
    if (cached && Date.now() - cached.ts < ARTICLE_CACHE_TTL) {
        return cached.data;
    }

    // 1. Szybka próba przez fetch (pomijamy dla linków Google News, które zawsze robią przekierowanie JS)
    let result: ArticlePreviewResult | null = null;
    const isGoogleRedirect = /news\.google\.com\/rss\/articles/i.test(url);

    if (!isGoogleRedirect) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        try {
            const resp = await fetch(url, {
                headers: {
                    'User-Agent': NEWS_FETCH_HEADERS['User-Agent'],
                    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9'
                },
                redirect: 'follow',
                signal: controller.signal
            });
            if (resp.ok) {
                const html = await resp.text();
                result = extractArticleFromHtml(html, resp.url || url);
            }
        } catch {
            // Przechodzimy do fallbacku BrowserWindow
        } finally {
            clearTimeout(timer);
        }
    }

    // 2. Fallback: ukryte okno (rozwiązuje Google News redirect, Yahoo RODO i strony SPA)
    if (!result || !result.ok) {
        const browserRes = await scrapeArticleViaHiddenWindow(url);
        if (browserRes && (browserRes.ok || browserRes.paragraphs.length > (result?.paragraphs.length || 0))) {
            result = browserRes;
        }
    }

    const finalPayload: ArticlePreviewResult = result?.ok
        ? result
        : {
              ok: false,
              finalUrl: result?.finalUrl || url,
              title: result?.title || '',
              byline: result?.byline || '',
              image: result?.image || null,
              paragraphs: result?.paragraphs || [],
              blockedReason: 'Wydawca wymaga subskrypcji (paywall) lub blokuje automatyczny podgląd.'
          };

    articlePreviewCache.set(url, { ts: Date.now(), data: finalPayload });
    return finalPayload;
});

// ==========================================
// --- IN-APP DOCUMENT VIEWER (PDF / SEC) ---
// ==========================================

function openInAppDocumentWindow(rawUrl: string, title = 'Document Viewer') {
    const url = String(rawUrl || '').trim();
    if (!url) return;

    const TOOLBAR_H = 46;
    const win = new BrowserWindow({
        width: 1180,
        height: 840,
        title,
        backgroundColor: '#131722'
    });

    const toolbarView = new WebContentsView({
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false
        }
    });

    const contentView = new WebContentsView({
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            plugins: true // wbudowany czytnik PDF Chromium
        }
    });

    win.contentView.addChildView(toolbarView);
    win.contentView.addChildView(contentView);

    const layout = () => {
        if (win.isDestroyed()) return;
        const { width, height } = win.getContentBounds();
        toolbarView.setBounds({ x: 0, y: 0, width, height: TOOLBAR_H });
        contentView.setBounds({ x: 0, y: TOOLBAR_H, width, height: Math.max(0, height - TOOLBAR_H) });
    };
    layout();
    win.on('resize', layout);

    // Nagłówek SEC User-Agent dla dokumentów z sec.gov
    contentView.webContents.session.webRequest.onBeforeSendHeaders(
        { urls: ['https://www.sec.gov/*', 'https://data.sec.gov/*'] },
        (details, callback) => {
            details.requestHeaders['User-Agent'] = SEC_HEADERS['User-Agent'];
            callback({ requestHeaders: details.requestHeaders });
        }
    );

    // Linki klikane wewnątrz dokumentu (np. indeks SEC -> załącznik) otwierają się w tym samym oknie
    contentView.webContents.setWindowOpenHandler(({ url: nextUrl }) => {
        if (nextUrl.startsWith('http://') || nextUrl.startsWith('https://')) {
            contentView.webContents.loadURL(nextUrl);
        }
        return { action: 'deny' };
    });

    const viewerId = win.id;
    const safeTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const toolbarHtml = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><style>
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; height: 46px; background: #181c27; color: #e2e8f0; display: flex; align-items: center; gap: 8px; padding: 0 12px; border-bottom: 1px solid #2a2e39; overflow: hidden; }
    button { background: #232837; color: #e2e8f0; border: 1px solid #353b4d; border-radius: 5px; padding: 5px 9px; font-size: 12px; cursor: pointer; white-space: nowrap; }
    button:hover { background: #2d3448; }
    .title { font-size: 12px; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 240px; }
    .find-box { display: flex; align-items: center; gap: 5px; margin-left: auto; }
    input { width: 220px; padding: 5px 9px; border-radius: 5px; border: 1px solid #3b4256; background: #0f131c; color: #fff; font-size: 12px; outline: none; }
    input:focus { border-color: #2962FF; }
    .count { font-size: 11.5px; color: #94a3b8; min-width: 48px; text-align: center; font-variant-numeric: tabular-nums; }
    .ext-btn { background: #2962FF; border-color: #2962FF; color: #fff; font-weight: 600; }
    .ext-btn:hover { background: #1e53e5; }
</style></head>
<body>
    <button id="back" title="Wstecz">←</button>
    <button id="fwd" title="Dalej">→</button>
    <span class="title" id="doc-title" title="${safeTitle}">${safeTitle}</span>
    <div class="find-box">
        <input id="q" type="text" placeholder="Szukaj w dokumencie (Cmd/Ctrl+F)..." />
        <span class="count" id="cnt"></span>
        <button id="prev" title="Poprzedni (Shift+Enter)">▲</button>
        <button id="next" title="Następny (Enter)">▼</button>
        <button id="clr" title="Wyczyść">✕</button>
    </div>
    <button id="ext" class="ext-btn" title="Otwórz w zewnętrznej przeglądarce">Przeglądarka ↗</button>
    <script>
        const { ipcRenderer } = require('electron');
        const id = ${viewerId};
        const q = document.getElementById('q');
        const cnt = document.getElementById('cnt');

        const sendFind = (forward, findNext) => {
            const text = q.value.trim();
            if (!text) {
                cnt.textContent = '';
                ipcRenderer.send('doc-viewer-cmd', { id, action: 'stopFind' });
                return;
            }
            ipcRenderer.send('doc-viewer-cmd', { id, action: 'find', text, forward, findNext });
        };

        q.addEventListener('input', () => sendFind(true, false));
        q.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                sendFind(!e.shiftKey, true);
            } else if (e.key === 'Escape') {
                q.value = '';
                sendFind(true, false);
            }
        });
        document.getElementById('next').onclick = () => sendFind(true, true);
        document.getElementById('prev').onclick = () => sendFind(false, true);
        document.getElementById('clr').onclick = () => { q.value = ''; sendFind(true, false); q.focus(); };
        document.getElementById('back').onclick = () => ipcRenderer.send('doc-viewer-cmd', { id, action: 'back' });
        document.getElementById('fwd').onclick = () => ipcRenderer.send('doc-viewer-cmd', { id, action: 'fwd' });
        document.getElementById('ext').onclick = () => ipcRenderer.send('doc-viewer-cmd', { id, action: 'external' });

        ipcRenderer.on('doc-viewer-find-result', (_e, res) => {
            cnt.textContent = q.value.trim() ? (res.matches > 0 ? res.active + ' / ' + res.matches : '0 / 0') : '';
        });
        ipcRenderer.on('doc-viewer-focus-find', () => { q.focus(); q.select(); });
        ipcRenderer.on('doc-viewer-title', (_e, t) => {
            const el = document.getElementById('doc-title');
            if (el && t) { el.textContent = t; el.title = t; }
        });
    </script>
</body>
</html>`;

    toolbarView.webContents.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(toolbarHtml));
    contentView.webContents.loadURL(url, { userAgent: NEWS_FETCH_HEADERS['User-Agent'] });

    // Przechwytywanie Cmd+F / Ctrl+F na dokumencie i na pasku
    const bindFindShortcut = (wc: Electron.WebContents) => {
        wc.on('before-input-event', (event, input) => {
            if ((input.meta || input.control) && input.key.toLowerCase() === 'f') {
                event.preventDefault();
                toolbarView.webContents.focus();
                toolbarView.webContents.send('doc-viewer-focus-find');
            }
        });
    };
    bindFindShortcut(contentView.webContents);
    bindFindShortcut(toolbarView.webContents);

    contentView.webContents.on('found-in-page', (_event, result) => {
        if (!toolbarView.webContents.isDestroyed()) {
            toolbarView.webContents.send('doc-viewer-find-result', {
                active: result.activeMatchOrdinal,
                matches: result.matches
            });
        }
    });

    contentView.webContents.on('page-title-updated', (_e, newTitle) => {
        if (newTitle && !toolbarView.webContents.isDestroyed()) {
            toolbarView.webContents.send('doc-viewer-title', newTitle);
            win.setTitle(newTitle);
        }
    });

    const onCmd = (_event: Electron.IpcMainEvent, msg: any) => {
        if (!msg || msg.id !== viewerId || win.isDestroyed()) return;
        const wc = contentView.webContents;
        if (msg.action === 'find' && msg.text) {
            wc.findInPage(msg.text, { forward: msg.forward !== false, findNext: Boolean(msg.findNext) });
        } else if (msg.action === 'stopFind') {
            wc.stopFindInPage('clearSelection');
        } else if (msg.action === 'back' && wc.navigationHistory.canGoBack()) {
            wc.navigationHistory.goBack();
        } else if (msg.action === 'fwd' && wc.navigationHistory.canGoForward()) {
            wc.navigationHistory.goForward();
        } else if (msg.action === 'external') {
            shell.openExternal(wc.getURL() || url);
        }
    };

    ipcMain.on('doc-viewer-cmd', onCmd);
    win.on('closed', () => {
        ipcMain.removeListener('doc-viewer-cmd', onCmd);
    });
}

ipcMain.handle('open-in-app-document', (_event, params: { url: string; title?: string }) => {
    openInAppDocumentWindow(params?.url, params?.title);
    return { ok: true };
});
