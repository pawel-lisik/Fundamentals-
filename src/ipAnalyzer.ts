import { ipcMain } from 'electron';
import * as cheerio from 'cheerio';

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

export interface InvestorPreset {
    cik: string;
    name: string;
    manager: string;
    instType: string;
    style: string;
}

export const POPULAR_INVESTORS: InvestorPreset[] = [
    { cik: '0001067983', name: 'BERKSHIRE HATHAWAY INC', manager: 'Warren Buffett', instType: 'Conglomerate / Investment Holding', style: 'Value' },
    { cik: '0001336528', name: 'Pershing Square Capital Management, L.P.', manager: 'Bill Ackman', instType: 'Hedge Fund Manager', style: 'Concentrated Activist' },
    { cik: '0001037389', name: 'RENAISSANCE TECHNOLOGIES LLC', manager: 'Jim Simons (Quant)', instType: 'Hedge Fund Manager', style: 'Quantitative / Mixed' },
    { cik: '0001649339', name: 'Scion Asset Management, LLC', manager: 'Michael Burry', instType: 'Hedge Fund Manager', style: 'Deep Value / Contrarian' },
    { cik: '0001350694', name: 'Bridgewater Associates, LP', manager: 'Ray Dalio', instType: 'Hedge Fund Manager', style: 'Global Macro' },
    { cik: '0001536411', name: 'Duquesne Family Office LLC', manager: 'Stanley Druckenmiller', instType: 'Family Office', style: 'Macro / Growth' },
    { cik: '0001656456', name: 'Appaloosa LP', manager: 'David Tepper', instType: 'Hedge Fund Manager', style: 'Distressed / Value' },
    { cik: '0001061768', name: 'BAUPOST GROUP LLC/MA', manager: 'Seth Klarman', instType: 'Hedge Fund Manager', style: 'Value' },
    { cik: '0001040273', name: 'Third Point LLC', manager: 'Dan Loeb', instType: 'Hedge Fund Manager', style: 'Event-Driven / Activist' },
    { cik: '0001423053', name: 'CITADEL ADVISORS LLC', manager: 'Ken Griffin', instType: 'Hedge Fund Manager', style: 'Multi-Strategy' },
    { cik: '0001167483', name: 'TIGER GLOBAL MANAGEMENT LLC', manager: 'Chase Coleman', instType: 'Hedge Fund Manager', style: 'Growth / Tech' },
    { cik: '0001697748', name: 'ARK Investment Management LLC', manager: 'Cathie Wood', instType: 'Investment Advisor', style: 'Disruptive Growth' },
    { cik: '0001709323', name: 'Himalaya Capital Management LLC', manager: 'Li Lu', instType: 'Hedge Fund Manager', style: 'Value' },
    { cik: '0000783412', name: 'DAILY JOURNAL CORP', manager: 'Charlie Munger (Legacy)', instType: 'Investment Holding', style: 'Concentrated Value' }
];

interface RawHolding {
    key: string; // CUSIP|PUTCALL
    cusip: string;
    issuer: string;
    titleOfClass: string;
    putCall: 'SH' | 'CALL' | 'PUT';
    valueUsd: number;
    shares: number;
}

interface Parsed13FFiling {
    accessionNumber: string;
    form: string;
    filingDate: string;
    reportDate: string;
    quarterLabel: string;
    filingUrl: string;
    totalValueUsd: number;
    holdings: Map<string, RawHolding>;
}

interface SecurityMeta {
    ticker: string | null;
    sector: string;
    industry: string;
    marketCap: number | null;
    capBucket: 'Large Cap' | 'Mid Cap' | 'Small Cap' | 'Other';
}

const IP_CACHE_TTL = 30 * 60 * 1000; // 30 min
const ipProfileCache = new Map<string, { ts: number; data: any }>();
const cusipTickerCache = new Map<string, string | null>();
const tvMetaCache = new Map<string, { sector: string; industry: string; marketCap: number | null }>();
let secNameTickerMap: Map<string, string> | null = null;

function padCik(cik: string | number): string {
    return String(cik || '').replace(/\D/g, '').padStart(10, '0');
}

function normalizeIssuerName(name: string): string {
    return (name || '')
        .toUpperCase()
        .replace(/[^A-Z0-9 ]/g, ' ')
        .replace(/\b(INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|LIMITED|PLC|NV|SA|AG|LP|LLC|HOLDINGS?|HLDGS?|GROUP|GRP|CLASS|CL|COM|COMMON|NEW|DEL|THE|SHS|ORD|ADR|SPONS|SPONSORED|A|B|C)\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function toQuarterLabel(reportDate: string): string {
    const m = (reportDate || '').match(/^(\d{4})-(\d{2})/);
    if (!m) return reportDate || '—';
    const year = m[1];
    const month = parseInt(m[2], 10);
    const q = month <= 3 ? 'Q1' : month <= 6 ? 'Q2' : month <= 9 ? 'Q3' : 'Q4';
    return `${q} ${year}`;
}

function getCapBucket(mcap: number | null): 'Large Cap' | 'Mid Cap' | 'Small Cap' | 'Other' {
    if (mcap == null || !Number.isFinite(mcap) || mcap <= 0) return 'Other';
    if (mcap >= 10e9) return 'Large Cap';
    if (mcap >= 2e9) return 'Mid Cap';
    return 'Small Cap';
}

async function ensureSecNameTickerMap() {
    if (secNameTickerMap) return secNameTickerMap;
    secNameTickerMap = new Map();
    try {
        const resp = await fetch('https://www.sec.gov/files/company_tickers.json', { headers: SEC_HEADERS });
        if (!resp.ok) return secNameTickerMap;
        const json: Record<string, any> = await resp.json();
        for (const k in json) {
            const it = json[k];
            if (!it?.title || !it?.ticker) continue;
            const norm = normalizeIssuerName(String(it.title));
            const tk = String(it.ticker).toUpperCase();
            if (norm && !secNameTickerMap.has(norm)) {
                secNameTickerMap.set(norm, tk);
            }
        }
    } catch (err) {
        console.warn('[IP] Failed to load SEC company_tickers.json:', err);
    }
    return secNameTickerMap;
}

async function resolveTickersViaOpenFigi(cusips: string[]): Promise<void> {
    const missing = cusips.filter(c => c && !cusipTickerCache.has(c)).slice(0, 80);
    if (missing.length === 0) return;

    // Darmowy limit OpenFIGI: do 10 identyfikatorów na jedno zapytanie POST
    const CHUNK = 10;
    for (let i = 0; i < missing.length; i += CHUNK) {
        const batch = missing.slice(i, i + CHUNK);
        try {
            const resp = await fetch('https://api.openfigi.com/v3/mapping', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(batch.map(idValue => ({ idType: 'ID_CUSIP', idValue, exchCode: 'US' })))
            });

            if (!resp.ok) {
                if (resp.status === 429) break; // rate-limit -> przerywamy, resztę obsłuży nazwa SEC
                continue;
            }

            const arr: any[] = await resp.json();
            if (Array.isArray(arr)) {
                arr.forEach((entry, idx) => {
                    const cusip = batch[idx];
                    const list = Array.isArray(entry?.data) ? entry.data : [];
                    const preferred =
                        list.find((x: any) => x?.marketSector === 'Equity' && x?.securityType === 'Common Stock' && x?.ticker) ||
                        list.find((x: any) => x?.marketSector === 'Equity' && x?.ticker) ||
                        list[0];
                    const tk = preferred?.ticker ? String(preferred.ticker).toUpperCase().replace(/\s+/g, '-') : null;
                    cusipTickerCache.set(cusip, tk && /^[A-Z0-9.-]{1,8}$/.test(tk) ? tk : null);
                });
            }
        } catch {
            break;
        }
        if (i + CHUNK < missing.length) {
            await new Promise(r => setTimeout(r, 120));
        }
    }
}

async function fetchTradingViewMetaBatch(tickers: string[]): Promise<void> {
    const toFetch = Array.from(
        new Set(
            tickers
                .map(t => t.toUpperCase().trim())
                .filter(t => t && !tvMetaCache.has(t) && /^[A-Z0-9.-]{1,8}$/.test(t))
        )
    );
    if (toFetch.length === 0) return;

    // TradingView Scanner pozwala pobrać sektor, branżę i MCap dla setek tickerów w jednym zapytaniu
    const CHUNK = 150;
    for (let i = 0; i < toFetch.length; i += CHUNK) {
        const batch = toFetch.slice(i, i + CHUNK);
        const tvSymbols = batch.flatMap(tk => {
            const clean = tk.replace(/-/g, '.');
            return [`NYSE:${clean}`, `NASDAQ:${clean}`, `AMEX:${clean}`];
        });

        try {
            const resp = await fetch('https://scanner.tradingview.com/america/scan', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Origin': 'https://www.tradingview.com',
                    'Referer': 'https://www.tradingview.com/',
                    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'
                },
                body: JSON.stringify({
                    symbols: { tickers: tvSymbols },
                    columns: ['name', 'sector', 'industry', 'market_cap_basic']
                })
            });

            if (!resp.ok) continue;
            const json: any = await resp.json();
            for (const row of json?.data || []) {
                const d = row?.d || [];
                const tk = String(d[0] || '').toUpperCase();
                if (!tk) continue;
                const meta = {
                    sector: String(d[1] || 'Other'),
                    industry: String(d[2] || 'Other'),
                    marketCap: d[3] != null && Number.isFinite(Number(d[3])) ? Number(d[3]) : null
                };
                tvMetaCache.set(tk, meta);
                tvMetaCache.set(tk.replace(/\./g, '-'), meta);
            }
        } catch (err) {
            console.warn('[IP] TradingView meta batch error:', err);
        }
    }
}

async function fetchAndParse13FFiling(
    cikInt: string,
    filing: { accessionNumber: string; form: string; filingDate: string; reportDate: string }
): Promise<Parsed13FFiling | null> {
    const accnNoDashes = filing.accessionNumber.replace(/-/g, '');
    const baseDir = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}`;
    const indexUrl = `${baseDir}/index.json`;
    const filingUrl = `${baseDir}/${filing.accessionNumber}-index.html`;

    try {
        const idxResp = await fetch(indexUrl, { headers: SEC_HEADERS });
        if (!idxResp.ok) return null;
        const idxJson: any = await idxResp.json();
        const items: any[] = idxJson?.directory?.item || [];

        // Szukamy pliku XML z tabelą pozycji (pomijamy primary_doc.xml i pliki XSL)
        const xmlCandidates = items
            .filter(it => {
                const n = String(it?.name || '').toLowerCase();
                return n.endsWith('.xml') && !n.includes('primary_doc') && !n.includes('xsl');
            })
            .sort((a, b) => {
                const aScore = /info|table|13f/i.test(a.name) ? 1 : 0;
                const bScore = /info|table|13f/i.test(b.name) ? 1 : 0;
                if (aScore !== bScore) return bScore - aScore;
                return Number(b.size || 0) - Number(a.size || 0);
            });

        if (xmlCandidates.length === 0) return null;
        const xmlFile = xmlCandidates[0].name;

        const xmlResp = await fetch(`${baseDir}/${xmlFile}`, { headers: SEC_HEADERS });
        if (!xmlResp.ok) return null;
        const xmlText = await xmlResp.text();

        // Usuwamy prefiksy namespace (np. ns1:infoTable -> infoTable), bo różne fundusze używają różnych prefiksów XML
        const cleanXml = xmlText.replace(/<(\/?)[a-zA-Z0-9_-]+:/g, '<$1');
        const $ = cheerio.load(cleanXml, { xmlMode: true });

        const rowsRaw: { cusip: string; issuer: string; titleOfClass: string; putCall: 'SH' | 'CALL' | 'PUT'; rawVal: number; shares: number }[] = [];

        $('infoTable').each((_i, el) => {
            const $el = $(el);
            const issuer = $el.find('nameOfIssuer').first().text().replace(/\s+/g, ' ').trim();
            const titleOfClass = $el.find('titleOfClass').first().text().replace(/\s+/g, ' ').trim();
            const cusip = $el.find('cusip').first().text().trim().toUpperCase();
            const rawVal = parseFloat($el.find('value').first().text().replace(/,/g, '').trim());
            const shares = parseFloat($el.find('shrsOrPrnAmt sshPrnamt').first().text().replace(/,/g, '').trim());
            const pcRaw = $el.find('putCall').first().text().trim().toUpperCase();
            const putCall: 'SH' | 'CALL' | 'PUT' = pcRaw === 'CALL' ? 'CALL' : pcRaw === 'PUT' ? 'PUT' : 'SH';

            if (!cusip || !Number.isFinite(rawVal) || rawVal <= 0) return;
            rowsRaw.push({
                cusip,
                issuer: issuer || cusip,
                titleOfClass,
                putCall,
                rawVal,
                shares: Number.isFinite(shares) ? shares : 0
            });
        });

        if (rowsRaw.length === 0) return null;

        // Przed 2023-01-03 SEC raportował <value> w tysiącach USD; po tej dacie w pełnych USD.
        // Dodatkowa weryfikacja po medianie ceny na akcję zabezpiecza przed poprawkami w starszej skali.
        let valueMultiplier = filing.filingDate < '2023-01-03' ? 1000 : 1;
        if (valueMultiplier === 1) {
            const ratios = rowsRaw
                .filter(r => r.putCall === 'SH' && r.shares > 100)
                .slice(0, 40)
                .map(r => r.rawVal / r.shares)
                .sort((a, b) => a - b);
            if (ratios.length >= 3) {
                const medianPrice = ratios[Math.floor(ratios.length / 2)];
                if (medianPrice < 1.5) valueMultiplier = 1000;
            }
        }

        const holdings = new Map<string, RawHolding>();
        let totalValueUsd = 0;

        for (const r of rowsRaw) {
            const valUsd = r.rawVal * valueMultiplier;
            totalValueUsd += valUsd;
            const key = `${r.cusip}|${r.putCall}`;
            const existing = holdings.get(key);
            if (existing) {
                existing.valueUsd += valUsd;
                existing.shares += r.shares;
            } else {
                holdings.set(key, {
                    key,
                    cusip: r.cusip,
                    issuer: r.issuer,
                    titleOfClass: r.titleOfClass,
                    putCall: r.putCall,
                    valueUsd: valUsd,
                    shares: r.shares
                });
            }
        }

        return {
            accessionNumber: filing.accessionNumber,
            form: filing.form,
            filingDate: filing.filingDate,
            reportDate: filing.reportDate,
            quarterLabel: toQuarterLabel(filing.reportDate),
            filingUrl,
            totalValueUsd,
            holdings
        };
    } catch (err) {
        console.warn(`[IP] Failed to parse 13F ${filing.accessionNumber}:`, err);
        return null;
    }
}

export function registerIpHandlers(_deps: { yahooFinance: any }) {
    // 1. Wyszukiwanie inwestorów / funduszy 13F (popularne + SEC EDGAR EFTS)
    ipcMain.handle('ip-search-investors', async (_event, query: string) => {
        const q = String(query || '').trim();
        const qLow = q.toLowerCase();

        const localMatches = !q
            ? POPULAR_INVESTORS
            : POPULAR_INVESTORS.filter(
                  p =>
                      p.name.toLowerCase().includes(qLow) ||
                      p.manager.toLowerCase().includes(qLow) ||
                      p.cik.includes(q.replace(/\D/g, '') || '___')
              );

        if (!q || q.length < 2) {
            return localMatches;
        }

        // Jeśli użytkownik wpisał bezpośrednio numer CIK
        if (/^\d{4,10}$/.test(q)) {
            const padded = padCik(q);
            const exists = localMatches.some(m => m.cik === padded);
            if (!exists) {
                try {
                    const resp = await fetch(`https://data.sec.gov/submissions/CIK${padded}.json`, { headers: SEC_HEADERS });
                    if (resp.ok) {
                        const j: any = await resp.json();
                        return [
                            {
                                cik: padded,
                                name: j?.name || `CIK ${padded}`,
                                manager: 'SEC 13F Filer',
                                instType: 'Institutional Investment Manager',
                                style: '13F Filer'
                            },
                            ...localMatches
                        ];
                    }
                } catch {}
            }
            return localMatches;
        }

        // Live search w SEC EDGAR po raportach 13F-HR
        const remoteResults: InvestorPreset[] = [];
        try {
            const url = `https://efts.sec.gov/LATEST/search-index?forms=13F-HR&q=${encodeURIComponent(`"${q}"`)}`;
            const resp = await fetch(url, { headers: SEC_HEADERS });
            if (resp.ok) {
                const json: any = await resp.json();
                const hits: any[] = json?.hits?.hits || [];
                const seen = new Set(localMatches.map(m => m.cik));

                for (const hit of hits) {
                    const src = hit?._source || {};
                    const ciks: string[] = Array.isArray(src.ciks) ? src.ciks : [];
                    const names: string[] = Array.isArray(src.display_names) ? src.display_names : [];
                    if (!ciks[0]) continue;
                    const cik = padCik(ciks[0]);
                    if (seen.has(cik)) continue;
                    seen.add(cik);

                    const cleanName = String(names[0] || `CIK ${cik}`).replace(/\s*\(CIK\s*\d+\)\s*$/i, '').trim();
                    remoteResults.push({
                        cik,
                        name: cleanName,
                        manager: 'SEC 13F Filer',
                        instType: 'Institutional Investment Manager',
                        style: '13F Filer'
                    });
                    if (remoteResults.length >= 12) break;
                }
            }
        } catch (err) {
            console.warn('[IP] SEC EFTS search error:', err);
        }

        return [...localMatches, ...remoteResults].slice(0, 18);
    });

    // 2. Główny profil inwestora 13F (Summary + Holdings + Historical Breakdown)
    ipcMain.handle('ip-get-investor-profile', async (_event, params: { cik: string; quarters?: number; forceRefresh?: boolean }) => {
        const cikPadded = padCik(params?.cik || '0001067983');
        const cikInt = cikPadded.replace(/^0+/, '');
        const maxQuarters = Math.min(Math.max(Number(params?.quarters) || 6, 2), 10);

        const cacheKey = `${cikPadded}_${maxQuarters}`;
        const cached = ipProfileCache.get(cacheKey);
        if (!params?.forceRefresh && cached && Date.now() - cached.ts < IP_CACHE_TTL) {
            return cached.data;
        }

        try {
            const subResp = await fetch(`https://data.sec.gov/submissions/CIK${cikPadded}.json`, { headers: SEC_HEADERS });
            if (!subResp.ok) {
                return { error: `SEC EDGAR zwrócił błąd HTTP ${subResp.status} dla CIK ${cikPadded}.` };
            }

            const subJson: any = await subResp.json();
            const recent = subJson?.filings?.recent;
            if (!recent || !Array.isArray(recent.form)) {
                return { error: 'Brak zgłoszeń w SEC EDGAR dla tego podmiotu.' };
            }

            // Zbieramy unikalne kwartały (najnowszy 13F-HR dla każdego reportDate)
            const byReportDate = new Map<string, { accessionNumber: string; form: string; filingDate: string; reportDate: string }>();
            for (let i = 0; i < recent.form.length; i++) {
                const form = String(recent.form[i] || '').trim().toUpperCase();
                if (form !== '13F-HR') continue; // bierzemy główne raporty kwartalne (pomijamy częściowe korekty /A)
                const reportDate = String(recent.reportDate?.[i] || '').trim();
                const filingDate = String(recent.filingDate?.[i] || '').trim();
                const accessionNumber = String(recent.accessionNumber?.[i] || '').trim();
                if (!reportDate || !accessionNumber) continue;

                if (!byReportDate.has(reportDate)) {
                    byReportDate.set(reportDate, { accessionNumber, form, filingDate, reportDate });
                }
                if (byReportDate.size >= maxQuarters) break;
            }

            const targetFilings = Array.from(byReportDate.values()).sort((a, b) =>
                b.reportDate.localeCompare(a.reportDate)
            );

            if (targetFilings.length === 0) {
                return { error: `Podmiot ${subJson?.name || cikPadded} nie złożył raportów 13F-HR w SEC.` };
            }

            // Pobieramy raporty w kontrolowanych paczkach po 3 (limit SEC: 10 req/s)
            const parsedFilings: Parsed13FFiling[] = [];
            for (let i = 0; i < targetFilings.length; i += 3) {
                const chunk = targetFilings.slice(i, i + 3);
                const res = await Promise.all(chunk.map(f => fetchAndParse13FFiling(cikInt, f)));
                for (const p of res) {
                    if (p) parsedFilings.push(p);
                }
                if (i + 3 < targetFilings.length) {
                    await new Promise(r => setTimeout(r, 150));
                }
            }

            parsedFilings.sort((a, b) => b.reportDate.localeCompare(a.reportDate));
            const latest = parsedFilings[0];
            const prev = parsedFilings[1] || null;

            if (!latest) {
                return { error: 'Nie udało się sparsować tabeli XML najnowszego raportu 13F-HR.' };
            }

            // --- MAPOWANIE CUSIP / NAZWA -> TICKER ---
            const nameMap = await ensureSecNameTickerMap();

            // Zbieramy wszystkie pozycje z bieżącego i poprzedniego raportu
            const allKeys = new Set<string>([
                ...Array.from(latest.holdings.keys()),
                ...(prev ? Array.from(prev.holdings.keys()) : [])
            ]);

            // Sortujemy po wartości, żeby w pierwszej kolejności rozwiązać Top 80 pozycji przez OpenFIGI
            const sortedForLookup = Array.from(allKeys)
                .map(k => latest.holdings.get(k) || prev!.holdings.get(k)!)
                .sort((a, b) => b.valueUsd - a.valueUsd);

            const cusipsForOpenFigi: string[] = [];
            const resolvedTickers = new Map<string, string | null>();

            for (const h of sortedForLookup) {
                const normName = normalizeIssuerName(h.issuer);
                const fromSec = nameMap.get(normName) || null;
                if (fromSec) {
                    resolvedTickers.set(h.cusip, fromSec);
                } else if (cusipTickerCache.has(h.cusip)) {
                    resolvedTickers.set(h.cusip, cusipTickerCache.get(h.cusip) ?? null);
                } else {
                    cusipsForOpenFigi.push(h.cusip);
                }
            }

            await resolveTickersViaOpenFigi(cusipsForOpenFigi);
            for (const c of cusipsForOpenFigi) {
                resolvedTickers.set(c, cusipTickerCache.get(c) ?? null);
            }

            // Wzbogacenie o Sector / Industry / Market Cap z TradingView w jednym batchu
            const tickersToEnrich = Array.from(
                new Set(Array.from(resolvedTickers.values()).filter((t): t is string => Boolean(t)))
            );
            await fetchTradingViewMetaBatch(tickersToEnrich);

            const getMeta = (cusip: string): SecurityMeta => {
                const ticker = resolvedTickers.get(cusip) ?? null;
                const tv = ticker ? tvMetaCache.get(ticker) : null;
                const mcap = tv?.marketCap ?? null;
                return {
                    ticker,
                    sector: tv?.sector || 'Other',
                    industry: tv?.industry || 'Other',
                    marketCap: mcap,
                    capBucket: getCapBucket(mcap)
                };
            };

            // --- BUDOWA TABELI HOLDINGS + ACTIVITY (QoQ) ---
            const totalMv = latest.totalValueUsd || 1;
            const prevTotalMv = prev?.totalValueUsd ?? null;
            const mvDeltaTotal = prevTotalMv != null ? latest.totalValueUsd - prevTotalMv : null;

            const holdingsRows: any[] = [];
            const activityTotals = {
                increased: 0,
                decreased: 0,
                newBuy: 0,
                static: 0,
                soldOutCount: 0
            };

            for (const key of allKeys) {
                const cur = latest.holdings.get(key) || null;
                const old = prev ? prev.holdings.get(key) || null : null;
                const ref = cur || old!;
                const meta = getMeta(ref.cusip);

                const curVal = cur?.valueUsd ?? 0;
                const prevVal = old?.valueUsd ?? 0;
                const curShares = cur?.shares ?? 0;
                const prevShares = old?.shares ?? 0;

                let activity: 'New Buy' | 'Increased' | 'Decreased' | 'Static' | 'Sell Off';
                if (!prev) {
                    activity = 'Static';
                } else if (!old && cur) {
                    activity = 'New Buy';
                    activityTotals.newBuy += curVal;
                } else if (old && !cur) {
                    activity = 'Sell Off';
                    activityTotals.soldOutCount++;
                } else if (curShares > prevShares) {
                    activity = 'Increased';
                    activityTotals.increased += curVal;
                } else if (curShares < prevShares) {
                    activity = 'Decreased';
                    activityTotals.decreased += curVal;
                } else {
                    activity = 'Static';
                    activityTotals.static += curVal;
                }

                const mvDelta = prev ? curVal - prevVal : null;
                const sharesDelta = prev ? curShares - prevShares : null;
                const sharesDeltaPct = prev && prevShares > 0 ? ((curShares - prevShares) / prevShares) * 100 : null;
                const pctPort = (curVal / totalMv) * 100;

                holdingsRows.push({
                    key,
                    cusip: ref.cusip,
                    ticker: meta.ticker,
                    issuer: ref.issuer,
                    titleOfClass: ref.titleOfClass,
                    putCall: ref.putCall,
                    sector: meta.sector,
                    industry: meta.industry,
                    capBucket: meta.capBucket,
                    mv: curVal,
                    prevMv: prev ? prevVal : null,
                    mvDelta,
                    pctPort,
                    shares: curShares,
                    prevShares: prev ? prevShares : null,
                    sharesDelta,
                    sharesDeltaPct,
                    activity
                });
            }

            holdingsRows.sort((a, b) => b.mv - a.mv || Math.abs(b.mvDelta || 0) - Math.abs(a.mvDelta || 0));

            // --- AGREGACJA SEKTORÓW, BRANŻ I MARKET CAP ---
            const activeHoldings = holdingsRows.filter(h => h.activity !== 'Sell Off');

            const buildBreakdown = (field: 'sector' | 'industry' | 'capBucket') => {
                const map = new Map<string, { name: string; mv: number; prevMv: number; count: number }>();
                for (const h of holdingsRows) {
                    const name = h[field] || 'Other';
                    const entry = map.get(name) || { name, mv: 0, prevMv: 0, count: 0 };
                    entry.mv += h.mv;
                    entry.prevMv += h.prevMv ?? 0;
                    if (h.activity !== 'Sell Off') entry.count++;
                    map.set(name, entry);
                }
                return Array.from(map.values())
                    .filter(x => x.mv > 0)
                    .map(x => ({
                        name: x.name,
                        mv: x.mv,
                        pctPort: (x.mv / totalMv) * 100,
                        mvDelta: prev ? x.mv - x.prevMv : null,
                        count: x.count
                    }))
                    .sort((a, b) => b.mv - a.mv);
            };

            const sectorBreakdown = buildBreakdown('sector');
            const industryBreakdown = buildBreakdown('industry');
            const capBreakdown = buildBreakdown('capBucket');

            // --- HISTORIA WIELOKWARTALNA DO WYKRESU HISTORICAL BREAKDOWN ---
            const historyChrono = [...parsedFilings].reverse().map(f => {
                const secTotals: Record<string, number> = {};
                const capTotals: Record<string, number> = {};
                const fTotal = f.totalValueUsd || 1;

                f.holdings.forEach(h => {
                    const meta = getMeta(h.cusip);
                    secTotals[meta.sector] = (secTotals[meta.sector] || 0) + h.valueUsd;
                    capTotals[meta.capBucket] = (capTotals[meta.capBucket] || 0) + h.valueUsd;
                });

                const sectorPcts: Record<string, number> = {};
                for (const [k, v] of Object.entries(secTotals)) {
                    sectorPcts[k] = Number(((v / fTotal) * 100).toFixed(2));
                }

                const capPcts: Record<string, number> = {};
                for (const [k, v] of Object.entries(capTotals)) {
                    capPcts[k] = Number(((v / fTotal) * 100).toFixed(2));
                }

                return {
                    quarter: f.quarterLabel,
                    reportDate: f.reportDate,
                    filingDate: f.filingDate,
                    totalMvUsd: f.totalValueUsd,
                    holdingsCount: f.holdings.size,
                    sectorPcts,
                    capPcts
                };
            });

            // Metadane adresowe z SEC submissions
            const addrObj = subJson?.addresses?.business || subJson?.addresses?.mailing || {};
            const addressParts = [
                addrObj.street1,
                addrObj.street2,
                addrObj.city,
                addrObj.stateOrCountry,
                addrObj.zipCode
            ].filter(Boolean);

            const preset = POPULAR_INVESTORS.find(p => p.cik === cikPadded);

            const payload = {
                cik: cikPadded,
                name: subJson?.name || preset?.name || `CIK ${cikPadded}`,
                manager: preset?.manager || '',
                instType: preset?.instType || 'Institutional Investment Manager',
                style: preset?.style || '13F Filer',
                filerType: '13F-HR',
                currency: 'USD',
                website: subJson?.website || '',
                address: addressParts.join(', ') || '—',
                filingDate: latest.filingDate,
                reportDate: latest.reportDate,
                quarterLabel: latest.quarterLabel,
                prevReportDate: prev?.reportDate || null,
                prevQuarterLabel: prev?.quarterLabel || null,
                filingUrl: latest.filingUrl,
                totalMvUsd: latest.totalValueUsd,
                mvDeltaTotal,
                holdingsCount: activeHoldings.length,
                activityPct: {
                    increased: (activityTotals.increased / totalMv) * 100,
                    decreased: (activityTotals.decreased / totalMv) * 100,
                    newBuy: (activityTotals.newBuy / totalMv) * 100,
                    static: (activityTotals.static / totalMv) * 100,
                    soldOutCount: activityTotals.soldOutCount
                },
                sectorBreakdown,
                industryBreakdown,
                capBreakdown,
                history: historyChrono,
                holdings: holdingsRows
            };

            ipProfileCache.set(cacheKey, { ts: Date.now(), data: payload });
            return payload;
        } catch (err: any) {
            console.error(`[IP] Error loading investor profile for ${cikPadded}:`, err);
            return { error: err?.message || 'Błąd pobierania profilu inwestora z SEC EDGAR.' };
        }
    });
}
