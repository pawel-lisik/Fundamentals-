import * as cheerio from 'cheerio';
import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import * as path from 'path';
import * as fs from 'fs';
import { app, BrowserWindow } from 'electron';

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (pawelmlisik@gmail.com)',
    'Accept-Encoding': 'gzip, deflate',
};

const VISA_CIK = '0001403161';
const CIK_NUMBER = '1403161';
const DELAY_MS = 150;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithRetry(url: string, retries = 3): Promise<string | null> {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const response = await fetch(url, { headers: SEC_HEADERS });
            if (response.status === 404) return null;
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            return await response.text();
        } catch (err) {
            if (attempt === retries) return null;
            await sleep(500 * attempt);
        }
    }
    return null;
}

// Ta sama ekstremalnie czyszcząca funkcja co w testowym pliku
function parseEpsFromHtml(html: string): { basic: number | null; diluted: number | null } {
    const $ = cheerio.load(html);
    let basicEps: number | null = null;
    let dilutedEps: number | null = null;
    let inClassASection = false;

    $('tr').each((_, row) => {
        if (basicEps !== null && dilutedEps !== null) return false;

        const rowText = $(row).text().replace(/&nbsp;/g, ' ').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        const rowLower = rowText.toLowerCase();

        if (rowLower.includes('class a')) {
            inClassASection = true;
        } else if (rowLower.includes('class b') || rowLower.includes('class c')) {
            inClassASection = false;
        }

        const isBasicRow = rowLower.includes('basic');
        const isDilutedRow = rowLower.includes('diluted');
        const isExplicitClassA = rowLower.includes('class a');
        const isEpsRow = rowLower.includes('per share') && (isBasicRow || isDilutedRow);

        if ((isExplicitClassA && (isBasicRow || isDilutedRow)) || (inClassASection && (isBasicRow || isDilutedRow)) || isEpsRow) {
            $(row).find('td').each((_, col) => {
                let cellText = $(col).text();
                cellText = cellText.replace(/&nbsp;/g, '').replace(/\u00a0/g, '').replace(/\s+/g, '').replace(/\$/g, '').replace(/,/g, '').replace(/\(/g, '-').replace(/\)/g, '');

                const match = cellText.match(/^-?\d*\.\d{2}$/);
                if (match) {
                    const val = parseFloat(match[0]);
                    if (isBasicRow && isDilutedRow) {
                        if (basicEps === null) basicEps = val;
                        if (dilutedEps === null) dilutedEps = val;
                    } else if (isBasicRow && basicEps === null) {
                        basicEps = val;
                    } else if (isDilutedRow && dilutedEps === null) {
                        dilutedEps = val;
                    }
                }
            });
        }
    });

    return { basic: basicEps, diluted: dilutedEps };
}

async function getIncomeStatementUrl(accessionNoClean: string, primaryDoc: string): Promise<string> {
    const summaryUrl = `https://www.sec.gov/Archives/edgar/data/${CIK_NUMBER}/${accessionNoClean}/FilingSummary.xml`;
    const xmlData = await fetchWithRetry(summaryUrl);

    if (xmlData) {
        const $ = cheerio.load(xmlData, { xmlMode: true });
        let htmlReportFile = '';
        $('Report').each((_, report) => {
            const shortName = $(report).find('ShortName').text().toLowerCase();
            if ((shortName.includes('statement') || shortName.includes('statements')) && (shortName.includes('operation') || shortName.includes('income')) && !shortName.includes('comprehensive')) {
                htmlReportFile = $(report).find('HtmlFileName').text().trim();
                return false;
            }
        });
        if (htmlReportFile) return `https://www.sec.gov/Archives/edgar/data/${CIK_NUMBER}/${accessionNoClean}/${htmlReportFile}`;
    }
    return `https://www.sec.gov/Archives/edgar/data/${CIK_NUMBER}/${accessionNoClean}/${primaryDoc}`;
}

async function initDB() {
    const dbPath = path.join(app.getPath('userData'), 'visa_eps_data.db');
    const db = await open({ filename: dbPath, driver: sqlite3.Database });
    await db.exec(`
        CREATE TABLE IF NOT EXISTS visa_eps (
            id INTEGER PRIMARY KEY AUTOINCREMENT, form TEXT, period_end TEXT UNIQUE, filing_date TEXT, basic_eps REAL, diluted_eps REAL, source_url TEXT
        );
    `);
    return db;
}

function mapToFiscalQuarter(form: string, periodEndStr: string): string {
    const date = new Date(periodEndStr);
    const m = date.getMonth() + 1;
    const y = date.getFullYear();

    if (form === '10-K' || m === 9) return `${y}`;
    if (m === 12) return `${y + 1} Q1`;
    if (m === 3) return `${y} Q2`;
    if (m === 6) return `${y} Q3`;
    return `${y}`;
}

export async function fetchAndSyncVisaEps() {
    const db = await initDB();

    const existingRows = await db.all('SELECT period_end FROM visa_eps');
    const existingDates = new Set(existingRows.map(r => r.period_end));

    const submissionsUrl = `https://data.sec.gov/submissions/CIK${VISA_CIK}.json`;
    const submissionsRaw = await fetchWithRetry(submissionsUrl);

    if (submissionsRaw) {
        const submissions = JSON.parse(submissionsRaw);
        const recent = submissions.filings.recent;
        const missingFilings = [];

        for (let i = 0; i < recent.form.length; i++) {
            const formType = recent.form[i];
            const reportDate = recent.reportDate[i];

            if ((formType === '10-K' || formType === '10-Q') && !existingDates.has(reportDate)) {
                missingFilings.push({
                    accessionNumber: recent.accessionNumber[i],
                    reportDate: reportDate,
                    filingDate: recent.filingDate[i],
                    form: formType,
                    primaryDocument: recent.primaryDocument[i],
                });
            }
        }

        if (missingFilings.length > 0) {
            console.log(`Pobieranie ${missingFilings.length} brakujących raportów Visa...`);
            for (const filing of missingFilings) {
                const accNoClean = filing.accessionNumber.replace(/-/g, '');
                const targetUrl = await getIncomeStatementUrl(accNoClean, filing.primaryDocument);

                await sleep(DELAY_MS);
                const html = await fetchWithRetry(targetUrl);
                let basicEps = null, dilutedEps = null;

                if (html) {
                    const parsed = parseEpsFromHtml(html);
                    basicEps = parsed.basic;
                    dilutedEps = parsed.diluted;
                }

                await db.run(
                    `INSERT OR REPLACE INTO visa_eps (form, period_end, filing_date, basic_eps, diluted_eps, source_url) VALUES (?, ?, ?, ?, ?, ?)`,
                    [filing.form, filing.reportDate, filing.filingDate, basicEps, dilutedEps, targetUrl]
                );
            }
        }
    }

    const allData = await db.all('SELECT form, period_end, basic_eps, diluted_eps FROM visa_eps');
    const resultDict: Record<string, { basic: number | null; diluted: number | null }> = {};

    for (const row of allData) {
        const key = mapToFiscalQuarter(row.form, row.period_end);
        resultDict[key] = {
            basic: row.basic_eps,
            diluted: row.diluted_eps
        };
    }

    await db.close();
    return resultDict;
}

// ============================================================
// --- SUPPLY CHAIN FALLBACK ENGINE (SEC 10-K + WEB + LLAMA) --
// ============================================================

export type SplcSourceProvider = 'macroplane' | 'none' | 'local_llama';

export interface SplcLlmConfig {
    provider: SplcSourceProvider;
    autoFallback?: boolean;
    fallbackEngine?: 'none' | 'local_llama';
}

export interface SplcNodeRaw {
    name: string;
    ticker: string | null;
    exposurePct: number | null;
    exposureNote: string;
    criticality: 'high' | 'medium' | 'low';
    evidence: string;
    sourceType: 'MACROPLANE' | '10-K' | 'REVERSE-10K' | 'MANUAL' | 'WEB';
    filingUrl?: string | null;
}

export interface SplcFallbackDeps {
    yahooFinance: any;
    resolveSecCik: (ticker: string) => Promise<string | null>;
}

const SEC_SUBMISSIONS_BASE = 'https://data.sec.gov/submissions';
const SEC_ARCHIVES_BASE = 'https://www.sec.gov/Archives/edgar/data';
const SEC_EFTS_BASE = 'https://efts.sec.gov/LATEST/search-index';
const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';

const LOCAL_LLAMA_FILENAME = 'Llama-3.2-3B-Instruct-Q4_K_M.gguf';
const LOCAL_LLAMA_URL =
    'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf';
const LOCAL_LLAMA_IDLE_MS = 3 * 60 * 1000;

// Domeny śmieciowe / HR / SEO, które produkowały fałszywe relacje (np. bloomberry.com)
const BLOCKED_WEB_DOMAINS_RE =
    /(wikipedia\.org|bloomberry\.com|linkedin\.com|glassdoor\.com|indeed\.com|zippia\.com|reddit\.com|quora\.com|facebook\.com|instagram\.com|youtube\.com|tiktok\.com|x\.com|twitter\.com|pinterest\.com)/i;

// --- WBUDOWANA LLAMA-3.2-3B (NODE-LLAMA-CPP) ---
let localLlamaInstance: any = null;
let localLlamaModel: any = null;
let localLlamaIdleTimer: ReturnType<typeof setTimeout> | null = null;
let localLlamaDownloading = false;
let localLlamaDownloadPct = 0;
let localLlamaLoadPromise: Promise<{ llama: any; model: any }> | null = null;
let localLlamaQueue: Promise<any> = Promise.resolve();

function getLocalLlamaModelPath(): string {
    const dir = path.join(app.getPath('userData'), 'models');
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, LOCAL_LLAMA_FILENAME);
}

export function isLocalLlamaDownloaded(): boolean {
    try {
        const p = getLocalLlamaModelPath();
        if (!fs.existsSync(p)) return false;
        const stat = fs.statSync(p);
        return stat.size > 1_500_000_000;
    } catch {
        return false;
    }
}

export function getLocalLlamaStatus() {
    return {
        downloaded: isLocalLlamaDownloaded(),
        ramLoaded: Boolean(localLlamaModel),
        downloading: localLlamaDownloading,
        progressPct: localLlamaDownloadPct,
        modelPath: getLocalLlamaModelPath()
    };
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

export async function downloadLocalLlamaModelFile(): Promise<string> {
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
        const fileStream = fs.createWriteStream(partPath);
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

        fs.renameSync(partPath, destPath);
        localLlamaDownloadPct = 100;
        broadcastLlamaStatus({
            stage: 'ready',
            progressPct: 100,
            message: 'Llama-3.2-3B saved to disk and ready.'
        });
        return destPath;
    } catch (err: any) {
        try {
            if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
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

function enqueueLlamaTask<T>(task: () => Promise<T>): Promise<T> {
    const next = localLlamaQueue.then(task, task);
    localLlamaQueue = next.catch(() => {});
    return next;
}

export async function unloadLocalLlamaFromRam() {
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
                    'You are a strict institutional equity analyst. Classify supply chain relationships ONLY when supported by business logic or the provided text. NEVER invent a supplier or customer relationship when evidence is missing — use role "exclude" instead.'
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

// Rozszerzona lista pospolitych jednowyrazowych nazw spółek w SEC (w tym Strategy / MSTR)
const AMBIGUOUS_SINGLE_NAMES = new Set([
    'target', 'visa', 'ford', 'gap', 'box', 'snap', 'best', 'real', 'nice',
    'one', 'two', 'ally', 'waters', 'loews', 'globe', 'popular', 'premier', 'exponent',
    'progressive', 'umb', 'step', 'compass', 'agile', 'clarity', 'summit', 'horizon', 'total', 'shell',
    'united', 'booking', 'bookings', 'american', 'national', 'general', 'global', 'digital',
    'capital', 'energy', 'health', 'financial', 'services', 'solutions', 'partners', 'markets', 'mobile',
    'nasdaq', 'people', 'nyse', 'stock', 'stocks', 'share', 'shares', 'group', 'media', 'press', 'daily',
    'strategy', 'block', 'square', 'unity', 'match', 'toast', 'shift', 'focus', 'spark', 'quest',
    'crown', 'tower', 'union', 'trust', 'prime', 'royal', 'alpha', 'delta', 'vista', 'pulse',
    'cloud', 'smart', 'clear', 'first', 'front', 'point', 'scale', 'solid', 'sound', 'stage',
    'stand', 'start', 'state', 'steel', 'stone', 'store', 'story', 'style', 'super', 'table',
    'think', 'three', 'times', 'title', 'today', 'touch', 'track', 'trade', 'trend', 'value',
    'watch', 'water', 'world', 'works', 'worth', 'enterprise', 'systems', 'network', 'networks',
    'security', 'software', 'platform', 'platforms', 'research', 'products', 'consumer', 'commerce',
    'business', 'industry', 'industries', 'standard', 'american', 'republic', 'southern', 'northern',
    'western', 'eastern', 'central', 'pacific', 'atlantic', 'express', 'frontier', 'discovery', 'horizon'
]);

function stripLegalSuffixesOnly(legalName: string): string {
    return (legalName || '')
        .replace(/,?\s*\b(inc\.?|corp\.?|corporation|co\.?|company|ltd\.?|limited|plc|n\.v\.|s\.a\.|s\.e\.|llc|l\.p\.)\b\.?/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export const KNOWN_SUPPLY_CHAIN_ALIASES: { pattern: RegExp; name: string; ticker: string | null }[] = [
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

export function sanitizeTicker(raw: any): string | null {
    if (!raw || typeof raw !== 'string') return null;
    let cleaned = raw
        .toUpperCase()
        .replace(/^(NASDAQ|NYSE|AMEX|TSX|LSE|GPW|WSE|OTC):/i, '')
        .trim();
    if (cleaned.startsWith('$')) cleaned = cleaned.slice(1).trim();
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

            const clean = stripLegalSuffixesOnly(String(item.title));
            const cleanLower = clean.toLowerCase();
            const isSingleWord = !cleanLower.includes(' ');

            // Odrzucamy krótkie lub niejednoznaczne nazwy jednowyrazowe (np. "Strategy", "Block", "Unity")
            if (isSingleWord && (cleanLower.length < 9 || AMBIGUOUS_SINGLE_NAMES.has(cleanLower))) {
                continue;
            }
            if (cleanLower.length >= 6 && !AMBIGUOUS_SINGLE_NAMES.has(cleanLower) && splcCompanyList.length < 3000) {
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

const SPLC_KEYWORDS_REGEX =
    /\b(supplier\w*|vendor\w*|foundries|foundry|sole[- ]source|single[- ]source|contract manufactur\w*|third[- ]party (?:cm|manufactur)\w*|subcontract\w*|assembly and test|wafer\w*|packaging|substrate\w*|raw material\w*|active pharmaceutical|wholesaler\w*|major customer\w*|largest customer\w*|significant customer\w*|customers include|suppliers include|strategic partner\w*|joint venture\w*|ecosystem partner\w*|end customer\w*|oems?|odms?|hyperscaler\w*|distributor\w*|reseller\w*|concentration of (credit )?risk|accounted for|supply chain|gpus?|microprocessor\w*|processor\w*|semiconductor\w*|purchas\w* from|buy\w* from|colocation)\b/i;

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
        if (/including\s+[A-Z]|such as\s+[A-Z]|customers include|suppliers include|strategic partner/i.test(text)) {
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
    directPartners: SplcNodeRaw[];
    unnamedConcentrations: { label: string; role: 'customer' | 'supplier'; pct: number | null; note: string }[];
} {
    const directSuppliersMap = new Map<string, SplcNodeRaw>();
    const directCustomersMap = new Map<string, SplcNodeRaw>();
    const directPartnersMap = new Map<string, SplcNodeRaw>();
    const unnamedConcentrations: { label: string; role: 'customer' | 'supplier'; pct: number | null; note: string }[] = [];
    const seenUnnamed = new Set<string>();

    const SUPPLIER_CUES =
        /\b(supplier\w*|vendor\w*|foundries|foundry|manufactur\w*|third[- ]party (?:cm|manufactur)\w*|assembl\w*|test\w*|packag\w*|wafer\w*|substrate\w*|raw material\w*|subcontract\w*|procur\w*|purchas\w*|buy|buying|bought|using microprocessors from|gpus? from|chips? from|rely on|relies on|depend\w* on|sole[- ]source|single[- ]source|fabricat\w*|outsourc\w*)\b/i;
    const CUSTOMER_CUES =
        /\b(customer\w*|wholesaler\w*|accounted for|total (net )?revenue\w*|net sales|sales to|sell\w* to|sold to|distributor\w*|reseller\w*|oems?|hyperscaler\w*|cloud service provider\w*|end[- ]user\w*)\b/i;
    const PARTNER_CUES =
        /\b(strategic partner\w*|joint venture\w*|ecosystem partner\w*|technology partner\w*|collaboration agreement|co-develop\w*|alliance with)\b/i;
    const COMPETITOR_ONLY_CUES =
        /\b(competitor\w*|compete\w* with|competing with|principal competitive)\b/i;

    for (const b of blocks) {
        const sentences = split10KSentencesSafe(b.text);
        for (const sentence of sentences) {
            if (sentence.length < 30 || sentence.length > 1400) continue;
            const lowerSent = sentence.toLowerCase();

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
            const hasPartnerCue = PARTNER_CUES.test(sentence);
            if (!hasSupCue && !hasCustCue && !hasPartnerCue) continue;
            if (COMPETITOR_ONLY_CUES.test(sentence) && !/accounted for|foundry|sole[- ]source|distributor|wholesaler|assembl\w*|third[- ]party cm|strategic partner/i.test(sentence)) {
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
                    if (!lowerSent.includes(comp.cleanLower)) continue;

                    const escaped = comp.cleanLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const m = sentence.match(new RegExp(`\\b${escaped}\\b`, 'i'));
                    if (!m || m.index == null) continue;

                    // Wymagamy wielkiej litery, a dla nazw jednowyrazowych nie pozwalamy na dopasowanie na samym początku zdania
                    if (!/^[A-Z]/.test(m[0])) continue;
                    if (!comp.cleanLower.includes(' ') && m.index < 3) continue;

                    const k = comp.ticker.toUpperCase();
                    if (!foundKeys.has(k)) {
                        foundKeys.add(k);
                        foundEntities.push({ name: comp.name, ticker: comp.ticker });
                    }
                    if (foundEntities.length >= 7) break;
                }
            }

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
                if (tier2CutoffIdx !== -1) {
                    const entIdx = sentence.toLowerCase().indexOf(ent.name.split(' ')[0].toLowerCase());
                    if (entIdx >= tier2CutoffIdx) continue;
                }

                const key = (ent.ticker || ent.name).toUpperCase();
                const isHighCrit = /sole[- ]source|single[- ]source|primary|substantially all|significant majority|90%|95%|accounted for/i.test(sentence);

                let role: 'supplier' | 'customer' | 'partner' = 'customer';
                if (hasPartnerCue && !hasSupCue && !hasCustCue) {
                    role = 'partner';
                } else if (hasSupCue && (!hasCustCue || /foundry|foundries|wafer\w*|manufactur\w*|third[- ]party cm\w*|assembl\w*|packag\w*|test\w*|sole[- ]source|supplier\w*|vendor\w*/i.test(sentence))) {
                    role = 'supplier';
                } else {
                    role = 'customer';
                }

                const assignedPct =
                    foundEntities.length === 1 && sentencePct && sentencePct >= 5 && sentencePct <= 98
                        ? sentencePct
                        : null;

                const node: SplcNodeRaw = {
                    name: ent.name,
                    ticker: ent.ticker,
                    exposurePct: assignedPct,
                    exposureNote:
                        role === 'supplier'
                            ? 'Disclosed in manufacturing, assembly, or supplier risk disclosures in Form 10-K.'
                            : role === 'partner'
                            ? 'Disclosed as a strategic or technology partner in Form 10-K.'
                            : 'Disclosed in customer concentration, OEM, or distribution disclosures in Form 10-K.',
                    criticality: isHighCrit ? 'high' : 'medium',
                    evidence: sentence.slice(0, 200),
                    sourceType: '10-K',
                    filingUrl
                };

                if (role === 'supplier') {
                    if (!directSuppliersMap.has(key)) directSuppliersMap.set(key, node);
                } else if (role === 'partner') {
                    if (!directPartnersMap.has(key)) directPartnersMap.set(key, node);
                } else {
                    if (!directCustomersMap.has(key)) directCustomersMap.set(key, node);
                }
            }
        }
    }

    return {
        directSuppliers: Array.from(directSuppliersMap.values()),
        directCustomers: Array.from(directCustomersMap.values()),
        directPartners: Array.from(directPartnersMap.values()),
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
    maxResults = 10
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

    // Usunięto "revenue from X" / "revenues from X" — łapały wydawców AdSense/partnerów (np. IAC, WIX dla Google)
    const supplierPhraseQuery =
        `"${n} accounted for" OR "${legalClean} accounted for" OR ` +
        `"sales to ${n}" OR "shipments to ${n}" OR "supplied to ${n}" OR ` +
        `"delivered to ${n}" OR "manufactured for ${n}" OR "leased to ${n}" OR ` +
        `"customers include ${n}" OR "customers such as ${n}" OR ` +
        `"customers, including ${n}" OR "sales to ${legalClean}"`;

    const customerPhraseQuery =
        `"suppliers include ${n}" OR "suppliers such as ${n}" OR "suppliers, including ${n}" OR ` +
        `"vendors such as ${n}" OR "vendors, including ${n}" OR "components from ${n}" OR ` +
        `"products from ${n}" OR "chips from ${n}" OR "semiconductors from ${n}" OR ` +
        `"processors from ${n}" OR "networking from ${n}" OR "storage from ${n}" OR ` +
        `"software from ${n}" OR "solutions from ${n}" OR "controllers from ${n}" OR ` +
        `"purchased from ${n}" OR "purchases from ${n}" OR "supplied by ${n}"`;

    const [rawSup, rawCust] = await Promise.all([
        runSecEftsPhraseQuery(supplierPhraseQuery, startdt, enddt, excludeCik, centralTicker, 10),
        runSecEftsPhraseQuery(customerPhraseQuery, startdt, enddt, excludeCik, centralTicker, 10)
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
    const partMap = new Map<string, SplcNodeRaw>();

    for (const s of direct.directSuppliers) {
        supMap.set((s.ticker || s.name).toUpperCase(), s);
    }
    for (const c of direct.directCustomers) {
        const key = (c.ticker || c.name).toUpperCase();
        if (!supMap.has(key)) custMap.set(key, c);
    }
    for (const p of direct.directPartners) {
        const key = (p.ticker || p.name).toUpperCase();
        if (!supMap.has(key) && !custMap.has(key)) partMap.set(key, p);
    }

    for (const r of supplierHits) {
        const key = (r.ticker || r.name).toUpperCase();
        if (supMap.has(key) || custMap.has(key) || partMap.has(key)) continue;
        supMap.set(key, {
            name: r.name,
            ticker: r.ticker,
            exposurePct: null,
            exposureNote: `Reports sales or customer exposure to ${centralShortName} in its ${r.form} filing.`,
            criticality: 'medium',
            evidence: r.snippet || `SEC Reverse 10-K (${r.form} filed ${r.fileDate})`,
            sourceType: 'REVERSE-10K',
            filingUrl: r.filingUrl
        });
    }

    for (const r of customerHits) {
        const key = (r.ticker || r.name).toUpperCase();
        if (custMap.has(key) || supMap.has(key) || partMap.has(key)) continue;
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
    const partners = Array.from(partMap.values());

    return {
        suppliers,
        customers,
        partners,
        unnamedConcentrations: direct.unnamedConcentrations,
        summary: `TS Engine (SEC 10-K + directional Reverse 10-K): identified ${suppliers.length} suppliers, ${customers.length} customers and ${partners.length} partners.`
    };
}

// =========================================================
// --- KONTEKST BIZNESOWY YAHOO + DYNAMICZNY SCHEMAT LLAMA ---
// =========================================================

interface CandidateBusinessProfile {
    sector: string;
    industry: string;
    snippet: string;
}

const candidateBioCache = new Map<string, CandidateBusinessProfile>();

async function fetchCandidateBusinessProfiles(yahooFinance: any, tickers: string[], centralShortName: string) {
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

function buildPerCandidateSchema(candidateIds: string[]) {
    const candProps: Record<string, any> = {};
    for (const id of candidateIds) {
        candProps[id] = {
            type: 'object',
            properties: {
                role: { type: 'string', enum: ['supplier', 'customer', 'partner', 'exclude'] },
                criticality: { type: 'string', enum: ['high', 'medium', 'low'] },
                note: { type: 'string' }
            },
            required: ['role', 'criticality', 'note']
        };
    }

    return {
        type: 'object',
        properties: {
            candidates: {
                type: 'object',
                properties: candProps,
                required: candidateIds
            },
            summary: { type: 'string' }
        },
        required: ['candidates', 'summary']
    };
}

async function refineWithLocalLlama(
    yahooFinance: any,
    ticker: string,
    companyName: string,
    shortName: string,
    blocks: { text: string; score: number }[],
    tsBaseline: ReturnType<typeof buildRefinedTypeScriptResult>
) {
    const combinedRaw = [
        ...tsBaseline.suppliers.slice(0, 8).map(n => ({ node: n, initialRole: 'supplier' as const })),
        ...tsBaseline.customers.slice(0, 8).map(n => ({ node: n, initialRole: 'customer' as const })),
        ...tsBaseline.partners.slice(0, 4).map(n => ({ node: n, initialRole: 'partner' as const }))
    ];

    if (combinedRaw.length === 0) return tsBaseline;

    const tickersForBio = [
        ticker,
        ...combinedRaw.map(c => c.node.ticker).filter((t): t is string => Boolean(t))
    ];
    const bioMap = await fetchCandidateBusinessProfiles(yahooFinance, tickersForBio, shortName);
    const centralBio = bioMap.get(ticker);

    const indexedCandidates = combinedRaw.map((item, idx) => ({
        id: `C${idx + 1}`,
        initialRole: item.initialRole,
        node: item.node,
        bio: item.node.ticker ? bioMap.get(item.node.ticker.toUpperCase()) : undefined
    }));

    const candidateIds = indexedCandidates.map(c => c.id);
    const dynamicSchema = buildPerCandidateSchema(candidateIds);

    const candidatesPromptBlock = indexedCandidates
        .map(c => {
            const ind = c.bio?.industry ? ` | Industry: ${c.bio.industry}` : '';
            const bioTxt = c.bio?.snippet ? `\n   Business profile: ${c.bio.snippet}` : '';
            const hasDirectQuote = c.node.evidence && !c.node.evidence.startsWith('SEC Reverse');
            const evTxt = hasDirectQuote
                ? `\n   10-K quote: ${c.node.evidence}`
                : `\n   10-K quote: NONE (Reverse 10-K hit only — EXCLUDE unless business profile clearly proves a real B2B supply/customer link, NOT an ad-revenue/ecosystem publisher!).`;
            return `[${c.id}] ${c.node.name} (Ticker: ${c.node.ticker || 'PRIVATE'}, Initial role: ${c.initialRole})${ind}${bioTxt}${evTxt}`;
        })
        .join('\n\n');

    let snippetsText = '';
    for (const b of blocks) {
        if (snippetsText.length + b.text.length + 4 > 2600) break;
        snippetsText += '- ' + b.text + '\n';
    }

    const centralContextLine = centralBio
        ? `Target sector & industry: ${centralBio.sector} — ${centralBio.industry}. Overview: ${centralBio.snippet}`
        : '';

    const prompt = `Target company: ${companyName} (${ticker}).
${centralContextLine}

STRICT RULES:
1. Evaluate EVERY candidate [${candidateIds.join(', ')}]:
   - "supplier": provides physical components, chips, manufacturing, cloud infrastructure, raw materials, or mission-critical B2B inputs TO ${ticker}.
   - "customer": buys products, cloud, hardware, software, or services FROM ${ticker}.
   - "partner": strategic, ecosystem, advertising, or distribution partner of ${ticker}.
   - "exclude": unrelated company, media/website publisher merely earning ad revenue share (like IAC or Wix for Google), false positive, or missing evidence.
   - NEVER fabricate a link. If unsure or no real supply-chain link exists, set "role": "exclude".
   - In "note", write ONE concise, concrete English sentence strictly grounded in the profile/quote.
2. In "summary", write 2–3 concise English sentences summarizing ${companyName}'s real operational supply chain structure (NOT financial investments or cash equivalents).

=== CANDIDATES ===
${candidatesPromptBlock}

=== FORM 10-K EXCERPTS OF ${companyName} (${ticker}) ===
${snippetsText || 'No additional excerpts.'}`;

    const rawJsonText = await runEmbeddedLlama3B(prompt, dynamicSchema);
    const parsed = parseLlmJson(rawJsonText);
    const candDecisions = parsed?.candidates || {};

    const finalSuppliers: SplcNodeRaw[] = [];
    const finalCustomers: SplcNodeRaw[] = [];
    const finalPartners: SplcNodeRaw[] = [];
    const usedKeys = new Set<string>();

    for (const c of indexedCandidates) {
        const dec = candDecisions[c.id];
        if (dec?.role === 'exclude') continue;

        const finalRole: 'supplier' | 'customer' | 'partner' =
            dec?.role === 'supplier' || dec?.role === 'customer' || dec?.role === 'partner'
                ? dec.role
                : c.initialRole;
        const cleanNote = String(dec?.note || '').trim();
        if (/\b(no direct supply chain link|not specified in the provided|no operational supply[- ]chain link|unrelated|no clear link|no evidence)\b/i.test(cleanNote)) {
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
        else if (finalRole === 'partner') finalPartners.push(updatedNode);
        else finalCustomers.push(updatedNode);
    }

    const rawSummary = String(parsed?.summary || '').trim();

    return {
        suppliers: finalSuppliers,
        customers: finalCustomers,
        partners: finalPartners,
        unnamedConcentrations: tsBaseline.unnamedConcentrations,
        summary: rawSummary.length >= 25 ? rawSummary : tsBaseline.summary
    };
}

// =========================================================
// --- WEB SCRAPING (DDG + BING) + TICKER RESOLVER       ---
// =========================================================

export async function fetchBatchMarketMetrics(yahooFinance: any, tickers: string[]): Promise<Record<string, any>> {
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

async function fetchBingSnippets(query: string, maxItems = 8): Promise<{ text: string; url: string | null }[]> {
    try {
        const url = 'https://' + 'www.bing.com/search?q=' + encodeURIComponent(query) + '&setlang=en';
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
            if (!href.startsWith('http') || BLOCKED_WEB_DOMAINS_RE.test(href)) return;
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
        const url = 'https://' + 'html.duckduckgo.com/html/?q=' + encodeURIComponent(query);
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

                if (cleanUrl && BLOCKED_WEB_DOMAINS_RE.test(cleanUrl)) return;
                if (snippet.length > 30) {
                    out.push({ text: `${title}. ${snippet}`, url: cleanUrl });
                }
            });
        }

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

async function fetchWebPageDigest(url: string, maxChars = 2500): Promise<string> {
    if (!url || /\.(pdf|xlsx|zip|png|jpg)$/i.test(url) || BLOCKED_WEB_DOMAINS_RE.test(url)) return '';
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

        $('table tr').each((_i, tr) => {
            const cells = $(tr).find('th, td').map((_j, c) => $(c).text().replace(/\s+/g, ' ').trim()).get().filter(Boolean);
            if (cells.length >= 2) pushLine(cells.join(' | '));
        });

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

async function fetchMultiPageWebDigest(
    snippets: { text: string; url: string | null }[],
    maxPages = 3,
    totalMaxChars = 3600
): Promise<{ combinedText: string; primaryUrl: string | null }> {
    const candidateUrls = snippets.map(s => s.url).filter((u): u is string => Boolean(u)).slice(0, 6);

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
    role: 'supplier' | 'customer' | 'partner',
    centralTicker: string,
    centralShortLower: string,
    excludeKeys: Set<string>
): SplcNodeRaw[] {
    const found = new Map<string, SplcNodeRaw>();

    for (const s of snippets) {
        const cleanedText = s.text.replace(/\b(NASDAQ|NYSE|AMEX|OTC|TSX)\s*:\s*[A-Z0-9.-]+/gi, '');
        const lower = cleanedText.toLowerCase();

        for (const al of KNOWN_SUPPLY_CHAIN_ALIASES) {
            if (al.ticker === centralTicker) continue;
            if (!al.pattern.test(cleanedText)) continue;

            const key = (al.ticker || al.name).toUpperCase();
            if (excludeKeys.has(key) || found.has(key)) continue;

            found.set(key, {
                name: al.name,
                ticker: al.ticker,
                exposurePct: null,
                exposureNote:
                    role === 'supplier'
                        ? 'Identified as a key supplier via web search.'
                        : role === 'partner'
                        ? 'Identified as a strategic partner via web search.'
                        : 'Identified as a major customer via web search.',
                criticality: 'medium',
                evidence: cleanedText.slice(0, 190),
                sourceType: 'WEB',
                filingUrl: s.url
            });
        }

        if (splcCompanyList && found.size < 15) {
            for (const comp of splcCompanyList) {
                if (comp.ticker === centralTicker || comp.cleanLower === centralShortLower) continue;
                if (comp.cleanLower.length < 6 || !lower.includes(comp.cleanLower)) continue;

                const isSingleWord = !comp.cleanLower.includes(' ');
                if (isSingleWord && comp.cleanLower.length < 9) continue;

                const escaped = comp.cleanLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const match = cleanedText.match(new RegExp(`\\b${escaped}\\b`, 'i'));
                if (!match || match.index == null) continue;
                if (!/^[A-Z]/.test(match[0])) continue;
                if (isSingleWord && match.index < 3) continue;

                const before = cleanedText.slice(Math.max(0, match.index - 22), match.index);
                if (/\b(New|North|South|East|West|San|Santa|Los|Las|headquartered in|based in)\s+$/i.test(before)) continue;

                const key = comp.ticker.toUpperCase();
                if (excludeKeys.has(key) || found.has(key)) continue;

                found.set(key, {
                    name: comp.name,
                    ticker: comp.ticker,
                    exposurePct: null,
                    exposureNote:
                        role === 'supplier'
                            ? 'Identified as a key supplier via web search.'
                            : role === 'partner'
                            ? 'Identified as a strategic partner via web search.'
                            : 'Identified as a major customer via web search.',
                    criticality: 'medium',
                    evidence: s.text.slice(0, 190),
                    sourceType: 'WEB',
                    filingUrl: s.url
                });
                if (found.size >= 15) break;
            }
        }
    }

    return Array.from(found.values()).slice(0, 15);
}

const yahooTickerResolveCache = new Map<string, string | null>();

async function resolveTickerViaYahoo(yahooFinance: any, companyName: string): Promise<string | null> {
    const raw = (companyName || '').trim();
    if (!raw || raw.length < 2) return null;

    const aliasHit = KNOWN_SUPPLY_CHAIN_ALIASES.find(a => a.pattern.test(raw));
    if (aliasHit) return aliasHit.ticker;

    const cacheKey = raw.toLowerCase();
    if (yahooTickerResolveCache.has(cacheKey)) {
        return yahooTickerResolveCache.get(cacheKey)!;
    }

    try {
        const res: any = await yahooFinance.search(raw, { quotesCount: 5, newsCount: 0 });
        const quotes: any[] = Array.isArray(res?.quotes) ? res.quotes : [];

        const firstToken = raw.toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/)[0] || '';

        // Weryfikujemy, czy zwrócona spółka faktycznie nazwą odpowiada wyszukiwanej (eliminuje przypadkowe tickery typu 9Q9.MU)
        const equity = quotes.find(q => {
            if (q?.quoteType !== 'EQUITY' || !q?.symbol) return false;
            const qName = `${q.shortname || ''} ${q.longname || ''}`.toLowerCase();
            return firstToken.length >= 3 && qName.includes(firstToken);
        });

        const symbol = equity?.symbol ? String(equity.symbol).toUpperCase() : null;
        yahooTickerResolveCache.set(cacheKey, symbol);
        return symbol;
    } catch {
        yahooTickerResolveCache.set(cacheKey, null);
        return null;
    }
}

async function extractWebEntitiesWithLocalLlama(
    yahooFinance: any,
    companyName: string,
    centralTicker: string,
    role: 'supplier' | 'customer' | 'partner',
    pageText: string,
    sourceUrl: string | null,
    existingKeys: Set<string>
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

    const prompt = `Extract ONLY real commercial companies explicitly named in the text below as ${role}s of ${companyName} (${centralTicker}) (up to 12).
Strict rules:
- Exclude ${companyName} itself, stock exchanges (NASDAQ/NYSE), non-profits/UN/governments, news/data websites (CSIMarket, Zyberno, TechDataPark, Bloomberry), cities, and generic terms.
- Do NOT invent relationships that are not explicitly stated in the text.
- For each company, write ONE concise English sentence in "note" strictly describing the ${role} relationship stated in the text.

=== WEB SOURCES ===
${pageText}`;

    try {
        const raw = await runEmbeddedLlama3B(prompt, schema);
        if (!raw) return [];
        const parsed = parseLlmJson(raw);
        const items: any[] = Array.isArray(parsed?.entities) ? parsed.entities.slice(0, 12) : [];

        const out: SplcNodeRaw[] = [];
        for (let i = 0; i < items.length; i += 5) {
            const batch = items.slice(i, i + 5);
            const resolved = await Promise.all(
                batch.map(async (it) => {
                    const name = String(it?.name || '').trim();
                    if (!name || name.length < 2) return null;
                    if (/\b(nasdaq|nyse|csimarket|zyberno|techdatapark|bloomberry|wikipedia|reuters|bloomberg|united nations)\b/i.test(name)) {
                        return null;
                    }

                    const tk = await resolveTickerViaYahoo(yahooFinance, name);
                    if (tk === centralTicker) return null;

                    const key = (tk || name).toUpperCase();
                    if (existingKeys.has(key)) return null;
                    existingKeys.add(key);

                    let host = 'web';
                    try {
                        if (sourceUrl) host = new URL(sourceUrl).hostname.replace(/^www\./, '');
                    } catch {}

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
        console.warn('[SPLC] Web Llama extraction failed:', err);
        return [];
    }
}

// --- GŁÓWNY PUNKT WEJŚCIA DLA FALLBACKU SUPPLY CHAIN ---
export async function runSupplyChainFallback(
    cleanTicker: string,
    mode: 'none' | 'local_llama',
    deps: SplcFallbackDeps
) {
    const { yahooFinance, resolveSecCik } = deps;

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
            const subUrl = `${SEC_SUBMISSIONS_BASE}/CIK${cikPadded}.json`;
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
                                    directUrl: `${SEC_ARCHIVES_BASE}/${cikInt}/${accn.replace(/-/g, '')}/${primaryDoc}`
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

    if (mode === 'local_llama' && (blocks.length > 0 || supplierHits.length > 0 || customerHits.length > 0)) {
        try {
            finalExtracted = await refineWithLocalLlama(
                yahooFinance,
                cleanTicker,
                companyName,
                shortNameForTs,
                blocks,
                tsBaseline
            );
        } catch (err: any) {
            llmError = err?.message || 'Local Llama error';
            console.error('[SPLC] Local Llama error:', err);
            finalExtracted = tsBaseline;
        }
    }

    // Dociąganie z sieci dla wszystkich 3 kolumn (Suppliers, Customers, Partners)
    const existingKeys = new Set([
        ...finalExtracted.suppliers.map(s => (s.ticker || s.name).toUpperCase()),
        ...finalExtracted.customers.map(c => (c.ticker || c.name).toUpperCase()),
        ...finalExtracted.partners.map(p => (p.ticker || p.name).toUpperCase())
    ]);

    const [webSupSnippets, webCustSnippets, webPartSnippets] = await Promise.all([
        fetchDuckDuckGoSnippets(`"${shortNameForTs}" major suppliers vendors supply chain`, 8),
        fetchDuckDuckGoSnippets(`"${shortNameForTs}" major customers clients list`, 8),
        fetchDuckDuckGoSnippets(`"${shortNameForTs}" strategic partners technology partners`, 6)
    ]);

    const [supDigest, custDigest, partDigest] = await Promise.all([
        webSupSnippets.length > 0 ? fetchMultiPageWebDigest(webSupSnippets, 3, 3400) : Promise.resolve({ combinedText: '', primaryUrl: null }),
        webCustSnippets.length > 0 ? fetchMultiPageWebDigest(webCustSnippets, 3, 3400) : Promise.resolve({ combinedText: '', primaryUrl: null }),
        webPartSnippets.length > 0 ? fetchMultiPageWebDigest(webPartSnippets, 2, 2400) : Promise.resolve({ combinedText: '', primaryUrl: null })
    ]);

    const collectRoleWeb = async (
        role: 'supplier' | 'customer' | 'partner',
        digest: { combinedText: string; primaryUrl: string | null },
        snippets: { text: string; url: string | null }[]
    ) => {
        if (!digest.combinedText) return [] as SplcNodeRaw[];
        let webNodes: SplcNodeRaw[] = [];
        if (mode === 'local_llama') {
            webNodes = await extractWebEntitiesWithLocalLlama(
                yahooFinance, companyName, cleanTicker, role, digest.combinedText, digest.primaryUrl, existingKeys
            );
        }
        if (webNodes.length < 3) {
            const regexNodes = extractEntitiesFromWebSnippets(
                [{ text: digest.combinedText, url: digest.primaryUrl }, ...snippets],
                role, cleanTicker, shortNameForTs.toLowerCase(), existingKeys
            );
            regexNodes.forEach(n => existingKeys.add((n.ticker || n.name).toUpperCase()));
            webNodes.push(...regexNodes);
        }
        return webNodes;
    };

    const [webSups, webCusts, webParts] = await Promise.all([
        collectRoleWeb('supplier', supDigest, webSupSnippets),
        collectRoleWeb('customer', custDigest, webCustSnippets),
        collectRoleWeb('partner', partDigest, webPartSnippets)
    ]);

    finalExtracted.suppliers.push(...webSups);
    finalExtracted.customers.push(...webCusts);
    finalExtracted.partners.push(...webParts);

    return {
        companyName,
        secAvailable: Boolean(cikPadded),
        filing: filingMeta,
        reverseHitsCount: supplierHits.length + customerHits.length,
        llmProviderUsed: llmError ? 'ts-fallback' : (mode === 'local_llama' ? 'local_llama' : 'ts-sec'),
        llmError,
        summary: finalExtracted.summary,
        unnamedConcentrations: finalExtracted.unnamedConcentrations,
        suppliers: finalExtracted.suppliers,
        customers: finalExtracted.customers,
        partners: finalExtracted.partners
    };
}
