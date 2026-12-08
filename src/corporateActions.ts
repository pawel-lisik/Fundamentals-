import { BrowserWindow, ipcMain } from 'electron';
import * as cheerio from 'cheerio';

export type CorpActionCategory =
    | 'listed'
    | 'delisted'
    | 'splits'
    | 'changes'
    | 'spinoffs'
    | 'bankruptcies'
    | 'acquisitions'
    | 'potential_mergers';

export interface CorpActionRow {
    date: string;
    symbol?: string;
    title: string;
    details?: string;
    extra?: string;
    source: string;
    url?: string;
    category: CorpActionCategory;
}

interface GlobalTableResult {
    headers: string[];
    rows: string[][];
    links: Record<string, string>;
    sourceUrl: string;
    error?: string;
}

interface RegisterDeps {
    yahooFinance: any;
    resolveSecCik: (ticker: string) => Promise<string | null>;
}

const CACHE_TTL = 15 * 60 * 1000;
const globalCache = new Map<string, { ts: number; data: GlobalTableResult }>();
const tickerCache = new Map<string, { ts: number; data: any }>();

const WEB_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
};

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

const STOCKANALYSIS_URLS: Record<Exclude<CorpActionCategory, 'potential_mergers'>, string> = {
    listed: 'https://stockanalysis.com/actions/listed/',
    delisted: 'https://stockanalysis.com/actions/delisted/',
    splits: 'https://stockanalysis.com/actions/splits/',
    changes: 'https://stockanalysis.com/actions/changes/',
    spinoffs: 'https://stockanalysis.com/actions/spinoffs/',
    bankruptcies: 'https://stockanalysis.com/actions/bankruptcies/',
    acquisitions: 'https://stockanalysis.com/actions/acquisitions/'
};

const LISTINGTRACK_RUMORS_URL = 'https://www.listingtrack.io/mergers/active-ma?tab=rumors';

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    return Promise.race([
        promise.finally(() => {
            if (timer) clearTimeout(timer);
        }),
        new Promise<T>((resolve) => {
            timer = setTimeout(() => resolve(fallback), ms);
        })
    ]);
}

async function fetchWithTimeout(url: string, headers: Record<string, string>, timeoutMs = 8000): Promise<Response | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { headers, signal: controller.signal });
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

// Usuwa puste kolumny ikonowe (np. kolumna z okiem na ListingTrack) bez przesuwania nagłówków
function stripEmptyColumns(data: { headers: string[]; rows: string[][]; links: Record<string, string> }) {
    const { headers, rows, links } = data;
    if (rows.length === 0) return data;

    const colCount = Math.max(headers.length, ...rows.map(r => r.length));
    const keepIndices: number[] = [];

    for (let c = 0; c < colCount; c++) {
        const hdr = (headers[c] || '').trim();
        const hasAnyValue = rows.some(r => (r[c] || '').trim().length > 0);
        if (hdr || hasAnyValue) {
            keepIndices.push(c);
        }
    }

    const newHeaders = keepIndices.map((origC, idx) => (headers[origC] || '').trim() || `Col ${idx + 1}`);
    const newRows = rows.map(r => keepIndices.map(origC => (r[origC] || '').trim()));
    const newLinks: Record<string, string> = {};

    rows.forEach((_r, rIdx) => {
        keepIndices.forEach((origC, newC) => {
            const url = links[`${rIdx}:${origC}`];
            if (url) newLinks[`${rIdx}:${newC}`] = url;
        });
    });

    return { headers: newHeaders, rows: newRows, links: newLinks };
}

function parseFirstDataTable(html: string, baseUrl: string) {
    const $ = cheerio.load(html);
    let bestTable: cheerio.Cheerio<any> | null = null;
    let maxRows = 0;

    $('table').each((_i, el) => {
        const count = $(el).find('tbody tr').length;
        if (count > maxRows) {
            maxRows = count;
            bestTable = $(el);
        }
    });

    const headers: string[] = [];
    const rows: string[][] = [];
    const links: Record<string, string> = {};

    if (!bestTable || maxRows === 0) {
        return { headers, rows, links };
    }

    (bestTable as cheerio.Cheerio<any>).find('thead tr').first().find('th, td').each((_i, th) => {
        headers.push($(th).text().replace(/\s+/g, ' ').trim());
    });

    (bestTable as cheerio.Cheerio<any>).find('tbody tr').each((rIdx, tr) => {
        const cells: string[] = [];
        $(tr).find('td').each((cIdx, td) => {
            const $td = $(td);
            const txt = $td.text().replace(/\s+/g, ' ').trim();
            cells.push(txt);

            const href = $td.find('a').first().attr('href');
            if (href && !links[`${rIdx}:${cIdx}`]) {
                try {
                    links[`${rIdx}:${cIdx}`] = new URL(href, baseUrl).toString();
                } catch {}
            }
        });
        if (cells.some(Boolean)) {
            rows.push(cells);
        }
    });

    return stripEmptyColumns({ headers, rows, links });
}

async function scrapeTableWithHiddenWindow(
    url: string,
    opts: { isListingTrack?: boolean } = {}
): Promise<{ headers: string[]; rows: string[][]; links: Record<string, string> }> {
    const empty = { headers: [], rows: [], links: {} };
    let win: BrowserWindow | undefined;

    const run = async () => {
        const hiddenWin = new BrowserWindow({
            show: false,
            width: 1600,
            height: 2200,
            webPreferences: {
                partition: 'corp-actions-scraper',
                contextIsolation: true,
                nodeIntegration: false
            }
        });
        win = hiddenWin;
        hiddenWin.webContents.setAudioMuted(true);

        hiddenWin.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, cb) => {
            if (['image', 'media', 'font'].includes(details.resourceType)) {
                return cb({ cancel: true });
            }
            cb({ cancel: false });
        });

        await withTimeout(
            hiddenWin.loadURL(url, { userAgent: WEB_HEADERS['User-Agent'] }).catch(() => {}),
            9000,
            undefined
        );

        if (hiddenWin.isDestroyed()) return empty;

        const isLt = Boolean(opts.isListingTrack);

        const extracted = await withTimeout(
            hiddenWin.webContents
                .executeJavaScript(`
                    (async () => {
                        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                        const clean = (s) => String(s || '').replace(/\\s+/g, ' ').trim();
                        const baseUrl = window.location.href;
                        const toAbs = (href) => {
                            if (!href) return '';
                            try { return new URL(href, baseUrl).toString(); } catch { return ''; }
                        };

                        const countDataRows = () => {
                            const tblRows = document.querySelectorAll('table tbody tr').length;
                            const ariaRows = document.querySelectorAll('[role="row"] [role="gridcell"], [role="row"] [role="cell"]').length;
                            return Math.max(tblRows, ariaRows);
                        };

                        for (let i = 0; i < 18; i++) {
                            if (countDataRows() >= 2) break;
                            await sleep(300);
                        }

                        if (${isLt ? 'true' : 'false'}) {
                            const tabs = Array.from(document.querySelectorAll('button, a, [role="tab"]'));
                            const rumorsTab = tabs.find(el => /^(potential m&a|rumors?|potential mergers?)$/i.test(clean(el.textContent)));
                            if (rumorsTab) {
                                const isSelected = rumorsTab.getAttribute('aria-selected') === 'true' ||
                                    /active|selected/i.test(rumorsTab.className || '');
                                if (!isSelected) {
                                    rumorsTab.click();
                                    await sleep(1000);
                                    for (let j = 0; j < 10; j++) {
                                        if (countDataRows() >= 2) break;
                                        await sleep(300);
                                    }
                                }
                            }
                        }

                        const readCurrentPage = () => {
                            // 1. Klasyczny <table>
                            const tables = Array.from(document.querySelectorAll('table'));
                            let bestTable = null;
                            let maxTr = 0;
                            for (const t of tables) {
                                const n = t.querySelectorAll('tbody tr').length;
                                if (n > maxTr) { maxTr = n; bestTable = t; }
                            }

                            if (bestTable && maxTr > 0) {
                                const headers = Array.from(bestTable.querySelectorAll('thead tr:first-child th, thead tr:first-child td'))
                                    .map(el => clean(el.innerText || el.textContent));
                                const rows = [];
                                const links = [];
                                const trs = Array.from(bestTable.querySelectorAll('tbody tr'));
                                trs.forEach((tr) => {
                                    const tds = Array.from(tr.querySelectorAll('td'));
                                    const rowLinks = {};
                                    const cells = tds.map((td, cIdx) => {
                                        const a = td.querySelector('a[href]');
                                        if (a) {
                                            const abs = toAbs(a.getAttribute('href'));
                                            if (abs) rowLinks[cIdx] = abs;
                                        }
                                        // Zachowujemy spację między tickerem a nazwą (np. "WEN" + "The Wendy's Company")
                                        return clean((td.innerText || td.textContent || '').replace(/\\n+/g, ' · '));
                                    });
                                    if (cells.some(Boolean)) {
                                        rows.push(cells);
                                        links.push(rowLinks);
                                    }
                                });
                                if (rows.length > 0) return { headers, rows, links, mode: 'table' };
                            }

                            // 2. ARIA Grid / MUI DataGrid (BEZ .filter(Boolean) na nagłówkach!)
                            const grids = Array.from(document.querySelectorAll('[role="grid"], [role="table"], .MuiDataGrid-root'));
                            for (const g of grids) {
                                const headers = Array.from(g.querySelectorAll('[role="columnheader"]'))
                                    .map(el => clean(el.innerText || el.textContent));

                                const rowEls = Array.from(g.querySelectorAll('[role="row"]')).filter(r =>
                                    r.querySelectorAll('[role="gridcell"], [role="cell"]').length > 0
                                );

                                const rows = [];
                                const links = [];
                                rowEls.forEach((r) => {
                                    const cellEls = Array.from(r.querySelectorAll('[role="gridcell"], [role="cell"]'));
                                    const rowLinks = {};
                                    const cells = cellEls.map((cell, cIdx) => {
                                        const a = cell.querySelector('a[href]');
                                        if (a) {
                                            const abs = toAbs(a.getAttribute('href'));
                                            if (abs) rowLinks[cIdx] = abs;
                                        }
                                        return clean((cell.innerText || cell.textContent || '').replace(/\\n+/g, ' · '));
                                    });
                                    if (cells.some(Boolean)) {
                                        rows.push(cells);
                                        links.push(rowLinks);
                                    }
                                });

                                if (rows.length > 0) {
                                    return { headers, rows, links, mode: 'aria-grid' };
                                }
                            }

                            return { headers: [], rows: [], links: [], mode: 'none' };
                        };

                        const findNextPageButton = () => {
                            const isClickable = (btn) => {
                                if (!btn || btn.disabled) return false;
                                if (btn.getAttribute('aria-disabled') === 'true') return false;
                                const style = window.getComputedStyle(btn);
                                if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') return false;
                                return true;
                            };

                            const candidates = Array.from(document.querySelectorAll('button, a[role="button"]'));

                            // 1. Jawny atrybut aria-label / title "Next"
                            const byAria = candidates.find(btn => {
                                const lbl = (btn.getAttribute('aria-label') || btn.getAttribute('title') || '').toLowerCase();
                                return /next\\s*page|^next$|go to next/.test(lbl) && isClickable(btn);
                            });
                            if (byAria) return byAria;

                            // 2. Tekst przycisku "Next", ">", "›"
                            const byText = candidates.find(btn => {
                                const txt = clean(btn.textContent);
                                return /^(next|>|›|»)$/i.test(txt) && isClickable(btn);
                            });
                            if (byText) return byText;

                            // 3. Przycisk z ikoną strzałki w kontenerze paginacji (obok "1-10 of 50" / "Page 1 of 5")
                            const pagContainers = Array.from(document.querySelectorAll(
                                'nav[aria-label*="pagin" i], [class*="pagination" i], [class*="Pagination" i], .MuiTablePagination-actions'
                            ));
                            for (const cont of pagContainers) {
                                const btns = Array.from(cont.querySelectorAll('button')).filter(isClickable);
                                // W paginacji z ikonkami (<< < > >> lub < >) bierzemy przycisk "next"
                                if (btns.length >= 2) {
                                    const nextCandidate = btns.length === 4 ? btns[2] : btns[btns.length - 1];
                                    if (isClickable(nextCandidate)) return nextCandidate;
                                }
                            }

                            return null;
                        };

                        const allRows = [];
                        const allLinks = {};
                        const seen = new Set();
                        let finalHeaders = [];
                        let mode = 'none';

                        const maxPages = ${isLt ? '12' : '1'};

                        for (let page = 0; page < maxPages; page++) {
                            const snap = readCurrentPage();
                            if (snap.headers.length > finalHeaders.length) finalHeaders = snap.headers;
                            if (snap.mode !== 'none') mode = snap.mode;

                            const firstSigBefore = snap.rows[0] ? snap.rows[0].join('|') : '';
                            let addedThisPage = 0;

                            snap.rows.forEach((r, idx) => {
                                const sig = r.join('|');
                                if (!seen.has(sig)) {
                                    seen.add(sig);
                                    const outIdx = allRows.length;
                                    allRows.push(r);
                                    const rLinks = snap.links[idx] || {};
                                    Object.keys(rLinks).forEach(cIdx => {
                                        allLinks[outIdx + ':' + cIdx] = rLinks[cIdx];
                                    });
                                    addedThisPage++;
                                }
                            });

                            if (page >= maxPages - 1 || snap.rows.length === 0) break;
                            if (page > 0 && addedThisPage === 0) break;

                            const nextBtn = findNextPageButton();
                            if (!nextBtn) break;

                            nextBtn.click();

                            // Czekamy aż pierwszy wiersz się zmieni
                            let changed = false;
                            for (let w = 0; w < 10; w++) {
                                await sleep(250);
                                const check = readCurrentPage();
                                const sigNow = check.rows[0] ? check.rows[0].join('|') : '';
                                if (sigNow && sigNow !== firstSigBefore) {
                                    changed = true;
                                    break;
                                }
                            }
                            if (!changed) break;
                        }

                        return { headers: finalHeaders, rows: allRows, links: allLinks, mode };
                    })();
                `)
                .catch(() => empty),
            18000,
            empty
        );

        const cleaned = stripEmptyColumns({
            headers: Array.isArray(extracted?.headers) ? extracted.headers : [],
            rows: Array.isArray(extracted?.rows) ? extracted.rows : [],
            links: extracted?.links && typeof extracted.links === 'object' ? extracted.links : {}
        });

        console.log(`[CorpActions] Scraped ${url} -> mode=${(extracted as any)?.mode || 'n/a'}, headers=${JSON.stringify(cleaned.headers)}, rows=${cleaned.rows.length}`);
        return cleaned;
    };

    try {
        return await withTimeout(run(), 25000, empty);
    } catch (err) {
        console.error(`[CorpActions] Hidden window error for ${url}:`, err);
        return empty;
    } finally {
        if (win && !win.isDestroyed()) {
            win.destroy();
        }
    }
}

async function fetchGlobalCategory(category: CorpActionCategory, forceRefresh = false): Promise<GlobalTableResult> {
    const cached = globalCache.get(category);
    if (!forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) {
        return cached.data;
    }

    const sourceUrl =
        category === 'potential_mergers'
            ? LISTINGTRACK_RUMORS_URL
            : STOCKANALYSIS_URLS[category];

    let parsed = { headers: [] as string[], rows: [] as string[][], links: {} as Record<string, string> };

    if (category !== 'potential_mergers') {
        const resp = await fetchWithTimeout(sourceUrl, WEB_HEADERS, 7000);
        if (resp && resp.ok) {
            const html = await resp.text().catch(() => '');
            if (html) parsed = parseFirstDataTable(html, sourceUrl);
        }
    }

    if (parsed.rows.length === 0) {
        parsed = await scrapeTableWithHiddenWindow(sourceUrl, {
            isListingTrack: category === 'potential_mergers'
        });
    }

    const result: GlobalTableResult = { ...parsed, sourceUrl };
    if (result.rows.length > 0) {
        globalCache.set(category, { ts: Date.now(), data: result });
    }
    return result;
}

// --- EKSTRAKCJA PEŁNEJ HISTORII SEC EDGAR (BEZ OBLIGACJI I DUPLIKATÓW IPO) ---
interface RawSecFiling {
    form: string;
    filingDate: string;
    desc: string;
    items: string[];
    url: string;
}

function collectSecFilingsFromBlock(block: any, cikInt: string, out: RawSecFiling[]) {
    if (!block || !Array.isArray(block.form)) return;
    const count = block.form.length;
    for (let i = 0; i < count; i++) {
        const form = String(block.form[i] || '').trim().toUpperCase();
        const filingDate = String(block.filingDate?.[i] || '').trim();
        const accn = String(block.accessionNumber?.[i] || '').trim();
        const primaryDoc = String(block.primaryDocument?.[i] || '').trim();
        const desc = String(block.primaryDocDescription?.[i] || '').trim();
        const items: string[] = Array.isArray(block.items?.[i]) ? block.items[i].map((x: any) => String(x).trim()) : [];

        if (!form || !accn || !filingDate) continue;

        const accnNoDashes = accn.replace(/-/g, '');
        const url = primaryDoc
            ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${primaryDoc}`
            : `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${accn}-index.html`;

        out.push({ form, filingDate, desc, items, url });
    }
}

function classifySecHistoryIntoBuckets(
    allFilings: RawSecFiling[],
    ticker: string,
    buckets: Record<CorpActionCategory, CorpActionRow[]>
) {
    // 1. Najnowszy raport okresowy (10-K / 10-Q / 20-F) -> pozwala odróżnić delisting akcji od wykupu obligacji
    let latestPeriodicDate = '';
    for (const f of allFilings) {
        if (/^(10-K|10-Q|20-F|40-F)$/.test(f.form) && f.filingDate > latestPeriodicDate) {
            latestPeriodicDate = f.filingDate;
        }
    }
    const latestPeriodicMs = latestPeriodicDate ? Date.parse(latestPeriodicDate) : 0;

    // 2. LISTED (IPO): bierzemy najwcześniejsze S-1 / F-1 oraz powiązany 424B4 (w oknie do 18 mies.) jako JEDNO zdarzenie IPO
    const ipoRegFilings = allFilings
        .filter(f => /^(S-1|F-1)$/.test(f.form))
        .sort((a, b) => a.filingDate.localeCompare(b.filingDate));

    if (ipoRegFilings.length > 0) {
        const firstS1 = ipoRegFilings[0];
        const s1Ms = Date.parse(firstS1.filingDate);

        // Szukamy finalnego prospektu 424B4 tuż po S-1 (dokładna data debiutu giełdowego)
        const ipoProspectus = allFilings
            .filter(f => f.form === '424B4')
            .sort((a, b) => a.filingDate.localeCompare(b.filingDate))
            .find(f => {
                const ms = Date.parse(f.filingDate);
                return ms >= s1Ms && ms <= s1Ms + 550 * 86400000;
            });

        const ipoEvent = ipoProspectus || firstS1;
        buckets.listed.push({
            date: ipoEvent.filingDate,
            symbol: ticker,
            title: `IPO / Initial Public Offering (SEC ${ipoEvent.form})`,
            details: ipoProspectus
                ? `Final IPO Prospectus (initial S-1 filed ${firstS1.filingDate})`
                : (firstS1.desc || 'Initial IPO Registration Statement'),
            extra: ipoEvent.form,
            source: 'SEC EDGAR',
            url: ipoEvent.url,
            category: 'listed'
        });
    } else {
        // Fallback: spółki z bezpośrednim wejściem na giełdę (np. spin-off bez S-1) -> najwcześniejszy 8-A12B
        const first8A = allFilings
            .filter(f => f.form === '8-A12B')
            .sort((a, b) => a.filingDate.localeCompare(b.filingDate))[0];
        if (first8A) {
            buckets.listed.push({
                date: first8A.filingDate,
                symbol: ticker,
                title: 'Exchange Listing Registration (SEC 8-A12B)',
                details: first8A.desc || 'Initial exchange listing registration',
                extra: first8A.form,
                source: 'SEC EDGAR',
                url: first8A.url,
                category: 'listed'
            });
        }
    }

    // 3. Pozostałe kategorie
    for (const f of allFilings) {
        const fMs = Date.parse(f.filingDate);

        // DELISTED: tylko jeśli spółka NIE składała raportów 10-K/10-Q ponad 90 dni po tym zgłoszeniu
        // (odsiewa wycofywane z NYSE zapadające obligacje 25-NSE / 15-12B u aktywnych spółek jak MA!)
        const isDelistFiling =
            /^(25|25-NSE|15|15-12B|15-12G|15-15D)$/.test(f.form) ||
            (f.form.startsWith('8-K') && f.items.includes('3.01'));

        if (isDelistFiling) {
            const isNotice8K = f.form.startsWith('8-K') && f.items.includes('3.01');
            const stillActiveAfter = latestPeriodicMs > 0 && latestPeriodicMs > fMs + 90 * 86400000;
            if (isNotice8K || !stillActiveAfter) {
                buckets.delisted.push({
                    date: f.filingDate,
                    symbol: ticker,
                    title: isNotice8K
                        ? 'SEC 8-K (Item 3.01) — Notice of Delisting'
                        : `SEC ${f.form} — Delisting / Deregistration`,
                    details: f.desc || 'Removal from listing / registration',
                    extra: f.form,
                    source: 'SEC EDGAR',
                    url: f.url,
                    category: 'delisted'
                });
            }
        }

        // BANKRUPTCIES
        if (f.form.startsWith('8-K') && f.items.includes('1.03')) {
            buckets.bankruptcies.push({
                date: f.filingDate,
                symbol: ticker,
                title: 'SEC 8-K (Item 1.03) — Bankruptcy / Receivership',
                details: f.desc || 'Bankruptcy or Receivership filing',
                extra: f.form,
                source: 'SEC EDGAR',
                url: f.url,
                category: 'bankruptcies'
            });
        }

        // ACQUISITIONS / MERGERS
        if (
            /^(S-4|F-4|DEFM14A|PREM14A|SC TO-T|SC 14D9)$/.test(f.form) ||
            (f.form.startsWith('8-K') && f.items.includes('2.01'))
        ) {
            const label = f.items.includes('2.01')
                ? 'SEC 8-K (Item 2.01) — Acquisition or Disposition of Assets'
                : `SEC ${f.form} — Merger / Acquisition Filing`;
            buckets.acquisitions.push({
                date: f.filingDate,
                symbol: ticker,
                title: label,
                details: f.desc || (f.items.length ? `Items: ${f.items.join(', ')}` : 'M&A transaction document'),
                extra: f.form,
                source: 'SEC EDGAR',
                url: f.url,
                category: 'acquisitions'
            });
        }

        // SPINOFFS
        if (/^(10-12B|10-12G)$/.test(f.form)) {
            buckets.spinoffs.push({
                date: f.filingDate,
                symbol: ticker,
                title: `SEC ${f.form} — Spin-off Registration`,
                details: f.desc || 'Registration of securities (typical spin-off filing)',
                extra: f.form,
                source: 'SEC EDGAR',
                url: f.url,
                category: 'spinoffs'
            });
        }

        // CHANGES (Bylaws / Articles)
        if (f.form.startsWith('8-K') && f.items.includes('5.03')) {
            buckets.changes.push({
                date: f.filingDate,
                symbol: ticker,
                title: 'SEC 8-K (Item 5.03) — Articles / Bylaws Amendment',
                details: f.desc || 'Amendment to Articles of Incorporation or Bylaws',
                extra: f.form,
                source: 'SEC EDGAR',
                url: f.url,
                category: 'changes'
            });
        }
    }
}

export function registerCorporateActionsHandlers({ yahooFinance, resolveSecCik }: RegisterDeps) {
    ipcMain.handle(
        'get-global-corporate-actions',
        async (_event, params: { category: CorpActionCategory; forceRefresh?: boolean }) => {
            const cat = params?.category || 'listed';
            return await fetchGlobalCategory(cat, Boolean(params?.forceRefresh));
        }
    );

    ipcMain.handle(
        'get-ticker-corporate-actions',
        async (_event, params: { ticker: string; companyName?: string; forceRefresh?: boolean }) => {
            const tk = String(params?.ticker || '').trim().toUpperCase();
            if (!tk) return null;
            

            const cached = tickerCache.get(tk);
            if (!params?.forceRefresh && cached && Date.now() - cached.ts < CACHE_TTL) {
                return cached.data;
            }

            const buckets: Record<CorpActionCategory, CorpActionRow[]> = {
                listed: [],
                delisted: [],
                splits: [],
                changes: [],
                spinoffs: [],
                bankruptcies: [],
                acquisitions: [],
                potential_mergers: []
            };

            let companyName = params?.companyName || tk;
            let cik: string | null = null;

            const splitsPromise = withTimeout(
                yahooFinance
                    .chart(tk, { period1: '1970-01-01' })
                    .then((res: any) => {
                        const rawSplits = res?.events?.splits ? Object.values(res.events.splits) : [];
                        for (const s of rawSplits as any[]) {
                            const d = new Date(typeof s.date === 'number' ? (s.date < 1e12 ? s.date * 1000 : s.date) : s.date);
                            if (isNaN(d.getTime())) continue;
                            const num = Number(s.numerator);
                            const den = Number(s.denominator);
                            const isReverse = num < den;
                            buckets.splits.push({
                                date: d.toISOString().slice(0, 10),
                                symbol: tk,
                                title: `${num}:${den} ${isReverse ? 'Reverse Split' : 'Stock Split'}`,
                                details: s.splitRatio || `${num} for ${den}`,
                                extra: isReverse ? 'Reverse' : 'Forward',
                                source: 'Yahoo Finance',
                                category: 'splits'
                            });
                        }
                    })
                    .catch((err: any) => console.warn(`[TickerActions] Splits error for ${tk}:`, err?.message || err)),
                7000,
                undefined
            );

            const secPromise = withTimeout(
                (async () => {
                    try {
                        const cikPadded = await resolveSecCik(tk);
                        if (!cikPadded) return;
                        cik = cikPadded;
                        const cikInt = cikPadded.replace(/^0+/, '');

                        const subResp = await fetchWithTimeout(`https://data.sec.gov/submissions/CIK${cikPadded}.json`, SEC_HEADERS, 7000);
                        if (!subResp || !subResp.ok) return;
                        const subJson: any = await subResp.json().catch(() => null);
                        if (!subJson) return;

                        if (subJson?.name) companyName = subJson.name;

                        const normName = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
                        if (Array.isArray(subJson?.formerNames)) {
                            for (const fn of subJson.formerNames) {
                                if (!fn?.name || normName(fn.name) === normName(companyName)) continue;
                                const toDate = String(fn.to || '').slice(0, 10);
                                const fromDate = String(fn.from || '').slice(0, 10);
                                buckets.changes.push({
                                    date: toDate || fromDate || '—',
                                    symbol: tk,
                                    title: `Former Name: ${fn.name}`,
                                    details: `Active from ${fromDate || '?'} to ${toDate || '?'}`,
                                    extra: 'Name Change',
                                    source: 'SEC EDGAR',
                                    category: 'changes'
                                });
                            }
                        }


                        const allSecFilings: RawSecFiling[] = [];
                        collectSecFilingsFromBlock(subJson?.filings?.recent, cikInt, allSecFilings);

                        const archiveFiles: any[] = Array.isArray(subJson?.filings?.files) ? subJson.filings.files.slice(0, 3) : [];
                        for (const af of archiveFiles) {
                            if (!af?.name) continue;
                            const archResp = await fetchWithTimeout(`https://data.sec.gov/submissions/${af.name}`, SEC_HEADERS, 5000);
                            if (archResp && archResp.ok) {
                                const archJson = await archResp.json().catch(() => null);
                                if (archJson) collectSecFilingsFromBlock(archJson, cikInt, allSecFilings);
                            }
                            await new Promise(r => setTimeout(r, 120));
                        }

                        classifySecHistoryIntoBuckets(allSecFilings, tk, buckets);

                        // Dociągamy przejęcia gotówkowe z 8-K / EX-99.1 przez SEC EFTS (bez duplikowania istniejących zgłoszeń)
                        const eftsAcqs = await fetchSecEftsAcquisitions(cikPadded, tk);
                        const existingAccns = new Set(
                            buckets.acquisitions.map(a => (a.url || '').match(/\/(\d{18})\//)?.[1] || `${a.date}|${a.extra}`)
                        );
                        for (const item of eftsAcqs) {
                            const accnKey = (item.url || '').match(/\/(\d{18})\//)?.[1] || `${item.date}|${item.extra}`;
                            if (!existingAccns.has(accnKey)) {
                                existingAccns.add(accnKey);
                                buckets.acquisitions.push(item);
                            }
                        }
                        buckets.acquisitions = await enrichAcquisitionsFromSec(buckets.acquisitions, companyName);
                    } catch (err: any) {
                        console.warn(`[TickerActions] SEC error for ${tk}:`, err?.message || err);
                    }
                })(),
                25000,
                undefined
            );

            const rumorsPromise = withTimeout(
                (async () => {
                    const cachedRumors = globalCache.get('potential_mergers')?.data;
                    const rm = cachedRumors || (await fetchGlobalCategory('potential_mergers', false));
                    if (!rm || rm.rows.length === 0) return;

                    const cleanBaseName = companyName
                        .replace(/,?\s*(Inc\.?|Corp\.?|Corporation|Ltd\.?|PLC|Holdings?)$/i, '')
                        .trim()
                        .toLowerCase();

                    rm.rows.forEach((row, rIdx) => {
                        const joined = row.join(' ');
                        const matchesTicker = new RegExp(`\\b${tk.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(joined);
                        const matchesName = cleanBaseName.length >= 4 && joined.toLowerCase().includes(cleanBaseName);

                        if (matchesTicker || matchesName) {
                            buckets.potential_mergers.push({
                                date: row[0] || new Date().toISOString().slice(0, 10),
                                symbol: tk,
                                title: row.slice(0, 3).filter(Boolean).join(' · '),
                                details: row.slice(3).filter(Boolean).join(' · '),
                                extra: 'Rumor',
                                source: 'ListingTrack',
                                url: rm.links[`${rIdx}:0`] || rm.links[`${rIdx}:1`] || LISTINGTRACK_RUMORS_URL,
                                category: 'potential_mergers'
                            });
                        }
                    });
                })().catch(() => {}),
                5000,
                undefined
            );

            await Promise.all([splitsPromise, secPromise, rumorsPromise]);

            // Dociągamy pełniejszą listę przejęć gotówkowych z Wikipedii i łączymy bez duplikatów z SEC
            const wikiQueryName = params?.companyName || companyName;
            const wikiAcqs = await withTimeout(fetchWikipediaAcquisitions(wikiQueryName, tk), 12000, []);
            console.log(`[CorpActions Wiki] ${tk} ("${wikiQueryName}") -> ${wikiAcqs.length} acquisitions`);

            const normTarget = (s: string) => s.split('·')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14);
            const existingTargets = new Set(buckets.acquisitions.map(a => normTarget(a.title)));

            for (const wa of wikiAcqs) {
                const key = normTarget(wa.title);
                if (key && !existingTargets.has(key)) {
                    existingTargets.add(key);
                    buckets.acquisitions.push(wa);
                }
            }

            (Object.keys(buckets) as CorpActionCategory[]).forEach((cat) => {
                buckets[cat].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
            });

            const payload = { ticker: tk, companyName, cik, buckets };
            tickerCache.set(tk, { ts: Date.now(), data: payload });
            return payload;
        }
        
    );
}


// Dociąga pierwsze ~65 KB dokumentu SEC (S-4 / 8-K 2.01 / DEFM14A / SC TO-T) i wyciąga zdanie "kto kogo kupił"
async function enrichAcquisitionsFromSec(
    acquisitions: CorpActionRow[],
    ownCompanyName: string
): Promise<CorpActionRow[]> {
    const ownCore = ownCompanyName
        .replace(/,?\s*(Inc\.?|Corp\.?|Corporation|Ltd\.?|Limited|PLC|LLC|S\.A\.|Holdings?|Group|Company|Co\.?)$/gi, '')
        .trim()
        .toLowerCase();
    const ownFirstWord = ownCore.split(/\s+/)[0] || '';

        const BAD_ENTITY_RE =
        /^(the|this|that|these|those|certain|all|any|our|its|their|such|common|preferred|class|shares|stock|assets|business|businesses|merger|acquisition|agreement|plan|transaction|securities|exchange|registration|section|item|form|prospectus|proxy|united states|u\.?s\.?|delaware|new york|company|corporation|incorporated|subsidiary|subsidiaries|board|stockholders|shareholders|terms|conversion|integration|combination|tender offer|schedule to|offer to purchase|name|address|telephone|credit|revolving|facility|loan|notes|new notes|restricted notes|registered notes|debt|debentures|senior|exhibit|press|release|beneficial|ownership|bank|volume|visa-|mastercard-|rule|member|owned real property|real property)\b/i;

    const BOILERPLATE_SENTENCE_RE =
        /^(therefore|accordingly|furthermore|moreover|however|in addition|table of contents|forward-looking|this prospectus|neither the securities|see ["']?risk factors|check the appropriate|pursuant to section|as a result|if the merger|for more information|you should read|we urge you|the solicitation and offer|this communication|name, address|ex-99|exhibit\s+99|\d+\s+[A-Z])/i;

    const cleanEntity = (raw: string): string | null => {
        let name = raw
            .replace(/\s+/g, ' ')
            .replace(/^["'(]+|["'),.;:\s]+$/g, '')
            .replace(/\s+(?:NORWALK|PURCHASE|SEATTLE|REDMOND|CUPERTINO|MOUNTAIN VIEW|NEW YORK|LONDON|SAN FRANCISCO)$/g, '')
            .replace(/\s+(?:for|in|to|on|at|by|from|with|and|or|the|which|that|under|pursuant|as|a|an|when|the group)$/i, '')
            .trim();
        if (name.length < 3 || name.length > 65) return null;
        if (BAD_ENTITY_RE.test(name)) return null;
        const low = name.toLowerCase();
        if (ownCore.length >= 3 && (low === ownCore || low.startsWith(ownCore))) return null;
        if (ownFirstWord.length >= 4 && low.startsWith(ownFirstWord)) return null;
        if (!/^[A-Z]/.test(name) || /^\d+$/.test(name)) return null;
        if (name.endsWith('-')) return null;
        if (/\b(acquisition sub|merger sub|purchaser)\b/i.test(name)) return null;

        return name;
    };

const extractDealInfo = (html: string): { counterparty: string | null; value: string | null; snippet: string | null; isNonDealNoise: boolean } => {
        // Wstrzykujemy spacje wokół tagów blokowych, żeby Cheerio nie sklejało słów (np. "VocaLinkEnhancing")
        const spacedHtml = html.replace(/<(?:br\s*\/?|\/(?:p|div|h[1-6]|tr|li|td|th|section|article|span))>/gi, ' $& ');
        const $ = cheerio.load(spacedHtml);
        $('script, style, noscript').remove();

        let rawText = $('body').text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (!rawText) return { counterparty: null, value: null, snippet: null, isNonDealNoise: false };

        // Usuwamy techniczne nagłówki SEC z początku pliku EX-99.1 / 8-K
        rawText = rawText
            .replace(/^(?:EX-\d+(?:\.\d+)?\s+\d+\s+\S+\.htm\s+)?(?:EXHIBIT\s+\d+(?:\.\d+)?\s+)?(?:Exhibit\s+)?/i, '')
            .replace(/Powered by the [A-Za-z0-9\s.,&-]+?[–-]\s*Page\s*\d+\s*/gi, '')
            .trim();

        // Wykrywamy typowe fałszywe trafienia z 8-K Item 1.01 (umowy kredytowe / emisje długu)
        const headSample = rawText.slice(0, 5000);
        const hasStrongDealPhrase =
            /\b(definitive agreement to acquire|agreed to acquire|agreement to acquire|has acquired|announces acquisition of|announced the acquisition|completed (?:the|its) acquisition|agreement and plan of merger)\b/i.test(headSample);

        const isNonDealNoise =
            !hasStrongDealPhrase &&
            /\b(credit agreement|revolving credit|underwriting agreement|indenture|senior notes|commercial paper|term loan|bank defendants|class settlement|settlement agreement|certificate of incorporation|amended and restated bylaws|beneficial ownership|section 4\.3)\b/i.test(headSample);

        // 1. Kwota transakcji
        const valMatch = rawText.match(
            /(?:for|valued at|consideration of|purchase price of|approximately|about)\s+((?:\$|£|€|USD\s*|GBP\s*)[0-9,.]+\s*(?:billion|million|B|M))\b/i
        );
        const dealValue = valMatch ? valMatch[1].replace(/\s+/g, ' ').trim() : null;

        // 2. PRIORYTET DLA SC TO-T / SC 14D9: jawne pole "Name of Subject Company"
        let counterparty: string | null = null;
        const subjectMatch =
            rawText.match(/Exchange Act of 1934(?:\s*\(Amendment[^)]*\))?\s+([A-Z0-9][A-Za-z0-9&.,'\-\s]{2,60}?)\s*\(Name of Subject Company/i) ||
            rawText.match(/([A-Z0-9][A-Za-z0-9&.,'\-\s]{2,60}?)\s*\(Name of Subject Company(?:\s*\(Issuer\))?\)/i);

        if (subjectMatch) {
            counterparty = cleanEntity(subjectMatch[1]);
        }

        // 3. Wzorce w treści dokumentu (bez flagi /i, żeby [A-Z] łapało tylko nazwy własne!)
        if (!counterparty) {
            const entityToken =
                "([A-Z][A-Za-z0-9&.'\\-]+(?:\\s+(?:[A-Z][A-Za-z0-9&.'\\-]+|plc|PLC|Inc\\.?|Corp\\.?|Ltd\\.?|LLC|Group|Holdings?|Technologies|Systems|Solutions|International)){0,5})";

            const entityPatterns = [
                new RegExp(`(?:[Aa]cquisition|[Pp]urchase|[Bb]uyout)\\s+of\\s+(?:all\\s+(?:of\\s+)?the\\s+(?:outstanding\\s+)?(?:shares|stock|equity|assets)\\s+of\\s+)?${entityToken}`, 'g'),
                new RegExp(`(?:[Tt]o\\s+[Aa]cquire|[Aa]cquired|[Aa]cquiring|[Aa]greed\\s+to\\s+(?:[Aa]cquire|[Bb]uy|[Pp]urchase)|[Aa]nnounces\\s+(?:[Aa]greement\\s+to\\s+[Aa]cquire|[Aa]cquisition\\s+of))\\s+${entityToken}`, 'g'),
                new RegExp(`(?:[Ii]ntegrat(?:e|ed|ing|ion)|[Cc]ombin(?:e|ed|ing|ation)|[Mm]erg(?:e|ed|er|ing))\\s+(?:of\\s+[^,.]{2,60}?\\s+)?with\\s+${entityToken}`, 'g'),
                new RegExp(`Agreement\\s+and\\s+Plan\\s+of\\s+Merger[^.]{0,90}?\\bwith\\s+${entityToken}`, 'g')
            ];

            const counts = new Map<string, number>();
            for (const re of entityPatterns) {
                let m: RegExpExecArray | null;
                while ((m = re.exec(rawText)) !== null) {
                    const candidate = cleanEntity(m[1]);
                    if (candidate) counts.set(candidate, (counts.get(candidate) || 0) + 1);
                }
            }

            let bestCount = 0;
            for (const [name, cnt] of counts.entries()) {
                if (cnt > bestCount || (cnt === bestCount && counterparty && name.length > counterparty.length)) {
                    counterparty = name;
                    bestCount = cnt;
                }
            }
        }

        // 4. Wybór czystego cytatu z dokumentu
        const sentences = rawText
            .split(/(?<=[.!?])\s+/)
            .map(s => s.replace(/^(?:EX-\d+(?:\.\d+)?|EXHIBIT\s+\d+(?:\.\d+)?)\s*/i, '').trim())
            .filter(s =>
                s.length >= 40 &&
                s.length <= 360 &&
                !BOILERPLATE_SENTENCE_RE.test(s) &&
                !/Name,\s*Address\s*and\s*Telephone|Check the box|Telephone Number of Person|exhibit99/i.test(s)
            );

        const dealVerbRe = /\b(acquir(?:e|ed|ing|ition)|merg(?:e|ed|er)|combin(?:e|ed|ation)|integrat(?:e|ed|ion)|purchase(?:d)?|buyout|tender offer)\b/i;

        let bestSentence: string | null = null;
        if (counterparty) {
            const coreTarget = counterparty.split(/\s+/)[0];
            const coreRe = new RegExp(coreTarget.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            bestSentence =
                sentences.find(s => coreRe.test(s) && dealVerbRe.test(s)) ||
                sentences.find(s => coreRe.test(s)) ||
                null;
        }
        if (!bestSentence) {
            bestSentence = sentences.find(s => dealVerbRe.test(s)) || null;
        }

        if (bestSentence && bestSentence.length > 220) {
            bestSentence = bestSentence.slice(0, 217) + '...';
        }

        return { counterparty, value: dealValue, snippet: bestSentence, isNonDealNoise };
    };

    const targets = acquisitions.filter(a => a.source === 'SEC EDGAR' && a.url).slice(0, 25);
    const dropSet = new Set<CorpActionRow>();

    const CHUNK = 3;
    for (let i = 0; i < targets.length; i += CHUNK) {
        const chunk = targets.slice(i, i + CHUNK);
        await Promise.all(
            chunk.map(async (row) => {
                try {
                    const resp = await fetchWithTimeout(
                        row.url!,
                        { ...SEC_HEADERS, Range: 'bytes=0-140000' },
                        6000
                    );
                    if (!resp || (!resp.ok && resp.status !== 206)) return;
                    const partialHtml = await resp.text().catch(() => '');
                    const info = extractDealInfo(partialHtml);

                    const isEfts8K = row.extra === '8-K' || row.extra === '8-K (EX-99.1)';
                    const isDebtExchangeS4 = row.extra === 'S-4' && info.isNonDealNoise && !info.counterparty;

                    if ((isEfts8K && (info.isNonDealNoise || !info.counterparty)) || isDebtExchangeS4) {
                        dropSet.add(row);
                        return;
                    }


                    if (info.counterparty) {
                        const valTag = info.value ? ` · ${info.value}` : '';
                        row.title = `${info.counterparty}${valTag}`;
                    }
                    if (info.snippet) {
                        row.details = `„${info.snippet}”`;
                    }
                } catch {}
            })
        );
        if (i + CHUNK < targets.length) {
            await new Promise(r => setTimeout(r, 120));
        }
    }

    return acquisitions.filter(r => !dropSet.has(r));
}



// Wyszukiwanie pełnotekstowe M&A przez oficjalne SEC EDGAR EFTS API (1 zapytanie zamiast skanowania setek 8-K)
async function fetchSecEftsAcquisitions(cikPadded: string, ticker: string): Promise<CorpActionRow[]> {
    const cikInt = cikPadded.replace(/^0+/, '');
        const query =
        '"definitive agreement to acquire" OR "agreed to acquire" OR "agreement to acquire" OR "has acquired" OR "announces acquisition of" OR "announced the acquisition" OR "completed the acquisition" OR "completed its acquisition" OR "agreement and plan of merger"';

    const params = new URLSearchParams({
        q: query,
        ciks: cikPadded,
        forms: '8-K',
        sort: 'desc',
        from: '0'
    });

    const url = `https://efts.sec.gov/LATEST/search-index?${params.toString()}`;
    const resp = await fetchWithTimeout(url, { ...SEC_HEADERS, Accept: 'application/json' }, 7000);
    if (!resp || !resp.ok) return [];

    const json: any = await resp.json().catch(() => null);
    const hits: any[] = Array.isArray(json?.hits?.hits) ? json.hits.hits : [];
    if (hits.length === 0) return [];

    // Grupujemy po numerze zgłoszenia (adsh), bo w jednym 8-K może trafić zarówno sam 8-K, jak i załącznik EX-99.1
    const byAdsh = new Map<string, {
        date: string;
        form: string;
        docUrl: string;
        isPressRelease: boolean;
        items: string[];
    }>();

    for (const hit of hits) {
        const src = hit?._source || {};
        const adsh = String(src.adsh || '').trim();
        const fileDate = String(src.file_date || '').trim();
        if (!adsh || !fileDate) continue;

        const items: string[] = Array.isArray(src.items) ? src.items.map((x: any) => String(x).trim()) : [];

        // Odrzucamy czyste raporty wynikowe (Item 2.02 bez 1.01/2.01), żeby nie łapać wzmianek o kosztach przejęć w earningsach
        const isPureEarnings = items.includes('2.02') && !items.includes('1.01') && !items.includes('2.01');
        if (isPureEarnings) continue;

        const rawId = String(hit?._id || '');
        const filename = rawId.includes(':') ? rawId.split(':')[1] : '';
        const adshNoDashes = adsh.replace(/-/g, '');
        const docUrl = filename
            ? `https://www.sec.gov/Archives/edgar/data/${cikInt}/${adshNoDashes}/${filename}`
            : `https://www.sec.gov/Archives/edgar/data/${cikInt}/${adshNoDashes}/${adsh}-index.html`;

        const fileType = String(src.file_type || src.form || '').toUpperCase();
        const isPressRelease = /^EX-99/i.test(fileType) || /ex99|press|release/i.test(filename);

        const existing = byAdsh.get(adsh);
        // Preferujemy EX-99.1 (komunikat prasowy), bo od razu w nagłówku ma "X to Acquire Y for $Z"
        if (!existing || (isPressRelease && !existing.isPressRelease)) {
            byAdsh.set(adsh, {
                date: fileDate,
                form: isPressRelease ? '8-K (EX-99.1)' : '8-K',
                docUrl,
                isPressRelease,
                items
            });
        }
    }

    const rows: CorpActionRow[] = [];
    for (const entry of byAdsh.values()) {
        rows.push({
            date: entry.date,
            symbol: ticker,
            title: `SEC ${entry.form} — M&A Announcement`,
            details: entry.items.length ? `8-K Items: ${entry.items.join(', ')}` : 'M&A filing / press release',
            extra: entry.form,
            source: 'SEC EDGAR',
            url: entry.docUrl,
            category: 'acquisitions'
        });
    }

    return rows;
}


const WIKI_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept': 'application/json'
};



async function fetchWikiPageHtml(pageTitle: string): Promise<{ title: string; html: string; url: string } | null> {
    const url = `https://en.wikipedia.org/w/api.php?action=parse&page=${encodeURIComponent(pageTitle)}&prop=text&format=json&redirects=1`;
    const resp = await fetchWithTimeout(url, WIKI_HEADERS, 6000);
    if (!resp || !resp.ok) return null;
    const json: any = await resp.json().catch(() => null);
    if (!json?.parse?.text?.['*']) return null;
    const resolvedTitle = String(json.parse.title || pageTitle);
    return {
        title: resolvedTitle,
        html: String(json.parse.text['*']),
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(resolvedTitle.replace(/ /g, '_'))}`
    };
}


function parseWikiDateToIso(raw: string): string {
    const clean = (raw || '').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';

    const isoMatch = clean.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (isoMatch) return isoMatch[1];

    const months: Record<string, string> = {
        january: '01', february: '02', march: '03', april: '04', may: '05', june: '06',
        july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
        jan: '01', feb: '02', mar: '03', apr: '04', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12'
    };

    // "September 12, 2024"
    const mdy = clean.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?\s+(\d{1,2}),?\s+((?:19|20)\d{2})\b/i);
    if (mdy) {
        return `${mdy[3]}-${months[mdy[1].toLowerCase()]}-${mdy[2].padStart(2, '0')}`;
    }

    // "12 September 2024"
    const dmy = clean.match(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\.?,?\s+((?:19|20)\d{2})\b/i);
    if (dmy) {
        return `${dmy[3]}-${months[dmy[2].toLowerCase()]}-${dmy[1].padStart(2, '0')}`;
    }

    // "September 2024"
    const my = clean.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+((?:19|20)\d{2})\b/i);
    if (my) {
        return `${my[2]}-${months[my[1].toLowerCase()]}`;
    }

    const yearMatch = clean.match(/\b((?:19|20)\d{2})\b/);
    return yearMatch ? yearMatch[1] : '';
}

async function fetchWikipediaAcquisitions(companyName: string, ticker: string): Promise<CorpActionRow[]> {
    let baseName = companyName
        .replace(/,?\s*(Inc\.?|Incorporated|Corp\.?|Corporation|Ltd\.?|Limited|PLC|LLC|S\.A\.|NV|AG|Holdings?|Group|Company|Co\.?)$/gi, '')
        .trim();
    if (baseName.length < 2) return [];

    if (baseName === baseName.toUpperCase()) {
        baseName = baseName.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    }

    // 1. Dedykowana strona "List of mergers and acquisitions by <Company>"
    let page = await fetchWikiPageHtml(`List of mergers and acquisitions by ${baseName}`);
    if (!page) {
        const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`intitle:"List of mergers and acquisitions by" ${baseName}`)}&srlimit=3&format=json`;
        const sr = await fetchWithTimeout(searchUrl, WIKI_HEADERS, 5000);
        const sj: any = sr && sr.ok ? await sr.json().catch(() => null) : null;
        const firstWord = baseName.split(/\s+/)[0].toLowerCase();
        const hit = (sj?.query?.search || []).find((x: any) =>
            String(x.title || '').toLowerCase().includes(firstWord)
        );
        if (hit?.title) page = await fetchWikiPageHtml(hit.title);
    }

    // 2. Fallback: główny artykuł spółki na Wikipedii
    const isDedicatedList = Boolean(page);
    if (!page) {
        page = await fetchWikiPageHtml(baseName);
        if (!page) {
            const searchUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(`${baseName} company`)}&srlimit=2&format=json`;
            const sr = await fetchWithTimeout(searchUrl, WIKI_HEADERS, 5000);
            const sj: any = sr && sr.ok ? await sr.json().catch(() => null) : null;
            if (sj?.query?.search?.[0]?.title) {
                page = await fetchWikiPageHtml(sj.query.search[0].title);
            }
        }
    }

    if (!page) {
        console.log(`[CorpActions Wiki] ${ticker}: no page found for "${baseName}"`);
        return [];
    }

    const $ = cheerio.load(page.html);
    $('sup.reference, style, script, .mw-editsection, .infobox, .navbox, .reflist').remove();

    const rows: CorpActionRow[] = [];
    const seen = new Set<string>();
    const ownFirst = baseName.split(/\s+/)[0].toLowerCase();

    const BAD_WIKI_TARGET_RE =
        /^(the|this|that|a|an|its|their|our|all|most|many|several|more|other|new|majority|minority|controlling|stake|shares|stock|assets|business|company|firm|startup|provider|platform|network|service|services|division|unit|operations|rights|licenses|patents|technologies|software|inc|corp|ltd|plc|llc|us|uk|europe|america|global|international|january|february|march|april|may|june|july|august|september|october|november|december)\b/i;

    const addWikiRow = (targetName: string, dateIso: string, dealVal: string, details: string) => {
        const cleaned = targetName
            .replace(/\s+/g, ' ')
            .replace(/^["'(]+|["'),.;:\s]+$/g, '')
            .replace(/\s+(?:for|in|from|on|at|to|by|with|and|which|that|as|a|an)$/i, '')
            .trim();

        if (cleaned.length < 2 || cleaned.length > 60) return;
        if (BAD_WIKI_TARGET_RE.test(cleaned)) return;
        if (cleaned.toLowerCase().includes(ownFirst)) return;
        if (!/^[A-Z0-9]/.test(cleaned) || /^\d+$/.test(cleaned)) return;

        const key = cleaned.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!key || seen.has(key)) return;
        seen.add(key);

        rows.push({
            date: dateIso || '—',
            symbol: ticker,
            title: dealVal ? `${cleaned} · ${dealVal}` : cleaned,
            details,
            extra: 'Wikipedia',
            source: 'Wikipedia',
            url: page!.url,
            category: 'acquisitions'
        });
    };

    const formatWikiValue = (raw: string): string => {
        const s = (raw || '').replace(/\[\d+\]/g, '').replace(/\s+/g, ' ').trim();
        if (!s || /^(\?|—|-|n\/a|undisclosed|unknown)$/i.test(s)) return '';
        // Jeśli komórka ma gołą liczbę (np. "1,000,000,000" lub "~40,000,000" lub "<100,000,000")
        const m = s.match(/^([~<>≈]?)\s*\$?\s*([0-9]{1,3}(?:,[0-9]{3})+)$/);
        if (m) {
            const prefix = m[1] || '';
            const num = parseFloat(m[2].replace(/,/g, ''));
            if (Number.isFinite(num) && num >= 1e9) {
                return `${prefix}$${(num / 1e9).toFixed(2).replace(/\.?0+$/, '')}B`;
            }
            if (Number.isFinite(num) && num >= 1e6) {
                return `${prefix}$${(num / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
            }
        }
        return s;
    };

    const parseWikiTable = ($table: cheerio.Cheerio<any>) => {
        const headers: string[] = [];
        $table.find('tr').first().find('th').each((_i, th) => {
            headers.push($(th).text().replace(/\s+/g, ' ').trim().toLowerCase());
        });

        const companyIdx = headers.findIndex(h => /company|target|acquired company|entity|name/.test(h));
        const dateIdx = headers.findIndex(h => /date|year|announced|completed|acquired on/.test(h));
        const valueIdx = headers.findIndex(h => /value|price|cost|amount|usd|deal|acquired for/.test(h));
        const descIdx = headers.findIndex(h => /business|industry|notes|description|used as|derived|details|sector/.test(h));

        if (companyIdx === -1) return;
        if (!isDedicatedList && dateIdx === -1 && valueIdx === -1) return;

        $table.find('tr').slice(1).each((_rIdx, tr) => {
            const cells = $(tr).find('td, th');
            if (cells.length <= companyIdx) return;

            const targetName = $(cells[companyIdx]).text().replace(/\s+/g, ' ').trim();
            if (!targetName || /^(total|—|-|n\/a)$/i.test(targetName)) return;

            const rawDate = dateIdx >= 0 && cells[dateIdx] ? $(cells[dateIdx]).text().replace(/\s+/g, ' ').trim() : '';
            const rawValue = valueIdx >= 0 && cells[valueIdx] ? $(cells[valueIdx]).text().replace(/\s+/g, ' ').trim() : '';
            const rawDesc = descIdx >= 0 && cells[descIdx] ? $(cells[descIdx]).text().replace(/\s+/g, ' ').trim() : '';

            const cleanVal = formatWikiValue(rawValue);
            addWikiRow(
                targetName,
                parseWikiDateToIso(rawDate),
                cleanVal,
                rawDesc || (rawDate ? `Acquired (${rawDate})` : 'Acquisition recorded on Wikipedia')
            );
        });
    };


    // A) Sprawdzamy wszystkie tabele wikitable
    $('table.wikitable').each((_i, tbl) => parseWikiTable($(tbl)));

    // B) Jeśli to główny artykuł firmy i nie znaleziono tabeli z przejęciami -> skanujemy akapity <p> i listy <li>
    if (!isDedicatedList && rows.length === 0) {
        const entityToken =
            "([A-Z][A-Za-z0-9&.'\\-]+(?:\\s+(?:[A-Z][A-Za-z0-9&.'\\-]+|plc|PLC|Inc\\.?|Corp\\.?|Ltd\\.?|LLC|Group|Holdings?|Technologies|Systems|Solutions|International|Labs|Media|Software|Networks|Payments|Future|Yield)){0,4})";

        const sentenceAcqRe = new RegExp(
            `(?:acquired|agreed to acquire|announced (?:it would |plans to |an agreement to |the acquisition of )?acquire?|completed (?:the |its )?acquisition of|purchased|bought)\\s+(?:(?:a|an|the)\\s+)?(?:[a-z][a-z0-9,\\-']*\\s+){0,6}${entityToken}`
        );


        $('p, li').each((_i, el) => {
            const blockText = $(el).text().replace(/\s+/g, ' ').trim();
            if (blockText.length < 30) return;

            // Dzielimy akapit na pojedyncze zdania
            const sentences = blockText.split(/(?<=[.!?])\s+/);
            for (const sent of sentences) {
                if (sent.length < 30 || sent.length > 420) continue;
                if (!/\b(acquir|bought|purchased|merger)\b/i.test(sent)) continue;

                const m = sent.match(sentenceAcqRe);
                if (!m || !m[1]) continue;

                const targetName = m[1];
                const dateIso = parseWikiDateToIso(sent) || parseWikiDateToIso(blockText);
                const valM = sent.match(/((?:US\$|CA\$|A\$|\$|£|€)[0-9,.]+\s*(?:billion|million|B|M))\b/i);
                const dealVal = valM ? valM[1].replace(/^US\$/, '$') : '';

                const snippet = sent.length > 220 ? sent.slice(0, 217) + '...' : sent;
                addWikiRow(targetName, dateIso, dealVal, `„${snippet}”`);
            }
        });
    }

    console.log(`[CorpActions Wiki] ${ticker}: page="${page.title}" (dedicated=${isDedicatedList}) -> ${rows.length} rows`);
    return rows;
}
