import { BrowserWindow, ipcMain } from 'electron';
import * as cheerio from 'cheerio';

type KpicSource = 'Stockie' | 'SEC EDGAR' | 'Business of Apps';

export interface KpicPoint {
    period: string;
    value: number | null;
    raw: string;
}

export interface KpicMetric {
    id: string;
    name: string;
    category: 'operational' | 'segment' | 'financial';
    unit: string;
    source: KpicSource;
    series: KpicPoint[];
    latestPeriod: string;
    latestValue: string;
    yoyChangePct: number | null;
}

export interface KpicPayload {
    ticker: string;
    companyName: string;
    source: 'stockie' | 'sec_edgar' | 'businessofapps' | 'none';
    sourceUrl: string | null;
    fallbackUrl: string | null;
    fetchedAt: string;
    highlights: string[];
    metrics: KpicMetric[];
    warnings: string[];
}

const KPIC_CACHE_TTL = 60 * 60 * 1000; // 1h
const kpicCache = new Map<string, { ts: number; data: KpicPayload }>();

const SCRAPE_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
};

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

const OPERATIONAL_DRIVER_RE =
    /\b(membership|memberships|subscriber|subscribers|member|members|net add|net addition|additions|user|users|mau|dau|wau|active|vehicle|vehicles|car|cars|auto|delivery|deliveries|production|unit|units|shipment|shipments|sold|sales volume|store|stores|restaurant|restaurants|location|locations|same[- ]store|comparable|arpu|arppu|average revenue per|arm|download|downloads|install|installs|trip|trips|ride|rides|booking|bookings|night|nights|flight|flights|passenger|passengers|load factor|gmv|tpv|transaction|transactions|order|orders|customer|customers|account|accounts|merchant|merchants|fleet|aircraft|room|rooms|revpar|headcount|employee|employees|iphone|ipad|mac|airpods|watch|stream|streams|hour|hours|view|views|ad impression|click|backlog|capacity|megawatt|gigawatt|barrel|ounce|ton|tonne|churn|constant currency|payment volume|processed transactions|gross bookings|monthly active|daily active)\b/i;

const FINANCIAL_STATEMENT_RE =
    /\b(liabilities|minority interest|selling general|sg&a|research\s*(&|and)\s*development|r&d|eps|earnings per share|net income|gross profit|operating income|operating expense|cost of revenue|cost of goods|cogs|ebitda|ebit\b|free cash flow|operating cash flow|cash flow|total assets|current assets|total debt|long term debt|short term debt|shareholders? equity|stockholders? equity|retained earnings|depreciation|amortization|interest expense|tax provision|income tax|capital expenditure|capex|market cap|enterprise value|p\/e|dividend|shares outstanding|weighted average)\b/i;

const SEGMENT_RE =
    /\b(segment|geography|region|ucan|emea|latam|apac|americas|europe|asia|japan|china|north america|international|streaming revenue|cloud|services|advertising|subscription revenue|product revenue|revenue by)\b/i;

function classifyMetricCategory(name: string): KpicMetric['category'] {
    const clean = name.trim();
    if (OPERATIONAL_DRIVER_RE.test(clean)) return 'operational';
    if (FINANCIAL_STATEMENT_RE.test(clean) || /^(total\s+)?(revenue|profit|cash|debt|assets|equity)$/i.test(clean)) {
        return 'financial';
    }
    if (SEGMENT_RE.test(clean)) return 'segment';
    return 'financial';
}

function slugifyCompany(name: string): string {
    return (name || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-');
}

function normalizeUnitHint(suf: string, isPct: boolean, isCurrency: boolean): string {
    if (isPct) return '%';
    const prefix = isCurrency ? '$' : '';
    if (suf === 't' || suf === 'tn' || suf === 'trillion') return `${prefix}T`;
    if (suf === 'b' || suf === 'bn' || suf === 'billion') return `${prefix}B`;
    if (suf === 'm' || suf === 'mm' || suf === 'million') return `${prefix}M`;
    if (suf === 'k' || suf === 'thousand') return `${prefix}K`;
    return prefix;
}

function parseNumericCell(raw: string): { value: number | null; unitHint: string } {
    const s = String(raw || '').replace(/\u00A0/g, ' ').trim();
    if (!s || /^(-|—|–|n\/a|na|null)$/i.test(s)) return { value: null, unitHint: '' };

    const isPct = s.includes('%');
    const isCurrency = /[$€£¥]/.test(s);
    const isParenNeg = /^\(.*\)$/.test(s);
    const cleaned = s.replace(/[()$€£¥,%\s]/g, '');

    const m = cleaned.match(/^(-?\d+(?:\.\d+)?)(trillion|billion|million|thousand|tn|bn|mm|m|b|k|t)?$/i);
    if (!m) {
        const m2 = s.match(/(-?\d[\d,]*(?:\.\d+)?)\s*(trillion|billion|million|thousand|tn|bn|mm|k|m|b)?/i);
        if (!m2) return { value: null, unitHint: '' };
        const n = parseFloat(m2[1].replace(/,/g, ''));
        if (!Number.isFinite(n)) return { value: null, unitHint: '' };
        const suf = (m2[2] || '').toLowerCase();
        return { value: isParenNeg ? -Math.abs(n) : n, unitHint: normalizeUnitHint(suf, isPct, isCurrency) };
    }

    const num = parseFloat(m[1]);
    if (!Number.isFinite(num)) return { value: null, unitHint: '' };
    const suf = (m[2] || '').toLowerCase();
    return { value: isParenNeg ? -Math.abs(num) : num, unitHint: normalizeUnitHint(suf, isPct, isCurrency) };
}

function isPeriodLabel(str: string): boolean {
    const s = (str || '').trim();
    return (
        /^(19|20)\d{2}$/.test(s) ||
        /^FY\s?'?\d{2,4}$/i.test(s) ||
        /^Q[1-4]\s*'?\d{2,4}$/i.test(s) ||
        /^(19|20)\d{2}\s*Q[1-4]$/i.test(s) ||
        /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},?\s+(19|20)\d{2}$/i.test(s) ||
        /^TTM$/i.test(s)
    );
}

function parsePeriodSortKey(period: string): number {
    const s = String(period || '').trim();
    let m = s.match(/^Q([1-4])\s*'?(\d{2,4})$/i);
    if (m) {
        const y = m[2].length === 2 ? 2000 + parseInt(m[2], 10) : parseInt(m[2], 10);
        return y * 10 + parseInt(m[1], 10);
    }
    m = s.match(/^(\d{4})\s*Q([1-4])$/i);
    if (m) return parseInt(m[1], 10) * 10 + parseInt(m[2], 10);
    m = s.match(/^(?:FY\s*'?)?(\d{4})$/i);
    if (m) return parseInt(m[1], 10) * 10 + 5;
    if (/^TTM$/i.test(s)) return 99999;
    return 0;
}

function extractUnitFromHeading(title: string): string {
    const m = (title || '').match(/\(([^)]{1,24})\)/);
    return m ? m[1].trim() : '';
}

function buildMetric(
    name: string,
    series: KpicPoint[],
    source: KpicSource,
    explicitUnit = ''
): KpicMetric | null {
    const dedup = new Map<string, KpicPoint>();
    for (const p of series) {
        if (!p.period || (p.value === null && !p.raw)) continue;
        if (!dedup.has(p.period)) dedup.set(p.period, p);
    }
    const valid = Array.from(dedup.values());
    if (valid.length === 0) return null;

    if (valid.every(p => parsePeriodSortKey(p.period) > 0)) {
        valid.sort((a, b) => parsePeriodSortKey(a.period) - parsePeriodSortKey(b.period));
    }

    const numericPts = valid.filter(p => p.value !== null) as (KpicPoint & { value: number })[];
    const lastPt = valid[valid.length - 1];
    let yoyChangePct: number | null = null;

    if (numericPts.length >= 2) {
        const currPt = numericPts[numericPts.length - 1];
        const qMatch = currPt.period.match(/^Q([1-4])\s*(\d{4})$/i);
        let prevPt = numericPts[numericPts.length - 2];
        if (qMatch) {
            const targetPrev = `Q${qMatch[1]} ${parseInt(qMatch[2], 10) - 1}`;
            const foundYoY = numericPts.find(p => p.period.toUpperCase() === targetPrev.toUpperCase());
            if (foundYoY) prevPt = foundYoY;
        }
        if (prevPt && prevPt.value !== 0) {
            yoyChangePct = ((currPt.value - prevPt.value) / Math.abs(prevPt.value)) * 100;
        }
    }

    return {
        id: `${source.toLowerCase().replace(/\s+/g, '_')}_${name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        name: name.trim(),
        category: classifyMetricCategory(name),
        unit: explicitUnit || extractUnitFromHeading(name),
        source,
        series: valid,
        latestPeriod: lastPt.period,
        latestValue: lastPt.raw || (lastPt.value != null ? String(lastPt.value) : '—'),
        yoyChangePct
    };
}

// ==========================================
// --- 1. PARSER STOCKIE.IO (PRIMARY) ---
// ==========================================

function extractMetricsFromNextData(jsonObj: any): KpicMetric[] {
    const metrics: KpicMetric[] = [];
    const seen = new Set<string>();

    const walk = (node: any, depth = 0) => {
        if (!node || typeof node !== 'object' || depth > 9) return;
        if (Array.isArray(node)) {
            for (const item of node) {
                if (item && typeof item === 'object') {
                    const mName = item.name || item.title || item.label || item.metric || item.kpiName;
                    const arr = item.data || item.values || item.series || item.points || item.history;
                    if (typeof mName === 'string' && Array.isArray(arr) && arr.length >= 2) {
                        const pts: KpicPoint[] = [];
                        for (const pt of arr) {
                            if (!pt || typeof pt !== 'object') continue;
                            const per = String(pt.period || pt.year || pt.fiscalYear || pt.date || pt.label || '').trim();
                            const rawVal = pt.value ?? pt.val ?? pt.amount ?? pt.formattedValue;
                            if (!per || rawVal === undefined || rawVal === null) continue;
                            const num = typeof rawVal === 'number' ? rawVal : parseNumericCell(String(rawVal)).value;
                            pts.push({ period: per, value: num, raw: String(pt.formattedValue ?? rawVal) });
                        }
                        const built = buildMetric(mName, pts, 'Stockie', String(item.unit || ''));
                        if (built && !seen.has(built.name.toLowerCase())) {
                            seen.add(built.name.toLowerCase());
                            metrics.push(built);
                        }
                    }
                }
                walk(item, depth + 1);
            }
            return;
        }
        for (const val of Object.values(node)) walk(val, depth + 1);
    };

    walk(jsonObj);
    return metrics;
}

function findCardHeadingForTable($: cheerio.CheerioAPI, $table: cheerio.Cheerio<any>): string {
    const direct = $table.prevAll('h1, h2, h3, h4, caption').first().text().replace(/\s+/g, ' ').trim();
    if (direct && direct.length <= 120) return direct;

    let curr = $table.parent();
    for (let depth = 0; depth < 5 && curr.length; depth++) {
        const headingEl = curr.find('h2, h3, h4').first();
        if (headingEl.length) {
            const txt = headingEl.text().replace(/\s+/g, ' ').trim();
            if (txt && txt.length <= 120 && !/^kpi charts$/i.test(txt)) return txt;
        }
        const prevSib = curr.prevAll('h2, h3, h4, div, p').first();
        if (prevSib.length && prevSib.find('table').length === 0) {
            const firstLine = (prevSib.text() || '')
                .split('\n')
                .map(s => s.trim())
                .filter(s => s && !/^no longer reported/i.test(s) && !/^last reported/i.test(s))[0];
            if (firstLine && firstLine.length >= 3 && firstLine.length <= 100 && !isPeriodLabel(firstLine)) {
                return firstLine;
            }
        }
        curr = curr.parent();
    }
    return '';
}

function parseStockieTablesHtml(html: string, source: KpicSource = 'Stockie'): KpicMetric[] {
    const $ = cheerio.load(html);
    $('nav, header, footer, script, style, noscript').remove();

    const metrics: KpicMetric[] = [];
    const seen = new Set<string>();

    $('table').each((_ti, tableEl) => {
        const $table = $(tableEl);
        const rows = $table.find('tr').toArray();
        if (rows.length < 2) return;

        const nearestHeading = findCardHeadingForTable($, $table);
        const headerCells = $(rows[0])
            .find('th, td')
            .map((_i, el) => $(el).text().replace(/\s+/g, ' ').trim())
            .get();

        if (headerCells.length < 2) return;

        const periodCols: { idx: number; period: string }[] = [];
        for (let c = 1; c < headerCells.length; c++) {
            if (isPeriodLabel(headerCells[c])) {
                periodCols.push({ idx: c, period: headerCells[c] });
            }
        }
        if (periodCols.length < 2) return;

        for (let r = 1; r < rows.length; r++) {
            const cells = $(rows[r])
                .find('th, td')
                .map((_i, el) => $(el).text().replace(/\s+/g, ' ').trim())
                .get();

            const rawRowLabel = (cells[0] || '').trim();
            const isGenericRow = !rawRowLabel || /^(value|total|metric|amount|count)$/i.test(rawRowLabel);

            let metricName = isGenericRow ? nearestHeading : rawRowLabel;
            if (rawRowLabel && /^total$/i.test(rawRowLabel) && nearestHeading) {
                metricName = `${nearestHeading} (Total)`;
            }
            if (!metricName || metricName.length < 2 || metricName.length > 120) continue;
            if (/^(value|total)$/i.test(metricName)) continue;

            const pts: KpicPoint[] = [];
            let unitHint = '';
            for (const pc of periodCols) {
                const raw = cells[pc.idx] || '';
                const parsed = parseNumericCell(raw);
                if (!unitHint && parsed.unitHint) unitHint = parsed.unitHint;
                pts.push({ period: pc.period, value: parsed.value, raw });
            }

            const built = buildMetric(metricName, pts, source, unitHint);
            if (built && !seen.has(built.name.toLowerCase())) {
                seen.add(built.name.toLowerCase());
                metrics.push(built);
            }
        }
    });

    return metrics;
}

// ==========================================
// --- 1b. BUSINESS OF APPS (Cloudflare) ---
// ==========================================

const BOA_URLS: Record<string, string> = {
    NFLX: 'https://www.businessofapps.com/data/netflix-statistics/'
};

const CF_TITLE_RE = /just a moment|attention required|checking your browser|verify(ing)? you are human|chwileczkę|sprawdzanie/i;
const NOT_FOUND_TITLE_RE = /\b404\b|not found|page not found/i;
const GENERIC_HEADER_RE = /^(value|total|number|count|amount|metric|figure|data)$/i;

function resolveBusinessOfAppsUrl(
    ticker: string,
    companyName: string,
    customUrl: string | undefined,
    allowDerived: boolean
): string | null {
    if (customUrl && /businessofapps\.com/i.test(customUrl)) return customUrl;
    if (BOA_URLS[ticker]) return BOA_URLS[ticker];
    if (!allowDerived) return null;
    const slug = slugifyCompany(
        companyName.replace(/\b(inc|incorporated|corp|corporation|company|co|ltd|plc|holdings?|group)\b\.?/gi, '')
    );
    return slug ? `https://www.businessofapps.com/data/${slug}-statistics/` : null;
}

function cleanBoaUserAgent(ua: string): string {
    // Usuwa tokeny "Electron/x" i nazwę aplikacji - zostaje zwykły UA Chromium zgodny z platformą
    return ua
        .replace(/\sElectron\/\S+/i, '')
        .replace(/\s[A-Za-z0-9_.-]+\/\d[\w.]*(?=\sChrome\/)/, '');
}

function findPrecedingHeading($: cheerio.CheerioAPI, $el: cheerio.Cheerio<any>): string {
    let curr = $el;
    for (let d = 0; d < 6 && curr.length; d++) {
        const h = curr.prevAll('h2, h3, h4').first();
        if (h.length) return h.text().replace(/\s+/g, ' ').trim();
        curr = curr.parent();
    }
    return '';
}

function cleanBoaHeading(h: string): string {
    return h
        .replace(/\([^)]*\)/g, ' ')
        .replace(/\b(19|20)\d{2}\s*[-–]\s*(19|20)?\d{2,4}\b/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Business of Apps ma tabele "Year | Revenue ($bn)" - okresy w PIERWSZEJ KOLUMNIE,
 * a każda kolejna kolumna to osobna metryka. Obsługujemy też klasyczny układ (okresy w nagłówku).
 */
function parseBusinessOfAppsTablesHtml(html: string): KpicMetric[] {
    const $ = cheerio.load(html);
    $('nav, header, footer, aside, script, style, noscript').remove();

    const metrics: KpicMetric[] = [];
    const seen = new Set<string>();
    const cellsOf = (tr: any): string[] =>
        $(tr)
            .find('th, td')
            .map((_i, el) => $(el).text().replace(/\u00A0/g, ' ').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim())
            .get();

    $('table').each((_ti, tableEl) => {
        const $table = $(tableEl);
        const rows = $table.find('tr').toArray();
        if (rows.length < 3) return;

        const header = cellsOf(rows[0]);
        if (header.length < 2) return;

        const body = rows.slice(1).map(cellsOf).filter(c => c.length >= 2);
        const periodRows = body.filter(c => isPeriodLabel(c[0]));
        if (periodRows.length < 2) return;

        const heading = cleanBoaHeading(findPrecedingHeading($, $table));

        for (let col = 1; col < header.length; col++) {
            const rawHeader = header[col] || '';
            const headerUnit = extractUnitFromHeading(rawHeader);
            let name = rawHeader.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

            if (!name || GENERIC_HEADER_RE.test(name)) name = heading;
            else if (seen.has(name.toLowerCase()) && heading) name = `${heading} – ${name}`;
            if (!name || seen.has(name.toLowerCase())) continue;

            let unitHint = headerUnit;
            const pts: KpicPoint[] = periodRows.map(c => {
                const raw = c[col] || '';
                const parsed = parseNumericCell(raw);
                if (!unitHint && parsed.unitHint) unitHint = parsed.unitHint;
                return { period: c[0], value: parsed.value, raw };
            });
            if (pts.filter(p => p.value !== null).length < 2) continue;

            const built = buildMetric(name, pts, 'Business of Apps', unitHint);
            if (built) {
                seen.add(built.name.toLowerCase());
                metrics.push(built);
            }
        }
    });

    // Układ klasyczny (okresy w nagłówku)
    for (const m of parseStockieTablesHtml(html, 'Business of Apps')) {
        if (!seen.has(m.name.toLowerCase())) {
            seen.add(m.name.toLowerCase());
            metrics.push(m);
        }
    }
    return metrics;
}

type CfWaitResult = 'ok' | 'blocked' | 'empty';

async function waitForCloudflareClear(win: BrowserWindow, timeoutMs: number): Promise<CfWaitResult> {
    const start = Date.now();
    let emptyTicks = 0;

    while (Date.now() - start < timeoutMs) {
        if (win.isDestroyed()) return 'blocked';

        const state: { title: string; tables: number; ready: string } | null = await win.webContents
            .executeJavaScript(
                `(() => ({ title: document.title || '', tables: document.querySelectorAll('table').length, ready: document.readyState }))()`
            )
            .catch(() => null); // kontekst JS bywa niszczony przy przekierowaniu po challenge

        if (state) {
            const isChallenge = CF_TITLE_RE.test(state.title);
            if (!isChallenge && state.tables > 0) return 'ok';
            if (!isChallenge && state.ready === 'complete' && state.tables === 0) {
                // strona załadowana, bez tabel (np. 404) - nie ma sensu czekać dalej
                if (NOT_FOUND_TITLE_RE.test(state.title) || ++emptyTicks >= 4) return 'empty';
            } else {
                emptyTicks = 0;
            }
        }
        await new Promise(r => setTimeout(r, 1000));
    }
    return 'blocked';
}

async function scrapeBoaViaBrowser(
    url: string,
    interactive: boolean
): Promise<{ status: CfWaitResult; url: string; html: string }> {
    let win: BrowserWindow | null = null;
    try {
        win = new BrowserWindow({
            show: interactive,
            width: interactive ? 980 : 1366,
            height: interactive ? 760 : 900,
            title: 'Weryfikacja Cloudflare – businessofapps.com',
            autoHideMenuBar: true,
            webPreferences: {
                partition: 'persist:businessofapps-kpic', // trwały cf_clearance między uruchomieniami
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
                backgroundThrottling: false // ukryte okno nie może dławić JS challenge'u
            }
        });
        win.webContents.setAudioMuted(true);
        win.webContents.setUserAgent(cleanBoaUserAgent(win.webContents.getUserAgent()));

        // nie await: challenge robi przekierowania, które kończą loadURL błędem ERR_ABORTED
        win.webContents.loadURL(url).catch(() => {});

        const status = await waitForCloudflareClear(win, interactive ? 120_000 : 25_000);
        if (status !== 'ok') return { status, url, html: '' };

        const html: string = await win.webContents
            .executeJavaScript(`
                (async () => {
                    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                    for (let i = 0; i < 8; i++) { window.scrollBy(0, 1500); await sleep(250); }
                    window.scrollTo(0, 0);
                    await sleep(300);
                    return document.documentElement.outerHTML;
                })();
            `)
            .catch(() => '');

        return { status: html ? 'ok' : 'empty', url: win.webContents.getURL() || url, html };
    } catch (err) {
        console.warn('[KPIC BoA] browser scrape failed:', err);
        return { status: 'blocked', url, html: '' };
    } finally {
        if (win && !win.isDestroyed()) win.destroy();
    }
}

async function scrapeBusinessOfAppsKpis(
    url: string,
    allowInteractive: boolean
): Promise<{ url: string; metrics: KpicMetric[]; blocked: boolean }> {
    // 1) szybka próba zwykłym fetch (czasem Cloudflare przepuszcza)
    const quick = await fetchTextFast(url, SCRAPE_HEADERS, 6500);
    if (quick?.ok && quick.text) {
        const metrics = parseBusinessOfAppsTablesHtml(quick.text);
        if (metrics.length > 0) return { url: quick.url, metrics, blocked: false };
    }

    // 2) ukryte okno Chromium
    let res = await scrapeBoaViaBrowser(url, false);

    // 3) widoczne okno - tylko gdy użytkownik jawnie wybrał to źródło
    if (res.status === 'blocked' && allowInteractive) {
        res = await scrapeBoaViaBrowser(url, true);
    }

    if (res.status !== 'ok') return { url, metrics: [], blocked: res.status === 'blocked' };
    return { url: res.url, metrics: parseBusinessOfAppsTablesHtml(res.html), blocked: false };
}

async function fetchTextFast(
    url: string,
    headers: Record<string, string>,
    timeoutMs = 8000
): Promise<{ ok: boolean; status: number; url: string; text: string } | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const resp = await fetch(url, { headers, redirect: 'follow', signal: controller.signal });
        const text = await resp.text();
        return { ok: resp.ok, status: resp.status, url: resp.url || url, text };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function scrapeStockieViaHiddenWindow(
    candidateUrl: string,
    ticker: string
): Promise<{ url: string; html: string; interceptedPayloads: any[] } | null> {
    let hiddenWin: BrowserWindow | null = null;
    try {
        hiddenWin = new BrowserWindow({
            show: false,
            width: 1440,
            height: 2200,
            webPreferences: {
                partition: 'stockie-kpic-scraper',
                offscreen: true,
                contextIsolation: true,
                nodeIntegration: false
            }
        });
        hiddenWin.webContents.setAudioMuted(true);

        hiddenWin.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
            if (['image', 'media', 'font'].includes(details.resourceType)) {
                return callback({ cancel: true });
            }
            callback({ cancel: false });
        });

        await Promise.race([
            hiddenWin.loadURL(candidateUrl, { userAgent: SCRAPE_HEADERS['User-Agent'] }).catch(() => {}),
            new Promise<void>(r => setTimeout(r, 8500))
        ]);

        const pageState: { is404: boolean } = await hiddenWin.webContents
            .executeJavaScript(`(() => ({ is404: /404|not found/i.test(document.title + ' ' + (document.querySelector('h1')?.textContent || '')) }))()`)
            .catch(() => ({ is404: false }));

        if (pageState.is404) {
            await Promise.race([
                hiddenWin.loadURL('https://stockie.io/', { userAgent: SCRAPE_HEADERS['User-Agent'] }).catch(() => {}),
                new Promise<void>(r => setTimeout(r, 6500))
            ]);

            const foundHref: string | null = await hiddenWin.webContents
                .executeJavaScript(`
                    (async () => {
                        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                        const inp = document.querySelector('input[type="search"], input[placeholder*="Search" i], input');
                        if (!inp) return null;
                        inp.focus();
                        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
                        if (setter) setter.call(inp, ${JSON.stringify(ticker)});
                        else inp.value = ${JSON.stringify(ticker)};
                        inp.dispatchEvent(new Event('input', { bubbles: true }));
                        await sleep(1400);
                        const links = Array.from(document.querySelectorAll('a[href*="/company/"]'));
                        const exact = links.find(a => (a.getAttribute('href') || '').toUpperCase().endsWith('/' + ${JSON.stringify(ticker.toUpperCase())}));
                        return (exact || links[0])?.href || null;
                    })();
                `)
                .catch(() => null);

            if (foundHref) {
                await Promise.race([
                    hiddenWin.loadURL(foundHref, { userAgent: SCRAPE_HEADERS['User-Agent'] }).catch(() => {}),
                    new Promise<void>(r => setTimeout(r, 7500))
                ]);
            }
        }

        const extracted: { html: string; nextData: any } = await hiddenWin.webContents
            .executeJavaScript(`
                (async () => {
                    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                    await sleep(1400);

                    for (let step = 0; step < 6; step++) {
                        window.scrollBy(0, 1400);
                        await sleep(350);
                    }
                    window.scrollTo(0, 0);
                    await sleep(400);

                    const dataBtns = Array.from(document.querySelectorAll('button')).filter(b =>
                        /^data$/i.test((b.textContent || '').trim())
                    );
                    for (const btn of dataBtns.slice(0, 35)) {
                        btn.click();
                        await sleep(80);
                    }
                    if (dataBtns.length > 0) await sleep(900);

                    let nextData = null;
                    try {
                        const nd = document.getElementById('__NEXT_DATA__');
                        if (nd && nd.textContent) nextData = JSON.parse(nd.textContent);
                    } catch {}

                    return { html: document.documentElement.outerHTML, nextData };
                })();
            `)
            .catch(() => ({ html: '', nextData: null }));

        return {
            url: hiddenWin.webContents.getURL() || candidateUrl,
            html: extracted.html,
            interceptedPayloads: extracted.nextData ? [extracted.nextData] : []
        };
    } catch (err) {
        console.warn(`[KPIC Stockie] hiddenWin failed for ${ticker}:`, err);
        return null;
    } finally {
        if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy();
    }
}

async function scrapeStockieKpis(
    ticker: string,
    companyName: string,
    customUrl?: string
): Promise<{ url: string | null; metrics: KpicMetric[] }> {
    const slug = slugifyCompany(companyName);
    const candidateUrls = [
        ...(customUrl && customUrl.includes('stockie.io') ? [customUrl] : []),
        ...(slug ? [`https://stockie.io/company/${slug}/${ticker}`] : []),
        `https://stockie.io/company/${ticker}`
    ];

    for (const url of candidateUrls) {
        const res = await fetchTextFast(url, SCRAPE_HEADERS, 6500);
        if (!res || !res.ok || !res.text) continue;

        const $ = cheerio.load(res.text);
        const nextRaw = $('#__NEXT_DATA__').html();
        let metrics: KpicMetric[] = [];

        if (nextRaw) {
            try {
                metrics = extractMetricsFromNextData(JSON.parse(nextRaw));
            } catch {}
        }
        if (metrics.length === 0) {
            metrics = parseStockieTablesHtml(res.text);
        }
        if (metrics.length > 0) {
            return { url: res.url, metrics };
        }
    }

    const primaryUrl = candidateUrls[0] || `https://stockie.io/company/${ticker}`;
    const winRes = await scrapeStockieViaHiddenWindow(primaryUrl, ticker);
    if (winRes) {
        let metrics: KpicMetric[] = [];
        for (const payload of winRes.interceptedPayloads) {
            metrics = metrics.concat(extractMetricsFromNextData(payload));
        }
        if (metrics.length === 0 && winRes.html) {
            metrics = parseStockieTablesHtml(winRes.html);
        }
        if (metrics.length > 0) {
            return { url: winRes.url, metrics };
        }
    }

    return { url: primaryUrl, metrics: [] };
}

// ==========================================
// --- 2. FALLBACK: SEC EDGAR (8-K / 10-Q / 10-K) ---
// ==========================================

const SNAPSHOT_METRIC_RE =
    /\b(member|members|membership|memberships|subscriber|subscribers|user|users|mau|dau|wau|customer|customers|account|accounts|merchant|merchants|store|stores|restaurant|restaurants|location|locations|employee|employees|headcount|fleet|aircraft|room|rooms|backlog|capacity|carrying amount|principal balance)\b/i;

const FLOW_METRIC_RE =
    /\b(add|addition|additions|revenue|sales|sold|volume|origination|originations|shipment|shipments|delivery|deliveries|production|booking|bookings|trip|trips|ride|rides|order|orders|transaction|transactions|stream|streams|download|downloads|install|installs|view|views|gmv|tpv)\b/i;

function resolveFyToQ4(metricName: string, points: KpicPoint[]): KpicPoint[] {
    const byPeriod = new Map<string, KpicPoint>();
    for (const p of points) {
        if (p.period && !byPeriod.has(p.period)) byPeriod.set(p.period, p);
    }

    const hasQuarters = Array.from(byPeriod.keys()).some(k => /^Q[1-4]\s+\d{4}$/.test(k));
    if (!hasQuarters) return points;

    const isSnapshot = SNAPSHOT_METRIC_RE.test(metricName) && !FLOW_METRIC_RE.test(metricName);
    const out = new Map(byPeriod);

    for (const [period, fyPt] of byPeriod.entries()) {
        const m = period.match(/^FY\s+(\d{4})$/);
        if (!m) continue;
        const year = m[1];
        const q4Key = `Q4 ${year}`;

        if (!out.has(q4Key) && fyPt.value !== null) {
            if (isSnapshot) {
                // Stan na koniec roku z 10-K = Q4
                out.set(q4Key, { ...fyPt, period: q4Key });
            } else {
                // Przepływ: Q4 = FY - (Q1 + Q2 + Q3)
                const q1 = byPeriod.get(`Q1 ${year}`)?.value;
                const q2 = byPeriod.get(`Q2 ${year}`)?.value;
                const q3 = byPeriod.get(`Q3 ${year}`)?.value;
                if (q1 != null && q2 != null && q3 != null) {
                    const q4Val = Number((fyPt.value - (q1 + q2 + q3)).toPrecision(6));
                    out.set(q4Key, { period: q4Key, value: q4Val, raw: q4Val.toLocaleString('en-US') });
                }
            }
        }

        // Usuń słupek FY z wykresu kwartalnego, żeby nie mieszać okresów
        out.delete(period);
    }

    return Array.from(out.values());
}


async function mapWithConcurrency<T, R>(
    items: T[],
    limit: number,
    delayMs: number,
    fn: (item: T) => Promise<R>
): Promise<R[]> {
    const results: R[] = new Array(items.length);
    let nextIdx = 0;

    const worker = async () => {
        while (nextIdx < items.length) {
            const idx = nextIdx++;
            results[idx] = await fn(items[idx]);
            if (delayMs > 0 && nextIdx < items.length) {
                await new Promise(r => setTimeout(r, delayMs));
            }
        }
    };

    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

function normalizeMetricKey(label: string): string {
    return label
        .toLowerCase()
        .replace(/\(\s*(in\s+)?(thousands|millions|billions|%|usd|\$)\s*\)/gi, '')
        .replace(/[*†‡§]+/g, '')
        .replace(/\(\d+\)|\[\d+\]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function unitScaleMultiplier(unit: string): number | null {
    const u = unit.replace(/[$€£¥\s]/g, '').toUpperCase();
    if (u === 'K') return 1e3;
    if (u === 'M') return 1e6;
    if (u === 'B') return 1e9;
    if (u === 'T') return 1e12;
    return null;
}

function rescalePoints(points: KpicPoint[], fromUnit: string, toUnit: string): KpicPoint[] {
    const fromMul = unitScaleMultiplier(fromUnit);
    const toMul = unitScaleMultiplier(toUnit);
    if (!fromMul || !toMul || fromMul === toMul) return points;

    const factor = fromMul / toMul;
    return points.map(p =>
        p.value === null
            ? p
            : {
                  ...p,
                  value: Number((p.value * factor).toPrecision(6)),
                  raw: `${(p.value * factor).toFixed(2)} ${toUnit}`.trim()
              }
    );
}


function normalizeSecPeriodLabel(raw: string, headerContext = ''): string | null {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return null;

    // Gotowe formaty: "Q3 2025", "2025 Q3", "FY 2024", "2024"
    let m = s.match(/^(Q[1-4])\s*'?(\d{2,4})$/i);
    if (m) {
        const y = m[2].length === 2 ? `20${m[2]}` : m[2];
        return `${m[1].toUpperCase()} ${y}`;
    }
    m = s.match(/^(\d{4})\s*(Q[1-4])$/i);
    if (m) return `${m[2].toUpperCase()} ${m[1]}`;
    m = s.match(/^(?:FY\s*'?)?((?:19|20)\d{2})$/i);
    if (m) {
        if (/three months/i.test(headerContext)) {
            const qm = headerContext.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i);
            if (qm) return `${monthToQuarter(qm[1])} ${m[1]}`;
        }
        return `FY ${m[1]}`;
    }

    // Daty typu "September 30, 2025", "Dec 31, 2024", "March 31, 2025"
    m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+((?:19|20)\d{2})\b/i);
    if (m) {
        const mon = m[1].slice(0, 3).toLowerCase();
        const year = m[2];
        if (/year ended|twelve months|annual|fiscal year/i.test(headerContext)) {
            return `FY ${year}`;
        }
        return `${monthToQuarter(mon)} ${year}`;
    }

    return null;
}

function monthToQuarter(mon3: string): string {
    const m = mon3.slice(0, 3).toLowerCase();
    if (['jan', 'feb', 'mar'].includes(m)) return 'Q1';
    if (['apr', 'may', 'jun'].includes(m)) return 'Q2';
    if (['jul', 'aug', 'sep'].includes(m)) return 'Q3';
    return 'Q4';
}

// Łączy rozbite komórki SEC (np. ["$", "12.5"] -> ["$12.5"], ["(", "15", ")"] -> ["(15)"])
function cleanSecTableRow($: cheerio.CheerioAPI, tr: any): string[] {
    const rawCells = $(tr)
        .find('th, td')
        .map((_i, el) => $(el).text().replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim())
        .get();

    const merged: string[] = [];
    for (let i = 0; i < rawCells.length; i++) {
        const c = rawCells[i];
        if (!c) continue;
        if ((c === '$' || c === '€' || c === '£' || c === '(') && i + 1 < rawCells.length && rawCells[i + 1]) {
            merged.push(`${c}${rawCells[i + 1]}`);
            i++;
        } else if ((c === '%' || c === ')') && merged.length > 0) {
            merged[merged.length - 1] += c;
        } else {
            merged.push(c);
        }
    }
    return merged;
}

function parseSecKpiTablesHtml(html: string): Map<string, { points: KpicPoint[]; unit: string }> {
    const $ = cheerio.load(html);
    $('script, style, noscript').remove();

    const collected = new Map<string, { points: KpicPoint[]; unit: string }>();

    $('table').each((_ti, tableEl) => {
        const $table = $(tableEl);
        const rows = $table.find('tr').toArray();
        if (rows.length < 2 || rows.length > 140) return;

        // Szybki pre-filtr: tabela musi zawierać choć jedno słowo kluczowe drivera operacyjnego lub segmentu
        const tableText = $table.text();
        if (!OPERATIONAL_DRIVER_RE.test(tableText) && !SEGMENT_RE.test(tableText)) return;

        const scaleHint = /\bin millions\b/i.test(tableText)
            ? 'M'
            : /\bin thousands\b/i.test(tableText)
            ? 'K'
            : /\bin billions\b/i.test(tableText)
            ? 'B'
            : '';

        // Szukamy wiersza z okresami w pierwszych 4 wierszach tabeli
        let headerContext = '';
        let periodRowIdx = -1;
        let periods: string[] = [];

        for (let r = 0; r < Math.min(4, rows.length); r++) {
            const cells = cleanSecTableRow($, rows[r]);
            const rowJoined = cells.join(' ');
            const candidatePeriods = cells
                .map(c => normalizeSecPeriodLabel(c, headerContext))
                .filter((p): p is string => Boolean(p));

            if (candidatePeriods.length >= 2) {
                periodRowIdx = r;
                periods = candidatePeriods;
                break;
            }
            headerContext += ' ' + rowJoined;
        }

        if (periodRowIdx === -1 || periods.length < 2) return;

        // Wewnątrz pętli $('table').each(...) w parseSecKpiTablesHtml,
        // zaraz po znalezieniu `periods` i `headerContext`:

        const hasThreeMonths = /three months/i.test(headerContext);
        const hasYtd = /(six|nine)\s+months|year\s+to\s+date|\bytd\b/i.test(headerContext);

        // Jeśli cała tabela to wyłącznie dane narastające (6M/9M bez 3M), pomijamy ją,
        // żeby nie mieszać YTD z pojedynczymi kwartałami:
        if (hasYtd && !hasThreeMonths) return;

        // Jeśli w jednej tabeli są obok siebie 3M i 6M/9M, ten sam okres (np. Q3 2026)
        // pojawi się dwukrotnie — bierzemy tylko pierwsze wystąpienia (kolumny 3M):
        const seenPeriodsInTable = new Set<string>();
        const validPeriodIndices: { idx: number; period: string }[] = [];
        for (let i = 0; i < periods.length; i++) {
            const p = periods[i];
            if (seenPeriodsInTable.has(p)) continue;
            seenPeriodsInTable.add(p);
            validPeriodIndices.push({ idx: i, period: p });
        }

        for (let r = periodRowIdx + 1; r < rows.length; r++) {
            const cells = cleanSecTableRow($, rows[r]);
            if (cells.length < 3) continue;

            const label = cells[0].replace(/\(\d+\)|\[\d+\]/g, '').trim();
            if (!label || label.length < 3 || label.length > 110) continue;

            // W SEC EDGAR zachowujemy wyłącznie drivery operacyjne i segmenty (odcinamy zwykły bilans/RZiS)
            const cat = classifyMetricCategory(label);
            if (cat === 'financial') continue;

            // Bierzemy wartości odpowiadające wykrytym kolumnom okresów
            const valCells = cells.slice(1).filter(c => !/^[-–—]$/.test(c) || c.length === 1);
            if (valCells.length < periods.length) continue;

            const pts: KpicPoint[] = [];
            let unitHint = extractUnitFromHeading(label) || scaleHint;

            for (const { idx, period } of validPeriodIndices) {
                const raw = valCells[idx] || '';
                const parsed = parseNumericCell(raw);
                if (parsed.value === null) continue;
                if (!unitHint && parsed.unitHint) unitHint = parsed.unitHint;
                pts.push({ period, value: parsed.value, raw });
            }

            if (pts.length >= 2) {
                const key = normalizeMetricKey(label);
                if (!key) continue;
                const existing = collected.get(key);
                if (existing) {
                    existing.points.push(...pts);
                    if (!existing.unit && unitHint) existing.unit = unitHint;
                } else {
                    collected.set(key, { points: pts, unit: unitHint });
                }
            }

        }
    });

    return collected;
}

function extractSecHighlights(html: string): string[] {
    const $ = cheerio.load(html);
    $('script, style, table').remove();

    const out: string[] = [];
    const seen = new Set<string>();

    $('li, p').each((_i, el) => {
        if (out.length >= 10) return false;
        const txt = $(el).text().replace(/\s+/g, ' ').trim();
        if (
            txt.length >= 35 &&
            txt.length <= 280 &&
            /\d/.test(txt) &&
            OPERATIONAL_DRIVER_RE.test(txt) &&
            !seen.has(txt)
        ) {
            seen.add(txt);
            out.push(txt);
        }
    });

    return out;
}

async function findExhibit991Url(cikInt: string, accn: string): Promise<string | null> {
    const accnNoDashes = accn.replace(/-/g, '');
    const indexJsonUrl = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/index.json`;
    const res = await fetchTextFast(indexJsonUrl, SEC_HEADERS, 6500);
    if (!res || !res.ok) return null;

    try {
        const json: any = JSON.parse(res.text);
        const items: any[] = json?.directory?.item || [];
        const htmlFiles = items
            .map(it => String(it?.name || ''))
            .filter(name => /\.htm(l)?$/i.test(name) && !/index\.htm/i.test(name));

        const ex99 =
            htmlFiles.find(n => /(ex|exhibit)[-_.]?99[-_.]?1|99[-_.]1/i.test(n)) ||
            htmlFiles.find(n => /(press|release|earnings|q[1-4])/i.test(n));

        if (!ex99) return null;
        return `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${ex99}`;
    } catch {
        return null;
    }
}

async function scrapeSecEdgarKpis(
    ticker: string,
    resolveSecCik: (tk: string) => Promise<string | null>,
    customUrl?: string
): Promise<{ url: string | null; metrics: KpicMetric[]; highlights: string[] }> {
    if (customUrl && customUrl.includes('sec.gov')) {
        const res = await fetchTextFast(customUrl, SEC_HEADERS, 10000);
        if (res && res.ok && res.text) {
            const map = parseSecKpiTablesHtml(res.text);
            const metrics: KpicMetric[] = [];
            map.forEach((v, k) => {
                const name = k.replace(/\b\w/g, ch => ch.toUpperCase());
                const built = buildMetric(name, v.points, 'SEC EDGAR', v.unit);
                if (built) metrics.push(built);
            });
            return { url: res.url, metrics, highlights: extractSecHighlights(res.text) };
        }
    }

    const cikPadded = await resolveSecCik(ticker);
    if (!cikPadded) return { url: null, metrics: [], highlights: [] };

    const cikInt = cikPadded.replace(/^0+/, '');
    const subRes = await fetchTextFast(`https://data.sec.gov/submissions/CIK${cikPadded}.json`, SEC_HEADERS, 8000);
    if (!subRes || !subRes.ok) return { url: null, metrics: [], highlights: [] };

    let subJson: any = null;
    try {
        subJson = JSON.parse(subRes.text);
    } catch {
        return { url: null, metrics: [], highlights: [] };
    }

    const recent = subJson?.filings?.recent;
    if (!recent || !Array.isArray(recent.form)) return { url: null, metrics: [], highlights: [] };

    const MAX_8K = 10;
    const MAX_10Q = 8;
    const MAX_10K = 2;

    const eightKAccns: string[] = [];
    const tenQUrls: string[] = [];
    const tenKUrls: string[] = [];

    for (let i = 0; i < recent.form.length; i++) {
        const form = String(recent.form[i] || '');
        const accn = String(recent.accessionNumber?.[i] || '');
        const primaryDoc = String(recent.primaryDocument?.[i] || '');
        const items: string[] = Array.isArray(recent.items?.[i]) ? recent.items[i] : [];
        if (!accn) continue;

        const docUrl = primaryDoc
            ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accn.replace(/-/g, '')}/${primaryDoc}`
            : null;

        if (form === '8-K' && items.includes('2.02') && eightKAccns.length < MAX_8K) {
            eightKAccns.push(accn);
        } else if (form === '10-Q' && docUrl && tenQUrls.length < MAX_10Q) {
            tenQUrls.push(docUrl);
        } else if (/^(10-K|20-F)$/.test(form) && docUrl && tenKUrls.length < MAX_10K) {
            tenKUrls.push(docUrl);
        }

        if (eightKAccns.length >= MAX_8K && tenQUrls.length >= MAX_10Q && tenKUrls.length >= MAX_10K) {
            break;
        }
    }

    const mergedMap = new Map<string, { displayName: string; points: KpicPoint[]; unit: string }>();
    let primarySourceUrl: string | null = null;
    let highlights: string[] = [];

    const ingestHtml = (html: string, url: string) => {
        if (!primarySourceUrl) primarySourceUrl = url;
        const parsed = parseSecKpiTablesHtml(html);

        parsed.forEach((v, rawKey) => {
            const key = normalizeMetricKey(rawKey);
            if (!key) return;

            const existing = mergedMap.get(key);
            if (existing) {
                const targetUnit = existing.unit || v.unit;
                const incomingPts = targetUnit && v.unit ? rescalePoints(v.points, v.unit, targetUnit) : v.points;
                existing.points.push(...incomingPts);
                if (!existing.unit && v.unit) existing.unit = v.unit;
            } else {
                const displayName = rawKey.replace(/\b\w/g, ch => ch.toUpperCase());
                mergedMap.set(key, { displayName, points: [...v.points], unit: v.unit });
            }
        });

        if (highlights.length === 0) {
            highlights = extractSecHighlights(html);
        }
    };

    // 1. Pobierz ostatnie 10 komunikatów 8-K (Exhibit 99.1) równolegle z limitem
    const ex99Urls = (
        await mapWithConcurrency(eightKAccns, 4, 120, accn => findExhibit991Url(cikInt, accn))
    ).filter((u): u is string => Boolean(u));

    const eightKDocs = await mapWithConcurrency(ex99Urls, 4, 150, async url => ({
        url,
        res: await fetchTextFast(url, SEC_HEADERS, 8500)
    }));

    for (const { url, res } of eightKDocs) {
        if (res?.ok && res.text) ingestHtml(res.text, url);
    }

    // Sprawdź głębokość historii (ile okresów ma najlepsza metryka), nie tylko liczbę metryk
    const maxSeriesDepth = () => {
        let best = 0;
        mergedMap.forEach(entry => {
            const uniquePeriods = new Set(entry.points.filter(p => p.value !== null).map(p => p.period)).size;
            if (uniquePeriods > best) best = uniquePeriods;
        });
        return best;
    };

    // 2. Jeśli z 8-K jest mało metryk LUB historia jest krótka (< 6 okresów), dociągnij 10-Q i 10-K
    if (mergedMap.size < 3 || maxSeriesDepth() < 6) {
        const extraUrls = [...tenQUrls, ...tenKUrls];
        const extraDocs = await mapWithConcurrency(extraUrls, 3, 180, async url => ({
            url,
            res: await fetchTextFast(url, SEC_HEADERS, 12000)
        }));

        for (const { url, res } of extraDocs) {
            if (res?.ok && res.text) ingestHtml(res.text, url);
        }
    }

    const metrics: KpicMetric[] = [];
    mergedMap.forEach(entry => {
        const normalizedPoints = resolveFyToQ4(entry.displayName, entry.points);
        const built = buildMetric(entry.displayName, normalizedPoints, 'SEC EDGAR', entry.unit);
        if (built) metrics.push(built);
    });


    return {
        url: primarySourceUrl || `https://www.sec.gov/edgar/browse/?CIK=${cikPadded}`,
        metrics,
        highlights
    };
}


// ==========================================
// --- REJESTRACJA HANDLERA IPC ---
// ==========================================

export function registerKpicHandlers(deps: {
    yahooFinance: any;
    resolveSecCik: (tk: string) => Promise<string | null>;
}) {
    ipcMain.handle(
        'get-kpic-data',
        async (
            _event,
            params: {
                ticker: string;
                companyName?: string;
                customUrl?: string;
                preferSource?: 'auto' | 'stockie' | 'sec_edgar' | 'businessofapps';
                forceRefresh?: boolean;
            }
        ): Promise<KpicPayload> => {
            const tk = String(params?.ticker || '').trim().toUpperCase();
            const preferSource = params?.preferSource || 'auto';
            const customUrl = params?.customUrl?.trim() || undefined;

            if (!tk) {
                return {
                    ticker: '',
                    companyName: '',
                    source: 'none',
                    sourceUrl: null,
                    fallbackUrl: null,
                    fetchedAt: new Date().toISOString(),
                    highlights: [],
                    metrics: [],
                    warnings: ['Brak tickera.']
                };
            }

            const cacheKey = `${tk}_${preferSource}_${customUrl || 'default'}`;
            const cached = kpicCache.get(cacheKey);
            if (!params?.forceRefresh && cached && Date.now() - cached.ts < KPIC_CACHE_TTL) {
                return cached.data;
            }

            let companyName = params?.companyName?.trim() || '';
            if (!companyName || companyName.toUpperCase() === tk) {
                try {
                    const q = await deps.yahooFinance.quote(tk);
                    companyName = q?.longName || q?.shortName || tk;
                } catch {
                    companyName = tk;
                }
            }

            const warnings: string[] = [];
            let source: KpicPayload['source'] = 'none';
            let sourceUrl: string | null = null;
            let fallbackUrl: string | null = null;
            let metrics: KpicMetric[] = [];
            let highlights: string[] = [];

            // 1. Primary: Stockie.io
            if (preferSource === 'auto' || preferSource === 'stockie') {
                const st = await scrapeStockieKpis(tk, companyName, customUrl);
                sourceUrl = st.url;
                if (st.metrics.length > 0) {
                    source = 'stockie';
                    metrics = st.metrics;
                } else if (preferSource === 'stockie') {
                    warnings.push(`Nie udało się pobrać KPI ze Stockie.io dla ${tk}.`);
                }
            }

            // 2. Business of Apps 
            if (metrics.length === 0 && (preferSource === 'auto' || preferSource === 'businessofapps')) {
                const explicit = preferSource === 'businessofapps';
                const boaUrl = resolveBusinessOfAppsUrl(tk, companyName, customUrl, explicit);

                if (boaUrl) {
                    const boa = await scrapeBusinessOfAppsKpis(boaUrl, explicit);
                    fallbackUrl = boa.url;
                    if (boa.metrics.length > 0) {
                        source = 'businessofapps';
                        sourceUrl = boa.url;
                        metrics = boa.metrics;
                    } else if (boa.blocked) {
                        warnings.push(
                            `Cloudflare zablokował businessofapps.com dla ${tk}. Wybierz to źródło ręcznie, aby otworzyć okno weryfikacji.`
                        );
                    } else if (explicit) {
                        warnings.push(`Brak tabel KPI na Business of Apps dla ${tk}.`);
                    }
                } else if (explicit) {
                    warnings.push(`Nie znaleziono strony Business of Apps dla ${tk}.`);
                }
            }


            // 3. Fallback: SEC EDGAR (8-K Ex-99.1 / 10-Q / 10-K)
            if (metrics.length === 0 && (preferSource === 'auto' || preferSource === 'sec_edgar')) {
                const sec = await scrapeSecEdgarKpis(tk, deps.resolveSecCik, customUrl);
                fallbackUrl = sec.url;
                if (sec.metrics.length > 0 || sec.highlights.length > 0) {
                    source = 'sec_edgar';
                    sourceUrl = sec.url;
                    metrics = sec.metrics;
                    highlights = sec.highlights;
                } else {
                    warnings.push(
                        `Brak tabel KPI zarówno na Stockie.io, jak i w raportach SEC EDGAR dla ${tk}.`
                    );
                }
            }

            const orderMap = { operational: 0, segment: 1, financial: 2 };
            metrics.sort((a, b) => orderMap[a.category] - orderMap[b.category]);

            const payload: KpicPayload = {
                ticker: tk,
                companyName,
                source,
                sourceUrl,
                fallbackUrl,
                fetchedAt: new Date().toISOString(),
                highlights,
                metrics,
                warnings
            };

            if (metrics.length > 0 || highlights.length > 0) {
                kpicCache.set(cacheKey, { ts: Date.now(), data: payload });
            }

            return payload;
        }
    );
}