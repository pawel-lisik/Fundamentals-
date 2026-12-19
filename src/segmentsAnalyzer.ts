import { ipcMain } from 'electron';
import * as cheerio from 'cheerio';

const SEC_HEADERS = {
    'User-Agent': 'PortfolioTrackerApp/1.0 (twoj.email@example.com)',
    'Accept-Encoding': 'gzip, deflate'
};

export interface SegmentRow {
    label: string;
    isTotal: boolean;
    values: Record<string, number | null>;
}

export interface SegmentTableGroup {
    id: string;
    title: string;
    kind: 'business' | 'geography' | 'disaggregation';
    unitLabel: string;
    periods: string[];
    rows: SegmentRow[];
    filingUrl: string;
}

export interface SegmentsPayload {
    ticker: string;
    period: 'annual' | 'quarterly';
    companyName: string;
    groups: SegmentTableGroup[];
    error?: string;
}

const SEGMENTS_CACHE_TTL = 30 * 60 * 1000;
const segmentsCache = new Map<string, { ts: number; data: SegmentsPayload }>();

async function fetchSecText(url: string, timeoutMs = 9000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const resp = await fetch(url, { headers: SEC_HEADERS, signal: ctrl.signal });
        if (!resp.ok) return null;
        return await resp.text();
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
    }
}

function classifySegmentReport(shortName: string, longName: string): { score: number; kind: 'business' | 'geography' | 'disaggregation' } {
    const txt = `${shortName} ${longName}`.toLowerCase();

    // Odrzucamy tabele niepowiązane z przychodami (podatki, leasing, dług, akcje, EPS, cash flow)
    if (/\b(tax|lease|debt|borrowing|stock[- ]based|compensation|pension|goodwill|intangible|fair value|derivative|hedg|earnings per share|commitments|contingencies|equity|cash flow|balance sheet|inventory|property|receivable|payable|warranty)\b/i.test(txt)) {
        return { score: 0, kind: 'business' };
    }

    const isDetailsOrTables = /\b(details|tables?)\b/i.test(txt);
    const hasRev = /\b(revenue|net sales|sales|disaggregat|operating income|segment)\b/i.test(txt);
    if (!hasRev) return { score: 0, kind: 'business' };

    let score = isDetailsOrTables ? 10 : 3;
    let kind: 'business' | 'geography' | 'disaggregation' = 'business';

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

function detectScaleMultiplier(text: string): { mult: number; unitLabel: string } {
    const t = text.toLowerCase();
    if (/\bin billions\b|\$ in billions/.test(t)) return { mult: 1e9, unitLabel: 'USD (B)' };
    if (/\bin millions\b|\$ in millions/.test(t)) return { mult: 1e6, unitLabel: 'USD (M)' };
    if (/\bin thousands\b|\$ in thousands/.test(t)) return { mult: 1e3, unitLabel: 'USD (K)' };
    return { mult: 1, unitLabel: 'USD' };
}

function normalizeReportPeriod(raw: string, mode: 'annual' | 'quarterly'): string | null {
    const s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return null;

    const mDate = s.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+((?:19|20)\d{2})/i);
    if (mDate) {
        const year = mDate[2];
        if (mode === 'annual') return year;
        const mon = mDate[1].slice(0, 3).toLowerCase();
        const q = ['jan', 'feb', 'mar'].includes(mon)
            ? 'Q1'
            : ['apr', 'may', 'jun'].includes(mon)
            ? 'Q2'
            : ['jul', 'aug', 'sep'].includes(mon)
            ? 'Q3'
            : 'Q4';
        return `${year} ${q}`;
    }

    const mYear = s.match(/\b((?:19|20)\d{2})\b/);
    if (mYear && mode === 'annual') return mYear[1];

    return null;
}

function parseNumberCell(raw: string): number | null {
    const s = String(raw || '').replace(/\u00A0/g, ' ').trim();
    if (!s || /^[-—–$%\s]+$/.test(s)) return null;
    if (s.includes('%')) return null; // pomijamy kolumny procentowe

    const isNeg = /^\(.*\)$/.test(s) || s.startsWith('-');
    const clean = s.replace(/[()$€£¥,\s]/g, '');
    if (!/^-?\d+(?:\.\d+)?$/.test(clean)) return null;
    const val = parseFloat(clean);
    if (!Number.isFinite(val)) return null;
    return isNeg ? -Math.abs(val) : val;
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

    // Wyciągamy kolumny okresów z wierszy nagłówkowych <th>
    let periodHeaders: { idx: number; period: string }[] = [];
    for (const tr of headerRows) {
        const ths = $(tr).find('th').toArray();
        if (ths.length < 2) continue;

        const found: { idx: number; period: string }[] = [];
        let colCursor = 0;
        for (const th of ths) {
            const colspan = parseInt($(th).attr('colspan') || '1', 10) || 1;
            const txt = $(th).text().replace(/\s+/g, ' ').trim();
            const per = normalizeReportPeriod(txt, mode);
            if (per && colCursor > 0) {
                // W trybie kwartalnym bierzemy tylko pierwsze wystąpienia (3M), pomijając 6M/9M YTD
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

        // Wiersz nagłówkowy sekcji (bez liczb) — np. nazwa segmentu nad wierszem "Revenue"
        if (!hasAnyNum) {
            if (rawLabel.length <= 70 && !/abstract|table|line items|axis/i.test(rawLabel)) {
                currentPrefix = rawLabel.replace(/\[.*\]/g, '').trim();
            }
            return;
        }

        // Odrzucamy oczywiste wiersze pozaprzychodowe wewnątrz tabeli segmentowej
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

        // Scalamy okresy z wcześniejszego raportu 10-K / 10-Q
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
        // Total na sam dół, reszta posortowana malejąco wg ostatniego okresu
        const latestP = grp.periods[grp.periods.length - 1];
        grp.rows.sort((a, b) => {
            if (a.isTotal && !b.isTotal) return 1;
            if (!a.isTotal && b.isTotal) return -1;
            return Math.abs(b.values[latestP] ?? 0) - Math.abs(a.values[latestP] ?? 0);
        });
    }

    return result;
}

export function registerSegmentsHandlers(deps: {
    resolveSecCik: (tk: string) => Promise<string | null>;
}) {
    ipcMain.handle(
        'get-segments-data',
        async (_event, params: { ticker: string; period?: 'annual' | 'quarterly'; forceRefresh?: boolean }) => {
            const tk = String(params?.ticker || '').trim().toUpperCase();
            const period: 'annual' | 'quarterly' = params?.period === 'quarterly' ? 'quarterly' : 'annual';
            if (!tk) return { ticker: '', period, companyName: '', groups: [], error: 'Brak tickera.' };

            const cacheKey = `${tk}::${period}`;
            const cached = segmentsCache.get(cacheKey);
            if (!params?.forceRefresh && cached && Date.now() - cached.ts < SEGMENTS_CACHE_TTL) {
                return cached.data;
            }

            try {
                const cikPadded = await deps.resolveSecCik(tk);
                if (!cikPadded) {
                    return {
                        ticker: tk,
                        period,
                        companyName: tk,
                        groups: [],
                        error: `Brak danych SEC EDGAR dla ${tk} (spółka spoza USA).`
                    };
                }

                const cikInt = cikPadded.replace(/^0+/, '');
                const subText = await fetchSecText(`https://data.sec.gov/submissions/CIK${cikPadded}.json`);
                if (!subText) {
                    return { ticker: tk, period, companyName: tk, groups: [], error: 'Błąd połączenia z SEC EDGAR.' };
                }

                const subJson: any = JSON.parse(subText);
                const companyName = subJson?.name || tk;
                const recent = subJson?.filings?.recent;
                if (!recent || !Array.isArray(recent.form)) {
                    return { ticker: tk, period, companyName, groups: [], error: 'Brak raportów w SEC EDGAR.' };
                }

                const targetForm = period === 'annual' ? '10-K' : '10-Q';
                const maxFilings = period === 'annual' ? 2 : 4;
                const targetAccns: string[] = [];

                for (let i = 0; i < recent.form.length && targetAccns.length < maxFilings; i++) {
                    if (String(recent.form[i] || '').toUpperCase() === targetForm) {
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
                    const candidates: { shortName: string; htmlFile: string; score: number; kind: 'business' | 'geography' | 'disaggregation' }[] = [];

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

                    // Wybieramy max 1 najlepszy raport z każdej kategorii (business / disaggregation / geography)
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
                                id: `${c.kind}_${c.htmlFile}`,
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

                const mergedGroups = mergeSegmentGroups(rawGroups);
                const payload: SegmentsPayload = {
                    ticker: tk,
                    period,
                    companyName,
                    groups: mergedGroups,
                    error: mergedGroups.length === 0 ? `Nie znaleziono tabel segmentowych XBRL w raportach ${targetForm} dla ${tk}.` : undefined
                };

                if (mergedGroups.length > 0) {
                    segmentsCache.set(cacheKey, { ts: Date.now(), data: payload });
                }
                return payload;
            } catch (err: any) {
                console.error(`[Segments] Error for ${tk}:`, err);
                return {
                    ticker: tk,
                    period,
                    companyName: tk,
                    groups: [],
                    error: err?.message || 'Błąd pobierania segmentów z SEC EDGAR.'
                };
            }
        }
    );
}
