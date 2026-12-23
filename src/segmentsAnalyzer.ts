import { BrowserWindow, ipcMain } from 'electron';
import * as cheerio from 'cheerio';

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

const SCRAPE_HEADERS = {
    'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
};

export type SegmentsSourceMode = 'auto' | 'sec_xbrl' | 'stockie' | 'sec_html';
export type SegmentsResolvedSource = 'sec_xbrl' | 'stockie' | 'sec_html' | 'none';
export type SegmentKind = 'business' | 'geography' | 'disaggregation';

export interface SegmentRow {
    label: string;
    isTotal: boolean;
    values: Record<string, number | null>;
}

export interface SegmentTableGroup {
    id: string;
    title: string;
    kind: SegmentKind;
    unitLabel: string;
    periods: string[];
    rows: SegmentRow[];
    filingUrl: string;
}

export interface SegmentsPayload {
    ticker: string;
    period: 'annual' | 'quarterly';
    companyName: string;
    source: SegmentsResolvedSource;
    sourceUrl: string | null;
    groups: SegmentTableGroup[];
    warnings?: string[];
    error?: string;
}

const SEGMENTS_CACHE_TTL = 30 * 60 * 1000;
const segmentsCache = new Map<string, { ts: number; data: SegmentsPayload }>();

// ==========================================
// --- WSPÓLNE HELPERY ---
// ==========================================

async function fetchText(
    url: string,
    headers: Record<string, string>,
    timeoutMs = 9000
): Promise<{ ok: boolean; status: number; url: string; text: string } | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const resp = await fetch(url, { headers, redirect: 'follow', signal: ctrl.signal });
        const text = await resp.text();
        return { ok: resp.ok, status: resp.status, url: resp.url || url, text };
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

async function fetchSecText(url: string, timeoutMs = 9000): Promise<string | null> {
    const res = await fetchText(url, SEC_HEADERS, timeoutMs);
    return res?.ok ? res.text : null;
}

function slugifyCompany(name: string): string {
    return (name || '')
        .toLowerCase()
        .replace(/\b(inc|incorporated|corp|corporation|company|co|ltd|plc|holdings?|group)\b\.?/gi, '')
        .replace(/&/g, ' and ')
        .replace(/[^a-z0-9\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-');
}

function detectScaleMultiplier(text: string): { mult: number; unitLabel: string } {
    const t = text.toLowerCase();
    if (/\bin billions\b|\$ in billions/.test(t)) return { mult: 1e9, unitLabel: 'USD (B)' };
    if (/\bin millions\b|\$ in millions/.test(t)) return { mult: 1e6, unitLabel: 'USD (M)' };
    if (/\bin thousands\b|\$ in thousands/.test(t)) return { mult: 1e3, unitLabel: 'USD (K)' };
    return { mult: 1, unitLabel: 'USD' };
}

function monthToQuarter(mon3: string): string {
    const m = mon3.slice(0, 3).toLowerCase();
    if (['jan', 'feb', 'mar'].includes(m)) return 'Q1';
    if (['apr', 'may', 'jun'].includes(m)) return 'Q2';
    if (['jul', 'aug', 'sep'].includes(m)) return 'Q3';
    return 'Q4';
}

function normalizeReportPeriod(raw: string, mode: 'annual' | 'quarterly', headerContext = ''): string | null {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return null;

    // Format: "Q3 2025", "Q3 '25"
    let m = s.match(/^Q([1-4])\s*'?(\d{2,4})$/i);
    if (m) {
        if (mode === 'annual') return null;
        const y = m[2].length === 2 ? `20${m[2]}` : m[2];
        return `${y} Q${m[1]}`;
    }

    // Format: "2025 Q3"
    m = s.match(/^((?:19|20)\d{2})\s*Q([1-4])$/i);
    if (m) {
        if (mode === 'annual') return null;
        return `${m[1]} Q${m[2]}`;
    }

    // Format: "September 30, 2025" / "Dec. 31, 2024"
    m = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+((?:19|20)\d{2})/i);
    if (m) {
        const year = m[2];
        if (mode === 'annual') return year;
        return `${year} ${monthToQuarter(m[1])}`;
    }

    // Format: "FY 2024", "FY24", "2024"
    m = s.match(/^(?:FY\s*'?)?((?:19|20)\d{2}|\d{2})$/i);
    if (m) {
        const year = m[1].length === 2 ? `20${m[1]}` : m[1];
        if (mode === 'annual') return year;
        if (/three months/i.test(headerContext)) {
            const qm = headerContext.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i);
            if (qm) return `${year} ${monthToQuarter(qm[1])}`;
        }
        return null;
    }

    const mYear = s.match(/\b((?:19|20)\d{2})\b/);
    if (mYear && mode === 'annual') return mYear[1];

    return null;
}

function parseNumberCell(raw: string): number | null {
    const s = String(raw || '').replace(/\u00A0/g, ' ').trim();
    if (!s || /^[-—–$%\s]+$/.test(s)) return null;
    if (s.includes('%')) return null;

    const isNeg = /^\(.*\)$/.test(s) || s.startsWith('-');
    const clean = s.replace(/[()$€£¥,\s]/g, '');
    if (!/^-?\d+(?:\.\d+)?$/.test(clean)) return null;
    const val = parseFloat(clean);
    if (!Number.isFinite(val)) return null;
    return isNeg ? -Math.abs(val) : val;
}

function parseScaledUsdCell(raw: string, fallbackMult = 1): number | null {
    const s = String(raw || '').replace(/\u00A0/g, ' ').trim();
    if (!s || /^(-|—|–|n\/a|na|null)$/i.test(s) || s.includes('%')) return null;

    const isNeg = /^\(.*\)$/.test(s) || s.startsWith('-');
    const cleaned = s.replace(/[()$€£¥,\s]/g, '');
    const m = cleaned.match(/^(-?\d+(?:\.\d+)?)(trillion|billion|million|thousand|tn|bn|mm|t|b|m|k)?$/i);
    if (!m) return null;

    const num = parseFloat(m[1]);
    if (!Number.isFinite(num)) return null;

    const suf = (m[2] || '').toLowerCase();
    let mult = fallbackMult;
    if (suf === 't' || suf === 'tn' || suf === 'trillion') mult = 1e12;
    else if (suf === 'b' || suf === 'bn' || suf === 'billion') mult = 1e9;
    else if (suf === 'm' || suf === 'mm' || suf === 'million') mult = 1e6;
    else if (suf === 'k' || suf === 'thousand') mult = 1e3;

    const scaled = num * mult;
    return isNeg ? -Math.abs(scaled) : scaled;
}

function mergeSegmentGroups(groups: SegmentTableGroup[]): SegmentTableGroup[] {
    const byKind = new Map<string, SegmentTableGroup>();

    for (const g of groups) {
        const key = g.kind;
        const existing = byKind.get(key);
        if (!existing) {
            byKind.set(key, {
                ...g,
                periods: [...g.periods],
                rows: g.rows.map(r => ({ ...r, values: { ...r.values } }))
            });
            continue;
        }

        const periodSet = new Set([...existing.periods, ...g.periods]);
        existing.periods = Array.from(periodSet).sort((a, b) => a.localeCompare(b));

        for (const row of g.rows) {
            const match = existing.rows.find(r => r.label.toLowerCase() === row.label.toLowerCase());
            if (match) {
                for (const [p, v] of Object.entries(row.values)) {
                    if (match.values[p] == null && v != null) match.values[p] = v;
                }
            } else {
                existing.rows.push({ ...row, values: { ...row.values } });
            }
        }
    }

    const result = Array.from(byKind.values());
    for (const grp of result) {
        grp.periods.sort((a, b) => a.localeCompare(b));
        const latestP = grp.periods[grp.periods.length - 1];
        grp.rows.sort((a, b) => {
            if (a.isTotal && !b.isTotal) return 1;
            if (!a.isTotal && b.isTotal) return -1;
            return Math.abs(b.values[latestP] ?? 0) - Math.abs(a.values[latestP] ?? 0);
        });
    }

    return result;
}

// ==========================================
// --- 1. ŹRÓDŁO PRIMARY: SEC XBRL (R*.htm) ---
// ==========================================

function classifySegmentReport(shortName: string, longName: string): { score: number; kind: SegmentKind } {
    const txt = `${shortName} ${longName}`.toLowerCase();

    if (/\b(tax|lease|debt|borrowing|stock[- ]based|compensation|pension|goodwill|intangible|fair value|derivative|hedg|earnings per share|commitments|contingencies|equity|cash flow|balance sheet|inventory|property|receivable|payable|warranty)\b/i.test(txt)) {
        return { score: 0, kind: 'business' };
    }

    const isDetailsOrTables = /\b(details|tables?)\b/i.test(txt);
    const hasRev = /\b(revenue|net sales|sales|disaggregat|operating income|segment)\b/i.test(txt);
    if (!hasRev) return { score: 0, kind: 'business' };

    let score = isDetailsOrTables ? 10 : 3;
    let kind: SegmentKind = 'business';

    if (/\b(geograph|region|country|countries|international|domestic)\b/i.test(txt)) {
        kind = 'geography';
        score += 12;
    } else if (/\b(disaggregat|product|service|category|end market|channel|revenue by)\b/i.test(txt)) {
        kind = 'disaggregation';
        score += 14;
    } else if (/\b(segment|reportable segment|operating segment|business segment)\b/i.test(txt)) {
        kind = 'business';
        score += 15;
    } else {
        return { score: 0, kind: 'business' };
    }

    if (/\b(revenue|net sales|sales)\b/i.test(txt)) score += 6;
    if (/\b(narrative|policy|policies|accounting)\b/i.test(txt)) score -= 10;

    return { score, kind };
}

function parseSecReportHtml(
    html: string,
    mode: 'annual' | 'quarterly'
): { periods: string[]; unitLabel: string; rows: SegmentRow[] } | null {
    const $ = cheerio.load(html);
    const $table = $('table.report').first();
    if (!$table.length) return null;

    const headerRows = $table.find('tr').toArray().slice(0, 4);
    const headerText = headerRows.map(tr => $(tr).text()).join(' ');
    const { mult, unitLabel } = detectScaleMultiplier(headerText);

    let periodHeaders: { idx: number; period: string }[] = [];
    for (const tr of headerRows) {
        const ths = $(tr).find('th').toArray();
        if (ths.length < 2) continue;

        const found: { idx: number; period: string }[] = [];
        let colCursor = 0;
        for (const th of ths) {
            const colspan = parseInt($(th).attr('colspan') || '1', 10) || 1;
            const txt = $(th).text().replace(/\s+/g, ' ').trim();
            const per = normalizeReportPeriod(txt, mode, headerText);
            if (per && colCursor > 0) {
                if (!found.some(f => f.period === per)) {
                    found.push({ idx: colCursor - 1, period: per });
                }
            }
            colCursor += colspan;
        }
        if (found.length >= 1) {
            periodHeaders = found;
            break;
        }
    }

    if (periodHeaders.length === 0) return null;

    const rows: SegmentRow[] = [];
    const seenLabels = new Set<string>();
    let currentPrefix = '';

    $table.find('tr').each((_i, tr) => {
        const $tr = $(tr);
        if ($tr.find('th').length > 0) return;

        const labelTd = $tr.find('td.pl, td.plcustom').first();
        if (!labelTd.length) return;

        const rawLabel = labelTd.text().replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim();
        if (!rawLabel || rawLabel.length < 2) return;

        const valueTds = $tr.find('td.nump, td.num, td.text').toArray();
        const nums = valueTds.map(td => parseNumberCell($(td).text()));
        const hasAnyNum = nums.some(n => n !== null);

        if (!hasAnyNum) {
            if (rawLabel.length <= 70 && !/abstract|table|line items|axis/i.test(rawLabel)) {
                currentPrefix = rawLabel.replace(/\[.*\]/g, '').trim();
            }
            return;
        }

        if (/\b(depreciation|amortization|capex|capital expenditure|assets|identifiable assets|property|goodwill|margin|percent|%)\b/i.test(rawLabel)) {
            return;
        }

        let cleanLabel = rawLabel.replace(/\[.*\]/g, '').trim();
        if (/^(revenues?|net sales|sales|external revenues?|net revenues?)$/i.test(cleanLabel) && currentPrefix) {
            cleanLabel = currentPrefix;
        }

        const key = cleanLabel.toLowerCase();
        if (seenLabels.has(key)) return;
        seenLabels.add(key);

        const isTotal = /\btotal\b|\bconsolidated\b/i.test(cleanLabel);
        const values: Record<string, number | null> = {};

        for (const ph of periodHeaders) {
            const val = nums[ph.idx] ?? null;
            values[ph.period] = val !== null ? val * mult : null;
        }

        if (Object.values(values).some(v => v !== null)) {
            rows.push({ label: cleanLabel, isTotal, values });
        }
    });

    if (rows.length < 2) return null;

    return {
        periods: periodHeaders.map(p => p.period),
        unitLabel,
        rows
    };
}

async function fetchSecXbrlSegments(
    tk: string,
    period: 'annual' | 'quarterly',
    resolveSecCik: (tk: string) => Promise<string | null>
): Promise<{ companyName: string; sourceUrl: string | null; groups: SegmentTableGroup[]; warning?: string }> {
    const cikPadded = await resolveSecCik(tk);
    if (!cikPadded) {
        return { companyName: tk, sourceUrl: null, groups: [], warning: `Brak CIK w SEC EDGAR dla ${tk}.` };
    }

    const cikInt = cikPadded.replace(/^0+/, '');
    const subText = await fetchSecText(`https://data.sec.gov/submissions/CIK${cikPadded}.json`);
    if (!subText) {
        return { companyName: tk, sourceUrl: null, groups: [], warning: 'Błąd połączenia z SEC EDGAR.' };
    }

    const subJson: any = JSON.parse(subText);
    const companyName = subJson?.name || tk;
    const recent = subJson?.filings?.recent;
    if (!recent || !Array.isArray(recent.form)) {
        return { companyName, sourceUrl: null, groups: [], warning: 'Brak raportów w SEC EDGAR.' };
    }

    const formRe = period === 'annual' ? /^(10-K|20-F)$/ : /^(10-Q)$/;
    const maxFilings = period === 'annual' ? 2 : 4;
    const targetAccns: string[] = [];

    for (let i = 0; i < recent.form.length && targetAccns.length < maxFilings; i++) {
        if (formRe.test(String(recent.form[i] || '').toUpperCase())) {
            const accn = String(recent.accessionNumber?.[i] || '').trim();
            if (accn) targetAccns.push(accn);
        }
    }

    const rawGroups: SegmentTableGroup[] = [];

    for (const accn of targetAccns) {
        const accnNoDashes = accn.replace(/-/g, '');
        const baseUrl = `https://www.sec.gov/Archives/edgar/data/${cikInt}/${accnNoDashes}`;
        const summaryXml = await fetchSecText(`${baseUrl}/FilingSummary.xml`);
        if (!summaryXml) continue;

        const $xml = cheerio.load(summaryXml, { xmlMode: true });
        const candidates: { shortName: string; htmlFile: string; score: number; kind: SegmentKind }[] = [];

        $xml('Report').each((_i, el) => {
            const $el = $xml(el);
            const shortName = $el.find('ShortName').first().text().trim();
            const longName = $el.find('LongName').first().text().trim();
            const htmlFile = $el.find('HtmlFileName').first().text().trim();
            if (!htmlFile || !htmlFile.toLowerCase().endsWith('.htm')) return;

            const { score, kind } = classifySegmentReport(shortName, longName);
            if (score >= 15) {
                candidates.push({ shortName, htmlFile, score, kind });
            }
        });

        const pickedByKind = new Map<string, (typeof candidates)[number]>();
        candidates.sort((a, b) => b.score - a.score);
        for (const c of candidates) {
            if (!pickedByKind.has(c.kind)) pickedByKind.set(c.kind, c);
        }

        const pickedList = Array.from(pickedByKind.values());
        const parsedList = await Promise.all(
            pickedList.map(async c => {
                const rUrl = `${baseUrl}/${c.htmlFile}`;
                const rHtml = await fetchSecText(rUrl);
                if (!rHtml) return null;
                const parsed = parseSecReportHtml(rHtml, period);
                if (!parsed) return null;
                return {
                    id: `sec_xbrl_${c.kind}_${c.htmlFile}`,
                    title: c.shortName,
                    kind: c.kind,
                    unitLabel: parsed.unitLabel,
                    periods: parsed.periods,
                    rows: parsed.rows,
                    filingUrl: rUrl
                } as SegmentTableGroup;
            })
        );

        for (const g of parsedList) {
            if (g) rawGroups.push(g);
        }
    }

    const merged = mergeSegmentGroups(rawGroups);
    return {
        companyName,
        sourceUrl: merged[0]?.filingUrl || `https://www.sec.gov/edgar/browse/?CIK=${cikPadded}`,
        groups: merged
    };
}

// ==========================================
// --- 2. ŹRÓDŁO ALTERNATYWNE: STOCKIE.IO ---
// ==========================================

const GEO_NAME_RE =
    /\b(geograph|region|americas|north america|latin america|latam|europe|emea|asia|apac|china|greater china|japan|united states|u\.s\.|international|domestic|rest of world|ucan|canada|uk|germany|india)\b/i;

const NON_SEGMENT_RE =
    /\b(margin|growth|yoy|qoq|eps|earnings per share|p\/e|ratio|ebitda|ebit\b|net income|gross profit|operating income|operating expense|cost of|cogs|cash flow|free cash flow|capex|capital expenditure|assets|liabilities|debt|equity|shares|dividend|arpu|arppu|subscribers?|members?|users?|mau|dau|vehicles?|deliveries|stores?|headcount|employees?|deferred revenue|backlog|rpo|bookings|per share|percent|%)\b/i;

function findStockieCardHeading($: cheerio.CheerioAPI, $table: cheerio.Cheerio<any>): string {
    const direct = $table.prevAll('h1, h2, h3, h4, caption').first().text().replace(/\s+/g, ' ').trim();
    if (direct && direct.length <= 120) return direct;

    let curr = $table.parent();
    for (let d = 0; d < 5 && curr.length; d++) {
        const h = curr.find('h2, h3, h4').first();
        if (h.length) {
            const txt = h.text().replace(/\s+/g, ' ').trim();
            if (txt && txt.length <= 120 && !/^kpi charts$/i.test(txt)) return txt;
        }
        curr = curr.parent();
    }
    return '';
}

function parseStockieSegmentsFromHtml(
    html: string,
    mode: 'annual' | 'quarterly',
    sourceUrl: string
): SegmentTableGroup[] {
    const $ = cheerio.load(html);
    $('nav, header, footer, script, style, noscript').remove();

    const groups: SegmentTableGroup[] = [];
    const singleBusinessRows: SegmentRow[] = [];
    const singleGeoRows: SegmentRow[] = [];
    const singleBusinessPeriods = new Set<string>();
    const singleGeoPeriods = new Set<string>();

    $('table').each((ti, tableEl) => {
        const $table = $(tableEl);
        const rows = $table.find('tr').toArray();
        if (rows.length < 2) return;

        const heading = findStockieCardHeading($, $table);
        const headerCells = $(rows[0])
            .find('th, td')
            .map((_i, el) => $(el).text().replace(/\s+/g, ' ').trim())
            .get();

        if (headerCells.length < 2) return;

        const periodCols: { idx: number; period: string }[] = [];
        for (let c = 1; c < headerCells.length; c++) {
            const per = normalizeReportPeriod(headerCells[c], mode);
            if (per && !periodCols.some(p => p.period === per)) {
                periodCols.push({ idx: c, period: per });
            }
        }
        if (periodCols.length < 2) return;

        const extractedRows: SegmentRow[] = [];
        const seenRow = new Set<string>();

        for (let r = 1; r < rows.length; r++) {
            const cells = $(rows[r])
                .find('th, td')
                .map((_i, el) => $(el).text().replace(/\s+/g, ' ').trim())
                .get();

            const rawLabel = (cells[0] || '').trim();
            const isGeneric = !rawLabel || /^(value|metric|amount|count)$/i.test(rawLabel);
            let label = isGeneric ? heading : rawLabel;
            if (!label || label.length < 2 || label.length > 110) continue;
            if (NON_SEGMENT_RE.test(label)) continue;

            const values: Record<string, number | null> = {};
            let validCount = 0;
            for (const pc of periodCols) {
                const v = parseScaledUsdCell(cells[pc.idx] || '', 1);
                values[pc.period] = v;
                if (v !== null) validCount++;
            }
            if (validCount < 2) continue;

            const k = label.toLowerCase();
            if (seenRow.has(k)) continue;
            seenRow.add(k);

            extractedRows.push({
                label,
                isTotal: /\btotal\b|\bconsolidated\b/i.test(label),
                values
            });
        }

        if (extractedRows.length === 0) return;

        // Przypadek A: Tabela wielowierszowa (np. "Revenue by Segment" / "Revenue by Geography")
        const headingLooksLikeSeg = /\b(segment|geograph|region|product|service|disaggregat|revenue by|sales by|breakdown)\b/i.test(heading);
        if (extractedRows.length >= 2 && (headingLooksLikeSeg || extractedRows.some(r => GEO_NAME_RE.test(r.label)))) {
            const kind: SegmentKind = GEO_NAME_RE.test(heading) || extractedRows.filter(r => GEO_NAME_RE.test(r.label)).length >= 2
                ? 'geography'
                : /\b(product|service|disaggregat|category)\b/i.test(heading)
                ? 'disaggregation'
                : 'business';

            groups.push({
                id: `stockie_${kind}_${ti}`,
                title: heading || (kind === 'geography' ? 'Geography (Stockie.io)' : 'Business Segments (Stockie.io)'),
                kind,
                unitLabel: 'USD (M)',
                periods: periodCols.map(p => p.period),
                rows: extractedRows,
                filingUrl: sourceUrl
            });
            return;
        }

        // Przypadek B: Pojedyncza karta przychodowa (np. "Services Revenue", "Greater China Revenue")
        if (extractedRows.length === 1) {
            const row = extractedRows[0];
            const isRevCard = /\b(revenue|sales)\b/i.test(row.label) && !/^(total\s+)?(revenue|net sales|sales)$/i.test(row.label);
            if (!isRevCard) return;

            const cleanLbl = row.label.replace(/\b(revenues?|net sales|sales)\b/gi, '').replace(/\s+/g, ' ').trim() || row.label;
            const normRow: SegmentRow = { label: cleanLbl, isTotal: false, values: row.values };

            if (GEO_NAME_RE.test(cleanLbl)) {
                if (!singleGeoRows.some(r => r.label.toLowerCase() === cleanLbl.toLowerCase())) {
                    singleGeoRows.push(normRow);
                    periodCols.forEach(p => singleGeoPeriods.add(p.period));
                }
            } else {
                if (!singleBusinessRows.some(r => r.label.toLowerCase() === cleanLbl.toLowerCase())) {
                    singleBusinessRows.push(normRow);
                    periodCols.forEach(p => singleBusinessPeriods.add(p.period));
                }
            }
        }
    });

    if (singleBusinessRows.length >= 2) {
        groups.push({
            id: 'stockie_business_cards',
            title: 'Revenue Segments (Stockie.io)',
            kind: 'business',
            unitLabel: 'USD (M)',
            periods: Array.from(singleBusinessPeriods).sort((a, b) => a.localeCompare(b)),
            rows: singleBusinessRows,
            filingUrl: sourceUrl
        });
    }

    if (singleGeoRows.length >= 2) {
        groups.push({
            id: 'stockie_geo_cards',
            title: 'Geography (Stockie.io)',
            kind: 'geography',
            unitLabel: 'USD (M)',
            periods: Array.from(singleGeoPeriods).sort((a, b) => a.localeCompare(b)),
            rows: singleGeoRows,
            filingUrl: sourceUrl
        });
    }

    return mergeSegmentGroups(groups);
}

async function scrapeStockieSegmentsViaWindow(
    candidateUrl: string,
    ticker: string,
    period: 'annual' | 'quarterly'
): Promise<{ url: string; html: string } | null> {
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
            if (['image', 'media', 'font'].includes(details.resourceType)) return callback({ cancel: true });
            callback({ cancel: false });
        });

        await Promise.race([
            hiddenWin.loadURL(candidateUrl, { userAgent: SCRAPE_HEADERS['User-Agent'] }).catch(() => {}),
            new Promise<void>(r => setTimeout(r, 8500))
        ]);

        const html: string = await hiddenWin.webContents
            .executeJavaScript(`
                (async () => {
                    const sleep = (ms) => new Promise(r => setTimeout(r, ms));
                    await sleep(1200);

                    // Przełącz okres na Annual / Quarterly jeśli taki przycisk istnieje
                    const targetPeriodRe = ${period === 'annual' ? '/^annual$/i' : '/^quarterly$/i'};
                    const pBtn = Array.from(document.querySelectorAll('button, [role="tab"]'))
                        .find(b => targetPeriodRe.test((b.textContent || '').trim()));
                    if (pBtn) { pBtn.click(); await sleep(700); }

                    for (let i = 0; i < 6; i++) {
                        window.scrollBy(0, 1400);
                        await sleep(300);
                    }
                    window.scrollTo(0, 0);
                    await sleep(300);

                    const dataBtns = Array.from(document.querySelectorAll('button'))
                        .filter(b => /^data$/i.test((b.textContent || '').trim()));
                    for (const btn of dataBtns.slice(0, 35)) {
                        btn.click();
                        await sleep(70);
                    }
                    if (dataBtns.length > 0) await sleep(800);

                    return document.documentElement.outerHTML;
                })();
            `)
            .catch(() => '');

        return html ? { url: hiddenWin.webContents.getURL() || candidateUrl, html } : null;
    } catch (err) {
        console.warn(`[Segments Stockie] hiddenWin failed for ${ticker}:`, err);
        return null;
    } finally {
        if (hiddenWin && !hiddenWin.isDestroyed()) hiddenWin.destroy();
    }
}

async function fetchStockieSegments(
    tk: string,
    companyName: string,
    period: 'annual' | 'quarterly'
): Promise<{ sourceUrl: string | null; groups: SegmentTableGroup[] }> {
    const slug = slugifyCompany(companyName);
    const urls = [
        ...(slug ? [`https://stockie.io/company/${slug}/${tk}`] : []),
        `https://stockie.io/company/${tk}`
    ];

    for (const url of urls) {
        const res = await fetchText(url, SCRAPE_HEADERS, 6500);
        if (res?.ok && res.text) {
            const parsed = parseStockieSegmentsFromHtml(res.text, period, res.url);
            if (parsed.length > 0) return { sourceUrl: res.url, groups: parsed };
        }
    }

    const winRes = await scrapeStockieSegmentsViaWindow(urls[0], tk, period);
    if (winRes?.html) {
        const parsed = parseStockieSegmentsFromHtml(winRes.html, period, winRes.url);
        return { sourceUrl: winRes.url, groups: parsed };
    }

    return { sourceUrl: urls[0], groups: [] };
}

// ==========================================
// --- 3. FALLBACK: SEC HTML (10-K/20-F/8-K) ---
// ==========================================

function cleanSecHtmlRow($: cheerio.CheerioAPI, tr: any): string[] {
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

function parseFullSecHtmlSegments(
    html: string,
    mode: 'annual' | 'quarterly',
    filingUrl: string
): SegmentTableGroup[] {
    const $ = cheerio.load(html);
    $('script, style, noscript').remove();

    const groups: SegmentTableGroup[] = [];

    $('table').each((ti, tableEl) => {
        const $table = $(tableEl);
        const rows = $table.find('tr').toArray();
        if (rows.length < 3 || rows.length > 80) return;

        const txt = $table.text();
        if (!/\b(segment|geograph|disaggregat|americas|emea|apac|europe|united states|revenue by|net sales by)\b/i.test(txt)) {
            return;
        }
        if (/\b(lease|pension|deferred tax|stock option|warrant|goodwill|fair value|long-term debt)\b/i.test(txt.slice(0, 400))) {
            return;
        }

        const { mult, unitLabel } = detectScaleMultiplier(txt.slice(0, 600));

        let headerContext = '';
        let periodRowIdx = -1;
        let periodCols: { idx: number; period: string }[] = [];

        for (let r = 0; r < Math.min(4, rows.length); r++) {
            const cells = cleanSecHtmlRow($, rows[r]);
            const found: { idx: number; period: string }[] = [];
            for (let c = 0; c < cells.length; c++) {
                const per = normalizeReportPeriod(cells[c], mode, headerContext);
                if (per && !found.some(f => f.period === per)) {
                    found.push({ idx: found.length, period: per });
                }
            }
            if (found.length >= 2) {
                periodRowIdx = r;
                periodCols = found;
                break;
            }
            headerContext += ' ' + cells.join(' ');
        }

        if (periodRowIdx === -1 || periodCols.length < 2) return;
        if (mode === 'quarterly' && /(six|nine)\s+months|year\s+to\s+date/i.test(headerContext) && !/three months/i.test(headerContext)) {
            return;
        }

        const parsedRows: SegmentRow[] = [];
        const seen = new Set<string>();

        for (let r = periodRowIdx + 1; r < rows.length; r++) {
            const cells = cleanSecHtmlRow($, rows[r]);
            if (cells.length < 3) continue;

            const label = cells[0].replace(/\(\d+\)|\[\d+\]/g, '').trim();
            if (!label || label.length < 2 || label.length > 90) continue;
            if (NON_SEGMENT_RE.test(label)) continue;

            const valCells = cells.slice(1).filter(c => !c.includes('%'));
            if (valCells.length < periodCols.length) continue;

            const values: Record<string, number | null> = {};
            let validCnt = 0;
            for (const pc of periodCols) {
                const n = parseNumberCell(valCells[pc.idx] || '');
                values[pc.period] = n !== null ? n * mult : null;
                if (n !== null) validCnt++;
            }
            if (validCnt < 2) continue;

            const k = label.toLowerCase();
            if (seen.has(k)) continue;
            seen.add(k);

            parsedRows.push({
                label,
                isTotal: /\btotal\b|\bconsolidated\b/i.test(label),
                values
            });
        }

        const nonTotal = parsedRows.filter(r => !r.isTotal);
        if (nonTotal.length < 2) return;

        const isGeo = nonTotal.filter(r => GEO_NAME_RE.test(r.label)).length >= 2;
        const kind: SegmentKind = isGeo ? 'geography' : 'business';

        groups.push({
            id: `sec_html_${kind}_${ti}`,
            title: isGeo ? 'Geography (SEC Filing HTML)' : 'Business Segments (SEC Filing HTML)',
            kind,
            unitLabel,
            periods: periodCols.map(p => p.period),
            rows: parsedRows,
            filingUrl
        });
    });

    return mergeSegmentGroups(groups);
}

async function fetchSecHtmlFallbackSegments(
    tk: string,
    period: 'annual' | 'quarterly',
    resolveSecCik: (tk: string) => Promise<string | null>
): Promise<{ companyName: string; sourceUrl: string | null; groups: SegmentTableGroup[] }> {
    const cikPadded = await resolveSecCik(tk);
    if (!cikPadded) return { companyName: tk, sourceUrl: null, groups: [] };

    const cikInt = cikPadded.replace(/^0+/, '');
    const subText = await fetchSecText(`https://data.sec.gov/submissions/CIK${cikPadded}.json`);
    if (!subText) return { companyName: tk, sourceUrl: null, groups: [] };

    const subJson: any = JSON.parse(subText);
    const companyName = subJson?.name || tk;
    const recent = subJson?.filings?.recent;
    if (!recent || !Array.isArray(recent.form)) return { companyName, sourceUrl: null, groups: [] };

    const targetRe = period === 'annual' ? /^(10-K|20-F)$/ : /^(10-Q)$/;
    const maxDocs = period === 'annual' ? 2 : 3;
    const docUrls: string[] = [];

    for (let i = 0; i < recent.form.length && docUrls.length < maxDocs; i++) {
        if (targetRe.test(String(recent.form[i] || '').toUpperCase())) {
            const accn = String(recent.accessionNumber?.[i] || '').replace(/-/g, '');
            const primaryDoc = String(recent.primaryDocument?.[i] || '').trim();
            if (accn && primaryDoc) {
                docUrls.push(`https://www.sec.gov/Archives/edgar/data/${cikInt}/${accn}/${primaryDoc}`);
            }
        }
    }

    const allGroups: SegmentTableGroup[] = [];
    for (const url of docUrls) {
        const html = await fetchSecText(url, 12000);
        if (!html) continue;
        const parsed = parseFullSecHtmlSegments(html, period, url);
        allGroups.push(...parsed);
        if (allGroups.length >= 2 && period === 'annual') break;
    }

    const merged = mergeSegmentGroups(allGroups);
    return {
        companyName,
        sourceUrl: merged[0]?.filingUrl || docUrls[0] || null,
        groups: merged
    };
}

// ==========================================
// --- REJESTRACJA HANDLERA IPC ---
// ==========================================

export function registerSegmentsHandlers(deps: {
    resolveSecCik: (tk: string) => Promise<string | null>;
}) {
    ipcMain.handle(
        'get-segments-data',
        async (
            _event,
            params: {
                ticker: string;
                companyName?: string;
                period?: 'annual' | 'quarterly';
                preferSource?: SegmentsSourceMode;
                forceRefresh?: boolean;
            }
        ): Promise<SegmentsPayload> => {
            const tk = String(params?.ticker || '').trim().toUpperCase();
            const period: 'annual' | 'quarterly' = params?.period === 'quarterly' ? 'quarterly' : 'annual';
            const preferSource: SegmentsSourceMode = params?.preferSource || 'auto';

            if (!tk) {
                return {
                    ticker: '',
                    period,
                    companyName: '',
                    source: 'none',
                    sourceUrl: null,
                    groups: [],
                    error: 'Brak tickera.'
                };
            }

            const cacheKey = `${tk}::${period}::${preferSource}`;
            const cached = segmentsCache.get(cacheKey);
            if (!params?.forceRefresh && cached && Date.now() - cached.ts < SEGMENTS_CACHE_TTL) {
                return cached.data;
            }

            let companyName = params?.companyName?.trim() || tk;
            let resolvedSource: SegmentsResolvedSource = 'none';
            let sourceUrl: string | null = null;
            let groups: SegmentTableGroup[] = [];
            const warnings: string[] = [];

            try {
                // 1. SEC XBRL (FilingSummary.xml -> R*.htm)
                if (preferSource === 'auto' || preferSource === 'sec_xbrl') {
                    const sec = await fetchSecXbrlSegments(tk, period, deps.resolveSecCik);
                    if (sec.companyName && sec.companyName !== tk) companyName = sec.companyName;
                    if (sec.groups.length > 0) {
                        resolvedSource = 'sec_xbrl';
                        sourceUrl = sec.sourceUrl;
                        groups = sec.groups;
                    } else if (preferSource === 'sec_xbrl') {
                        warnings.push(sec.warning || `Brak tabel segmentowych XBRL (${period === 'annual' ? '10-K/20-F' : '10-Q'}) dla ${tk}.`);
                    }
                }

                // 2. Alternatywa: Stockie.io
                if (groups.length === 0 && (preferSource === 'auto' || preferSource === 'stockie')) {
                    const st = await fetchStockieSegments(tk, companyName, period);
                    if (st.groups.length > 0) {
                        resolvedSource = 'stockie';
                        sourceUrl = st.sourceUrl;
                        groups = st.groups;
                    } else if (preferSource === 'stockie') {
                        warnings.push(`Nie znaleziono segmentów na Stockie.io dla ${tk} (${period}).`);
                    }
                }

                // 3. Alternatywa: SEC HTML (pełny raport 10-K / 20-F / 10-Q)
                if (groups.length === 0 && (preferSource === 'auto' || preferSource === 'sec_html')) {
                    const sh = await fetchSecHtmlFallbackSegments(tk, period, deps.resolveSecCik);
                    if (sh.companyName && sh.companyName !== tk) companyName = sh.companyName;
                    if (sh.groups.length > 0) {
                        resolvedSource = 'sec_html';
                        sourceUrl = sh.sourceUrl;
                        groups = sh.groups;
                    } else if (preferSource === 'sec_html') {
                        warnings.push(`Nie znaleziono tabel segmentowych w pełnym HTML raportu SEC dla ${tk}.`);
                    }
                }

                const payload: SegmentsPayload = {
                    ticker: tk,
                    period,
                    companyName,
                    source: resolvedSource,
                    sourceUrl,
                    groups,
                    warnings: warnings.length > 0 ? warnings : undefined,
                    error:
                        groups.length === 0
                            ? `Nie znaleziono danych segmentowych dla ${tk} (źródło: ${preferSource.toUpperCase()}). Spróbuj przełączyć źródło lub okres (Annual / Quarterly).`
                            : undefined
                };

                if (groups.length > 0) {
                    segmentsCache.set(cacheKey, { ts: Date.now(), data: payload });
                }
                return payload;
            } catch (err: any) {
                console.error(`[Segments] Error for ${tk}:`, err);
                return {
                    ticker: tk,
                    period,
                    companyName,
                    source: 'none',
                    sourceUrl: null,
                    groups: [],
                    error: err?.message || 'Błąd pobierania segmentów.'
                };
            }
        }
    );
}
