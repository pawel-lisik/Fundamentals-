// src/esgAnalyzer.ts
import { app, BrowserWindow, ipcMain } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

interface EsgDeps {
    yahooFinance: any;
    resolveSecCik: (ticker: string) => Promise<string | null>;
}

const ESG_CACHE_TTL = 14 * 24 * 60 * 60 * 1000; // 14 dni
const esgCache = new Map<string, { ts: number; data: any }>();
let esgDiskCacheLoaded = false;

const BROWSER_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

function getEsgCachePath(): string {
    return path.join(app.getPath('userData'), 'esg-disk-cache-v7.json');
}


function loadEsgCacheOnce() {
    if (esgDiskCacheLoaded) return;
    esgDiskCacheLoaded = true;
    try {
        const p = getEsgCachePath();
        if (fs.existsSync(p)) {
            const raw = JSON.parse(fs.readFileSync(p, 'utf-8'));
            for (const [k, v] of Object.entries(raw || {})) {
                const entry = v as { ts: number; data: any };
                if (entry?.ts && entry?.data && Date.now() - entry.ts < ESG_CACHE_TTL) {
                    esgCache.set(k, entry);
                }
            }
        }
    } catch (err) {
        console.warn('[ESG] Błąd odczytu cache dyskowego:', err);
    }
}

function persistEsgCache() {
    try {
        const obj: Record<string, any> = {};
        esgCache.forEach((val, key) => {
            obj[key] = val;
        });
        fs.writeFileSync(getEsgCachePath(), JSON.stringify(obj), 'utf-8');
    } catch (err) {
        console.warn('[ESG] Błąd zapisu cache dyskowego:', err);
    }
}

function unwrapNum(v: any): number | null {
    const raw = v && typeof v === 'object' && 'raw' in v ? v.raw : v;
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
}

function slugifyCompanyName(name: string): string {
    return (name || '')
        .toLowerCase()
        .replace(/&/g, ' and ')
        .replace(/[.,'’"()]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
}

function buildKnowEsgSlugCandidates(longName: string, shortName: string): string[] {
    const rawNames = [longName, shortName].filter(Boolean);
    const candidates: string[] = [];

    for (const raw of rawNames) {
        const fullSlug = slugifyCompanyName(raw);
        if (fullSlug && !candidates.includes(fullSlug)) candidates.push(fullSlug);

        const stripped = raw
            .replace(/\b(inc|incorporated|corp|corporation|co|company|plc|ltd|limited|llc|sa|nv|ag|se|holdings|group)\b\.?/gi, '')
            .trim();
        const strippedSlug = slugifyCompanyName(stripped);
        if (strippedSlug && !candidates.includes(strippedSlug)) candidates.push(strippedSlug);
    }

    return candidates.slice(0, 4);
}

function createScraperWindow(partition: string): BrowserWindow {
    const win = new BrowserWindow({
        show: false,
        width: 1400,
        height: 2400,
        webPreferences: {
            partition,
            offscreen: true,
            contextIsolation: true,
            nodeIntegration: false
        }
    });
    win.webContents.setAudioMuted(true);
    win.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, cb) => {
        if (['image', 'media', 'font'].includes(details.resourceType)) return cb({ cancel: true });
        cb({ cancel: false });
    });
    return win;
}

function scoreToLsegGrade(score: number | null): string | null {
    if (score == null || !Number.isFinite(score)) return null;
    if (score > 91.66) return 'A+';
    if (score > 83.33) return 'A';
    if (score > 75.0) return 'A-';
    if (score > 66.66) return 'B+';
    if (score > 58.33) return 'B';
    if (score > 50.0) return 'B-';
    if (score > 41.66) return 'C+';
    if (score > 33.33) return 'C';
    if (score > 25.0) return 'C-';
    if (score > 16.66) return 'D+';
    if (score > 8.33) return 'D';
    return 'D-';
}

// =========================================================================
// 1. SCRAPER KNOWESG (TYLKO Key Insights + przycisk Download report)
// =========================================================================
async function scrapeKnowEsg(longName: string, shortName: string, ticker: string) {
    const slugs = buildKnowEsgSlugCandidates(longName, shortName);
    const empty = {
        found: false,
        pageUrl: slugs[0] ? `https://knowesg.com/esg-ratings/${slugs[0]}` : 'https://knowesg.com/esg-ratings',
        reportUrl: null as string | null,
        reportLabel: null as string | null,
        keyInsights: [] as string[]
    };

    let hiddenWin: BrowserWindow | null = null;
    try {
        hiddenWin = createScraperWindow('knowesg-scraper');

        let loadedUrl: string | null = null;
        for (const slug of slugs) {
            const candidateUrl = `https://knowesg.com/esg-ratings/${slug}`;
            try {
                await hiddenWin.loadURL(candidateUrl, { userAgent: BROWSER_UA });
                const check: { ok: boolean } = await hiddenWin.webContents.executeJavaScript(`
                    (async () => {
                        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                        for (let i = 0; i < 14; i++) {
                            const txt = (document.body?.innerText || '');
                            if (/key insights|download report|esg rating providers|not found|404/i.test(txt)) break;
                            await sleep(300);
                        }
                        const title = document.title || '';
                        const mainTxt = (document.querySelector('main')?.innerText || document.body?.innerText || '');
                        const is404 = /404|page not found|cannot be found/i.test(title) || /page not found|404/i.test(mainTxt.slice(0, 600));
                        const hasCompanyProfile = /key insights|download report|covered by \\d+ esg|esg ratings/i.test(mainTxt);
                        return { ok: !is404 && hasCompanyProfile };
                    })();
                `);
                if (check.ok) {
                    loadedUrl = hiddenWin.webContents.getURL() || candidateUrl;
                    break;
                }
            } catch {
                // Próbujemy kolejnego sluga
            }
        }

        if (!loadedUrl) {
            const q = (shortName || longName || ticker)
                .replace(/\b(inc|corp|corporation|plc|ltd)\b\.?/gi, '')
                .replace(/[.,]/g, '')
                .trim();
            const searchUrl = `https://knowesg.com/esg-ratings?q=${encodeURIComponent(q)}`;
            try {
                await hiddenWin.loadURL(searchUrl, { userAgent: BROWSER_UA });
                const firstHref: string | null = await hiddenWin.webContents.executeJavaScript(`
                    (async () => {
                        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                        for (let i = 0; i < 12; i++) {
                            const a = Array.from(document.querySelectorAll('main a[href*="/esg-ratings/"], a[href*="/esg-ratings/"]'))
                                .find(el => {
                                    if (el.closest('nav, header, footer')) return false;
                                    const h = el.getAttribute('href') || '';
                                    return /\\/esg-ratings\\/[a-z0-9-]+$/i.test(h);
                                });
                            if (a) return new URL(a.getAttribute('href'), window.location.origin).href;
                            await sleep(350);
                        }
                        return null;
                    })();
                `);
                if (firstHref) {
                    await hiddenWin.loadURL(firstHref, { userAgent: BROWSER_UA });
                    loadedUrl = firstHref;
                }
            } catch {
                // Brak dopasowania
            }
        }

        if (!loadedUrl) {
            console.log(`[ESG KnowESG] ${ticker}: brak profilu na KnowESG.`);
            return empty;
        }

        const extracted: any = await hiddenWin.webContents.executeJavaScript(`
            (async () => {
                const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                for (let i = 0; i < 14; i++) {
                    const txt = (document.body?.innerText || '');
                    if (/key insights|download report/i.test(txt)) break;
                    await sleep(300);
                }

                const norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();

                // 1. Zewnętrzny link "Download report" (poza nav/header/footer i domeną knowesg.com)
                let reportUrl = null;
                let reportLabel = null;
                const anchors = Array.from(document.querySelectorAll('a[href]')).filter(a => !a.closest('nav, header, footer'));

                for (const a of anchors) {
                    const txt = norm(a.textContent);
                    const rawHref = (a.getAttribute('href') || '').trim();
                    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) continue;

                    let absHref = '';
                    try { absHref = new URL(rawHref, window.location.href).href; } catch { continue; }
                    if (/^https?:\\/\\/(www\\.)?knowesg\\.com/i.test(absHref)) continue;

                    const isBtnMatch =
                        /download\\s+report/i.test(txt) ||
                        /read\\s+.{0,45}report/i.test(txt) ||
                        /\\.pdf(\\?|$)/i.test(absHref) ||
                        /(sustainability|esg|impact|csr|corporate\\s+responsibility).{0,25}report/i.test(txt);

                    if (isBtnMatch) {
                        reportUrl = absHref;
                        reportLabel = txt || 'Download report';
                        break;
                    }
                }

                // 2. Sekcja "Key Insights"
                const keyInsights = [];
                const seenInsights = new Set();
                const addInsight = (raw) => {
                    const clean = norm(raw).replace(/^[•\\-–—*]\\s*/, '');
                    if (clean.length < 20 || clean.length > 650) return;
                    if (/^(key insights|download report|cookie|privacy policy|sign up|subscribe|related companies)/i.test(clean)) return;
                    const k = clean.toLowerCase().slice(0, 70);
                    if (!seenInsights.has(k)) {
                        seenInsights.add(k);
                        keyInsights.push(clean);
                    }
                };

                const headingEls = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, p, div, span'))
                    .filter(el => {
                        if (el.children.length > 2) return false;
                        const t = norm(el.textContent);
                        return /^key\\s+insights?$/i.test(t) || /^esg\\s+key\\s+insights?$/i.test(t);
                    });

                if (headingEls.length > 0) {
                    const hEl = headingEls[0];
                    let sib = hEl.nextElementSibling;
                    let steps = 0;
                    while (sib && steps < 8) {
                        if (/^H[1-4]$/.test(sib.tagName)) break;
                        const items = sib.querySelectorAll('li, p');
                        if (items.length > 0) items.forEach(it => addInsight(it.textContent));
                        else addInsight(sib.textContent);
                        if (keyInsights.length >= 6) break;
                        sib = sib.nextElementSibling;
                        steps++;
                    }
                    if (keyInsights.length === 0 && hEl.parentElement) {
                        const container = hEl.closest('section, article') || hEl.parentElement;
                        container.querySelectorAll('li, p').forEach(it => addInsight(it.textContent));
                    }
                }

                return {
                    pageUrl: window.location.href,
                    reportUrl,
                    reportLabel,
                    keyInsights: keyInsights.slice(0, 6)
                };
            })();
        `);

        console.log(`[ESG KnowESG] ${ticker}:`, {
            url: extracted.pageUrl,
            reportUrl: extracted.reportUrl,
            insightsCount: extracted.keyInsights?.length || 0
        });

        return { found: true, ...extracted };
    } catch (err: any) {
        console.warn(`[ESG KnowESG] Błąd dla ${ticker}:`, err?.message || err);
        return empty;
    } finally {
        if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy();
    }
}

// =========================================================================
// 2. SCRAPER LSEG SUSTAINABILITY RATINGS (skala 0–5, dokładne liczby + 12 podsekcji)
// =========================================================================
interface LsegCategoryItem {
    name: string;
    pillar: 'E' | 'S' | 'G';
    score: number;
}

function buildLsegFinderUrl(queryName: string): string {
    const q = encodeURIComponent((queryName || '').trim()).replace(/%20/g, '+');
    return `https://www.lseg.com/en/data-analytics/sustainable-finance/sustainability-ratings-and-data?esg=${q}#finder`;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                resolve(fallback);
            }
        }, ms);

        promise
            .then((res) => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(res);
                }
            })
            .catch(() => {
                if (!settled) {
                    settled = true;
                    clearTimeout(timer);
                    resolve(fallback);
                }
            });
    });
}

function score05ToLsegTier(score: number | null): string | null {
    if (score == null || !Number.isFinite(score)) return null;
    if (score >= 4.5) return 'Leading';
    if (score >= 3.5) return 'Advanced';
    if (score >= 2.5) return 'Established';
    if (score >= 1.5) return 'Developing';
    if (score >= 0.5) return 'Limited';
    return 'Not engaging';
}

async function scrapeLsegEsg(
    longName: string,
    shortName: string,
    ticker: string,
    explicitQuery?: string | null,
    _exchange?: string | null
) {
    const primaryQuery = (explicitQuery || longName || shortName || ticker).trim();
    const cleanQuery = primaryQuery
        .replace(/\b(inc|incorporated|corp|corporation|co|company|plc|ltd|limited)\b\.?/gi, '')
        .replace(/[.,]/g, '')
        .trim();
    const targetUrl = buildLsegFinderUrl(primaryQuery);

    const empty = {
        found: false,
        queryUsed: primaryQuery,
        url: targetUrl,
        companyMatched: null as string | null,
        esgScore: null as number | null,
        tier: null as string | null,
        environmental: null as number | null,
        social: null as number | null,
        governance: null as number | null,
        industryName: null as string | null,
        industryRank: null as string | null,
        categories: [] as LsegCategoryItem[]
    };

    let hiddenWin: BrowserWindow | null = null;

    const run = async () => {
        hiddenWin = createScraperWindow('lseg-esg-v7');

        const loadDone = new Promise<void>((resolve) => {
            const t = setTimeout(resolve, 6000);
            hiddenWin?.webContents.once('did-finish-load', () => {
                clearTimeout(t);
                resolve();
            });
        });

        hiddenWin.loadURL(targetUrl, { userAgent: BROWSER_UA }).catch(() => {});
        await loadDone;

        return await hiddenWin.webContents.executeJavaScript(`
            (async () => {
                const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                const queryToType = ${JSON.stringify(cleanQuery || primaryQuery)};

                const closeCookies = () => {
                    const btn =
                        document.querySelector('#onetrust-accept-btn-handler') ||
                        Array.from(document.querySelectorAll('button')).find(b =>
                            /accept all|accept cookies|allow all/i.test((b.textContent || '').trim())
                        );
                    if (btn) btn.click();
                };

                const finderAnchor =
                    document.querySelector('#finder') ||
                    document.querySelector('[id*="finder" i], [class*="esg" i]');
                if (finderAnchor) finderAnchor.scrollIntoView({ behavior: 'instant', block: 'center' });
                else window.scrollTo(0, 900);
                closeCookies();

                const readScopeText = () => {
                    const mainText = document.body?.innerText || '';
                    const svgText = Array.from(document.querySelectorAll('svg text, svg tspan'))
                        .map(el => (el.textContent || '').trim())
                        .filter(Boolean)
                        .join('\\n');
                    return mainText + '\\n' + svgText;
                };

                const hasScores = (txt) => {
                    return (
                        /Climate\\s+Transition/i.test(txt) &&
                        /Board\\s*&\\s*Management/i.test(txt) &&
                        /\\b[0-5](?:\\.\\d{1,2})?\\b/.test(txt)
                    );
                };

                let raw = '';
                for (let i = 0; i < 8; i++) {
                    closeCookies();
                    raw = readScopeText();
                    if (hasScores(raw)) {
                        await sleep(350);
                        raw = readScopeText();
                        break;
                    }
                    await sleep(400);
                }

                // Fallback: wpisanie nazwy w wyszukiwarkę widgetu jeśli ?esg= nie dopasował
                if (!hasScores(raw)) {
                    const inputs = Array.from(document.querySelectorAll('input[type="search"], input[type="text"], input:not([type])'))
                        .filter(el => {
                            const rect = el.getBoundingClientRect();
                            if (rect.width < 80 || rect.height < 15) return false;
                            const ph = (el.getAttribute('placeholder') || el.getAttribute('aria-label') || '').toLowerCase();
                            return /company|esg|score|search|find|entity|name/i.test(ph) || el.closest('#finder, [class*="esg" i]');
                        });

                    const input = inputs[inputs.length - 1] || inputs[0];
                    if (input) {
                        input.scrollIntoView({ behavior: 'instant', block: 'center' });
                        input.focus();
                        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
                        if (setter) setter.call(input, queryToType);
                        else input.value = queryToType;
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        input.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: 'a' }));

                        for (let j = 0; j < 10; j++) {
                            await sleep(350);
                            const opt = document.querySelector(
                                '[role="option"], ul[role="listbox"] li, [class*="suggest" i] li, [class*="autocomplete" i] li, [class*="esg" i] ul li button, [class*="esg" i] ul li'
                            );
                            if (opt && (opt.textContent || '').trim().length > 1) {
                                opt.click();
                                break;
                            }
                        }

                        for (let k = 0; k < 10; k++) {
                            await sleep(350);
                            raw = readScopeText();
                            if (hasScores(raw)) {
                                await sleep(350);
                                raw = readScopeText();
                                break;
                            }
                        }
                    }
                }

                const lines = raw.split(/\\r?\\n/).map(l => l.trim()).filter(Boolean);
                const flat = raw.replace(/\\s+/g, ' ');

                // Dokładna liczba 0–5 (z zachowaniem ułamków dziesiętnych, bez zaokrąglania)
                const toExact05 = (val) => {
                    if (val == null) return null;
                    const m = String(val).trim().match(/^([0-5](?:\\.\\d{1,2})?)$/);
                    if (!m) return null;
                    const n = parseFloat(m[1]);
                    return Number.isFinite(n) && n >= 0 && n <= 5 ? n : null;
                };

                const findInlineOrNext05 = (labelRe) => {
                    for (let i = 0; i < lines.length; i++) {
                        if (!labelRe.test(lines[i])) continue;
                        // 1. Liczba w tej samej linii po etykiecie (np. "Environmental 3.5")
                        const rest = lines[i].replace(labelRe, '').replace(/^[:\\sⓘi]+/i, '').trim();
                        const sameLine = toExact05(rest);
                        if (sameLine != null) return sameLine;

                        // 2. Liczba w 1–2 kolejnych liniach (np. po ikonie "i")
                        for (let k = 1; k <= 2 && i + k < lines.length; k++) {
                            const nextVal = toExact05(lines[i + k]);
                            if (nextVal != null) return nextVal;
                        }
                    }
                    return null;
                };

                const esgScore = findInlineOrNext05(/^ESG\\s+Score$/i);
                const environmental = findInlineOrNext05(/^Environmental(?:\\s*i)?$/i);
                const social = findInlineOrNext05(/^Social(?:\\s*i)?$/i);
                const governance = findInlineOrNext05(/^Governance(?:\\s*i)?$/i);

                // Wszystkie 12 sekcji z LSEG (uwzględniając literówki na stronie LSEG: "Labour Reations", "Tax Transperancy")
                const themeDefs = [
                    ['Climate Transition', 'E', /^Climate\\s+Transition$/i],
                    ['Energy & Resource Use', 'E', /^Energy\\s*&\\s*Resource\\s+Use$/i],
                    ['Biodiversity', 'E', /^Biodiversity$/i],
                    ['Water Use', 'E', /^Water\\s+Use$/i],
                    ['Waste & Pollution', 'E', /^Waste\\s*&\\s*Pollution$/i],

                    ['Labour Relations', 'S', /^Labou?r\\s+Re(?:l)?ations$/i],
                    ['Health & Safety', 'S', /^Health\\s*&\\s*Safety$/i],
                    ['Human Rights & Community', 'S', /^Human\\s+Rights\\s*&\\s*Community$/i],

                    ['Board & Management', 'G', /^Board\\s*&\\s*Management$/i],
                    ['Shareholder Rights', 'G', /^Shareholder\\s+Rights$/i],
                    ['Conduct & Anti-Corruption', 'G', /^Conduct\\s*&\\s*Anti-?Corruption$/i],
                    ['Tax Transparency & Accounting', 'G', /^Tax\\s+Transp[ae]r[ae]ncy\\s*&\\s*Accounting$/i]
                ];

                const categories = [];
                for (const [label, pillar, re] of themeDefs) {
                    const sc = findInlineOrNext05(re);
                    if (sc != null) {
                        categories.push({ name: label, pillar, score: sc });
                    }
                }

                // Ranking branżowy: "Out of Software & IT Services Companies. 12 out of 802"
                const indMatch = flat.match(/Out\\s+of\\s+([A-Za-z0-9 &,'/-]{3,80})\\s+Companies\\.?/i);
                const rankMatch =
                    flat.match(/Companies\\.?\\s+(\\d+\\s+out\\s+of\\s+\\d+)\\b/i) ||
                    flat.match(/(?<![.\\d])(\\d+\\s+out\\s+of\\s+(?!5\\b)\\d+)\\b/i);


                return {
                    url: window.location.href,
                    esgScore,
                    environmental,
                    social,
                    governance,
                    industryName: indMatch ? indMatch[1].trim() : null,
                    industryRank: rankMatch ? rankMatch[1].trim() : null,
                    categories
                };
            })();
        `);
    };

    try {
        const res = await withTimeout(run(), 13000, null);
        if (!res) return empty;

        const found =
            res.esgScore != null ||
            res.environmental != null ||
            res.social != null ||
            res.governance != null;

        console.log(`[ESG LSEG 0-5] ${ticker}:`, {
            esgScore: res.esgScore,
            E: res.environmental,
            S: res.social,
            G: res.governance,
            rank: res.industryRank,
            industry: res.industryName,
            themes: res.categories?.length || 0
        });

        return {
            found,
            queryUsed: primaryQuery,
            url: res.url || targetUrl,
            companyMatched: primaryQuery,
            esgScore: res.esgScore,
            tier: score05ToLsegTier(res.esgScore),
            environmental: res.environmental,
            social: res.social,
            governance: res.governance,
            industryName: res.industryName,
            industryRank: res.industryRank,
            categories: res.categories || []
        };
    } finally {
        const win = hiddenWin as BrowserWindow | null;
        if (win && !win.isDestroyed()) win.destroy();
    }
}



// =========================================================================
// 3. NAJNOWSZY SEC DEF 14A (PROXY STATEMENT)
// =========================================================================
async function fetchLatestSecProxyLink(ticker: string, resolveSecCik: (tk: string) => Promise<string | null>) {
    try {
        const cikPadded = await resolveSecCik(ticker);
        if (!cikPadded) return null;

        const cikInt = cikPadded.replace(/^0+/, '');
        const resp = await fetch(`https://data.sec.gov/submissions/CIK${cikPadded}.json`, { headers: SEC_HEADERS });
        if (!resp.ok) return null;

        const json: any = await resp.json();
        const recent = json?.filings?.recent;
        if (!recent || !Array.isArray(recent.form)) return null;

        for (let i = 0; i < recent.form.length; i++) {
            const form = String(recent.form[i] || '').toUpperCase();
            if (form === 'DEF 14A' || form === 'DEFA14A') {
                const accn = String(recent.accessionNumber[i] || '');
                const doc = String(recent.primaryDocument[i] || '');
                const filingDate = String(recent.filingDate[i] || '');
                const accnNoDashes = accn.replace(/-/g, '');
                return {
                    form,
                    filingDate,
                    url: doc
                        ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${doc}`
                        : `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${accn}-index.html`
                };
            }
        }
        return null;
    } catch {
        return null;
    }
}

// =========================================================================
// 4. REJESTRACJA HANDLERA IPC
// =========================================================================
export function registerEsgHandlers({ yahooFinance, resolveSecCik }: EsgDeps) {
    ipcMain.handle(
        'get-esg-data',
        async (_event, params: { ticker: string; lsegQuery?: string | null; spCid?: string | null; forceRefresh?: boolean }) => {
            loadEsgCacheOnce();

            const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
            if (!cleanTicker) return null;

            const cached = esgCache.get(cleanTicker);
            const customLsegQuery = params?.lsegQuery ? String(params.lsegQuery).trim() : null;

            if (!params?.forceRefresh && !customLsegQuery && cached && Date.now() - cached.ts < ESG_CACHE_TTL) {
                return cached.data;
            }

            // 1. Yahoo Finance: ISS Governance (assetProfile) + dane podstawowe + zarząd
            const summary = await yahooFinance
                .quoteSummary(
                    cleanTicker,
                    { modules: ['assetProfile', 'price', 'summaryDetail'] },
                    { validateResult: false }
                )
                .catch((err: any) => err?.result || null);

            const prof = (summary as any)?.assetProfile || {};
            const price = (summary as any)?.price || {};
            const sd = (summary as any)?.summaryDetail || {};

            const longName = String(price.longName || price.shortName || cleanTicker);
            const shortName = String(price.shortName || cleanTicker);
            const effectiveLsegQuery = customLsegQuery || cached?.data?.lseg?.queryUsed || null;

            const exchange = String(price.exchange || '');

            // 2. Równoległe pobranie: LSEG + KnowESG (Key Insights & PDF) + SEC DEF 14A + Peers
            const [lseg, knowEsg, secProxy, peersRecs] = await Promise.all([
                scrapeLsegEsg(longName, shortName, cleanTicker, effectiveLsegQuery, exchange),
                withTimeout(
                    scrapeKnowEsg(longName, shortName, cleanTicker),
                    9000,
                    {
                        found: false,
                        pageUrl: 'https://knowesg.com/esg-ratings',
                        reportUrl: null,
                        reportLabel: null,
                        keyInsights: []
                    }
                ),
                fetchLatestSecProxyLink(cleanTicker, resolveSecCik),
                yahooFinance.recommendationsBySymbol(cleanTicker).catch(() => null)
            ]);


            // 3. Peers (pełne rozbicie ISS Governance + P/E)
            const peerSymbols: string[] = (peersRecs?.recommendedSymbols || [])
                .slice(0, 5)
                .map((r: any) => String(r.symbol).toUpperCase());

            const peers = await Promise.all(
                peerSymbols.map(async (ptk) => {
                    const pSum = await yahooFinance
                        .quoteSummary(
                            ptk,
                            { modules: ['assetProfile', 'summaryDetail', 'price'] },
                            { validateResult: false }
                        )
                        .catch((err: any) => err?.result || null);

                    const pProf = (pSum as any)?.assetProfile || {};
                    const pSd = (pSum as any)?.summaryDetail || {};
                    const pPx = (pSum as any)?.price || {};

                    return {
                        ticker: ptk,
                        name: pPx.shortName || pPx.longName || ptk,
                        pe: unwrapNum(pSd.trailingPE),
                        issOverallRisk: unwrapNum(pProf.overallRisk),
                        auditRisk: unwrapNum(pProf.auditRisk),
                        boardRisk: unwrapNum(pProf.boardRisk),
                        compensationRisk: unwrapNum(pProf.compensationRisk),
                        shareHolderRightsRisk: unwrapNum(pProf.shareHolderRightsRisk)
                    };
                })
            );

            // 4. Kluczowa kadra zarządzająca i wynagrodzenia
            const officers = Array.isArray(prof.companyOfficers)
                ? prof.companyOfficers.slice(0, 8).map((o: any) => ({
                      name: o.name || '—',
                      title: o.title || '—',
                      age: unwrapNum(o.age),
                      totalPay: unwrapNum(o.totalPay)
                  }))
                : [];

            const payload = {
                ticker: cleanTicker,
                companyName: longName,
                sector: prof.sector || '—',
                industry: prof.industry || '—',
                pe: unwrapNum(sd.trailingPE),
                updatedAt: new Date().toISOString(),

                lseg,
                knowEsg,
                secProxy,

                issGovernance: {
                    available: unwrapNum(prof.overallRisk) != null,
                    overallRisk: unwrapNum(prof.overallRisk),
                    auditRisk: unwrapNum(prof.auditRisk),
                    boardRisk: unwrapNum(prof.boardRisk),
                    compensationRisk: unwrapNum(prof.compensationRisk),
                    shareHolderRightsRisk: unwrapNum(prof.shareHolderRightsRisk)
                },

                officers,
                peers
            };

            if (lseg.found || knowEsg.found) {
                esgCache.set(cleanTicker, { ts: Date.now(), data: payload });
                persistEsgCache();
            }

            return payload;
        }
    );
}
