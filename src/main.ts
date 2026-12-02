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

async function fetchFinvizRatings(ticker: string): Promise<any[]> {
    // Finviz obsługuje głównie spółki z giełd USA (pomijamy tickery z kropką np. .WA, .DE)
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

        $('table.js-table-ratings tbody tr, table.fullview-ratings-outer tr.styled-row').each((_i, tr) => {
            const tds = $(tr).find('td');
            if (tds.length < 5) return;

            const dateStr = $(tds[0]).text().trim();
            const actionStr = $(tds[1]).text().trim();
            const firmStr = $(tds[2]).text().trim();
            const ratingStr = $(tds[3]).text().trim();
            const priceStr = $(tds[4]).text().trim();

            const parsedDate = new Date(dateStr);
            if (!firmStr || isNaN(parsedDate.getTime())) return;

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
            yahooFinance.quoteSummary(cleanTicker, {
                modules: ['financialData', 'recommendationTrend', 'upgradeDowngradeHistory', 'price']
            }).catch(() => null),
            fetchFinvizRatings(cleanTicker)
        ]);

        const fd = summary?.financialData || {};
        const priceObj = summary?.price || {};
        const trendRaw = Array.isArray(summary?.recommendationTrend?.trend)
            ? summary.recommendationTrend.trend
            : [];
        const historyRaw = Array.isArray(summary?.upgradeDowngradeHistory?.history)
            ? summary.upgradeDowngradeHistory.history
            : [];

        const yahooHistory = historyRaw
            .map((item: any) => {
                let dt: Date | null = null;
                if (item.epochGradeDate instanceof Date) {
                    dt = item.epochGradeDate;
                } else if (typeof item.epochGradeDate === 'number') {
                    dt = new Date(item.epochGradeDate < 1e12 ? item.epochGradeDate * 1000 : item.epochGradeDate);
                } else if (item.epochGradeDate) {
                    dt = new Date(item.epochGradeDate);
                }
                if (!dt || isNaN(dt.getTime()) || !item.firm) return null;

                const curTarget = Number(item.currentPriceTarget);
                const prevTarget = Number(item.priorPriceTarget);

                return {
                    dateIso: dt.toISOString(),
                    firm: String(item.firm).trim(),
                    action: normalizeYahooAction(item.action),
                    fromGrade: String(item.fromGrade || '').trim(),
                    toGrade: String(item.toGrade || '').trim(),
                    bucket: classifyAnrGrade(item.toGrade || ''),
                    targetPrice: Number.isFinite(curTarget) && curTarget > 0 ? curTarget : null,
                    priorTargetPrice: Number.isFinite(prevTarget) && prevTarget > 0 ? prevTarget : null,
                    source: 'Yahoo'
                };
            })
            .filter(Boolean);

        // Scalenie targetów cenowych z Finviz do wpisów Yahoo (dopasowanie po firmie i dacie ±7 dni)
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
            name: priceObj.longName || priceObj.shortName || cleanTicker,
            currency: priceObj.currency || fd.financialCurrency || 'USD',
            lastPrice: priceObj.regularMarketPrice ?? fd.currentPrice ?? null,
            targetMean: fd.targetMeanPrice ?? null,
            targetMedian: fd.targetMedianPrice ?? null,
            targetHigh: fd.targetHighPrice ?? null,
            targetLow: fd.targetLowPrice ?? null,
            numberOfAnalysts: fd.numberOfAnalystOpinions ?? null,
            recommendationKey: fd.recommendationKey ?? null,
            recommendationMeanYahoo: fd.recommendationMean ?? null,
            trend: trendRaw.map((t: any) => ({
                period: t.period,
                strongBuy: Number(t.strongBuy || 0),
                buy: Number(t.buy || 0),
                hold: Number(t.hold || 0),
                sell: Number(t.sell || 0),
                strongSell: Number(t.strongSell || 0)
            })),
            history: mergedHistory
        };

        anrCache.set(cleanTicker, { ts: Date.now(), data: payload });
        return payload;
    } catch (err) {
        console.error(`Błąd pobierania Analyst Recommendations dla ${cleanTicker}:`, err);
        return null;
    }
});


