import { ipcMain } from 'electron';
import * as cheerio from 'cheerio';

export interface RiskHandlerDeps {
    resolveSecCik: (ticker: string) => Promise<string | null>;
}

export type RiskCategory =
    | 'Regulatory & Legal'
    | 'Market & Macro'
    | 'Tech, AI & Cyber'
    | 'Operations & Supply'
    | 'Financial & Debt'
    | 'Competition & Strategy'
    | 'Other';

export interface RiskFactorSection {
    id: string;
    title: string;
    paragraphs: string[];
    categories: RiskCategory[];
}

export interface CompanyRiskPayload {
    ticker: string;
    companyName: string;
    cik: string | null;
    form: string | null;
    filingDate: string | null;
    reportDate: string | null;
    filingUrl: string | null;
    availableForms: ('10-K' | '10-Q')[];
    wordCount: number;
    sections: RiskFactorSection[];
    rawFallbackText?: string;
    error?: string;
}

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

const RISK_CACHE_TTL = 60 * 60 * 1000; // 60 min
const riskCache = new Map<string, { ts: number; data: CompanyRiskPayload }>();

function classifyRiskCategories(text: string): RiskCategory[] {
    const t = text.toLowerCase();
    const cats: RiskCategory[] = [];

    if (/\b(regulat|litigat|lawsuit|antitrust|compliance|tax|tariff|sanction|privacy|gdpr|intellectual property|patent|government|legal)\b/i.test(t)) {
        cats.push('Regulatory & Legal');
    }
    if (/\b(macroeconomic|inflation|interest rate|recession|currency|foreign exchange|geopolitic|china|war|pandemic|economic|demand)\b/i.test(t)) {
        cats.push('Market & Macro');
    }
    if (/\b(cyber|security|data breach|artificial intelligence|\bai\b|software|cloud|outage|technology|algorithm|privacy|hack)\b/i.test(t)) {
        cats.push('Tech, AI & Cyber');
    }
    if (/\b(supply chain|supplier|manufactur|shortage|inventory|logistics|foundry|third-party|vendor|labor|employee|talent|climate)\b/i.test(t)) {
        cats.push('Operations & Supply');
    }
    if (/\b(debt|credit|liquidity|capital|indebtedness|impairment|cash flow|dividend|stock price|volatil|dilution|margin|accounting)\b/i.test(t)) {
        cats.push('Financial & Debt');
    }
    if (/\b(competit|market share|pricing|brand|reputation|customer|acquisit|merger|growth|innovation|new product)\b/i.test(t)) {
        cats.push('Competition & Strategy');
    }

    return cats.length > 0 ? cats : ['Other'];
}

interface ParsedBlock {
    text: string;
    isBold: boolean;
    isHeadingTag: boolean;
}

function extractBlocksFromSecHtml(html: string): ParsedBlock[] {
    const $ = cheerio.load(html);

    // Usuwamy elementy ukryte, skrypty, style i nagłówki XBRL
    $('script, style, noscript, ix\\:header, ix\\:hidden, [style*="display:none"], [style*="display: none"]').remove();

    const blocks: ParsedBlock[] = [];
    const seenConsecutive = { last: '' };

    // Iterujemy po płaskich blokach tekstowych (pomijamy kontenery zawierające inne bloki)
    $('p, div, h1, h2, h3, h4, h5, li').each((_i, el) => {
        const $el = $(el);
        const tag = (el as any).tagName?.toLowerCase() || '';

        // Pomijamy zewnętrzne divy, które są tylko wrapperami dla innych bloków
        if (tag === 'div' && $el.find('p, div, table, ul, ol, h1, h2, h3, h4').length > 0) {
            return;
        }
        // Pomijamy zawartość tabel (np. spisy treści i tabele finansowe)
        if ($el.closest('table').length > 0) {
            return;
        }

        const text = $el.text().replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
        if (!text || text.length < 3) return;
        if (/^\d{1,3}$/.test(text)) return; // numery stron
        if (/^table of contents$/i.test(text)) return;
        if (text === seenConsecutive.last) return;
        seenConsecutive.last = text;

        const styleAttr = ($el.attr('style') || '').toLowerCase();
        const hasBoldStyle =
            /font-weight\s*:\s*(bold|[6-9]00)/i.test(styleAttr) ||
            /font-style\s*:\s*italic/i.test(styleAttr);

        // Sprawdzamy czy niemal cały tekst bloku znajduje się wewnątrz <b>/<strong>/<i>/<em> lub bold span
        let boldChars = 0;
        $el.find('b, strong, i, em, span').each((_j, child) => {
            const cTag = (child as any).tagName?.toLowerCase() || '';
            const cStyle = ($(child).attr('style') || '').toLowerCase();
            if (
                cTag === 'b' ||
                cTag === 'strong' ||
                cTag === 'i' ||
                cTag === 'em' ||
                /font-weight\s*:\s*(bold|[6-9]00)/i.test(cStyle) ||
                /font-style\s*:\s*italic/i.test(cStyle)
            ) {
                boldChars += $(child).text().trim().length;
            }
        });

        const isBold = hasBoldStyle || (boldChars >= text.length * 0.75);
        const isHeadingTag = /^h[1-5]$/.test(tag);

        blocks.push({ text, isBold, isHeadingTag });
    });

    return blocks;
}

function sliceRiskFactorBlocks(blocks: ParsedBlock[], form: string): ParsedBlock[] {
    const is20F = /^20-F/i.test(form);

    const startRe = is20F
        ? /^(item\s+3[\.\:\s–—-]*.*risk\s+factors|d\.\s*risk\s+factors|risk\s+factors)$/i
        : /^item\s+1a[\.\:\s–—-]*(risk\s+factors)?/i;

    const endRe = is20F
        ? /^item\s+4[\.\:\s–—-]/i
        : /^item\s+(1b|1c|2|3|4|5|6)[\.\:\s–—-]/i;

    const startIndices: number[] = [];
    for (let i = 0; i < blocks.length; i++) {
        const t = blocks[i].text;
        if (t.length <= 160 && startRe.test(t)) {
            startIndices.push(i);
        }
    }

    // Wybieramy ten zakres (start -> end), który zawiera najwięcej treści
    // (automatycznie odsiewa wpis ze Spisu Treści na początku pliku)
    let bestSlice: ParsedBlock[] = [];
    let bestChars = 0;

    for (const sIdx of startIndices) {
        let eIdx = blocks.length;
        for (let j = sIdx + 1; j < blocks.length; j++) {
            const t = blocks[j].text;
            if (t.length <= 160 && endRe.test(t)) {
                eIdx = j;
                break;
            }
        }

        const candidate = blocks.slice(sIdx + 1, eIdx);
        const charCount = candidate.reduce((sum, b) => sum + b.text.length, 0);

        if (charCount > bestChars) {
            bestChars = charCount;
            bestSlice = candidate;
        }
    }

    // Fallback: jeśli nie znaleziono ścisłego "Item 1A", szukamy samego nagłówka "Risk Factors"
    if (bestChars < 250) {
        for (let i = 0; i < blocks.length; i++) {
            if (/^risk\s+factors\.?$/i.test(blocks[i].text)) {
                let eIdx = Math.min(blocks.length, i + 250);
                for (let j = i + 1; j < blocks.length; j++) {
                    if (blocks[j].text.length <= 160 && endRe.test(blocks[j].text)) {
                        eIdx = j;
                        break;
                    }
                }
                const candidate = blocks.slice(i + 1, eIdx);
                const charCount = candidate.reduce((sum, b) => sum + b.text.length, 0);
                if (charCount > bestChars) {
                    bestChars = charCount;
                    bestSlice = candidate;
                }
            }
        }
    }

    return bestSlice;
}

function groupIntoRiskSections(riskBlocks: ParsedBlock[]): RiskFactorSection[] {
    const sections: RiskFactorSection[] = [];
    let currentTitle = 'Overview / Summary of Risk Factors';
    let currentParagraphs: string[] = [];

    const flush = () => {
        if (currentParagraphs.length === 0) return;
        const fullText = `${currentTitle} ${currentParagraphs.join(' ')}`;
        sections.push({
            id: `rsk_${sections.length + 1}`,
            title: currentTitle,
            paragraphs: currentParagraphs,
            categories: classifyRiskCategories(fullText)
        });
        currentParagraphs = [];
    };

    for (const blk of riskBlocks) {
        const len = blk.text.length;
        const looksLikeRiskTitle =
            (blk.isHeadingTag || blk.isBold) &&
            len >= 18 &&
            len <= 260 &&
            !/^(see\s+item|note\s+\d|part\s+[iv]+)/i.test(blk.text);

        if (looksLikeRiskTitle) {
            flush();
            currentTitle = blk.text.replace(/\s+/g, ' ').trim();
        } else if (len >= 20) {
            currentParagraphs.push(blk.text);
        }
    }

    flush();

    // Limit bezpieczeństwa dla ekstremalnie długich raportów
    return sections.slice(0, 120);
}

export function registerRiskHandlers({ resolveSecCik }: RiskHandlerDeps) {
    ipcMain.handle(
        'get-company-risks',
        async (
            _event,
            params: { ticker: string; formType?: '10-K' | '10-Q'; forceRefresh?: boolean }
        ): Promise<CompanyRiskPayload> => {
            const cleanTicker = String(params?.ticker || '').trim().toUpperCase();
            const wantedForm = params?.formType || '10-K';

            const emptyPayload = (error?: string): CompanyRiskPayload => ({
                ticker: cleanTicker,
                companyName: cleanTicker,
                cik: null,
                form: null,
                filingDate: null,
                reportDate: null,
                filingUrl: null,
                availableForms: [],
                wordCount: 0,
                sections: [],
                error
            });

            if (!cleanTicker) return emptyPayload('Brak tickera.');

            const cacheKey = `${cleanTicker}_${wantedForm}`;
            const cached = riskCache.get(cacheKey);
            if (!params?.forceRefresh && cached && Date.now() - cached.ts < RISK_CACHE_TTL) {
                return cached.data;
            }

            try {
                const cikPadded = await resolveSecCik(cleanTicker);
                if (!cikPadded) {
                    return emptyPayload(`Nie znaleziono spółki ${cleanTicker} w bazie SEC EDGAR (spółki spoza USA nie raportują 10-K).`);
                }

                const cikInt = cikPadded.replace(/^0+/, '');
                const subResp = await fetch(`https://data.sec.gov/submissions/CIK${cikPadded}.json`, {
                    headers: SEC_HEADERS
                });
                if (!subResp.ok) {
                    throw new Error(`SEC Submissions HTTP ${subResp.status}`);
                }

                const subJson: any = await subResp.json();
                const recent = subJson?.filings?.recent;
                const companyName = subJson?.name || cleanTicker;

                if (!recent || !Array.isArray(recent.form)) {
                    return emptyPayload('Brak listy raportów w SEC EDGAR.');
                }

                const findLatest = (re: RegExp) => {
                    for (let i = 0; i < recent.form.length; i++) {
                        const f = String(recent.form[i] || '').trim();
                        if (!re.test(f)) continue;
                        const accn = String(recent.accessionNumber?.[i] || '').trim();
                        const primaryDoc = String(recent.primaryDocument?.[i] || '').trim();
                        if (!accn || !primaryDoc) continue;
                        return {
                            form: f,
                            accn,
                            primaryDoc,
                            filingDate: String(recent.filingDate?.[i] || ''),
                            reportDate: String(recent.reportDate?.[i] || '')
                        };
                    }
                    return null;
                };

                const latestAnnual = findLatest(/^(10-K|20-F|40-F)$/);
                const latestQuarterly = findLatest(/^10-Q$/);

                const availableForms: ('10-K' | '10-Q')[] = [];
                if (latestAnnual) availableForms.push('10-K');
                if (latestQuarterly) availableForms.push('10-Q');

                const target =
                    wantedForm === '10-Q'
                        ? (latestQuarterly || latestAnnual)
                        : (latestAnnual || latestQuarterly);

                if (!target) {
                    return emptyPayload(`Nie znaleziono raportu 10-K / 20-F / 10-Q dla ${cleanTicker}.`);
                }

                const accnNoDashes = target.accn.replace(/-/g, '');
                const filingUrl = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}/${target.primaryDoc}`;

                const docResp = await fetch(filingUrl, { headers: SEC_HEADERS });
                if (!docResp.ok) {
                    throw new Error(`Nie udało się pobrać pliku SEC (${docResp.status}).`);
                }

                const html = await docResp.text();
                const blocks = extractBlocksFromSecHtml(html);
                const riskBlocks = sliceRiskFactorBlocks(blocks, target.form);
                const sections = groupIntoRiskSections(riskBlocks);

                const totalText = sections
                    .map(s => `${s.title} ${s.paragraphs.join(' ')}`)
                    .join(' ');
                const wordCount = totalText.trim() ? totalText.trim().split(/\s+/).length : 0;

                const payload: CompanyRiskPayload = {
                    ticker: cleanTicker,
                    companyName,
                    cik: cikPadded,
                    form: target.form,
                    filingDate: target.filingDate,
                    reportDate: target.reportDate,
                    filingUrl,
                    availableForms,
                    wordCount,
                    sections,
                    rawFallbackText: sections.length === 0
                        ? riskBlocks.map(b => b.text).join('\n\n').slice(0, 25000)
                        : undefined,
                    error: sections.length === 0 && riskBlocks.length === 0
                        ? `Nie udało się automatycznie wyodrębnić sekcji Item 1A z raportu ${target.form}. Możesz otworzyć pełny raport w SEC EDGAR.`
                        : undefined
                };

                riskCache.set(cacheKey, { ts: Date.now(), data: payload });
                return payload;
            } catch (err: any) {
                console.error(`[RSKC] Błąd pobierania Risk Factors dla ${cleanTicker}:`, err);
                return emptyPayload(err?.message || 'Błąd pobierania danych o ryzykach z SEC EDGAR.');
            }
        }
    );
}
