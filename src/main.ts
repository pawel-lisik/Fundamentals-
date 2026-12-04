import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'path';
import { fetchAndSyncVisaEps } from './fallbackScraper';
import { registerTaHandlers } from './taHandlers';
import * as cheerio from 'cheerio';
import * as https from 'https';


// --- INICJALIZACJA YAHOO FINANCE 2 (POPRAWIONA) ---
const yfModule = require('yahoo-finance2');
const YahooFinanceClass = yfModule.default || yfModule;
const yahooFinance = new YahooFinanceClass();
registerTaHandlers(yahooFinance);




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
            price: quote.regularMarketPrice,
            changePercent: quote.regularMarketChangePercent,
            name: quote.longName || quote.shortName || ticker,
            pe: summary?.summaryDetail?.trailingPE || quote.trailingPE || null,
            peg: summary?.defaultKeyStatistics?.pegRatio || null,
            sector: summary?.assetProfile?.sector || 'Inne',
            marketCap: quote.marketCap || null,
            dividendDate: rawDivDate ? new Date(rawDivDate).toISOString() : null,
            targetPrice: summary?.financialData?.targetMeanPrice || summary?.financialData?.targetMedianPrice || null,
            description: summary?.assetProfile?.longBusinessSummary || '',

            // --- NOWE WSKAŹNIKI ---
            beta: summary?.defaultKeyStatistics?.beta ?? summary?.summaryDetail?.beta ?? null,
            dividendYield: dividendYield,
            recommendationKey: summary?.financialData?.recommendationKey ?? null, // np. 'strong_buy', 'buy', 'hold', 'sell'
            recommendationMean: summary?.financialData?.recommendationMean ?? null, // np. 1.8 (w skali 1.0 - 5.0)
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

                if (countryCode === 'US' && indicator === 'CPI') {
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


ipcMain.handle('get-normalized-income', async (event, ticker: string) => {
    const emptyResult = {
        annualValues: [] as number[],
        quarterlyValues: [] as number[],
        ttm: null as number | null
    };

    const cleanTicker = ticker.toUpperCase();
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

    try {
        hiddenWin = new BrowserWindow({
            show: false,
            width: 1440,
            height: 3500, // Duża wysokość zapobiega ucinaniu dolnych wierszy (Supplemental) przez wirtualny scroll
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

        // 1. Obsługa ekranu zgody RODO (consent.yahoo.com)
        if (hiddenWin.webContents.getURL().includes('consent.yahoo.com')) {
            await hiddenWin.webContents.executeJavaScript(`
                (() => {
                    const btn = Array.from(document.querySelectorAll('button'))
                        .find(b => /accept|agree|akceptuj|zgadzam/i.test(b.textContent || '') || b.name === 'agree');
                    if (btn) btn.click();
                })();
            `).catch(() => {});

            await new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, 6000);
                hiddenWin?.webContents.once('did-finish-load', () => {
                    clearTimeout(timer);
                    resolve();
                });
            });
        }

        // 2. Odczyt Annual i Quarterly z wymuszeniem rozwinięcia sekcji i przewinięcia
        const scraped: any = await hiddenWin.webContents.executeJavaScript(`
            (async () => {
                const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                const hasDigit = (str) => /[0-9]/.test(str);

                const expandAndScroll = () => {
                    window.scrollTo(0, document.body.scrollHeight);
                    // Klikamy "Expand All" jeśli jest dostępny, lub bezpośrednio "Income Statement, Supplemental"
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
                                    // W trybie Quarterly czekamy aż tekst faktycznie zmieni się względem Annual
                                    if (!previousText || txt !== previousText) {
                                        return txt;
                                    }
                                }
                                parent = parent.parentElement;
                            }
                        }
                        await sleep(500);
                    }
                    return null;
                };

                const annualRowText = await getRowText();

                // Przełączamy na Quarterly i czekamy aż liczby się odświeżą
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

        const result = { annualValues, quarterlyValues, ttm };
        console.log(`[Yahoo Normalized Income] ${cleanTicker}:`, result);
        return result;
    } catch (error) {
        console.error(`Błąd pobierania Normalized Income dla ${ticker}:`, error);
        return emptyResult;
    } finally {
        if (hiddenWin && !hiddenWin.isDestroyed()) {
            hiddenWin.destroy();
        }
    }
});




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
// --- SUPPLY CHAIN ANALYSIS (SPLC <GO>) ---
// ==========================================
// ==========================================
// --- SUPPLY CHAIN ANALYSIS (SPLC <GO>) ---
// ==========================================

const fsSplc = require('fs') as typeof import('fs');

const SPLC_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const splcCache = new Map<string, { ts: number; data: any }>();

const SEC_SUBMISSIONS_BASE = 'https://' + 'data.sec.gov/submissions';
const SEC_ARCHIVES_BASE = 'https://' + 'www.sec.gov/Archives/edgar/data';
const SEC_EFTS_BASE = 'https://' + 'efts.sec.gov/LATEST/search-index';
const SEC_TICKERS_URL = 'https://' + 'www.sec.gov/files/company_tickers.json';
const GEMINI_API_BASE = 'https://' + 'generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_OLLAMA_URL = 'http://' + '127.0.0.1:11434';
const DEFAULT_OPENAI_URL = 'https://' + 'api.openai.com/v1';

const LOCAL_LLAMA_FILENAME = 'Llama-3.2-3B-Instruct-Q4_K_M.gguf';
const LOCAL_LLAMA_URL =
    'https://' +
    'huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf';
const LOCAL_LLAMA_IDLE_MS = 3 * 60 * 1000;

interface SplcLlmConfig {
    provider: 'none' | 'local_llama' | 'gemini' | 'ollama' | 'openai';
    apiKey?: string;
    model?: string;
    baseUrl?: string;
}

interface SplcNodeRaw {
    name: string;
    ticker: string | null;
    exposurePct: number | null;
    exposureNote: string;
    criticality: 'high' | 'medium' | 'low';
    evidence: string;
    sourceType: '10-K' | 'REVERSE-10K' | 'MANUAL' | 'WEB';
    filingUrl?: string | null;
}

// --- CACHE DYSKOWY (v5 - angielskie opisy analityczne) ---
let splcDiskCacheLoaded = false;

function getSplcDiskCachePath(): string {
    return path.join(app.getPath('userData'), 'splc-disk-cache-v6.json');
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

// --- WBUDOWANA LLAMA-3.2-3B (NODE-LLAMA-CPP) ---
let localLlamaInstance: any = null;
let localLlamaModel: any = null;
let localLlamaIdleTimer: ReturnType<typeof setTimeout> | null = null;
let localLlamaDownloading = false;
let localLlamaDownloadPct = 0;

function getLocalLlamaModelPath(): string {
    const dir = path.join(app.getPath('userData'), 'models');
    if (!fsSplc.existsSync(dir)) {
        fsSplc.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, LOCAL_LLAMA_FILENAME);
}

function isLocalLlamaDownloaded(): boolean {
    try {
        const p = getLocalLlamaModelPath();
        if (!fsSplc.existsSync(p)) return false;
        const stat = fsSplc.statSync(p);
        return stat.size > 1_500_000_000;
    } catch {
        return false;
    }
}

function broadcastLlamaStatus(payload: {
    stage: 'idle' | 'downloading' | 'loading_ram' | 'inferring' | 'ready' | 'unloaded' | 'error';
    progressPct?: number;
    downloadedMB?: number;
    totalMB?: number;
    message?: string;
}) {
    const full = {
        ...payload,
        ramLoaded: Boolean(localLlamaModel),
        downloaded: isLocalLlamaDownloaded()
    };
    BrowserWindow.getAllWindows().forEach(win => {
        if (!win.isDestroyed()) {
            win.webContents.send('splc-llama-progress', full);
        }
    });
}



function touchLocalLlamaIdleTimer() {
    if (localLlamaIdleTimer) clearTimeout(localLlamaIdleTimer);
    localLlamaIdleTimer = setTimeout(() => {
        unloadLocalLlamaFromRam();
    }, LOCAL_LLAMA_IDLE_MS);
}

async function downloadLocalLlamaModelFile(): Promise<string> {
    const destPath = getLocalLlamaModelPath();
    if (isLocalLlamaDownloaded()) return destPath;
    if (localLlamaDownloading) throw new Error('Llama-3.2-3B download already in progress.');

    localLlamaDownloading = true;
    localLlamaDownloadPct = 0;
    const partPath = destPath + '.part';

    try {
        broadcastLlamaStatus({
            stage: 'downloading',
            progressPct: 0,
            message: 'Connecting to HuggingFace (Llama-3.2-3B-Instruct Q4_K_M)...'
        });

        const resp = await fetch(LOCAL_LLAMA_URL, {
            headers: { 'User-Agent': 'PortfolioTrackerApp/1.0' }
        });
        if (!resp.ok || !resp.body) {
            throw new Error(`HuggingFace download error: HTTP ${resp.status}`);
        }

        const totalBytes = Number(resp.headers.get('content-length') || 2_020_000_000);
        const totalMB = Math.round(totalBytes / (1024 * 1024));
        const fileStream = fsSplc.createWriteStream(partPath);
        const reader = (resp.body as any).getReader();

        let downloadedBytes = 0;
        let lastBroadcastMs = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
                const buf = Buffer.from(value);
                if (!fileStream.write(buf)) {
                    await new Promise<void>(res => fileStream.once('drain', () => res()));
                }
                downloadedBytes += buf.length;
                const pct = Math.min(99, Math.round((downloadedBytes / totalBytes) * 100));
                localLlamaDownloadPct = pct;

                const now = Date.now();
                if (now - lastBroadcastMs > 250) {
                    lastBroadcastMs = now;
                    const downloadedMB = Math.round(downloadedBytes / (1024 * 1024));
                    broadcastLlamaStatus({
                        stage: 'downloading',
                        progressPct: pct,
                        downloadedMB,
                        totalMB,
                        message: `Downloading Llama-3.2-3B: ${pct}% (${downloadedMB} / ${totalMB} MB)`
                    });
                }
            }
        }

        await new Promise<void>((resolve, reject) => {
            fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });

        fsSplc.renameSync(partPath, destPath);
        localLlamaDownloadPct = 100;
        broadcastLlamaStatus({
            stage: 'ready',
            progressPct: 100,
            message: 'Llama-3.2-3B saved to disk and ready.'
        });
        return destPath;
    } catch (err: any) {
        try {
            if (fsSplc.existsSync(partPath)) fsSplc.unlinkSync(partPath);
        } catch {}
        broadcastLlamaStatus({
            stage: 'error',
            message: err?.message || 'Error downloading Llama-3.2-3B'
        });
        throw err;
    } finally {
        localLlamaDownloading = false;
    }
}

async function importNodeLlamaCpp(): Promise<any> {
    const loader = new Function('specifier', 'return import(specifier)');
    return loader('node-llama-cpp');
}



ipcMain.handle('splc-llama-status-get', async () => {
    return {
        downloaded: isLocalLlamaDownloaded(),
        ramLoaded: Boolean(localLlamaModel),
        downloading: localLlamaDownloading,
        progressPct: localLlamaDownloadPct,
        modelPath: getLocalLlamaModelPath()
    };
});

ipcMain.handle('splc-llama-download', async () => {
    await downloadLocalLlamaModelFile();
    return { ok: true, downloaded: isLocalLlamaDownloaded() };
});

ipcMain.handle('splc-llama-unload', async () => {
    await unloadLocalLlamaFromRam();
    return { ok: true };
});

app.on('before-quit', () => {
    unloadLocalLlamaFromRam();
});

// =========================================================
// --- SILNIK ANALITYCZNY TS (SŁOWNIK MAREK + 10-K + EFTS)
// =========================================================

interface SecEntityEntry {
    ticker: string;
    cik: string;
    name: string;
    cleanLower: string;
}

let splcCompanyList: SecEntityEntry[] | null = null;
let splcCikToTicker: Map<string, string> | null = null;

const AMBIGUOUS_SINGLE_NAMES = new Set([
    'target', 'visa', 'ford', 'gap', 'box', 'snap', 'best', 'real', 'nice',
    'one', 'two', 'ally', 'waters', 'loews', 'globe', 'popular', 'premier', 'exponent',
    'progressive', 'umb', 'step', 'compass', 'agile', 'clarity', 'summit', 'horizon', 'total', 'shell',
    'united', 'booking', 'bookings', 'american', 'national', 'general', 'global', 'digital',
    'capital', 'energy', 'health', 'financial', 'services', 'solutions', 'partners', 'markets', 'mobile',
    'nasdaq', 'people', 'nyse', 'stock', 'stocks', 'share', 'shares', 'group', 'media', 'press', 'daily', 'strategy',
]);


function stripLegalSuffixesOnly(legalName: string): string {
    return (legalName || '')
        .replace(/,?\s*\b(inc\.?|corp\.?|corporation|co\.?|company|ltd\.?|limited|plc|n\.v\.|s\.a\.|s\.e\.|llc|l\.p\.)\b\.?/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}


const KNOWN_SUPPLY_CHAIN_ALIASES: { pattern: RegExp; name: string; ticker: string | null }[] = [
    { pattern: /\b(NVIDIA|Nvidia)\b/, name: 'NVIDIA Corporation', ticker: 'NVDA' },
    { pattern: /\b(Advanced Micro Devices|\bAMD\b)/, name: 'Advanced Micro Devices (AMD)', ticker: 'AMD' },
    { pattern: /\b(Intel Corporation|\bIntel\b)/, name: 'Intel Corporation', ticker: 'INTC' },
    { pattern: /\bMarvell Technology\b/i, name: 'Marvell Technology, Inc.', ticker: 'MRVL' },
    { pattern: /\bDigital Realty\b/i, name: 'Digital Realty Trust', ticker: 'DLR' },
    { pattern: /\bEquinix\b/i, name: 'Equinix, Inc.', ticker: 'EQIX' },
    { pattern: /\bVertiv\b/i, name: 'Vertiv Holdings Co', ticker: 'VRT' },

    { pattern: /\b(TSMC|Taiwan Semiconductor)\b/i, name: 'Taiwan Semiconductor (TSMC)', ticker: 'TSM' },
    { pattern: /\b(Amkor|Amkor Technology)\b/i, name: 'Amkor Technology, Inc.', ticker: 'AMKR' },
    { pattern: /\b(ASE Technology|Advanced Semiconductor Engineering|\bASE\b)/, name: 'Advanced Semiconductor Engineering (ASE)', ticker: 'ASX' },
    { pattern: /\bSiliconware Precision\b/i, name: 'Siliconware Precision Industries (SPIL)', ticker: null },
    { pattern: /\b(United Microelectronics|\bUMC\b)/, name: 'United Microelectronics (UMC)', ticker: 'UMC' },
    { pattern: /\bGlobalFoundries\b/i, name: 'GlobalFoundries Inc.', ticker: 'GFS' },
    { pattern: /\bASML\b/, name: 'ASML Holding N.V.', ticker: 'ASML' },
    { pattern: /\bApplied Materials\b/i, name: 'Applied Materials, Inc.', ticker: 'AMAT' },
    { pattern: /\bLam Research\b/i, name: 'Lam Research Corp.', ticker: 'LRCX' },
    { pattern: /\bKLA Corporation\b/i, name: 'KLA Corporation', ticker: 'KLAC' },
    { pattern: /\bSynopsys\b/i, name: 'Synopsys, Inc.', ticker: 'SNPS' },
    { pattern: /\bCadence Design\b/i, name: 'Cadence Design Systems', ticker: 'CDNS' },

    { pattern: /\b(Foxconn|Hon Hai)\b/i, name: 'Foxconn Technology Group (Hon Hai)', ticker: '2317.TW' },
    { pattern: /\bPegatron\b/i, name: 'Pegatron Corp.', ticker: '4938.TW' },
    { pattern: /\bQuanta Computer\b/i, name: 'Quanta Computer', ticker: '2382.TW' },
    { pattern: /\bWistron\b/i, name: 'Wistron Corp.', ticker: '3231.TW' },
    { pattern: /\bJabil\b/i, name: 'Jabil Inc.', ticker: 'JBL' },
    { pattern: /\bFlex Ltd\b/i, name: 'Flex Ltd.', ticker: 'FLEX' },
    { pattern: /\bCelestica\b/i, name: 'Celestica Inc.', ticker: 'CLS' },
    { pattern: /\bSanmina\b/i, name: 'Sanmina Corp.', ticker: 'SANM' },
    { pattern: /\bLuxshare\b/i, name: 'Luxshare Precision', ticker: null },

    { pattern: /\bSK Hynix\b/i, name: 'SK Hynix Inc.', ticker: '000660.KS' },
    { pattern: /\bSamsung Electronics\b/i, name: 'Samsung Electronics', ticker: '005930.KS' },
    { pattern: /\bMicron Technology\b/i, name: 'Micron Technology, Inc.', ticker: 'MU' },
    { pattern: /\bBroadcom\b/i, name: 'Broadcom Inc.', ticker: 'AVGO' },
    { pattern: /\bQualcomm\b/i, name: 'Qualcomm Inc.', ticker: 'QCOM' },
    { pattern: /\bSkyworks\b/i, name: 'Skyworks Solutions', ticker: 'SWKS' },
    { pattern: /\bQorvo\b/i, name: 'Qorvo, Inc.', ticker: 'QRVO' },
    { pattern: /\bCirrus Logic\b/i, name: 'Cirrus Logic, Inc.', ticker: 'CRUS' },
    { pattern: /\bCorning\b/i, name: 'Corning Inc.', ticker: 'GLW' },

    { pattern: /\b(Dell Technologies|\bDell\b)/, name: 'Dell Technologies Inc.', ticker: 'DELL' },
    { pattern: /\b(Cisco Systems|\bCisco\b)/, name: 'Cisco Systems, Inc.', ticker: 'CSCO' },
    { pattern: /\b(Hewlett Packard Enterprise|\bHPE\b)/, name: 'Hewlett Packard Enterprise', ticker: 'HPE' },
    { pattern: /\bHP Inc\b/, name: 'HP Inc.', ticker: 'HPQ' },
    { pattern: /\bLenovo\b/i, name: 'Lenovo Group', ticker: '0992.HK' },
    { pattern: /\b(Super Micro|Supermicro)\b/i, name: 'Super Micro Computer', ticker: 'SMCI' },
    { pattern: /\bArista Networks\b/i, name: 'Arista Networks, Inc.', ticker: 'ANET' },
    { pattern: /\bJuniper Networks\b/i, name: 'Juniper Networks', ticker: 'JNPR' },
    { pattern: /\bApple\b/, name: 'Apple Inc.', ticker: 'AAPL' },
    { pattern: /\b(Amazon Web Services|\bAWS\b|\bAmazon\.com\b)/, name: 'Amazon.com (AWS)', ticker: 'AMZN' },
    { pattern: /\b(Microsoft Azure|\bMicrosoft\b)/, name: 'Microsoft Corp.', ticker: 'MSFT' },
    { pattern: /\b(Google Cloud|Alphabet Inc|\bGoogle\b)/, name: 'Alphabet Inc. (Google)', ticker: 'GOOGL' },
    { pattern: /\bOracle\b/, name: 'Oracle Corporation', ticker: 'ORCL' },

    { pattern: /\b(Meta Platforms|\bMeta\b)/, name: 'Meta Platforms, Inc.', ticker: 'META' },
    { pattern: /\b(International Business Machines|\bIBM\b)/, name: 'IBM Corporation', ticker: 'IBM' },
    { pattern: /\b(Arm Holdings|\bArm\b)/, name: 'Arm Holdings plc', ticker: 'ARM' },
    { pattern: /\bSAP\b/, name: 'SAP SE', ticker: 'SAP' },
    { pattern: /\bAmpere Computing\b/i, name: 'Ampere Computing', ticker: null },
    { pattern: /\bOpenAI\b/, name: 'OpenAI', ticker: null },


    { pattern: /\bWT Microelectronics\b/i, name: 'WT Microelectronics (Distributor)', ticker: null },
    { pattern: /\bArrow Electronics\b/i, name: 'Arrow Electronics, Inc.', ticker: 'ARW' },
    { pattern: /\bAvnet\b/i, name: 'Avnet, Inc.', ticker: 'AVT' },
    { pattern: /\bTD SYNNEX\b/i, name: 'TD SYNNEX Corp.', ticker: 'SNX' },
    { pattern: /\bWalmart\b/i, name: 'Walmart Inc.', ticker: 'WMT' },
    { pattern: /\bCostco\b/i, name: 'Costco Wholesale', ticker: 'COST' },
    { pattern: /\bHome Depot\b/i, name: 'The Home Depot', ticker: 'HD' },
    { pattern: /\bMcKesson\b/i, name: 'McKesson Corp.', ticker: 'MCK' },
    { pattern: /\bCencora\b/i, name: 'Cencora, Inc.', ticker: 'COR' },
    { pattern: /\bCardinal Health\b/i, name: 'Cardinal Health, Inc.', ticker: 'CAH' }
];

function stripTrailingSlashes(str: string): string {
    let out = str.trim();
    while (out.endsWith('/')) out = out.slice(0, -1);
    return out;
}

function cleanUrlInput(urlStr: string | undefined, fallback: string): string {
    const raw = (urlStr || '').trim();
    if (!raw) return fallback;
    const mdMatch = raw.match(/\((https?:\/\/[^)]+)\)/i);
    const extracted = mdMatch ? mdMatch[1] : raw.replace(/^\[|\]/g, '');
    return stripTrailingSlashes(extracted);
}

const SEARCH_NAME_OVERRIDES: Record<string, string> = {
    AMZN: 'Amazon',
    MCD: "McDonald's",
    GOOGL: 'Google',
    GOOG: 'Google',
    META: 'Meta',
    BRK: 'Berkshire Hathaway',
    'BRK-B': 'Berkshire Hathaway',
    KO: 'Coca-Cola',
    JNJ: 'Johnson & Johnson',
    PG: 'Procter & Gamble',
    T: 'AT&T',
    MA: 'Mastercard',
    V: 'Visa'
};

function cleanCompanyNameForSearch(legalName: string, ticker?: string): string {
    if (ticker && SEARCH_NAME_OVERRIDES[ticker.toUpperCase()]) {
        return SEARCH_NAME_OVERRIDES[ticker.toUpperCase()];
    }
    return (legalName || '')
        .replace(/\bcom\b/gi, '')
        .replace(/,?\s*\b(inc\.?|corp\.?|corporation|co\.?|company|ltd\.?|limited|plc|n\.v\.|s\.a\.|s\.e\.|llc|l\.p\.|holdings?|group|international|technologies|technology|platforms|semiconductor|microelectronics|systems|incorporated)\b\.?/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function sanitizeTicker(raw: any): string | null {
    if (!raw || typeof raw !== 'string') return null;
    let cleaned = raw
        .toUpperCase()
        .replace(/^(NASDAQ|NYSE|AMEX|TSX|LSE|GPW|WSE|OTC):/i, '')
        .trim();
    if (cleaned.startsWith('\u0024')) cleaned = cleaned.slice(1).trim();
    if (!cleaned || cleaned.length > 10) return null;
    if (/[^A-Z0-9.-]/.test(cleaned)) return null;
    if (cleaned === 'NULL' || cleaned === 'N/A' || cleaned === 'NONE' || cleaned === 'PRIVATE') return null;
    return cleaned;
}

async function ensureSplcCompanyIndex() {
    if (splcCompanyList && splcCikToTicker) return;
    splcCompanyList = [];
    splcCikToTicker = new Map();

    try {
        const resp = await fetch(SEC_TICKERS_URL, { headers: SEC_HEADERS });
        if (!resp.ok) return;
        const json: Record<string, any> = await resp.json();
        const seenTickers = new Set<string>();

        for (const key in json) {
            const item = json[key];
            if (!item?.ticker || item?.cik_str == null || !item?.title) continue;
            const tk = String(item.ticker).toUpperCase();
            if (seenTickers.has(tk) || tk.includes('-')) continue;
            seenTickers.add(tk);

            const cik = String(item.cik_str).padStart(10, '0');
            if (!splcCikToTicker.has(cik)) splcCikToTicker.set(cik, tk);

            // BYŁO: const clean = cleanCompanyNameForSearch(String(item.title));
            const clean = stripLegalSuffixesOnly(String(item.title));
            const cleanLower = clean.toLowerCase();
            if (clean.length >= 6 && !AMBIGUOUS_SINGLE_NAMES.has(cleanLower) && splcCompanyList.length < 3000) {
                splcCompanyList.push({
                    ticker: tk,
                    cik,
                    name: String(item.title),
                    cleanLower
                });
            }
        }
    } catch (err) {
        console.warn('[SPLC] Failed to build SEC company index:', err);
    }
}

// Rozszerzony SPLC_KEYWORDS_REGEX (dodane GPU, procesory, serwery, zakupy CapEx i third-party manufacturing):
const SPLC_KEYWORDS_REGEX =
    /\b(supplier\w*|vendor\w*|foundries|foundry|sole[- ]source|single[- ]source|contract manufactur\w*|third[- ]party (?:cm|manufactur)\w*|subcontract\w*|assembly and test|wafer\w*|packaging|substrate\w*|raw material\w*|active pharmaceutical|wholesaler\w*|major customer\w*|largest customer\w*|significant customer\w*|customers include|suppliers include|end customer\w*|oems?|odms?|hyperscaler\w*|distributor\w*|reseller\w*|concentration of (credit )?risk|accounted for|supply chain|gpus?|microprocessor\w*|processor\w*|semiconductor\w*|purchas\w* from|buy\w* from|colocation)\b/i;


function split10KSentencesSafe(paragraph: string): string[] {
    const protectedText = paragraph.replace(
        /\b(Inc|Corp|Co|Ltd|LLC|PLC|L\.P|N\.V|S\.A|S\.E|U\.S|No)\.\s+/gi,
        '$1\u0000 '
    );
    return protectedText
        .split(/(?<=[.!?])\s+/)
        .map(s => s.replace(/\u0000/g, '.').trim());
}

function extractRelevant10KBlocks(html: string, maxChars = 15000): { text: string; score: number }[] {
    const dom = cheerio.load(html);
    dom('script, style, noscript, ix\\:hidden, ix\\:header, [style*="display:none"], [style*="display: none"]').remove();

    const blocks: { text: string; score: number }[] = [];
    const seen = new Set<string>();

    dom('p, div, li').each((_i, el) => {
        if (dom(el).find('p, div').length > 2) return;
        const text = dom(el).text().replace(/\s+/g, ' ').trim();
        if (text.length < 60 || text.length > 2400) return;
        if (!SPLC_KEYWORDS_REGEX.test(text)) return;
        if (/^\s*(item\s+\d|table of contents|forward-looking statements)/i.test(text)) return;

        const key = text.slice(0, 110).toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);

        let score = 1;
        if (/foundry|foundries|assembly and test|third[- ]party cm|contract manufactur|subcontract|raw material|wholesaler|sole[- ]source|single[- ]source/i.test(text)) {
            score += 7;
        }
        if (/accounted for|major customer|largest customer|significant customer|concentration/i.test(text)) {
            score += 6;
        }
        if (/including\s+[A-Z]|such as\s+[A-Z]|customers include|suppliers include/i.test(text)) {
            score += 5;
        }
        if (/\b\d{1,2}(\.\d+)?\s*%/.test(text) && /customer|supplier|wholesaler|wafer|revenue/i.test(text)) {
            score += 3;
        }

        blocks.push({ text, score });
    });

    blocks.sort((a, b) => b.score - a.score);

    const trimmed: { text: string; score: number }[] = [];
    let total = 0;
    for (const b of blocks) {
        if (total + b.text.length > maxChars) break;
        trimmed.push(b);
        total += b.text.length;
    }
    return trimmed;
}

function analyzeDirect10KSentencesTS(
    blocks: { text: string; score: number }[],
    centralTicker: string,
    centralShortLower: string,
    filingUrl: string | null
): {
    directSuppliers: SplcNodeRaw[];
    directCustomers: SplcNodeRaw[];
    unnamedConcentrations: { label: string; role: 'customer' | 'supplier'; pct: number | null; note: string }[];
} {
    const directSuppliersMap = new Map<string, SplcNodeRaw>();
    const directCustomersMap = new Map<string, SplcNodeRaw>();
    const unnamedConcentrations: { label: string; role: 'customer' | 'supplier'; pct: number | null; note: string }[] = [];
    const seenUnnamed = new Set<string>();


        const SUPPLIER_CUES =
        /\b(supplier\w*|vendor\w*|foundries|foundry|manufactur\w*|third[- ]party (?:cm|manufactur)\w*|assembl\w*|test\w*|packag\w*|wafer\w*|substrate\w*|raw material\w*|subcontract\w*|procur\w*|purchas\w*|buy|buying|bought|using microprocessors from|gpus? from|chips? from|rely on|relies on|depend\w* on|sole[- ]source|single[- ]source|fabricat\w*|outsourc\w*)\b/i;


    const CUSTOMER_CUES =
        /\b(customer\w*|wholesaler\w*|accounted for|total (net )?revenue\w*|net sales|sales to|sell\w* to|sold to|distributor\w*|reseller\w*|oems?|hyperscaler\w*|cloud service provider\w*|end[- ]user\w*)\b/i;
    const COMPETITOR_ONLY_CUES =
        /\b(competitor\w*|compete\w* with|competing with|principal competitive)\b/i;

    for (const b of blocks) {
        const sentences = split10KSentencesSafe(b.text);
        for (const sentence of sentences) {
            if (sentence.length < 30 || sentence.length > 1400) continue;
            const lowerSent = sentence.toLowerCase();

            const anonRegex =
                /\b(Customer\s+[A-Z0-9]|Distributor\s+[A-Z0-9]|Wholesaler\s+[A-Z0-9]|one (?:direct )?customer|two customers|three customers|single customer|largest customer)[^.%]{0,85}?(\d{1,2}(?:\.\d+)?)\s*%/gi;
            let am;
            const isNegatedConc =
                /\b(no|none|neither|not a|did not have any)\s+(single|one|individual|direct)?\s*(customer|distributor|wholesaler|supplier)\b/i.test(sentence);

            if (!isNegatedConc) {
                const anonRegex =
                    /\b(Customer\s+[A-Z0-9]|Distributor\s+[A-Z0-9]|Wholesaler\s+[A-Z0-9]|one (?:direct )?customer|two customers|three customers|single customer|largest customer)[^.%]{0,85}?(\d{1,2}(?:\.\d+)?)\s*%/gi;
                let am;
                while ((am = anonRegex.exec(sentence)) !== null && unnamedConcentrations.length < 6) {
                    const lbl = am[1].trim();
                    const pct = parseFloat(am[2]);
                    if (!seenUnnamed.has(lbl.toLowerCase()) && Number.isFinite(pct) && pct >= 5 && pct <= 95) {
                        seenUnnamed.add(lbl.toLowerCase());
                        unnamedConcentrations.push({
                            label: lbl,
                            role: 'customer',
                            pct,
                            note: sentence.slice(0, 160)
                        });
                    }
                }
            }


            const hasSupCue = SUPPLIER_CUES.test(sentence);
            const hasCustCue = CUSTOMER_CUES.test(sentence);
            if (!hasSupCue && !hasCustCue) continue;
            if (COMPETITOR_ONLY_CUES.test(sentence) && !/accounted for|foundry|sole[- ]source|distributor|wholesaler|assembl\w*|third[- ]party cm/i.test(sentence)) {
                continue;
            }

            const pctMatch = sentence.match(/\b(\d{1,2}(?:\.\d+)?)\s*%/);
            const sentencePct = pctMatch ? parseFloat(pctMatch[1]) : null;

            const foundEntities: { name: string; ticker: string | null }[] = [];
            const foundKeys = new Set<string>();

            for (const al of KNOWN_SUPPLY_CHAIN_ALIASES) {
                if (al.ticker === centralTicker) continue;
                if (al.pattern.test(sentence)) {
                    const k = (al.ticker || al.name).toUpperCase();
                    if (!foundKeys.has(k)) {
                        foundKeys.add(k);
                        foundEntities.push({ name: al.name, ticker: al.ticker });
                    }
                }
            }

            if (splcCompanyList && foundEntities.length < 6) {
                for (let i = 0; i < splcCompanyList.length; i++) {
                    const comp = splcCompanyList[i];
                    if (comp.ticker === centralTicker) continue;
                    if (comp.cleanLower === centralShortLower) continue;
                    if (comp.cleanLower.length < 6) continue;
                    if (!lowerSent.includes(comp.cleanLower)) continue;

                    // Wymagamy pełnych granic słowa (odrzuca m.in. "booking" wewnątrz "Bookings")
                    const escaped = comp.cleanLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    if (!new RegExp(`\\b${escaped}\\b`, 'i').test(sentence)) continue;

                    const firstCap = comp.cleanLower.charAt(0).toUpperCase() + comp.cleanLower.slice(1, 5);
                    if (!sentence.includes(firstCap) && !sentence.includes(comp.cleanLower.toUpperCase())) continue;

                    const k = comp.ticker.toUpperCase();
                    if (!foundKeys.has(k)) {
                        foundKeys.add(k);
                        foundEntities.push({ name: comp.name, ticker: comp.ticker });
                    }
                    if (foundEntities.length >= 7) break;
                }
            }


            // Wykrywanie zdań o dostawcach Tier-2 (np. "NVIDIA relies on suppliers such as TSMC")
            const tier2Match = sentence.match(
                /\b([A-Z][A-Za-z0-9.& -]{1,25}?)\s+(?:relies|rely|depends|depend)\s+on\s+(?:third[- ]party\s+)?(?:suppliers|manufacturers|foundries)[^.]{0,40}?\b(?:such as|including)\b/
            );
            const tier2CutoffIdx =
                tier2Match &&
                !/^(we|our|the company)$/i.test(tier2Match[1].trim()) &&
                !tier2Match[1].toLowerCase().includes(centralShortLower)
                    ? sentence.indexOf(tier2Match[0]) + tier2Match[0].length
                    : -1;

            for (const ent of foundEntities) {
                // Pomijamy podmioty wymienione po "such as / including", jeśli zdanie opisuje dostawców innej firmy
                if (tier2CutoffIdx !== -1) {
                    const entIdx = sentence.toLowerCase().indexOf(ent.name.split(' ')[0].toLowerCase());
                    if (entIdx >= tier2CutoffIdx) continue;
                }

            
                const key = (ent.ticker || ent.name).toUpperCase();
                const isHighCrit = /sole[- ]source|single[- ]source|primary|substantially all|significant majority|90%|95%|accounted for/i.test(sentence);

                const roleIsSupplier =
                    hasSupCue && (!hasCustCue || /foundry|foundries|wafer\w*|manufactur\w*|third[- ]party cm\w*|assembl\w*|packag\w*|test\w*|sole[- ]source|supplier\w*|vendor\w*/i.test(sentence));

                const assignedPct =
                    foundEntities.length === 1 && sentencePct && sentencePct >= 5 && sentencePct <= 98
                        ? sentencePct
                        : null;

                const node: SplcNodeRaw = {
                    name: ent.name,
                    ticker: ent.ticker,
                    exposurePct: assignedPct,
                    exposureNote: roleIsSupplier
                        ? 'Disclosed in manufacturing, assembly, or supplier risk disclosures in Form 10-K.'
                        : 'Disclosed in customer concentration, OEM, or distribution disclosures in Form 10-K.',
                    criticality: isHighCrit ? 'high' : 'medium',
                    evidence: sentence.slice(0, 200),
                    sourceType: '10-K',
                    filingUrl
                };

                if (roleIsSupplier) {
                    if (!directSuppliersMap.has(key)) directSuppliersMap.set(key, node);
                } else {
                    if (!directCustomersMap.has(key)) directCustomersMap.set(key, node);
                }
            }
        }
    }

    return {
        directSuppliers: Array.from(directSuppliersMap.values()),
        directCustomers: Array.from(directCustomersMap.values()),
        unnamedConcentrations
    };
}

function stripTrailingParenTicker(displayStr: string): string {
    let s = displayStr.replace(/\s*\(CIK.*?\)\s*/gi, '').trim();
    const lastOpen = s.lastIndexOf('(');
    if (lastOpen > 2 && s.endsWith(')')) {
        const inside = s.slice(lastOpen + 1, -1).trim();
        if (inside.length <= 12 && !/[^A-Z0-9., -]/.test(inside)) {
            s = s.slice(0, lastOpen).trim();
        }
    }
    return s;
}

async function runSecEftsPhraseQuery(
    queryStr: string,
    startdt: string,
    enddt: string,
    excludeCik: string,
    centralTicker: string,
    maxResults = 12
): Promise<any[]> {
    try {
        const qs = new URLSearchParams({
            q: queryStr,
            forms: '10-K,20-F',
            dateRange: 'custom',
            startdt,
            enddt
        });

        const resp = await fetch(SEC_EFTS_BASE + '?' + qs.toString(), { headers: SEC_HEADERS });
        if (!resp.ok) return [];

        const json: any = await resp.json();
        const hits: any[] = Array.isArray(json?.hits?.hits) ? json.hits.hits : [];

        const results: any[] = [];
        const usedCiks = new Set<string>([excludeCik]);

        for (const h of hits) {
            const src = h?._source || {};
            const rawCik = Array.isArray(src.ciks) ? src.ciks[0] : src.cik;
            if (!rawCik) continue;
            const paddedCik = String(rawCik).padStart(10, '0');
            if (usedCiks.has(paddedCik)) continue;

            const fileType = String(src.file_type || src.form || '');
            if (fileType.startsWith('EX-')) continue;

            const sics: any[] = Array.isArray(src.sics) ? src.sics : [];
            const sic0 = sics.length > 0 ? String(sics[0]) : '';
            if (['6199', '6282', '6722', '6726', '6770', '6799'].includes(sic0)) continue;

            usedCiks.add(paddedCik);

            const rawDisplay = String(
                Array.isArray(src.display_names) ? src.display_names[0] : (src.display_names || paddedCik)
            );

            let extractedTicker: string | null = null;
            const tkMatch = rawDisplay.match(/\(([A-Z]{1,5}(?:[.-][A-Z]{1,2})?)\)\s*\(CIK/i);
            if (tkMatch) {
                extractedTicker = sanitizeTicker(tkMatch[1]);
            }
            if (!extractedTicker && splcCikToTicker) {
                extractedTicker = splcCikToTicker.get(paddedCik) || null;
            }
            if (extractedTicker === centralTicker) continue;

            const cleanName = stripTrailingParenTicker(rawDisplay);

            if (/\b(credit fund|credit investors|specialty finance|income fund|capital bdc|lending corp|private credit|investment trust|etf|series trust)\b/i.test(cleanName)) {
                continue;
            }

            const adsh = String(src.adsh || '');
            const cikInt = paddedCik.replace(/^0+/, '');
            const idParts = String(h?._id || '').split(':');
            const docFile = idParts.length > 1 ? idParts[1] : '';

            const filingUrl = adsh
                ? (docFile
                    ? SEC_ARCHIVES_BASE + '/' + cikInt + '/' + adsh.replace(/-/g, '') + '/' + docFile
                    : SEC_ARCHIVES_BASE + '/' + cikInt + '/' + adsh.replace(/-/g, '') + '/' + adsh + '-index.html')
                : null;

// W runSecEftsPhraseQuery (wewnątrz pętli for (const h of hits), przed results.push):
            const rawHighlights = h?.highlight ? (Object.values(h.highlight).flat() as string[]) : [];
            const cleanSnippet = rawHighlights.length > 0
                ? String(rawHighlights[0]).replace(/<\/?em>/gi, '').replace(/\s+/g, ' ').trim().slice(0, 220)
                : '';

            results.push({
                name: cleanName || extractedTicker || paddedCik,
                ticker: extractedTicker,
                sic: sic0,
                form: src.form || '10-K',
                fileDate: src.file_date || '',
                filingUrl,
                snippet: cleanSnippet
            });


            if (results.length >= maxResults) break;
        }

        return results;
    } catch (err) {
        console.warn('[SPLC] EFTS query warning:', err);
        return [];
    }
}


async function fetchStrictBidirectionalReverse10K(
    companyShortName: string,
    companyLegalName: string,
    excludeCik: string,
    centralTicker: string
): Promise<{ supplierHits: any[]; customerHits: any[] }> {
    if (!companyShortName || companyShortName.length < 2) {
        return { supplierHits: [], customerHits: [] };
    }

    const endDate = new Date();
    const startDate = new Date();
    startDate.setMonth(endDate.getMonth() - 18);
    const startdt = startDate.toISOString().slice(0, 10);
    const enddt = endDate.toISOString().slice(0, 10);

    const legalClean = (companyLegalName || companyShortName).replace(/,/g, '').trim();
    const n = companyShortName;

    // Wyłącznie ścisłe frazy obsługiwane przez SEC EFTS (bez ~N)
const supplierPhraseQuery =
    `"${n} accounted for" OR "${legalClean} accounted for" OR ` +
    `"sales to ${n}" OR "revenue from ${n}" OR "revenues from ${n}" OR ` +
    `"shipments to ${n}" OR "supplied to ${n}" OR "delivered to ${n}" OR ` +
    `"leased to ${n}" OR "customers include ${n}" OR "customers such as ${n}" OR ` +
    `"customers, including ${n}" OR "sales to ${legalClean}"`;


    const customerPhraseQuery =
        `"suppliers include ${n}" OR "suppliers such as ${n}" OR "suppliers, including ${n}" OR ` +
        `"vendors such as ${n}" OR "vendors, including ${n}" OR "components from ${n}" OR ` +
        `"products from ${n}" OR "chips from ${n}" OR "semiconductors from ${n}" OR ` +
        `"processors from ${n}" OR "networking from ${n}" OR "storage from ${n}" OR ` +
        `"software from ${n}" OR "solutions from ${n}" OR "controllers from ${n}" OR ` +
        `"purchased from ${n}" OR "purchases from ${n}" OR "supplied by ${n}"`;

    const [rawSup, rawCust] = await Promise.all([
        runSecEftsPhraseQuery(supplierPhraseQuery, startdt, enddt, excludeCik, centralTicker, 12),
        runSecEftsPhraseQuery(customerPhraseQuery, startdt, enddt, excludeCik, centralTicker, 12)
    ]);

    const custKeys = new Set(rawCust.map(c => (c.ticker || c.name).toUpperCase()));
    const dedupedSup = rawSup.filter(s => !custKeys.has((s.ticker || s.name).toUpperCase()));

    return { supplierHits: dedupedSup, customerHits: rawCust };
}






function buildRefinedTypeScriptResult(
    blocks: { text: string; score: number }[],
    supplierHits: any[],
    customerHits: any[],
    centralTicker: string,
    centralShortName: string,
    centralFilingUrl: string | null
) {
    const direct = analyzeDirect10KSentencesTS(
        blocks,
        centralTicker,
        centralShortName.toLowerCase(),
        centralFilingUrl
    );

    const supMap = new Map<string, SplcNodeRaw>();
    const custMap = new Map<string, SplcNodeRaw>();

    for (const s of direct.directSuppliers) {
        supMap.set((s.ticker || s.name).toUpperCase(), s);
    }
    for (const c of direct.directCustomers) {
        const key = (c.ticker || c.name).toUpperCase();
        if (!supMap.has(key)) custMap.set(key, c);
    }

    for (const r of supplierHits) {
        const key = (r.ticker || r.name).toUpperCase();
        if (supMap.has(key) || custMap.has(key)) continue;
        supMap.set(key, {
            name: r.name,
            ticker: r.ticker,
            exposurePct: null,
            exposureNote: `Reports revenue exposure or sales to ${centralShortName} in its ${r.form} filing.`,
            criticality: 'medium',
            evidence: r.snippet || `SEC Reverse 10-K (${r.form} filed${r.fileDate})`,
            sourceType: 'REVERSE-10K',
            filingUrl: r.filingUrl
        });
    }

    for (const r of customerHits) {
        const key = (r.ticker || r.name).toUpperCase();
        if (custMap.has(key) || supMap.has(key)) continue;
        custMap.set(key, {
            name: r.name,
            ticker: r.ticker,
            exposurePct: null,
            exposureNote: `Cites ${centralShortName} as a component, hardware, or technology supplier in its ${r.form}.`,
            criticality: 'medium',
            evidence: r.snippet || `SEC Reverse 10-K (${r.form} filed ${r.fileDate})`,
            sourceType: 'REVERSE-10K',
            filingUrl: r.filingUrl
        });
    }

    const suppliers = Array.from(supMap.values());
    const customers = Array.from(custMap.values());

    return {
        suppliers,
        customers,
        unnamedConcentrations: direct.unnamedConcentrations,
        summary: `TS Engine (SEC 10-K + directional Reverse 10-K): identified ${suppliers.length} suppliers and ${customers.length} customers from annual filing disclosures.`
    };
}

// =========================================================
// --- KONTEKST BIZNESOWY YAHOO + DYNAMICZNY SCHEMAT AI  ---
// =========================================================

interface CandidateBusinessProfile {
    sector: string;
    industry: string;
    snippet: string;
}

// Brak jawnej adnotacji typu zwracanego chroni przed wycięciem podwójnego <<>> przy kopiowaniu
const candidateBioCache = new Map<string, CandidateBusinessProfile>();

async function fetchCandidateBusinessProfiles(tickers: string[], centralShortName: string) {
    const map = new Map<string, CandidateBusinessProfile>();
    const unique = Array.from(new Set(tickers.filter(Boolean).map(t => t.toUpperCase()))).slice(0, 14);
    if (unique.length === 0) return map;

    const needle = centralShortName.toLowerCase();
    const cachePrefix = `${needle}::`;
    const toFetch = unique.filter(tk => !candidateBioCache.has(cachePrefix + tk));

    const CHUNK = 5;
    for (let i = 0; i < toFetch.length; i += CHUNK) {
        const batch = toFetch.slice(i, i + CHUNK);
        await Promise.all(
            batch.map(async tk => {
                try {
                    const sum: any = await yahooFinance.quoteSummary(
                        tk,
                        { modules: ['assetProfile'] },
                        { validateResult: false }
                    );
                    const ap = sum?.assetProfile;
                    if (!ap) return;

                    const fullBio = String(ap.longBusinessSummary || '').replace(/\s+/g, ' ').trim();
                    const sentences = split10KSentencesSafe(fullBio);
                    const firstSent = sentences[0] || '';
                    const matchingSent = needle.length >= 3
                        ? sentences.find((s, idx) => idx > 0 && s.toLowerCase().includes(needle))
                        : '';

                    candidateBioCache.set(cachePrefix + tk, {
                        sector: String(ap.sector || ''),
                        industry: String(ap.industry || ''),
                        snippet: [firstSent, matchingSent].filter(Boolean).join(' ').slice(0, 340)
                    });
                } catch {}
            })
        );
    }

    for (const tk of unique) {
        const cached = candidateBioCache.get(cachePrefix + tk);
        if (cached) map.set(tk, cached);
    }
    return map;
}


function parseLlmJson(rawText: string): any {
    let stripped = (rawText || '').trim();
    if (stripped.startsWith('```json')) stripped = stripped.slice(7).trim();
    else if (stripped.startsWith('```')) stripped = stripped.slice(3).trim();
    if (stripped.endsWith('```')) stripped = stripped.slice(0, -3).trim();

    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('Model did not return valid JSON.');
    return JSON.parse(stripped.slice(start, end + 1));
}

function buildPerCandidateSchema(candidateIds: string[], allowExtraEntities = true) {
    const candProps: Record<string, any> = {};
    for (const id of candidateIds) {
        candProps[id] = {
            type: 'object',
            properties: {
                role: { type: 'string', enum: ['supplier', 'customer', 'exclude'] },
                criticality: { type: 'string', enum: ['high', 'medium', 'low'] },
                note: { type: 'string' }
            },
            required: ['role', 'criticality', 'note']
        };
    }

    const properties: Record<string, any> = {
        candidates: {
            type: 'object',
            properties: candProps,
            required: candidateIds
        },
        summary: { type: 'string' }
    };
    const required = ['candidates', 'summary'];

    if (allowExtraEntities) {
        properties.extraEntities = {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    name: { type: 'string' },
                    ticker: { anyOf: [{ type: 'string' }, { type: 'null' }] },
                    role: { type: 'string', enum: ['supplier', 'customer'] },
                    criticality: { type: 'string', enum: ['high', 'medium', 'low'] },
                    note: { type: 'string' }
                },
                required: ['name', 'ticker', 'role', 'criticality', 'note']
            }
        };
        required.push('extraEntities');
    }

    return { type: 'object', properties, required };
}


let localLlamaLoadPromise: Promise<{ llama: any; model: any }> | null = null;
let localLlamaQueue: Promise<any> = Promise.resolve();

function enqueueLlamaTask<T>(task: () => Promise<T>): Promise<T> {
    const next = localLlamaQueue.then(task, task);
    localLlamaQueue = next.catch(() => {});
    return next;
}

async function unloadLocalLlamaFromRam() {
    if (localLlamaIdleTimer) {
        clearTimeout(localLlamaIdleTimer);
        localLlamaIdleTimer = null;
    }
    localLlamaLoadPromise = null;
    try {
        if (localLlamaModel) {
            await localLlamaModel.dispose?.();
            localLlamaModel = null;
        }
        if (localLlamaInstance) {
            await localLlamaInstance.dispose?.();
            localLlamaInstance = null;
        }
    } catch (err) {
        console.warn('[SPLC] Error unloading Llama RAM:', err);
    }
    broadcastLlamaStatus({ stage: 'unloaded', message: 'Llama-3.2-3B unloaded from unified memory.' });
}

async function ensureLocalLlamaLoaded(): Promise<{ llama: any; model: any }> {
    if (localLlamaModel && localLlamaInstance) {
        touchLocalLlamaIdleTimer();
        return { llama: localLlamaInstance, model: localLlamaModel };
    }

    if (!localLlamaLoadPromise) {
        localLlamaLoadPromise = (async () => {
            const modelPath = await downloadLocalLlamaModelFile();
            broadcastLlamaStatus({
                stage: 'loading_ram',
                message: 'Loading Llama-3.2-3B into unified memory (Apple Metal)...'
            });

            const llamaModule = await importNodeLlamaCpp();
            const inst = await llamaModule.getLlama();
            try {
                const mdl = await inst.loadModel({ modelPath });
                localLlamaInstance = inst;
                localLlamaModel = mdl;
                touchLocalLlamaIdleTimer();
                return { llama: inst, model: mdl };
            } catch (err) {
                await inst.dispose?.().catch(() => {});
                throw err;
            }
        })().catch((err) => {
            localLlamaLoadPromise = null;
            throw err;
        });
    }

    return localLlamaLoadPromise;
}

async function runEmbeddedLlama3B(prompt: string, schema: any): Promise<string> {
    return enqueueLlamaTask(async () => {
        const { llama, model } = await ensureLocalLlamaLoaded();
        const llamaModule = await importNodeLlamaCpp();

        broadcastLlamaStatus({
            stage: 'inferring',
            message: 'Llama-3.2-3B analyzing supply chain relationships (Apple Metal)...'
        });

        const context = await model.createContext({
            contextSize: 3072,
            batchSize: 256
        });

        try {
            const grammar = await llama.createGrammarForJsonSchema(schema);
            const session = new llamaModule.LlamaChatSession({
                contextSequence: context.getSequence(),
                systemPrompt:
                    'You are a senior institutional equity research analyst building a Bloomberg SPLC supply chain breakdown. Write concise, concrete, institutional English descriptions based strictly on the provided business profiles and Form 10-K excerpts.'
            });

            const out = await session.prompt(prompt, {
                grammar,
                temperature: 0,
                seed: 42,
                repeatPenalty: {
                    penalty: 1.15,
                    lastTokens: 64
                },
                maxTokens: 1000
            });

            touchLocalLlamaIdleTimer();
            broadcastLlamaStatus({
                stage: 'ready',
                message: 'Llama-3.2-3B analysis complete.'
            });
            return out;
        } finally {
            await context.dispose();
        }
    });
}


async function callGeminiWithFallback(prompt: string, apiKey: string, preferredModel?: string): Promise<string> {
    const candidates = Array.from(
        new Set([
            preferredModel && !preferredModel.startsWith('Llama') ? preferredModel : 'gemini-2.5-flash',
            'gemini-2.5-flash',
            'gemma-4-31b-it'
        ])
    );

    let lastErr = '';
    for (const model of candidates) {
        const endpoint =
            GEMINI_API_BASE + '/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey);

        for (let attempt = 0; attempt < 2; attempt++) {
            const resp = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: { temperature: 0, responseMimeType: 'application/json' }
                })
            });

            if (resp.ok) {
                const json: any = await resp.json();
                return json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
            }

            const errTxt = await resp.text().catch(() => '');
            lastErr = `Gemini (${model}) HTTP ${resp.status}: ${errTxt.slice(0, 140)}`;

            if (resp.status === 503 && attempt === 0) {
                await new Promise(r => setTimeout(r, 1500));
                continue;
            }
            if (resp.status === 404 || resp.status === 503) break;
            throw new Error(lastErr);
        }
    }
    throw new Error(lastErr || 'Gemini API error.');
}

async function refineWithLlmEngine(
    ticker: string,
    companyName: string,
    shortName: string,
    blocks: { text: string; score: number }[],
    tsBaseline: ReturnType<typeof buildRefinedTypeScriptResult>,
    llmConfig: SplcLlmConfig
) {
    const combinedRaw = [
        ...tsBaseline.suppliers.slice(0, 10).map(n => ({ node: n, initialRole: 'supplier' as const })),
        ...tsBaseline.customers.slice(0, 10).map(n => ({ node: n, initialRole: 'customer' as const }))
    ];


    const tickersForBio = [
        ticker,
        ...combinedRaw.map(c => c.node.ticker).filter((t): t is string => Boolean(t))
    ];
    const bioMap = await fetchCandidateBusinessProfiles(tickersForBio, shortName);
    const centralBio = bioMap.get(ticker);

    const indexedCandidates = combinedRaw.map((item, idx) => ({
        id: `C${idx + 1}`,
        initialRole: item.initialRole,
        node: item.node,
        bio: item.node.ticker ? bioMap.get(item.node.ticker.toUpperCase()) : undefined
    }));

    const candidateIds = indexedCandidates.map(c => c.id);

    const allowExtra = llmConfig.provider !== 'local_llama';
    const dynamicSchema = buildPerCandidateSchema(candidateIds, allowExtra);


    const candidatesPromptBlock = indexedCandidates.length > 0
        ? indexedCandidates
              .map(c => {
                  const ind = c.bio?.industry ? ` | Industry: ${c.bio.industry}` : '';
                  const bioTxt = c.bio?.snippet ? `\n   Business profile: ${c.bio.snippet}` : '';
                  const evTxt = c.node.evidence && !c.node.evidence.startsWith('SEC Reverse')
                      ? `\n   10-K quote: ${c.node.evidence}`
                      : '';
                  return `[${c.id}] ${c.node.name} (Ticker: ${c.node.ticker || 'PRIVATE'}, Initial role: ${c.initialRole})${ind}${bioTxt}${evTxt}`;
              })
              .join('\n\n')
        : 'No pre-detected candidates.';

    const snippetBudget = llmConfig.provider === 'local_llama' ? 2800 : 10000;
    let snippetsText = '';
    for (const b of blocks) {
        if (snippetsText.length + b.text.length + 4 > snippetBudget) break;
        snippetsText += '- ' + b.text + '\n';
    }

    const centralContextLine = centralBio
        ? `Target sector & industry: ${centralBio.sector} — ${centralBio.industry}. Overview: ${centralBio.snippet}`
        : '';

    const extraTaskLine = allowExtra
        ? `2. If the FORM 10-K EXCERPTS below name additional material suppliers or customers not listed in [${candidateIds.join(', ')}], add them to "extraEntities" with a concrete English "note". Otherwise return "extraEntities": [].\n`
        : '';

    const prompt = `Target company: ${companyName} (${ticker}).
${centralContextLine}

TASK:
1. Evaluate EVERY candidate [${candidateIds.join(', ')}] using its business profile and ${companyName}'s Form 10-K excerpts:
   - Set "role": "supplier" (provides raw materials, APIs/biologics, licensing, manufacturing, foundry/OSAT, or components TO ${ticker}), "customer" (buys chips, hardware, software, or drugs FROM ${ticker}, acts as downstream commercialization partner, distributor, or spun-off buyer), or "exclude" (unrelated company, geographic name match like a city, or false positive with no operational supply-chain link to ${ticker}).
   - In "note", write ONE concise, concrete English sentence explaining specifically what products, technologies, or services this company supplies to or buys from ${companyName} (do NOT use generic boilerplate about SEC filings).
${extraTaskLine}3. In "summary", write 2–3 concise institutional English sentences summarizing ${companyName}'s supply chain structure and concentration risks (tailored strictly to ${centralBio?.industry || companyName}).

=== SEC & WEB CANDIDATES ===
${candidatesPromptBlock}

=== FORM 10-K EXCERPTS OF ${companyName} (${ticker}) ===
${snippetsText || 'No additional excerpts.'}`;


    let rawJsonText = '';

    if (llmConfig.provider === 'local_llama') {
        rawJsonText = await runEmbeddedLlama3B(prompt, dynamicSchema);
    } else if (llmConfig.provider === 'gemini') {
        const apiKey = (llmConfig.apiKey || process.env.GEMINI_API_KEY || '').trim();
        if (!apiKey) throw new Error('Missing Gemini API key.');
        const geminiPrompt =
            prompt +
            `\n\nReturn valid JSON: { "candidates": { "C1": { "role": "supplier|customer|exclude", "criticality": "high|medium|low", "note": "..." } }, "extraEntities": [{ "name": "...", "ticker": "...", "role": "supplier|customer", "criticality": "high|medium|low", "note": "..." }], "summary": "..." }`;
        rawJsonText = await callGeminiWithFallback(geminiPrompt, apiKey, llmConfig.model);
    } else if (llmConfig.provider === 'ollama') {
        const baseUrl = cleanUrlInput(llmConfig.baseUrl, DEFAULT_OLLAMA_URL);
        const model = llmConfig.model || 'llama3.2:3b';
        const resp = await fetch(baseUrl + '/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model,
                stream: false,
                format: dynamicSchema,
                options: { temperature: 0, num_ctx: 4096 },
                messages: [{ role: 'user', content: prompt }]
            })
        });
        if (!resp.ok) throw new Error(`Ollama HTTP ${resp.status}`);
        const json: any = await resp.json();
        rawJsonText = json?.message?.content || '';
    } else if (llmConfig.provider === 'openai') {
        const apiKey = (llmConfig.apiKey || process.env.OPENAI_API_KEY || '').trim();
        if (!apiKey) throw new Error('Missing OpenAI API key.');
        const baseUrl = cleanUrlInput(llmConfig.baseUrl, DEFAULT_OPENAI_URL);
        const model = llmConfig.model || 'gpt-4o-mini';
        const oaPrompt =
            prompt +
            `\n\nReturn JSON: { "candidates": { "C1": { "role": "supplier|customer|exclude", "criticality": "high|medium|low", "note": "..." } }, "extraEntities": [], "summary": "..." }`;
        const resp = await fetch(baseUrl + '/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + apiKey
            },
            body: JSON.stringify({
                model,
                temperature: 0,
                response_format: { type: 'json_object' },
                messages: [{ role: 'user', content: oaPrompt }]
            })
        });
        if (!resp.ok) throw new Error(`OpenAI API HTTP ${resp.status}`);
        const json: any = await resp.json();
        rawJsonText = json?.choices?.[0]?.message?.content || '';
    }

    const parsed = parseLlmJson(rawJsonText);
    const candDecisions = parsed?.candidates || {};

    const finalSuppliers: SplcNodeRaw[] = [];
    const finalCustomers: SplcNodeRaw[] = [];
    const usedKeys = new Set<string>();

    for (const c of indexedCandidates) {
        const dec = candDecisions[c.id];
        if (dec?.role === 'exclude') continue;

        const finalRole: 'supplier' | 'customer' =
            dec?.role === 'supplier' || dec?.role === 'customer' ? dec.role : c.initialRole;
        const cleanNote = String(dec?.note || dec?.notePl || '').trim();
        // Jeśli Llama w opisie sama przyznała, że brakuje powiązania, wykluczamy kartę
        if (/\b(no direct supply chain link|not specified in the provided|no operational supply[- ]chain link|unrelated)\b/i.test(cleanNote)) {
            continue;
        }
        const crit = ['high', 'medium', 'low'].includes(dec?.criticality)
            ? dec.criticality
            : c.node.criticality;

        const updatedNode: SplcNodeRaw = {
            ...c.node,
            exposureNote: cleanNote.length >= 12 ? cleanNote : c.node.exposureNote,
            criticality: crit
        };

        const key = (updatedNode.ticker || updatedNode.name).toUpperCase();
        if (usedKeys.has(key)) continue;
        usedKeys.add(key);

        if (finalRole === 'supplier') finalSuppliers.push(updatedNode);
        else finalCustomers.push(updatedNode);
    }

    if (llmConfig.provider !== 'local_llama' && Array.isArray(parsed?.extraEntities)) {
        for (const ex of parsed.extraEntities) {
            if (!ex?.name) continue;
            const nameStr = String(ex.name).trim();
            let tk = sanitizeTicker(ex.ticker);

            if (!tk) {
                const aliasHit = KNOWN_SUPPLY_CHAIN_ALIASES.find(a => a.pattern.test(nameStr));
                if (aliasHit?.ticker) tk = aliasHit.ticker;
            }
            if (!tk && splcCompanyList) {
                const cleanLow = cleanCompanyNameForSearch(nameStr).toLowerCase();
                const foundSec = splcCompanyList.find(s => s.cleanLower === cleanLow);
                if (foundSec) tk = foundSec.ticker;
            }
            if (tk === ticker) continue;

            const key = (tk || nameStr).toUpperCase();
            if (usedKeys.has(key)) continue;
            usedKeys.add(key);

            const extraNode: SplcNodeRaw = {
                name: nameStr,
                ticker: tk,
                exposurePct: null,
                exposureNote: String(ex.note || ex.notePl || '').trim(),
                criticality: (['high', 'medium', 'low'].includes(ex.criticality) ? ex.criticality : 'medium') as 'high' | 'medium' | 'low',
                evidence: '',
                sourceType: '10-K',
                filingUrl: null
            };

            if (ex.role === 'customer') finalCustomers.push(extraNode);
            else finalSuppliers.push(extraNode);
        }
    }

    const rawSummary = String(parsed?.summary || parsed?.summaryPl || '').trim();

    return {
        suppliers: finalSuppliers,
        customers: finalCustomers,
        unnamedConcentrations: tsBaseline.unnamedConcentrations,
        summary: rawSummary.length >= 25 ? rawSummary : tsBaseline.summary
    };
}

async function fetchBatchMarketMetrics(tickers: string[]): Promise<Record<string, any>> {
    const unique = Array.from(new Set(tickers.map(t => t.toUpperCase()).filter(Boolean)));
    if (unique.length === 0) return {};

    const out: Record<string, any> = {};
    try {
        const quotes = await yahooFinance.quote(unique);
        const arr = Array.isArray(quotes) ? quotes : [quotes];
        for (const q of arr) {
            if (!q?.symbol) continue;
            out[String(q.symbol).toUpperCase()] = {
                ticker: String(q.symbol).toUpperCase(),
                name: q.shortName || q.longName || q.symbol,
                price: q.regularMarketPrice ?? null,
                changePercent: q.regularMarketChangePercent ?? null,
                marketCap: q.marketCap ?? null,
                pe: q.trailingPE ?? q.forwardPE ?? null,
                currency: q.currency || 'USD'
            };
        }
    } catch (err) {
        console.warn('[SPLC] Batch yahooFinance.quote warning:', err);
    }
    return out;
}

ipcMain.handle('get-supply-chain', async (_event, params: { ticker: string; llmConfig?: SplcLlmConfig; forceRefresh?: boolean }) => {
    loadSplcDiskCacheOnce();

    const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
    if (!cleanTicker) return null;

    const llmConfig: SplcLlmConfig = params?.llmConfig || { provider: 'none' };
    const cacheKey = `${cleanTicker}_${llmConfig.provider}_${llmConfig.model || ''}`;
    const cached = splcCache.get(cacheKey);
    if (!params?.forceRefresh && cached && Date.now() - cached.ts < SPLC_CACHE_TTL) {
        return cached.data;
    }

    let companyName = cleanTicker;
    let cikPadded: string | null = null;
    let filingMeta: { form: string; filingDate: string; directUrl: string } | null = null;
    let blocks: { text: string; score: number }[] = [];
    let supplierHits: any[] = [];
    let customerHits: any[] = [];
    let secError: string | null = null;

    try {
        await ensureSplcCompanyIndex();
        cikPadded = await resolveSecCik(cleanTicker);

        if (cikPadded) {
            const cikInt = cikPadded.replace(/^0+/, '');
            const subUrl = SEC_SUBMISSIONS_BASE + '/CIK' + cikPadded + '.json';
            const subResp = await fetch(subUrl, { headers: SEC_HEADERS });

            if (subResp.ok) {
                const subJson: any = await subResp.json();
                companyName = subJson?.name || cleanTicker;

                const recent = subJson?.filings?.recent;
                if (recent && Array.isArray(recent.form)) {
                    for (let i = 0; i < recent.form.length; i++) {
                        const form = String(recent.form[i] || '');
                        if (form === '10-K' || form === '20-F' || form === '40-F') {
                            const accn = String(recent.accessionNumber?.[i] || '');
                            const primaryDoc = String(recent.primaryDocument?.[i] || '');
                            const filingDate = String(recent.filingDate?.[i] || '');
                            if (accn && primaryDoc) {
                                filingMeta = {
                                    form,
                                    filingDate,
                                    directUrl: SEC_ARCHIVES_BASE + '/' + cikInt + '/' + accn.replace(/-/g, '') + '/' + primaryDoc
                                };
                                break;
                            }
                        }
                    }
                }
            }

            const shortName = cleanCompanyNameForSearch(companyName, cleanTicker);
            const [htmlText, revData] = await Promise.all([
                filingMeta?.directUrl
                    ? fetch(filingMeta.directUrl, { headers: SEC_HEADERS }).then(r => (r.ok ? r.text() : '')).catch(() => '')
                    : Promise.resolve(''),
                fetchStrictBidirectionalReverse10K(shortName, companyName, cikPadded, cleanTicker)
            ]);

            if (htmlText) blocks = extractRelevant10KBlocks(htmlText, 15000);
            supplierHits = revData.supplierHits;
            customerHits = revData.customerHits;
        }
    } catch (err: any) {
        secError = err?.message || 'SEC EDGAR error';
        console.error('[SPLC] SEC error for ' + cleanTicker + ':', err);
    }

    const shortNameForTs = cleanCompanyNameForSearch(companyName, cleanTicker);
    const tsBaseline = buildRefinedTypeScriptResult(
        blocks,
        supplierHits,
        customerHits,
        cleanTicker,
        shortNameForTs,
        filingMeta?.directUrl || null
    );

    let llmError: string | null = secError;
    let finalExtracted = tsBaseline;

    // 1. Najpierw AI ocenia wyłącznie kandydatów z SEC 10-K / Reverse 10-K (raz!)
    if (llmConfig.provider !== 'none' && (blocks.length > 0 || supplierHits.length > 0 || customerHits.length > 0)) {
        try {
            finalExtracted = await refineWithLlmEngine(
                cleanTicker,
                companyName,
                shortNameForTs,
                blocks,
                tsBaseline,
                llmConfig
            );
        } catch (err: any) {
            llmError = err?.message || 'LLM engine error';
            console.error('[SPLC] LLM error:', err);
            finalExtracted = tsBaseline;
        }
    }

    // 2. ZAWSZE dociągamy maksimum dostawców i klientów z sieci (DDG + Bing -> top 3 strony)
    const existingKeys = new Set([
        ...finalExtracted.suppliers.map(s => (s.ticker || s.name).toUpperCase()),
        ...finalExtracted.customers.map(c => (c.ticker || c.name).toUpperCase())
    ]);

    const [webSupSnippets, webCustSnippets] = await Promise.all([
        fetchDuckDuckGoSnippets(`"${shortNameForTs}" major suppliers vendors supply chain`, 8),
        fetchDuckDuckGoSnippets(`"${shortNameForTs}" major customers clients list`, 8)
    ]);

    const [supDigest, custDigest] = await Promise.all([
        webSupSnippets.length > 0 ? fetchMultiPageWebDigest(webSupSnippets, 3, 3600) : Promise.resolve({ combinedText: '', primaryUrl: null }),
        webCustSnippets.length > 0 ? fetchMultiPageWebDigest(webCustSnippets, 3, 3600) : Promise.resolve({ combinedText: '', primaryUrl: null })
    ]);

    if (supDigest.combinedText) {
        let webSups: SplcNodeRaw[] = [];
        if (llmConfig.provider === 'local_llama' || llmConfig.provider === 'gemini') {
            webSups = await extractWebEntitiesWithLlm(
                companyName, cleanTicker, 'supplier', supDigest.combinedText, supDigest.primaryUrl, existingKeys, llmConfig
            );
        }
        if (webSups.length < 3) {
            const regexSups = extractEntitiesFromWebSnippets(
                [{ text: supDigest.combinedText, url: supDigest.primaryUrl }, ...webSupSnippets],
                'supplier', cleanTicker, shortNameForTs.toLowerCase(), existingKeys
            );
            regexSups.forEach(n => existingKeys.add((n.ticker || n.name).toUpperCase()));
            webSups.push(...regexSups);
        }
        finalExtracted.suppliers.push(...webSups);
    }

    if (custDigest.combinedText) {
        let webCusts: SplcNodeRaw[] = [];
        if (llmConfig.provider === 'local_llama' || llmConfig.provider === 'gemini') {
            webCusts = await extractWebEntitiesWithLlm(
                companyName, cleanTicker, 'customer', custDigest.combinedText, custDigest.primaryUrl, existingKeys, llmConfig
            );
        }
        if (webCusts.length < 3) {
            const regexCusts = extractEntitiesFromWebSnippets(
                [{ text: custDigest.combinedText, url: custDigest.primaryUrl }, ...webCustSnippets],
                'customer', cleanTicker, shortNameForTs.toLowerCase(), existingKeys
            );
            regexCusts.forEach(n => existingKeys.add((n.ticker || n.name).toUpperCase()));
            webCusts.push(...regexCusts);
        }
        finalExtracted.customers.push(...webCusts);
    }

    const peersRecs = await yahooFinance.recommendationsBySymbol(cleanTicker).catch(() => null);
    const peerTickers: string[] = (peersRecs?.recommendedSymbols || [])
        .slice(0, 6)
        .map((r: any) => String(r.symbol).toUpperCase());

    const allTickers = [
        ...(finalExtracted.suppliers.map(s => s.ticker).filter(Boolean) as string[]),
        ...(finalExtracted.customers.map(c => c.ticker).filter(Boolean) as string[]),
        ...peerTickers
    ];
    const marketMap = await fetchBatchMarketMetrics(allTickers);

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
        secAvailable: Boolean(cikPadded),
        filing: filingMeta,
        reverseHitsCount: supplierHits.length + customerHits.length,
        llmProviderUsed: llmError ? 'ts-fallback' : (llmConfig.provider === 'none' ? 'ts-sec' : llmConfig.provider),
        llmError,
        summary: finalExtracted.summary,
        unnamedConcentrations: finalExtracted.unnamedConcentrations,
        suppliers: enrich(finalExtracted.suppliers),
        customers: enrich(finalExtracted.customers),
        peers: peerTickers.map(tk => marketMap[tk] || { ticker: tk, name: tk, price: null, changePercent: null, marketCap: null, pe: null })
    };

    const hasResults = payload.suppliers.length > 0 || payload.customers.length > 0;
    if (!secError && !llmError && (hasResults || !cikPadded)) {
        splcCache.set(cacheKey, { ts: Date.now(), data: payload });
        persistSplcDiskCache();
    }
    return payload;
});


ipcMain.handle('get-supply-chain-quotes', async (_event, tickers: string[]) => {
    return fetchBatchMarketMetrics(Array.isArray(tickers) ? tickers : []);
});


async function fetchBingSnippets(query: string, maxItems = 8): Promise<{ text: string; url: string | null }[]> {
    try {
        const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&setlang=en`;
        const resp = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });
        if (!resp.ok) return [];

        const html = await resp.text();
        const $ = cheerio.load(html);
        const out: { text: string; url: string | null }[] = [];

        $('li.b_algo').each((_i, el) => {
            if (out.length >= maxItems) return;
            const title = $(el).find('h2 a').text().replace(/\s+/g, ' ').trim();
            const href = $(el).find('h2 a').attr('href') || '';
            const snippet = $(el).find('.b_caption p, .b_lineclamp2').text().replace(/\s+/g, ' ').trim();
            if (!href.startsWith('http') || /wikipedia\.org/i.test(href)) return;
            if (snippet.length > 25) {
                out.push({ text: `${title}. ${snippet}`, url: href });
            }
        });

        return out;
    } catch {
        return [];
    }
}

async function fetchDuckDuckGoSnippets(query: string, maxItems = 8): Promise<{ text: string; url: string | null }[]> {
    try {
        const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const resp = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept-Language': 'en-US,en;q=0.9'
            }
        });

        const out: { text: string; url: string | null }[] = [];
        if (resp.ok) {
            const html = await resp.text();
            const $ = cheerio.load(html);

            $('.result').each((_i, el) => {
                if (out.length >= maxItems) return;
                const title = $(el).find('.result__a').text().replace(/\s+/g, ' ').trim();
                const snippet = $(el).find('.result__snippet').text().replace(/\s+/g, ' ').trim();
                const rawHref = $(el).find('.result__a').attr('href') || '';

                const uddgMatch = rawHref.match(/[?&]uddg=([^&]+)/);
                const cleanUrl = uddgMatch ? decodeURIComponent(uddgMatch[1]) : (rawHref.startsWith('http') ? rawHref : null);

                if (cleanUrl && /wikipedia\.org/i.test(cleanUrl)) return;
                if (snippet.length > 30) {
                    out.push({ text: `${title}. ${snippet}`, url: cleanUrl });
                }
            });
        }

        // Gdy DuckDuckGo zablokuje zapytanie (CAPTCHA / 0 wyników), przełączamy na Bing
        if (out.length < 2) {
            const bingRes = await fetchBingSnippets(query, maxItems);
            const seenUrls = new Set(out.map(x => x.url));
            for (const b of bingRes) {
                if (!seenUrls.has(b.url)) out.push(b);
            }
        }

        return out.slice(0, maxItems);
    } catch (err) {
        console.warn('[SPLC] Web search fallback error:', err);
        return fetchBingSnippets(query, maxItems);
    }
}

async function fetchMultiPageWebDigest(
    snippets: { text: string; url: string | null }[],
    maxPages = 3,
    totalMaxChars = 3600
): Promise<{ combinedText: string; primaryUrl: string | null }> {
    const candidateUrls = snippets.map(s => s.url).filter((u): u is string => Boolean(u)).slice(0, 6);

    // Pobieramy strony równolegle (max 4s timeout w fetchWebPageDigest)
    const digests = await Promise.all(
        candidateUrls.map(async u => ({ url: u, text: await fetchWebPageDigest(u, 1400) }))
    );

    const working = digests.filter(d => d.text.length >= 100).slice(0, maxPages);
    let combined = '';

    for (const w of working) {
        const block = `\n${w.text}\n`;
        if (combined.length + block.length > totalMaxChars) break;
        combined += block;
    }

    // Dokładamy same snippety z wyszukiwarki, jeśli zostało miejsce w budżecie znaków
    for (const s of snippets) {
        const line = `- ${s.text}\n`;
        if (combined.length + line.length > totalMaxChars) break;
        combined += line;
    }

    return {
        combinedText: combined.trim(),
        primaryUrl: working[0]?.url || snippets[0]?.url || null
    };
}


function extractEntitiesFromWebSnippets(
    snippets: { text: string; url: string | null }[],
    role: 'supplier' | 'customer',
    centralTicker: string,
    centralShortLower: string,
    excludeKeys: Set<string>
): SplcNodeRaw[] {
    const found = new Map<string, SplcNodeRaw>();

    for (const s of snippets) {
                // Usuwa zapisy typu "(NASDAQ: SOFI)", "NYSE: UBER", żeby nie łapać giełd jako firm
        const cleanedText = s.text.replace(/\b(NASDAQ|NYSE|AMEX|OTC|TSX)\s*:\s*[A-Z0-9.-]+/gi, '');
        const lower = cleanedText.toLowerCase();

        // 1. Szybkie dopasowanie po Twoim słowniku KNOWN_SUPPLY_CHAIN_ALIASES
        for (const al of KNOWN_SUPPLY_CHAIN_ALIASES) {
            if (al.ticker === centralTicker) continue;
            if (!al.pattern.test(cleanedText)) continue;

            const key = (al.ticker || al.name).toUpperCase();
            if (excludeKeys.has(key) || found.has(key)) continue;

            found.set(key, {
                name: al.name,
                ticker: al.ticker,
                exposurePct: null,
                exposureNote: role === 'supplier'
                    ? 'Identified as a key supplier via web search.'
                    : 'Identified as a major customer/partner via web search.',
                criticality: 'medium',
                evidence: cleanedText.slice(0, 190),
                sourceType: 'WEB' as any,
                filingUrl: s.url
            });
        }

        // 2. Dopasowanie po pełnej liście SEC (z granicą słowa \b)
        if (splcCompanyList && found.size < 15) {
            for (const comp of splcCompanyList) {
                if (comp.ticker === centralTicker || comp.cleanLower === centralShortLower) continue;
                if (comp.cleanLower.length < 6 || !lower.includes(comp.cleanLower)) continue;

                // Odrzuca jednowyrazowe pospolite nazwy w snippetach z sieci (np. "people")
                const isSingleWord = !comp.cleanLower.includes(' ');
                if (isSingleWord && comp.cleanLower.length < 8) continue;

                const escaped = comp.cleanLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const match = cleanedText.match(new RegExp(`\\b${escaped}\\b`, 'i'));
                if (!match || match.index == null) continue;

                // Wymagaj wielkiej litery na początku dopasowania (odrzuca zwykłe rzeczowniki)
                if (!/^[A-Z]/.test(match[0])) continue;

                const before = cleanedText.slice(Math.max(0, match.index - 22), match.index);
                if (/\b(New|North|South|East|West|San|Santa|Los|Las|headquartered in|based in)\s+$/i.test(before)) continue;

                if (!new RegExp(`\\b${escaped}\\b`, 'i').test(s.text)) continue;

                const key = comp.ticker.toUpperCase();
                if (excludeKeys.has(key) || found.has(key)) continue;

                found.set(key, {
                    name: comp.name,
                    ticker: comp.ticker,
                    exposurePct: null,
                    exposureNote: role === 'supplier'
                        ? 'Identified as a key supplier via web search.'
                        : 'Identified as a major customer/partner via web search.',
                    criticality: 'medium',
                    evidence: s.text.slice(0, 190),
                    sourceType: 'WEB' as any,
                    filingUrl: s.url
                });
                if (found.size >= 15) break;
            }
        }
    }

    return Array.from(found.values()).slice(0, 15);
}


const yahooTickerResolveCache = new Map<string, string | null>();

async function resolveTickerViaYahoo(companyName: string): Promise<string | null> {
    const raw = (companyName || '').trim();
    if (!raw || raw.length < 2) return null;

    // 1. Najpierw błyskawiczny lookup po lokalnych aliasach (0 zapytań sieciowych)
    const aliasHit = KNOWN_SUPPLY_CHAIN_ALIASES.find(a => a.pattern.test(raw));
    if (aliasHit) return aliasHit.ticker;

    const cacheKey = raw.toLowerCase();
    if (yahooTickerResolveCache.has(cacheKey)) {
        return yahooTickerResolveCache.get(cacheKey)!;
    }

    try {
        const res: any = await yahooFinance.search(raw, { quotesCount: 4, newsCount: 0 });
        const quotes: any[] = Array.isArray(res?.quotes) ? res.quotes : [];

        // Szukamy wyłącznie akcji (EQUITY), odrzucamy ETF-y, fundusze i opcje
        const equity = quotes.find(q => q?.quoteType === 'EQUITY' && q?.symbol);
        const symbol = equity?.symbol ? String(equity.symbol).toUpperCase() : null;

        yahooTickerResolveCache.set(cacheKey, symbol);
        return symbol;
    } catch {
        yahooTickerResolveCache.set(cacheKey, null);
        return null;
    }
}

async function fetchWebPageDigest(url: string, maxChars = 2500): Promise<string> {
    if (!url || /\.(pdf|xlsx|zip|png|jpg)$/i.test(url)) return '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
        const resp = await fetch(url, {
            signal: controller.signal,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
                'Accept': 'text/html'
            }
        });
        if (!resp.ok) return '';

        const html = await resp.text();
        const $ = cheerio.load(html);
        $('script, style, noscript, nav, footer, header, form, aside, iframe, svg').remove();

        const lines: string[] = [];
        const seen = new Set<string>();

        const pushLine = (txt: string) => {
            const clean = txt.replace(/\s+/g, ' ').trim();
            if (clean.length < 15 || clean.length > 350) return;
            const key = clean.slice(0, 60).toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            lines.push(clean);
        };

        // 1. Wiersze tabel (np. TechDataPark: "Meta | Technology | USA | AI and data infrastructure")
        $('table tr').each((_i, tr) => {
            const cells = $(tr).find('th, td').map((_j, c) => $(c).text().replace(/\s+/g, ' ').trim()).get().filter(Boolean);
            if (cells.length >= 2) pushLine(cells.join(' | '));
        });

        // 2. Punkty list i kafelki (np. "NVIDIA — leader in GPU & AI Accelerators...")
        $('li, h3, h4, p').each((_i, el) => {
            if ($(el).find('li, p, table').length > 0) return;
            const t = $(el).text().replace(/\s+/g, ' ').trim();
            if (/\b(supplier|customer|client|leader in|foundry|cloud|manufactur|distribut|partner|criticality)\b/i.test(t) || t.includes('—')) {
                pushLine(t);
            }
        });

        let out = '';
        for (const l of lines) {
            if (out.length + l.length + 2 > maxChars) break;
            out += '- ' + l + '\n';
        }
        return out;
    } catch {
        return '';
    } finally {
        clearTimeout(timer);
    }
}

async function extractWebEntitiesWithLlm(
    companyName: string,
    centralTicker: string,
    role: 'supplier' | 'customer',
    pageText: string,
    sourceUrl: string | null,
    existingKeys: Set<string>,
    llmConfig: SplcLlmConfig
): Promise<SplcNodeRaw[]> {
    if (!pageText || pageText.length < 80) return [];

    const schema = {
        type: 'object',
        properties: {
            entities: {
                type: 'array',
                items: {
                    type: 'object',
                    properties: {
                        name: { type: 'string' },
                        note: { type: 'string' }
                    },
                    required: ['name', 'note']
                }
            }
        },
        required: ['entities']
    };

    const prompt = `Extract as many real company names as possible (up to 15) that are listed in the text below as ${role}s or key partners of ${companyName} (${centralTicker}).
Rules:
- Exclude ${companyName} itself, stock exchanges (NASDAQ/NYSE), news/data websites (CSIMarket, Zyberno, TechDataPark), cities, and generic words.
- For each company, write ONE concise English sentence in "note" explaining what it supplies to or buys from ${companyName}.

=== WEB SOURCES ===
${pageText}`;

    try {
        let raw = '';
        if (llmConfig.provider === 'local_llama') {
            raw = await runEmbeddedLlama3B(prompt, schema);
        } else if (llmConfig.provider === 'gemini') {
            const apiKey = (llmConfig.apiKey || process.env.GEMINI_API_KEY || '').trim();
            if (apiKey) raw = await callGeminiWithFallback(prompt + '\nReturn JSON: {"entities":[{"name":"...","note":"..."}]}', apiKey, llmConfig.model);
        } else {
            return [];
        }

        if (!raw) return [];
        const parsed = parseLlmJson(raw);
        const items: any[] = Array.isArray(parsed?.entities) ? parsed.entities.slice(0, 15) : [];

        // Równoległe rozwiązanie globalnych tickerów przez Yahoo Finance (w paczkach po 5)
        const out: SplcNodeRaw[] = [];
        for (let i = 0; i < items.length; i += 5) {
            const batch = items.slice(i, i + 5);
            const resolved = await Promise.all(
                batch.map(async (it) => {
                    const name = String(it?.name || '').trim();
                    if (!name || name.length < 2) return null;
                    if (/\b(nasdaq|nyse|csimarket|zyberno|techdatapark|wikipedia|reuters|bloomberg)\b/i.test(name)) return null;

                    const tk = await resolveTickerViaYahoo(name);
                    if (tk === centralTicker) return null;

                    const key = (tk || name).toUpperCase();
                    if (existingKeys.has(key)) return null;
                    existingKeys.add(key);

                    let host = 'web';
                    try { if (sourceUrl) host = new URL(sourceUrl).hostname.replace(/^www\./, ''); } catch {}

                    return {
                        name,
                        ticker: tk,
                        exposurePct: null,
                        exposureNote: String(it?.note || '').trim() || `Identified as a ${role} via web search.`,
                        criticality: 'medium' as const,
                        evidence: `Web source (${host})`,
                        sourceType: 'WEB' as const,
                        filingUrl: sourceUrl
                    };
                })
            );
            for (const r of resolved) if (r) out.push(r);
        }

        return out;
    } catch (err) {
        console.warn('[SPLC] Web LLM extraction failed:', err);
        return [];
    }
}

