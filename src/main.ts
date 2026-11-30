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












