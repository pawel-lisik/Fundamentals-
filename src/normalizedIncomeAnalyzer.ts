import { app } from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';

export type NormalizedIncomeSourceMode = 'yahoo' | 'sec_8k' | 'auto';

export interface NormalizedIncomePayload {
    source: 'yahoo' | 'sec_8k' | 'none';
    annualValues: number[];
    quarterlyValues: number[];
    annualByPeriod: Record<string, number>;
    quarterlyByPeriod: Record<string, number>;
    ttm: number | null;
    filingsScanned?: number;
}

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24h
const secNormCache = new Map<string, { ts: number; data: NormalizedIncomePayload }>();
const inFlightRequests = new Map<string, Promise<NormalizedIncomePayload>>();
let diskCacheLoaded = false;

// Globalny rate-limiter dla SEC EDGAR (limit SEC to 10 req/s -> trzymamy bezpieczne ~5-6 req/s)
let secQueueTail: Promise<void> = Promise.resolve();
let lastSecReqAt = 0;
const MIN_SEC_GAP_MS = 175;

async function waitSecSlot(): Promise<void> {
    const prev = secQueueTail;
    let release!: () => void;
    secQueueTail = new Promise<void>(r => {
        release = r;
    });
    await prev;
    const now = Date.now();
    const wait = Math.max(0, MIN_SEC_GAP_MS - (now - lastSecReqAt));
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    lastSecReqAt = Date.now();
    release();
}

function getDiskCachePath(): string {
    return path.join(app.getPath('userData'), 'normalized-income-sec-cache-v13.json');
}

function loadDiskCacheOnce() {
    if (diskCacheLoaded) return;
    diskCacheLoaded = true;
    try {
        const p = getDiskCachePath();
        if (fs.existsSync(p)) {
            const raw = JSON.parse(fs.readFileSync(p, 'utf-8'));
            for (const [k, v] of Object.entries(raw || {})) {
                const entry = v as { ts: number; data: NormalizedIncomePayload };
                if (entry?.ts && entry?.data && Date.now() - entry.ts < CACHE_TTL_MS) {
                    secNormCache.set(k, entry);
                }
            }
        }
    } catch (err) {
        console.warn('[NormalizedIncome SEC] Nie udało się wczytać cache z dysku:', err);
    }
}

function persistDiskCache() {
    try {
        const obj: Record<string, any> = {};
        secNormCache.forEach((val, key) => {
            obj[key] = val;
        });
        fs.writeFileSync(getDiskCachePath(), JSON.stringify(obj), 'utf-8');
    } catch (err) {
        console.warn('[NormalizedIncome SEC] Nie udało się zapisać cache na dysk:', err);
    }
}

async function fetchSecText(url: string, timeoutMs = 10000, retries = 1): Promise<string | null> {
    for (let attempt = 0; attempt <= retries; attempt++) {
        await waitSecSlot();
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), timeoutMs);
        try {
            const resp = await fetch(url, { headers: SEC_HEADERS, signal: ctrl.signal });
            if (resp.status === 429 || resp.status === 503) {
                if (attempt < retries) {
                    await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
                    continue;
                }
                return null;
            }
            if (!resp.ok) return null;
            return await resp.text();
        } catch {
            if (attempt < retries) {
                await new Promise(r => setTimeout(r, 600));
                continue;
            }
            return null;
        } finally {
            clearTimeout(timer);
        }
    }
    return null;
}

async function mapWithConcurrency<T, R>(
    items: T[],
    limit: number,
    fn: (item: T) => Promise<R>
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIdx = 0;

    const worker = async () => {
        while (nextIdx < items.length) {
            const idx = nextIdx++;
            results[idx] = await fn(items[idx]);
        }
    };

    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

function monthToQuarter(mon3: string): 'Q1' | 'Q2' | 'Q3' | 'Q4' {
    const m = mon3.slice(0, 3).toLowerCase();
    if (['jan', 'feb', 'mar'].includes(m)) return 'Q1';
    if (['apr', 'may', 'jun'].includes(m)) return 'Q2';
    if (['jul', 'aug', 'sep'].includes(m)) return 'Q3';
    return 'Q4';
}

function monthNumToQuarter(m: number): 'Q1' | 'Q2' | 'Q3' | 'Q4' {
    if (m <= 3) return 'Q1';
    if (m <= 6) return 'Q2';
    if (m <= 9) return 'Q3';
    return 'Q4';
}

function extractMonthFromText(txt: string): string | null {
    const m = String(txt || '').match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\b/i);
    return m ? m[1] : null;
}

function normalizeGluedText(s: string): string {
    return String(s || '')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/((?:19|20)\d{2})([A-Za-z])/g, '$1 $2')
        .replace(/\s+/g, ' ')
        .trim();
}

function detectScaleMultiplier(text: string): number {
    const t = text
        .toLowerCase()
        .replace(/\bshare(?:s|\s+amounts?)\s+(?:which\s+are\s+(?:reflected|presented|reported)\s+|are\s+)?in\s+thousands\b/g, '')
        .replace(/\bweighted[- ]average\s+shares?\s+in\s+thousands\b/g, '');

    // Najpierw jawne nagłówki skali w nawiasach (najwyższy priorytet)
    const paren = t.match(/\(\s*(?:[^()\n]{0,40}\s)?(?:in\s+)?(billions|millions|thousands)\b/);
    if (paren) {
        if (paren[1] === 'billions') return 1e9;
        if (paren[1] === 'millions') return 1e6;
        if (paren[1] === 'thousands') return 1e3;
    }

    if (/\bin billions\b|\$ in billions|\(\$b\)/.test(t)) return 1e9;
    if (/\bin millions\b|\$ in millions|\(\$m\)/.test(t)) return 1e6;
    if (/\bin thousands\b|\$ in thousands|\(\$k\)/.test(t)) return 1e3;
    return 1;
}


function detectDocumentScaleFallback(fullBodyText: string): number {
    const topScale = detectScaleMultiplier(fullBodyText.slice(0, 6000));
    if (topScale !== 1) return topScale;

    const parenMatches = fullBodyText.match(/\([^()\n]{0,90}\b(?:billions|millions|thousands)\b[^()\n]{0,60}\)/gi) || [];
    for (const pm of parenMatches) {
        const s = detectScaleMultiplier(pm);
        if (s !== 1) return s;
    }
    return 1;
}


function parseNumberCell(raw: string): number | null {
    const s = String(raw || '').replace(/\u00A0/g, ' ').trim();
    if (!s || /^[-—–$%\s]+$/.test(s) || /^n\/?a$/i.test(s) || s.includes('%')) return null;

    const isNeg = /^\(.*\)$/.test(s) || s.startsWith('-');
    const clean = s.replace(/[()$€£¥,\s]/g, '');
    if (!/^-?\d+(?:\.\d+)?$/.test(clean)) return null;
    const val = parseFloat(clean);
    if (!Number.isFinite(val)) return null;
    return isNeg ? -Math.abs(val) : val;
}

function isStandaloneYearCell(raw: string): boolean {
    return /^(?:FY\s*'?)?(19|20)\d{2}$/i.test(String(raw || '').trim());
}

const NON_GAAP_ROW_RE =
    /\b(non[- ]?gaap|adjusted|core|normalized)\s+(consolidated\s+)?net\s+(income|earnings|profit|loss|\(loss\))|\bnet\s+(income|earnings|profit|loss|\(loss\))\b[^\n]{0,65}\b(non[- ]?gaap|adjusted)\b/i;

const COMBINED_NI_EPS_RE =
    /\b(non[- ]?gaap|adjusted|core|normalized)\s+(consolidated\s+)?net\s+(income|earnings)\s*\/\s*(diluted\s+)?(earnings\s+per\s+share|eps)\b/i;

const PLAIN_NET_INCOME_ROW_RE =
    /^(consolidated\s+)?net\s+(income|earnings|profit)(\s+attributable|\s+available|\s+applicable|\s*\(loss\)|\s+from\s+continuing)?/i;

const EXCLUDE_ROW_BASE_RE =
    /\b(margin|%|operating\s+income|ebitda|ebit\b|before\s+tax|pre[- ]?tax|tax\s+rate|cash\s+flow|revenue|sales|gross\s+profit|adjustment|adjusting|reconcil|interest|depreciation|amortization|weighted\s+average|shares\s+used|shares\s+outstanding|preferred\s+dividends|noncontrolling|discontinued|impact|effect|allocation|less:|plus:|add:|deduct|change|variance)\b/i;

const EXCLUDE_EPS_RE = /\b(per\s+(diluted|basic|common)?\s*share|diluted\s+eps|basic\s+eps|\beps\b)\b/i;

function isExcludedRowLabel(label: string): boolean {
    if (EXCLUDE_ROW_BASE_RE.test(label)) return true;
    if (COMBINED_NI_EPS_RE.test(label)) return false;
    return EXCLUDE_EPS_RE.test(label);
}

const GUIDANCE_TABLE_RE = /\b(guidance|outlook|forecast|projected|expectations|targets?)\b/i;

const NON_GAAP_COL_RE =
    /^(?:(?:19|20)\d{2}\s+)?(?:(?:as\s+)?adjusted|non[- ]?gaap)(?:\s+(?:results?|basis|net|\(non[- ]?gaap\)|\(adjusted\)))?$/i;
const GAAP_COL_RE = /\b(gaap|reported|as\s+reported)\b/i;

function parseDurationType(txt: string): 'quarter' | 'annual' | 'ytd' | null {
    const t = normalizeGluedText(txt).toLowerCase();
    const isQ = /(three|3)\s+months|quarters?\s+ended|\bq[1-4]\b|\b[1-4]q\b|\b(first|second|third|fourth)\s+quarter\b/i.test(t);
    const isA = /(twelve|12)\s+months|(fiscal\s+)?years?\s+ended|\bfull[- ]?year\b|\bfy\s*'?\d{2,4}\b/i.test(t);
    const isYtd = /(six|nine|6|9)\s+months|year[- ]to[- ]date|\bytd\b/i.test(t);

    if (isQ && isA) return null;
    if (isYtd) return 'ytd';
    if (isQ) return 'quarter';
    if (isA) return 'annual';
    return null;
}

interface PeriodSpec {
    kind: 'quarter' | 'annual';
    key: string; // "2026 Q3" lub "2026"
}

function parseHeaderStackToPeriod(
    stack: string[],
    maxAllowedYear: number,
    allowBareYearAsAnnual = false
): PeriodSpec | null {
    const cleanParts = stack
        .map(s => normalizeGluedText(s.replace(/\(\d+\)|\[\d+\]/g, '')))
        .filter(Boolean);
    if (cleanParts.length === 0) return null;

    const full = cleanParts.join(' ');

    if (/%|percent|bps|basis|\b(change|variance|diff|vs\.?|chg)\b/i.test(full)) return null;
    if (/(six|nine|6|9)\s+months|year[- ]to[- ]date|\bytd\b/i.test(full)) return null;

    const checkYear = (yStr: string): string | null => {
        const y = parseInt(yStr, 10);
        if (!Number.isFinite(y) || y < 2005 || y > maxAllowedYear) return null;
        return String(y);
    };

    let m = full.match(/\b((?:19|20)\d{2})\s+Q([1-4])\b/i);
    if (m) {
        const y = checkYear(m[1]);
        return y ? { kind: 'quarter', key: `${y} Q${m[2]}` } : null;
    }
    m = full.match(/\bQ([1-4])\s*(?:FY)?\s*'?(\d{2,4})\b/i);
    if (m) {
        const y = checkYear(m[2].length === 2 ? `20${m[2]}` : m[2]);
        return y ? { kind: 'quarter', key: `${y} Q${m[1]}` } : null;
    }
    m = full.match(/\b([1-4])Q\s*'?(\d{2,4})\b/i);
    if (m) {
        const y = checkYear(m[2].length === 2 ? `20${m[2]}` : m[2]);
        return y ? { kind: 'quarter', key: `${y} Q${m[1]}` } : null;
    }

    const qToken = full.match(/\bQ([1-4])\b/i) || full.match(/\b([1-4])Q\b/i);
    const wordQ = full.match(/\b(first|second|third|fourth)\s+quarter\b/i);
    const yearMatch = full.match(/\b((?:19|20)\d{2})\b/);

    if ((qToken || wordQ) && yearMatch) {
        const y = checkYear(yearMatch[1]);
        if (!y) return null;
        const qNum = qToken
            ? qToken[1]
            : { first: '1', second: '2', third: '3', fourth: '4' }[wordQ![1].toLowerCase()];
        return { kind: 'quarter', key: `${y} Q${qNum}` };
    }

    const dur = parseDurationType(full);

    m = full.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s*((?:19|20)\d{2})\b/i);
    if (m) {
        const y = checkYear(m[2]);
        if (!y) return null;
        if (dur === 'annual') return { kind: 'annual', key: y };
        if (dur === 'quarter') return { kind: 'quarter', key: `${y} ${monthToQuarter(m[1])}` };
        return { kind: 'quarter', key: `${y} ${monthToQuarter(m[1])}` };
    }

    m = full.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
    if (m) {
        const mon = parseInt(m[1], 10);
        const y = checkYear(m[3].length === 2 ? `20${m[3]}` : m[3]);
        if (y && mon >= 1 && mon <= 12) {
            return dur === 'annual'
                ? { kind: 'annual', key: y }
                : { kind: 'quarter', key: `${y} ${monthNumToQuarter(mon)}` };
        }
    }

    const monOnly = extractMonthFromText(full);
    if (dur === 'quarter' && monOnly && yearMatch) {
        const y = checkYear(yearMatch[1]);
        return y ? { kind: 'quarter', key: `${y} ${monthToQuarter(monOnly)}` } : null;
    }

    if (dur === 'annual' && yearMatch) {
        const y = checkYear(yearMatch[1]);
        return y ? { kind: 'annual', key: y } : null;
    }
    m = full.match(/\b(?:full[- ]?year|fiscal\s+year|fy)\s*'?(\d{2,4})\b/i);
    if (m) {
        const y = checkYear(m[1].length === 2 ? `20${m[1]}` : m[1]);
        return y ? { kind: 'annual', key: y } : null;
    }

    if (allowBareYearAsAnnual && yearMatch && /^(?:(?:19|20)\d{2})$/.test(cleanParts[cleanParts.length - 1])) {
        const y = checkYear(yearMatch[1]);
        return y ? { kind: 'annual', key: y } : null;
    }

    return null;
}

interface GridCell {
    col: number;
    span: number;
    text: string;
}

function buildRowGrid($: cheerio.CheerioAPI, rows: any[]): GridCell[][] {
    const occupied: boolean[][] = [];
    const gridRows: GridCell[][] = [];

    for (let r = 0; r < rows.length; r++) {
        if (!occupied[r]) occupied[r] = [];
        const cells: GridCell[] = [];
        let c = 0;

        $(rows[r])
            .find('th, td')
            .each((_i, el) => {
                while (occupied[r][c]) c++;
                const span = Math.max(1, parseInt($(el).attr('colspan') || '1', 10) || 1);
                const rspan = Math.max(1, parseInt($(el).attr('rowspan') || '1', 10) || 1);
                const text = $(el).text().replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();

                for (let rr = 0; rr < rspan; rr++) {
                    if (!occupied[r + rr]) occupied[r + rr] = [];
                    for (let cc = 0; cc < span; cc++) {
                        occupied[r + rr][c + cc] = true;
                    }
                }

                cells.push({ col: c, span, text });
                c += span;
            });

        gridRows.push(cells);
    }

    return gridRows;
}

function findFirstDataRowIdx(gridRows: GridCell[][]): number {
    const limit = Math.min(10, gridRows.length);
    for (let r = 1; r < limit; r++) {
        const nonEmpty = gridRows[r].filter(c => c.text.length > 0);
        if (nonEmpty.length < 2) continue;

        const firstTxt = nonEmpty[0].text;
        if (!/^[A-Za-z(]/.test(firstTxt)) continue;
        if (/^(three|six|nine|twelve)\s+months|^quarters?\s+ended|^(fiscal\s+)?years?\s+ended|^\(?(dollars|in\s+(millions|thousands|billions)|millions|thousands)|^q[1-4]\b|^[1-4]q\b/i.test(firstTxt)) {
            continue;
        }

        let numericCount = 0;
        for (let i = 1; i < nonEmpty.length; i++) {
            const txt = nonEmpty[i].text;
            if (isStandaloneYearCell(txt)) continue;
            if (parseNumberCell(txt) !== null) numericCount++;
        }

        if (numericCount >= 1) return r;
    }
    return -1;
}

function parseDataRow(cells: GridCell[]): { label: string; values: { col: number; val: number; raw: string }[] } {
    const nonEmpty = cells.filter(c => c.text.length > 0);
    if (nonEmpty.length === 0) return { label: '', values: [] };

    const label = nonEmpty[0].text.replace(/\(\d+\)|\[\d+\]/g, '').trim();
    const values: { col: number; val: number; raw: string }[] = [];

    for (let i = 1; i < nonEmpty.length; i++) {
        let txt = nonEmpty[i].text;
        let col = nonEmpty[i].col;

        if ((txt === '$' || txt === '€' || txt === '£' || txt === '(') && i + 1 < nonEmpty.length) {
            txt = `${txt}${nonEmpty[i + 1].text}`;
            col = nonEmpty[i + 1].col;
            i++;
        }
        if (i + 1 < nonEmpty.length && nonEmpty[i + 1].text === ')') {
            txt += ')';
            i++;
        }

        const num = parseNumberCell(txt);
        if (num !== null) {
            values.push({ col, val: num, raw: txt });
        }
    }

    return { label, values };
}

function extractNonGaapNetIncomeFromExhibit(
    html: string,
    filingDate: string,
    debugOut?: string[]
): { annual: Record<string, number>; quarterly: Record<string, number> } {
    const annual: Record<string, number> = {};
    const quarterly: Record<string, number> = {};

    const filingYear = parseInt((filingDate || '').slice(0, 4), 10) || new Date().getFullYear();
    const maxAllowedYear = filingYear;

    const $ = cheerio.load(html);
    $('script, style, noscript, sup').remove();
    $('br').replaceWith(' ');

    const fullBodyText = $('body').text();
    const docScaleFallback = detectDocumentScaleFallback(fullBodyText);

    const recordValue = (kind: 'quarter' | 'annual', key: string, val: number) => {
        if (kind === 'annual') {
            if (annual[key] == null) annual[key] = val;
        } else {
            if (quarterly[key] == null) quarterly[key] = val;
        }
    };

    $('table').each((_ti, tableEl) => {
        const $table = $(tableEl);
        const rows = $table.find('tr').toArray();
        if (rows.length < 2 || rows.length > 260) return;

        const tableText = $table.text();
        const hasNonGaapRow = NON_GAAP_ROW_RE.test(tableText);
        const hasNonGaapMention = /\b(non[- ]?gaap|adjusted)\b/i.test(tableText) && /\bnet\s+(income|earnings)\b/i.test(tableText);
        if (!hasNonGaapRow && !hasNonGaapMention) return;

        const prevHeading = $table.prevAll('p, div, h1, h2, h3, h4').slice(0, 6).text();
        const parentPrevHeading = $table.parent().prevAll('p, div, h1, h2, h3, h4').slice(0, 3).text();
        const directCaption = $table.prevAll('p, div, h1, h2, h3, h4').first().text().replace(/\s+/g, ' ').trim();

        if (GUIDANCE_TABLE_RE.test(prevHeading.slice(-220)) || GUIDANCE_TABLE_RE.test(tableText.slice(0, 260))) {
            return;
        }

        const scale =
            detectScaleMultiplier(tableText.slice(0, 500)) !== 1
                ? detectScaleMultiplier(tableText.slice(0, 500))
                : detectScaleMultiplier(prevHeading.slice(-400)) !== 1
                ? detectScaleMultiplier(prevHeading.slice(-400))
                : detectScaleMultiplier(parentPrevHeading) !== 1
                ? detectScaleMultiplier(parentPrevHeading)
                : detectScaleMultiplier(tableText.slice(0, 2500)) !== 1
                ? detectScaleMultiplier(tableText.slice(0, 2500))
                : docScaleFallback;


        const gridRows = buildRowGrid($, rows);
        const firstDataRow = findFirstDataRowIdx(gridRows);
        if (firstDataRow <= 0) return;

        const colStacks: string[][] = [];
        for (let r = 0; r < firstDataRow; r++) {
            for (const cell of gridRows[r]) {
                if (!cell.text) continue;
                for (let k = 0; k < cell.span; k++) {
                    const idx = cell.col + k;
                    if (!colStacks[idx]) colStacks[idx] = [];
                    const prev = colStacks[idx][colStacks[idx].length - 1];
                    if (prev !== cell.text) colStacks[idx].push(cell.text);
                }
            }
        }

        const captionDur = directCaption.length <= 160 ? parseDurationType(directCaption) : null;
        const captionPeriod =
            directCaption.length <= 160 ? parseHeaderStackToPeriod([directCaption], maxAllowedYear, false) : null;

        let hasGaapCol = false;
        let hasNonGaapCol = false;
        const isNonGaapColAt: boolean[] = [];

        for (let c = 0; c < colStacks.length; c++) {
            const st = colStacks[c] || [];
            const normSt = st.map(s => normalizeGluedText(s.replace(/\(\d+\)|\[\d+\]/g, '')));
            if (normSt.some(s => GAAP_COL_RE.test(s))) hasGaapCol = true;
            const isNg = normSt.some(s => NON_GAAP_COL_RE.test(s));
            if (isNg) {
                hasNonGaapCol = true;
                isNonGaapColAt[c] = true;
            }
        }
        const isColumnarLayout = hasGaapCol && hasNonGaapCol;

        const colPeriodAt: (PeriodSpec | null)[] = [];
        for (let c = 0; c < colStacks.length; c++) {
            const st = colStacks[c] || [];
            colPeriodAt[c] = parseHeaderStackToPeriod(st, maxAllowedYear, captionDur === 'annual');
        }

        if (debugOut && debugOut.length < 3) {
            const uniqueCols = colStacks
                .map((st, idx) => (st?.length ? `c${idx}=[${st.join(' / ')}]=>${colPeriodAt[idx]?.key || 'null'}` : null))
                .filter(Boolean)
                .slice(0, 8);
            debugOut.push(`layout=${isColumnarLayout ? 'B' : 'A'} scale=${scale} ${uniqueCols.join(' | ')}`);
        }

        let activeSubPeriod: PeriodSpec | null = null;
        let skipYtdSubSection = false;

        for (let r = firstDataRow; r < gridRows.length; r++) {
            const parsed = parseDataRow(gridRows[r]);

            if (parsed.values.length === 0) {
                const rowTxt = gridRows[r].map(c => c.text).filter(Boolean).join(' ');
                if (rowTxt) {
                    const subDur = parseDurationType(rowTxt);
                    if (subDur === 'ytd') {
                        skipYtdSubSection = true;
                        activeSubPeriod = null;
                    } else {
                        const subPer = parseHeaderStackToPeriod([rowTxt], maxAllowedYear, false);
                        if (subPer) {
                            skipYtdSubSection = false;
                            activeSubPeriod = subPer;
                        }
                    }
                }
                continue;
            }

            if (skipYtdSubSection) continue;
            const label = parsed.label;
            if (!label || label.length > 95 || isExcludedRowLabel(label)) continue;

            const isCombinedNiEps = COMBINED_NI_EPS_RE.test(label);
            const matchLayoutA = NON_GAAP_ROW_RE.test(label);
            const matchLayoutB = isColumnarLayout && PLAIN_NET_INCOME_ROW_RE.test(label);
            if (!matchLayoutA && !matchLayoutB) continue;

            const seenInThisRow = new Set<string>();

            for (const item of parsed.values) {
                const col = item.col;
                if (isCombinedNiEps && /\.\d{2}$/.test(item.raw.replace(/[()$€£¥,\s]/g, ''))) {
                    continue;
                }

                const scaledVal = item.val * scale;
                // Odrzucamy ewidentnie nieskalowane pojedyncze liczby przy scale=1 (np. 4463 bez "in millions")
                if (scale === 1 && Math.abs(scaledVal) < 500) continue;

                if (matchLayoutB && !matchLayoutA) {
                    const isNg = isNonGaapColAt[col] || isNonGaapColAt[col - 1];
                    if (!isNg) continue;

                    const per =
                        colPeriodAt[col] ||
                        colPeriodAt[col - 1] ||
                        activeSubPeriod ||
                        captionPeriod;
                    if (per && !seenInThisRow.has(`${per.kind}:${per.key}`)) {
                        seenInThisRow.add(`${per.kind}:${per.key}`);
                        recordValue(per.kind, per.key, scaledVal);
                    }
                } else {
                    const per = colPeriodAt[col] || colPeriodAt[col - 1] || activeSubPeriod;
                    if (per && !seenInThisRow.has(`${per.kind}:${per.key}`)) {
                        seenInThisRow.add(`${per.kind}:${per.key}`);
                        recordValue(per.kind, per.key, scaledVal);
                    }
                }
            }
        }
    });

    return { annual, quarterly };
}

async function findExhibitUrls(
    cikInt: string,
    accn: string,
    primaryDoc?: string
): Promise<{ ex991: string | null; ex992: string | null }> {
    const accnNoDashes = accn.replace(/-/g, '');
    const baseDir = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}`;
    let ex991: string | null = null;
    let ex992: string | null = null;

    const indexHtml = await fetchSecText(`${baseDir}/${accn}-index.html`, 7000);
    if (indexHtml) {
        const $ = cheerio.load(indexHtml);
        $('table.tableFile tr').each((_i, tr) => {
            const tds = $(tr).find('td');
            if (tds.length < 4) return;

            const docType = $(tds[3]).text().trim().toUpperCase();
            const is991 = /^EX-99\.1\b|^99\.1\b/.test(docType);
            const is992 = /^EX-99\.2\b|^99\.2\b/.test(docType);
            if (!is991 && !is992) return;

            const rawHref = $(tds[2]).find('a').first().attr('href') || '';
            if (!rawHref) return;

            const cleanHref = rawHref.includes('doc=')
                ? decodeURIComponent(rawHref.split('doc=')[1].split('&')[0])
                : rawHref;

            if (/\.htm(l)?$/i.test(cleanHref)) {
                const fullUrl = cleanHref.startsWith('http')
                    ? cleanHref
                    : `https://www.sec.gov${cleanHref.startsWith('/') ? '' : '/'}${cleanHref}`;
                if (is991 && !ex991) ex991 = fullUrl;
                if (is992 && !ex992) ex992 = fullUrl;
            }
        });

        if (ex991 || ex992) return { ex991, ex992 };
    }

    const txt = await fetchSecText(`${baseDir}/index.json`, 6500);
    if (!txt) return { ex991: null, ex992: null };

    try {
        const json: any = JSON.parse(txt);
        const items: any[] = json?.directory?.item || [];
        const primaryLower = (primaryDoc || '').toLowerCase();

        const htmlFiles = items
            .map(it => String(it?.name || ''))
            .filter(name => /\.htm(l)?$/i.test(name) && !/index\.htm/i.test(name) && name.toLowerCase() !== primaryLower);

        const f991 =
            htmlFiles.find(n => /(ex|exhibit)[-_.]?99[-_.]?1|99[-_.]?1/i.test(n)) ||
            htmlFiles.find(n => /(press|release|earnings|q[1-4])/i.test(n));
        const f992 = htmlFiles.find(n => /(ex|exhibit)[-_.]?99[-_.]?2|99[-_.]?2/i.test(n));

        return {
            ex991: f991 ? `${baseDir}/${f991}` : null,
            ex992: f992 ? `${baseDir}/${f992}` : null
        };
    } catch {
        return { ex991: null, ex992: null };
    }
}

function hasItem202(rawItems: any): boolean {
    if (Array.isArray(rawItems)) {
        return rawItems.some(el =>
            String(el || '')
                .split(/[\s,;]+/)
                .map(s => s.trim())
                .includes('2.02')
        );
    }
    if (typeof rawItems === 'string') {
        return rawItems
            .split(/[\s,;]+/)
            .map(s => s.trim())
            .includes('2.02');
    }
    return false;
}

function collect8KItem202FromBlock(
    block: any,
    minDateIso: string,
    out: { accn: string; filingDate: string; primaryDoc: string }[],
    seen: Set<string>,
    maxCount: number
) {
    if (!block || !Array.isArray(block.form)) return;
    for (let i = 0; i < block.form.length && out.length < maxCount; i++) {
        const form = String(block.form[i] || '').toUpperCase().trim();
        if (form !== '8-K' && form !== '8-K/A') continue;

        const filingDate = String(block.filingDate?.[i] || '');
        if (filingDate && filingDate < minDateIso) continue;

        if (!hasItem202(block.items?.[i])) continue;

        const accn = String(block.accessionNumber?.[i] || '').trim();
        const primaryDoc = String(block.primaryDocument?.[i] || '').trim();
        if (!accn || seen.has(accn)) continue;
        seen.add(accn);
        out.push({ accn, filingDate, primaryDoc });
    }
}

function harmonizePeriodScales(map: Record<string, number>) {
    const scaledRef = Object.values(map)
        .map(v => Math.abs(v))
        .filter(v => v >= 1e7)
        .sort((a, b) => a - b);

    if (scaledRef.length === 0) return;
    const median = scaledRef[Math.floor(scaledRef.length / 2)];

    for (const [k, v] of Object.entries(map)) {
        const abs = Math.abs(v);
        if (abs === 0) continue;

        // Zaniżone (np. scale=1 dla 1,893 przy medianie 4,400,000,000)
        if (abs < 1e6 && median >= 1e7) {
            const ratio = median / abs;
            if (ratio > 2e5 && ratio < 5e6) map[k] = v * 1e6;
            else if (ratio > 300 && ratio < 3500) map[k] = v * 1e3;
        }
        // Zawyżone (np. 2016 BKNG w tysiącach pomnożone przez 1e6 -> 3.28T przy medianie 4.4B)
        else if (abs > median * 300) {
            const ratio = abs / median;
            if (ratio > 2e5 && ratio < 5e6) map[k] = v / 1e6;
            else if (ratio > 300 && ratio < 3500) map[k] = v / 1e3;
        }
    }
}


function fillMissingAnnualsFromQuarters(
    annualByPeriod: Record<string, number>,
    quarterlyByPeriod: Record<string, number>
) {
    const years = new Set<string>();
    for (const k of Object.keys(quarterlyByPeriod)) {
        const y = k.slice(0, 4);
        if (/^\d{4}$/.test(y)) years.add(y);
    }

    for (const y of years) {
        if (annualByPeriod[y] != null) continue;
        const q1 = quarterlyByPeriod[`${y} Q1`];
        const q2 = quarterlyByPeriod[`${y} Q2`];
        const q3 = quarterlyByPeriod[`${y} Q3`];
        const q4 = quarterlyByPeriod[`${y} Q4`];
        if (q1 != null && q2 != null && q3 != null && q4 != null) {
            annualByPeriod[y] = q1 + q2 + q3 + q4;
        }
    }
}

function computeTtmFromQuarterlyMap(quarterlyByPeriod: Record<string, number>): number | null {
    const minRecentYear = new Date().getFullYear() - 2;
    const keys = Object.keys(quarterlyByPeriod).sort((a, b) => {
        const [ya, qa] = a.split(' Q').map(Number);
        const [yb, qb] = b.split(' Q').map(Number);
        return (yb * 4 + qb) - (ya * 4 + qa);
    });
    if (keys.length < 4) return null;

    const latestYear = parseInt(keys[0].slice(0, 4), 10);
    if (!Number.isFinite(latestYear) || latestYear < minRecentYear) return null;

    const top4 = keys.slice(0, 4);
    const toIdx = (k: string) => {
        const [y, q] = k.split(' Q').map(Number);
        return y * 4 + (q - 1);
    };
    const latestIdx = toIdx(top4[0]);
    for (let i = 1; i < 4; i++) {
        if (toIdx(top4[i]) !== latestIdx - i) return null;
    }

    return top4.reduce((sum, k) => sum + quarterlyByPeriod[k], 0);
}

export async function fetchSec8KNormalizedIncome(
    ticker: string,
    resolveSecCik: (tk: string) => Promise<string | null>,
    maxYears = 10,
    forceRefresh = false
): Promise<NormalizedIncomePayload> {
    loadDiskCacheOnce();

    const tk = String(ticker || '').trim().toUpperCase();
    const empty: NormalizedIncomePayload = {
        source: 'none',
        annualValues: [],
        quarterlyValues: [],
        annualByPeriod: {},
        quarterlyByPeriod: {},
        ttm: null,
        filingsScanned: 0
    };
    if (!tk) return empty;

    const cacheKey = `${tk}::${maxYears}y`;
    const cached = secNormCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL_MS) {
        return cached.data;
    }

    if (!forceRefresh && inFlightRequests.has(cacheKey)) {
        return inFlightRequests.get(cacheKey)!;
    }

    const runPromise = (async (): Promise<NormalizedIncomePayload> => {
        const cikPadded = await resolveSecCik(tk);
        if (!cikPadded) return empty;

        const cikInt = cikPadded.replace(/^0+/, '');
        const subText = await fetchSecText(`https://data.sec.gov/submissions/CIK${cikPadded}.json`);
        if (!subText) return empty;

        let subJson: any;
        try {
            subJson = JSON.parse(subText);
        } catch {
            return empty;
        }

        const minYear = new Date().getFullYear() - maxYears;
        const minDateIso = `${minYear}-01-01`;
        const maxFilings = maxYears * 4 + 4;

        const targets: { accn: string; filingDate: string; primaryDoc: string }[] = [];
        const seenAccn = new Set<string>();

        collect8KItem202FromBlock(subJson?.filings?.recent, minDateIso, targets, seenAccn, maxFilings);

        const archiveFiles: any[] = Array.isArray(subJson?.filings?.files) ? subJson.filings.files : [];
        for (const f of archiveFiles) {
            if (targets.length >= maxFilings) break;
            if (f?.filingTo && String(f.filingTo) < minDateIso) continue;
            if (!f?.name) continue;

            const archText = await fetchSecText(`https://data.sec.gov/submissions/${f.name}`);
            if (!archText) continue;
            try {
                const archJson = JSON.parse(archText);
                collect8KItem202FromBlock(archJson, minDateIso, targets, seenAccn, maxFilings);
            } catch {}
        }

        targets.sort((a, b) => b.filingDate.localeCompare(a.filingDate));

        const exhibitEntries = (
            await mapWithConcurrency(targets, 2, async t => {
                const urls = await findExhibitUrls(cikInt, t.accn, t.primaryDoc);
                return { ...t, ex991: urls.ex991, ex992: urls.ex992 };
            })
        ).filter(x => Boolean(x.ex991 || x.ex992));

        const annualByPeriod: Record<string, number> = {};
        const quarterlyByPeriod: Record<string, number> = {};
        let scannedCount = 0;
        const newestDebugSamples: string[] = [];

        const parsedResults = await mapWithConcurrency(exhibitEntries, 2, async entry => {
            const isNewest = entry === exhibitEntries[0];
            const merged = {
                annual: {} as Record<string, number>,
                quarterly: {} as Record<string, number>
            };

            if (entry.ex991) {
                const html1 = await fetchSecText(entry.ex991, 10000);
                if (html1) {
                    scannedCount++;
                    const p1 = extractNonGaapNetIncomeFromExhibit(html1, entry.filingDate, isNewest ? newestDebugSamples : undefined);
                    Object.assign(merged.annual, p1.annual);
                    Object.assign(merged.quarterly, p1.quarterly);
                }
            }

            if (Object.keys(merged.quarterly).length === 0 && entry.ex992) {
                const html2 = await fetchSecText(entry.ex992, 10000);
                if (html2) {
                    scannedCount++;
                    const p2 = extractNonGaapNetIncomeFromExhibit(html2, entry.filingDate, isNewest ? newestDebugSamples : undefined);
                    for (const [k, v] of Object.entries(p2.annual)) {
                        if (merged.annual[k] == null) merged.annual[k] = v;
                    }
                    for (const [k, v] of Object.entries(p2.quarterly)) {
                        if (merged.quarterly[k] == null) merged.quarterly[k] = v;
                    }
                }
            }

            return merged;
        });

        for (const parsed of parsedResults) {
            for (const [k, v] of Object.entries(parsed.annual)) {
                if (annualByPeriod[k] == null) annualByPeriod[k] = v;
            }
            for (const [k, v] of Object.entries(parsed.quarterly)) {
                if (quarterlyByPeriod[k] == null) quarterlyByPeriod[k] = v;
            }
        }

        harmonizePeriodScales(annualByPeriod);
        harmonizePeriodScales(quarterlyByPeriod);
        fillMissingAnnualsFromQuarters(annualByPeriod, quarterlyByPeriod);

        const sortedAnnualKeys = Object.keys(annualByPeriod).sort((a, b) => a.localeCompare(b));
        const sortedQuarterKeys = Object.keys(quarterlyByPeriod).sort((a, b) => a.localeCompare(b));

        const annualValues = sortedAnnualKeys.map(k => annualByPeriod[k]);
        const quarterlyValues = sortedQuarterKeys.map(k => quarterlyByPeriod[k]);

        const latestAnnualKey = sortedAnnualKeys[sortedAnnualKeys.length - 1];
        const latestAnnualYear = latestAnnualKey ? parseInt(latestAnnualKey, 10) : 0;
        const recentAnnualFallback =
            latestAnnualYear >= new Date().getFullYear() - 2 ? annualByPeriod[latestAnnualKey] : null;

        const ttm = computeTtmFromQuarterlyMap(quarterlyByPeriod) ?? recentAnnualFallback;

        const hasData = annualValues.length > 0 || quarterlyValues.length > 0;
        const payload: NormalizedIncomePayload = {
            source: hasData ? 'sec_8k' : 'none',
            annualValues,
            quarterlyValues,
            annualByPeriod,
            quarterlyByPeriod,
            ttm,
            filingsScanned: scannedCount
        };

        if (hasData) {
            secNormCache.set(cacheKey, { ts: Date.now(), data: payload });
            persistDiskCache();
        }

        const sampleA = sortedAnnualKeys.slice(-4).map(k => `${k}:${Math.round(annualByPeriod[k] / 1e6)}M`).join(', ');
        const sampleQ = sortedQuarterKeys.slice(-4).map(k => `${k}:${Math.round(quarterlyByPeriod[k] / 1e6)}M`).join(', ');
        console.log(
            `[NormalizedIncome SEC 8-K] ${tk}: targets=${targets.length}, exhibits=${exhibitEntries.length}, scanned=${scannedCount}, annual=${sortedAnnualKeys.length} [${sampleA}], quarterly=${sortedQuarterKeys.length} [${sampleQ}], ttm=${ttm}`
        );
        if (sortedQuarterKeys.length < 6 && newestDebugSamples.length > 0) {
            console.log(`[NormalizedIncome SEC DEBUG] ${tk}:`, newestDebugSamples);
        }

        return payload;
    })();

    inFlightRequests.set(cacheKey, runPromise);
    try {
        return await runPromise;
    } finally {
        inFlightRequests.delete(cacheKey);
    }
}
