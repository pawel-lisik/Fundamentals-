import * as cheerio from 'cheerio';
import * as fs from 'fs';
import * as path from 'path';
import { app, BrowserWindow, ipcMain } from 'electron';
import {
    runLocalLlamaJson,
    parseStrictLlmJson,
    broadcastLlamaStatus
} from './localLlamaService';

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (pawelmlisik@gmail.com)',
    'Accept-Encoding': 'gzip, deflate'
};

const BROWSER_UA =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export interface EarningsReleaseDoc {
    filingDate: string;
    reportDate: string;
    accessionNumber: string;
    exhibitName: string;
    url: string;
    text: string;
    html?: string;
}


export interface TranscriptDoc {
    title: string;
    date: string;
    source: 'Motley Fool' | 'Investing.com' | 'Manual';
    url: string | null;
    preparedRemarks: string;
    qaSection: string;
    fullText: string;
    wordCount: number;
}

export interface TranscriptAiSummary {
    quarterLabel: string;
    sentiment: 'bullish' | 'neutral' | 'cautious';
    sentimentReason: string;
    executiveSummary: string;
    historicalResults: string[];
    marginsAndCashFlow: string[];
    guidance: string[];
    keyDrivers: string[];
    headwinds: string[];
    topQa: { question: string; answer: string }[];
    generatedAt: string;
    sourceBasis: string;
}


export interface TranscriptBundle {
    ticker: string;
    companyName: string;
    fetchedAt: number;
    secRelease: EarningsReleaseDoc | null;
    transcript: TranscriptDoc | null;
    aiSummary: TranscriptAiSummary | null;
    warnings: string[];
}

export interface TranscriptDeps {
    resolveSecCik: (ticker: string) => Promise<string | null>;
    yahooFinance: any;
}

// ==========================================
// --- CACHE DYSKOWY (30 DNI) ---
// ==========================================

const TRANSCRIPT_CACHE_TTL = 30 * 24 * 60 * 60 * 1000;
const transcriptCache = new Map<string, TranscriptBundle>();
let diskCacheLoaded = false;

function getCachePath(): string {
    return path.join(app.getPath('userData'), 'transcript-cache-v2.json');
}

function loadDiskCacheOnce() {
    if (diskCacheLoaded) return;
    diskCacheLoaded = true;
    try {
        const p = getCachePath();
        if (fs.existsSync(p)) {
            const raw = JSON.parse(fs.readFileSync(p, 'utf-8'));
            for (const [k, v] of Object.entries(raw || {})) {
                const entry = v as TranscriptBundle;
                if (entry?.fetchedAt && Date.now() - entry.fetchedAt < TRANSCRIPT_CACHE_TTL) {
                    transcriptCache.set(k, entry);
                }
            }
        }
    } catch (err) {
        console.warn('[Transcript] Failed to load disk cache:', err);
    }
}

function persistDiskCache() {
    try {
        const obj: Record<string, TranscriptBundle> = {};
        transcriptCache.forEach((v, k) => {
            obj[k] = v;
        });
        fs.writeFileSync(getCachePath(), JSON.stringify(obj), 'utf-8');
    } catch (err) {
        console.warn('[Transcript] Failed to write disk cache:', err);
    }
}

// ==========================================
// --- 1. SEC 8-K EXHIBIT 99.1 (EARNINGS) ---
// ==========================================

function cleanSecHtmlToParagraphs(html: string): string {
    const $ = cheerio.load(html);
    $('script, style, noscript, ix\\:hidden, ix\\:header').remove();

    const blocks: string[] = [];
    const seen = new Set<string>();

    $('h1, h2, h3, h4, p, div, li, tr').each((_i, el) => {
        const tag = el.tagName?.toLowerCase() || '';
        if (tag === 'div' && $(el).find('p, div, table').length > 0) return;

        let text = '';
        if (tag === 'tr') {
            const cells = $(el)
                .find('th, td')
                .map((_j, c) => $(c).text().replace(/\s+/g, ' ').trim())
                .get()
                .filter(Boolean);
            if (cells.length >= 2) text = cells.join('  |  ');
        } else {
            text = $(el).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        }

        if (text.length < 15) return;
        const key = text.slice(0, 90).toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        blocks.push(text);
    });

    return blocks.join('\n\n').slice(0, 80000);
}

function cleanSecHtmlForDisplay(rawHtml: string): string {
    const $ = cheerio.load(rawHtml);
    $('script, style, noscript, iframe, img, svg, link, meta, ix\\:hidden, ix\\:header').remove();

    // Czyścimy atrybuty prezentacyjne (zostawiamy tylko colspan/rowspan w tabelach)
    $('*').each((_i, el) => {
        const tag = String((el as any).tagName || '').toLowerCase();
        const attribs = (el as any).attribs || {};
        for (const attr of Object.keys(attribs)) {
            if ((tag === 'td' || tag === 'th') && (attr === 'colspan' || attr === 'rowspan')) {
                continue;
            }
            $(el).removeAttr(attr);
        }
    });

    // Usuwamy puste wiersze i tabele bez treści
    $('tr').each((_i, tr) => {
        const txt = $(tr).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (!txt) $(tr).remove();
    });

    // Oznaczamy komórki liczbowe do wyrównania do prawej i owijamy tabele w scroll-wrapper
    $('table').each((_i, table) => {
        const $t = $(table);
        const textLen = $t.text().replace(/\s+/g, ' ').trim().length;
        if (textLen < 10) {
            $t.remove();
            return;
        }
        $t.find('td, th').each((_j, cell) => {
            const cTxt = $(cell).text().replace(/\u00a0/g, ' ').trim();
            if (/^[\$\(\)\-\+0-9,\.%]+$/.test(cTxt)) {
                $(cell).attr('data-num', '1');
            }
        });
        $t.wrap('<div class="sec-rel-table-wrap"></div>');
    });

    const bodyHtml = $('body').length ? $('body').html() || '' : $.html();
    return bodyHtml.slice(0, 220000);
}


async function fetchLatestSecEarningsRelease(
    ticker: string,
    resolveSecCik: (tk: string) => Promise<string | null>
): Promise<{ companyName: string; release: EarningsReleaseDoc | null }> {
    const cikPadded = await resolveSecCik(ticker);
    if (!cikPadded) return { companyName: ticker, release: null };

    const SEC_DATA_HOST = 'https://' + 'data.sec.gov';
    const SEC_WWW_HOST = 'https://' + 'www.sec.gov';
    const cikInt = cikPadded.replace(/^0+/, '');

    const subResp = await fetch(SEC_DATA_HOST + '/submissions/CIK' + cikPadded + '.json', {
        headers: SEC_HEADERS
    });
    if (!subResp.ok) {
        console.warn(`[Transcript SEC] Submissions HTTP ${subResp.status} for ${ticker}`);
        return { companyName: ticker, release: null };
    }

    const subJson: any = await subResp.json();
    const companyName = String(subJson?.name || ticker);
    const recent = subJson?.filings?.recent;
    if (!recent || !Array.isArray(recent.form)) return { companyName, release: null };

    // Zbieramy do 3 najnowszych 8-K z itemem 2.02 (Results of Operations)
    const candidates: number[] = [];
    for (let i = 0; i < recent.form.length && candidates.length < 3; i++) {
        const form = String(recent.form[i] || '').trim();
        if (!/^8-K/i.test(form)) continue;
        const rawItems = recent.items?.[i];
        const itemsStr = Array.isArray(rawItems) ? rawItems.join(',') : String(rawItems || '');
        if (/2\.02/.test(itemsStr)) {
            candidates.push(i);
        }
    }

    if (candidates.length === 0) {
        console.warn(`[Transcript SEC] No 8-K Item 2.02 found in recent filings for ${ticker}`);
        return { companyName, release: null };
    }

    for (const targetIdx of candidates) {
        const accn = String(recent.accessionNumber[targetIdx] || '');
        const accnClean = accn.replace(/-/g, '');
        const filingDate = String(recent.filingDate[targetIdx] || '');
        const reportDate = String(recent.reportDate[targetIdx] || '');
        const primaryDoc = String(recent.primaryDocument[targetIdx] || '').toLowerCase();
        const dirUrl = SEC_WWW_HOST + '/Archives/edgar/data/' + cikInt + '/' + accnClean;

        let exUrl: string | null = null;
        let exhibitName = '';

        // 1. Najpewniejsze źródło: oficjalna tabela dokumentów w accn-index.htm (kolumna Type = EX-99.1)
        try {
            const idxHtmlResp = await fetch(`${dirUrl}/${accn}-index.htm`, { headers: SEC_HEADERS });
            if (idxHtmlResp.ok) {
                const idxHtml = await idxHtmlResp.text();
                const $ = cheerio.load(idxHtml);

                $('table.tableFile tr').each((_i, tr) => {
                    if (exUrl) return;
                    const tds = $(tr).find('td');
                    if (tds.length < 4) return;
                    const docType = $(tds[3]).text().trim().toUpperCase();
                    const href = $(tds[2]).find('a').attr('href') || '';
                    if (/^(EX-)?99(\.1|[-_.]?0?1)?$/i.test(docType) && /\.htm(l)?$/i.test(href)) {
                        // Zdejmujemy ewentualny wrapper iXBRL (/ix?doc=...)
                        const cleanHref = href.replace(/^\/ix\?doc=/i, '');
                        exUrl = cleanHref.startsWith('http') ? cleanHref : SEC_WWW_HOST + cleanHref;
                        exhibitName = cleanHref.split('/').pop() || 'EX-99.1';
                    }
                });
            }
        } catch (err) {
            console.warn(`[Transcript SEC] index.htm warning for ${ticker}:`, err);
        }

        // 2. Fallback: index.json
        if (!exUrl) {
            try {
                const idxResp = await fetch(`${dirUrl}/index.json`, { headers: SEC_HEADERS });
                if (idxResp.ok) {
                    const idxJson: any = await idxResp.json();
                    const files: any[] = Array.isArray(idxJson?.directory?.item) ? idxJson.directory.item : [];
                    const htmlFiles = files
                        .map(f => String(f?.name || ''))
                        .filter(n => /\.htm(l)?$/i.test(n) && !n.toLowerCase().includes('index') && n.toLowerCase() !== primaryDoc);

                    const pick =
                        htmlFiles.find(n => /99[-_.]?0?1/i.test(n)) ||
                        htmlFiles.find(n => /ex[-_.]?99|press|release|earn/i.test(n)) ||
                        htmlFiles[0];

                    if (pick) {
                        exUrl = `${dirUrl}/${pick}`;
                        exhibitName = pick;
                    }
                }
            } catch {}
        }

        if (!exUrl) continue;

        const exResp = await fetch(exUrl, { headers: SEC_HEADERS });
        if (!exResp.ok) continue;

        const html = await exResp.text();
        const text = cleanSecHtmlToParagraphs(html);
        if (text.length < 200) continue;

        console.log(`[Transcript SEC] ${ticker} loaded ${exhibitName} (${filingDate}, ${text.length} chars)`);
        return {
            companyName,
            release: {
                filingDate,
                reportDate,
                accessionNumber: accn,
                exhibitName,
                url: exUrl,
                text,
                html: cleanSecHtmlForDisplay(html)
            }
        };
    }

    return { companyName, release: null };
}



// ==========================================
// --- 2. TRANSKRYPT: MOTLEY FOOL + INVESTING
// ==========================================

async function searchWebUrls(query: string, maxItems = 6): Promise<{ title: string; url: string }[]> {
    const out: { title: string; url: string }[] = [];
    const seen = new Set<string>();

    const pushItem = (title: string, url: string) => {
        if (!url || !url.startsWith('http') || seen.has(url)) return;
        seen.add(url);
        out.push({ title, url });
    };

    try {
        const ddgUrl = 'https://' + 'html.duckduckgo.com/html/?q=' + encodeURIComponent(query);

        const resp = await fetch(ddgUrl, {
            headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' }
        });
        if (resp.ok) {
            const $ = cheerio.load(await resp.text());
            $('.result').each((_i, el) => {
                if (out.length >= maxItems) return;
                const title = $(el).find('.result__a').text().replace(/\s+/g, ' ').trim();
                const rawHref = $(el).find('.result__a').attr('href') || '';
                const uddgMatch = rawHref.match(/[?&]uddg=([^&]+)/);
                const cleanUrl = uddgMatch ? decodeURIComponent(uddgMatch[1]) : rawHref;
                pushItem(title, cleanUrl);
            });
        }
    } catch {}

    if (out.length < 2) {
        try {
            const bingUrl = 'https://' + 'www.bing.com/search?q=' + encodeURIComponent(query) + '&setlang=en';

            const resp = await fetch(bingUrl, {
                headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' }
            });
            if (resp.ok) {
                const $ = cheerio.load(await resp.text());
                $('li.b_algo').each((_i, el) => {
                    if (out.length >= maxItems) return;
                    const title = $(el).find('h2 a').text().replace(/\s+/g, ' ').trim();
                    const href = $(el).find('h2 a').attr('href') || '';
                    pushItem(title, href);
                });
            }
        } catch {}
    }

    return out;
}

function splitTranscriptSections(rawText: string): { preparedRemarks: string; qaSection: string } {
    const qaRegex = /\n\s*(Questions\s*(?:&|and)\s*Answers|Question-and-Answer\s*Session|Q&A\s*Session)\s*\n/i;
    const match = rawText.match(qaRegex);
    if (match && match.index != null) {
        return {
            preparedRemarks: rawText.slice(0, match.index).trim(),
            qaSection: rawText.slice(match.index).trim()
        };
    }
    return { preparedRemarks: rawText.trim(), qaSection: '' };
}

async function fetchMotleyFoolTranscript(ticker: string, companyShort: string): Promise<TranscriptDoc | null> {
    const query = 'site:' + 'fool.com/earnings/call-transcripts "' + ticker + '" earnings call transcript';
    const hits = await searchWebUrls(query, 6);
    const foolHits = hits.filter(h => /fool\.com\/earnings\/call-transcripts\//i.test(h.url));

    // Preferujemy URL z najnowszym rokiem w ścieżce (np. /2026/ lub /2025/)
    foolHits.sort((a, b) => {
        const yA = (a.url.match(/\/(20\d{2})\/(\d{2})\/(\d{2})\//) || ['', '0', '0', '0']).slice(1).join('');
        const yB = (b.url.match(/\/(20\d{2})\/(\d{2})\/(\d{2})\//) || ['', '0', '0', '0']).slice(1).join('');
        return yB.localeCompare(yA);
    });

    for (const hit of foolHits.slice(0, 3)) {
        try {
            const resp = await fetch(hit.url, {
                headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'en-US,en;q=0.9' }
            });
            if (!resp.ok) continue;

            const html = await resp.text();
            const $ = cheerio.load(html);
            $('script, style, noscript, nav, footer, aside, .ad, [class*="promo"], [class*="pitch"], [class*="newsletter"]').remove();

            const title = $('h1').first().text().replace(/\s+/g, ' ').trim() || hit.title;
            const urlDateMatch = hit.url.match(/\/(20\d{2})\/(\d{2})\/(\d{2})\//);
            const date = urlDateMatch ? `${urlDateMatch[1]}-${urlDateMatch[2]}-${urlDateMatch[3]}` : '';

            const $body = $('.article-body, .tailwind-article-body, article').first();
            const paragraphs: string[] = [];
            const seen = new Set<string>();

            $body.find('h2, h3, h4, p, li').each((_i, el) => {
                const tag = el.tagName?.toLowerCase() || '';
                // Jeśli <p> siedzi wewnątrz <li>, pomijamy go, żeby nie dublować treści
                if (tag === 'p' && $(el).closest('li').length > 0) return;

                const txt = $(el).text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
                if (txt.length < 2) return;

                // Wycinamy śmieci redakcyjne Motley Fool
                if (
                    /^(Image source:|Should you invest \$1,000|Before you buy stock in|The Motley Fool has positions|Need a quote from a Motley Fool|Ever feel like you missed the boat|See the 10 stocks|Stock Advisor returns)/i.test(
                        txt
                    ) ||
                    /\[email protected\]/i.test(txt)
                ) {
                    return;
                }

                const key = txt.slice(0, 90).toLowerCase();
                if (seen.has(key)) return;
                seen.add(key);

                paragraphs.push(tag === 'li' ? `• ${txt}` : txt);
            });

            const fullText = paragraphs.join('\n\n').trim();
            const wordCount = fullText.split(/\s+/).filter(Boolean).length;
            if (wordCount < 600) continue;

            const headLower = (title + ' ' + fullText.slice(0, 800)).toLowerCase();
            if (!headLower.includes(ticker.toLowerCase()) && !headLower.includes(companyShort.toLowerCase())) {
                continue;
            }

            const { preparedRemarks, qaSection } = splitTranscriptSections(fullText);
            return {
                title,
                date,
                source: 'Motley Fool',
                url: hit.url,
                preparedRemarks,
                qaSection,
                fullText,
                wordCount
            };
        } catch (err) {
            console.warn('[Transcript] Motley Fool fetch warning:', err);
        }
    }

    return null;
}


async function fetchInvestingTranscriptViaHiddenWindow(ticker: string, companyShort: string): Promise<TranscriptDoc | null> {
    const query = 'site:' + 'investing.com/news/transcripts "' + companyShort + '" earnings call transcript';
    const hits = await searchWebUrls(query, 5);
    const invHit = hits.find(h => /investing\.com\/news\/transcripts\//i.test(h.url));
    if (!invHit) return null;

    let hiddenWin: BrowserWindow | null = null;
    try {
        hiddenWin = new BrowserWindow({
            show: false,
            width: 1280,
            height: 1800,
            webPreferences: {
                partition: 'transcript-scraper',
                offscreen: true,
                contextIsolation: true,
                nodeIntegration: false
            }
        });
        hiddenWin.webContents.setAudioMuted(true);
        hiddenWin.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, cb) => {
            if (['image', 'media', 'font'].includes(details.resourceType)) return cb({ cancel: true });
            cb({ cancel: false });
        });

        await hiddenWin.loadURL(invHit.url, { userAgent: BROWSER_UA });

        const scraped: { title: string; paragraphs: string[] } | null = await hiddenWin.webContents
            .executeJavaScript(`
                (async () => {
                    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                    for (let i = 0; i < 10; i++) {
                        const root = document.querySelector('#article, .WYSIWYG, [class*="article_WYSIWYG"], article');
                        if (root && root.querySelectorAll('p').length > 12) break;
                        await sleep(400);
                    }
                    const title = (document.querySelector('h1')?.textContent || '').replace(/\\s+/g, ' ').trim();
                    const root = document.querySelector('#article, .WYSIWYG, [class*="article_WYSIWYG"], article') || document.body;
                    const paragraphs = Array.from(root.querySelectorAll('h2, h3, p'))
                        .map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim())
                        .filter(t => t.length > 20);
                    return { title, paragraphs };
                })();
            `)
            .catch(() => null);

        if (!scraped || scraped.paragraphs.length < 10) return null;

        const fullText = scraped.paragraphs.join('\n\n');
        const wordCount = fullText.split(/\s+/).filter(Boolean).length;
        if (wordCount < 500) return null;

        const { preparedRemarks, qaSection } = splitTranscriptSections(fullText);
        return {
            title: scraped.title || invHit.title,
            date: new Date().toISOString().slice(0, 10),
            source: 'Investing.com',
            url: invHit.url,
            preparedRemarks,
            qaSection,
            fullText,
            wordCount
        };
    } catch (err) {
        console.warn('[Transcript] Investing.com fallback warning:', err);
        return null;
    } finally {
        if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy();
    }
}

// ==========================================
// --- 3. PIPELINE MAP-REDUCE (LLAMA-3.2-3B)
// ==========================================

// ==========================================
// --- 3. PIPELINE MAP-REDUCE (LLAMA-3.2-3B)
// ==========================================

const BOILERPLATE_RE =
    /\b(forward-looking statements|safe harbor|private securities litigation reform act|good (morning|afternoon|evening),? everyone|thank you for standing by|welcome to the .* conference call|all participants are in a listen-only mode|this conference is being recorded|please go ahead|operator instructions)\b/i;

const SIGNAL_RE =
    /(\$|%|billion|million|basis points|bps|gaap|non-gaap|adjusted|diluted|eps|guidance|outlook|expect|forecast|next quarter|second quarter|third quarter|fourth quarter|first quarter|gross margin|operating margin|margin|capex|capital expenditure|free cash flow|fcf|bookings|comparable sales|backlog|rpo|growth|acceler|deceler|decline|declined|down\s+\d|headwind|pressure|tailwind|demand|pricing|buyback|repurchase|dividend|tariff|macro|q[1-4]\b|fy\d{2})/i;

function selectHighSignalBlocks(rawText: string, maxChars: number): string {
    const paras = rawText
        .split(/\n{2,}/)
        .map(p => p.replace(/\s+/g, ' ').trim())
        .filter(p => p.length >= 35 && !BOILERPLATE_RE.test(p));

    const scored = paras.map((text, idx) => {
        let score = 1;
        const matches = text.match(new RegExp(SIGNAL_RE.source, 'gi'));
        if (matches) score += Math.min(matches.length * 2, 14);
        if (text.startsWith('• ')) score += 6; // punktory TAKEAWAYS / RISKS z Motley Fool
        if (/\d+(\.\d+)?\s*%|\$\d+/.test(text)) score += 5;
        if (/\b(gaap|non-gaap|adjusted|eps|free cash flow|fcf|capex|bookings|gross margin|operating margin)\b/i.test(text)) score += 7;
        if (/\b(guidance|outlook|we expect|expected to be|projected|next quarter|full year)\b/i.test(text)) score += 8;
        if (/\b(decline|declined|decreased|down\s+\d|pressure|headwind|lower margin|offset by|risk)\b/i.test(text)) score += 5;
        return { text, idx, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const chosen: { text: string; idx: number }[] = [];
    let total = 0;
    for (const item of scored) {
        if (total + item.text.length + 2 > maxChars) continue;
        chosen.push({ text: item.text, idx: item.idx });
        total += item.text.length + 2;
        if (total >= maxChars * 0.95) break;
    }

    chosen.sort((a, b) => a.idx - b.idx);
    return chosen.map(c => c.text).join('\n\n');
}

// Prosty, niezawodny schemat MAP — z minItems, żeby 3B nie zwracało pustych tablic
const MAP_CHUNK_SCHEMA = {
    type: 'object',
    properties: {
        keyFacts: {
            type: 'array',
            items: { type: 'string' },
            minItems: 3,
            maxItems: 7
        },
        negativesAndGuidance: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            maxItems: 5
        },
        qaPoints: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    question: { type: 'string' },
                    answer: { type: 'string' }
                },
                required: ['question', 'answer']
            },
            maxItems: 3
        }
    },
    required: ['keyFacts', 'negativesAndGuidance', 'qaPoints']
};

// Schemat REDUCE z wymuszonym minItems, żeby każda sekcja UI była zawsze wypełniona
const REDUCE_SUMMARY_SCHEMA = {
    type: 'object',
    properties: {
        quarterLabel: { type: 'string' },
        sentiment: { type: 'string', enum: ['bullish', 'neutral', 'cautious'] },
        sentimentReason: { type: 'string' },
        executiveSummary: { type: 'string' },
        historicalResults: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 5
        },
        marginsAndCashFlow: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 5
        },
        guidance: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            maxItems: 5
        },
        keyDrivers: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 4
        },
        headwinds: {
            type: 'array',
            items: { type: 'string' },
            minItems: 2,
            maxItems: 4
        },
        topQa: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    question: { type: 'string' },
                    answer: { type: 'string' }
                },
                required: ['question', 'answer']
            },
            maxItems: 4
        }
    },
    required: [
        'quarterLabel',
        'sentiment',
        'sentimentReason',
        'executiveSummary',
        'historicalResults',
        'marginsAndCashFlow',
        'guidance',
        'keyDrivers',
        'headwinds',
        'topQa'
    ]
};

async function runTranscriptMapReduceLlama(
    ticker: string,
    companyName: string,
    secRelease: EarningsReleaseDoc | null,
    transcript: TranscriptDoc | null
): Promise<TranscriptAiSummary> {
    const chunks: { label: string; text: string }[] = [];
    const basisParts: string[] = [];

    if (transcript && transcript.fullText.length > 400) {
        basisParts.push(`Transcript (${transcript.source})`);
        const prepRaw = transcript.preparedRemarks || transcript.fullText;

        const splitIdx = Math.floor(prepRaw.length * 0.5);
        const safeBreak = prepRaw.indexOf('\n\n', splitIdx);
        const cut = safeBreak !== -1 ? safeBreak : splitIdx;

        const part1 = selectHighSignalBlocks(prepRaw.slice(0, cut), 5000);
        const part2 = selectHighSignalBlocks(prepRaw.slice(cut), 5400);

        if (part1.length > 200) {
            chunks.push({ label: 'Takeaways & CEO Remarks', text: part1 });
        }
        if (part2.length > 200) {
            chunks.push({ label: 'CFO Remarks, Margins, Cash Flow & Guidance', text: part2 });
        }

        if (transcript.qaSection && transcript.qaSection.length > 300) {
            const qaHigh = selectHighSignalBlocks(transcript.qaSection, 5000);
            if (qaHigh.length > 200) {
                chunks.push({ label: 'Analyst Q&A Session', text: qaHigh });
            }
        }
    }

    if (secRelease && secRelease.text.length > 300) {
        basisParts.push(`SEC 8-K Ex-99.1 (${secRelease.filingDate})`);
        const secHigh = selectHighSignalBlocks(secRelease.text, 4600);
        if (secHigh.length > 200) {
            chunks.push({ label: 'SEC 8-K Earnings Release', text: secHigh });
        }
    }

    if (chunks.length === 0) {
        throw new Error('Brak tekstu transkryptu ani raportu 8-K do analizy.');
    }

    // --- ETAP 1: MAP ---
    const extractedParts: { label: string; data: any }[] = [];
    const totalSteps = chunks.length + 1;

    for (let i = 0; i < chunks.length; i++) {
        const ch = chunks[i];
        const mapPrompt = `Company: ${companyName} (${ticker}).
Section: ${ch.label}.

Extract ONLY verified numbers and facts that appear verbatim in the SOURCE TEXT below.
- keyFacts: 3 to 7 concise bullets with exact reported revenue, EPS (state GAAP or non-GAAP/adjusted as written), operating income, segment growth, margins, bookings, Free Cash Flow, or CapEx.
- negativesAndGuidance: 1 to 5 concise bullets covering forward guidance/outlook AND any negative metrics (declines, margin contraction, cost pressures, risks) explicitly stated in the text.
- qaPoints: if this section is Q&A, list up to 3 important analyst questions and management's concrete answers; otherwise return [].

=== SOURCE TEXT ===
${ch.text}`;

        const raw = await runLocalLlamaJson({
            systemPrompt:
                'You are a strict financial analyst. Copy ONLY facts and numbers explicitly present in the provided text. Never invent figures. Always preserve GAAP vs non-GAAP labels.',
            prompt: mapPrompt,
            schema: MAP_CHUNK_SCHEMA,
            contextSize: 4096,
            maxTokens: 650,
            statusMessage: `Llama-3.2-3B [${i + 1}/${totalSteps}]: Ekstrakcja faktów (${ch.label})...`
        });

        try {
            extractedParts.push({ label: ch.label, data: parseStrictLlmJson(raw) });
        } catch (err) {
            console.warn('[Transcript] Map chunk JSON parse warning:', err);
        }
    }

    // Składamy notatki do etapu REDUCE
    let mergedNotes = extractedParts
        .map(p => {
            const d = p.data || {};
            const lines: string[] = [`[${p.label}]`];
            if (Array.isArray(d.keyFacts) && d.keyFacts.length) {
                lines.push('FACTS: ' + d.keyFacts.join(' | '));
            }
            if (Array.isArray(d.negativesAndGuidance) && d.negativesAndGuidance.length) {
                lines.push('GUIDANCE & NEGATIVES: ' + d.negativesAndGuidance.join(' | '));
            }
            if (Array.isArray(d.qaPoints) && d.qaPoints.length) {
                lines.push(
                    'Q&A: ' + d.qaPoints.map((q: any) => `Q: ${q.question} -> A: ${q.answer}`).join(' | ')
                );
            }
            return lines.join('\n');
        })
        .join('\n\n')
        .slice(0, 8800);

    // Bezpiecznik: gdyby z jakiegoś powodu notatki były puste, bierzemy bezpośrednio najmocniejszy fragment źródła
    if (mergedNotes.replace(/\[.*?\]/g, '').trim().length < 200) {
        mergedNotes = chunks.map(c => `[${c.label}]\n${c.text.slice(0, 2200)}`).join('\n\n').slice(0, 8500);
    }

    // --- ETAP 2: REDUCE (bez żadnych przykładowych liczb w prompcie!) ---
    // --- ETAP 2: REDUCE (strictly in English) ---
    const reducePrompt = `Company: ${companyName} (${ticker}).
Write a structured institutional earnings brief in ENGLISH using ONLY the notes below.

STRICT RULES:
1. Write EVERYTHING in clear, concise, professional English.
2. Verify EVERY single number against the NOTES below. NEVER invent, alter, or guess figures. Clearly indicate the period (e.g., Q3 vs 9M/YTD) if mentioned.
3. Explicitly distinguish GAAP vs non-GAAP / adjusted figures whenever stated in the notes.
4. Strictly separate reported historical quarter results ("historicalResults") from forward-looking guidance ("guidance").
5. Include BOTH positive drivers AND negative signals (margin drops, declines, CapEx impact, headwinds, risks).
6. Never present AI interpretation as a direct management statement: start "sentimentReason" with "AI Assessment:".
7. Do NOT prefix bullet strings with "*", "-", or "•" — output plain sentences only.
8. Populate EVERY array field with concrete bullets grounded in the notes. If no numerical guidance was given, put one bullet in "guidance" stating that management did not provide numerical guidance.

=== NOTES ===
${mergedNotes}`;

    const finalRaw = await runLocalLlamaJson({
        systemPrompt:
            'You are a senior buy-side equity analyst writing accurate, balanced earnings briefs in English strictly grounded in the provided notes. Never fabricate numbers, always distinguish GAAP vs non-GAAP, and never add leading bullet characters.',
        prompt: reducePrompt,
        schema: REDUCE_SUMMARY_SCHEMA,
        contextSize: 4096,
        maxTokens: 1400,
        statusMessage: `Llama-3.2-3B [${totalSteps}/${totalSteps}]: Synthesizing final English report...`,
        doneMessage: 'Llama-3.2-3B transcript analysis complete.'
    });

    const parsed = parseStrictLlmJson(finalRaw);
    const cleanBullets = (arr: any): string[] =>
        Array.isArray(arr)
            ? arr
                  .map(item => String(item || '').replace(/^[\s*•\-–—]+/, '').trim())
                  .filter(Boolean)
            : [];

    return {
        quarterLabel: String(parsed.quarterLabel || 'Latest Earnings').trim(),
        sentiment: ['bullish', 'neutral', 'cautious'].includes(parsed.sentiment) ? parsed.sentiment : 'neutral',
        sentimentReason: String(parsed.sentimentReason || '').trim(),
        executiveSummary: String(parsed.executiveSummary || '').trim(),
        historicalResults: cleanBullets(parsed.historicalResults),
        marginsAndCashFlow: cleanBullets(parsed.marginsAndCashFlow),
        guidance: cleanBullets(parsed.guidance),
        keyDrivers: cleanBullets(parsed.keyDrivers),
        headwinds: cleanBullets(parsed.headwinds),
        topQa: Array.isArray(parsed.topQa)
            ? parsed.topQa
                  .filter((q: any) => q?.question && q?.answer)
                  .map((q: any) => ({
                      question: String(q.question).replace(/^[\s*•\-–—]+/, '').trim(),
                      answer: String(q.answer).replace(/^[\s*•\-–—]+/, '').trim()
                  }))
            : [],
        generatedAt: new Date().toISOString(),
        sourceBasis: basisParts.join(' + ')
    };
}




// ==========================================
// --- REJESTRACJA HANDLERÓW IPC ---
// ==========================================

export function registerTranscriptHandlers(deps: TranscriptDeps) {
    ipcMain.handle(
        'transcript-fetch',
        async (_event, params: { ticker: string; companyName?: string; forceRefresh?: boolean }) => {
            loadDiskCacheOnce();
            const tk = String(params?.ticker || '').trim().toUpperCase();
            if (!tk) return null;

            const cached = transcriptCache.get(tk);
            if (!params?.forceRefresh && cached && Date.now() - cached.fetchedAt < TRANSCRIPT_CACHE_TTL) {
                return cached;
            }

            const warnings: string[] = [];
            let companyName = params?.companyName || tk;

            // 1. Pobieramy SEC 8-K Exhibit 99.1
            let secRelease: EarningsReleaseDoc | null = null;
            try {
                const secRes = await fetchLatestSecEarningsRelease(tk, deps.resolveSecCik);
                if (secRes.companyName && secRes.companyName !== tk) companyName = secRes.companyName;
                secRelease = secRes.release;
                if (!secRelease) {
                    warnings.push('Brak formularza 8-K (Item 2.02 / Ex-99.1) w SEC EDGAR dla tej spółki.');
                }
            } catch (err: any) {
                warnings.push(`Błąd SEC 8-K: ${err?.message || 'nieznany'}`);
            }

            // Skrócona nazwa spółki do wyszukiwania transkryptu
            const shortName = companyName
                .replace(/,?\s*\b(inc\.?|corp\.?|corporation|co\.?|company|ltd\.?|plc|holdings?|group)\b\.?/gi, '')
                .trim();

            // 2. Kaskada transkryptów: Motley Fool -> Investing.com
            let transcript: TranscriptDoc | null = await fetchMotleyFoolTranscript(tk, shortName);
            if (!transcript) {
                transcript = await fetchInvestingTranscriptViaHiddenWindow(tk, shortName);
            }
            if (!transcript) {
                warnings.push(
                    'Nie udało się automatycznie pobrać pełnego transkryptu (Motley Fool / Investing.com). Możesz wkleić tekst ręcznie lub uruchomić analizę AI na samym komunikacie SEC 8-K.'
                );
            }

            const bundle: TranscriptBundle = {
                ticker: tk,
                companyName,
                fetchedAt: Date.now(),
                secRelease,
                transcript,
                aiSummary: cached?.aiSummary && !params?.forceRefresh ? cached.aiSummary : null,
                warnings
            };

            transcriptCache.set(tk, bundle);
            persistDiskCache();
            return bundle;
        }
    );

    ipcMain.handle('transcript-analyze-llama', async (_event, params: { ticker: string }) => {
        loadDiskCacheOnce();
        const tk = String(params?.ticker || '').trim().toUpperCase();
        const bundle = transcriptCache.get(tk);
        if (!bundle) {
            throw new Error('Najpierw pobierz dane dla tej spółki.');
        }

        try {
            const summary = await runTranscriptMapReduceLlama(
                tk,
                bundle.companyName,
                bundle.secRelease,
                bundle.transcript
            );
            bundle.aiSummary = summary;
            transcriptCache.set(tk, bundle);
            persistDiskCache();
            return bundle;
        } catch (err: any) {
            broadcastLlamaStatus({ stage: 'error', message: err?.message || 'Błąd analizy Llama' });
            throw err;
        }
    });

    ipcMain.handle(
        'transcript-analyze-custom',
        async (_event, params: { ticker: string; companyName?: string; rawText: string; title?: string }) => {
            loadDiskCacheOnce();
            const tk = String(params?.ticker || '').trim().toUpperCase();
            const cleanText = String(params?.rawText || '').trim();
            if (!tk || cleanText.length < 100) {
                throw new Error('Wklejony tekst jest zbyt krótki (minimum 100 znaków).');
            }

            const existing = transcriptCache.get(tk);
            const { preparedRemarks, qaSection } = splitTranscriptSections(cleanText);
            const manualTranscript: TranscriptDoc = {
                title: params?.title?.trim() || `${tk} — Wklejony transkrypt / raport`,
                date: new Date().toISOString().slice(0, 10),
                source: 'Manual',
                url: null,
                preparedRemarks,
                qaSection,
                fullText: cleanText,
                wordCount: cleanText.split(/\s+/).filter(Boolean).length
            };

            const companyName = existing?.companyName || params?.companyName || tk;
            const summary = await runTranscriptMapReduceLlama(
                tk,
                companyName,
                existing?.secRelease || null,
                manualTranscript
            );

            const updated: TranscriptBundle = {
                ticker: tk,
                companyName,
                fetchedAt: Date.now(),
                secRelease: existing?.secRelease || null,
                transcript: manualTranscript,
                aiSummary: summary,
                warnings: []
            };

            transcriptCache.set(tk, updated);
            persistDiskCache();
            return updated;
        }
    );
}
