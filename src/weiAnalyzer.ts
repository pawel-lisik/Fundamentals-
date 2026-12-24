import { app, BrowserWindow, ipcMain } from 'electron';

import * as fs from 'fs';
import * as path from 'path';

export interface WeiHandlerDeps {
    yahooFinance: any;
}

export type WeiRegion = 'Americas' | 'EMEA' | 'Asia/Pacific';
export type WeiPeriod = '1M' | '3M' | 'YTD' | '1Y';
export type WeiTargetCurrency = 'USD' | 'EUR' | 'PLN';

const indexPeInFlight = new Map<string, Promise<IndexHistoricalPeResult>>();


interface WeiIndexDef {
    id: string;
    num: number;
    region: WeiRegion;
    name: string;
    yahooSymbol: string;
    tvSymbolset: string;
    currency: string;
    delayed?: boolean;
}

export interface WeiSparklineData {
    prevDay: number[];
    currDay: number[];
    prevClose: number | null;
}

export interface WeiIndexRow {
    id: string;
    num: number;
    region: WeiRegion;
    name: string;
    yahooSymbol: string;
    currency: string;
    delayed: boolean;
    value: number | null;
    netChg: number | null;
    pctChg: number | null;
    open: number | null;
    high: number | null;
    low: number | null;
    prevClose: number | null;
    marketTime: string;
    marketState: string;
    adv: number | null;
    dcl: number | null;
    vol10d: number | null;
    vol30d: number | null;
    periodReturnLocal: number | null;
    periodReturnCur: number | null;
    sparkline: WeiSparklineData;
}

export interface ImapStockItem {
    ticker: string;
    yahooTicker: string;
    name: string;
    exchange: string;
    sector: string;
    industry: string;
    price: number | null;
    changePct: number;
    marketCap: number;
    currency: string;
    // --- NOWE POLA DLA MEMB / MOV / ICS ---
    changeAbs: number | null;
    volume: number | null;
    shares: number | null;
    pe: number | null;
    revenue: number | null;
    revGrowth: number | null;
}


export interface ImapIndustryNode {
    name: string;
    returnPct: number;
    weightPct: number;
    count: number;
    marketCap: number;
    stocks: ImapStockItem[];
}

export interface ImapSectorNode {
    name: string;
    returnPct: number;
    weightPct: number;
    count: number;
    marketCap: number;
    industries: ImapIndustryNode[];
}


const INDEX_HIST_PE_URLS: Record<string, { url: string; proxyLabel: string }> = {
    // Americas
    DJI:    { url: 'https://worldperatio.com/index/dow-jones/',      proxyLabel: 'DIA (Dow Jones)' },
    SPX:    { url: 'https://worldperatio.com/index/sp-500/',         proxyLabel: 'SPY (S&P 500)' },
    IXIC:   { url: 'https://worldperatio.com/index/nasdaq-100/',     proxyLabel: 'QQQ (Nasdaq 100)' },
    RUT:    { url: 'https://worldperatio.com/index/russell-2000/',   proxyLabel: 'IWM (Russell 2000)' },
    TSX:    { url: 'https://worldperatio.com/area/canada/',          proxyLabel: 'EWC (MSCI Canada)' },
    IPC:    { url: 'https://worldperatio.com/area/mexico/',          proxyLabel: 'EWW (MSCI Mexico)' },
    IBOV:   { url: 'https://worldperatio.com/area/brazil/',          proxyLabel: 'EWZ (MSCI Brazil)' },

    // EMEA
    SX5E:   { url: 'https://worldperatio.com/area/europe/',          proxyLabel: 'Europe ETF proxy' },
    UKX:    { url: 'https://worldperatio.com/area/united-kingdom/',  proxyLabel: 'EWU (MSCI UK)' },
    CAC:    { url: 'https://worldperatio.com/area/france/',          proxyLabel: 'EWQ (MSCI France)' },
    DAX:    { url: 'https://worldperatio.com/area/germany/',         proxyLabel: 'EWG (MSCI Germany)' },
    IBEX:   { url: 'https://worldperatio.com/area/spain/',           proxyLabel: 'EWP (MSCI Spain)' },
    FTSEMIB:{ url: 'https://worldperatio.com/area/italy/',           proxyLabel: 'EWI (MSCI Italy)' },
    OMX:    { url: 'https://worldperatio.com/area/sweden/',          proxyLabel: 'EWD (MSCI Sweden)' },
    SMI:    { url: 'https://worldperatio.com/area/switzerland/',     proxyLabel: 'EWL (MSCI Switzerland)' },
    WIG20:  { url: 'https://worldperatio.com/area/poland/',          proxyLabel: 'EPOL (MSCI Poland)' },
    // MWIG40 i SWIG80 — brak odpowiednika ETF (zostaje bieżące P/E z TradingView)

    // Asia/Pacific
    NKY:    { url: 'https://worldperatio.com/area/japan/',           proxyLabel: 'EWJ (MSCI Japan)' },
    HSI:    { url: 'https://worldperatio.com/area/hong-kong/',       proxyLabel: 'EWH (MSCI Hong Kong)' },
    CSI300: { url: 'https://worldperatio.com/area/china/',           proxyLabel: 'MCHI (MSCI China)' },
    AS51:   { url: 'https://worldperatio.com/area/australia/',       proxyLabel: 'EWA (MSCI Australia)' }
};


const WEI_INDICES: WeiIndexDef[] = [
    // 1) Americas
    { id: 'DJI',    num: 11, region: 'Americas',     name: 'DOW JONES',     yahooSymbol: '^DJI',       tvSymbolset: 'SYML:DJ;DJI',         currency: 'USD' },
    { id: 'SPX',    num: 12, region: 'Americas',     name: 'S&P 500',       yahooSymbol: '^GSPC',      tvSymbolset: 'SYML:SP;SPX',         currency: 'USD', delayed: true },
    { id: 'IXIC',   num: 13, region: 'Americas',     name: 'NASDAQ',        yahooSymbol: '^IXIC',      tvSymbolset: 'SYML:NASDAQ;NDX',     currency: 'USD' },
    { id: 'RUT',    num: 14, region: 'Americas',     name: 'RUSSELL 2000',  yahooSymbol: '^RUT',       tvSymbolset: 'SYML:TVC;RUT',        currency: 'USD', delayed: true },
    { id: 'TSX',    num: 15, region: 'Americas',     name: 'S&P/TSX Comp',  yahooSymbol: '^GSPTSE',    tvSymbolset: 'SYML:TSX;TSX',        currency: 'CAD', delayed: true },
    { id: 'IPC',    num: 16, region: 'Americas',     name: 'S&P/BMV IPC',   yahooSymbol: '^MXX',       tvSymbolset: 'SYML:BMV;ME',         currency: 'MXN', delayed: true },
    { id: 'IBOV',   num: 17, region: 'Americas',     name: 'IBOVESPA',      yahooSymbol: '^BVSP',      tvSymbolset: 'SYML:BMFBOVESPA;IBOV',currency: 'BRL', delayed: true },

    // 2) EMEA
    { id: 'SX5E',   num: 21, region: 'EMEA',         name: 'Euro Stoxx 50', yahooSymbol: '^STOXX50E',  tvSymbolset: 'SYML:TVC;SX5E',       currency: 'EUR', delayed: true },
    { id: 'UKX',    num: 22, region: 'EMEA',         name: 'FTSE 100',      yahooSymbol: '^FTSE',      tvSymbolset: 'SYML:TVC;UKX',        currency: 'GBP', delayed: true },
    { id: 'CAC',    num: 23, region: 'EMEA',         name: 'CAC 40',        yahooSymbol: '^FCHI',      tvSymbolset: 'SYML:EURONEXT;PX1',   currency: 'EUR', delayed: true },
    { id: 'DAX',    num: 24, region: 'EMEA',         name: 'DAX',           yahooSymbol: '^GDAXI',     tvSymbolset: 'SYML:XETR;DAX',       currency: 'EUR', delayed: true },
    { id: 'IBEX',   num: 25, region: 'EMEA',         name: 'IBEX 35',       yahooSymbol: '^IBEX',      tvSymbolset: 'SYML:BME;IBC',        currency: 'EUR', delayed: true },
    { id: 'FTSEMIB',num: 26, region: 'EMEA',         name: 'FTSE MIB',      yahooSymbol: 'FTSEMIB.MI', tvSymbolset: 'SYML:MIL;FTSEMIB',    currency: 'EUR', delayed: true },
    { id: 'OMX',    num: 27, region: 'EMEA',         name: 'OMX STKH30',    yahooSymbol: '^OMX',       tvSymbolset: 'SYML:OMXSTO;OMXS30',  currency: 'SEK' },
    { id: 'SMI',    num: 28, region: 'EMEA',         name: 'SWISS MKT',     yahooSymbol: '^SSMI',      tvSymbolset: 'SYML:SIX;SMI',        currency: 'CHF', delayed: true },
    { id: 'WIG20',  num: 29, region: 'EMEA',         name: 'WIG20',         yahooSymbol: 'WIG20.WA',   tvSymbolset: 'SYML:GPW;WIG20',      currency: 'PLN', delayed: true },
    { id: 'MWIG40', num: 30, region: 'EMEA',         name: 'mWIG40',        yahooSymbol: 'MWIG40.WA',  tvSymbolset: 'SYML:GPW;MWIG40',     currency: 'PLN', delayed: true },
    { id: 'SWIG80', num: 31, region: 'EMEA',         name: 'sWIG80',        yahooSymbol: 'SWIG80.WA',  tvSymbolset: 'SYML:GPW;SWIG80',     currency: 'PLN', delayed: true },

    // 3) Asia/Pacific (numery przesunięte od 41)
    { id: 'NKY',    num: 41, region: 'Asia/Pacific', name: 'NIKKEI',        yahooSymbol: '^N225',      tvSymbolset: 'SYML:TVC;NI225',      currency: 'JPY', delayed: true },
    { id: 'HSI',    num: 42, region: 'Asia/Pacific', name: 'HANG SENG',     yahooSymbol: '^HSI',       tvSymbolset: 'SYML:HSI;HSI',        currency: 'HKD', delayed: true },
    { id: 'CSI300', num: 43, region: 'Asia/Pacific', name: 'CSI 300',       yahooSymbol: '000300.SS',  tvSymbolset: 'SYML:SSE;000300',     currency: 'CNY', delayed: true },
    { id: 'AS51',   num: 44, region: 'Asia/Pacific', name: 'S&P/ASX 200',   yahooSymbol: '^AXJO',      tvSymbolset: 'SYML:ASX;XJO',        currency: 'AUD' }
];


// Mapowanie giełd TradingView -> sufiksy Yahoo Finance (dla klikania w spółkę z IMAP)
const TV_EXCHANGE_TO_YAHOO_SUFFIX: Record<string, string> = {
    XETR: '.DE',
    FWB: '.F',
    LSE: '.L',
    EURONEXT: '.PA',
    MIL: '.MI',
    BME: '.MC',
    SIX: '.SW',
    OMXSTO: '.ST',
    GPW: '.WA',
    TSX: '.TO',
    BMV: '.MX',
    BMFBOVESPA: '.SA',
    TSE: '.T',
    HKEX: '.HK',
    SSE: '.SS',
    SZSE: '.SZ',
    ASX: '.AX'
};

// Kursy FX do USD: wartość oznacza ile USD kosztuje 1 jednostka waluty (lub invert=true gdy para to USDXXX=X)
const FX_TO_USD: Record<string, { symbol: string; invert: boolean }> = {
    EUR: { symbol: 'EURUSD=X', invert: false },
    GBP: { symbol: 'GBPUSD=X', invert: false },
    AUD: { symbol: 'AUDUSD=X', invert: false },
    CAD: { symbol: 'USDCAD=X', invert: true },
    MXN: { symbol: 'USDMXN=X', invert: true },
    BRL: { symbol: 'USDBRL=X', invert: true },
    SEK: { symbol: 'USDSEK=X', invert: true },
    CHF: { symbol: 'USDCHF=X', invert: true },
    PLN: { symbol: 'USDPLN=X', invert: true },
    JPY: { symbol: 'USDJPY=X', invert: true },
    HKD: { symbol: 'USDHKD=X', invert: true },
    CNY: { symbol: 'USDCNY=X', invert: true }
};

const OVERVIEW_CACHE_TTL = 3 * 60 * 1000; // 3 min
const HIST_CACHE_TTL = 15 * 60 * 1000;    // 15 min
const IMAP_CACHE_TTL = 3 * 60 * 1000;     // 3 min

const overviewCache = new Map<string, { ts: number; data: any }>();
const dailyHistCache = new Map<string, { ts: number; points: { date: string; close: number }[] }>();
const intradayCache = new Map<string, { ts: number; data: WeiSparklineData }>();
const constituentsCache = new Map<string, { ts: number; stocks: ImapStockItem[] }>();



export interface IndexPePoint {
    date: string; // YYYY-MM-DD
    pe: number;
}

export interface IndexHistoricalPeResult {
    indexId: string;
    yahooSymbol: string;
    proxyLabel: string | null;
    sourceUrl: string | null;
    currentPe: number | null;
    avgPe: number | null;
    points: IndexPePoint[];
}

const INDEX_PE_CACHE_TTL = 24 * 60 * 60 * 1000; // 24h
const indexPeCache = new Map<string, { ts: number; data: IndexHistoricalPeResult }>();
let indexPeDiskLoaded = false;

function getIndexPeCachePath(): string {
    return path.join(app.getPath('userData'), 'index-pe-cache-v3.json');
}

function loadIndexPeDiskCacheOnce() {
    if (indexPeDiskLoaded) return;
    indexPeDiskLoaded = true;
    try {
        const p = getIndexPeCachePath();
        if (!fs.existsSync(p)) return;
        const raw = JSON.parse(fs.readFileSync(p, 'utf-8'));
        for (const [k, v] of Object.entries(raw || {})) {
            const entry = v as { ts: number; data: IndexHistoricalPeResult };
            if (entry?.ts && entry?.data && Date.now() - entry.ts < INDEX_PE_CACHE_TTL) {
                indexPeCache.set(k, entry);
            }
        }
    } catch (err) {
        console.warn('[WEI PE] Błąd odczytu cache dyskowego:', err);
    }
}

function persistIndexPeDiskCache() {
    try {
        const obj: Record<string, any> = {};
        indexPeCache.forEach((val, key) => { obj[key] = val; });
        fs.writeFileSync(getIndexPeCachePath(), JSON.stringify(obj), 'utf-8');
    } catch (err) {
        console.warn('[WEI PE] Błąd zapisu cache dyskowego:', err);
    }
}

function calcIndexWeightedPe(stocks: ImapStockItem[]): number | null {
    let totalCap = 0;
    let validCap = 0;
    let impliedEarnings = 0;

    for (const s of stocks || []) {
        if (!Number.isFinite(s.marketCap) || s.marketCap <= 1) continue;
        totalCap += s.marketCap;
        if (s.pe != null && Number.isFinite(s.pe) && s.pe > 0) {
            validCap += s.marketCap;
            impliedEarnings += s.marketCap / s.pe;
        }
    }
    if (totalCap <= 0 || validCap / totalCap < 0.5 || impliedEarnings <= 0) return null;
    return validCap / impliedEarnings;
}

function normalizePeDate(raw: any): string | null {
    if (raw == null) return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
        const ms = raw > 1e11 ? raw : raw > 1e8 ? raw * 1000 : null;
        if (!ms) return null;
        const d = new Date(ms);
        return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }
    const s = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    if (/^\d{4}-\d{2}$/.test(s)) return `${s}-01`;
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function sanitizePePoints(rawPairs: Array<{ date: any; pe: any }>): IndexPePoint[] {
    const byDate = new Map<string, number>();
    for (const item of rawPairs) {
        const date = normalizePeDate(item.date);
        const pe = Number(item.pe);
        if (!date || !Number.isFinite(pe) || pe <= 0 || pe > 200) continue;
        byDate.set(date, Number(pe.toFixed(2)));
    }
    return Array.from(byDate.entries())
        .map(([date, pe]) => ({ date, pe }))
        .sort((a, b) => a.date.localeCompare(b.date));
}

function extractPePairsFromJson(node: any, depth = 0): Array<{ date: any; pe: any }> {
    if (!node || depth > 6) return [];

    if (Array.isArray(node)) {
        if (node.length > 20) {
            // 1. Tablica par [timestamp/date, pe]
            if (Array.isArray(node[0]) && node[0].length >= 2) {
                const pairs = node.map((item: any) => ({ date: item?.[0], pe: item?.[1] }));
                if (sanitizePePoints(pairs).length > 20) return pairs;
            }
            // 2. Tablica obiektów { date/x/t, pe/y/value }
            if (typeof node[0] === 'object' && node[0] !== null && !Array.isArray(node[0])) {
                const pairs = node.map((item: any) => ({
                    date: item.date ?? item.x ?? item.t ?? item.time ?? item.timestamp,
                    pe: item.pe ?? item.pe_ratio ?? item.ratio ?? item.y ?? item.value
                }));
                if (sanitizePePoints(pairs).length > 20) return pairs;
            }
        }
        for (const el of node) {
            if (typeof el === 'object' && el !== null) {
                const found = extractPePairsFromJson(el, depth + 1);
                if (found.length > 20) return found;
            }
        }
        return [];
    }

    if (typeof node === 'object') {
        // 3. Obiekt z osobnymi tablicami dat i wartości (np. { dates: [...], pe: [...] })
        const keys = Object.keys(node);
        const dateKey = keys.find(k => /^(dates?|labels?|x|times?|timestamps?)$/i.test(k) && Array.isArray(node[k]) && node[k].length > 20);
        const valKey = keys.find(k => /^(pe|pe_?ratio|values?|y|data|series)$/i.test(k) && Array.isArray(node[k]) && node[k].length > 20);
        if (dateKey && valKey && node[dateKey].length === node[valKey].length) {
            const pairs = node[dateKey].map((d: any, i: number) => ({ date: d, pe: node[valKey][i] }));
            if (sanitizePePoints(pairs).length > 20) return pairs;
        }

        for (const k of keys) {
            const v = node[k];
            if (typeof v === 'object' && v !== null) {
                const found = extractPePairsFromJson(v, depth + 1);
                if (found.length > 20) return found;
            }
        }
    }
    return [];
}



function extractJsArrayLiteral(text: string, varPattern: RegExp): string | null {
    const m = varPattern.exec(text);
    if (!m) return null;
    const startIdx = text.indexOf('[', m.index);
    if (startIdx === -1) return null;

    let depth = 0;
    for (let i = startIdx; i < text.length; i++) {
        const ch = text[i];
        if (ch === '[') depth++;
        else if (ch === ']') {
            depth--;
            if (depth === 0) return text.slice(startIdx, i + 1);
        }
    }
    return null;
}

function extractPePairsFromText(text: string): Array<{ date: any; pe: any }> {
    const out: Array<{ date: any; pe: any }> = [];
    let m: RegExpExecArray | null;

    // 0. WorldPERatio: wytnij WYŁĄCZNIE tablicę detailPE_data (bez kolejnych serii w skrypcie)
    const peArrayLiteral =
        extractJsArrayLiteral(text, /\b(?:detailPE_data|pe_data|peData)\s*=\s*\[/i) ||
        extractJsArrayLiteral(text, /\b[a-z0-9_]*pe[a-z0-9_]*\s*=\s*\[\s*\[\s*Date\.UTC\(/i);

    if (peArrayLiteral) {
        const utcRe = /\[\s*Date\.UTC\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})[^)]*\)\s*,\s*(\d{1,3}(?:\.\d+)?)\s*(?:,|\])/g;
        while ((m = utcRe.exec(peArrayLiteral)) !== null) {
            const y = Number(m[1]);
            const mo = String(Number(m[2]) + 1).padStart(2, '0');
            const d = String(Number(m[3])).padStart(2, '0');
            out.push({ date: `${y}-${mo}-${d}`, pe: Number(m[4]) });
        }
        if (out.length > 20) return out;
    }

    // 1. Google Charts: [new Date(2025, 11, 23), 22.42]
    const gDateRe = /\[\s*new\s+Date\(\s*(\d{4})\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})[^)]*\)\s*,\s*(\d{1,3}(?:\.\d+)?)/g;
    while ((m = gDateRe.exec(text)) !== null) {
        const y = Number(m[1]);
        const mo = String(Number(m[2]) + 1).padStart(2, '0');
        const d = String(Number(m[3])).padStart(2, '0');
        out.push({ date: `${y}-${mo}-${d}`, pe: Number(m[4]) });
    }
    if (out.length > 20) return out;

    // 2. Pary timestamp ms: [1704067200000, 22.42]
    const msRe = /\[\s*(1\d{11,12})\s*,\s*(\d{1,3}(?:\.\d+)?)\s*(?:,|\])/g;
    while ((m = msRe.exec(text)) !== null) {
        out.push({ date: Number(m[1]), pe: Number(m[2]) });
    }
    if (out.length > 20) return out;

    // 3. Pary z datą tekstową: ["2025-12-23", 22.42]
    const pairDateRe = /\[\s*["'](\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})["']\s*,\s*(\d{1,3}(?:\.\d+)?)/g;
    while ((m = pairDateRe.exec(text)) !== null) {
        out.push({ date: m[1].replace(/\//g, '-'), pe: Number(m[2]) });
    }
    return out;
}



async function scrapeWorldPeRatioViaHiddenWindow(url: string): Promise<IndexPePoint[]> {
    try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 8000);
        const resp = await fetch(url, {
            signal: ctrl.signal,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
            }
        });
        clearTimeout(t);
        if (!resp.ok) {
            console.log(`[WEI PE] fetch ${url} -> HTTP ${resp.status}`);
            return [];
        }

        const html = await resp.text();
        const pts = sanitizePePoints(extractPePairsFromText(html));

        if (pts.length > 20) {
            console.log(`[WEI PE] (fetch) ${url} -> ${pts.length} pkt (ostatnie: ${pts[pts.length - 1].date} = ${pts[pts.length - 1].pe})`);
            return pts;
        }

        // Diagnostyka: pokaż największy blok <script> lub <svg>/<canvas>, żeby zobaczyć dokładny format danych
        const scripts = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi))
            .map(m => m[1] || '')
            .sort((a, b) => b.length - a.length);
        const topScript = scripts[0] || '';
        const canvasCount = (html.match(/<canvas\b/gi) || []).length;
        const svgCount = (html.match(/<svg\b/gi) || []).length;
        const idxPe = html.search(/2025-|2026-|new Date\(|arrayToDataTable|Chart\(|plotly|apexcharts|echarts/i);
        const sample = idxPe >= 0 ? html.slice(Math.max(0, idxPe - 120), idxPe + 350).replace(/\s+/g, ' ') : '';

        console.log(
            `[WEI PE] 0 pkt z ${url} (len=${html.length}, scripts=${scripts.length}, maxScript=${topScript.length}, canvas=${canvasCount}, svg=${svgCount})\n` +
            `[WEI PE] TOP SCRIPT HEAD: ${topScript.slice(0, 350).replace(/\s+/g, ' ')}\n` +
            `[WEI PE] SAMPLE: ${sample}`
        );
        return [];
    } catch (e: any) {
        console.warn(`[WEI PE] fetch error (${url}):`, e?.message || e);
        return [];
    }
}






function calcAnnualizedVol(closes: number[], windowDays: number): number | null {
    if (closes.length < windowDays + 1) return null;
    const slice = closes.slice(-(windowDays + 1));
    const rets: number[] = [];
    for (let i = 1; i < slice.length; i++) {
        if (slice[i - 1] > 0 && slice[i] > 0) {
            rets.push(Math.log(slice[i] / slice[i - 1]));
        }
    }
    if (rets.length < Math.max(5, Math.floor(windowDays * 0.7))) return null;
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (rets.length - 1);
    return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

function getPeriodCutoffDate(period: WeiPeriod): string {
    const d = new Date();
    if (period === '1M') d.setMonth(d.getMonth() - 1);
    else if (period === '3M') d.setMonth(d.getMonth() - 3);
    else if (period === '1Y') d.setFullYear(d.getFullYear() - 1);
    else if (period === 'YTD') return `${d.getFullYear()}-01-01`;
    return d.toISOString().slice(0, 10);
}

function calcPeriodReturn(points: { date: string; close: number }[], period: WeiPeriod, latestOverride?: number | null): number | null {
    if (!points || points.length < 2) return null;
    const cutoff = getPeriodCutoffDate(period);

    let basePoint = points[0];
    for (let i = points.length - 1; i >= 0; i--) {
        if (points[i].date <= cutoff) {
            basePoint = points[i];
            break;
        }
    }

    const endVal = latestOverride != null && Number.isFinite(latestOverride)
        ? latestOverride
        : points[points.length - 1].close;

    if (!basePoint || basePoint.close <= 0 || !Number.isFinite(endVal)) return null;
    return ((endVal - basePoint.close) / basePoint.close) * 100;
}

async function fetchDailyHistory(yahooFinance: any, symbol: string, forceRefresh = false): Promise<{ date: string; close: number }[]> {
    const cached = dailyHistCache.get(symbol);
    if (!forceRefresh && cached && Date.now() - cached.ts < HIST_CACHE_TTL) {
        return cached.points;
    }

    try {
        const end = new Date();
        const start = new Date();
        start.setDate(start.getDate() - 400);

        const res = await yahooFinance.chart(symbol, {
            period1: start.toISOString().slice(0, 10),
            period2: end.toISOString().slice(0, 10),
            interval: '1d'
        });

        const points = (res?.quotes || [])
            .filter((q: any) => q?.date && q?.close != null && Number.isFinite(Number(q.close)))
            .map((q: any) => ({
                date: new Date(q.date).toISOString().slice(0, 10),
                close: Number(q.close)
            }));

        dailyHistCache.set(symbol, { ts: Date.now(), points });
        return points;
    } catch {
        return cached?.points || [];
    }
}

async function fetch2DaySparkline(yahooFinance: any, symbol: string, forceRefresh = false): Promise<WeiSparklineData> {
    const cached = intradayCache.get(symbol);
    if (!forceRefresh && cached && Date.now() - cached.ts < OVERVIEW_CACHE_TTL) {
        return cached.data;
    }

    try {
        const end = new Date();
        const start = new Date(Date.now() - 6 * 86400000);
        const res = await yahooFinance.chart(symbol, {
            period1: start.toISOString().slice(0, 10),
            period2: end.toISOString().slice(0, 10),
            interval: '30m'
        });

        const quotes = (res?.quotes || []).filter(
            (q: any) => q?.date && q?.close != null && Number.isFinite(Number(q.close))
        );

        const byDay = new Map<string, number[]>();
        for (const q of quotes) {
            const dayKey = new Date(q.date).toISOString().slice(0, 10);
            if (!byDay.has(dayKey)) byDay.set(dayKey, []);
            byDay.get(dayKey)!.push(Number(q.close));
        }

        const days = Array.from(byDay.keys()).sort();
        const currDay = days.length >= 1 ? (byDay.get(days[days.length - 1]) || []) : [];
        const prevDay = days.length >= 2 ? (byDay.get(days[days.length - 2]) || []) : [];
        const prevClose = prevDay.length > 0 ? prevDay[prevDay.length - 1] : (res?.meta?.chartPreviousClose ?? null);

        const data: WeiSparklineData = { prevDay, currDay, prevClose };
        intradayCache.set(symbol, { ts: Date.now(), data });
        return data;
    } catch {
        return { prevDay: [], currDay: [], prevClose: null };
    }
}

async function fetchFxReturnToUsd(
    yahooFinance: any,
    currency: string,
    period: WeiPeriod,
    forceRefresh: boolean
): Promise<number> {
    if (currency === 'USD') return 0;
    const fx = FX_TO_USD[currency];
    if (!fx) return 0;

    const pts = await fetchDailyHistory(yahooFinance, fx.symbol, forceRefresh);
    const rawRet = calcPeriodReturn(pts, period);
    if (rawRet == null) return 0;

    if (!fx.invert) return rawRet;
    // Jeśli kurs to USD/XXX, to zwrot 1 XXX w USD wynosi: (1 / (1 + r)) - 1
    const factor = 1 + rawRet / 100;
    return factor > 0 ? ((1 / factor) - 1) * 100 : 0;
}

function toYahooStockTicker(rawTicker: string, exchange: string): string {
    const clean = String(rawTicker || '').trim();
    if (!clean) return '';
    if (exchange === 'NASDAQ' || exchange === 'NYSE' || exchange === 'AMEX') {
        return clean.replace(/\./g, '-');
    }
    const suffix = TV_EXCHANGE_TO_YAHOO_SUFFIX[exchange];
    if (!suffix) return clean;
    if (exchange === 'HKEX') {
        return `${clean.padStart(4, '0')}.HK`;
    }
    return `${clean}${suffix}`;
}

async function fetchIndexConstituents(tvSymbolset: string, forceRefresh = false): Promise<ImapStockItem[]> {
    const cached = constituentsCache.get(tvSymbolset);
    if (!forceRefresh && cached && Date.now() - cached.ts < IMAP_CACHE_TTL) {
        return cached.stocks;
    }

    try {
        const resp = await fetch('https://scanner.tradingview.com/global/scan', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Origin': 'https://www.tradingview.com',
                'Referer': 'https://www.tradingview.com/',
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
            },
            body: JSON.stringify({
                symbols: { symbolset: [tvSymbolset] },
                columns: [
                    'name',                                  // 0
                    'description',                           // 1
                    'exchange',                              // 2
                    'sector',                                // 3
                    'industry',                              // 4
                    'close',                                 // 5
                    'change',                                // 6
                    'market_cap_basic',                      // 7
                    'currency',                              // 8
                    'change_abs',                            // 9  (MOV: Net Chg)
                    'volume',                                // 10 (MOV: Volume)
                    'total_shares_outstanding_fundamental',  // 11 (MEMB: Shares)
                    'price_earnings_ttm',                    // 12 (ICS: P/E)
                    'total_revenue_ttm',                     // 13 (ICS: Ind Rev)
                    'total_revenue_yoy_growth_ttm'           // 14 (ICS: Rev 1YR Growth)
                ],
                sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
                range: [0, 2000]
            })
        });

        if (!resp.ok) return cached?.stocks || [];
        const json: any = await resp.json();
        const rows = Array.isArray(json?.data) ? json.data : [];

        const toNum = (v: any): number | null =>
            v != null && Number.isFinite(Number(v)) ? Number(v) : null;

        const stocks: ImapStockItem[] = rows
            .map((item: any) => {
                const d = item.d || [];
                const ticker = String(d[0] || '').trim();
                const exchange = String(d[2] || '').trim();
                const changePct = toNum(d[6]) ?? 0;
                const rawCap = toNum(d[7]);
                const marketCap = rawCap != null && rawCap > 0 ? rawCap : 1;

                return {
                    ticker,
                    yahooTicker: toYahooStockTicker(ticker, exchange),
                    name: String(d[1] || ticker),
                    exchange,
                    sector: String(d[3] || 'Other'),
                    industry: String(d[4] || 'Other'),
                    price: toNum(d[5]),
                    changePct,
                    marketCap,
                    currency: String(d[8] || 'USD'),
                    changeAbs: toNum(d[9]),
                    volume: toNum(d[10]),
                    shares: toNum(d[11]),
                    pe: toNum(d[12]),
                    revenue: toNum(d[13]),
                    revGrowth: toNum(d[14])
                };
            })
            .filter((s: ImapStockItem) => Boolean(s.ticker));

        constituentsCache.set(tvSymbolset, { ts: Date.now(), stocks });
        return stocks;
    } catch (err) {
        console.warn(`[WEI] Nie udało się pobrać składników dla ${tvSymbolset}:`, err);
        return cached?.stocks || [];
    }
}


function formatMarketTime(rawTime: any): string {
    if (!rawTime) return '—';
    const d = rawTime instanceof Date
        ? rawTime
        : typeof rawTime === 'number'
        ? new Date(rawTime < 1e12 ? rawTime * 1000 : rawTime)
        : new Date(rawTime);
    if (isNaN(d.getTime())) return '—';

    const now = new Date();
    const sameDay =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();

    if (sameDay) {
        return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    }
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

export function registerWeiHandlers({ yahooFinance }: WeiHandlerDeps) {
    // 1. GŁÓWNA TABELA WEI (World Equity Indices)
    ipcMain.handle(
        'get-wei-overview',
        async (
            _event,
            params?: { period?: WeiPeriod; targetCurrency?: WeiTargetCurrency; forceRefresh?: boolean }
        ) => {
            const period: WeiPeriod = params?.period || '3M';
            const targetCurrency: WeiTargetCurrency = params?.targetCurrency || 'USD';
            const forceRefresh = Boolean(params?.forceRefresh);

            const cacheKey = `${period}_${targetCurrency}`;
            const cached = overviewCache.get(cacheKey);
            if (!forceRefresh && cached && Date.now() - cached.ts < OVERVIEW_CACHE_TTL) {
                return cached.data;
            }

            const symbols = WEI_INDICES.map(i => i.yahooSymbol);

            // Równolegle: batch quote z Yahoo + zwroty FX dla wszystkich potrzebnych walut
            const uniqueCurrencies = Array.from(new Set([...WEI_INDICES.map(i => i.currency), targetCurrency]));

            const [quotesRaw, fxReturnsEntries] = await Promise.all([
                yahooFinance.quote(symbols).catch(() => []),
                Promise.all(
                    uniqueCurrencies.map(async ccy => [
                        ccy,
                        await fetchFxReturnToUsd(yahooFinance, ccy, period, forceRefresh)
                    ] as const)
                )
            ]);

            const quoteMap = new Map<string, any>();
            const quotesArr = Array.isArray(quotesRaw) ? quotesRaw : [quotesRaw];
            for (const q of quotesArr) {
                if (q?.symbol) quoteMap.set(q.symbol, q);
            }

            const fxToUsdMap = new Map<string, number>(fxReturnsEntries);
            const targetFxToUsd = fxToUsdMap.get(targetCurrency) ?? 0;

            // Pobieramy historię dzienną, 2D sparkline i Adv/Dcl w kontrolowanych paczkach (po 5 indeksów)
            const rows: WeiIndexRow[] = [];
            const CHUNK = 5;

            for (let i = 0; i < WEI_INDICES.length; i += CHUNK) {
                const slice = WEI_INDICES.slice(i, i + CHUNK);
                const batchRes = await Promise.all(
                    slice.map(async (def) => {
                        const q = quoteMap.get(def.yahooSymbol);
                        const [histPts, sparkline, constituents] = await Promise.all([
                            fetchDailyHistory(yahooFinance, def.yahooSymbol, forceRefresh),
                            fetch2DaySparkline(yahooFinance, def.yahooSymbol, forceRefresh),
                            fetchIndexConstituents(def.tvSymbolset, forceRefresh)
                        ]);

                        const value = q?.regularMarketPrice != null ? Number(q.regularMarketPrice) : null;
                        const netChg = q?.regularMarketChange != null ? Number(q.regularMarketChange) : null;
                        const pctChg = q?.regularMarketChangePercent != null ? Number(q.regularMarketChangePercent) : null;

                        const closes = histPts.map(p => p.close);
                        const vol10d = calcAnnualizedVol(closes, 10);
                        const vol30d = calcAnnualizedVol(closes, 30);
                        const periodReturnLocal = calcPeriodReturn(histPts, period, value);

                        // Przeliczenie stopy zwrotu z waluty lokalnej na targetCurrency (przez USD)
                        let periodReturnCur: number | null = periodReturnLocal;
                        if (periodReturnLocal != null && def.currency !== targetCurrency) {
                            const localFxToUsd = fxToUsdMap.get(def.currency) ?? 0;
                            const retInUsdFactor = (1 + periodReturnLocal / 100) * (1 + localFxToUsd / 100);
                            const targetFactor = 1 + targetFxToUsd / 100;
                            periodReturnCur = targetFactor > 0 ? ((retInUsdFactor / targetFactor) - 1) * 100 : periodReturnLocal;
                        }

                        let adv: number | null = null;
                        let dcl: number | null = null;
                        if (constituents.length > 0) {
                            adv = constituents.filter(s => s.changePct > 0).length;
                            dcl = constituents.filter(s => s.changePct < 0).length;
                        }

                        return {
                            id: def.id,
                            num: def.num,
                            region: def.region,
                            name: def.name,
                            yahooSymbol: def.yahooSymbol,
                            currency: def.currency,
                            delayed: Boolean(def.delayed),
                            value,
                            netChg,
                            pctChg,
                            open: q?.regularMarketOpen != null ? Number(q.regularMarketOpen) : null,
                            high: q?.regularMarketDayHigh != null ? Number(q.regularMarketDayHigh) : null,
                            low: q?.regularMarketDayLow != null ? Number(q.regularMarketDayLow) : null,
                            prevClose: q?.regularMarketPreviousClose != null ? Number(q.regularMarketPreviousClose) : sparkline.prevClose,
                            marketTime: formatMarketTime(q?.regularMarketTime),
                            marketState: String(q?.marketState || ''),
                            adv,
                            dcl,
                            vol10d,
                            vol30d,
                            periodReturnLocal,
                            periodReturnCur,
                            sparkline
                        } satisfies WeiIndexRow;
                    })
                );
                rows.push(...batchRes);
            }

            const payload = {
                period,
                targetCurrency,
                updatedAt: new Date().toISOString(),
                rows
            };

            overviewCache.set(cacheKey, { ts: Date.now(), data: payload });
            return payload;
        }
    );

    // 2. IMAP DRILL-DOWN (Intraday Market Map — GICS Sector -> Industry -> Stocks)
    ipcMain.handle(
        'get-wei-imap',
        async (_event, params: { indexId: string; forceRefresh?: boolean }) => {
            const def = WEI_INDICES.find(i => i.id === params?.indexId) || WEI_INDICES[0];
            const forceRefresh = Boolean(params?.forceRefresh);

            const [quote, sparkline, stocks] = await Promise.all([
                yahooFinance.quote(def.yahooSymbol).catch(() => null),
                fetch2DaySparkline(yahooFinance, def.yahooSymbol, forceRefresh),
                fetchIndexConstituents(def.tvSymbolset, forceRefresh)
            ]);

            const totalCap = stocks.reduce((acc, s) => acc + s.marketCap, 0) || 1;
            const totalReturn = stocks.length > 0
                ? stocks.reduce((acc, s) => acc + s.changePct * (s.marketCap / totalCap), 0)
                : (quote?.regularMarketChangePercent != null ? Number(quote.regularMarketChangePercent) : 0);

            // Grupowanie: Sector -> Industry -> Stocks
            const sectorMap = new Map<string, ImapStockItem[]>();
            for (const s of stocks) {
                const sec = s.sector || 'Other';
                if (!sectorMap.has(sec)) sectorMap.set(sec, []);
                sectorMap.get(sec)!.push(s);
            }

            const sectors: ImapSectorNode[] = Array.from(sectorMap.entries())
                .map(([secName, secStocks]) => {
                    const secCap = secStocks.reduce((a, s) => a + s.marketCap, 0) || 1;
                    const secRet = secStocks.reduce((a, s) => a + s.changePct * (s.marketCap / secCap), 0);

                    const indMap = new Map<string, ImapStockItem[]>();
                    for (const s of secStocks) {
                        const ind = s.industry || 'Other';
                        if (!indMap.has(ind)) indMap.set(ind, []);
                        indMap.get(ind)!.push(s);
                    }

                    const industries: ImapIndustryNode[] = Array.from(indMap.entries())
                        .map(([indName, indStocks]) => {
                            const indCap = indStocks.reduce((a, s) => a + s.marketCap, 0) || 1;
                            const indRet = indStocks.reduce((a, s) => a + s.changePct * (s.marketCap / indCap), 0);
                            return {
                                name: indName,
                                returnPct: indRet,
                                weightPct: (indCap / totalCap) * 100,
                                count: indStocks.length,
                                marketCap: indCap,
                                stocks: [...indStocks].sort((a, b) => b.changePct - a.changePct)
                            };
                        })
                        .sort((a, b) => b.returnPct - a.returnPct);

                    return {
                        name: secName,
                        returnPct: secRet,
                        weightPct: (secCap / totalCap) * 100,
                        count: secStocks.length,
                        marketCap: secCap,
                        industries
                    };
                })
                .sort((a, b) => b.returnPct - a.returnPct);

            return {
                index: {
                    id: def.id,
                    name: def.name,
                    yahooSymbol: def.yahooSymbol,
                    currency: def.currency,
                    delayed: Boolean(def.delayed),
                    value: quote?.regularMarketPrice != null ? Number(quote.regularMarketPrice) : null,
                    netChg: quote?.regularMarketChange != null ? Number(quote.regularMarketChange) : null,
                    pctChg: quote?.regularMarketChangePercent != null ? Number(quote.regularMarketChangePercent) : null,
                    open: quote?.regularMarketOpen != null ? Number(quote.regularMarketOpen) : null,
                    high: quote?.regularMarketDayHigh != null ? Number(quote.regularMarketDayHigh) : null,
                    low: quote?.regularMarketDayLow != null ? Number(quote.regularMarketDayLow) : null,
                    prevClose: quote?.regularMarketPreviousClose != null ? Number(quote.regularMarketPreviousClose) : sparkline.prevClose,
                    marketTime: formatMarketTime(quote?.regularMarketTime),
                    sparkline
                },
                totalCount: stocks.length,
                totalReturnPct: totalReturn,
                sectors
            };
        }
    );


        // 3. HISTORYCZNE P/E DLA INDEKSÓW (WorldPERatio + fallback bieżącego P/E z TradingView)
        // 3. HISTORYCZNE P/E DLA INDEKSÓW (WorldPERatio + fallback bieżącego P/E z TradingView)
    ipcMain.handle(
        'get-index-historical-pe',
        async (_event, params: { symbol: string; forceRefresh?: boolean }) => {
            loadIndexPeDiskCacheOnce();

            const raw = String(params?.symbol || '').trim().toUpperCase();
            const def = WEI_INDICES.find(
                i => i.id.toUpperCase() === raw || i.yahooSymbol.toUpperCase() === raw
            );
            console.log(`[WEI PE] REQUEST symbol="${raw}" -> matched=${def?.id ?? 'NULL'}`);
            if (!def) return null;

            const cached = indexPeCache.get(def.id);
            if (!params?.forceRefresh && cached && Date.now() - cached.ts < INDEX_PE_CACHE_TTL) {
                return cached.data;
            }

            if (!params?.forceRefresh && indexPeInFlight.has(def.id)) {
                return indexPeInFlight.get(def.id)!;
            }

            const task = (async (): Promise<IndexHistoricalPeResult> => {
                const meta = INDEX_HIST_PE_URLS[def.id] || null;
                let points: IndexPePoint[] = [];

                if (meta?.url) {
                    points = await scrapeWorldPeRatioViaHiddenWindow(meta.url);
                }

                let currentPe: number | null = points.length > 0 ? points[points.length - 1].pe : null;
                if (currentPe == null) {
                    const constituents = await fetchIndexConstituents(def.tvSymbolset, false);
                    currentPe = calcIndexWeightedPe(constituents);
                }

                const avgPe = points.length > 0
                    ? Number((points.reduce((acc, p) => acc + p.pe, 0) / points.length).toFixed(2))
                    : null;

                const result: IndexHistoricalPeResult = {
                    indexId: def.id,
                    yahooSymbol: def.yahooSymbol,
                    proxyLabel: meta?.proxyLabel || 'TradingView Constituents',
                    sourceUrl: meta?.url || null,
                    currentPe,
                    avgPe,
                    points
                };

                if (points.length > 0 || (!meta?.url && currentPe != null)) {
                    indexPeCache.set(def.id, { ts: Date.now(), data: result });
                    persistIndexPeDiskCache();
                }

                return result;
            })();

            indexPeInFlight.set(def.id, task);
            try {
                return await task;
            } finally {
                indexPeInFlight.delete(def.id);
            }
        }
    );


}
