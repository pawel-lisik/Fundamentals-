declare const Chart: any;
let sectorPriceData: any[] | null = null;
let periodEndDates: Record<string, number> = {};

let chartInstance: any = null; // Przechowuje instancję wykresu do jej niszczenia prz
let peChartInstance: any = null;
let currentNews: any[] = [];
let similarCompaniesData: any[] = [];
let currentLoadedTicker: string | null = null;

// Typy wierszy dla tabeli
// Typy wierszy dla tabeli
type RowStyle = 'normal' | 'total' | 'sub' | 'header' | 'empty';
type ValueFormat = 'currency' | 'percent' | 'ratio' | 'decimal' | 'missing_price' | 'shares';

interface MetricDef {
    label: string;
    tags: string[];
    style: RowStyle;
    format?: ValueFormat; // Domyślnie 'currency'
}

const SHARED_DEPRECIATION_TAGS = ['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'Depreciation'];

const METRICS_MAP: Record<string, MetricDef[]> = {
    income: [
        { 
            label: 'Revenue', 
            tags: [
                // Standardowe tagi
                'Revenues', 'NetRevenues', 'RevenuesNet', 'SalesRevenueNet', 
                'RevenueFromContractWithCustomerExcludingAssessedTax', 'TotalRevenuesAndOtherIncome', 
                'SalesRevenueGoodsNet', 'SalesRevenueServicesNet', 
                'RevenueFromContractWithCustomerIncludingAssessedTax', 'RevenuesNetOfInterestExpense', 
                'TotalRevenues', 'OperatingRevenues', 'FinancialServicesRevenue', 'InterestAndFeeIncome',
                // --- NOWE TAGI (Opieka zdrowotna, usługi i starsze raporty m.in. DaVita) ---
                'PatientServiceRevenue', 
                'HealthCareOrganizationPatientServiceRevenue',
                'NetPatientServiceRevenue',
                'PatientServiceRevenueNet',
                'ServicesRevenue',
                'ServicesRevenueNet',
                'RevenuesNetOfProvisionForDoubtfulAccounts' 
            ], 
            style: 'normal' 
        },
        { 
            label: 'Cost of Goods Sold', 
            tags: [
                'CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold', 
                'CostOfServices', 'CostOfServicesExcludingDepreciationAndAmortization', 'CostOfRevenues',
                // --- NOWE TAGI: Tagi usługowe / platformowe (normalizacja zbliżona do TradingView) ---
                'InformationTechnologyExpense', 'PaymentProcessingExpense', 'MerchantFeesExpense', 'DirectOperatingCosts', 'CostOfGoodsAndServiceExcludingDepreciationDepletionAndAmortization'
            ], 
            style: 'normal' 
        },
        { label: 'Gross Profit', tags: ['GrossProfit', 'GrossMargin'], style: 'total' }, // Mastercard tego nie raportuje
        { label: 'space1', tags: [], style: 'empty' },
        // { label: 'Operating expenses', tags: [], style: 'header' },
        { label: 'Research and development', tags: ['ResearchAndDevelopmentExpense', 'ResearchAndDevelopmentAndComputerSoftwareExpense'], style: 'sub' },
        { label: 'Sales, general and administrative', tags: ['SellingGeneralAndAdministrativeExpense'], style: 'sub' },
        
        { label: 'General and administrative', tags: ['GeneralAndAdministrativeExpense'], style: 'sub' },
        { label: 'Sales and marketing', tags: ['SellingAndMarketingExpense'], style: 'sub' },

        { label: 'Total operating expenses', tags: ['OperatingExpenses', 'CostsAndExpenses'], style: 'normal' },
        { label: 'EBITDA', tags: [], style: 'total' },
        { label: 'space2', tags: [], style: 'empty' },
        { label: 'Depreciation', tags: SHARED_DEPRECIATION_TAGS, style: 'sub' },
        { label: 'Operating income (EBIT)', tags: ['OperatingIncomeLoss'], style: 'total' },
        { label: 'space3', tags: [], style: 'empty' },
        { label: 'Interest expense', tags: ['InterestExpenseNonoperating', 'InterestExpense'], style: 'sub' },
        { label: 'Other income / expense, net', tags: ['OtherNonoperatingIncomeExpense', 'NonoperatingIncomeExpense'], style: 'sub' },
        
        // us-gaap:EquitySecuritiesFvNi
        // total marketable securities: 	us-gaap:InvestmentsFairValueDisclosure
        // adjustment cash flow:   us-gaap:DebtAndEquitySecuritiesGainLoss
        
        { label: 'Earnings Before Taxes', 
            tags: [
                'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest',
                'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments',
                'IncomeBeforeIncomeTaxes',
                'IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomesticAndForeign',
                'IncomeLossFromContinuingOperationsBeforeIncomeTaxes',
                'IncomeLossFromContinuingOperationsIncludingNoncontrollingInterestBeforeIncomeTaxesExtraordinaryItems',
                // --- NOWE TAGI (w tym aktualizacje US-GAAP po 2018 r.) ---
                'IncomeLossBeforeIncomeTaxes',
                'IncomeLossFromContinuingOperationsBeforeTax',
                'IncomeLossBeforeIncomeTaxExpenseBenefit',
                'IncomeBeforeIncomeTaxExpenseBenefit',
                'ProfitLossBeforeTax',
                'IncomeLossFromContinuingOperationsBeforeIncomeTaxesAndEquityMethodInvestments'
            ], 
            style: 'total' 
        },
        { label: 'space4', tags: [], style: 'empty' },
        { 
            label: 'Provision for Taxes', 
            tags: [
                'IncomeTaxExpenseBenefit', 
                'ProvisionForIncomeTaxes', 
                'IncomeTaxExpenseBenefitContinuingOperations'
            ], 
            style: 'normal' 
        },
        { label: 'Net Income', tags: [
            'NetIncomeLoss',
            'ProfitLoss',
            'NetIncomeLossAvailableToCommonStockholders',
            'NetIncomeLossAllocatedToCommonStockholders',
            'NetIncomeLossAvailableToCommonStockholdersBasic',
            'IncomeLossFromContinuingOperations',
            'IncomeLossFromContinuingOperationsNetOfTax'
            ], style: 'total' },
        { label: 'space5', tags: [], style: 'empty' },
        { label: 'Earnings per share:', tags: [], style: 'header' },
        { label: 'Basic', tags: ['EarningsPerShareBasic', 'EarningsPerShareDiluted'], style: 'sub', format: 'decimal' },
        { label: 'Diluted', tags: ['EarningsPerShareDiluted', 'EarningsPerShareBasic'], style: 'sub', format: 'decimal' },
        { label: 'space6', tags: [], style: 'empty' },
        { label: 'Weighted average shares outstanding:', tags: [], style: 'header' },
        { 
            label: 'Shares (Basic)', 
            tags: [
                'WeightedAverageNumberOfSharesOutstandingBasic',
                'WeightedAverageNumberOfSharesOutstandingBasicAndDiluted',
                'CommonStockSharesOutstanding'
            ], 
            style: 'sub', 
            format: 'shares' 
        },
        { 
            label: 'Shares (Diluted)', 
            tags: [
                'WeightedAverageNumberOfDilutedSharesOutstanding',
                'WeightedAverageNumberOfSharesOutstandingDiluted',
                'WeightedAverageNumberOfSharesOutstandingBasicAndDiluted',
                'WeightedAverageNumberOfSharesOutstandingBasic'
            ], 
            style: 'sub', 
            format: 'shares' 
        },
        { label: 'space7', tags: [], style: 'empty' },
        { label: 'Normalized Income', tags: [], style: 'total' },
        { label: 'Normalized Income (TTM)', tags: [], style: 'total' },



    ],
    balance: [
        { label: 'Assets', tags: [], style: 'header' },
        { label: 'Current Assets', tags: [], style: 'header' },
        { label: 'Cash & Equivalents', tags: ['CashAndCashEquivalentsAtCarryingValue', 'Cash'], style: 'sub' },
        { label: 'Short-Term Investments', tags: ['MarketableSecuritiesCurrent', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent', 'ShortTermInvestments'], style: 'sub' },
        { label: 'Accounts Receivable', tags: ['AccountsReceivableNetCurrent', 'AccountsAndNotesReceivableNet'], style: 'sub' },
        { label: 'Prepaid expenses and other current assets', tags: ['PrepaidExpenseAndOtherAssetsCurrent'], style: 'sub' },
        { label: 'Inventory', tags: ['InventoryNet'], style: 'sub' },
        { label: 'Total Current Assets', tags: ['AssetsCurrent'], style: 'total' },
        { label: 'space1', tags: [], style: 'empty' },
        
        { label: 'Non-Current Assets', tags: [], style: 'header' },
        { label: 'Property, Plant & Equipment (Gross)', tags: ['PropertyPlantAndEquipmentGross'], style: 'sub' },
        { label: 'Accumulated Depreciation', tags: ['AccumulatedDepreciationDepletionAndAmortizationPropertyPlantAndEquipment'], style: 'sub' },
        { label: 'Net Carrying Value (PPE Net)', tags: ['PropertyPlantAndEquipmentNet'], style: 'sub' },
        { label: 'Goodwill', tags: ['Goodwill'], style: 'sub' },
        { label: 'Intangible Assets', tags: ['IntangibleAssetsNetExcludingGoodwill'], style: 'sub' },
        { label: 'Total Non-Current Assets', tags: ['AssetsNoncurrent'], style: 'total' },
        { label: 'space2', tags: [], style: 'empty' },
        
        { label: 'Total Assets', tags: ['Assets'], style: 'total' },
        { label: 'space3', tags: [], style: 'empty' },
        { label: 'space3b', tags: [], style: 'empty' },
        { label: 'space3c', tags: [], style: 'empty' },
        
        { label: 'Liabilities', tags: [], style: 'header' },
        { label: 'Current Liabilities', tags: [], style: 'header' },
        { label: 'Accounts Payable', tags: ['AccountsPayableCurrent'], style: 'sub' },
        { label: 'Loans / Short-Term Debt', tags: ['ShortTermBorrowings', 'LongTermDebtCurrent', 'DebtCurrent'], style: 'sub' },
        { label: 'Unearned Revenue', tags: ['ContractWithCustomerLiabilityCurrent', 'DeferredRevenueCurrent'], style: 'sub' },
        { label: 'Unpaid Taxes', tags: ['AccruedIncomeTaxesCurrent', 'TaxesPayableCurrent'], style: 'sub' },
        { label: 'Total Current Liabilities', tags: ['LiabilitiesCurrent'], style: 'total' },
        { label: 'space4', tags: [], style: 'empty' },
        
        { label: 'Non-Current Liabilities', tags: [], style: 'header' },
        { label: 'Long-Term Debt', tags: ['LongTermDebtNoncurrent', 'LongTermDebt', 'LongTermDebtAndCapitalLeaseObligations', 'LongTermNotesAndLoans'], style: 'sub' },
        { label: 'Total Non-Current Liabilities', tags: ['LiabilitiesNoncurrent'], style: 'total' },
        { label: 'space5', tags: [], style: 'empty' },
        
        { label: 'Total Liabilities', tags: ['Liabilities'], style: 'total' },
        { label: 'space6', tags: [], style: 'empty' },
        
        { label: 'Shareholders Equity', tags: [], style: 'header' },
        { label: 'Equity Capital', tags: ['CommonStockValue', 'CommonStockIncludingAdditionalPaidInCapital'], style: 'sub' },
        // 'Additional paid-in-capital'
        { label: 'Retained Earnings', tags: ['RetainedEarningsAccumulatedDeficit'], style: 'sub' },
        { label: 'Total Shareholders Equity', tags: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'], style: 'total' },
        { label: 'space7', tags: [], style: 'empty' },
        
        { label: 'Total Liabilities & Equity', tags: ['LiabilitiesAndStockholdersEquity'], style: 'total' }
    ],


    cashflow: [
        // --- 1. CASH FROM OPERATING ---
        { label: 'CASH FROM OPERATING', tags: [], style: 'header' },
        { label: 'Net Income', tags: ['NetIncomeLoss', 'ProfitLoss'], style: 'sub' },
        { label: 'Depreciation', tags: SHARED_DEPRECIATION_TAGS, style: 'sub' },
        { label: 'Deferred Tax', tags: ['DeferredIncomeTaxExpenseBenefit', 'DeferredIncomeTaxes'], style: 'sub' },
        { label: 'Cash From Accounts Receivable', tags: ['IncreaseDecreaseInAccountsReceivable'], style: 'sub' },
        { label: 'Cash From Inventory', tags: ['IncreaseDecreaseInInventories'], style: 'sub' },
        { label: 'Cash From Accounts Payable', tags: ['IncreaseDecreaseInAccountsPayable'], style: 'sub' },
        { 
            label: 'Subtotal (Operating)', 
            tags: [
                'NetCashProvidedByUsedInOperatingActivities', 
                'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'
            ], 
            style: 'total' 
        },
        { label: 'space1', tags: [], style: 'empty' },

        // --- 2. CASH FROM INVESTING ---
        { label: 'CASH FROM INVESTING', tags: [], style: 'header' },
        { 
            label: 'Capital Expenditure', 
            tags: [
                'PaymentsToAcquirePropertyPlantAndEquipment', 
                'PaymentsToAcquireProductiveAssets'
            ], 
            style: 'sub' 
        },
        { 
            label: 'Subtotal (Investing)', 
            tags: [
                'NetCashProvidedByUsedInInvestingActivities', 
                'NetCashProvidedByUsedInInvestingActivitiesContinuingOperations'
            ], 
            style: 'total' 
        },
        { label: 'space2', tags: [], style: 'empty' },

        // --- 3. CASH FROM FINANCING ---
        { label: 'CASH FROM FINANCING', tags: [], style: 'header' },
        { label: 'Change in Long-Term Debt', tags: ['ProceedsFromRepaymentsOfLongTermDebt', 'ProceedsFromIssuanceOfLongTermDebt', 'RepaymentsOfLongTermDebt'], style: 'sub' },
        { label: 'Change in Common Equity', tags: ['ProceedsFromIssuanceOfCommonStock', 'PaymentsForRepurchaseOfCommonStock'], style: 'sub' },
        { label: 'Dividends', tags: ['PaymentsOfDividends', 'PaymentsOfDividendsCommonStock', 'DividendsPaid'], style: 'sub' },
        { label: 'Change in Revolving Credit Line', tags: ['IncreaseDecreaseInShortTermDebt', 'ProceedsFromRepaymentsOfShortTermDebt'], style: 'sub' },
        { 
            label: 'Subtotal (Financing)', 
            tags: [
                'NetCashProvidedByUsedInFinancingActivities', 
                'NetCashProvidedByUsedInFinancingActivitiesContinuingOperations'
            ], 
            style: 'total' 
        },
        { label: 'space3', tags: [], style: 'empty' },

        // --- 4. CASH BALANCE ---
        { label: 'CASH BALANCE', tags: [], style: 'header' },
        { label: 'Beginning of the Year', tags: [], style: 'sub' },
        { label: 'Increase / (Decrease)', tags: ['CashAndCashEquivalentsPeriodIncreaseDecrease', 'CashPeriodIncreaseDecrease'], style: 'sub' },
        { label: 'End of the Year', tags: ['CashAndCashEquivalentsAtCarryingValue', 'Cash'], style: 'total' },

        { label: 'space4', tags: [], style: 'empty' },
        
        // --- 5. FREE CASH FLOW ---
        { label: 'FREE CASH FLOW', tags: [], style: 'header' },
        { label: 'Free Cash Flow', tags: [], style: 'total' }
    ],


    indicators: [
        { label: 'P/E Ratio', tags: [], style: 'normal', format: 'missing_price' },
        { label: 'Normalized P/E Ratio', tags: [], style: 'normal', format: 'missing_price' },
        { label: 'P/BV Ratio', tags: [], style: 'normal', format: 'missing_price' }
    ],
    dividends: [
        { label: 'Dividend per Share', tags: ['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid'], style: 'normal', format: 'decimal' },
        { label: 'Payout Ratio', tags: [], style: 'normal', format: 'percent' },
        { label: 'Dividend Yield', tags: [], style: 'normal', format: 'missing_price' }
    ]
};

// Zmienne stanu (State)
let currentMainTab: 'overview' | 'statements' | 'indicators' | 'dividends' | 'macro' | 'earnings' | 'ta' | 'calendar' | 'screener' = 'overview';
let currentTab: 'income' | 'balance' | 'cashflow' = 'income'; // Podzakładka aktywna tylko w statements
let currentPeriod: 'annual' | 'quarterly' = 'annual';

let lastSecLoadedTicker: string | null = null;
let pendingSecTicker: string | null = null;

function postToTa(payload: any) {
    const frame = document.getElementById('ta-frame') as HTMLIFrameElement | null;
    frame?.contentWindow?.postMessage(payload, '*');
}

function sendTickerToTa(ticker: string) {
    if (!ticker) return;
    postToTa({ type: 'TA_LOAD_TICKER', ticker: ticker.toUpperCase() });
}

function syncSidebarStateToTa() {
    postToTa({
        type: 'TA_SIDEBAR_STATE',
        hidden: document.body.classList.contains('sidebar-hidden'),
    });
}


window.addEventListener('message', async (e) => {
    const msg = e.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'TA_TOGGLE_SIDEBAR') {
        document.body.classList.toggle('sidebar-hidden');
        syncSidebarStateToTa();
        return;
    }

    if (msg.type === 'TA_IPC_REQ') {
        const { reqId, channel, payload } = msg;
        const api = (window as any).electronAPI;
        try {
            let data: any;
            if (channel === 'ta-chart') data = await api.taChart(payload);
            else if (channel === 'ta-quote') data = await api.taQuote(payload);
            else if (channel === 'ta-valuation') data = await getTaValuationPayload(payload);
            else if (channel === 'ta-events') data = await getTaEventsPayload(payload);
            else throw new Error(`Nieznany kanał TA: ${channel}`);

            (e.source as WindowProxy | null)?.postMessage({ type: 'TA_IPC_RES', reqId, data }, '*');
        } catch (err: any) {
            (e.source as WindowProxy | null)?.postMessage(
                { type: 'TA_IPC_RES', reqId, error: err?.message || 'Błąd komunikacji IPC' },
                '*'
            );
        }
    }
});

const taValuationCache = new Map<string, any>();

function getColEffectiveTime(col: string): number {
    if (periodEndDates[col]) return periodEndDates[col] + (45 * 86400000);
    const year = parseInt(col.substring(0, 4), 10);
    const q = col.includes('Q') ? col.substring(5, 7) : 'Q4';
    let month = 11, day = 31;
    if (q === 'Q1') { month = 2; day = 31; }
    else if (q === 'Q2') { month = 5; day = 30; }
    else if (q === 'Q3') { month = 8; day = 30; }
    return new Date(year, month, day).getTime() + (45 * 86400000);
}

function buildTaValuationSeries() {
    if (!rawSecData || Object.keys(rawSecData).length === 0) {
        return { pe: [], norm_pe: [], ps: [], ev_ebitda: [] };
    }

    const qCols = getQuarterlyColumns();
    const aCols = getAnnualColumns();

    const qIncome = processSecData(METRICS_MAP.income, qCols, true);
    const qBalance = processSecData(METRICS_MAP.balance, qCols, true);
    const qCashflow = processSecData(METRICS_MAP.cashflow, qCols, true);
    const aIncome = processSecData(METRICS_MAP.income, aCols, false);

    const getRow = (rows: any[], label: string) => rows.find(r => r.label === label);
    const getVal = (row: any, col: string): number | null => {
        const v = row?.values?.[col];
        return v !== null && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null;
    };
    const get4QSum = (row: any, startIdx: number): number | null => {
        if (!row) return null;
        let sum = 0;
        for (let j = 0; j < 4; j++) {
            const c = qCols[startIdx + j];
            if (!c) return null;
            const v = getVal(row, c);
            if (v === null) return null;
            sum += v;
        }
        return sum;
    };
    const getShares = (incomeRows: any[], col: string): number | null => {
        const dilShares = getVal(getRow(incomeRows, 'Shares (Diluted)'), col);
        const basShares = getVal(getRow(incomeRows, 'Shares (Basic)'), col);
        if (dilShares && dilShares > 0) return dilShares;
        if (basShares && basShares > 0) return basShares;

        const ni = getVal(getRow(incomeRows, 'Net Income'), col);
        const eps = getVal(getRow(incomeRows, 'Diluted'), col) ?? getVal(getRow(incomeRows, 'Basic'), col);
        if (ni !== null && eps !== null && eps !== 0) return Math.abs(ni / eps);
        return null;
    };

    const qEpsRow = getRow(qIncome, 'Diluted') ?? getRow(qIncome, 'Basic');
    const qRevRow = getRow(qIncome, 'Revenue');
    const qEbitRow = getRow(qIncome, 'Operating income (EBIT)');
    const qEbitdaRow = getRow(qIncome, 'EBITDA');
    const qDeprRow = getRow(qCashflow, 'Depreciation');
    const qNormRow = getRow(qIncome, 'Normalized Income');
    const aNormRow = getRow(aIncome, 'Normalized Income');

    const qStDebtRow = getRow(qBalance, 'Loans / Short-Term Debt');
    const qLtDebtRow = getRow(qBalance, 'Long-Term Debt');
    const qCashRow = getRow(qBalance, 'Cash & Equivalents');
    const qAssetsRow = getRow(qBalance, 'Total Assets');
    const qEquityRow = getRow(qBalance, 'Total Shareholders Equity');

    const pe: { time: number; eps: number }[] = [];
    const normPeMap = new Map<number, number>();
    const ps: { time: number; salesPerShare: number }[] = [];
    const evEbitda: { time: number; shares: number; netDebt: number; ebitda: number }[] = [];

    // 1. P/E, P/S, EV/EBITDA oraz kwartalny Normalized P/E
    for (let i = 0; i < qCols.length; i++) {
        const col = qCols[i];
        const time = getColEffectiveTime(col);
        const shares = getShares(qIncome, col);

        // P/E (TTM EPS)
        const ttmEps = get4QSum(qEpsRow, i);
        if (ttmEps !== null && ttmEps > 0) {
            pe.push({ time, eps: ttmEps });
        }

        // Price / Sales (TTM Revenue / Shares)
        const ttmRev = get4QSum(qRevRow, i);
        if (ttmRev !== null && ttmRev > 0 && shares && shares > 0) {
            ps.push({ time, salesPerShare: ttmRev / shares });
        }

        // EV / EBITDA (TTM EBITDA + Net Debt z bilansu)
        const ttmEbit = get4QSum(qEbitRow, i);
        const ttmDepr = get4QSum(qDeprRow, i);
        const ttmEbitdaFromInc = get4QSum(qEbitdaRow, i);
        const ttmEbitda = (ttmEbit !== null && ttmDepr !== null)
            ? (ttmEbit + ttmDepr)
            : ttmEbitdaFromInc;

        const hasBalance = getVal(qAssetsRow, col) !== null || getVal(qEquityRow, col) !== null || getVal(qCashRow, col) !== null;
        if (ttmEbitda !== null && ttmEbitda > 0 && shares && shares > 0 && hasBalance) {
            const stDebt = getVal(qStDebtRow, col) ?? 0;
            const ltDebt = getVal(qLtDebtRow, col) ?? 0;
            const cash = getVal(qCashRow, col) ?? 0;
            const netDebt = (stDebt + ltDebt) - cash;
            evEbitda.push({ time, shares, netDebt, ebitda: ttmEbitda });
        }

        // Normalized P/E (4Q TTM Normalized Income / Shares)
        const ttmNormInc = get4QSum(qNormRow, i);
        if (ttmNormInc !== null && ttmNormInc > 0 && shares && shares > 0) {
            normPeMap.set(time, ttmNormInc / shares);
        }
    }

    // 2. Uzupełnienie historii Normalized P/E danymi rocznymi (starsze lata z Yahoo)
    for (const col of aCols) {
        const normInc = getVal(aNormRow, col);
        const shares = getShares(aIncome, col);
        if (normInc !== null && normInc > 0 && shares && shares > 0) {
            const time = getColEffectiveTime(col);
            if (!normPeMap.has(time)) normPeMap.set(time, normInc / shares);
        }
    }

    // 3. Najnowszy TTM Normalized EPS (identyczny jak w zakładce Indicators)
    const latestNorm = getLatestNormalizedTtmEps();
    let norm_pe = Array.from(normPeMap.entries())
        .map(([time, eps]) => ({ time, eps }))
        .sort((a, b) => a.time - b.time);

    if (latestNorm && latestNorm.eps > 0) {
        norm_pe = norm_pe.filter(pt => pt.time < latestNorm.startTime);
        norm_pe.push({ time: latestNorm.startTime, eps: latestNorm.eps });
    }

    pe.sort((a, b) => a.time - b.time);
    ps.sort((a, b) => a.time - b.time);
    evEbitda.sort((a, b) => a.time - b.time);

    return { pe, norm_pe, ps, ev_ebitda: evEbitda };
}

async function getTaValuationPayload(ticker: string) {
    const tk = String(ticker || '').trim().toUpperCase();
    if (!tk) return { pe: [], norm_pe: [], ps: [], ev_ebitda: [] };

    if (taValuationCache.has(tk)) return taValuationCache.get(tk);

    // Jeśli spółka jest już załadowana w głównej aplikacji, liczymy od ręki bez zapytań sieciowych
    if (lastSecLoadedTicker === tk && rawSecData) {
        const res = buildTaValuationSeries();
        taValuationCache.set(tk, res);
        return res;
    }

    // W przeciwnym razie (zmiana tickera w zakładce TA) dociągamy tylko niezbędne dane w tle
    const api = (window as any).electronAPI;
    const [secRes, splitsRes, fallbackRes, normRes, quoteRes] = await Promise.all([
        api.fetchSecData(tk).catch(() => null),
        api.getSplits ? api.getSplits(tk).catch(() => []) : Promise.resolve([]),
        api.getFallbackEps ? api.getFallbackEps(tk).catch(() => null) : Promise.resolve(null),
        api.getNormalizedIncome ? api.getNormalizedIncome(tk).catch(() => ({ annualValues: [], quarterlyValues: [], ttm: null })) : Promise.resolve({ annualValues: [], quarterlyValues: [], ttm: null }),
        api.getYahooQuote ? api.getYahooQuote(tk).catch(() => null) : Promise.resolve(null),
    ]);

    if (!secRes || Object.keys(secRes).length === 0) {
        const empty = { pe: [], norm_pe: [], ps: [], ev_ebitda: [] };
        taValuationCache.set(tk, empty);
        return empty;
    }

    // Synchroniczna podmiana globali tylko na czas obliczeń w processSecData
    const prev = {
        rawSecData,
        rawSplitsData,
        fallbackEpsData,
        rawNormalizedIncomeData,
        currentQuoteInfo,
        currentLoadedTicker,
        periodEndDates,
    };

    try {
        rawSecData = secRes;
        rawSplitsData = splitsRes || [];
        fallbackEpsData = fallbackRes || null;
        rawNormalizedIncomeData = normRes || { annualValues: [], quarterlyValues: [], ttm: null };
        currentQuoteInfo = quoteRes || null;
        currentLoadedTicker = tk;
        periodEndDates = {};

        const res = buildTaValuationSeries();
        taValuationCache.set(tk, res);
        return res;
    } finally {
        rawSecData = prev.rawSecData;
        rawSplitsData = prev.rawSplitsData;
        fallbackEpsData = prev.fallbackEpsData;
        rawNormalizedIncomeData = prev.rawNormalizedIncomeData;
        currentQuoteInfo = prev.currentQuoteInfo;
        currentLoadedTicker = prev.currentLoadedTicker;
        periodEndDates = prev.periodEndDates;
    }
}


const taEventsCache = new Map<string, any>();

function toIsoDateStr(raw: any): string | null {
    if (!raw) return null;
    let d: Date;
    if (raw instanceof Date) d = raw;
    else if (typeof raw === 'number') d = new Date(raw < 1e12 ? raw * 1000 : raw);
    else d = new Date(raw);
    return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

function buildTaEventsData(
    divs: any[] | null,
    splits: any[] | null,
    earningsData: any,
    quoteInfo: any,
    secData: any
) {
    // 1. DIVIDENDS
    const dividends: any[] = [];
    if (Array.isArray(divs)) {
        for (const item of divs) {
            const date = toIsoDateStr(item?.date);
            if (!date || item?.amount == null) continue;
            dividends.push({
                type: 'D',
                date,
                amount: Number(item.amount),
            });
        }
    }

    // 2. SPLITS
    const splitList: any[] = [];
    if (Array.isArray(splits)) {
        for (const item of splits) {
            const date = toIsoDateStr(item?.date);
            if (!date || !item?.numerator || !item?.denominator) continue;
            splitList.push({
                type: 'S',
                date,
                numerator: Number(item.numerator),
                denominator: Number(item.denominator),
                ratio: `${item.numerator}:${item.denominator}`,
            });
        }
    }

    // 3. EARNINGS (SEC 10-Q/10-K dla pełnej historii + Yahoo history z prognozami + nadchodzący raport)
    const secFilingsMap = new Map<string, { filed: string; end: string; form: string; period: string }>();
    if (secData && typeof secData === 'object') {
        const probeTags = ['NetIncomeLoss', 'ProfitLoss', 'Revenues', 'Assets'];
        for (const tag of probeTags) {
            const units = secData[tag]?.units?.USD;
            if (!Array.isArray(units)) continue;
            for (const it of units) {
                if ((it.form === '10-Q' || it.form === '10-K') && it.filed && it.end && it.accn) {
                    if (!secFilingsMap.has(it.accn)) {
                        const filed = toIsoDateStr(it.filed);
                        const end = toIsoDateStr(it.end);
                        if (filed && end) {
                            const fp = it.form === '10-K' ? 'FY' : (it.fp || '');
                            secFilingsMap.set(it.accn, {
                                filed,
                                end,
                                form: it.form,
                                period: [fp, it.fy].filter(Boolean).join(' '),
                            });
                        }
                    }
                }
            }
        }
    }
    const secFilings = Array.from(secFilingsMap.values()).sort((a, b) => a.filed.localeCompare(b.filed));

    const earnings: any[] = [];
    const usedSecDates = new Set<string>();

    // Ostatnie kwartały z Yahoo (mają epsEstimate, epsActual, surprisePercent)
    const hist = Array.isArray(earningsData?.history) ? earningsData.history : [];
    for (const h of hist) {
        const qDate = toIsoDateStr(h?.quarter);
        let evDate = toIsoDateStr(h?.date || h?.reportDate) || qDate;
        let periodLbl = qDate || '';

        // Jeśli Yahoo zwróciło tylko koniec kwartału, dopasuj dokładną datę złożenia raportu SEC (filed)
        if (!h?.date && !h?.reportDate && qDate) {
            const qMs = Date.parse(qDate + 'T00:00:00Z');
            const match = secFilings.find((f) => {
                const fMs = Date.parse(f.filed + 'T00:00:00Z');
                return fMs >= qMs - 7 * 86400000 && fMs <= qMs + 85 * 86400000;
            });
            if (match) {
                evDate = match.filed;
                if (match.period) periodLbl = match.period;
                usedSecDates.add(match.filed);
            }
        }
        if (!evDate) continue;

        const actual = h?.epsActual != null ? Number(h.epsActual) : null;
        const estimate = h?.epsEstimate != null ? Number(h.epsEstimate) : null;
        const surprisePct = h?.surprisePercent != null ? Number(h.surprisePercent) * 100 : null;

        earnings.push({
            type: 'E',
            date: evDate,
            period: periodLbl,
            actual,
            estimate,
            surprisePct,
            beat: actual != null && estimate != null ? actual >= estimate : null,
            upcoming: false,
        });
    }

    // Starsze raporty z SEC (żeby oś czasu miała pełną historię 10–20 lat wstecz)
    for (const f of secFilings) {
        if (usedSecDates.has(f.filed)) continue;
        const fMs = Date.parse(f.filed + 'T00:00:00Z');
        const dup = earnings.some((e) => Math.abs(Date.parse(e.date + 'T00:00:00Z') - fMs) < 25 * 86400000);
        if (dup) continue;

        earnings.push({
            type: 'E',
            date: f.filed,
            period: `${f.form}${f.period ? ' · ' + f.period : ''}`,
            actual: null,
            estimate: null,
            surprisePct: null,
            beat: null,
            upcoming: false,
        });
    }

    // Nadchodząca data publikacji wyników z Yahoo Quote
    const nextEarnDate = toIsoDateStr(quoteInfo?.earningsDate);
    if (nextEarnDate) {
        const nMs = Date.parse(nextEarnDate + 'T00:00:00Z');
        const exists = earnings.some((e) => Math.abs(Date.parse(e.date + 'T00:00:00Z') - nMs) < 15 * 86400000);
        if (!exists) {
            earnings.push({
                type: 'E',
                date: nextEarnDate,
                period: 'Nadchodzący raport',
                actual: null,
                estimate: null,
                surprisePct: null,
                beat: null,
                upcoming: true,
            });
        }
    }

    dividends.sort((a, b) => a.date.localeCompare(b.date));
    splitList.sort((a, b) => a.date.localeCompare(b.date));
    earnings.sort((a, b) => a.date.localeCompare(b.date));

    return { earnings, dividends, splits: splitList };
}

async function getTaEventsPayload(ticker: string) {
    const tk = String(ticker || '').trim().toUpperCase();
    if (!tk) return { earnings: [], dividends: [], splits: [] };

    if (taEventsCache.has(tk)) return taEventsCache.get(tk);

    if (lastSecLoadedTicker === tk && rawSecData) {
        const res = buildTaEventsData(rawDividendsData, rawSplitsData, currentEarningsData, currentQuoteInfo, rawSecData);
        taEventsCache.set(tk, res);
        return res;
    }

    const api = (window as any).electronAPI;
    const [divsRes, splitsRes, earnRes, quoteRes, secRes] = await Promise.all([
        api.getDividends ? api.getDividends(tk).catch(() => []) : Promise.resolve([]),
        api.getSplits ? api.getSplits(tk).catch(() => []) : Promise.resolve([]),
        api.getEarningsData ? api.getEarningsData(tk).catch(() => null) : Promise.resolve(null),
        api.getYahooQuote ? api.getYahooQuote(tk).catch(() => null) : Promise.resolve(null),
        api.fetchSecData ? api.fetchSecData(tk).catch(() => null) : Promise.resolve(null),
    ]);

    const res = buildTaEventsData(divsRes, splitsRes, earnRes, quoteRes, secRes);
    taEventsCache.set(tk, res);
    return res;
}



let isDupontViewActive = false;

let currentEarningsData: any = null;
let annualEarningsChartInstance: any = null;
let quarterlyEarningsChartInstance: any = null;
let earningsChartInstance: any = null;

let rawSecData: any = null;
let fallbackEpsData: Record<string, any> | null = null;

let currentFinvizData: any = null;


let indChartValuation: any = null;
let indChartProfit: any = null;
let indChartAssetUtil: any = null;
let indChartLeverage: any = null;
let indChartLiquid: any = null;
let indChartGrowth: any = null;

let activeValuationChart = 'P/E Ratio';
let activeProfitChart = 'Return on Equity';
let activeAssetUtilChart = 'Asset Turnover';
let activeLeverageChart = 'Debt to Equity';
let activeLiquidChart = 'Current';
let activeGrowthChart = 'Revenue Growth';

(window as any).switchIndChart = function(section: string, chartName: string) {
    if (section === 'valuation') activeValuationChart = chartName;
    if (section === 'profit') activeProfitChart = chartName;
    if (section === 'assetUtil') activeAssetUtilChart = chartName;
    if (section === 'leverage') activeLeverageChart = chartName;
    if (section === 'liquid') activeLiquidChart = chartName;
    if (section === 'growth') activeGrowthChart = chartName;
    renderData();
};

type YahooSeriesItem = { date: string; value: number };

let rawNormalizedIncomeData: {
    annualValues: number[];
    quarterlyValues: number[];
    ttm: number | null;
} | null = null;





let rawDividendsData: any[] | null = null;

const currentYear = new Date().getFullYear();
const YEARS_TO_FETCH = 20;

function getLatestNormalizedTtmEps(): { eps: number; startTime: number } | null {
    if (!rawNormalizedIncomeData?.ttm || !rawSecData) return null;

    const qCols = getQuarterlyColumns();
    const incomeQ = processSecData(METRICS_MAP.income, qCols);
    
    const revRow = incomeQ.find(r => r.label === 'Revenue');
    const netIncRow = incomeQ.find(r => r.label === 'Net Income');
    const dilutedSharesRow = incomeQ.find(r => r.label === 'Shares (Diluted)');
    const basicSharesRow = incomeQ.find(r => r.label === 'Shares (Basic)');
    const dilutedEpsRow = incomeQ.find(r => r.label === 'Diluted');

    // Szukamy najnowszego kwartału, dla którego raport ma już dane
    const latestCol = qCols.find(col => revRow?.values[col] != null || netIncRow?.values[col] != null);
    if (!latestCol) return null;

    // 1. Pobieramy liczbę akcji rozwodnionych (już po korekcie splitFactors w processSecData)
    let shares = dilutedSharesRow?.values[latestCol] ?? basicSharesRow?.values[latestCol] ?? null;

    // Fallback: jeśli brak bezpośredniego tagu akcji, wyliczamy z Net Income / Diluted EPS
    if (!shares) {
        const netInc = netIncRow?.values[latestCol];
        const eps = dilutedEpsRow?.values[latestCol];
        if (netInc != null && eps != null && eps !== 0) {
            shares = Math.abs(netInc / eps);
        }
    }

    if (!shares || shares <= 0) return null;

    // Określamy początek okna ostatnich 3 miesięcy (od końca ostatniego kwartału lub 90 dni wstecz)
    const fallbackStart = Date.now() - (92 * 86400000);
    const periodEnd = periodEndDates[latestCol];
    const startTime = periodEnd ? Math.max(periodEnd, fallbackStart) : fallbackStart;

    return {
        eps: rawNormalizedIncomeData.ttm / shares,
        startTime
    };
}


// Funkcja aktualizująca stan przycisku dodawania do obserwowanych
// Funkcja aktualizująca stan przycisku dodawania do obserwowanych
function updateWatchlistButtonState() {
    const btn = document.getElementById('add-to-watchlist-btn');
    const reportBtn = document.getElementById('open-report-btn');
    
    if (!currentLoadedTicker) {
        if (btn) btn.style.display = 'none';
        if (reportBtn) reportBtn.style.display = 'none';
        return;
    }

    // Jeśli przycisk watchlisty istnieje w DOM, aktualizujemy jego wygląd
    if (btn) {
        btn.style.display = 'block'; 
        
        if (getActiveWatchlist().includes(currentLoadedTicker)) {
            btn.innerHTML = '<i class="fa-solid fa-circle-minus"></i>';
        } else {
            btn.innerHTML = '<i class="fa-solid fa-circle-plus"></i>';
        }
    }

    // Pokazanie przycisku raportu SEC
    if (reportBtn) {
        reportBtn.style.display = 'flex';
    }
}

// Podpięcie logiki dla GŁÓWNYCH zakładek
// ZBIORCZA INICJALIZACJA INTERFEJSU (Zastępuje stare, luźne event listenery)
document.addEventListener('DOMContentLoaded', () => {


    const toggleWatchlistBtn = document.getElementById('hide-watchlist-btn') ?? document.getElementById('toggle-watchlist-btn');


    // --- NOWE: Obsługa przycisku Piramidy DuPont ---
    const dupontBtn = document.getElementById('show-dupont-piramid');
    if (dupontBtn) {
        dupontBtn.addEventListener('click', () => {
            isDupontViewActive = !isDupontViewActive;
            document.body.classList.add('sidebar-hidden');
            if (isDupontViewActive) {
                dupontBtn.style.color = 'var(--text-primary)';
                dupontBtn.innerHTML = '<i class="fa-solid fa-list"></i>'; // Zmiana na ikonę listy (aby wrócić)
                dupontBtn.title = 'Wróć do standardowej listy wskaźników';
                if (toggleWatchlistBtn) {
                    toggleWatchlistBtn.style.display = 'none';
                }
            } else {
                dupontBtn.style.color = 'var(--text-secondary)';
                dupontBtn.innerHTML = '<i class="fa-solid fa-play fa-rotate-270"></i>';
                dupontBtn.title = 'Otwórz piramidę Dupont';
                if (toggleWatchlistBtn) {
                    toggleWatchlistBtn.style.display = 'block';
                }
            }
            if (rawSecData) renderData();
        });
    }
    
    // 1. Główne zakładki (Statements, Indicators, Dividends)

    // 1. Główne zakładki (Statements, Indicators, Dividends, Macro, Earnings)
    // 1. Główne zakładki (Statements, Indicators, Dividends, Macro, Earnings, TA)
    document.querySelectorAll('.main-tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.main-tab-btn').forEach(b => b.classList.remove('active'));
            const target = e.currentTarget as HTMLButtonElement;
            target.classList.add('active');
            currentMainTab = target.dataset.maintab as typeof currentMainTab;

            const mainContent = document.getElementById('main-content');
            const taContainer = document.getElementById('ta-container');

            // Przełączenie na/z zakładki Technical (TA)
            if (currentMainTab === 'ta') {
                if (mainContent) mainContent.style.display = 'none';
                if (taContainer) taContainer.style.display = 'block';
                postToTa({ type: 'TA_VISIBLE', ticker: currentLoadedTicker });
                syncSidebarStateToTa();
                return;
            } else {
                if (mainContent) mainContent.style.display = 'block';
                if (taContainer) taContainer.style.display = 'none';
                postToTa({ type: 'TA_HIDDEN' });
            }

            // KONTROLA WIDOCZNOŚCI
            const statementsInfoLabel = document.getElementById('statements-info-label');
            const macroContainer = document.getElementById('macro-container');
            const earningsContainer = document.getElementById('earnings-container');
            const subTabsContainer = document.getElementById('sub-tabs-container');
            const periodToggle = document.getElementById('period-toggle-btn');
            const calendarContainer = document.getElementById('calendar-container');
            const screenerContainer = document.getElementById('screener-container');

            const otherContainers = [
                document.getElementById('overview-info-container'),
                document.getElementById('table-container'),
                document.getElementById('chart-wrapper'),
                document.getElementById('sub-tabs-container'),
                document.getElementById('no-data-msg'),
                document.getElementById('dividend-table-container'),
                earningsContainer,
                macroContainer,
                calendarContainer,
                screenerContainer
            ];

            // 1. Reset widoczności wszystkich modułów
            otherContainers.forEach(el => { if (el) el.style.display = 'none'; });
            if (subTabsContainer) subTabsContainer.style.display = 'none';
            if (periodToggle) periodToggle.style.display = 'none';
            if (statementsInfoLabel) statementsInfoLabel.style.display = 'none';

            // 2. Warunkowe aktywowanie wybranego widoku
            if (currentMainTab === 'macro') {
                if (macroContainer) macroContainer.style.display = 'block';
                loadMacroTab();
                return;
            }
            if (currentMainTab === 'calendar') {
                if (calendarContainer) calendarContainer.style.display = 'block';
                loadCalendarTab();
                return;
            }
            if (currentMainTab === 'screener') {
                if (screenerContainer) screenerContainer.style.display = 'block';
                initAndRenderScreener();
                return;
            }


            if (currentMainTab === 'earnings') {
                if (earningsContainer) earningsContainer.style.display = 'block';
            } else {
                if (currentMainTab === 'statements' && statementsInfoLabel) {
                    statementsInfoLabel.style.display = 'block';
                }
                if (currentMainTab === 'indicators' || currentMainTab === 'statements' || currentMainTab === 'dividends') {
                    if (periodToggle) periodToggle.style.display = 'block';
                }
                if (subTabsContainer) {
                    subTabsContainer.style.display = currentMainTab === 'statements' ? 'flex' : 'none';
                }
            }

            // Jeśli na zakładce TA wybrano nową spółkę, doładuj jej dane fundamentalne dopiero teraz
            if (pendingSecTicker && pendingSecTicker !== lastSecLoadedTicker) {
                const tickerToLoad = pendingSecTicker;
                pendingSecTicker = null;
                loadSecData(tickerToLoad).then(() => {
                    if (currentMainTab === 'earnings') renderEarnings();
                });
                return;
            }

            if (currentMainTab === 'earnings') {
                renderEarnings();
            } else if (rawSecData) {
                renderData();
            }
        });
    });


    // 2. Podzakładki (Income, Balance, Cashflow)
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
            const target = e.currentTarget as HTMLButtonElement;
            target.classList.add('active');
            currentTab = target.dataset.tab as 'income' | 'balance' | 'cashflow';
            if (rawSecData) renderData();
        });
    });

    // 3. Okresy (Annual, Quarterly)
    const periodToggleBtn = document.getElementById('period-toggle-btn');
    if (periodToggleBtn) {
        periodToggleBtn.addEventListener('click', () => {
            if (currentPeriod === 'annual') {
                currentPeriod = 'quarterly';
                periodToggleBtn.innerHTML = '<i class="fa-solid fa-calendar-day" style="color: var(--text-secondary);"></i>';
            } else {
                currentPeriod = 'annual';
                periodToggleBtn.innerHTML = '<i class="fa-solid fa-calendar" style="color: var(--text-secondary);"></i>';
            }
            if (rawSecData) renderData();
        });
    }

// 4. Wyszukiwarka i przycisk obserwowanych
    // 4. Wyszukiwarka z podpowiedziami i przycisk obserwowanych
    const tickerInput = document.getElementById('ticker-input') as HTMLInputElement;
    const tickerSuggestions = document.getElementById('ticker-suggestions') as HTMLDataListElement | null;
    const searchBtn = document.getElementById('search-btn');
    const watchlistBtn = document.getElementById('add-to-watchlist-btn');

    const searchSymbols = new Set<string>();
    let searchTimer: ReturnType<typeof setTimeout> | undefined;

    // Wspólna funkcja wyszukująca
    const performSearch = () => {
        if (!tickerInput) return;
        const ticker = tickerInput.value.trim().toUpperCase();
        if (ticker) {
            clearTimeout(searchTimer);
            tickerInput.value = ''; // Czyszczenie po wyszukaniu
            tickerInput.blur();     // Odznaczenie pola
            if (tickerSuggestions) tickerSuggestions.textContent = '';
            searchSymbols.clear();

            if (currentMainTab === 'ta') {
                currentLoadedTicker = ticker;
                pendingSecTicker = ticker;
                updateWatchlistButtonState();
                sendTickerToTa(ticker);
                return;
            }

            loadSecData(ticker);
        }
    };

    // Podpowiedzi Yahoo Finance (autocomplete)
    tickerInput?.addEventListener('input', (e) => {
        const upper = tickerInput.value.trim().toUpperCase();
        const isDatalistPick = !(e instanceof InputEvent) || !e.inputType || e.inputType === 'insertReplacementText';

        if (isDatalistPick && searchSymbols.has(upper)) {
            performSearch();
            return;
        }

        clearTimeout(searchTimer);
        const v = tickerInput.value.trim();
        if (v.length < 2) {
            if (tickerSuggestions) tickerSuggestions.textContent = '';
            searchSymbols.clear();
            return;
        }

        searchTimer = setTimeout(async () => {
            try {
                const j = await (window as any).electronAPI.taSearch(v);
                if (!tickerSuggestions) return;
                tickerSuggestions.textContent = '';
                searchSymbols.clear();
                (j?.quotes || []).filter((x: any) => x.symbol).forEach((x: any) => {
                    const sym = String(x.symbol).toUpperCase();
                    searchSymbols.add(sym);
                    const o = document.createElement('option');
                    o.value = sym;
                    o.label = `${x.shortname || x.longname || ''} · ${x.exchDisp || ''}`;
                    tickerSuggestions.append(o);
                });
            } catch (_) {}
        }, 300);
    });

    // Wyszukiwanie po wciśnięciu ENTER
    tickerInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            performSearch();
        }
    });

    // Wyszukiwanie po kliknięciu w LUPĘ
    searchBtn?.addEventListener('click', () => {
        performSearch();
    });


    // Przycisk Dodaj/Usuń dla OBECNIE załadowanej spółki
    watchlistBtn?.addEventListener('click', () => {
        if (!currentLoadedTicker) return;

        const activeList = getActiveWatchlist();

        if (activeList.includes(currentLoadedTicker)) {
            // Usuwamy
            removeFromWatchlist(currentLoadedTicker);
        } else {
            // Dodajemy
            activeList.push(currentLoadedTicker);
            saveWatchlists(); // Zapisujemy zaktualizowany słownik
            renderWatchlist();
            updateWatchlistButtonState();
        }
    });


    toggleWatchlistBtn?.addEventListener('click', () => {
        // Przełączamy jedną klasę na głównym rodzicu (np. body lub wrapperze)
        document.body.classList.toggle('sidebar-hidden');
        syncSidebarStateToTa();
    });

    // --- NOWE: Otwieranie najnowszego raportu SEC ---
    document.getElementById('open-report-btn')?.addEventListener('click', () => {
        if (!currentLoadedTicker || !rawSecData) return;

        let latestFiling: any = null;
        // Przeszukujemy tagi o wysokim prawdopodobieństwie wystąpienia (każdy raport 10-K/10-Q je posiada)
        const tagsToCheck = ['NetIncomeLoss', 'ProfitLoss', 'Assets'];
        
        for (const tag of tagsToCheck) {
            const units = rawSecData[tag]?.units?.USD;
            if (units) {
                for (const item of units) {
                    // Szukamy tylko raportów kwartalnych i rocznych
                    if ((item.form === '10-K' || item.form === '10-Q') && item.filed && item.accn) {
                        if (!latestFiling || new Date(item.filed) > new Date(latestFiling.filed)) {
                            latestFiling = item;
                        }
                    }
                }
            }
        }

        if (latestFiling && latestFiling.accn) {
            // SEC używa identyfikatora ACCN (np. "0000320193-23-000106").
            // CIK (ID spółki) to zazwyczaj początek numeru ACCN.
            const accnNoDashes = latestFiling.accn.replace(/-/g, '');
            const cik = latestFiling.accn.split('-')[0].replace(/^0+/, ''); // Usuwamy zera wiodące
            
            // Generujemy bezpośredni link do strony HTML indeksu danego raportu
            const url = `https://www.sec.gov/Archives/edgar/data/${cik}/${accnNoDashes}/${latestFiling.accn}-index.html`;
            window.open(url, '_blank');
        } else {
            // Fallback - jeśli aplikacja nie znajdzie ACCN, otworzy profil spółki w EDGAR (gdzie na samej górze leżą raporty)
            window.open(`https://www.sec.gov/edgar/browse/?CIK=${currentLoadedTicker}`, '_blank');
        }
    });
});


// ==========================================
// --- MODUŁ WATCHLISTY (WIELE LIST) ---
// ==========================================

type WatchlistsData = Record<string, string[]>;

// Domyślne listy tworzone, gdy wejdziesz w apkę pierwszy raz
const defaultWatchlists: WatchlistsData = {
    "Obserwowane": ["AAPL", "MSFT", "NVDA"],
    "Dywidendowe": ["JNJ", "KO", "PEP", "PG"],
    "Technologiczne": ["GOOGL", "META", "AMZN", "NFLX"]
};

// 1. Inicjalizacja i ładowanie słownika list z wbudowaną migracją
let allWatchlists: WatchlistsData = {};

try {
    const loaded = localStorage.getItem('myWatchlistsData');
    if (loaded) {
        allWatchlists = JSON.parse(loaded);
    } else {
        // Jeśli apka uruchomiona pierwszy raz po update, przenieś starą pojedynczą listę
        const oldWatchlist = localStorage.getItem('myWatchlist');
        if (oldWatchlist) {
            allWatchlists["Zaimportowane"] = JSON.parse(oldWatchlist);
        }
        // Scal zaimportowane rzeczy z domyślnymi
        allWatchlists = { ...allWatchlists, ...defaultWatchlists };
    }
} catch (e) {
    allWatchlists = defaultWatchlists;
}

// 2. Ładowanie aktualnie wybranej (aktywnej) listy (żeby program pamiętał wybór)
let currentWatchlistName: string = localStorage.getItem('currentWatchlistName') || Object.keys(allWatchlists)[0];

if (!allWatchlists[currentWatchlistName]) {
    currentWatchlistName = Object.keys(allWatchlists)[0] || "Obserwowane";
    if (!allWatchlists[currentWatchlistName]) allWatchlists[currentWatchlistName] = [];
}

function getActiveWatchlist(): string[] {
    if (!allWatchlists[currentWatchlistName]) {
        allWatchlists[currentWatchlistName] = [];
    }
    return allWatchlists[currentWatchlistName];
}

function saveWatchlists() {
    localStorage.setItem('myWatchlistsData', JSON.stringify(allWatchlists));
    localStorage.setItem('currentWatchlistName', currentWatchlistName);
    if (currentMainTab === 'calendar') loadCalendarTab(false);
}

// Podpinamy logikę wyboru do HTML po załadowaniu
document.addEventListener('DOMContentLoaded', () => {
    initWatchlistSelector();
    renderWatchlist();
});

function initWatchlistSelector() {
    const dropdownBtn = document.getElementById('watchlist-dropdown-btn');
    const dropdownMenu = document.getElementById('watchlist-dropdown-menu');
    const dropdownList = document.getElementById('watchlist-dropdown-list');
    const currentLabel = document.getElementById('current-watchlist-label');
    
    const addBtn = document.getElementById('add-watchlist-btn');
    const delBtn = document.getElementById('delete-watchlist-btn');
    
    // Zmienne obsługujące ukryty formularz dodawania
    const controlsContainer = document.getElementById('watchlist-controls');
    const newFormContainer = document.getElementById('new-watchlist-form');
    const newListNameInput = document.getElementById('new-watchlist-input') as HTMLInputElement;
    const confirmBtn = document.getElementById('confirm-watchlist-btn');
    const cancelBtn = document.getElementById('cancel-watchlist-btn');

    if (!dropdownBtn || !dropdownMenu || !dropdownList || !currentLabel) return;

    // Funkcja otwierająca/zamykająca nasze menu
    const toggleDropdown = (forceClose = false) => {
        if (forceClose || dropdownMenu.style.display === 'flex') {
            dropdownMenu.style.display = 'none';
        } else {
            dropdownMenu.style.display = 'flex';
        }
    };

    // Zamykanie menu po kliknięciu gdziekolwiek indziej na ekranie
    document.addEventListener('click', (e) => {
        const target = e.target as HTMLElement;
        if (!controlsContainer?.contains(target)) {
            toggleDropdown(true);
        }
    });

    dropdownBtn.addEventListener('click', () => toggleDropdown());

    // Odświeżanie wnętrza menu (listy opcji)
    const refreshSelector = () => {
        dropdownList.innerHTML = '';
        currentLabel.textContent = currentWatchlistName;

        Object.keys(allWatchlists).forEach(name => {
            const item = document.createElement('div');
            const isSelected = name === currentWatchlistName;
            
            // Zaznaczenie "ptaszkiem" obecnie aktywnej listy
            item.innerHTML = `
                <div style="display: flex; justify-content: space-between; align-items: center; width: 100%;">
                    <span>${name}</span>
                    ${isSelected ? '<i class="fa-solid fa-check" style="color: var(--text-secondary); font-size: 12px;"></i>' : ''}
                </div>
            `;
            
            // Bezpośrednie style dla elementu listy
            item.style.padding = '10px 12px';
            item.style.cursor = 'pointer';
            item.style.fontSize = '13px';
            item.style.color = isSelected ? 'var(--text-primary)' : 'var(--text-secondary)';
            item.style.fontWeight = isSelected ? 'bold' : 'normal';
            
            // Efekt hover po najechaniu myszką
            item.onmouseover = () => { item.style.backgroundColor = 'var(--search-bg)'; };
            item.onmouseout = () => { item.style.backgroundColor = 'transparent'; };

            // Zmiana listy po kliknięciu
            item.addEventListener('click', () => {
                currentWatchlistName = name;
                saveWatchlists();
                refreshSelector();
                renderWatchlist();
                updateWatchlistButtonState();
                toggleDropdown(true); // Zamknij menu po kliknięciu
            });

            dropdownList.appendChild(item);
        });
    };

    refreshSelector();

    // --- LOGIKA WBUDOWANEGO FORMULARZA (Dodawanie listy) ---
    // Zmienne obsługujące formularz
    const modalContainer = document.getElementById('new-watchlist-modal') || document.getElementById('new-watchlist-form');


    // Otwieranie dialogu na górze
    const openAddForm = () => {
        toggleDropdown(true); // Zwiń rozwijane menu watchlisty
        if (modalContainer && newListNameInput) {
            modalContainer.style.display = 'flex';
            newListNameInput.value = '';
            newListNameInput.focus();
        }
    };

    // Zamykanie dialogu
    const closeAddForm = () => {
        if (modalContainer) {
            modalContainer.style.display = 'none';
        }
    };

    // Zamykanie kliknięciem w tło (gdy wybrano Opcję 1 z #new-watchlist-modal)
    const modalBackdrop = document.getElementById('new-watchlist-modal');
    modalBackdrop?.addEventListener('click', (e) => {
        if (e.target === modalBackdrop) {
            closeAddForm();
        }
    });

    const submitNewWatchlist = () => {
        if (!newListNameInput) return;
        const newName = newListNameInput.value.trim();
        
        if (newName !== '') {
            if (allWatchlists[newName]) {
                alert("Lista o tej nazwie już istnieje!");
                return;
            }
            allWatchlists[newName] = [];
            currentWatchlistName = newName;
            saveWatchlists();
            refreshSelector();
            renderWatchlist();
            updateWatchlistButtonState();
            closeAddForm();
        }
    };

    addBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        openAddForm();
    });
    
    cancelBtn?.addEventListener('click', closeAddForm);
    confirmBtn?.addEventListener('click', submitNewWatchlist);

    newListNameInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') submitNewWatchlist();
    });
    newListNameInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAddForm();
    });

    // --- LOGIKA USUWANIA LISTY ---
    delBtn?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleDropdown(true); // Najpierw schowaj menu
        
        if (Object.keys(allWatchlists).length <= 1) {
            alert("Nie możesz usunąć ostatniej listy!");
            return;
        }
        if (confirm(`Czy na pewno chcesz usunąć listę "${currentWatchlistName}"?`)) {
            delete allWatchlists[currentWatchlistName];
            currentWatchlistName = Object.keys(allWatchlists)[0];
            saveWatchlists();
            refreshSelector();
            renderWatchlist();
            updateWatchlistButtonState();
        }
    });
}

// Usuwanie tickera z menu kontekstowego lub guzikiem u góry
function removeFromWatchlist(ticker: string) {
    allWatchlists[currentWatchlistName] = getActiveWatchlist().filter(t => t !== ticker);
    saveWatchlists();
    renderWatchlist();
    updateWatchlistButtonState();
}



// Renderowanie samych kafelków ze spółkami po prawej stronie
async function renderWatchlist() {
    const container = document.getElementById('watchlist-container');
    if (!container) return;

    const activeList = getActiveWatchlist();

    if (activeList.length === 0) {
        container.innerHTML = '<div style="color: var(--text-secondary); text-align: center; padding: 20px; font-size: 13px;">Ta lista jest pusta.<br><br>Wyszukaj spółkę i dodaj ją przyciskiem (+) z głównego paska.</div>';
        return;
    }

    let html = '';

    try {
        const quotes = await (window as any).electronAPI.fetchWatchlistQuotes(activeList);
        
        for (const quote of quotes) {
            const isPositive = quote.changePercent >= 0;
            const changeClass = isPositive ? 'positive' : 'negative';
            const sign = isPositive ? '+' : '';
            
            const isStock = !quote.ticker.includes('=') && !quote.ticker.includes('^');
            const fallbackText = quote.ticker.length <= 4 ? quote.ticker : quote.ticker.slice(0, 3);
            const formattedPrice = quote.price != null ? quote.price.toFixed(2) : '—';
            const formattedChange = quote.changePercent != null ? quote.changePercent.toFixed(2) : '0.00';

            let logoHTML = `
            <div class="wl-logo" style="position: relative; width: 34px; height: 34px; border-radius: 50%; background-color: var(--bg-secondary, #1e222d); border: 1px solid var(--border-color, #2a2e39); display: flex; align-items: center; justify-content: center; overflow: hidden; flex-shrink: 0;">
                <span style="font-weight: 700; font-size: 10px; color: var(--text-secondary, #787b86); position: absolute; z-index: 1; text-transform: uppercase;">
                    ${fallbackText}
                </span>`;

            if (isStock) {
                logoHTML += `
                <div style="position: absolute; top: 0; left: 0; width: 100%; height: 100%; background-color: #f8f9fa; z-index: 2; display: flex; align-items: center; justify-content: center;">
                    <img 
                        src="https://financialmodelingprep.com/image-stock/${quote.ticker.toUpperCase()}.png" 
                        alt="${quote.ticker}"
                        style="width: 100%; height: 100%; object-fit: contain; padding: 4px; box-sizing: border-box;"
                        onerror="this.parentElement.style.display='none';"
                    />
                </div>`;
            }

            logoHTML += `</div>`;

            html += `
            <div style="border-bottom: 1px solid var(--border-color); border-radius: 0px;" class="wl-item" data-ticker="${quote.ticker}" oncontextmenu="removeFromWatchlist('${quote.ticker}')" title="Kliknij prawym, aby usunąć">
                ${logoHTML}
                <div class="wl-info">
                    <div class="wl-ticker">${quote.ticker}</div>
                    <div class="wl-name">${quote.name}</div>
                </div>
                <div class="wl-price-container">
                    <div class="wl-price">${formattedPrice}</div>
                    <div class="wl-change ${changeClass}">${sign}${formattedChange}%</div>
                </div>
            </div>`;
        }
    } catch (error) {
        console.error('Nie udało się pobrać danych dla watchlisty:', error);
    }

    container.innerHTML = html;

    // Podpięcie zdarzenia kliknięcia w kafelki po wygenerowaniu DOM
    document.querySelectorAll('.wl-item').forEach(item => {
        item.addEventListener('click', (e) => {
            const currentTarget = e.currentTarget as HTMLElement;
            const targetTicker = currentTarget.dataset.ticker;

            const targetNameElement = currentTarget.querySelector('.wl-name');
            const targetName = targetNameElement?.textContent || targetTicker || '';

            if (targetTicker) {
                const title = document.getElementById('company-title');
                if (title) {
                    title.textContent = targetName;
                }

                if (currentMainTab === 'ta') {
                    currentLoadedTicker = targetTicker.toUpperCase();
                    pendingSecTicker = currentLoadedTicker;
                    updateWatchlistButtonState();
                    sendTickerToTa(currentLoadedTicker);
                    return;
                }

                loadSecData(targetTicker);
            }
        });
    });

}

// Globalne wystawienie funkcji, aby atrybut oncontextmenu (prawy klik) działał poprawnie
(window as any).removeFromWatchlist = removeFromWatchlist;




let rawPriceData: any[] | null = null; // Przechowuje historię notowań
let currentQuoteInfo: any = null; 

let rawSplitsData: any[] | null = null; // <-- NOWE: Przechowuje dokładne splity

async function loadSecData(ticker: string) {
    if (!ticker) return;

    currentLoadedTicker = ticker.toUpperCase();
    taValuationCache.delete(currentLoadedTicker);
    taEventsCache.delete(currentLoadedTicker);

    lastSecLoadedTicker = currentLoadedTicker;
    pendingSecTicker = null;
    sendTickerToTa(currentLoadedTicker);

    updateWatchlistButtonState();

    document.getElementById('loading')!.style.display = 'block';
    document.getElementById('table-container')!.innerHTML = '';
    document.getElementById('no-data-msg')!.style.display = 'none';
    
    const chartWrapper = document.getElementById('chart-wrapper');
    if (chartWrapper) chartWrapper.style.display = 'none';

    // 1. ZRESETOJ STAN FINVIZ (aby nie pokazywało starej spółki)
    currentFinvizData = null;
    const finvizWrapper = document.getElementById('finviz-row-wrapper');
    if (finvizWrapper) {
        finvizWrapper.style.display = 'block';
        finvizWrapper.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Pobieranie danych analitycznych (Finviz)...';
        finvizWrapper.style.cssText = 'margin-bottom: 24px; padding: 16px; text-align: center; color: var(--text-secondary); background: var(--bg-secondary); border-radius: 8px; border: 1px dashed var(--border-color);';
    }

    try {
        // POBIERANIE RÓWNOLEGŁE (Dodane getSplits)
        const [secRes, priceRes, quoteRes, newsRes, similarRes, earningsRes, splitsRes, fallbackRes, dividendsRes, normIncomeRes] = await Promise.all([
            (window as any).electronAPI.fetchSecData(ticker),
            (window as any).electronAPI.getHistoricalPrices(ticker),
            (window as any).electronAPI.getYahooQuote(ticker),
            (window as any).electronAPI.getCompanyNews(ticker),
            (window as any).electronAPI.getSimilarCompanies(ticker),
            (window as any).electronAPI.getEarningsData(ticker),
            // Używamy opcjonalnego wywołania, na wypadek gdyby API jeszcze nie istniało w main.ts
            (window as any).electronAPI.getSplits ? (window as any).electronAPI.getSplits(ticker) : Promise.resolve([]),
            (window as any).electronAPI.getFallbackEps(ticker),
            (window as any).electronAPI.getDividends ? (window as any).electronAPI.getDividends(ticker) : Promise.resolve([]),
            (window as any).electronAPI.getNormalizedIncome ? (window as any).electronAPI.getNormalizedIncome(ticker) : Promise.resolve({ annualValues: [], quarterlyValues: [], ttm: null }),

            
        ]);
        
        rawSecData = secRes;
        rawPriceData = priceRes;
        currentQuoteInfo = quoteRes;
        currentNews = newsRes;
        similarCompaniesData = similarRes;
        currentEarningsData = earningsRes;
        rawSplitsData = splitsRes || [];
        fallbackEpsData = fallbackRes;
        rawDividendsData = dividendsRes || [];
        rawNormalizedIncomeData = normIncomeRes || { annualValues: [], quarterlyValues: [], ttm: null };






        if (currentQuoteInfo && currentQuoteInfo.sector) {
            sectorPriceData = await (window as any).electronAPI.getSectorHistoricalPrices(currentQuoteInfo.sector);
        } else {
            sectorPriceData = null;
        }
        
        renderData();
        updateWatchlistButtonState();

        // =========================================================================
        // 3. LAZY LOADING FINVIZA (Uruchamiane w tle po załadowaniu głównego interfejsu)
        // =========================================================================
        if ((window as any).electronAPI.getFinvizData) {
            (window as any).electronAPI.getFinvizData(ticker).then((finvizRes: any) => {
                // Sprawdzamy czy użytkownik w międzyczasie nie zmienił spółki
                if (currentLoadedTicker === ticker.toUpperCase()) {
                    currentFinvizData = finvizRes;
                    // Skoro jesteśmy w trakcie działania, a dane właśnie nadeszły -> rysujemy samą linijkę
                    if (currentMainTab === 'earnings') {
                        renderFinvizRow(); 
                    }
                }
            }).catch((err: any) => {
                console.error('Błąd tła Finviz:', err);
                if (finvizWrapper && currentLoadedTicker === ticker.toUpperCase()) {
                    finvizWrapper.innerHTML = 'Błąd pobierania danych analitycznych.';
                }
            });
        }
    } catch (error) {
        alert('Wystąpił błąd podczas pobierania danych. Sprawdź konsolę.');
        console.error(error);
    } finally {
        document.getElementById('loading')!.style.display = 'none';
    }
}

function renderFinvizRow() {
    const finvizWrapper = document.getElementById('finviz-row-wrapper');
    if (!finvizWrapper) return;

    if (currentFinvizData && !currentFinvizData.error) {
        const getColor = (val: any) => {
            if (!val || val === 'Brak') return 'var(--text-primary)';
            return String(val).includes('-') ? 'var(--red, #FF5252)' : 'var(--green, #3CD859)';
        };

        // Nadpisujemy style kręcącego się loadera na styl docelowy
        finvizWrapper.style.cssText = `
            display: flex; 
            gap: 24px; 
            justify-content: space-around; 
            background: var(--bg-secondary, rgba(150,150,150,0.05)); 
            border: 1px solid var(--border-color, rgba(150,150,150,0.2)); 
            padding: 16px; 
            border-radius: 8px; 
            margin-bottom: 24px;
        `;

        finvizWrapper.innerHTML = `
            <div style="text-align: center; flex: 1;);">
                <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 4px;">EPS past 3/5Y</div>
                <div style="font-size: 18px; font-weight: 600; color: var(--text-primary);">
                    ${currentFinvizData['EPS past 3/5Y'] || 'Brak'}
                </div>
            </div>
            <div style="text-align: center; flex: 1; border-left: 1px solid var(--border-color, rgba(150,150,150,0.2));">
                <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 4px;">EPS this Y</div>
                <div style="font-size: 18px; font-weight: 600; color: var(--text-primary);">
                    ${currentFinvizData['EPS this Y'] || 'Brak'}
                </div>
            </div>
            <div style="text-align: center; flex: 1;">
                <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 4px; border-left: 1px solid var(--border-color, rgba(150,150,150,0.2)">EPS next 5Y (Prognoza)</div>
                <div style="font-size: 18px; font-weight: 600; color: ${getColor(currentFinvizData['EPS next 5Y'])};">
                    ${currentFinvizData['EPS next 5Y'] || 'Brak'}
                </div>
            </div>
            <div style="text-align: center; flex: 1; border-left: 1px solid var(--border-color, rgba(150,150,150,0.2));">
                <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 4px;">PEG Ratio</div>
                <div style="font-size: 18px; font-weight: 600; color: var(--text-primary);">
                    ${currentFinvizData['PEG'] || 'Brak'}
                </div>
            </div>
        `;
    } else if (currentFinvizData && currentFinvizData.error) {
        finvizWrapper.style.cssText = 'margin-bottom: 24px; padding: 16px; text-align: center; background: rgba(255, 82, 82, 0.1); color: #FF5252; border: 1px solid rgba(255, 82, 82, 0.3); border-radius: 8px;';
        finvizWrapper.innerHTML = `Błąd Finviz: ${currentFinvizData.error}`;
    }
}

// Formatowanie kapitalizacji
function formatLargeNumber(num: number | null): string {
    if (!num) return 'Brak';
    if (num >= 1e12) return '$' + (num / 1e12).toFixed(2) + 'T';
    if (num >= 1e9) return '$' + (num / 1e9).toFixed(2) + 'B';
    if (num >= 1e6) return '$' + (num / 1e6).toFixed(2) + 'M';
    return '$' + num.toLocaleString();
}


function formatRecommendation(key: string | null): { text: string; color: string } {
    if (!key) return { text: 'Brak', color: 'var(--text-secondary)' };

    switch (key.toLowerCase()) {
        case 'strong_buy':
            return { text: 'Strong Buy', color: '#00E676' };
        case 'buy':
            return { text: 'Buy', color: '#3CD859' };
        case 'hold':
            return { text: 'Hold', color: '#FFB300' };
        case 'underperform':
            return { text: 'Underperform', color: '#FF7043' };
        case 'sell':
            return { text: 'Sell', color: '#FF5252' };
        default:
            return { text: key.toUpperCase().replace('_', ' '), color: 'var(--text-primary)' };
    }
}

// === FUNKCJE POMOCNICZE DLA INDICATORS ===
// === FUNKCJE POMOCNICZE DLA INDICATORS ===
function generateTableHTML(data: any[], columns: string[]) {
    // Dodano getRatioTooltipCSS() na początku wrappera tabeli
    let html = `<div class="ind-table-wrapper" style="width: 100%; overflow-x: auto; margin-bottom: 8px;">
        ${getRatioTooltipCSS()}
        <table class="tv-table" style="margin-bottom: 0; width: 100%;">
        <thead>
            <tr>
                <th class="sticky-col"></th>
                ${columns.map(col => `<th>${col}</th>`).join('')}
            </tr>
        </thead>
        <tbody>`;

    for (const row of data) {
        // Obsługa pustego wiersza odstępu
        if (row.style === 'empty') {
            html += `<tr class="row-empty"><td class="sticky-col"></td><td colspan="${columns.length}"></td></tr>`;
            continue;
        }

        // Obsługa nagłówka sekcji wewnątrz tabeli
        if (row.style === 'header') {
            html += `<tr><td class="sticky-col row-header-text">${row.label}</td>${columns.map(() => `<td></td>`).join('')}</tr>`;
            continue;
        }

        let trClass = row.style === 'total' ? 'row-total' : '';
        let tdClass = 'sticky-col';
        if (row.style === 'sub') tdClass += ' row-sub';

        // --- DODANO: Generowanie etykiety z tooltipem ---
        const formulaHtml = getFormulaTooltip(row.label);
        const labelHtml = formulaHtml 
            ? `<div class="ratio-tooltip-container">${row.label}${formulaHtml}</div>` 
            : row.label;

        // --- 1. Wyznaczenie MIN i MAX dla bieżącego wiersza ---
        const validVals = columns
            .map(col => row.values[col])
            .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));

        const minVal = validVals.length > 0 ? Math.min(...validVals) : 0;
        const maxVal = validVals.length > 0 ? Math.max(...validVals) : 0;

        html += `<tr class="${trClass}"><td class="${tdClass}">${labelHtml}</td>`; // ZMIANA Z ${row.label} NA ${labelHtml}

        columns.forEach(col => {
            const val = row.values[col];
            let displayVal = '';
            let cellStyle = '';

            if (row.format === 'missing_price') {
                displayVal = '<span style="color: #aaa; font-size: 11px;">Wymaga ceny</span>';
            } else if (val !== null && val !== undefined && Number.isFinite(val)) {
                displayVal = formatTypedValue(val, row.format);

                if (!row.noHeatmap) {
                // --- 2. Wyliczenie koloru tła (0 = najniższa wartość / najjaśniejszy, 1 = najwyższa / najciemniejszy) ---
                const ratio = maxVal > minVal ? (val - minVal) / (maxVal - minVal) : 0.5;
                
                // Wariant A (Styl błękitny CFI jak na zrzucie - od jasnego błękitu 88% do ciemniejszego 58%):
                const lightness = Math.round(88 - (ratio * 30)); // 88% (jasny) -> 58% (ciemny)
                cellStyle = `background-color: hsl(213, 65%, ${lightness}%); color: #0f172a; font-weight: 500;`;
                
                }

            } else {
                displayVal = '—';
            }

            html += `<td style="${cellStyle}">${displayVal}</td>`;
        });

        html += `</tr>`;
    }

    html += `</tbody></table></div>`;
    return html;
}

function drawIndicatorChart(canvasId: string, chartInstanceRef: any, rowLabel: string, tableData: any[], displayColumns: string[], color: string) {
    const ctx = document.getElementById(canvasId) as HTMLCanvasElement;
    if (!ctx) return chartInstanceRef;

    if (chartInstanceRef) {
        chartInstanceRef.destroy();
    }

    const row = tableData.find(r => r.label === rowLabel);
    if (!row) return null;

    const dataPoints = displayColumns.map(col => row.values[col] !== null ? row.values[col] : null);
    const validPoints = dataPoints.filter(v => v !== null) as number[];
    
    let avg = 0;
    
    // --- ZMIANA: Sztywna wartość średniej dla Current Ratio ---
    if (rowLabel === 'Current Ratio') {
        avg = 1.0;
    } else {
        if (validPoints.length > 0) {
            avg = validPoints.reduce((a, b) => a + b, 0) / validPoints.length;
        }
    }
    // ---------------------------------------------------------
    
    const avgPoints = dataPoints.map(() => avg);

    // Etykieta legendy (np. dla Current Ratio to będzie "Optimum (1.00)")
    const avgLegendLabel = rowLabel === 'Current Ratio' 
        ? `Optimum (1.00)` 
        : `Średnia (${row.format === 'percent' ? avg.toFixed(2) + '%' : avg.toFixed(2)})`;

    const newChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: displayColumns,
            datasets: [
                {
                    label: rowLabel,
                    data: dataPoints,
                    borderColor: color,
                    backgroundColor: color + '1A',
                    borderWidth: 2,
                    pointRadius: 4,
                    fill: true,
                    spanGaps: false,
                    tension: 0.2
                },
                {
                    label: avgLegendLabel,
                    data: avgPoints,
                    borderColor: 'rgba(255, 82, 82, 0.8)',
                    borderWidth: 2,
                    borderDash: [5, 5],
                    pointRadius: 0,
                    fill: false
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    display: true,
                    position: 'top',
                    labels: { usePointStyle: true, boxWidth: 8, color: 'var(--text-primary)' }
                },
                tooltip: {
                    callbacks: {
                        label: function(context: any) {
                            let val = context.parsed.y;
                            if (val === null) return null;
                            if (row.format === 'percent') val = val.toFixed(2) + '%';
                            else val = val.toFixed(2);
                            return `${context.dataset.label}: ${val}`;
                        }
                    }
                }
            },
            scales: {
                x: { 
                    grid: { display: false }, 
                    ticks: { color: 'var(--text-secondary)' } 
                },
                y: { 
                    grid: { color: 'rgba(150, 150, 150, 0.1)' },
                    ticks: { color: 'var(--text-secondary)' }
                }
            }
        }
    });

    return newChart;
}
// ==========================================


function renderData() {
    if (!rawSecData) {
        document.getElementById('no-data-msg')!.style.display = 'block';
        return;
    }

    const tableContainer = document.getElementById('table-container')!;
    const subTabs = document.getElementById('sub-tabs-container')!;
    const overviewContainer = document.getElementById('overview-info-container')!;
    const periodToggle = document.getElementById('period-toggle-btn')!;
    const dividendTableContainer = document.getElementById('dividend-table-container')!;

    // --- NOWE: Sterowanie widocznością przycisku piramidy ---
    const dupontBtn = document.getElementById('show-dupont-piramid');
    if (dupontBtn) {
        dupontBtn.style.display = currentMainTab === 'indicators' ? 'flex' : 'none';
    }

    if (currentMainTab === 'dividends') {
        dividendTableContainer.style.display = 'block';
    } else {
        dividendTableContainer.style.display = 'none';
    }

    // Jeśli jesteśmy na tabie OVERVIEW
    if (currentMainTab === 'overview') {
        tableContainer.style.display = 'none';
        subTabs.style.display = 'none';
        overviewContainer.style.display = 'block';
        periodToggle.style.display = 'none';
        


        // Zaktualizuj panele statystyk na dole
        if (currentQuoteInfo) {


            const titleEl = document.getElementById('company-title');
            if (titleEl && currentQuoteInfo.name) {
                titleEl.innerHTML = `${currentLoadedTicker} &nbsp;&nbsp;&nbsp;<span style="color: var(--text-secondary); font-size: 16px; font-weight: normal;">${currentQuoteInfo.name}</span>`;
            }

            document.getElementById('ov-sector')!.textContent = currentQuoteInfo.sector || 'Brak danych';
            document.getElementById('ov-market-cap')!.textContent = formatLargeNumber(currentQuoteInfo.marketCap);
            document.getElementById('ov-pe')!.textContent = currentQuoteInfo.pe ? currentQuoteInfo.pe.toFixed(2) : 'Brak';
            document.getElementById('ov-peg')!.textContent = currentQuoteInfo.peg ? currentQuoteInfo.peg.toFixed(2) : 'Brak';
            
            // 1. DATA DYWIDENDY (Przywrócona brakująca logika!)
            const divElement = document.getElementById('ov-dividend-date');
            const divLabel = document.getElementById('ov-dividend-label');
            if (divElement && divLabel) {
                if (currentQuoteInfo.dividendDate) {
                    const d = new Date(currentQuoteInfo.dividendDate);
                    const today = new Date();
                    today.setHours(0, 0, 0, 0);

                    if (d < today) {
                        divLabel.textContent = 'Ostatnia dywidenda';
                    } else {
                        divLabel.textContent = 'Następna dywidenda';
                    }

                    divElement.textContent = d.toLocaleDateString('pl-PL', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric'
                    });
                } else {
                    divLabel.textContent = 'Dividend Date';
                    divElement.textContent = 'Brak';
                }
            }

            // 2. BETA
            const betaEl = document.getElementById('ov-beta');
            if (betaEl) {
                betaEl.textContent = currentQuoteInfo.beta != null ? currentQuoteInfo.beta.toFixed(2) : 'Brak';
            }

            // 3. STOPA DYWIDENDY (Yield)
            const yieldEl = document.getElementById('ov-dividend-yield');
            if (yieldEl) {
                yieldEl.textContent = (currentQuoteInfo.dividendYield != null && currentQuoteInfo.dividendYield > 0)
                    ? `${currentQuoteInfo.dividendYield.toFixed(2)}%` 
                    : 'Brak';
            }

            // 4. DATA RAPORTU (Earnings Date) - Przeniesione do bezpiecznego bloku
            const earnEl = document.getElementById('ov-earnings-date');
            if (earnEl) {
                if (currentQuoteInfo.earningsDate) {
                    const eDate = new Date(currentQuoteInfo.earningsDate);
                    earnEl.textContent = eDate.toLocaleDateString('pl-PL', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric'
                    });
                } else {
                    earnEl.textContent = 'Brak';
                }
            }

            // 5. CENA DOCELOWA Z PROCENTAMI - Przeniesione do bezpiecznego bloku
            const targetPriceEl = document.getElementById('ov-target-price');
            if (targetPriceEl) {
                if (currentQuoteInfo.targetPrice && currentQuoteInfo.price) {
                    const target = currentQuoteInfo.targetPrice;
                    const current = currentQuoteInfo.price;
                    const diffPercent = ((target - current) / current) * 100;
                    
                    const sign = diffPercent >= 0 ? '+' : '';
                    const color = diffPercent >= 0 ? 'var(--green)' : 'var(--red)'; 
                    
                    targetPriceEl.innerHTML = `$${target.toFixed(2)} <span style="color: ${color}; font-size: 13px; font-weight: 500; margin-left: 6px;">(${sign}${diffPercent.toFixed(2)}%)</span>`;
                } else if (currentQuoteInfo.targetPrice) {
                    targetPriceEl.textContent = `$${currentQuoteInfo.targetPrice.toFixed(2)}`;
                } else {
                    targetPriceEl.textContent = 'Brak';
                }
            }

            // 6. REKOMENDACJA ANALITYKÓW (Wizualna skala)
            const recWrapper = document.getElementById('ov-recommendation-wrapper');
            const recMeanEl = document.getElementById('rec-mean-value');
            const recMarker = document.getElementById('rec-marker');

            if (recWrapper && recMeanEl && recMarker) {
                const mean = currentQuoteInfo.recommendationMean; 
                const key = currentQuoteInfo.recommendationKey;

                if (mean != null) {
                    recWrapper.style.display = 'block';
                    
                    let percent = ((mean - 1.0) / 4.0) * 100;
                    if (percent < 0) percent = 0;
                    if (percent > 100) percent = 100;

                    recMarker.style.left = `${percent}%`;

                    const recFormatted = formatRecommendation(key);
                    recMeanEl.textContent = `${recFormatted.text} (${mean.toFixed(2)})`;
                    recMeanEl.style.color = recFormatted.color;
                } else {
                    recWrapper.style.display = 'none';
                }
            }
        }

        // --- NOWE: STOPY ZWROTU Z OSTATNICH LAT ---
        if (rawPriceData && rawPriceData.length > 0) {
            // Używamy 'adjClose', żeby splity i dywidendy nie zaburzały wyniku z 10 lat
            const latestQuote = rawPriceData[rawPriceData.length - 1];
            const latestPrice = latestQuote.adjClose || latestQuote.close;
            const latestDate = new Date(latestQuote.date);

            // --- STOPY ZWROTU (SPÓŁKA VS SEKTOR) ---
            const calculateReturn = (yearsAgo: number, dataArray: any[]) => {
                if (!dataArray || dataArray.length === 0) return null;

                const latestQuote = dataArray[dataArray.length - 1];
                const latestPrice = latestQuote.adjClose || latestQuote.close;
                const targetDate = new Date(latestQuote.date);

                targetDate.setMonth(targetDate.getMonth() - Math.round(yearsAgo * 12));

                const targetTime = targetDate.getTime();

                let historicalPrice = null;
                // Szukamy najbliższej ceny wstecz
                for (let i = dataArray.length - 1; i >= 0; i--) {
                    const quote = dataArray[i];
                    if (new Date(quote.date).getTime() <= targetTime) {
                        historicalPrice = quote.adjClose || quote.close;
                        break;
                    }
                }

                if (historicalPrice && latestPrice) {
                    return ((latestPrice - historicalPrice) / historicalPrice) * 100;
                }
                return null;
            };


            const updateReturnUI = (id: string, val: number | null) => {
                const el = document.getElementById(id);
                if (!el) return;
                
                if (val === null) {
                    el.textContent = '-';
                    el.style.cssText = 'background-color: var(--no-return-bg); padding: 6px; border-radius: 8px; color: white; text-align: right; font-size: 10pt';
                } else {
                    const sign = val >= 0 ? '+' : '';
                    const bgColor = val >= 0 ? 'var(--green)' : 'var(--red)';
                    
                    el.textContent = `${sign}${val.toFixed(2)}%`;
                    el.style.cssText = `background-color: ${bgColor}; padding: 6px; border-radius: 8px; color: white; text-align: right; font-size: 10pt`;
                }
            };

            // Obliczanie dla spółki
            updateReturnUI('ov-return-6m', calculateReturn(0.5, rawPriceData || []));
            updateReturnUI('ov-return-1y', calculateReturn(1, rawPriceData || []));
            updateReturnUI('ov-return-3y', calculateReturn(3, rawPriceData || []));
            updateReturnUI('ov-return-5y', calculateReturn(5, rawPriceData || []));
            updateReturnUI('ov-return-10y', calculateReturn(10, rawPriceData || []));

            // Obliczanie dla sektora
            updateReturnUI('ov-sec-return-6m', calculateReturn(0.5, sectorPriceData || []));
            updateReturnUI('ov-sec-return-1y', calculateReturn(1, sectorPriceData || []));
            updateReturnUI('ov-sec-return-3y', calculateReturn(3, sectorPriceData || []));
            updateReturnUI('ov-sec-return-5y', calculateReturn(5, sectorPriceData || []));
            updateReturnUI('ov-sec-return-10y', calculateReturn(10, sectorPriceData || []));
        }

        let description = document.getElementById('ov-description');
        if (description) {            
            // Aktualizujemy tekst, jeśli mamy dane z Yahoo
            if (currentQuoteInfo && currentQuoteInfo.description) {
                description.textContent = currentQuoteInfo.description;
                description.style.display = 'block';
            } else if (description) {
                description.style.display = 'none'; // Ukryj box, jeśli dla tej spółki brakuje opisu
            }
        }



        // ==========================================
        // --- NOWE: RENDEROWANIE PODOBNYCH SPÓŁEK ---
        // ==========================================
        let similarStocks = document.getElementById('ov-similar-companies');
        if (similarStocks) {
            if (similarCompaniesData && similarCompaniesData.length > 0) {
                
                let html = `<div style="display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 20px;">`;
                
                for (let i = 0; i < similarCompaniesData.length; i++) {
                    const comp = similarCompaniesData[i];
                    
                    // DODANO: class="similar-comp-card", data-ticker, data-name oraz style="cursor: pointer; transition: 0.2s;"
                    html += `
                    <div class="similar-comp-card" data-ticker="${comp.ticker}" data-name="${comp.name}" 
                         style="cursor: pointer; flex: 1; min-width: 100px; background: var(--bg-secondary, rgba(150, 150, 150, 0.05)); border: 1px solid var(--border-color, rgba(150, 150, 150, 0.2)); border-radius: 8px; padding: 12px; display: flex; flex-direction: column; transition: background-color 0.2s;">
                        
                        <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 12px;">
                            <div>
                                <div style="font-weight: 600; font-size: 14px; color: var(--text-primary);">${comp.ticker}</div>
                                <div style="font-size: 12px; color: var(--text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 90px;" title="${comp.name}">${comp.name}</div>
                            </div>
                            <div style="text-align: right;">
                                <div style="font-size: 11px; color: var(--text-secondary);">P/E</div>
                                <div style="font-weight: 600; font-size: 13px; color: var(--text-primary);">${comp.pe ? comp.pe.toFixed(2) : 'Brak'}</div>
                            </div>
                        </div>
                        
                        <!-- Kontener dla mini-wykresu (Chart.js dostosuje się do rozmiaru rodzica) -->
                        <div style="height: 40px; width: 100%; position: relative; margin-top: auto;">
                            <canvas id="sparkline-${i}"></canvas>
                        </div>
                    </div>`;
                }
                html += `</div>`;
                similarStocks.innerHTML = html;
                similarStocks.style.display = 'block';

                // 1. Odpalamy instancje Chart.js
                for (let i = 0; i < similarCompaniesData.length; i++) {
                    const comp = similarCompaniesData[i];
                    const canvas = document.getElementById(`sparkline-${i}`) as HTMLCanvasElement;
                    
                    if (canvas && comp.prices && comp.prices.length > 0) {
                        const isPositive = comp.prices[comp.prices.length - 1] >= comp.prices[0];
                        const sparkColor = isPositive ? '#3CD859' : '#FF5252';
                        
                        new Chart(canvas, {
                            type: 'line',
                            data: {
                                labels: comp.prices.map((_: any, idx: number) => idx.toString()),
                                datasets: [{
                                    data: comp.prices,
                                    borderColor: sparkColor,
                                    borderWidth: 1.5,
                                    pointRadius: 0,
                                    tension: 0.1,
                                    fill: false
                                }]
                            },
                            options: {
                                responsive: true,
                                maintainAspectRatio: false,
                                animation: false,
                                plugins: { legend: { display: false }, tooltip: { enabled: false } },
                                scales: { x: { display: false }, y: { display: false } },
                                layout: { padding: 0 }
                            }
                        });
                    }
                }

                // ==========================================================
                // 2. DODANO: Obsługa kliknięcia w kafelki podobnych spółek
                // ==========================================================
                document.querySelectorAll('.similar-comp-card').forEach(card => {
                    // Opcjonalnie: efekt najechania myszką
                    card.addEventListener('mouseenter', (e) => {
                        (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-hover, rgba(150, 150, 150, 0.15))';
                    });
                    card.addEventListener('mouseleave', (e) => {
                        (e.currentTarget as HTMLElement).style.backgroundColor = 'var(--bg-secondary, rgba(150, 150, 150, 0.05))';
                    });

                    // Faktyczne kliknięcie
                    card.addEventListener('click', (e) => {
                        const currentTarget = e.currentTarget as HTMLElement;
                        const targetTicker = currentTarget.dataset.ticker;
                        const targetName = currentTarget.dataset.name;

                        if (targetTicker) {
                            // Ładujemy dane dla klikniętej spółki
                            loadSecData(targetTicker);
                            
                            // Aktualizujemy tytuł u góry
                            const title = document.getElementById('company-title');
                            if (title && targetName) {
                                title.textContent = targetName;
                            }

                            // Opcjonalnie: wpisujemy kliknięty ticker do inputa wyszukiwarki (jeśli istnieje)
                            const tickerInput = document.getElementById('ticker-input') as HTMLInputElement;
                            if (tickerInput) {
                                tickerInput.value = targetTicker;
                            }
                            

                            const scrollContainer = document.getElementById('main-content');
                            if (scrollContainer) {
                                scrollContainer.scrollTo({ top: 0, behavior: 'smooth' });
                            }
                        }
                    });
                });
                // ==========================================================

            } else if (similarStocks) {
                similarStocks.style.display = 'none';
            }
        }
        // ==========================================


        // --- RENDEROWANIE WIADOMOŚCI ---

        const newsList = document.getElementById('overview-news-list')!;
        if (currentNews && currentNews.length > 0) {
            let newsHtml = '';
            for (const item of currentNews) {
                // Bezpieczne parsowanie daty z formatu RSS
                const publishTime = new Date(item.pubDate);
                const dateStr = !isNaN(publishTime.getTime()) 
                    ? publishTime.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                    : '';

                // Zajawka - wyciągamy wyczyszczony opis
                const snippetHtml = item.description 
                    ? `<div style="font-size: 13px; color: var(--text-secondary); margin-bottom: 8px; line-height: 1.4; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; text-overflow: ellipsis;">
                           ${item.description}
                       </div>`
                    : '';

                newsHtml += `
                <div style="background: none; padding: 16px; border-radius: 8px; border: none; display: flex; flex-direction: column;">
                    <a href="${item.link}" target="_blank" style="color: var(--text-primary); font-weight: 600; text-decoration: none; font-size: 15px; display: block; margin-bottom: 6px;">
                        ${item.title}
                    </a>
                    ${snippetHtml}
                    <!-- margin-top: auto wypycha datę na sam dół kafelka -->
                    <div style="font-size: 12px; color: #5a5d66; font-weight: 500; margin-top: auto;">
                        Yahoo Finance ${dateStr ? '• ' + dateStr : ''}
                    </div>
                </div>`;
            }
            newsList.innerHTML = newsHtml;
        } else {
            newsList.innerHTML = '<div style="color: var(--text-secondary); font-size: 14px;">Brak najnowszych wiadomości dla tej spółki.</div>';
        }

        // Do wyliczenia historycznego P/E potrzebujemy EPS annual
        const columns = getAnnualColumns();
        const incomeData = processSecData(METRICS_MAP.income, columns);
        renderChart(incomeData, columns);
        return;
    }
    
    if (currentMainTab === 'indicators' || currentMainTab === 'statements' || currentMainTab === 'dividends') {
        periodToggle.style.display = 'block';
    } else {
        periodToggle.style.display = 'none';
    }
    // Dla pozostałych tabów (Statements, Indicators, itp.)
    overviewContainer.style.display = 'none';
    tableContainer.style.display = 'block';
    subTabs.style.display = currentMainTab === 'statements' ? 'flex' : 'none';

    const columns = currentPeriod === 'annual' ? getAnnualColumns() : getQuarterlyColumns();
    const metricsToUse = currentMainTab === 'statements' ? METRICS_MAP[currentTab] : METRICS_MAP[currentMainTab];
    
    // Zabezpieczenie przed brakiem definicji dla nowych pustych zakładek (macro)
    if (!metricsToUse) return; 

    // Wewnętrzne wyliczenia zachowujemy na oryginalnych kolumnach (dla bezpieczeństwa wskaźników)
    const tableData = processSecData(metricsToUse, columns);
    
    // =========================================================================
    // NOWE: Filtrujemy lata przed 2009 i odwracamy oś czasu (od lewej do prawej)
    // =========================================================================
    const displayColumns = columns
        .filter(col => parseInt(col.substring(0, 4)) >= 2009)
        .reverse();


    // =========================================================================
    // --- NOWA LOGIKA GENEROWANIA WIDOKU INDICATORS (ZASTĘPUJE STANDARDOWE RENDERY)
    // =========================================================================
    if (currentMainTab === 'indicators') {
        const chartWrapper = document.getElementById('chart-wrapper');
        if (chartWrapper) chartWrapper.style.display = 'none'; 

        // 1. P/E i P/BV z processSecData
                const valuationRows = tableData.filter(r => ['P/E Ratio', 'Normalized P/E Ratio', 'P/BV Ratio'].includes(r.label));

        
        // 2. Wszystkie pozostałe wskaźniki z wyodrębnionej funkcji calculateIndicators
        const calcInd = calculateIndicators(columns);

        // --- DODANY BLOK PIRAMIDY DUPONT ---
// =====================================================================
        // WIDOK 5-STEP DUPONT PYRAMID (DOKŁADNE ODWZOROWANIE Z EXCELA I DOPASOWANIE DO EKRANU)
        // =====================================================================
        if (isDupontViewActive) {
            // Wymuszamy 8 ostatnich okresów dla czytelności piramidy
            const dupontColumns = displayColumns.slice(-7);

            const getRows = (source: any[], labels: string[]) => labels.map(l => source.find(r => r.label === l)).filter(Boolean);

            // Główne wskaźniki na górze
            const roe = getRows(calcInd.profitability, ['Return on Equity']);
            
            // Poziom 2
            const netMargin = getRows(calcInd.profitability, ['Net Profit Margin']);
            const levEquity = getRows(calcInd.leverage, ['Total Asset to Equity']);
            const assetTurn = getRows(calcInd.assetUtilization, ['Asset Turnover']);

            // Kolumna A: Net Profit Margin (Rozbita na podkolumny 1 i 2)
            const ebtMargin = getRows(calcInd.profitability, ['EBT Margin']);
            const taxRev = getRows(calcInd.profitability, ['Tax % of Revenue']);
            const ebitMargin = getRows(calcInd.profitability, ['EBIT Margin']);
            const otherNonOp = getRows(calcInd.profitability, ['Other Non Operating Expense % of Revenue']);
            const ebitdaMargin = getRows(calcInd.profitability, ['EBITDA Margin']);
            const deprRev = getRows(calcInd.profitability, ['Depreciation % of Revenue']);
            const grossMargin = getRows(calcInd.profitability, ['Gross Margin']);
            const otherOpex = getRows(calcInd.profitability, ['Other Operating Expenses % of Revenue']);
            const sgaRev = getRows(calcInd.profitability, ['SG&A % of Revenue']);

            // Kolumna C: Asset Turnover (Prawa)
            const cashTurn = getRows(calcInd.assetUtilization, ['Cash Turnover']);
            const arTurn = getRows(calcInd.assetUtilization, ['A/R Turnover']);
            const invTurn = getRows(calcInd.assetUtilization, ['Inventory Turnover']);
            const ppeTurn = getRows(calcInd.assetUtilization, ['PPE Turnover (Capital Asset Turnover)']);

            // Dolne bloki analityczne
            const grow = getRows(calcInd.growth, ['Revenue Growth', 'EBITDA Growth', 'EBIT Growth', 'Net Income Growth', 'Total Asset Growth', 'Degree of Total Leverage', 'Degree of Operating Leverage', 'Degree of Financial Leverage']);
            const wc = getRows(calcInd.assetUtilization, ['Cash Days', 'A/R Days', 'Inventory Days', 'A/P Days', 'Cash Conversion Cycle / WC Funding Gap']);
            const levBottom = getRows(calcInd.leverage, ['Debt to Equity', 'Debt to EBITDA']).concat(getRows(calcInd.liquidity, ['Current', 'Quick', 'Interest Coverage']));

            // Funkcja pomocnicza do tworzenia pojedynczego boxa z tabelą
            const makeBox = (title: string, content: string, titleColor: string = 'var(--text-primary)', hideTitle: boolean = false) => {
                const header = hideTitle ? '' : `<div style="padding: 3px 6px; font-weight: 600; text-align: center; color: ${titleColor}; font-size: 10px; border-bottom: 1px dashed var(--border-color); text-transform: uppercase;">${title}</div>`;
                
                // Agresywne usuwanie przewijania z pojedynczych tabelek
                const cleanContent = content
                    .replace(/overflow-x:\s*auto;?/g, 'overflow-x: hidden;')
                    .replace(/margin-bottom:\s*8px;?/g, 'margin-bottom: 0;');

                return `
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 4px; overflow: hidden; display: flex; flex-direction: column;">
                    ${header}
                    <div style="flex: 1; display: flex; flex-direction: column; justify-content: top; padding: 1px;">
                        ${cleanContent}
                    </div>
                </div>`;
            };

            tableContainer.innerHTML = `
                <style>
                    /* Ekstremalna kompresja CSS wymuszająca zmieszczenie piramidy w oknie aplikacji */
                    .dupont-wrapper {
                        width: 100%;
                        display: flex;
                        flex-direction: column;
                        gap: 6px;
                        box-sizing: border-box;
                        /* Electron korzysta z Chromium, więc zoom zadziała idealnie redukując wymiary całego węzła */
                        zoom: 0.85; 
                    }
                    .dupont-wrapper .tv-table {
                        width: 100%;
                        margin: 0 !important;
                        table-layout: fixed; /* Zmusza 8 kolumn do równego podziału reszty miejsca */
                    }
                    .dupont-wrapper .tv-table th,
                    .dupont-wrapper .tv-table td {
                        padding: 2px !important;
                        font-size: 9px !important;
                        text-align: center !important;
                        letter-spacing: -0.3px;
                        white-space: nowrap;
                    }
                    /* Pierwsza kolumna z nazwami wskaźników */
                    .dupont-wrapper .tv-table td.sticky-col,
                    .dupont-wrapper .tv-table th.sticky-col {
                        width: 90px !important;
                        min-width: 90px !important;
                        max-width: 90px !important;
                        white-space: normal !important; /* Łamanie wierszy, żeby oszczędzić szerokość */
                        text-align: left !important;
                        line-height: 1.1 !important;
                        padding-left: 4px !important;
                        word-wrap: break-word;
                    }
                    /* Ukrywamy formatowanie tekstu "Wymaga ceny", aby oszczędzić miejsce */
                    .dupont-wrapper .tv-table span {
                        font-size: 8px !important;
                    }
                </style>

                <div class="dupont-wrapper">
                    
                    <!-- SZCZYT: ROE -->
                    <div style="align-self: center; width: 100%; max-width: 400px; margin-bottom: 2px;">
                        ${makeBox('Return on Equity', generateTableHTML(roe, dupontColumns), '#FFB300', true)}
                    </div>
                    
                    <!-- KRESKI ŁĄCZĄCE (Wizualizacja zależności) -->
                    <div style="display: flex; justify-content: center; width: 100%; margin-bottom: 4px;">
                        <div style="width: 58%; display: flex; justify-content: space-between; border-top: 1px dashed var(--border-color); height: 12px;">
                            <div style="border-left: 1px dashed var(--border-color); height: 100%;"></div>
                            <div style="border-left: 1px dashed var(--border-color); height: 100%;"></div>
                            <div style="border-right: 1px dashed var(--border-color); height: 100%;"></div>
                        </div>
                    </div>

                    <!-- POZIOM 1: Trzy główne filary ROE -->
                    <!-- flex: 2 dla lewej strony odpowiada za to, że mieszczą się tam idealnie 2 tabele -->
                    <div style="display: flex; width: 100%; gap: 6px; align-items: stretch;">
                        
                        <!-- A) LEWA KOLUMNA: Net Profit Margin -->
                        <div style="flex: 2; display: flex; flex-direction: column; align-items: center; gap: 4px;">
                            <div style="width: 100%; max-width: calc(50% - 2px);">
                                ${makeBox('Net Profit Margin', generateTableHTML(netMargin, dupontColumns), 'var(--text-primary)', true)}
                            </div>
                            <div style="height: 8px; border-left: 1px dashed var(--border-color);"></div>
                            
                            <!-- Rozbicie Net Profit Margin na EBT / Podatki itd. -->
                            <div style="display: flex; width: 100%; gap: 4px;">
                                <div style="flex: 1; display: flex; flex-direction: column; gap: 2px;">
                                    ${makeBox('EBT Margin', generateTableHTML(ebtMargin, dupontColumns), 'var(--text-primary)', true)}
                                    ${makeBox('EBIT Margin', generateTableHTML(ebitMargin, dupontColumns), 'var(--text-primary)', true)}
                                    ${makeBox('EBITDA Margin', generateTableHTML(ebitdaMargin, dupontColumns), 'var(--text-primary)', true)}
                                    ${makeBox('Gross Margin', generateTableHTML(grossMargin, dupontColumns), 'var(--text-primary)', true)}
                                </div>
                                <div style="flex: 1; display: flex; flex-direction: column; justify-content: flex-start; gap: 2px;">
                                    ${makeBox('Tax % of Revenue', generateTableHTML(taxRev, dupontColumns), 'var(--text-primary)', true)}
                                    ${makeBox('Other Non Operating Expense % of Revenue', generateTableHTML(otherNonOp, dupontColumns), 'var(--text-primary)', true)}
                                    ${makeBox('Depreciation % of Revenue', generateTableHTML(deprRev, dupontColumns), 'var(--text-primary)', true)}
                                    ${makeBox('Other Operating Expenses % of Revenue', generateTableHTML(otherOpex, dupontColumns), 'var(--text-primary)', true)}
                                    ${makeBox('SG&A % of Revenue', generateTableHTML(sgaRev, dupontColumns), 'var(--text-primary)', true)}
                                </div>
                            </div>
                        </div>

                        <!-- B) ŚRODKOWA KOLUMNA: Total Asset to Equity -->
                        <div style="flex: 1; display: flex; flex-direction: column; align-items: center;">
                            ${makeBox('Total Asset to Equity', generateTableHTML(levEquity, dupontColumns), 'var(--text-primary)', true)}
                        </div>

                        <!-- C) PRAWA KOLUMNA: Asset Turnover -->
                        <div style="flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px;">
                            ${makeBox('Asset Turnover', generateTableHTML(assetTurn, dupontColumns), 'var(--text-primary)', true)}
                            <div style="height: 8px; border-left: 1px dashed var(--border-color);"></div>
                            
                            <!-- Rozbicie Asset Turnover -->
                            <div style="display: flex; flex-direction: column; width: 100%; gap: 2px;">
                                ${makeBox('Cash Turnover', generateTableHTML(cashTurn, dupontColumns), 'var(--text-primary)', true)}
                                ${makeBox('A/R Turnover', generateTableHTML(arTurn, dupontColumns), 'var(--text-primary)', true)}
                                ${makeBox('Inventory Turnover', generateTableHTML(invTurn, dupontColumns), 'var(--text-primary)', true)}
                                ${makeBox('PPE Turnover', generateTableHTML(ppeTurn, dupontColumns), 'var(--text-primary)', true)}
                            </div>
                        </div>
                    </div>

                    <!-- Liniowe odcięcie sekcji dolnej -->
                    <div style="width: 100%; border-top: 1px solid var(--border-color); margin: 8px 0;"></div>

                    <!-- DOLNY RZĄD: Growth, WC, Leverage -->
                    <div style="display: flex; width: 100%; gap: 6px; align-items: stretch; padding-bottom: 12px;">
                        <div style="flex: 1; display: flex; flex-direction: column;">
                            ${makeBox('Growth Analysis', generateTableHTML(grow, dupontColumns))}
                        </div>
                        <div style="flex: 1; display: flex; flex-direction: column;">
                            ${makeBox('Working Capital Analysis', generateTableHTML(wc, dupontColumns))}
                        </div>
                        <div style="flex: 1; display: flex; flex-direction: column;">
                            ${makeBox('Leverage Analysis', generateTableHTML(levBottom, dupontColumns))}
                        </div>
                    </div>

                </div>
            `;
            return; // Przerwanie funkcji, aby nie renderować wykresów liniowych na dole dla tego widoku
        }

        const renderChartButtons = (sectionKey: string, activeLabel: string, rows: any[]) => {
            return rows.map(r => `
                <button class="toggle-btn ${activeLabel === r.label ? 'active' : ''}" 
                        onclick="window.switchIndChart('${sectionKey}', '${r.label.replace(/'/g, "\\'")}')">
                    ${r.label}
                </button>
            `).join('');
        };

        tableContainer.style.display = 'block';
        tableContainer.innerHTML = `
            <div style="display: flex; flex-direction: column; gap: 32px; margin-top: 10px;">
                <!-- Sekcja 0: Wycena (P/E oraz P/BV) -->
                <h3>Valuation</h3>
                <div style="padding: 16px;">
                    <div style="display: flex; gap: 8px; margin-bottom: 12px; justify-content: center; flex-wrap: wrap;">
                        ${renderChartButtons('valuation', activeValuationChart, valuationRows)}
                    </div>
                    <div style="height: 450px; width: 100%; position: relative; margin-bottom: 16px;">
                        <canvas id="ind-chart-valuation"></canvas>
                    </div>
                    ${generateTableHTML(valuationRows, displayColumns)}
                </div>

                <!-- Sekcja 1: Profitability and Return Ratios -->
                <h3>Profitability and Return Ratios</h3>
                <div style="padding: 16px;">
                    <div style="display: flex; gap: 8px; margin-bottom: 12px; justify-content: center; flex-wrap: wrap;">
                        ${renderChartButtons('profit', activeProfitChart, calcInd.profitability)}
                    </div>
                    <div style="height: 250px; width: 100%; position: relative; margin-bottom: 16px;">
                        <canvas id="ind-chart-profit"></canvas>
                    </div>
                    ${generateTableHTML(calcInd.profitability, displayColumns)}
                </div>

                <!-- Sekcja 2: Asset Utilization Ratios -->
                <h3>Asset Utilization Ratios</h3>
                <div style="padding: 16px;">
                    <div style="display: flex; gap: 8px; margin-bottom: 12px; justify-content: center; flex-wrap: wrap;">
                        ${renderChartButtons('assetUtil', activeAssetUtilChart, calcInd.assetUtilization)}
                    </div>
                    <div style="height: 250px; width: 100%; position: relative; margin-bottom: 16px;">
                        <canvas id="ind-chart-asset-util"></canvas>
                    </div>
                    ${generateTableHTML(calcInd.assetUtilization, displayColumns)}
                </div>

                <!-- Sekcja 3: Leverage Ratios -->
                <h3>Leverage Ratios</h3>
                <div style="padding: 16px;">
                    <div style="display: flex; gap: 8px; margin-bottom: 12px; justify-content: center; flex-wrap: wrap;">
                        ${renderChartButtons('leverage', activeLeverageChart, calcInd.leverage)}
                    </div>
                    <div style="height: 250px; width: 100%; position: relative; margin-bottom: 16px;">
                        <canvas id="ind-chart-leverage"></canvas>
                    </div>
                    ${generateTableHTML(calcInd.leverage, displayColumns)}
                </div>

                <!-- Sekcja 4: Liquidity Ratios -->
                <h3>Liquidity Ratios</h3>
                <div style="padding: 16px;">
                    <div style="display: flex; gap: 8px; margin-bottom: 12px; justify-content: center; flex-wrap: wrap;">
                        ${renderChartButtons('liquid', activeLiquidChart, calcInd.liquidity)}
                    </div>
                    <div style="height: 250px; width: 100%; position: relative; margin-bottom: 16px;">
                        <canvas id="ind-chart-liquid"></canvas>
                    </div>
                    ${generateTableHTML(calcInd.liquidity, displayColumns)}
                </div>

                <!-- Sekcja 5: Growth Trends -->
                <h3>Growth Trends</h3>
                <div style="padding: 16px;">
                    <div style="display: flex; gap: 8px; margin-bottom: 12px; justify-content: center; flex-wrap: wrap;">
                        ${renderChartButtons('growth', activeGrowthChart, calcInd.growth)}
                    </div>
                    <div style="height: 250px; width: 100%; position: relative; margin-bottom: 16px;">
                        <canvas id="ind-chart-growth"></canvas>
                    </div>
                    ${generateTableHTML(calcInd.growth, displayColumns)}
                </div>

                <!-- Sekcja pomocnicza: Other Financial Information (NOPAT, Invested Capital, Net Assets) -->
                <h3 style="margin-bottom: 0px;">Other Financial Information</h3>
                <div style="padding: 0 16px 16px 16px; margin-top: 0px;">
                    ${generateTableHTML(calcInd.otherFinancialInfo, displayColumns)}
                </div>
            </div>
        `;

        // --- 1. WYKRES DLA WYCENY (DZIENNY P/E i P/BV - bez zmian) ---
        const ctxValuation = document.getElementById('ind-chart-valuation') as HTMLCanvasElement;
        if (ctxValuation) {
            if (indChartValuation) indChartValuation.destroy();

            const dailyDataPoints: (number | null)[] = [];
            const dateLabels: string[] = [];
            const quarterlyDict: { time: number, value: number }[] = [];
            const qCols = getQuarterlyColumns();
            let chartMinTime: number | null = null;
            
            if (activeValuationChart === 'P/E Ratio') {
                const qIncomeData = processSecData(METRICS_MAP.income, qCols);
                const qDilutedRow = qIncomeData.find(r => r.label === 'Diluted') ?? qIncomeData.find(r => r.label === 'Basic');

                if (qDilutedRow) {
                    for (let i = 0; i < qCols.length; i++) {
                        let ttmSum = 0;
                        let valid = true;
                        for (let j = 0; j < 4; j++) {
                            if (i + j >= qCols.length) { valid = false; break; }
                            const val = qDilutedRow.values[qCols[i + j]];
                            if (val == null) { valid = false; break; }
                            ttmSum += Number(val);
                        }
                        if (valid) {
                            const col = qCols[i];
                            let targetTime = periodEndDates[col];
                            if (!targetTime) {
                                const year = parseInt(col.substring(0, 4));
                                const q = col.substring(5, 7);
                                let month = 11, day = 31;
                                if (q === 'Q1') { month = 2; day = 31; }
                                else if (q === 'Q2') { month = 5; day = 30; }
                                else if (q === 'Q3') { month = 8; day = 30; }
                                targetTime = new Date(year, month, day).getTime();
                            }
                            quarterlyDict.push({ time: targetTime + (45 * 86400000), value: ttmSum });
                        }
                    }
                }
            } else if (activeValuationChart === 'Normalized P/E Ratio') {
                const normData = getLatestNormalizedTtmEps();
                if (normData && normData.eps > 0) {
                    chartMinTime = normData.startTime;
                    quarterlyDict.push({ time: normData.startTime, value: normData.eps });
                }
            
            } else if (activeValuationChart === 'P/BV Ratio') {
                const qBalanceData = processSecData(METRICS_MAP.balance, qCols);
                const qIncomeData = processSecData(METRICS_MAP.income, qCols);
                const equityRow = qBalanceData.find(r => r.label === 'Total Shareholders Equity');
                const epsRow = qIncomeData.find(r => r.label === 'Diluted') ?? qIncomeData.find(r => r.label === 'Basic');
                const netIncomeRow = qIncomeData.find(r => r.label === 'Net Income');

                if (equityRow && epsRow && netIncomeRow) {
                    for (let i = 0; i < qCols.length; i++) {
                        const col = qCols[i];
                        const equity = equityRow.values[col];
                        const eps = epsRow.values[col];
                        const netIncome = netIncomeRow.values[col];
                        if (equity != null && eps != null && netIncome != null && eps !== 0) {
                            const sharesOutstanding = netIncome / eps;
                            if (sharesOutstanding !== 0) {
                                const bvps = equity / sharesOutstanding;
                                let targetTime = periodEndDates[col];
                                if (!targetTime) {
                                    const year = parseInt(col.substring(0, 4));
                                    const q = col.substring(5, 7);
                                    let month = 11, day = 31;
                                    if (q === 'Q1') { month = 2; day = 31; }
                                    else if (q === 'Q2') { month = 5; day = 30; }
                                    else if (q === 'Q3') { month = 8; day = 30; }
                                    targetTime = new Date(year, month, day).getTime();
                                }
                                quarterlyDict.push({ time: targetTime + (45 * 86400000), value: bvps });
                            }
                        }
                    }
                }
            }

            quarterlyDict.sort((a, b) => a.time - b.time);
            let currentFundamentalValue: number | null = null;
            let valIdx = 0;

            if (rawPriceData && rawPriceData.length > 0) {
                for (const quote of rawPriceData) {
                    if (!quote.date) continue;
                    const dateObj = new Date(quote.date);
                    const quoteTime = dateObj.getTime();

                    // Jeśli wybrano Normalized P/E Ratio, pokazujemy tylko ostatnie 3 miesiące
                    if (chartMinTime !== null && quoteTime < chartMinTime) continue;

                    const price = quote.close ?? quote.adjClose;

                    while (valIdx < quarterlyDict.length && quarterlyDict[valIdx].time <= quoteTime) {
                        currentFundamentalValue = quarterlyDict[valIdx].value;
                        valIdx++;
                    }

                    dateLabels.push(dateObj.toISOString().split('T')[0]);

                    if (currentFundamentalValue && currentFundamentalValue > 0 && price) {
                        const ratio = Number(price) / currentFundamentalValue;
                        dailyDataPoints.push(ratio > 0 && ratio < 500 ? ratio : null);
                    } else {
                        dailyDataPoints.push(null);
                    }
                }
            }

            let averageRatio = 0;
            const validRatios = dailyDataPoints.filter(val => val !== null) as number[];
            if (validRatios.length > 0) {
                averageRatio = validRatios.reduce((acc, val) => acc + val, 0) / validRatios.length;
            }
            const averageDataPoints = dailyDataPoints.map(() => averageRatio);
            const rowDef = valuationRows.find(r => r.label === activeValuationChart);
            const isPercent = rowDef?.format === 'percent';

            indChartValuation = new Chart(ctxValuation, {
                type: 'line',
                data: {
                    labels: dateLabels,
                    datasets: [
                        {
                            label: `${activeValuationChart} (Daily)`,
                            data: dailyDataPoints,
                            borderColor: '#2962FF',
                            backgroundColor: 'rgba(41, 98, 255, 0.1)',
                            borderWidth: 1.5,
                            pointRadius: 0,
                            fill: true,
                            spanGaps: false,
                        },
                        {
                            label: `Średnia (${isPercent ? averageRatio.toFixed(2) + '%' : averageRatio.toFixed(2)})`,
                            data: averageDataPoints,
                            borderColor: 'rgba(255, 82, 82, 0.8)',
                            borderWidth: 2,
                            borderDash: [5, 5],
                            pointRadius: 0,
                            fill: false,
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: {
                            display: true,
                            position: 'top',
                            labels: { usePointStyle: true, boxWidth: 8, color: 'var(--text-primary)' }
                        }
                    },
                    scales: {
                        x: { ticks: { maxTicksLimit: 10, color: 'var(--text-secondary)' }, grid: { display: false } },
                        y: { grid: { color: 'rgba(150, 150, 150, 0.1)' }, ticks: { color: 'var(--text-secondary)' } }
                    }
                }
            });
        }

        // --- WYKRESY DLA WSZYSTKICH 5 SEKCJI WSKAŹNIKÓW ---
        indChartProfit = drawIndicatorChart('ind-chart-profit', indChartProfit, activeProfitChart, calcInd.profitability, displayColumns, '#00E676');
        indChartAssetUtil = drawIndicatorChart('ind-chart-asset-util', indChartAssetUtil, activeAssetUtilChart, calcInd.assetUtilization, displayColumns, '#00B0FF');
        indChartLeverage = drawIndicatorChart('ind-chart-leverage', indChartLeverage, activeLeverageChart, calcInd.leverage, displayColumns, '#B388FF');
        indChartLiquid = drawIndicatorChart('ind-chart-liquid', indChartLiquid, activeLiquidChart, calcInd.liquidity, displayColumns, '#FF9100');
        indChartGrowth = drawIndicatorChart('ind-chart-growth', indChartGrowth, activeGrowthChart, calcInd.growth, displayColumns, '#FF5252');

        setTimeout(() => {
            document.querySelectorAll('.ind-table-wrapper').forEach(el => {
                el.scrollLeft = el.scrollWidth;
            });
        }, 50);

        return;
    }

    // --- ZABEZPIECZENIE: SPÓŁKI BEZ DYWIDEND ---
    if (currentMainTab === 'dividends' && (!rawDividendsData || rawDividendsData.length === 0)) {
        tableContainer.style.display = 'none';
        const chartWrapper = document.getElementById('chart-wrapper');
        if (chartWrapper) chartWrapper.style.display = 'none';
        
        // Renderuje komunikat o braku danych
        renderDividendHistoryTable();
        return; // Przerywa rysowanie górnego wykresu i głównej tabeli
    }

    // Do wyrysowania tabeli używamy danych zgodnie z wybranym okresem (Annual / Quarterly)
    renderCleanTable(tableData, displayColumns);

    let chartDataToRender = (currentMainTab === 'statements' || currentMainTab === 'dividends') 
        ? tableData 
        : processSecData(METRICS_MAP.income, columns);
    let chartColsToRender = displayColumns;

    // --- NOWE: Zawsze kwartalny wykres dla dywidend, nawet jeśli tabela jest w trybie Annual ---
    if (currentMainTab === 'dividends' && currentPeriod === 'annual') {
        const qColsAll = getQuarterlyColumns();
        chartColsToRender = qColsAll.filter(col => parseInt(col.substring(0, 4)) >= 2009).reverse();
        // Wymuszamy flagę forceQuarterlyLogic = true, aby TTM na wykresie nadal działał kwartalnie
        chartDataToRender = processSecData(METRICS_MAP.dividends, qColsAll, true);
    }

    renderChart(chartDataToRender, chartColsToRender);

    if (currentMainTab === 'dividends') {
        renderDividendHistoryTable();
    }

    // =========================================================================
    // NOWE: Automatyczne przewinięcie paska tabeli na sam koniec (do najnowszych lat)
    // =========================================================================
    setTimeout(() => {
        const tableContainerEl = document.getElementById('table-container');
        if (tableContainerEl) {
            tableContainerEl.scrollLeft = tableContainerEl.scrollWidth;
        }
        const chartScrollEl = document.getElementById('chart-scroll-area');
        if (chartScrollEl && (currentMainTab === 'statements' || currentMainTab === 'dividends')) {
            chartScrollEl.scrollLeft = chartScrollEl.scrollWidth;
        }
    }, 50);
}



// ZAKTUALIZOWANE OBLICZENIA W processSecData
function processSecData(metricsDef: MetricDef[], columns: string[], forceQuarterlyLogic: boolean = false) {
    const result: any[] = [];
    const rawData = rawSecData;

    // Funkcja pomocnicza zwracająca gotową, zsumowaną wartość R&D dla wskazanej kolumny
    const getResearchAndDevelopment = (col: string): number | null => {
        // 1. Sprawdzamy standardowe tagi z mapy dla R&D
        const rdDef = METRICS_MAP.income.find(m => m.label === 'Research and development');
        const reportedRd = rdDef ? extractValue(rdDef.tags, col) : null;
        
        if (reportedRd !== null) {
            return reportedRd;
        }
        
        // 2. Jeśli brak, sumujemy dwa składowe tagi
        const rdExcl = extractValue(['ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost'], col);
        const rdAcquired = extractValue(['ResearchAndDevelopmentAssetAcquiredOtherThanThroughBusinessCombinationWrittenOff'], col);

        if (rdExcl !== null || rdAcquired !== null) {
            return (rdExcl ?? 0) + (rdAcquired ?? 0);
        }
        
        return null;
    };

    // Funkcja pomocnicza zwracająca gotowe Total Operating Expenses (z fallbackiem na sumę R&D + SG&A)
    const getTotalOperatingExpenses = (col: string): number | null => {
        // 1. Sprawdzamy standardowe tagi zbiorcze z mapy
        const opexDef = METRICS_MAP.income.find(m => m.label === 'Total operating expenses');
        const reportedOpex = opexDef ? extractValue(opexDef.tags, col) : null;
        
        if (reportedOpex !== null) {
            return reportedOpex;
        }
        
        // 2. Jeśli brak zbiorczego tagu, sumujemy składowe (wykorzystując już gotową funkcję R&D)
        const rd = getResearchAndDevelopment(col) || 0;
        const sga = extractValue(['SellingGeneralAndAdministrativeExpense', 'GeneralAndAdministrativeExpense', 'SellingAndMarketingExpense'], col) || 0;
        
        const totalCalculated = rd + sga;
        return totalCalculated > 0 ? totalCalculated : null;
    };

        // Pomocnicza funkcja wydzielona do bezpośredniego pobierania wartości per kwartał / rok
    const getRawValue = (tags: string[], year: number, isQuarterly: boolean, quarterStr: string | null, forceYTD: boolean = false) => {
        for (const tag of tags) {
            const isPerShare = tag.toLowerCase().includes('pershare');
            const isShares = tag.toLowerCase().includes('shares');

            // Akcje w SEC mają jednostkę "shares", EPS "USD/shares", a bilans/wyniki "USD"
            const unitData = isShares
                ? (rawData[tag]?.units?.shares || rawData[tag]?.units?.['shares'])
                : isPerShare 
                    ? (rawData[tag]?.units?.['USD/shares'] || rawData[tag]?.units?.USD)
                    : (rawData[tag]?.units?.USD || rawData[tag]?.units?.['USD/shares']);
                
            if (unitData) {
                let items = unitData.filter((item: any) => {
                    // 1. Główne dopasowanie (poprawne raporty, dobrze działa dla firm jak Apple czy Nvidia)
                    if (item.fy === year) return true;
                    
                    // 2. Fallback na wypadek błędu SEC (jak w SPGI, gdzie 2024 dostało fy: 2025)
                    // Parametr 'frame' jednoznacznie i sztywno wiąże dane z rokiem kalendarzowym (CY).
                    if (item.frame) {
                        if (!isQuarterly && item.frame === `CY${year}`) {
                            return true;
                        }
                        if (isQuarterly && quarterStr) {
                            // CY2024Q3 (Income) lub CY2024Q3I (Instant - Balance Sheet)
                            if (item.frame === `CY${year}${quarterStr}` || item.frame === `CY${year}${quarterStr}I`) {
                                return true;
                            }
                        }
                    }

                    // 3. Ostatnia deska ratunku: twarde sprawdzanie faktycznych dat z raportu
                    if (!isQuarterly && item.start === `${year}-01-01` && item.end === `${year}-12-31`) {
                        return true;
                    }

                    return false;
                });
                
                if (!isQuarterly) {
                    items = items.filter((item: any) => {
                        if (item.form !== '10-K' && item.fp !== 'FY') return false;
                        if (item.start && item.end) {
                            const daysDiff = (new Date(item.end).getTime() - new Date(item.start).getTime()) / 86400000;
                            if (daysDiff < 300) return false; // Rok musi mieć ~365 dni
                        }
                        return true;
                    });
                } else {
                    items = items.filter((item: any) => {
                        if (quarterStr === 'Q4') {
                            const isBalanceTag = METRICS_MAP.balance.some(m => m.tags.includes(tag));
                            if (currentTab === 'balance' || isBalanceTag || currentMainTab !== 'statements') {
                                return item.form === '10-K' || item.fp === 'FY';
                            }
                            return item.fp === 'Q4';
                        }
                        return item.fp === quarterStr;
                    });

                    // Inteligentne filtrowanie po czasie trwania (duration)
                    if (items.length > 1) {
                        if (forceYTD) {
                            // Dla Cash Flow szukamy wartości narastających (YTD): Q1~90d, Q2~180d, Q3~270d
                            let targetDays = 90;
                            if (quarterStr === 'Q2') targetDays = 180;
                            if (quarterStr === 'Q3') targetDays = 270;
                            
                            const ytdItems = items.filter((item: any) => {
                                if (!item.start || !item.end) return false;
                                const daysDiff = (new Date(item.end).getTime() - new Date(item.start).getTime()) / 86400000;
                                return Math.abs(daysDiff - targetDays) <= 25; // Szeroka tolerancja
                            });
                            if (ytdItems.length > 0) items = ytdItems;
                        } else {
                            // Dla Income Statement preferujemy czysty kwartał (ok. 90 dni)
                            const discreteItems = items.filter((item: any) => {
                                if (!item.start || !item.end) return false;
                                const daysDiff = (new Date(item.end).getTime() - new Date(item.start).getTime()) / 86400000;
                                return daysDiff >= 80 && daysDiff <= 105;
                            });
                            if (discreteItems.length > 0) items = discreteItems;
                        }
                    }
                }

                if (items.length > 0) {
                    items.sort((a: any, b: any) => new Date(a.filed).getTime() - new Date(b.filed).getTime());
                    return items[items.length - 1].val; // Najświeższy raport
                }
            }
        }
        return null;
    };

    // --- NOWY, PRECYZYJNY SYSTEM SPLITÓW (OPARTY O YAHOO FINANCE I DATY SEC) ---
    // --- POPRAWIONY SYSTEM SPLITÓW (OPARTY O DATĘ ZŁOŻENIA RAPORTU FILED) ---
    const splitFactors: Record<string, number> = {};
    
    columns.forEach(col => {
        const isQuarterlyMode = col.includes('Q');
        const yearStr = col.substring(0, 4);
        const year = parseInt(yearStr);
        const quarterStr = isQuarterlyMode ? col.substring(5, 7) : null;
        
        let targetTime: number | null = null;
        let filingTime: number | null = null; // <-- Data złożenia raportu do SEC
        
        // Szukamy dat w danych SEC (NetIncomeLoss, ProfitLoss lub Assets)
        for (const tag of ['NetIncomeLoss', 'ProfitLoss', 'Assets']) {
            const unitData = rawData[tag]?.units?.USD;
            if (unitData) {
                // NOWA WERSJA (z uwzględnieniem parametru 'frame'):
                let items = unitData.filter((item: any) => {
                    if (item.fy === year) return true;
                    if (item.frame) {
                        if (!isQuarterlyMode && item.frame === `CY${year}`) return true;
                        if (isQuarterlyMode && quarterStr) {
                            if (item.frame === `CY${year}${quarterStr}` || item.frame === `CY${year}${quarterStr}I`) return true;
                        }
                    }
                    if (!isQuarterlyMode && item.start === `${year}-01-01` && item.end === `${year}-12-31`) return true;
                    return false;
                });

                if (isQuarterlyMode) {
                    items = items.filter((item: any) => item.fp === (quarterStr === 'Q4' ? 'FY' : quarterStr));
                } else {
                    items = items.filter((item: any) => item.fp === 'FY' || item.form === '10-K');
                }
                if (items.length > 0) {
                    items.sort((a: any, b: any) => new Date(a.filed).getTime() - new Date(b.filed).getTime());
                    const latestItem = items[items.length - 1];
                    targetTime = new Date(latestItem.end).getTime();
                    
                    if (latestItem.filed) {
                        filingTime = new Date(latestItem.filed).getTime();
                    }
                    break;
                }
            }
        }

        // Fallback dla braku danych w SEC
        if (!targetTime) {
            let month = 11, day = 31;
            if (quarterStr === 'Q1') { month = 2; day = 31; }
            else if (quarterStr === 'Q2') { month = 5; day = 30; }
            else if (quarterStr === 'Q3') { month = 8; day = 30; }
            targetTime = new Date(year, month, day).getTime();
        }

        periodEndDates[col] = targetTime; // Pozostaje do dopasowywania kursu akcji

        // Data odniesienia: faktyczna data złożenia raportu (lub fallback: koniec okresu + 45 dni)
        const referenceFilingTime = filingTime || (targetTime + (45 * 86400000));

        let cumulativeSplit = 1.0;
        if (rawSplitsData && rawSplitsData.length > 0) {
            for (const split of rawSplitsData) {
                const splitTime = (split.date instanceof Date) 
                    ? split.date.getTime() 
                    : (typeof split.date === 'number' ? split.date * 1000 : new Date(split.date).getTime());
                
                // Split przeliczamy WYŁĄCZNIE, gdy nastąpił PO publikacji danego raportu
                if (splitTime > referenceFilingTime) {
                    cumulativeSplit *= (split.numerator / split.denominator);
                }
            }
        }
        splitFactors[col] = cumulativeSplit;
    });

    // Główna funkcja ekstrakcji z wbudowaną dedukcją Q4 i Cash Flow
    const extractValue = (tags: string[], col: string) => {
        const isDividendTag = tags.some(t => t.toLowerCase().includes('dividend'));
        const isPerShareTag = tags.some(t => t.toLowerCase().includes('pershare'));

        // 1. DANE Z YAHOO (BEZ INGERENCJI SEC)
        if (isDividendTag && isPerShareTag && rawDividendsData && rawDividendsData.length > 0) {
            const isQuarterly = col.includes('Q');
            const yearStr = parseInt(col.substring(0, 4));
            
            let sum = 0;
            let found = false;
            
            for (const div of rawDividendsData) {
                const dDate = new Date(div.date);
                const dYear = dDate.getFullYear();
                
                if (isQuarterly) {
                    const quarterStr = col.substring(5, 7);
                    const month = dDate.getMonth() + 1; // 1-12
                    let dQuarter = '';
                    
                    if (month <= 3) dQuarter = 'Q1';
                    else if (month <= 6) dQuarter = 'Q2';
                    else if (month <= 9) dQuarter = 'Q3';
                    else dQuarter = 'Q4';
                    
                    if (dYear === yearStr && dQuarter === quarterStr) {
                        sum += div.amount;
                        found = true;
                    }
                } else {
                    if (dYear === yearStr) {
                        sum += div.amount;
                        found = true;
                    }
                }
            }
            return found ? sum : 0; 
        }

        // 2. DANE Z SEC (Dla całej reszty wskaźników)
        const isQuarterlyMode = col.includes('Q');
        const year = parseInt(col.substring(0, 4));
        const quarterStr = isQuarterlyMode ? col.substring(5, 7) : null;

        const isBalance = METRICS_MAP.balance.some(m => m.tags.some(t => tags.includes(t)));
        const isCashFlow = METRICS_MAP.cashflow.some(m => m.tags.some(t => tags.includes(t)));
        const isPerShare = tags.some(t => t.includes('PerShare')); 
        const isShares = tags.some(t => t.toLowerCase().includes('sharesoutstanding'));

        const getEffectiveValue = (tgs: string[], y: number, isQ: boolean, qStr: string | null, isCF: boolean) => {
            let v = getRawValue(tgs, y, isQ, qStr, isCF);
            const isEpsMetric = tgs.some(t => t.toLowerCase().includes('earningspershare'));
            
            if ((v === null || v === undefined) && isEpsMetric && currentLoadedTicker === 'V' && fallbackEpsData) {
                const fallbackKey = isQ ? `${y} ${qStr}` : `${y}`;
                const fallbackRecord = fallbackEpsData[fallbackKey];
                if (fallbackRecord) {
                    const isDiluted = tgs.some(t => t.toLowerCase().includes('diluted'));
                    v = isDiluted ? fallbackRecord.diluted : fallbackRecord.basic;
                }
            }
            return v;
        };

        let val = getEffectiveValue(tags, year, isQuarterlyMode, quarterStr, isCashFlow);

        if (isQuarterlyMode && !isBalance) {
            if (isCashFlow) {
                if (quarterStr === 'Q2') {
                    const q1 = getEffectiveValue(tags, year, true, 'Q1', true);
                    const q2ytd = getEffectiveValue(tags, year, true, 'Q2', true); 
                    if (q2ytd !== null && q1 !== null) val = q2ytd - q1;
                } 
                else if (quarterStr === 'Q3') {
                    const q2ytd = getEffectiveValue(tags, year, true, 'Q2', true); 
                    const q3ytd = getEffectiveValue(tags, year, true, 'Q3', true); 
                    if (q3ytd !== null && q2ytd !== null) val = q3ytd - q2ytd;
                } 
                else if (quarterStr === 'Q4') {
                    const fy = getEffectiveValue(tags, year, false, null, false); 
                    const q3ytd = getEffectiveValue(tags, year, true, 'Q3', true); 
                    if (fy !== null && q3ytd !== null) val = fy - q3ytd;
                }
            } else {
                // USUNIĘTO STARE HACKI DLA DYWIDEND. CZYSTY INCOME STATEMENT:
                if (quarterStr === 'Q4') {
                    const fy = getEffectiveValue(tags, year, false, null, false);
                    const q1 = getEffectiveValue(tags, year, true, 'Q1', false);
                    const q2 = getEffectiveValue(tags, year, true, 'Q2', false);
                    const q3 = getEffectiveValue(tags, year, true, 'Q3', false);

                    if (fy !== null && q1 !== null && q2 !== null && q3 !== null) {
                        if (isShares) {
                            const splitFY = splitFactors[`${year} Q4`] || 1.0;
                            const splitQ1 = splitFactors[`${year} Q1`] || 1.0;
                            const splitQ2 = splitFactors[`${year} Q2`] || 1.0;
                            const splitQ3 = splitFactors[`${year} Q3`] || 1.0;

                            const normFY = fy * splitFY;
                            const normQ1 = q1 * splitQ1;
                            const normQ2 = q2 * splitQ2;
                            const normQ3 = q3 * splitQ3;

                            const normQ4 = (4 * normFY) - (normQ1 + normQ2 + normQ3);
                            val = normQ4 / splitFY;
                        } else if (isPerShare) {
                            const splitFY = splitFactors[`${year} Q4`] || 1.0;
                            const splitQ1 = splitFactors[`${year} Q1`] || 1.0;
                            const splitQ2 = splitFactors[`${year} Q2`] || 1.0;
                            const splitQ3 = splitFactors[`${year} Q3`] || 1.0;

                            const normFY = fy / splitFY;
                            const normQ1 = q1 / splitQ1;
                            const normQ2 = q2 / splitQ2;
                            const normQ3 = q3 / splitQ3;
                            
                            let normQ4 = normFY - (normQ1 + normQ2 + normQ3);
                            val = normQ4 * splitFY;
                        } else {
                            val = fy - (q1 + q2 + q3);
                        }
                    } else if (isShares && fy !== null) {
                        val = fy; 
                    }
                }
            }
        }

        return val;
    };

    const getTTMValue = (tags: string[], colIndex: number) => {
        // Jeśli forceQuarterlyLogic jest true, ZAWSZE traktujemy dane jako kwartały i liczymy TTM (suma z 4)
        if (currentPeriod === 'annual' && !forceQuarterlyLogic) return extractValue(tags, columns[colIndex]);
        
        let ttmSum = 0;
        for (let i = 0; i < 4; i++) {
            if (!columns[colIndex + i]) return null; 
            const val = extractValue(tags, columns[colIndex + i]);
            if (val === null) return null;
            ttmSum += val;
        }
        return ttmSum;
    };

    const getClosestPrice = (targetTime: number | null) => {
        if (!rawPriceData || rawPriceData.length === 0 || !targetTime) return null;
        const lookupTime = targetTime + (45 * 86400000); 

        for (let i = rawPriceData.length - 1; i >= 0; i--) {
            const quote = rawPriceData[i];
            if (!quote || !quote.date) continue;
            if (new Date(quote.date).getTime() <= lookupTime) {
                return quote.close ?? quote.adjClose ?? null;
            }
        }
        return null;
    };

    // --- GŁÓWNA PĘTLA BUDUJĄCA WIERSZE ---
    for (const def of metricsDef) {
        if (def.style === 'empty' || def.style === 'header') {
            result.push({ label: def.label, style: def.style, format: def.format, values: {} });
            continue;
        }

        const values: Record<string, number | null> = {};
        
        columns.forEach((col, i) => {
            const isQuarterlyMode = col.includes('Q');
            const yearStr = col.substring(0, 4);
            const quarterStr = isQuarterlyMode ? col.substring(5, 7) : null;
            
            const splitFactor = splitFactors[col] || 1.0; 
            const prevCol = columns[i + 1];
            
            // 1. Złożone wskaźniki (Wymagające krzyżowych wyliczeń)
            // 1. Wskaźniki wyceny rynkowej i dywidend (pozostałe Indicators liczy funkcja calculateIndicators)
            if (def.label === 'P/E Ratio' || def.label === 'Normalized P/E Ratio' || def.label === 'P/BV Ratio' || def.label === 'Dividend Yield' || def.label === 'Payout Ratio') {
                const calc: any = {
                    netIncome: extractValue(['NetIncomeLoss', 'ProfitLoss'], col),
                    ttmNetIncome: getTTMValue(['NetIncomeLoss', 'ProfitLoss'], i),
                    equity: extractValue(['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'], col),
                    prevEquity: prevCol ? extractValue(['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'], prevCol) : null,
                    assets: extractValue(['Assets'], col),
                    prevAssets: prevCol ? extractValue(['Assets'], prevCol) : null,
                    liab: extractValue(['Liabilities'], col),
                    currAssets: extractValue(['AssetsCurrent'], col),
                    currLiab: extractValue(['LiabilitiesCurrent'], col),
                    prevCurrLiab: prevCol ? extractValue(['LiabilitiesCurrent'], prevCol) : null,
                    opIncome: extractValue(['OperatingIncomeLoss'], col),
                    ttmOpIncome: getTTMValue(['OperatingIncomeLoss'], i),
                    divPaid: extractValue(['PaymentsOfDividends', 'PaymentsOfDividendsCommonStock', 'DividendsCommonStock', 'Dividends', 'DividendsPaid'], col),
                    eps: extractValue(['EarningsPerShareDiluted', 'EarningsPerShareBasic'], col), 
                    // DPS kwartalny do tabeli wyciągany normalnie
                    dps: extractValue(['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid'], col), 
                    price: getClosestPrice(periodEndDates[col]) 
                };

                // NOWE: Fallback dla Amazona (i innych) brakuje 'Liabilities'
                if (calc.liab === null && calc.assets !== null && calc.equity !== null) {
                    calc.liab = calc.assets - calc.equity;
                }

                if (calc.eps !== null) calc.eps /= splitFactor;

                // --- Ręczne wyliczanie TTM Diluted EPS dla P/E ---
                let ttmEps: number | null = null;
                if (currentPeriod === 'annual') {
                    ttmEps = calc.eps;
                } else {
                    let sum = 0;
                    let valid = true;
                    for (let j = 0; j < 4; j++) {
                        const targetCol = columns[i + j];
                        if (!targetCol) { valid = false; break; }
                        const val = extractValue(['EarningsPerShareDiluted', 'EarningsPerShareBasic'], targetCol);
                        if (val === null) { valid = false; break; }
                        
                        const targetSplit = splitFactors[targetCol] || 1.0; 
                        sum += (val / targetSplit); 
                    }
                    ttmEps = valid ? sum : null;
                }
                calc.ttmEps = ttmEps;

                // --- NOWE: Ręczne wyliczanie TTM DPS dla Dividend Yield ---
                let ttmDps: number | null = null;
                if (currentPeriod === 'annual' && !forceQuarterlyLogic) {
                    ttmDps = calc.dps; // w widoku rocznym dps to po prostu zsumowany roczny yield z Yahoo
                } else {
                    let sum = 0;
                    let valid = true;
                    for (let j = 0; j < 4; j++) {
                        const targetCol = columns[i + j];
                        if (!targetCol) { valid = false; break; }
                        // Dywidenda z Yahoo jest już odgórnie ze splitami (nie musimy dzielić przez targetSplit)
                        const val = extractValue(['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid'], targetCol);
                        if (val === null) { valid = false; break; }
                        sum += val;
                    }
                    ttmDps = valid ? sum : null;
                }

                // Implementacja wskaźników
                if (def.label === 'P/E Ratio') {
                    values[col] = (calc.price && calc.ttmEps) ? calc.price / calc.ttmEps : null;
                } else if (def.label === 'Normalized P/E Ratio') {
                    // Wyświetlamy wyłącznie dla najnowszej aktywnej kolumny (okres TTM / ostatnie 3 mies.)
                    const latestActiveCol = columns.find(c => {
                        const rev = extractValue(['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'NetIncomeLoss'], c);
                        return rev !== null;
                    });

                    if (col === latestActiveCol) {
                        const normData = getLatestNormalizedTtmEps();
                        const latestPrice = rawPriceData && rawPriceData.length > 0
                            ? (rawPriceData[rawPriceData.length - 1].close ?? rawPriceData[rawPriceData.length - 1].adjClose)
                            : calc.price;

                        values[col] = (latestPrice && normData && normData.eps > 0)
                            ? Number(latestPrice) / normData.eps
                            : null;
                    } else {
                        values[col] = null;
                    }

                } else if (def.label === 'P/BV Ratio') {
                    if (calc.price && calc.equity && calc.netIncome && calc.eps && calc.eps !== 0) {
                        const sharesOutstanding = calc.netIncome / calc.eps;
                        values[col] = sharesOutstanding !== 0 ? calc.price / (calc.equity / sharesOutstanding) : null;
                    } else values[col] = null;
                } else if (def.label === 'Dividend Yield') {
                    // ZMIANA: Wyświetlamy Yield TYLKO wtedy, gdy w analizowanym okresie (np. Q4) faktycznie była dywidenda (calc.dps > 0)
                    values[col] = (calc.price && ttmDps && ttmDps > 0 && calc.dps && calc.dps > 0) ? (ttmDps / calc.price) * 100 : null;
                } else if (def.label === 'Payout Ratio') {
                    if (calc.divPaid !== null && calc.netIncome !== null && calc.netIncome !== 0) {
                        // Główna metoda: z raportu Cash Flow (Całkowite wypłacone dywidendy / Zysk netto)
                        values[col] = (Math.abs(calc.divPaid) / Math.abs(calc.netIncome)) * 100;
                    } else if (ttmDps !== null && calc.ttmEps !== null && calc.ttmEps !== 0) {
                        // Fallback 1: Z użyciem wyliczonego wcześniej TTM DPS (od Yahoo) i TTM EPS
                        values[col] = (ttmDps / Math.abs(calc.ttmEps)) * 100;
                    } else if (calc.dps !== null && calc.eps !== null && calc.eps !== 0) {
                        // Fallback 2: Bezpośrednie kwartalne/roczne wartości Per Share
                        values[col] = (calc.dps / Math.abs(calc.eps)) * 100;
                    } else {
                        values[col] = null;
                    }
                }
            }
            
            // 2. Proste metryki "Na Akcję" (Dzielone przez splitFactor)

            else if (def.label === 'EPS (Basic)' || def.label === 'Basic' || def.label === 'Diluted') {
                let rawVal = extractValue(def.tags, col);
                values[col] = rawVal !== null ? rawVal / splitFactor : null;
            }
            // 2b. Dywidendy (Z YAHOO) -> BEZ DZIELENIA, SĄ JUŻ SKORYGOWANE!
            else if (def.label === 'Dividend per Share') {
                let rawVal = extractValue(def.tags, col);
                values[col] = (rawVal && rawVal > 0) ? rawVal : null; 
            }
            // 2c. Liczba akcji (Mnożona przez splitFactor dla spójności z wyliczonym EPS)
            else if (def.format === 'shares') {
                const rawVal = extractValue(def.tags, col);
                values[col] = rawVal !== null ? rawVal * splitFactor : null;
            }
            // 3. Ręczne wyliczenie EBITDA / EBIT (Oparte o EBT i korektę finansową)
            // 3. Ręczne wyliczenie EBITDA / EBIT (Oparte o EBT i korektę finansową)
            else if (def.label === 'EBITDA' || def.label === 'Operating income (EBIT)') {
                let effectiveEbit = extractValue(['OperatingIncomeLoss'], col);
                
                if (effectiveEbit === null) {
                    // Najdokładniejsza metoda dla nietypowych Opexów: 
                    // EBIT = Income Before Tax (EBT) + Interest Expense - Other Nonoperating Income/Expense
                    const ebtTags = METRICS_MAP.income.find(m => m.label === 'Earnings Before Taxes')?.tags || [];
                    const ebt = extractValue(ebtTags, col);
                    
                    // SPRAWDZENIE SEKTORA (Dla banków odsetki to koszt operacyjny, nie finansowy)
                    const isFinancial = currentQuoteInfo && currentQuoteInfo.sector === 'Financial Services';
                    
                    const interest = isFinancial 
                        ? 0 // Wyłączamy korektę odsetkową dla banków
                        : (extractValue(['InterestExpense', 'InterestExpenseDebt', 'InterestExpenseNet'], col) || 0);
                        
                    const otherNonOp = extractValue(['OtherNonoperatingIncomeExpense'], col) || 0;
                    
                    if (ebt !== null) {
                        effectiveEbit = (ebt + interest) - otherNonOp;
                    } else {
                        // Awaryjny fallback ostateczny (Gross Profit - Total Opex)
                        const grossProfit = extractValue(['GrossProfit', 'GrossMargin'], col);
                        const totalOpex = getTotalOperatingExpenses(col) || 0;
                        effectiveEbit = grossProfit !== null ? grossProfit - totalOpex : null;
                    }
                }

                // Przypisanie wyniku do odpowiedniego wiersza
                if (def.label === 'Operating income (EBIT)') {
                    values[col] = effectiveEbit;
                } else {
                    const depreciation = extractValue(['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'Depreciation'], col) || 0;
                    values[col] = effectiveEbit !== null ? (effectiveEbit + depreciation) : null;
                }
            }
            // ręczne wyliczanie total operating expenses
            // --- RĘCZNE WYLICZENIE TOTAL OPERATING EXPENSES ---
            else if (def.label === 'Total operating expenses') {
                values[col] = getTotalOperatingExpenses(col);
            }
            // --- NOWA LOGIKA DLA KOSZTÓW I ZYSKU BRUTTO ---
            else if (def.label === 'Cost of Goods Sold') {
                const cost = extractValue(def.tags, col);
                if (cost !== null) {
                    values[col] = cost;
                } else {
                    // Obejście dla firm usługowych/platform (np. Booking od 2020, Mastercard),
                    // które w ogóle nie raportują kosztów uzyskania przychodu (COGS).
                    // Jeśli raportują Revenue, uznajemy Cost of revenue = 0.
                    const revTags = METRICS_MAP.income.find(m => m.label === 'Revenue')?.tags || [];
                    const rev = extractValue(revTags, col);
                    values[col] = (rev !== null) ? 0 : null;
                }
            }
            else if (def.label === 'Gross Profit') {
                const reportedGross = extractValue(def.tags, col);
                if (reportedGross !== null) {
                    values[col] = reportedGross; 
                } else {
                    const revTags = METRICS_MAP.income.find(m => m.label === 'Revenue')?.tags || [];
                    const costTags = METRICS_MAP.income.find(m => m.label === 'Cost of Goods Sold')?.tags || [];
                    
                    const rev = extractValue(revTags, col);
                    const cost = extractValue(costTags, col);
                    
                    // Jeśli mamy Revenue, ale brakuje Cost (wymuszone 0), Gross Profit = Revenue
                    if (rev !== null) {
                        values[col] = rev - (cost || 0);
                    } else {
                        values[col] = null;
                    }
                }
            }
            // 5b. Ręczne wyliczanie "Income before income tax" (np. dla Oracle od 2019)
            else if (def.label === 'Earnings Before Taxes') {
                const reportedEbt = extractValue(def.tags, col);
                if (reportedEbt !== null) {
                    values[col] = reportedEbt;
                } else {
                    // Jeśli firma używa własnego "extension tag", obliczamy matematycznie: Net Income + Taxes
                    const netIncomeTags = METRICS_MAP.income.find(m => m.label === 'Net Income')?.tags || [];
                    const taxTags = METRICS_MAP.income.find(m => m.label === 'Provision for Taxes')?.tags || [];
                    
                    const netInc = extractValue(netIncomeTags, col);
                    const taxes = extractValue(taxTags, col);
                    
                    if (netInc !== null) {
                        values[col] = netInc + (taxes || 0);
                    } else {
                        values[col] = null;
                    }
                }
            }
            else if (def.label === 'Revenue') {
                const reportedRev = extractValue(def.tags, col);
                
                if (reportedRev !== null) {
                    values[col] = reportedRev; 
                } else {
                    const nonInterest = extractValue(['NoninterestIncome', 'FeesAndCommissions'], col) || 0;
                    const netInterest = extractValue(['InterestIncomeExpenseNet', 'NetInterestIncome'], col) || 0;
                    
                    const totalCalculated = nonInterest + netInterest;
                    
                    if (totalCalculated !== 0) {
                        values[col] = totalCalculated;
                    } else {
                        values[col] = null;
                    }
                }
            }
            // 6. Total Liabilities 
            else if (def.label === 'Total Liabilities') {
                const reportedLiab = extractValue(def.tags, col);
                if (reportedLiab !== null) {
                    values[col] = reportedLiab;
                } else {
                    // Czasem zamiast Assets używają 'LiabilitiesAndStockholdersEquity'
                    const assets = extractValue(['Assets', 'LiabilitiesAndStockholdersEquity'], col);
                    const equity = extractValue(['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'], col);
                    
                    if (assets !== null && equity !== null) {
                        values[col] = assets - equity;
                    } else {
                        values[col] = null;
                    }
                }
            }
            // 7. Total non-current assets
            else if (def.label === 'Total Non-Current Assets') {
                const reportedNonCurrent = extractValue(def.tags, col);
                if (reportedNonCurrent !== null) {
                    values[col] = reportedNonCurrent;
                } else {
                    const currentAssets = extractValue(['AssetsCurrent'], col) || 0;
                    const totalAssets = extractValue(['Assets'], col);
                    
                    if (totalAssets !== null) {
                        values[col] = totalAssets - currentAssets;
                    } else {
                        values[col] = null;
                    }
                }
            }
            
            // 7. Total non-current liabilities
            else if (def.label === 'Total Non-Current Liabilities') {
                const reportedNonCurrentLiab = extractValue(def.tags, col);
                if (reportedNonCurrentLiab !== null) {
                    values[col] = reportedNonCurrentLiab;
                } else {
                    // Prawidłowe tagi XBRL z taksonomii SEC
                    const currentLiab = extractValue(['LiabilitiesCurrent'], col) || 0;
                    let totalLiab = extractValue(['Liabilities'], col);
                    
                    // Fallback dla Total Liabilities (np. AMZN), gdy brakuje bezpośredniego tagu 'Liabilities'
                    if (totalLiab === null) {
                        const assets = extractValue(['Assets', 'LiabilitiesAndStockholdersEquity'], col);
                        const equity = extractValue(['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'], col);
                        if (assets !== null && equity !== null) {
                            totalLiab = assets - equity;
                        }
                    }
                    
                    if (totalLiab !== null) {
                        values[col] = totalLiab - currentLiab;
                    } else {
                        values[col] = null;
                    }
                }
            }
            // --- NOWY BLOK DLA FREE CASH FLOW ---
            else if (def.label === 'Free Cash Flow') {
                // Pobieramy Operating Cash Flow
                const opCashFlow = extractValue(['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'], col);
                // Pobieramy CapEx
                const capEx = extractValue(['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'], col);
                
                if (opCashFlow !== null) {
                    // W XBRL 'PaymentsToAcquire...' zazwyczaj są dodatnie (jako wydane środki). 
                    // Dla pełnego bezpieczeństwa odejmujemy ich wartość bezwzględną z przepływów operacyjnych.
                    const capExValue = capEx !== null ? Math.abs(capEx) : 0;
                    values[col] = opCashFlow - capExValue;
                } else {
                    values[col] = null;
                }
            }
            // --- NOWY BLOK DLA RESEARCH AND DEVELOPMENT ---
            else if (def.label === 'Research and development') {
                    values[col] = getResearchAndDevelopment(col);
                }
            else if (def.label === 'Normalized Income') {
                if (!rawNormalizedIncomeData) {
                    values[col] = null;
                } else {
                    const vals = isQuarterlyMode
                        ? rawNormalizedIncomeData.quarterlyValues
                        : rawNormalizedIncomeData.annualValues;

                    // Znajdujemy indeks najnowszego okresu, dla którego spółka ma już dane w tabeli (np. 2025 lub 2026 Q3)
                    const latestActiveIdx = columns.findIndex(c => {
                        const rev = extractValue(['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'NetIncomeLoss'], c);
                        return rev !== null;
                    });

                    if (latestActiveIdx !== -1 && vals.length > 0 && i >= latestActiveIdx) {
                        const offsetFromLatest = i - latestActiveIdx; // 0 = najnowszy okres, 1 = poprzedni, itd.
                        const yahooIdx = (vals.length - 1) - offsetFromLatest;
                        values[col] = yahooIdx >= 0 ? vals[yahooIdx] : null;
                    } else {
                        values[col] = null;
                    }
                }
            }
            else if (def.label === 'Normalized Income (TTM)') {
                const latestActiveCol = columns.find(c => {
                    const rev = extractValue(['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'NetIncomeLoss'], c);
                    return rev !== null;
                });

                values[col] = (col === latestActiveCol && rawNormalizedIncomeData)
                    ? rawNormalizedIncomeData.ttm
                    : null;
            }

            // 7. Standardowe zyski i przychody bazowe
            else {
                values[col] = extractValue(def.tags, col);
            }
        });
        
        const finalFormat = def.format === 'missing_price' ? (def.label === 'Dividend Yield' ? 'percent' : 'ratio') : (def.format || 'currency');
        result.push({ label: def.label, style: def.style, format: finalFormat, values });
    }


    const sgaRow = result.find(r => r.label === 'Sales, general and administrative');
    if (sgaRow) {
        // Sprawdzamy, czy w którymkolwiek roku/kwartale występuje wartość różna od null
        const hasSgaData = Object.values(sgaRow.values).some(v => v !== null && v !== undefined);

        if (hasSgaData) {
            // Mamy zbiorcze SG&A -> ukrywamy rozbite podkategorie
            return result.filter(r => r.label !== 'General and administrative' && r.label !== 'Sales and marketing');
        } else {
            // SG&A jest puste -> ukrywamy zbiorcze SG&A i wyświetlamy dwie podkategorie
            return result.filter(r => r.label !== 'Sales, general and administrative');
        }
    }

    return result;
}

// FORMATOWANIE W ZALEŻNOŚCI OD TYPU DANYCH
function renderCleanTable(data: any[], columns: string[]) {
    const container = document.getElementById('table-container');
    if (!container) return;

    // Dodano getRatioTooltipCSS() przed tagiem table
    let html = `${getRatioTooltipCSS()}
        <table class="tv-table">
        <thead>
            <tr>
                <th class="sticky-col"></th>
                ${columns.map(col => `<th>${col}</th>`).join('')}
            </tr>
        </thead>
        <tbody>`;

    for (const row of data) {
        if (row.style === 'empty') {
            // Oddzielna zamrożona komórka z lewej, utrzymująca ciągłość szarego tła
            html += `<tr class="row-empty"><td class="sticky-col"></td><td colspan="${columns.length}"></td></tr>`;
            continue;
        }

        let trClass = row.style === 'total' ? 'row-total' : '';
        let tdClass = 'sticky-col';
        if (row.style === 'sub') tdClass += ' row-sub';
        if (row.style === 'header') tdClass += ' row-header-text';

        // --- DODANO: Generowanie etykiety z tooltipem ---
        const formulaHtml = getFormulaTooltip(row.label);
        const labelHtml = (row.style !== 'header' && formulaHtml) 
            ? `<div class="ratio-tooltip-container">${row.label}${formulaHtml}</div>` 
            : row.label;

        html += `<tr class="${trClass}"><td class="${tdClass}">${labelHtml}</td>`; // ZMIANA NA labelHtml
        
        columns.forEach(col => {
            if (row.style === 'header') {
                html += `<td></td>`;
            } else {
                const val = row.values[col];
                let displayVal = '';
                
                if (row.format === 'missing_price') displayVal = '<span style="color: #aaa; font-size: 11px;">Wymaga ceny</span>';
                else if (val !== null && val !== undefined) displayVal = formatTypedValue(val, row.format);
                else displayVal = '—';
                
                html += `<td>${displayVal}</td>`;
            }
        });
        
        html += `</tr>`;
    }

    html += `</tbody></table>`;
    container.innerHTML = html;
}

function formatTypedValue(value: number, format: ValueFormat): string {
    if (value === 0) return '0';
    if (format === 'decimal') return value.toFixed(2);
    if (format === 'percent') return value.toFixed(2) + '%';
    if (format === 'ratio') return value.toFixed(2);

    if (format === 'shares') {
        const absVal = Math.abs(value);
        if (absVal >= 1.0e6) {
            // Prezentacja w milionach z dokładnością do 2 miejsc po przecinku
            return (absVal / 1.0e6).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 });
        }
        return absVal.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    }

    // format: currency
    const isNegative = value < 0;
    const absVal = Math.abs(value);
    let formatted = '';
    
    if (absVal >= 1.0e6) {
        formatted = (absVal / 1.0e6).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    } else {
        formatted = absVal.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    }
    
    return isNegative ? `(${formatted})` : formatted;
}

function renderChart(tableData: any[], columns: string[]) {
    const ctx = document.getElementById('financial-chart') as HTMLCanvasElement;
    if (!ctx) return;

    const chartWrapper = document.getElementById('chart-wrapper')!;
    chartWrapper.style.display = 'block';

    // Odbieramy głównemu wrapperowi scrollowanie (żeby legenda stała w miejscu)
    chartWrapper.style.overflowX = 'hidden'; 
    chartWrapper.style.position = 'relative';

    // 1. KONTENER NA ZAMROŻONĄ LEGENDĘ (HTML)
    let legendContainer = document.getElementById('custom-chart-legend');
    if (!legendContainer) {
        legendContainer = document.createElement('div');
        legendContainer.id = 'custom-chart-legend';
        legendContainer.style.display = 'flex';
        legendContainer.style.justifyContent = 'center';
        legendContainer.style.flexWrap = 'wrap';
        legendContainer.style.gap = '16px';
        legendContainer.style.marginBottom = '12px'; // Odstęp legendy od wykresu
        
        // Wstawiamy na sam szczyt chart-wrappera
        chartWrapper.insertBefore(legendContainer, chartWrapper.firstChild);
    }
    legendContainer.innerHTML = ''; // Czyścimy przy każdym odświeżeniu

    // 2. KONTENER Z PASKIEM PRZEWIJANIA 
    let scrollArea = document.getElementById('chart-scroll-area');
    if (!scrollArea) {
        scrollArea = document.createElement('div');
        scrollArea.id = 'chart-scroll-area';

        // TUTAJ DODAJEMY WYSOKOŚĆ:
        scrollArea.style.height = 'calc(100% - 40px)'; // 100% wysokości minus miejsce na legendę
        scrollArea.style.minHeight = '350px';          // Bezpiecznik (ustaw np. na 350px lub 400px)
        scrollArea.style.paddingBottom = '10px';
        chartWrapper.insertBefore(scrollArea, legendContainer.nextSibling);
    }

    // 3. ELASTYCZNY KONTENER NA CANVAS
    let innerContainer = document.getElementById('chart-inner-container');
    if (!innerContainer) {
        innerContainer = document.createElement('div');
        innerContainer.id = 'chart-inner-container';
        innerContainer.style.position = 'relative';
        innerContainer.style.height = '100%'; 

        scrollArea.appendChild(innerContainer);
        innerContainer.appendChild(ctx);
    }

    // Zmiana szerokości w zależności od ilości danych na wykresie
    // Zmiana szerokości w zależności od ilości danych na wykresie
    if (currentMainTab === 'statements' || currentMainTab === 'dividends') {
        // Dla dywidend pokazujemy 30 słupków na ekranie, dla sprawozdań pozostawiamy 10
        const visibleItemsCount = currentMainTab === 'dividends' ? 30 : 10;
        const widthPercent = Math.max(100, (columns.length / visibleItemsCount) * 100);
        
        innerContainer.style.width = `${widthPercent}%`;
        scrollArea.style.overflowX = 'auto';
        scrollArea.style.overflowY = 'hidden';
    } else {
        innerContainer.style.width = '100%';
        scrollArea.style.overflowX = 'hidden';
    }


    if (chartInstance) {
        chartInstance.destroy();
    }


    // ============================================================
    // 1. OVERVIEW
    // ============================================================
    if (currentMainTab === 'overview') {
        const prices: number[] = [];
        const volumes: number[] = [];
        const pes: (number | null)[] = [];
        const labels: string[] = [];

        // --- NOWE: Dynamiczne budowanie ścieżki TTM EPS dla wysoce precyzyjnych wykresów ---
        const quarterlyEpsDict: { time: number, ttmEps: number }[] = [];
        const qCols = getQuarterlyColumns();
        const qIncomeData = processSecData(METRICS_MAP.income, qCols);
        const qDilutedRow = qIncomeData.find(r => r.label === 'Diluted') ?? qIncomeData.find(r => r.label === 'Basic');


        if (qDilutedRow) {
            for (let i = 0; i < qCols.length; i++) {
                let ttmSum = 0;
                let valid = true;
                for (let j = 0; j < 4; j++) {
                    if (i + j >= qCols.length) { valid = false; break; }
                    const val = qDilutedRow.values[qCols[i + j]];
                    if (val == null) { valid = false; break; }
                    ttmSum += Number(val);
                }
                if (valid) {
                    const col = qCols[i];
                    let targetTime = periodEndDates[col];
                    
                    if (!targetTime) {
                        const year = parseInt(col.substring(0, 4));
                        const q = col.substring(5, 7);
                        let month = 11, day = 31;
                        if (q === 'Q1') { month = 2; day = 31; }
                        else if (q === 'Q2') { month = 5; day = 30; }
                        else if (q === 'Q3') { month = 8; day = 30; }
                        targetTime = new Date(year, month, day).getTime();
                    }
                    
                    const dateNum = targetTime + (45 * 86400000);
                    quarterlyEpsDict.push({ time: dateNum, ttmEps: ttmSum });
                }
            }
            quarterlyEpsDict.sort((a, b) => a.time - b.time);
        }


        let currentTtmEps: number | null = null;
        let epsIdx = 0;

        if (rawPriceData && rawPriceData.length > 0) {
            for (const quote of rawPriceData) {
                if (!quote.date) continue;
                const dateObj = new Date(quote.date);
                const quoteTime = dateObj.getTime();
                
                const price = quote.close ?? quote.adjClose;
                const volume = quote.volume ?? 0;

                if (price == null || !Number.isFinite(Number(price))) continue;

                const numericPrice = Number(price);
                const numericVolume = Number(volume) || 0;

                labels.push(dateObj.toISOString().split('T')[0]);
                prices.push(numericPrice);
                volumes.push(numericVolume);

                // Zaktualizuj aktualny TTM EPS, płynnie podążając za upływem czasu (jak w indicators)
                while (epsIdx < quarterlyEpsDict.length && quarterlyEpsDict[epsIdx].time <= quoteTime) {
                    currentTtmEps = quarterlyEpsDict[epsIdx].ttmEps;
                    epsIdx++;
                }

                // Kalkulacja identyczna jak w Indicators
                if (currentTtmEps && currentTtmEps > 0 && price) {
                    const dailyPE = Number(price) / currentTtmEps;
                    if (dailyPE > 0 && dailyPE < 500) {
                        pes.push(dailyPE);
                    } else {
                        pes.push(null); // Zachowujemy null dla spójności osi X w overview (nie psuje Price i Volume)
                    }
                } else {
                    pes.push(null);
                }
            }
        }

        const maxVolume = Math.max(...volumes, 1);
        const maxPrice = Math.max(...prices, 1);
        const volumeHeight = maxPrice * 0.66; 

        const normalizedVolumes = volumes.map(volume => {
            return (volume / maxVolume) * volumeHeight;
        });

        chartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        type: 'line',
                        label: 'Price ($)',
                        data: prices,
                        borderColor: '#3CD859',
                        backgroundColor: (context: any) => {
                            const chart = context.chart;
                            const { ctx, chartArea, scales } = chart;
                            if (!chartArea || !scales['yPrice']) return null; 
                            
                            const yAxis = scales['yPrice'];
                            const gradient = ctx.createLinearGradient(0, yAxis.top, 0, yAxis.bottom);
                            
                            gradient.addColorStop(0, 'rgba(60, 216, 89, 0.4)');
                            gradient.addColorStop(1, 'rgba(60, 216, 89, 0)');  
                            
                            return gradient;
                        },
                        yAxisID: 'yPrice',
                        pointRadius: 0,
                        borderWidth: 2,
                        fill: true,
                        order: 1,
                        tension: 0.2,            
                        borderJoinStyle: 'round'  
                    },
                    {
                        type: 'bar',
                        label: 'Volume',
                        data: normalizedVolumes,
                        yAxisID: 'yPrice',
                        backgroundColor: 'rgba(150, 150, 150, 0.25)',
                        borderWidth: 0,
                        barPercentage: 1.0,
                        categoryPercentage: 1.0,
                        order: 2,
                    },
                    {
                        type: 'line',
                        label: 'P/E Ratio',
                        data: pes,
                        borderColor: 'rgba(39, 186, 245, 1)',
                        backgroundColor: 'rgba(41, 98, 255, 0.0)',
                        yAxisID: 'yPE',
                        pointRadius: 0,
                        borderWidth: 1.5,
                        spanGaps: false,
                        fill: true,
                        order: 3,
                        tension: 0.2,
                        borderJoinStyle: 'round'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    tooltip: {
                        position: 'nearest',
                        callbacks: {
                            label: function(context: any) {
                                const datasetLabel = context.dataset.label;
                                if (datasetLabel === 'Volume') {
                                    const index = context.dataIndex;
                                    const originalVolume = volumes[index] ?? 0;
                                    return 'Volume: ' + originalVolume.toLocaleString('en-US');
                                }
                                if (datasetLabel === 'Price ($)') {
                                    return 'Price: $' + Number(context.parsed.y).toFixed(2);
                                }
                                if (datasetLabel === 'P/E Ratio') {
                                    if (context.parsed.y == null) return 'P/E: brak danych';
                                    return 'P/E: ' + Number(context.parsed.y).toFixed(2);
                                }
                                return datasetLabel + ': ' + context.parsed.y;
                            }
                        }
                    },
                    legend: { display: false } // ZABRONIONA NATYWNA LEGENDA
                },
                scales: {
                    x: { ticks: { maxTicksLimit: 10 } },
                    yPE: {
                        type: 'linear',
                        position: 'left',
                        stack: 'mainStack',
                        stackWeight: 1,
                        title: { display: true, text: 'P/E Ratio' },
                        grid: { color: 'rgba(150, 150, 150, 0.2)' }
                    },
                    yPrice: {
                        type: 'linear',
                        position: 'left',
                        stack: 'mainStack',
                        stackWeight: 2,
                        title: { display: true, text: 'Price ($)' },
                        grid: { color: 'rgba(150, 150, 150, 0.2)' }
                    }
                }
            }
        });
    }
    // ============================================================
    // 2. INDICATORS
    // ============================================================
// ============================================================
    // 2. INDICATORS
    // ============================================================

    // ============================================================
    // 3. STATEMENTS
    // ============================================================
// ============================================================
    // 3. STATEMENTS & DIVIDENDS
    // ============================================================
    else {
        const chartLabels = [...columns];
        let datasets: any[] = [];
        let yScaleOptions: any = {
            ticks: {
                color: 'var(--text-secondary)',
                callback: function(value: any) {
                    if (value >= 1.0e9 || value <= -1.0e9) return ((value / 1.0e9).toFixed(1) + 'B');
                    if (value >= 1.0e6 || value <= -1.0e6) return ((value / 1.0e6).toFixed(1) + 'M');
                    return value;
                }
            },
            grid: {
                color: 'rgba(150, 150, 150, 0.1)'
            }
        };

        // Tworzymy dynamiczne osie (pozwala to na dołożenie prawej osi Y dla Yield)
        let chartScales: any = {
            x: { grid: { display: false }, ticks: { color: 'var(--text-secondary)' } },
            y: yScaleOptions
        };

        const getRowValues = (labelToFind: string) => {
            const row = tableData.find(r => r.label === labelToFind);
            return chartLabels.map(col => row?.values[col] ?? null);
        };

        // --- SPECJALNY WIDOK DLA ZAKŁADKI DYWIDEND ---
        if (currentMainTab === 'dividends') {
            const dpsData = getRowValues('Dividend per Share');
            const yieldData = getRowValues('Dividend Yield');

            datasets = [
                { 
                    type: 'bar',
                    label: 'Dividend per Share', 
                    data: dpsData, 
                    backgroundColor: '#448AFF', 
                    borderRadius: 2,
                    yAxisID: 'y', 
                    order: 2,
                    categoryPercentage: 1.0, 
                    barPercentage: 0.95
                },
                { 
                    type: 'line',
                    label: 'Dividend Yield', 
                    data: yieldData, 
                    borderColor: '#FF9100', 
                    backgroundColor: '#FF9100',
                    borderWidth: 2,
                    pointRadius: 4, 
                    pointBackgroundColor: '#FF9100',
                    fill: false,
                    yAxisID: 'yYield', // Przypisane do nowej, prawej osi
                    order: 1
                }
            ];

            // Formatowanie lewej osi Y jako waluty ($)
            yScaleOptions.ticks.callback = function(value: any) {
                return '$' + value.toFixed(4);
            };

            // Dodanie prawej osi Y dla Yield (w procentach)
            chartScales.yYield = {
                type: 'linear',
                display: true,
                position: 'right',
                grid: { display: false },
                ticks: {
                    color: 'var(--text-secondary)',
                    callback: function(value: any) {
                        return value.toFixed(2) + '%';
                    }
                }
            };
        }
        else if (currentTab === 'income') {
            datasets = [
                { label: 'Revenue', data: getRowValues('Revenue'), backgroundColor: '#448AFF', borderRadius: 2 },
                { label: 'Gross Profit', data: getRowValues('Gross Profit'), backgroundColor: '#4DD0E1', borderRadius: 2 },
                { label: 'Operating income (EBIT)', data: getRowValues('Operating income (EBIT)'), backgroundColor: '#F57F17', borderRadius: 2 },
                { label: 'Earnings Before Taxes', data: getRowValues('Earnings Before Taxes'), backgroundColor: '#B388FF', borderRadius: 2 },
                { label: 'Net Income', data: getRowValues('Net Income'), backgroundColor: '#FBC02D', borderRadius: 2 }
            ];
        } 
        else if (currentTab === 'balance') {
            datasets = [
                { label: 'Total Assets', data: getRowValues('Total Assets'), backgroundColor: '#448AFF', borderRadius: 2 },
                { label: 'Total Liabilities', data: getRowValues('Total Liabilities'), backgroundColor: '#4DD0E1', borderRadius: 2 }
            ];
        } 
        else if (currentTab === 'cashflow') {
            const opData = getRowValues('Subtotal (Operating)');
            const invData = getRowValues('Subtotal (Investing)');
            const finData = getRowValues('Subtotal (Financing)');

            datasets = [
                { label: 'Operating Cash Flow', data: opData, backgroundColor: '#448AFF', borderRadius: 2 },
                { label: 'Investing Cash Flow', data: invData, backgroundColor: '#4DD0E1', borderRadius: 2 },
                { label: 'Financing Cash Flow', data: finData, backgroundColor: '#F57F17', borderRadius: 2 }
            ];

            let maxAbs = 0;
            [...opData, ...invData, ...finData].forEach(val => {
                if (Math.abs(val) > maxAbs) maxAbs = Math.abs(val);
            });
            maxAbs = maxAbs * 1.1; 
            
            if (maxAbs === 0) maxAbs = 1000; 

            yScaleOptions.min = -maxAbs;
            yScaleOptions.max = maxAbs;
            
            yScaleOptions.grid = {
                color: (context: any) => {
                    if (context.tick.value === 0) return 'rgba(150, 150, 150, 0.5)'; 
                    return 'rgba(150, 150, 150, 0.1)';
                },
                lineWidth: (context: any) => {
                    if (context.tick.value === 0) return 2;
                    return 1;
                }
            };
            datasets = datasets.map(ds => ({
                ...ds,
                categoryPercentage: 0.50, 
                barPercentage: 0.95 
                }));
        }

        chartInstance = new Chart(ctx, {
            type: 'bar', // Domyślny typ to słupek, ale dataset 'line' nadpisuje to zachowanie u siebie
            data: {
                labels: chartLabels,
                datasets: datasets
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { display: false }, // ZABRONIONA NATYWNA LEGENDA
                    tooltip: {
                        callbacks: {
                            label: function(context: any) {
                                // Dodana specjalna logika tooltipów dla zakładki dywidend
                                if (currentMainTab === 'dividends') {
                                    if (context.dataset.label === 'Dividend Yield') {
                                        return context.dataset.label + ': ' + context.parsed.y.toFixed(2) + '%';
                                    }
                                    return context.dataset.label + ': $' + context.parsed.y.toFixed(4);
                                }
                                return context.dataset.label + ': ' + formatTypedValue(context.parsed.y, 'currency');
                            }
                        }
                    }
                },
                scales: chartScales // Podpinamy wcześniej wygenerowane dynamiczne osie
            }
        });
    }

    // ====================================================================
    // 3. GENEROWANIE WŁASNEJ ZAMROŻONEJ LEGENDY HTML
    // ====================================================================
    if (chartInstance && legendContainer) {
        const chartDatasets = chartInstance.data.datasets;
        let html = '';
        
        chartDatasets.forEach((ds: any) => {
            let color = '#888';
            if (typeof ds.borderColor === 'string' && ds.borderColor !== 'transparent') {
                color = ds.borderColor;
            } else if (typeof ds.backgroundColor === 'string') {
                color = ds.backgroundColor;
            }
            
            // Reaguje nawet na Twoją linię przerywaną 'borderDash' z Indicators!
            let borderStyle = ds.borderDash 
                ? `border: 2px dashed ${color}; background: transparent; box-sizing: border-box;` 
                : `background: ${color};`;

            html += `
                <div style="display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text-primary, #e1e1e1); font-weight: 500;">
                    <div style="width: 14px; height: 14px; border-radius: 3px; ${borderStyle}"></div>
                    <span>${ds.label}</span>
                </div>
            `;
        });
        
        legendContainer.innerHTML = html;
    }
}

// Zostaw currentYear i YEARS_TO_FETCH na górze pliku, ale dodaj nową funkcję:
// const currentYear = new Date().getFullYear();
// const YEARS_TO_FETCH = 20;

function getMaxYear(): number {
    let maxYear = new Date().getFullYear();
    if (!rawSecData) return maxYear;
    
    // Szukamy w głównych tagach najwyższego dostępnego roku fiskalnego (np. 2027 dla NVDA)
    const tagsToCheck = ['NetIncomeLoss', 'ProfitLoss', 'Assets', 'Revenues'];
    for (const tag of tagsToCheck) {
        const units = rawSecData[tag]?.units?.USD;
        if (units) {
            for (const item of units) {
                if (item.fy && item.fy > maxYear) {
                    maxYear = item.fy;
                }
            }
        }
    }
    return maxYear;
}

function getAnnualColumns(): string[] {
    const maxYear = getMaxYear();
    return Array.from({ length: YEARS_TO_FETCH }, (_, i) => (maxYear - i).toString());
}

function getQuarterlyColumns(): string[] {
    const cols: string[] = [];
    const maxYear = getMaxYear();
    for (let i = 0; i < YEARS_TO_FETCH; i++) {
        const y = maxYear - i;
        cols.push(`${y} Q4`, `${y} Q3`, `${y} Q2`, `${y} Q1`);
    }
    return cols;
}


function formatCurrency(value: number, isEps: boolean = false): string {
    if (value === 0) return '0';
    if (isEps) return value.toFixed(2);

    const isNegative = value < 0;
    const absVal = Math.abs(value);
    
    let formatted = '';
    // Formatowanie z przecinkami dla czytelności (jak w raporcie)
    if (absVal >= 1.0e9) {
        formatted = (absVal / 1.0e6).toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    } else {
        formatted = absVal.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    }
    
    return isNegative ? `(${formatted})` : formatted; // W raportach ujemne liczby często są w nawiasach, ale zostawiam standardowo lub z nawiasami
}



// ==========================================
// --- NOWE: RENDEROWANIE HISTORII DYWIDEND ---
// ==========================================
function renderDividendHistoryTable() {
    const container = document.getElementById('dividend-table-container');
    if (!container) return;

    // 1. EKRAN "NO DIVIDENDS" JEŚLI BRAK DANYCH
    if (!rawDividendsData || rawDividendsData.length === 0) {
        container.innerHTML = `
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 80px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-money-bills" style="font-size: 56px; margin-bottom: 16px; opacity: 0.2;"></i>
                <h2 style="margin: 0 0 8px 0; color: var(--text-primary);">NO DIVIDENDS HISTORY</h2>
                <p style="margin: 0; font-size: 14px;">This company does not pay dividends, or historical data is missing.</p>
            </div>
        `;
        return;
    }

    // 2. JEŚLI SĄ DANE: Tabela
    const getFrequency = (currentDate: Date, prevDate: Date | null) => {
        if (!prevDate) return 'Quarterly';
        const diffDays = Math.abs((currentDate.getTime() - prevDate.getTime()) / (1000 * 60 * 60 * 24));
        if (diffDays > 300) return 'Annual';
        if (diffDays > 150) return 'Semi-Annual';
        if (diffDays > 75) return 'Quarterly';
        if (diffDays > 20) return 'Monthly';
        return 'Special';
    };

    const sortedDivs = [...rawDividendsData].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    let historyHtml = `
        <div style="margin-top: 32px; padding-bottom: 32px;">
            <h3 style="margin-bottom: 16px;">Payout History</h3>
            <div style="overflow-x: auto; border-radius: 6px; border: 1px solid var(--border-color, rgba(150,150,150,0.2));">
                <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                    <thead>
                        <tr>
                            <th style="text-align: left;">Ex-Dividend Date</th>
                            <th style="text-align: right;">Amount</th>
                            <th style="text-align: right; padding-left: 16px;">Frequency</th>
                        </tr>
                    </thead>
                    <tbody>
    `;

    for (let i = 0; i < sortedDivs.length; i++) {
        const div = sortedDivs[i];
        
        // Ex-Dividend (dokładna data z Yahoo)
        const exDateObj = new Date(div.date);
        const prevDivDate = sortedDivs[i + 1] ? new Date(sortedDivs[i + 1].date) : null;
        const exDateStr = !isNaN(exDateObj.getTime()) ? exDateObj.toLocaleDateString('pl-PL') : 'Brak';

        const amount = div.amount != null ? '$' + div.amount.toFixed(4) : 'Brak';
        const frequency = getFrequency(exDateObj, prevDivDate);

        historyHtml += `
            <tr class="row-normal">
                <td style="text-align: left; color: var(--text-primary);">${exDateStr}</td>
                <td style="font-weight: 600; color: var(--text-primary); text-align: right;">${amount}</td>
                <td style="text-align: right; padding-left: 16px; color: var(--text-secondary);">${frequency}</td>
            </tr>
        `;
    }

    historyHtml += `
                    </tbody>
                </table>
            </div>
        </div>
    `;

    container.innerHTML = historyHtml;
}

// ==========================================
// --- NOWE: MODUŁ MAKROEKONOMII ---
// ==========================================
let currentMacroCountry = 'US';
let currentMacroCurrency = 'USDPLN=X';
let macroChartInstances: Record<string, any> = {};

// Podłączamy przyciski nawigacyjne makro
document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.macro-country-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.macro-country-btn').forEach(b => b.classList.remove('active'));
            const target = e.currentTarget as HTMLButtonElement;
            target.classList.add('active');
            currentMacroCountry = target.dataset.country!;
            loadMacroData(); // Ładuje tylko makro (bez walut, by było szybciej)
        });
    });

    document.querySelectorAll('.macro-currency-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.macro-currency-btn').forEach(b => b.classList.remove('active'));
            const target = e.currentTarget as HTMLButtonElement;
            target.classList.add('active');
            currentMacroCurrency = target.dataset.currency!;
            loadMacroCurrency(); // Ładuje tylko walutę
        });
    });
});

// Główna funkcja ładująca pełny panel po kliknięciu w zakładkę
function loadMacroTab() {
    loadMacroCurrency();
    loadMacroData();
}

async function loadMacroCurrency() {
    try {
        const prices = await (window as any).electronAPI.getHistoricalPrices(currentMacroCurrency);
        if (prices && prices.length > 0) {
            // POPRAWKA: Używamy new Date(), aby wymusić tekst niezależnie od tego co wyśle Yahoo, 
            // a dopiero potem go tniemy split('T')
            const labels = prices.map((p: any) => new Date(p.date).toISOString().split('T')[0]);
            const data = prices.map((p: any) => p.close);
            renderGenericChart('macro-currency-chart', currentMacroCurrency, labels, data, '#3CD859', false);
        }
    } catch (e) {
        console.error("Błąd pobierania walut:", e);
    }
}

async function loadMacroData() {
    try {
        const data = await (window as any).electronAPI.getMacroData(currentMacroCountry);
        
        if (data.RGDP) renderGenericChart('macro-gdp-chart', 'PKB (Real)', data.RGDP.dates, data.RGDP.values, '#2962FF', false);
        if (data.Y10YD) renderGenericChart('macro-rates-chart', 'Główna stopa procentowa (%)', data.Y10YD.dates, data.Y10YD.values, '#FFB300', false);
        if (data.CPI) renderGenericChart('macro-inflation-chart', 'Inflacja CPI r/r (%)', data.CPI.dates, data.CPI.values, '#FF5252', false);
        if (data.URATE) renderGenericChart('macro-unemployment-chart', 'Bezrobocie (%)', data.URATE.dates, data.URATE.values, '#9C27B0', false);
        if (data.EMP) renderGenericChart('macro-jobs-chart', 'Zmiana zatrudnienia', data.EMP.dates, data.EMP.values, '#00E676', true);

        // --- NOWE WSKAŹNIKI ---
        if (data.PMI) renderGenericChart('macro-pmi-chart', 'Produkcja Przemysłowa', data.PMI.dates, data.PMI.values, '#00B0FF', false);
        if (data.CCI) renderGenericChart('macro-cci-chart', 'Consumer Confidence', data.CCI.dates, data.CCI.values, '#FF9100', false);
        
        // Zmiana nazwy w zależności od kraju
        const jClaimsLabel = currentMacroCountry === 'US' ? 'Initial Jobless Claims (Tygodniowe)' : 'Całkowita liczba bezrobotnych';
        if (data.JCLAIMS) renderGenericChart('macro-jclaims-chart', jClaimsLabel, data.JCLAIMS.dates, data.JCLAIMS.values, '#F50057', false);
        
        // Bilans handlowy jest renderowany jako wykres słupkowy (true), żeby łatwo zobaczyć deficyt (czerwone/zielone słupki na osi O)
        if (data.TRADE) renderGenericChart('macro-trade-chart', 'Bilans handlowy', data.TRADE.dates, data.TRADE.values, '#651FFF', true);

    } catch (e) {
        console.error("Błąd pobierania makroekonomii:", e);
    }
}

// Uniwersalny render do obsługi 6 małych wykresów
function renderGenericChart(canvasId: string, label: string, dates: string[], values: number[], color: string, isBar: boolean) {
    const ctx = document.getElementById(canvasId) as HTMLCanvasElement;
    if (!ctx) return;

    if (macroChartInstances[canvasId]) {
        macroChartInstances[canvasId].destroy();
    }

    macroChartInstances[canvasId] = new Chart(ctx, {
        type: isBar ? 'bar' : 'line',
        data: {
            labels: dates,
            datasets: [{
                label: label,
                data: values,
                borderColor: color,
                backgroundColor: isBar ? color : `${color}1A`, // 1A to przezroczystość w Hex
                borderWidth: 2,
                pointRadius: 0,
                fill: !isBar,
                tension: 0.1
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: { x: { ticks: { maxTicksLimit: 8 } } },
            interaction: { mode: 'index', intersect: false }
        }
    });
}


// ==========================================
// --- MODUŁ EARNINGS (HISTORIA + PROGNOZY) ---
// ==========================================
// ==========================================
// --- MODUŁ EARNINGS (HISTORIA + PROGNOZY) ---
// ==========================================
function renderEarnings() {
    if (!currentEarningsData) return;

    // Niszczenie starych instancji wykresów
    if (annualEarningsChartInstance) annualEarningsChartInstance.destroy();
    if (quarterlyEarningsChartInstance) quarterlyEarningsChartInstance.destroy();

    const trendData = currentEarningsData.trend || [];
    const historyData = currentEarningsData.history || [];

    // --- 1. RENDEROWANIE WYKRESU ROCZNEGO (TRADINGVIEW STYLE) ---
    const ctxAnnual = document.getElementById('annual-earnings-chart') as HTMLCanvasElement;
    if (ctxAnnual) {
        const columns = getAnnualColumns(); 
        const incomeData = processSecData(METRICS_MAP.income, columns);
        const epsRow = incomeData.find(r => r.label === 'Diluted') ?? incomeData.find(r => r.label === 'Basic');

        const aLabels: string[] = [];
        const aActuals: (number | null)[] = [];
        const aEstimates: (number | null)[] = [];

        let maxReportedAnnualYear = new Date().getFullYear() - 1;
        if (epsRow && epsRow.values) {
            const validYears = Object.keys(epsRow.values)
                .filter(year => epsRow.values[year] !== null && epsRow.values[year] !== undefined)
                .map(Number)
                .filter(y => !isNaN(y));
            if (validYears.length > 0) {
                maxReportedAnnualYear = Math.max(...validYears);
            }
        }

        const startYear = 2009;
        
        for (let y = startYear; y <= maxReportedAnnualYear; y++) {
            const yearStr = y.toString();
            aLabels.push(yearStr);
            const val = epsRow?.values[yearStr];
            aActuals.push(val !== undefined ? val : null);
            aEstimates.push(null);
        }

        const t0y = trendData.find((t: any) => t.period === '0y');
        const t1y = trendData.find((t: any) => t.period === '+1y');

        const eps0y = t0y?.earningsEstimate?.avg;
        const eps1y = t1y?.earningsEstimate?.avg;

        aLabels.push((maxReportedAnnualYear + 1).toString());
        aActuals.push(null);
        aEstimates.push(eps0y != null ? eps0y : null);

        aLabels.push((maxReportedAnnualYear + 2).toString());
        aActuals.push(null);
        aEstimates.push(eps1y != null ? eps1y : null);

        annualEarningsChartInstance = new Chart(ctxAnnual, {
            type: 'bar',
            data: {
                labels: aLabels,
                datasets: [
                    {
                        label: 'Zgłoszono (Rzeczywisty)',
                        data: aActuals,
                        backgroundColor: '#2962FF',
                        borderRadius: 2,
                        barPercentage: 0.6,
                        categoryPercentage: 0.8
                    },
                    {
                        label: 'Szacunkowo (Prognoza)',
                        data: aEstimates,
                        backgroundColor: 'rgba(150, 150, 150, 0.15)',
                        borderColor: 'rgba(150, 150, 150, 0.4)',
                        borderWidth: 1,
                        borderRadius: 2,
                        barPercentage: 0.6,
                        categoryPercentage: 0.8
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'bottom', labels: { usePointStyle: true, pointStyle: 'circle' } },
                    tooltip: {
                        callbacks: {
                            label: function(context: any) {
                                if (context.parsed.y == null) return null;
                                return `${context.dataset.label}: $${context.parsed.y.toFixed(2)}`;
                            }
                        }
                    }
                },
                scales: {
                    y: { grid: { color: 'rgba(150, 150, 150, 0.1)' } },
                    x: { grid: { display: false } }
                }
            }
        });
    }

    // --- 2. RENDEROWANIE WYKRESU KWARTALNEGO (TRAFIENIA W PROGNOZY) ---
    const ctxQuarterly = document.getElementById('quarterly-earnings-chart') as HTMLCanvasElement;
    if (ctxQuarterly) {
        let validData = historyData.filter((d: any) => d.epsEstimate != null && d.epsActual != null);
        
        if (validData.length > 0) {
            validData.sort((a: any, b: any) => new Date(a.quarter).getTime() - new Date(b.quarter).getTime());

            const qLabels = validData.map((d: any) => {
                if (!d.quarter) return 'N/A';
                const dateObj = new Date(d.quarter);
                if (isNaN(dateObj.getTime())) return d.quarter;
                
                let monthStr = dateObj.toLocaleDateString('pl-PL', { month: 'short' }).replace('.', '');
                monthStr = monthStr.charAt(0).toUpperCase() + monthStr.slice(1);
                
                return `${monthStr} '${dateObj.getFullYear().toString().slice(-2)}`;
            });

            const qEstimates = validData.map((d: any) => d.epsEstimate);
            const qActuals = validData.map((d: any) => d.epsActual);

            quarterlyEarningsChartInstance = new Chart(ctxQuarterly, {
                type: 'bar',
                data: {
                    labels: qLabels,
                    datasets: [
                        {
                            label: 'Prognoza',
                            data: qEstimates,
                            backgroundColor: 'rgba(150, 150, 150, 0.3)',
                            borderColor: 'rgba(150, 150, 150, 0.8)',
                            borderWidth: 1,
                            borderRadius: 4,
                            barPercentage: 0.8,
                            categoryPercentage: 0.8
                        },
                        {
                            label: 'Rzeczywistość',
                            data: qActuals,
                            backgroundColor: (context: any) => {
                                const index = context.dataIndex;
                                return qActuals[index] >= qEstimates[index] ? 'rgba(60, 216, 89, 0.8)' : 'rgba(255, 82, 82, 0.8)';
                            },
                            borderColor: (context: any) => {
                                const index = context.dataIndex;
                                return qActuals[index] >= qEstimates[index] ? 'rgba(60, 216, 89, 1)' : 'rgba(255, 82, 82, 1)';
                            },
                            borderWidth: 1,
                            borderRadius: 4,
                            barPercentage: 0.8,
                            categoryPercentage: 0.8
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: {
                        legend: { position: 'bottom' },
                        tooltip: {
                            callbacks: {
                                label: function(context: any) {
                                    return context.dataset.label + ': $' + context.parsed.y.toFixed(2);
                                },
                                afterLabel: function(context: any) {
                                    if (context.datasetIndex === 1) { 
                                        const surprise = validData[context.dataIndex].surprisePercent;
                                        if (surprise != null) {
                                            const sign = surprise > 0 ? '+' : '';
                                            return `Zaskoczenie: ${sign}${(surprise * 100).toFixed(2)}%`;
                                        }
                                    }
                                    return null;
                                }
                            }
                        }
                    },
                    scales: {
                        y: { grid: { color: 'rgba(150, 150, 150, 0.1)' } },
                        x: { grid: { display: false } }
                    }
                }
            });
        }
    }

    renderFinvizRow();
}


// =====================================================================================
// WYLICZANIE ratios

interface CalculatedIndicatorsResult {
    otherFinancialInfo: any[];
    profitability: any[];
    assetUtilization: any[];
    leverage: any[];
    liquidity: any[];
    growth: any[];
    allRows: any[];
}

function calculateIndicators(columns: string[]): CalculatedIndicatorsResult {
    // 1. Pobieramy bazowe sprawozdania finansowe JEDNOKROTNIE dla wszystkich kolumn
    const incomeData = processSecData(METRICS_MAP.income, columns);
    const balanceData = processSecData(METRICS_MAP.balance, columns);
    const cashflowData = processSecData(METRICS_MAP.cashflow, columns);

    // Pobieramy koszty odsetkowe (Interest Expense) jednokrotnie dla całej osi czasu
    const interestData = processSecData([
        {
            label: 'Interest Expense',
            tags: ['InterestExpense', 'InterestExpenseDebt', 'InterestAndDebtExpense', 'InterestExpenseNet'],
            style: 'normal'
        }
    ], columns);

    const getVal = (data: any[], label: string, col: string | undefined): number | null => {
        if (!col) return null;
        const row = data.find(r => r.label === label);
        const val = row?.values?.[col];
        return (val !== undefined && val !== null) ? Number(val) : null;
    };

    // Suma TTM (4 ostatnie kwartały) dla pozycji wynikowych, gdy jesteśmy w widoku kwartalnym
    const getFlowTTM = (data: any[], label: string, colIndex: number): number | null => {
        const isQuarterly = columns[colIndex]?.includes('Q');
        if (!isQuarterly) {
            return getVal(data, label, columns[colIndex]);
        }
        let sum = 0;
        for (let k = 0; k < 4; k++) {
            const targetCol = columns[colIndex + k];
            if (!targetCol) return null;
            const v = getVal(data, label, targetCol);
            if (v === null) return null;
            sum += v;
        }
        return sum;
    };

    const safeDiv = (num: number | null, den: number | null, mult: number = 1): number | null => {
        if (num === null || den === null || den === 0) return null;
        return (num / den) * mult;
    };

    // Bezpieczna średnia z dwóch okresów (odporna na null)
    const calcAvg = (curr: number | null, prev: number | null): number | null => {
        if (curr === null) return null;
        return prev !== null ? (curr + prev) / 2 : curr;
    };

    // Funkcja pomocnicza wyliczająca Invested Capital dla dowolnej kolumny (bieżącej lub poprzedniej)
    const getInvestedCapitalForCol = (targetCol: string | undefined): number | null => {
        if (!targetCol) return null;
        const eq = getVal(balanceData, 'Total Shareholders Equity', targetCol);
        if (eq === null) return null;
        const stDebt = getVal(balanceData, 'Loans / Short-Term Debt', targetCol) ?? 0;
        const ltDebt = getVal(balanceData, 'Long-Term Debt', targetCol) ?? 0;
        const csh = getVal(balanceData, 'Cash & Equivalents', targetCol) ?? 0;
        const nDebt = (stDebt + ltDebt) - csh;
        return nDebt + eq;
    };

    const makeRow = (label: string, format: ValueFormat, style: RowStyle = 'normal', noHeatmap: boolean = false) => ({
        label,
        style,
        format,
        noHeatmap,
        values: {} as Record<string, number | null>
    });

    // =========================================================================
    // 0. OTHER FINANCIAL INFORMATION
    // =========================================================================
    // =========================================================================
    // 0. OTHER FINANCIAL INFORMATION
    // =========================================================================
    const rowsOther = {
        ebit: makeRow('EBIT', 'currency', 'normal', true),
        effTaxRate: makeRow('Effective Tax Rate', 'percent', 'normal', true),
        nopat: makeRow('NOPAT', 'currency', 'total', true),
        space1: makeRow('', 'currency', 'empty', true),
        ibCurrLiab: makeRow('Interest Bearing Current Liabilities', 'currency', 'normal', true),
        ibLongLiab: makeRow('Interest Bearing Long Term Liabilities', 'currency', 'normal', true),
        totalIbLiab: makeRow('Total Interest Bearing Liabilities', 'currency', 'normal', true),
        cash: makeRow('Cash', 'currency', 'normal', true),
        netDebt: makeRow('Net Debt', 'currency', 'normal', true),
        equity: makeRow('Equity', 'currency', 'normal', true),
        investedCapital: makeRow('Invested Capital (Capital Employed)', 'currency', 'total', true),
        space2: makeRow('', 'currency', 'empty', true),
        netAssets: makeRow('Net Assets', 'currency', 'total', true)
    };

    // =========================================================================
    // 1. PROFITABILITY AND RETURN RATIOS
    // =========================================================================
    const rowsProfit = {
        roe: makeRow('Return on Equity', 'percent'),
        roa: makeRow('Return on Assets', 'percent'),
        rona: makeRow('Return on Net Assets', 'percent'),
        roic: makeRow('Return on Invested Capital', 'percent'),
        grossMargin: makeRow('Gross Margin', 'percent'),
        sgaRev: makeRow('SG&A % of Revenue', 'percent'),
        otherOpexRev: makeRow('Other Operating Expenses % of Revenue', 'percent'),
        ebitdaMargin: makeRow('EBITDA Margin', 'percent'),
        deprRev: makeRow('Depreciation % of Revenue', 'percent'),
        ebitMargin: makeRow('EBIT Margin', 'percent'),
        otherNonOpRev: makeRow('Other Non Operating Expense % of Revenue', 'percent'),
        ebtMargin: makeRow('EBT Margin', 'percent'),
        taxRev: makeRow('Tax % of Revenue', 'percent'),
        netMargin: makeRow('Net Profit Margin', 'percent'),
        effTaxRate: makeRow('Effective Tax Rate', 'percent'),
        taxBurden: makeRow('Tax Burden', 'percent'),
        effIntRate: makeRow('Effective Interest Rate', 'percent'),
        intBurden: makeRow('Interest Burden', 'percent')
    };

    // =========================================================================
    // 2. ASSET UTILIZATION RATIOS
    // =========================================================================
    const rowsAssetUtil = {
        assetTurnover: makeRow('Asset Turnover', 'ratio'),
        ppeTurnover: makeRow('PPE Turnover (Capital Asset Turnover)', 'ratio'),
        cashTurnover: makeRow('Cash Turnover', 'ratio'),
        cashDays: makeRow('Cash Days', 'decimal'),
        arTurnover: makeRow('A/R Turnover', 'ratio'),
        arDays: makeRow('A/R Days', 'decimal'),
        invTurnover: makeRow('Inventory Turnover', 'ratio'),
        invDays: makeRow('Inventory Days', 'decimal'),
        apTurnover: makeRow('A/P Turnover', 'ratio'),
        apDays: makeRow('A/P Days', 'decimal'),
        ccc: makeRow('Cash Conversion Cycle / WC Funding Gap', 'decimal', 'total')
    };

    // =========================================================================
    // 3. LEVERAGE RATIOS
    // =========================================================================
    const rowsLeverage = {
        assetToEquity: makeRow('Total Asset to Equity', 'ratio'),
        liabToEquity: makeRow('Total Liabilities to Equity', 'ratio'),
        debtToEquity: makeRow('Debt to Equity', 'ratio'),
        debtToEbitda: makeRow('Debt to EBITDA', 'ratio'),
        netDebtToEbitda: makeRow('Net Debt to EBITDA', 'ratio')
    };

    // =========================================================================
    // 4. LIQUIDITY RATIOS
    // =========================================================================
    const rowsLiquidity = {
        current: makeRow('Current', 'ratio'),
        quick: makeRow('Quick', 'ratio'),
        intCoverage: makeRow('Interest Coverage', 'ratio')
    };

    // =========================================================================
    // 5. GROWTH TRENDS
    // =========================================================================
    const rowsGrowth = {
        revGrowth: makeRow('Revenue Growth', 'percent'),
        ebitdaGrowth: makeRow('EBITDA Growth', 'percent'),
        ebitGrowth: makeRow('EBIT Growth', 'percent'),
        netIncGrowth: makeRow('Net Income Growth', 'percent'),
        assetGrowth: makeRow('Total Asset Growth', 'percent'),
        dol: makeRow('Degree of Operating Leverage', 'ratio'),
        dfl: makeRow('Degree of Financial Leverage', 'ratio'),
        dtl: makeRow('Degree of Total Leverage', 'ratio')
    };

    const baseMetricsPerCol: Record<string, {
        revenue: number | null;
        ebitda: number | null;
        ebit: number | null;
        netIncome: number | null;
        totalAssets: number | null;
    }> = {};

    columns.forEach((col, i) => {
        const isQuarterly = col.includes('Q');
        const prevCol = columns[i + 1];

        // --- DANE Z RACHUNKU ZYSKÓW I STRAT (Dla danego okresu) ---
        const revenue = getVal(incomeData, 'Revenue', col);
        const cogs = getVal(incomeData, 'Cost of Goods Sold', col);
        const grossProfit = getVal(incomeData, 'Gross Profit', col);
        const rd = getVal(incomeData, 'Research and development', col);

        // ZMIANA: Jeśli brakuje głównego SG&A, sumujemy G&A oraz Sales & Marketing
        const rawSga = getVal(incomeData, 'Sales, general and administrative', col);
        const ga = getVal(incomeData, 'General and administrative', col);
        const sm = getVal(incomeData, 'Sales and marketing', col);
        const sga = rawSga !== null ? rawSga : ((ga !== null || sm !== null) ? (ga ?? 0) + (sm ?? 0) : null);


        const totalOpex = getVal(incomeData, 'Total operating expenses', col);
        const ebit = getVal(incomeData, 'Operating income (EBIT)', col);
        const otherNonOp = getVal(incomeData, 'Other income / expense, net', col);
        const ebt = getVal(incomeData, 'Earnings Before Taxes', col);
        const tax = getVal(incomeData, 'Provision for Taxes', col);
        const netIncome = getVal(incomeData, 'Net Income', col);

        // --- DANE TTM (Do wskaźników łączących RZiS z Bilansem w trybie kwartalnym) ---
        const ttmRevenue = getFlowTTM(incomeData, 'Revenue', i) ?? revenue;
        const ttmCogs = getFlowTTM(incomeData, 'Cost of Goods Sold', i) ?? cogs;
        const ttmEbit = getFlowTTM(incomeData, 'Operating income (EBIT)', i) ?? ebit;
        const ttmEbt = getFlowTTM(incomeData, 'Earnings Before Taxes', i) ?? ebt;
        const ttmTax = getFlowTTM(incomeData, 'Provision for Taxes', i) ?? tax;
        const ttmNetIncome = getFlowTTM(incomeData, 'Net Income', i) ?? netIncome;
        const ttmDepr = getFlowTTM(cashflowData, 'Depreciation', i);

        // --- DANE Z CASH FLOW I ODSETKI ---
        const depreciation = getVal(cashflowData, 'Depreciation', col);
        const ebitdaFromIncome = getVal(incomeData, 'EBITDA', col);
        const ebitda = (ebit !== null && depreciation !== null) ? (ebit + depreciation) : ebitdaFromIncome;

        const ttmEbitdaFromIncome = getFlowTTM(incomeData, 'EBITDA', i);
        const ttmEbitda = (ttmEbit !== null && ttmDepr !== null) ? (ttmEbit + ttmDepr) : (ttmEbitdaFromIncome ?? ebitda);

        const interestExpenseRaw = getVal(interestData, 'Interest Expense', col);
        const interestExpense = interestExpenseRaw !== null ? Math.abs(interestExpenseRaw) : null;
        const ttmInterestRaw = getFlowTTM(interestData, 'Interest Expense', i);
        const ttmInterestExpense = ttmInterestRaw !== null ? Math.abs(ttmInterestRaw) : interestExpense;

        // Pozostałe koszty operacyjne (Other Operating Expenses)
        let otherOpex: number | null = rd;
        if (otherOpex === null && totalOpex !== null && sga !== null) {
            otherOpex = Math.max(0, totalOpex - sga);
        }

        // --- DANE Z BILANSU (BALANCE SHEET) ---
        const cash = getVal(balanceData, 'Cash & Equivalents', col) ?? 0;
        const ar = getVal(balanceData, 'Accounts Receivable', col);
        const inventory = getVal(balanceData, 'Inventory', col) ?? 0;
        const currAssets = getVal(balanceData, 'Total Current Assets', col);
        const ppeNet = getVal(balanceData, 'Net Carrying Value (PPE Net)', col);
        const longTermAssets = getVal(balanceData, 'Total Non-Current Assets', col);
        const totalAssets = getVal(balanceData, 'Total Assets', col);

        const ap = getVal(balanceData, 'Accounts Payable', col);
        const shortTermDebt = getVal(balanceData, 'Loans / Short-Term Debt', col) ?? 0;
        const currLiab = getVal(balanceData, 'Total Current Liabilities', col);
        const longTermDebt = getVal(balanceData, 'Long-Term Debt', col) ?? 0;
        const totalLiab = getVal(balanceData, 'Total Liabilities', col);
        const equity = getVal(balanceData, 'Total Shareholders Equity', col);

        // --- 0. WYLICZENIE OTHER FINANCIAL INFORMATION ---
        const effTaxRateDecimal = safeDiv(tax, ebt, 1);
        const effTaxRatePercent = effTaxRateDecimal !== null ? effTaxRateDecimal * 100 : null;
        const nopat = (ebit !== null && effTaxRateDecimal !== null) ? ebit * (1 - effTaxRateDecimal) : null;

        // TTM NOPAT (dla ROIC w widoku kwartalnym)
        const ttmEffTaxDecimal = safeDiv(ttmTax, ttmEbt, 1);
        const ttmNopat = (ttmEbit !== null && ttmEffTaxDecimal !== null) ? ttmEbit * (1 - ttmEffTaxDecimal) : nopat;

        const totalIbLiab = shortTermDebt + longTermDebt;
        const netDebt = totalIbLiab - cash;
        const investedCapital = getInvestedCapitalForCol(col);

        const nonIbCurrLiab = currLiab !== null ? (currLiab - shortTermDebt) : null;
        const netAssets = (currAssets !== null && longTermAssets !== null && nonIbCurrLiab !== null)
            ? (currAssets - cash + longTermAssets - nonIbCurrLiab)
            : (ppeNet !== null && currAssets !== null && currLiab !== null ? ppeNet + (currAssets - currLiab) : null);

        rowsOther.ebit.values[col] = ebit;
        rowsOther.effTaxRate.values[col] = effTaxRatePercent;
        rowsOther.nopat.values[col] = nopat;
        rowsOther.ibCurrLiab.values[col] = shortTermDebt;
        rowsOther.ibLongLiab.values[col] = longTermDebt;
        rowsOther.totalIbLiab.values[col] = totalIbLiab;
        rowsOther.cash.values[col] = cash;
        rowsOther.netDebt.values[col] = netDebt;
        rowsOther.equity.values[col] = equity;
        rowsOther.investedCapital.values[col] = investedCapital;
        rowsOther.netAssets.values[col] = netAssets;

        // --- ŚREDNIE Z BILANSU (Poprawione prevInvestedCapital, prevEquity, prevAssets) ---
        const prevEquity = getVal(balanceData, 'Total Shareholders Equity', prevCol);
        const prevAssets = getVal(balanceData, 'Total Assets', prevCol);
        const prevInvestedCapital = getInvestedCapitalForCol(prevCol);

        const averageEquity = calcAvg(equity, prevEquity);
        const averageAssets = calcAvg(totalAssets, prevAssets);
        const averageInvestedCapital = calcAvg(investedCapital, prevInvestedCapital);

        // --- 1. WYLICZENIE PROFITABILITY AND RETURN RATIOS ---
        rowsProfit.roe.values[col] = safeDiv(ttmNetIncome, averageEquity, 100);
        rowsProfit.roa.values[col] = safeDiv(ttmNetIncome, averageAssets, 100);
        rowsProfit.rona.values[col] = safeDiv(ttmNetIncome, netAssets, 100);
        rowsProfit.roic.values[col] = safeDiv(ttmNopat, averageInvestedCapital, 100);
        rowsProfit.grossMargin.values[col] = safeDiv(grossProfit, revenue, 100);
        rowsProfit.sgaRev.values[col] = safeDiv(sga, revenue, 100);
        rowsProfit.otherOpexRev.values[col] = safeDiv(otherOpex, revenue, 100);
        rowsProfit.ebitdaMargin.values[col] = safeDiv(ebitda, revenue, 100);
        rowsProfit.deprRev.values[col] = safeDiv(depreciation, revenue, 100);
        rowsProfit.ebitMargin.values[col] = safeDiv(ebit, revenue, 100);
        rowsProfit.otherNonOpRev.values[col] = safeDiv(otherNonOp !== null ? Math.abs(otherNonOp) : null, revenue, 100);
        rowsProfit.ebtMargin.values[col] = safeDiv(ebt, revenue, 100);
        rowsProfit.taxRev.values[col] = safeDiv(tax, revenue, 100);
        rowsProfit.netMargin.values[col] = safeDiv(netIncome, revenue, 100);
        rowsProfit.effTaxRate.values[col] = effTaxRatePercent;
        rowsProfit.taxBurden.values[col] = safeDiv(netIncome, ebt, 100);
        rowsProfit.effIntRate.values[col] = safeDiv(ttmInterestExpense, totalIbLiab, 100);
        rowsProfit.intBurden.values[col] = safeDiv(ebt, ebit, 100);

        // --- 2. WYLICZENIE ASSET UTILIZATION RATIOS ---
        const cashDaysVal = safeDiv(cash * 365, ttmRevenue, 1);
        const arDaysVal = ar !== null ? safeDiv(ar * 365, ttmRevenue, 1) : null;
        const invDaysVal = safeDiv(inventory * 365, ttmCogs, 1);
        const apDaysVal = ap !== null ? safeDiv(ap * 365, ttmCogs, 1) : null;

        rowsAssetUtil.assetTurnover.values[col] = safeDiv(ttmRevenue, totalAssets, 1);
        rowsAssetUtil.ppeTurnover.values[col] = safeDiv(ttmRevenue, ppeNet, 1);
        rowsAssetUtil.cashTurnover.values[col] = safeDiv(ttmRevenue, cash, 1);
        rowsAssetUtil.cashDays.values[col] = cashDaysVal;
        rowsAssetUtil.arTurnover.values[col] = safeDiv(ttmRevenue, ar, 1);
        rowsAssetUtil.arDays.values[col] = arDaysVal;
        rowsAssetUtil.invTurnover.values[col] = safeDiv(ttmCogs, inventory, 1);
        rowsAssetUtil.invDays.values[col] = invDaysVal;
        rowsAssetUtil.apTurnover.values[col] = safeDiv(ttmCogs, ap, 1);
        rowsAssetUtil.apDays.values[col] = apDaysVal;
        rowsAssetUtil.ccc.values[col] = (arDaysVal !== null && invDaysVal !== null && apDaysVal !== null)
            ? (arDaysVal + invDaysVal - apDaysVal)
            : null;

        // --- 3. WYLICZENIE LEVERAGE RATIOS ---
        rowsLeverage.assetToEquity.values[col] = safeDiv(totalAssets, equity, 1);
        rowsLeverage.liabToEquity.values[col] = safeDiv(totalLiab, equity, 1);
        rowsLeverage.debtToEquity.values[col] = safeDiv(totalIbLiab, equity, 1);
        rowsLeverage.debtToEbitda.values[col] = safeDiv(totalIbLiab, ttmEbitda, 1);
        rowsLeverage.netDebtToEbitda.values[col] = safeDiv(netDebt, ttmEbitda, 1);

        // --- 4. WYLICZENIE LIQUIDITY RATIOS ---
        rowsLiquidity.current.values[col] = safeDiv(currAssets, currLiab, 1);
        rowsLiquidity.quick.values[col] = currAssets !== null ? safeDiv(currAssets - inventory, currLiab, 1) : null;
        rowsLiquidity.intCoverage.values[col] = safeDiv(ebitda, interestExpense, 1);

        baseMetricsPerCol[col] = {
            revenue,
            ebitda,
            ebit,
            netIncome,
            totalAssets
        };
    });

    // --- 5. WYLICZENIE GROWTH TRENDS ---
    columns.forEach((col, i) => {
        const prevCol = columns[i + 1];
        if (!prevCol || !baseMetricsPerCol[prevCol]) {
            Object.values(rowsGrowth).forEach(r => { r.values[col] = null; });
            return;
        }

        const curr = baseMetricsPerCol[col];
        const prev = baseMetricsPerCol[prevCol];

        const calcPctChange = (cVal: number | null, pVal: number | null): number | null => {
            if (cVal === null || pVal === null || pVal === 0) return null;
            return ((cVal - pVal) / Math.abs(pVal)) * 100;
        };

        const revG = calcPctChange(curr.revenue, prev.revenue);
        const ebitdaG = calcPctChange(curr.ebitda, prev.ebitda);
        const ebitG = calcPctChange(curr.ebit, prev.ebit);
        const netIncG = calcPctChange(curr.netIncome, prev.netIncome);
        const assetG = calcPctChange(curr.totalAssets, prev.totalAssets);

        rowsGrowth.revGrowth.values[col] = revG;
        rowsGrowth.ebitdaGrowth.values[col] = ebitdaG;
        rowsGrowth.ebitGrowth.values[col] = ebitG;
        rowsGrowth.netIncGrowth.values[col] = netIncG;
        rowsGrowth.assetGrowth.values[col] = assetG;

        rowsGrowth.dol.values[col] = safeDiv(ebitG, revG, 1);
        rowsGrowth.dfl.values[col] = safeDiv(netIncG, ebitG, 1);
        rowsGrowth.dtl.values[col] = safeDiv(netIncG, revG, 1);
    });

    const otherFinancialInfo = Object.values(rowsOther);
    const profitability = Object.values(rowsProfit);
    const assetUtilization = Object.values(rowsAssetUtil);
    const leverage = Object.values(rowsLeverage);
    const liquidity = Object.values(rowsLiquidity);
    const growth = Object.values(rowsGrowth);

    return {
        otherFinancialInfo,
        profitability,
        assetUtilization,
        leverage,
        liquidity,
        growth,
        allRows: [
            ...profitability,
            ...assetUtilization,
            ...leverage,
            ...liquidity,
            ...growth
        ]
    };
}


// tooltips 

// === FUNKCJE POMOCNICZE DLA TOOLTIPÓW ZE WZORAMI ===

function getRatioTooltipCSS(): string {
    return `
    <style>
        .tv-table td.sticky-col:hover {
            z-index: 9999 !important;
        }
        .ratio-tooltip-container {
            position: relative;
            display: inline-block;
            cursor: help;
            line-height: 1.2;
        }
        .ratio-tooltip-container .custom-ratio-tooltip {
            display: none;
            position: absolute;
            left: 105%;
            top: 50%;
            transform: translateY(-50%);
            background: var(--tooltip-bg);
            border: 1px solid var(--border-color, #2a2e39);
            padding: 8px 12px;
            border-radius: 6px;
            z-index: 9999;
            box-shadow: 0 4px 12px rgba(0,0,0,0.5);
            pointer-events: none;
            white-space: nowrap;
            color: var(--text-primary, #d1d4dc);
        }
        .ratio-tooltip-container:hover .custom-ratio-tooltip {
            display: flex;
        }
        .ratio-fraction {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            color: var(--text-primary);
        }
        .ratio-fraction-num {
            border-bottom: 1px solid var(--text-primary, #d1d4dc);
            padding: 0 6px 4px 6px;
        }
        .ratio-fraction-den {
            padding: 4px 6px 0 6px;
        }
    </style>
    `;
}

// OPISY WSKAZNIKOW 
const one = 'the higher the percentage, the better';
const two = 'the lower the percentage, the better';
const three = 'the larger, the better';
const four = 'Generally, a low number is better, but cash days are driven by industry factors';
const five = 'Generally, the higher the A/R turnover or lower the A/R days, the better, but industries offer different standard credit terms';
const six = 'Higher inventory turnover or lower inventory days is generally better, but it is business-dependent';
const seven = 'Generally, the higher the A/P turnover or lower A/P days, the better because it indicates high creditworthiness';
const leverage = 'Generally, the smaller the number, the better. There is typically an optimal capital structure based on industry.';

const ebitdaDebt = 'A high debt to EBITDA ratio may indicate higher financial risk. A lower ratio suggest better debt repayment capacity and lower risk.';

const ebitdaInterest = 'Generally, the higher the number, the better, but there are different benchmarks for different industries.';



function getFormulaTooltip(label: string): string {
    const formulas: Record<string, { num?: string, den?: string, text?: string, description?: string }> = {
        'Return on Equity': { num: 'Net Income', den: 'Average Equity', description: one},
        'Return on Assets': { num: 'Net Income', den: 'Average Assets', description: one },
        'Return on Net Assets': { num: 'Net Income', den: 'Net Assets', description: one },
        'Return on Invested Capital': { num: 'NOPAT', den: 'Average Invested Capital', description: one },
        'Gross Margin': { num: 'Gross Profit', den: 'Revenue', description: one },
        'SG&A % of Revenue': { num: 'SG&A', den: 'Revenue', description: two },
        'Other Operating Expenses % of Revenue': { num: 'Other Operating Expenses', den: 'Revenue', description: two },
        'EBITDA Margin': { num: 'EBITDA', den: 'Revenue', description: one },
        'Depreciation % of Revenue': { num: 'Depreciation', den: 'Revenue', description: two },
        'EBIT Margin': { num: 'EBIT', den: 'Revenue', description: one },
        'Other Non Operating Expense % of Revenue': { num: 'Other Non-Op Expense', den: 'Revenue', description: two },
        'EBT Margin': { num: 'EBT', den: 'Revenue', description: one },
        'Tax % of Revenue': { num: 'Tax', den: 'Revenue', description: two },
        'Net Profit Margin': { num: 'Net Income', den: 'Revenue', description: one },
        'Effective Tax Rate': { num: 'Tax', den: 'EBT' },
        'Tax Burden': { num: 'Net Income', den: 'EBT' },
        'Effective Interest Rate': { num: 'Interest Expense', den: 'Total Interest Bearing Liab.' },
        'Interest Burden': { num: 'EBT', den: 'EBIT' },

        'Asset Turnover': { num: 'Revenue', den: 'Total Assets', description: three },
        'PPE Turnover (Capital Asset Turnover)': { num: 'Revenue', den: 'PPE Net', description: three },
        'Cash Turnover': { num: 'Revenue', den: 'Cash', description: four },
        'Cash Days': { num: 'Cash × 365', den: 'Revenue', description: four },
        'A/R Turnover': { num: 'Revenue', den: 'Accounts Receivable', description: five },
        'A/R Days': { num: 'Accounts Receivable × 365', den: 'Revenue', description: five },
        'Inventory Turnover': { num: 'COGS', den: 'Inventory' },
        'Inventory Days': { num: 'Inventory × 365', den: 'COGS' },
        'A/P Turnover': { num: 'COGS', den: 'Accounts Payable' },
        'A/P Days': { num: 'Accounts Payable × 365', den: 'COGS' },
        'Cash Conversion Cycle / WC Funding Gap': { text: 'A/R Days + Inventory Days - A/P Days' },

        'Total Asset to Equity': { num: 'Total Assets', den: 'Equity' },
        'Total Liabilities to Equity': { num: 'Total Liabilities', den: 'Equity' },
        'Debt to Equity': { num: 'Total Interest Bearing Liab.', den: 'Equity' },
        'Debt to EBITDA': { num: 'Total Interest Bearing Liab.', den: 'EBITDA' },
        'Net Debt to EBITDA': { num: 'Net Debt', den: 'EBITDA' },

        'Current': { num: 'Current Assets', den: 'Current Liabilities' },
        'Quick': { num: 'Current Assets - Inventory', den: 'Current Liabilities' },
        'Interest Coverage': { num: 'EBITDA', den: 'Interest Expense' },

        'P/E Ratio': { num: 'Price', den: 'EPS' },
        'Normalized P/E Ratio': { num: 'Price', den: 'Normalized EPS (TTM)' },

        'P/BV Ratio': { num: 'Price', den: 'Book Value per Share' },
        'Dividend Yield': { num: 'Dividend per Share', den: 'Price' },
        'Payout Ratio': { num: 'Dividends Paid', den: 'Net Income' },
        
        'Degree of Operating Leverage': { num: '% Δ in EBIT', den: '% Δ in Revenue' },
        'Degree of Financial Leverage': { num: '% Δ in Net Income', den: '% Δ in EBIT' },
        'Degree of Total Leverage': { num: '% Δ in Net Income', den: '% Δ in Revenue' }
    };

    const formula = formulas[label];
    if (!formula) return ''; // Zwraca puste jeśli brak wzoru w słowniku

    let innerHtml = '';
    if (formula.den) {
        innerHtml = `
            <div style="display: flex; flex-direction: row; align-items: center; justify-content: center;">
                <div class="ratio-fraction">
                    <span class="ratio-fraction-num">${formula.num}</span>
                    <span class="ratio-fraction-den">${formula.den}</span>
                </div>
                <div>
                    <p>${formula.description}</p>
                </div>
            </div>
        `;
    } else if (formula.text) {
        innerHtml = `<div style="font-family: 'Courier New', monospace; font-size: 11px; font-weight: 600;">${formula.text}</div>`;
    }

    return `<div class="custom-ratio-tooltip">${innerHtml}</div>`;
}


// ==========================================
// --- MODUŁ KALENDARZA (EVTS / ECO) ---
// ==========================================

interface CalendarState {
    typeFilter: 'all' | 'evts' | 'eco';
    horizonDays: 7 | 14 | 30 | 90;
    watchlistScope: 'all' | 'active';
    macroFocus: 'key' | 'high_med';
    countries: 'US_PL' | 'US' | 'PL' | 'US_PL_EU';
    loading: boolean;
    evts: any[];
    eco: any[];
    error: string | null;
}

const calendarState: CalendarState = {
    typeFilter: 'all',
    horizonDays: 30,
    watchlistScope: 'all',
    macroFocus: 'key',
    countries: 'US_PL',
    loading: false,
    evts: [],
    eco: [],
    error: null
};

function getCalendarCountriesList(): string[] {
    if (calendarState.countries === 'US') return ['US'];
    if (calendarState.countries === 'PL') return ['PL'];
    if (calendarState.countries === 'US_PL_EU') return ['US', 'PL', 'EU'];
    return ['US', 'PL'];
}

function getWatchlistMembershipMap(): Map<string, string[]> {
    const map = new Map<string, string[]>();
    const entries = calendarState.watchlistScope === 'active'
        ? [[currentWatchlistName, getActiveWatchlist()] as [string, string[]]]
        : Object.entries(allWatchlists);

    for (const [listName, tickers] of entries) {
        for (const rawTk of tickers || []) {
            const tk = String(rawTk).trim().toUpperCase();
            if (!tk) continue;
            if (!map.has(tk)) map.set(tk, []);
            const arr = map.get(tk)!;
            if (!arr.includes(listName)) arr.push(listName);
        }
    }
    return map;
}

async function loadCalendarTab(forceRefresh = false) {
    calendarState.loading = true;
    calendarState.error = null;
    renderCalendarView();

    const api = (window as any).electronAPI;
    const membershipMap = getWatchlistMembershipMap();
    const tickers = Array.from(membershipMap.keys());

    // Zakres: od początku dzisiejszego dnia (lub 1 dzień wstecz, aby widać było dzisiejsze odczyty) do +horizonDays
    const fromDate = new Date();
    fromDate.setHours(0, 0, 0, 0);
    const toDate = new Date(fromDate.getTime() + calendarState.horizonDays * 86400000);
    toDate.setHours(23, 59, 59, 999);

    try {
        const [evtsRes, ecoRes] = await Promise.all([
            tickers.length > 0 && api.getCalendarEarnings
                ? api.getCalendarEarnings(tickers, forceRefresh).catch((err: any) => {
                      console.error('Błąd EVTS:', err);
                      return [];
                  })
                : Promise.resolve([]),
            api.getCalendarMacro
                ? api.getCalendarMacro({
                      fromIso: fromDate.toISOString(),
                      toIso: toDate.toISOString(),
                      countries: getCalendarCountriesList(),
                      forceRefresh
                  }).catch((err: any) => {
                      console.error('Błąd ECO:', err);
                      return [];
                  })
                : Promise.resolve([])
        ]);

        calendarState.evts = Array.isArray(evtsRes) ? evtsRes : [];
        calendarState.eco = Array.isArray(ecoRes) ? ecoRes : [];
    } catch (err: any) {
        calendarState.error = err?.message || 'Nie udało się załadować kalendarza.';
    } finally {
        calendarState.loading = false;
        renderCalendarView();
    }
}

function getMacroCategoryBadge(cat: string, country: string): string {
    if (cat === 'cpi') {
        return `<span style="background: rgba(255,82,82,0.16); color: #FF5252; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;">CPI</span>`;
    }
    if (cat === 'gdp') {
        return `<span style="background: rgba(0,176,255,0.16); color: #00B0FF; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;">PKB</span>`;
    }
    if (cat === 'central_bank') {
        const bankLabel = country === 'PL' ? 'RPP' : country === 'EU' ? 'EBC' : 'FED';
        return `<span style="background: rgba(255,179,0,0.18); color: #FFB300; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;">${bankLabel}</span>`;
    }
    if (cat === 'labor') {
        return `<span style="background: rgba(179,136,255,0.16); color: #B388FF; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;">PRACA</span>`;
    }
    return '';
}

function formatDayHeaderPl(dateKey: string): string {
    const today = new Date();
    const todayKey = today.toISOString().slice(0, 10);
    const tomorrowKey = new Date(today.getTime() + 86400000).toISOString().slice(0, 10);

    const d = new Date(`${dateKey}T12:00:00Z`);
    const formatted = d.toLocaleDateString('pl-PL', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric'
    });
    const cap = formatted.charAt(0).toUpperCase() + formatted.slice(1);

    if (dateKey === todayKey) return `Dziś · ${cap}`;
    if (dateKey === tomorrowKey) return `Jutro · ${cap}`;
    return cap;
}

function daysFromTodayLabel(dateIso: string): string {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    const target = new Date(dateIso);
    target.setHours(0, 0, 0, 0);
    const diff = Math.round((target.getTime() - now.getTime()) / 86400000);
    if (diff <= 0) return 'Dziś';
    if (diff === 1) return 'Jutro';
    return `za ${diff} dni`;
}

function openTickerFromCalendar(ticker: string) {
    if (!ticker) return;
    const overviewBtn = document.querySelector('.main-tab-btn[data-maintab="overview"]') as HTMLButtonElement | null;
    if (overviewBtn) overviewBtn.click();
    loadSecData(ticker);
}

(window as any).openTickerFromCalendar = openTickerFromCalendar;

function renderCalendarView() {
    const container = document.getElementById('calendar-container');
    if (!container) return;

    const membershipMap = getWatchlistMembershipMap();
    const nowStart = new Date();
    nowStart.setHours(0, 0, 0, 0);
    const maxEnd = new Date(nowStart.getTime() + calendarState.horizonDays * 86400000);
    maxEnd.setHours(23, 59, 59, 999);

    // Filtrowanie EVTS do wybranego horyzontu
    const filteredEvts = calendarState.evts
        .filter(ev => {
            const t = new Date(ev.dateIso).getTime();
            return t >= nowStart.getTime() && t <= maxEnd.getTime();
        })
        .map(ev => ({
            ...ev,
            watchlists: membershipMap.get(ev.ticker) || []
        }));

    // Filtrowanie ECO (Kluczowe: CPI / PKB / Fed / RPP lub wszystkie High/Medium)
    const filteredEco = calendarState.eco.filter(ev => {
        const t = new Date(ev.dateIso).getTime();
        if (t < nowStart.getTime() || t > maxEnd.getTime()) return false;
        if (calendarState.macroFocus === 'key') {
            return ev.category === 'cpi' || ev.category === 'gdp' || ev.category === 'central_bank';
        }
        return ev.importance >= 2;
    });

    // Zbiorcza oś czasu (EVTS + ECO)
    let merged: any[] = [];
    if (calendarState.typeFilter === 'all' || calendarState.typeFilter === 'evts') {
        merged = merged.concat(filteredEvts);
    }
    if (calendarState.typeFilter === 'all' || calendarState.typeFilter === 'eco') {
        merged = merged.concat(filteredEco);
    }
    merged.sort((a, b) => a.dateIso.localeCompare(b.dateIso));

    // Karty podsumowania (KPI)
    const nextEvts = filteredEvts[0] || null;
    const nextCpi = calendarState.eco.find(e => e.category === 'cpi' && new Date(e.dateIso).getTime() >= nowStart.getTime()) || null;
    const nextBank = calendarState.eco.find(e => e.category === 'central_bank' && new Date(e.dateIso).getTime() >= nowStart.getTime()) || null;

    // Grupowanie po dniu lokalnym (YYYY-MM-DD)
    const grouped = new Map<string, any[]>();
    for (const item of merged) {
        const d = new Date(item.dateIso);
        const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (!grouped.has(dayKey)) grouped.set(dayKey, []);
        grouped.get(dayKey)!.push(item);
    }

    const mkBtn = (attr: string, val: string, label: string, active: boolean) => `
        <button class="toggle-btn cal-ctrl-btn ${active ? 'active' : ''}" data-cal-key="${attr}" data-cal-val="${val}" style="font-size: 12px; padding: 5px 10px;">
            ${label}
        </button>
    `;

    let tableBodyHtml = '';
    if (calendarState.loading) {
        tableBodyHtml = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 48px; color: var(--text-secondary);">
                    <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                    Ładowanie kalendarza wyników (EVTS) i publikacji makro (ECO)...
                </td>
            </tr>`;
    } else if (calendarState.error) {
        tableBodyHtml = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 36px; color: var(--red, #FF5252);">
                    ${calendarState.error}
                </td>
            </tr>`;
    } else if (merged.length === 0) {
        tableBodyHtml = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 48px; color: var(--text-secondary);">
                    Brak zaplanowanych wydarzeń dla wybranych filtrów i zakresu (${calendarState.horizonDays} dni).
                </td>
            </tr>`;
    } else {
        for (const [dayKey, items] of grouped.entries()) {
            tableBodyHtml += `
                <tr style="background: var(--bg-secondary, rgba(150,150,150,0.08));">
                    <td colspan="6" style="text-align: left; font-weight: 700; font-size: 12px; color: var(--text-primary); padding: 8px 12px; border-top: 1px solid var(--border-color);">
                        ${formatDayHeaderPl(dayKey)} <span style="color: var(--text-secondary); font-weight: 400; margin-left: 6px;">(${items.length})</span>
                    </td>
                </tr>`;

            for (const ev of items) {
                if (ev.kind === 'EVTS') {
                    const epsStr = ev.epsEstimate != null ? `EPS $${ev.epsEstimate.toFixed(2)}` : 'EPS —';
                    const revStr = ev.revenueEstimate != null ? `Rev ${formatLargeNumber(ev.revenueEstimate)}` : '';
                    const rangeStr = ev.epsLow != null && ev.epsHigh != null
                        ? `$${ev.epsLow.toFixed(2)} – $${ev.epsHigh.toFixed(2)}`
                        : '—';
                    const wlBadges = (ev.watchlists || [])
                        .map((w: string) => `<span style="font-size: 10px; color: var(--text-secondary); border: 1px solid var(--border-color); padding: 1px 5px; border-radius: 3px;">${w}</span>`)
                        .join(' ');

                    tableBodyHtml += `
                        <tr class="row-normal cal-evts-row" onclick="window.openTickerFromCalendar('${ev.ticker}')" style="cursor: pointer;" title="Kliknij, aby otworzyć spółkę ${ev.ticker}">
                            <td style="text-align: left; white-space: nowrap; color: var(--text-secondary); font-size: 12px;">
                                ${ev.session}${ev.isEstimate ? ' <span title="Data szacowana" style="opacity:0.65;">(est)</span>' : ''}
                            </td>
                            <td style="text-align: left; white-space: nowrap;">
                                <span style="background: rgba(41,98,255,0.18); color: #448AFF; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">EVTS</span>
                            </td>
                            <td style="text-align: left;">
                                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                    <span style="font-weight: 700; color: var(--text-primary);">${ev.ticker}</span>
                                    <span style="color: var(--text-secondary); font-size: 12px;">${ev.name}</span>
                                    ${wlBadges}
                                </div>
                            </td>
                            <td style="text-align: right; font-weight: 600; color: var(--text-primary); white-space: nowrap;">
                                ${epsStr}${revStr ? `<div style="font-size: 11px; font-weight: 400; color: var(--text-secondary);">${revStr}</div>` : ''}
                            </td>
                            <td style="text-align: right; color: var(--text-secondary); font-size: 12px; white-space: nowrap;">
                                ${rangeStr}
                            </td>
                            <td style="text-align: right; color: var(--text-secondary); font-size: 12px; white-space: nowrap;">
                                —
                            </td>
                        </tr>`;
                } else {
                    const d = new Date(ev.dateIso);
                    const timeStr = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
                    const impDots = '●'.repeat(ev.importance) + `<span style="opacity:0.25;">${'●'.repeat(3 - ev.importance)}</span>`;
                    const impColor = ev.importance === 3 ? '#FF5252' : ev.importance === 2 ? '#FFB300' : 'var(--text-secondary)';
                    const catBadge = getMacroCategoryBadge(ev.category, ev.country);

                    let actualColor = 'var(--text-primary)';
                    if (ev.rawActual != null && ev.rawForecast != null) {
                        actualColor = ev.rawActual > ev.rawForecast ? 'var(--green, #3CD859)' : ev.rawActual < ev.rawForecast ? 'var(--red, #FF5252)' : 'var(--text-primary)';
                    }

                    tableBodyHtml += `
                        <tr class="row-normal">
                            <td style="text-align: left; white-space: nowrap; color: var(--text-secondary); font-size: 12px;">
                                ${timeStr}
                            </td>
                            <td style="text-align: left; white-space: nowrap;">
                                <span style="background: rgba(255,145,0,0.18); color: #FF9100; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">ECO</span>
                                <span style="font-size: 11px; font-weight: 700; color: var(--text-secondary); margin-left: 4px;">${ev.country}</span>
                            </td>
                            <td style="text-align: left;">
                                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                                    ${catBadge}
                                    <span style="font-weight: 500; color: var(--text-primary);">${ev.title}</span>
                                    ${ev.period ? `<span style="font-size: 11px; color: var(--text-secondary);">(${ev.period})</span>` : ''}
                                    <span style="font-size: 10px; color: ${impColor}; letter-spacing: 1px;" title="Waga wydarzenia">${impDots}</span>
                                </div>
                            </td>
                            <td style="text-align: right; font-weight: 600; color: var(--text-primary); white-space: nowrap;">
                                ${ev.forecast ?? '—'}
                            </td>
                            <td style="text-align: right; color: var(--text-secondary); white-space: nowrap;">
                                ${ev.previous ?? '—'}
                            </td>
                            <td style="text-align: right; font-weight: 700; color: ${actualColor}; white-space: nowrap;">
                                ${ev.actual ?? '—'}
                            </td>
                        </tr>`;
                }
            }
        }
    }

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Nagłówek i odświeżanie -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">Kalendarz wyników i makro (EVTS / ECO)</h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        Zbiorczy harmonogram raportów z Twoich watchlist oraz publikacji CPI, PKB i decyzji Fed / RPP
                    </div>
                </div>
                <button id="cal-refresh-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 6px;"></i>Odśwież
                </button>
            </div>

            <!-- Górne karty KPI -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px;">
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                    <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Najbliższe wyniki (EVTS)</div>
                    <div style="font-size: 15px; font-weight: 700; color: var(--text-primary); margin-top: 4px;">
                        ${nextEvts ? `${nextEvts.ticker} · ${daysFromTodayLabel(nextEvts.dateIso)}` : 'Brak w zakresie'}
                    </div>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        ${nextEvts ? `${new Date(nextEvts.dateIso).toLocaleDateString('pl-PL')} · Konsensus EPS: ${nextEvts.epsEstimate != null ? '$' + nextEvts.epsEstimate.toFixed(2) : '—'}` : 'Zmień horyzont na 90 dni'}
                    </div>
                </div>

                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                    <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Najbliższe CPI</div>
                    <div style="font-size: 15px; font-weight: 700; color: #FF5252; margin-top: 4px;">
                        ${nextCpi ? `${nextCpi.country} · ${daysFromTodayLabel(nextCpi.dateIso)}` : 'Brak w zakresie'}
                    </div>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${nextCpi?.title || ''}">
                        ${nextCpi ? `${new Date(nextCpi.dateIso).toLocaleDateString('pl-PL')} · Prognoza: ${nextCpi.forecast ?? '—'}` : '—'}
                    </div>
                </div>

                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                    <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Najbliższa decyzja Fed / RPP</div>
                    <div style="font-size: 15px; font-weight: 700; color: #FFB300; margin-top: 4px;">
                        ${nextBank ? `${nextBank.country === 'PL' ? 'RPP' : nextBank.country === 'EU' ? 'EBC' : 'FED'} · ${daysFromTodayLabel(nextBank.dateIso)}` : 'Brak w zakresie'}
                    </div>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;" title="${nextBank?.title || ''}">
                        ${nextBank ? `${new Date(nextBank.dateIso).toLocaleDateString('pl-PL')} · Prognoza: ${nextBank.forecast ?? '—'}` : '—'}
                    </div>
                </div>

                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                    <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Wydarzenia w widoku</div>
                    <div style="font-size: 15px; font-weight: 700; color: var(--text-primary); margin-top: 4px;">
                        ${merged.length} łącznie
                    </div>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        EVTS: ${filteredEvts.length} · ECO: ${filteredEco.length}
                    </div>
                </div>
            </div>

            <!-- Pasek filtrów -->
            <div style="display: flex; flex-wrap: wrap; gap: 10px; align-items: center; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px;">
                <div style="display: flex; gap: 4px;">
                    ${mkBtn('typeFilter', 'all', 'Wszystkie', calendarState.typeFilter === 'all')}
                    ${mkBtn('typeFilter', 'evts', 'Wyniki (EVTS)', calendarState.typeFilter === 'evts')}
                    ${mkBtn('typeFilter', 'eco', 'Makro (ECO)', calendarState.typeFilter === 'eco')}
                </div>

                <div style="width: 1px; height: 20px; background: var(--border-color);"></div>

                <div style="display: flex; gap: 4px;">
                    ${mkBtn('horizonDays', '7', '7D', calendarState.horizonDays === 7)}
                    ${mkBtn('horizonDays', '14', '14D', calendarState.horizonDays === 14)}
                    ${mkBtn('horizonDays', '30', '30D', calendarState.horizonDays === 30)}
                    ${mkBtn('horizonDays', '90', '90D', calendarState.horizonDays === 90)}
                </div>

                <div style="width: 1px; height: 20px; background: var(--border-color);"></div>

                <div style="display: flex; gap: 4px;">
                    ${mkBtn('watchlistScope', 'all', 'Wszystkie watchlisty', calendarState.watchlistScope === 'all')}
                    ${mkBtn('watchlistScope', 'active', `Lista: ${currentWatchlistName}`, calendarState.watchlistScope === 'active')}
                </div>

                <div style="width: 1px; height: 20px; background: var(--border-color);"></div>

                <div style="display: flex; gap: 4px;">
                    ${mkBtn('macroFocus', 'key', 'CPI / PKB / Fed / RPP', calendarState.macroFocus === 'key')}
                    ${mkBtn('macroFocus', 'high_med', 'Wszystkie makro (High/Med)', calendarState.macroFocus === 'high_med')}
                </div>

                <div style="width: 1px; height: 20px; background: var(--border-color);"></div>

                <div style="display: flex; gap: 4px;">
                    ${mkBtn('countries', 'US_PL', 'US + PL', calendarState.countries === 'US_PL')}
                    ${mkBtn('countries', 'US', 'US', calendarState.countries === 'US')}
                    ${mkBtn('countries', 'PL', 'PL', calendarState.countries === 'PL')}
                    ${mkBtn('countries', 'US_PL_EU', 'US + PL + EU', calendarState.countries === 'US_PL_EU')}
                </div>
            </div>

            <!-- Zbiorcza tabela chronologiczna -->
            <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                    <thead>
                        <tr>
                            <th style="text-align: left; width: 90px;">Godz. / Sesja</th>
                            <th style="text-align: left; width: 95px;">Typ</th>
                            <th style="text-align: left;">Wydarzenie / Spółka</th>
                            <th style="text-align: right; width: 150px;">Konsensus (Prognoza)</th>
                            <th style="text-align: right; width: 130px;">Poprzedni / Zakres</th>
                            <th style="text-align: right; width: 110px;">Odczyt</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tableBodyHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // Podpięcie przycisków filtrów
    container.querySelectorAll('.cal-ctrl-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLButtonElement;
            const key = el.dataset.calKey as keyof CalendarState;
            const val = el.dataset.calVal!;

            const needsRefetch = key === 'horizonDays' || key === 'countries' || key === 'watchlistScope';

            if (key === 'horizonDays') {
                calendarState.horizonDays = Number(val) as 7 | 14 | 30 | 90;
            } else {
                (calendarState as any)[key] = val;
            }

            if (needsRefetch) {
                loadCalendarTab(false);
            } else {
                renderCalendarView();
            }
        });
    });

    document.getElementById('cal-refresh-btn')?.addEventListener('click', () => {
        loadCalendarTab(true);
    });
}


// ==========================================
// --- MODUŁ EQUITY SCREENER (FUND + TA) ---
// ==========================================

interface UiScreenerRule {
    id: number;
    field: string;
    op: 'gt' | 'gte' | 'lt' | 'lte';
    value: string;
}

const SCREENER_METRICS: { value: string; label: string; group: 'Fundamentalne' | 'Techniczne'; unit: string }[] = [
    { value: 'roic', label: 'ROIC (%)', group: 'Fundamentalne', unit: '%' },
    { value: 'roe', label: 'ROE (%)', group: 'Fundamentalne', unit: '%' },
    { value: 'debt_ebitda', label: 'Debt / EBITDA', group: 'Fundamentalne', unit: 'x' },
    { value: 'net_debt_ebitda', label: 'Net Debt / EBITDA', group: 'Fundamentalne', unit: 'x' },
    { value: 'peg', label: 'PEG Ratio', group: 'Fundamentalne', unit: '' },
    { value: 'pe', label: 'P/E Ratio (TTM)', group: 'Fundamentalne', unit: '' },
    { value: 'ev_ebitda', label: 'EV / EBITDA', group: 'Fundamentalne', unit: 'x' },
    { value: 'gross_margin', label: 'Gross Margin (%)', group: 'Fundamentalne', unit: '%' },
    { value: 'op_margin', label: 'Operating Margin (%)', group: 'Fundamentalne', unit: '%' },
    { value: 'net_margin', label: 'Net Margin (%)', group: 'Fundamentalne', unit: '%' },
    { value: 'rev_growth', label: 'Revenue Growth YoY (%)', group: 'Fundamentalne', unit: '%' },
    { value: 'div_yield', label: 'Dividend Yield (%)', group: 'Fundamentalne', unit: '%' },
    { value: 'market_cap_m', label: 'Market Cap (mln)', group: 'Fundamentalne', unit: 'M' },
    { value: 'rsi', label: 'RSI (14)', group: 'Techniczne', unit: '' },
    { value: 'change_pct', label: 'Zmiana dzienna (%)', group: 'Techniczne', unit: '%' },
    { value: 'rel_vol', label: 'Relative Volume (10d)', group: 'Techniczne', unit: 'x' }
];

let nextScreenerRuleId = 10;

const screenerState = {
    initialized: false,
    universe: 'SP500' as 'SP500' | 'NASDAQ100' | 'NASDAQ' | 'US_ALL' | 'GPW' | 'WIG20',
    sector: 'ALL',
    priceVsSma200: 'any' as 'any' | 'above' | 'below',
    macdBullish: false,
    rules: [
        { id: 1, field: 'roic', op: 'gt', value: '15' },
        { id: 2, field: 'debt_ebitda', op: 'lt', value: '2' },
        { id: 3, field: 'rsi', op: 'lt', value: '35' },
        { id: 4, field: 'peg', op: 'lt', value: '1.2' }
    ] as UiScreenerRule[],
    sortBy: 'marketCap',
    sortOrder: 'desc' as 'asc' | 'desc',
    loading: false,
    error: null as string | null,
    totalMatched: 0,
    totalScanned: 0,
    rows: [] as any[]
};

const SCREENER_PRESETS: Record<string, { label: string; priceVsSma200?: 'any' | 'above' | 'below'; macdBullish?: boolean; rules: Omit<UiScreenerRule, 'id'>[] }> = {
    quality_oversold: {
        label: 'Quality Oversold (ROIC>15, D/EBITDA<2, RSI<35, PEG<1.2)',
        priceVsSma200: 'any',
        macdBullish: false,
        rules: [
            { field: 'roic', op: 'gt', value: '15' },
            { field: 'debt_ebitda', op: 'lt', value: '2' },
            { field: 'rsi', op: 'lt', value: '35' },
            { field: 'peg', op: 'lt', value: '1.2' }
        ]
    },
    garp: {
        label: 'GARP (ROIC>12, PEG<1.5, RevGr>10%)',
        priceVsSma200: 'above',
        macdBullish: false,
        rules: [
            { field: 'roic', op: 'gt', value: '12' },
            { field: 'peg', op: 'lt', value: '1.5' },
            { field: 'rev_growth', op: 'gt', value: '10' },
            { field: 'pe', op: 'lt', value: '30' }
        ]
    },
    value_low_debt: {
        label: 'Value + Niski Dług (P/E<15, EV/EBITDA<10, D/EBITDA<2)',
        priceVsSma200: 'any',
        macdBullish: false,
        rules: [
            { field: 'pe', op: 'lt', value: '15' },
            { field: 'ev_ebitda', op: 'lt', value: '10' },
            { field: 'debt_ebitda', op: 'lt', value: '2' }
        ]
    },
    dividend_safe: {
        label: 'Dywidendowe (Yield>3%, ROE>10%, D/EBITDA<2.5)',
        priceVsSma200: 'any',
        macdBullish: false,
        rules: [
            { field: 'div_yield', op: 'gt', value: '3' },
            { field: 'roe', op: 'gt', value: '10' },
            { field: 'debt_ebitda', op: 'lt', value: '2.5' }
        ]
    },
    rsi_bounce: {
        label: 'Silne wyprzedanie (RSI<30, MCap>1000M)',
        priceVsSma200: 'any',
        macdBullish: false,
        rules: [
            { field: 'rsi', op: 'lt', value: '30' },
            { field: 'market_cap_m', op: 'gt', value: '1000' }
        ]
    }
};

function initAndRenderScreener() {
    renderScreenerView();
    if (!screenerState.initialized) {
        screenerState.initialized = true;
        runScreenerScan();
    }
}

async function runScreenerScan() {
    const api = (window as any).electronAPI;
    if (!api?.runEquityScreener) return;

    screenerState.loading = true;
    screenerState.error = null;
    renderScreenerView();

    const parsedRules = screenerState.rules
        .map(r => ({ field: r.field, op: r.op, value: parseFloat(r.value.replace(',', '.')) }))
        .filter(r => Number.isFinite(r.value));

    try {
        const res = await api.runEquityScreener({
            universe: screenerState.universe,
            sector: screenerState.sector,
            priceVsSma200: screenerState.priceVsSma200,
            macdBullish: screenerState.macdBullish,
            rules: parsedRules,
            sortBy: screenerState.sortBy,
            sortOrder: screenerState.sortOrder,
            limit: 120
        });

        if (res?.error) {
            screenerState.error = res.error;
            screenerState.rows = [];
            screenerState.totalMatched = 0;
        } else {
            screenerState.rows = res?.rows || [];
            screenerState.totalMatched = res?.totalMatched || 0;
            screenerState.totalScanned = res?.totalScanned || 0;
        }
    } catch (err: any) {
        screenerState.error = err?.message || 'Błąd skanowania rynku.';
        screenerState.rows = [];
    } finally {
        screenerState.loading = false;
        renderScreenerView();
    }
}

function formatScreenerCap(num: number | null, currency: string): string {
    if (num == null || !Number.isFinite(num)) return '—';
    const prefix = currency === 'USD' ? '$' : '';
    const suffix = currency && currency !== 'USD' ? ` ${currency}` : '';
    if (num >= 1e12) return `${prefix}${(num / 1e12).toFixed(2)}T${suffix}`;
    if (num >= 1e9) return `${prefix}${(num / 1e9).toFixed(2)}B${suffix}`;
    if (num >= 1e6) return `${prefix}${(num / 1e6).toFixed(1)}M${suffix}`;
    return `${prefix}${num.toLocaleString()}${suffix}`;
}

function openScreenerTicker(yahooTicker: string, targetTab: 'overview' | 'ta' = 'overview') {
    if (!yahooTicker) return;
    if (targetTab === 'ta') {
        currentLoadedTicker = yahooTicker.toUpperCase();
        pendingSecTicker = currentLoadedTicker;
        updateWatchlistButtonState();
        const taBtn = document.querySelector('.main-tab-btn[data-maintab="ta"]') as HTMLButtonElement | null;
        if (taBtn) taBtn.click();
        sendTickerToTa(currentLoadedTicker);
        return;
    }
    const overviewBtn = document.querySelector('.main-tab-btn[data-maintab="overview"]') as HTMLButtonElement | null;
    if (overviewBtn) overviewBtn.click();
    loadSecData(yahooTicker);
}

function addScreenerTickerToWatchlist(yahooTicker: string, e: Event) {
    e.stopPropagation();
    const tk = yahooTicker.toUpperCase();
    const activeList = getActiveWatchlist();
    if (!activeList.includes(tk)) {
        activeList.push(tk);
        saveWatchlists();
        renderWatchlist();
        updateWatchlistButtonState();
        renderScreenerView();
    }
}

(window as any).openScreenerTicker = openScreenerTicker;
(window as any).addScreenerTickerToWatchlist = addScreenerTickerToWatchlist;

function renderScreenerView() {
    const container = document.getElementById('screener-container');
    if (!container) return;

    const activeWl = getActiveWatchlist();

    const universes: { id: typeof screenerState.universe; label: string }[] = [
        { id: 'SP500', label: 'S&P 500' },
        { id: 'NASDAQ100', label: 'NASDAQ 100' },
        { id: 'NASDAQ', label: 'Cały NASDAQ' },
        { id: 'US_ALL', label: 'USA (NYSE + NASDAQ)' },
        { id: 'GPW', label: 'GPW (Warszawa)' },
        { id: 'WIG20', label: 'WIG20' }
    ];

    const fundOptions = SCREENER_METRICS.filter(m => m.group === 'Fundamentalne')
        .map(m => `<option value="${m.value}">${m.label}</option>`).join('');
    const taOptions = SCREENER_METRICS.filter(m => m.group === 'Techniczne')
        .map(m => `<option value="${m.value}">${m.label}</option>`).join('');

    const rulesHtml = screenerState.rules.map(rule => `
        <div class="scr-rule-row" data-rule-id="${rule.id}" style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
            <select class="scr-field-select scr-input" data-rule-id="${rule.id}" style="min-width: 190px;">
                <optgroup label="Fundamentalne">${fundOptions}</optgroup>
                <optgroup label="Techniczne">${taOptions}</optgroup>
            </select>
            <select class="scr-op-select scr-input" data-rule-id="${rule.id}" style="width: 72px;">
                <option value="gt" ${rule.op === 'gt' ? 'selected' : ''}>&gt;</option>
                <option value="gte" ${rule.op === 'gte' ? 'selected' : ''}>&gt;=</option>
                <option value="lt" ${rule.op === 'lt' ? 'selected' : ''}>&lt;</option>
                <option value="lte" ${rule.op === 'lte' ? 'selected' : ''}>&lt;=</option>
            </select>
            <input type="number" step="any" class="scr-val-input scr-input" data-rule-id="${rule.id}" value="${rule.value}" placeholder="Wartość" style="width: 105px;">
            <button class="scr-remove-rule" data-rule-id="${rule.id}" title="Usuń warunek" style="background: none; border: none; color: var(--text-secondary); cursor: pointer; padding: 4px 6px;">
                <i class="fa-solid fa-xmark"></i>
            </button>
        </div>
    `).join('');

    const sortArrow = (key: string) => {
        if (screenerState.sortBy !== key) return '';
        return screenerState.sortOrder === 'asc' ? ' ▲' : ' ▼';
    };

    let rowsHtml = '';
    if (screenerState.loading) {
        rowsHtml = `
            <tr>
                <td colspan="11" style="text-align: center; padding: 48px; color: var(--text-secondary);">
                    <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                    Skanowanie rynku (${screenerState.universe})...
                </td>
            </tr>`;
    } else if (screenerState.error) {
        rowsHtml = `
            <tr>
                <td colspan="11" style="text-align: center; padding: 36px; color: var(--red);">
                    ${screenerState.error}
                </td>
            </tr>`;
    } else if (screenerState.rows.length === 0) {
        rowsHtml = `
            <tr>
                <td colspan="11" style="text-align: center; padding: 48px; color: var(--text-secondary);">
                    Brak spółek spełniających wszystkie wybrane warunki jednocześnie. Poluzuj kryteria (np. RSI &lt; 45 lub PEG &lt; 2) i zeskanuj ponownie.
                </td>
            </tr>`;
    } else {
        rowsHtml = screenerState.rows.map(row => {
            const chg = row.changePct;
            const chgColor = chg == null ? 'var(--text-secondary)' : chg >= 0 ? 'var(--green)' : 'var(--red)';
            const chgStr = chg != null ? `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%` : '—';

            const rsiColor = row.rsi == null ? 'var(--text-secondary)' : row.rsi <= 35 ? 'var(--green)' : row.rsi >= 70 ? 'var(--red)' : 'var(--text-primary)';
            const smaStr = row.distSma200Pct != null ? `${row.distSma200Pct >= 0 ? '+' : ''}${row.distSma200Pct.toFixed(1)}%` : '—';
            const smaColor = row.distSma200Pct == null ? 'var(--text-secondary)' : row.distSma200Pct >= 0 ? 'var(--green)' : 'var(--red)';

            const inWl = activeWl.includes(row.yahooTicker.toUpperCase());

            return `
                <tr class="row-normal cal-evts-row" onclick="window.openScreenerTicker('${row.yahooTicker}', 'overview')" style="cursor: pointer;">
                    <td style="text-align: left;">
                        <div style="display: flex; align-items: center; gap: 8px;">
                            <span style="font-weight: 700; color: var(--text-primary);">${row.ticker}</span>
                            <span style="font-size: 10px; color: var(--text-secondary); border: 1px solid var(--border-color); padding: 1px 4px; border-radius: 3px;">${row.exchange}</span>
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); max-width: 190px; overflow: hidden; text-overflow: ellipsis;" title="${row.name} · ${row.sector}">
                            ${row.name}
                        </div>
                    </td>
                    <td style="text-align: right;">
                        <div style="font-weight: 600;">${row.price != null ? row.price.toFixed(2) : '—'}</div>
                        <div style="font-size: 11px; color: ${chgColor};">${chgStr}</div>
                    </td>
                    <td style="text-align: right;">${formatScreenerCap(row.marketCap, row.currency)}</td>
                    <td style="text-align: right;">${row.pe != null ? row.pe.toFixed(1) : '—'}</td>
                    <td style="text-align: right; font-weight: 600;">${row.peg != null ? row.peg.toFixed(2) : '—'}</td>
                    <td style="text-align: right;">${row.evEbitda != null ? row.evEbitda.toFixed(1) : '—'}</td>
                    <td style="text-align: right; font-weight: 600; color: ${row.roic != null && row.roic >= 15 ? 'var(--green)' : 'var(--text-primary)'};">
                        ${row.roic != null ? row.roic.toFixed(1) + '%' : '—'}
                    </td>
                    <td style="text-align: right; color: ${row.debtToEbitda != null && row.debtToEbitda <= 2 ? 'var(--green)' : 'var(--text-primary)'};">
                        ${row.debtToEbitda != null ? row.debtToEbitda.toFixed(2) + 'x' : '—'}
                    </td>
                    <td style="text-align: right; font-weight: 600; color: ${rsiColor};">
                        ${row.rsi != null ? row.rsi.toFixed(1) : '—'}
                    </td>
                    <td style="text-align: right; color: ${smaColor};">${smaStr}</td>
                    <td style="text-align: right; white-space: nowrap;">
                        <button onclick="event.stopPropagation(); window.openScreenerTicker('${row.yahooTicker}', 'ta')" title="Otwórz wykres techniczny" style="background: none; border: 1px solid var(--border-color); border-radius: 4px; color: var(--text-primary); cursor: pointer; padding: 3px 6px; font-size: 11px; margin-right: 4px;">
                            <i class="fa-solid fa-chart-line"></i>
                        </button>
                        <button onclick="window.addScreenerTickerToWatchlist('${row.yahooTicker}', event)" title="${inWl ? 'Już na aktywnej liście' : 'Dodaj do aktywnej watchlisty'}" style="background: none; border: 1px solid var(--border-color); border-radius: 4px; color: ${inWl ? 'var(--green)' : 'var(--text-primary)'}; cursor: pointer; padding: 3px 6px; font-size: 11px;">
                            <i class="fa-solid ${inWl ? 'fa-check' : 'fa-plus'}"></i>
                        </button>
                    </td>
                </tr>`;
        }).join('');
    }

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">Equity Screener (Fundamentalne + Techniczne)</h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        Skanowanie S&amp;P 500, NASDAQ i GPW po ROIC, Debt/EBITDA, PEG, RSI oraz trendzie SMA200 / MACD
                    </div>
                </div>
                <div style="font-size: 12px; color: var(--text-secondary);">
                    Dopasowano: <strong style="color: var(--text-primary);">${screenerState.totalMatched}</strong> spółek
                </div>
            </div>

            <!-- Wybór rynku (Universe) i presetów -->
            <div style="display: flex; flex-direction: column; gap: 10px; background: var(--bg-secondary, rgba(150,150,150,0.06)); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                    <span style="font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-right: 4px;">Rynek:</span>
                    ${universes.map(u => `
                        <button class="scr-universe-btn scr-pill ${screenerState.universe === u.id ? 'active' : ''}" data-universe="${u.id}">
                            ${u.label}
                        </button>
                    `).join('')}
                </div>

                <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center;">
                    <span style="font-size: 12px; font-weight: 600; color: var(--text-secondary); margin-right: 4px;">Presety:</span>
                    ${Object.entries(SCREENER_PRESETS).map(([key, p]) => `
                        <button class="scr-preset-btn scr-pill" data-preset="${key}">${p.label}</button>
                    `).join('')}
                </div>
            </div>

            <!-- Kreator reguł -->
            <div style="display: flex; flex-direction: column; gap: 10px; background: var(--bg-secondary, rgba(150,150,150,0.06)); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                    <span style="font-size: 13px; font-weight: 700; color: var(--text-primary);">Warunki filtrowania (AND)</span>
                    <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                        <select id="scr-sma200-select" class="scr-input" style="font-size: 12px;">
                            <option value="any" ${screenerState.priceVsSma200 === 'any' ? 'selected' : ''}>SMA 200: Dowolnie</option>
                            <option value="above" ${screenerState.priceVsSma200 === 'above' ? 'selected' : ''}>Cena &gt; SMA 200 (Trend wzrostowy)</option>
                            <option value="below" ${screenerState.priceVsSma200 === 'below' ? 'selected' : ''}>Cena &lt; SMA 200 (Trend spadkowy)</option>
                        </select>
                        <label style="display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--text-primary); cursor: pointer;">
                            <input type="checkbox" id="scr-macd-check" ${screenerState.macdBullish ? 'checked' : ''}>
                            MACD &gt; Signal
                        </label>
                    </div>
                </div>

                <div id="scr-rules-list" style="display: flex; flex-direction: column; gap: 8px;">
                    ${rulesHtml || '<div style="font-size: 12px; color: var(--text-secondary);">Brak aktywnych reguł liczbowych — zostaną pobrane największe spółki z wybranego rynku.</div>'}
                </div>

                <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px;">
                    <button id="scr-add-rule-btn" class="scr-pill">+ Dodaj warunek</button>
                    <button id="scr-clear-rules-btn" class="scr-pill">Wyczyść reguły</button>
                    <button id="scr-run-btn" style="margin-left: auto; background: var(--accent-color); color: #fff; border: none; border-radius: 6px; padding: 7px 16px; font-weight: 600; font-size: 13px; cursor: pointer;">
                        <i class="fa-solid fa-magnifying-glass" style="margin-right: 6px;"></i>Skanuj rynek
                    </button>
                </div>
            </div>

            <!-- Tabela wyników -->
            <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                    <thead>
                        <tr>
                            <th class="scr-sort-th" data-sort="ticker" style="text-align: left; cursor: pointer;">Spółka${sortArrow('ticker')}</th>
                            <th class="scr-sort-th" data-sort="changePct" style="text-align: right; cursor: pointer;">Cena / 1D${sortArrow('changePct')}</th>
                            <th class="scr-sort-th" data-sort="marketCap" style="text-align: right; cursor: pointer;">MCap${sortArrow('marketCap')}</th>
                            <th class="scr-sort-th" data-sort="pe" style="text-align: right; cursor: pointer;">P/E${sortArrow('pe')}</th>
                            <th class="scr-sort-th" data-sort="peg" style="text-align: right; cursor: pointer;">PEG${sortArrow('peg')}</th>
                            <th class="scr-sort-th" data-sort="evEbitda" style="text-align: right; cursor: pointer;">EV/EBITDA${sortArrow('evEbitda')}</th>
                            <th class="scr-sort-th" data-sort="roic" style="text-align: right; cursor: pointer;">ROIC${sortArrow('roic')}</th>
                            <th class="scr-sort-th" data-sort="debtToEbitda" style="text-align: right; cursor: pointer;">Debt/EBITDA${sortArrow('debtToEbitda')}</th>
                            <th class="scr-sort-th" data-sort="rsi" style="text-align: right; cursor: pointer;">RSI(14)${sortArrow('rsi')}</th>
                            <th class="scr-sort-th" data-sort="distSma200Pct" style="text-align: right; cursor: pointer;">vs SMA200${sortArrow('distSma200Pct')}</th>
                            <th style="text-align: right;">Akcje</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rowsHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // Ustawienie aktualnie wybranych metryk w <select>
    screenerState.rules.forEach(rule => {
        const sel = container.querySelector(`.scr-field-select[data-rule-id="${rule.id}"]`) as HTMLSelectElement | null;
        if (sel) sel.value = rule.field;
    });

    // Event listenery
    container.querySelectorAll('.scr-universe-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            screenerState.universe = (e.currentTarget as HTMLElement).dataset.universe as any;
            runScreenerScan();
        });
    });

    container.querySelectorAll('.scr-preset-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const key = (e.currentTarget as HTMLElement).dataset.preset!;
            const preset = SCREENER_PRESETS[key];
            if (!preset) return;
            screenerState.priceVsSma200 = preset.priceVsSma200 || 'any';
            screenerState.macdBullish = Boolean(preset.macdBullish);
            screenerState.rules = preset.rules.map(r => ({ ...r, id: nextScreenerRuleId++ }));
            runScreenerScan();
        });
    });

    container.querySelectorAll('.scr-field-select').forEach(el => {
        el.addEventListener('change', (e) => {
            const target = e.currentTarget as HTMLSelectElement;
            const id = Number(target.dataset.ruleId);
            const rule = screenerState.rules.find(r => r.id === id);
            if (rule) rule.field = target.value;
        });
    });

    container.querySelectorAll('.scr-op-select').forEach(el => {
        el.addEventListener('change', (e) => {
            const target = e.currentTarget as HTMLSelectElement;
            const id = Number(target.dataset.ruleId);
            const rule = screenerState.rules.find(r => r.id === id);
            if (rule) rule.op = target.value as any;
        });
    });

    container.querySelectorAll('.scr-val-input').forEach(el => {
        el.addEventListener('input', (e) => {
            const target = e.currentTarget as HTMLInputElement;
            const id = Number(target.dataset.ruleId);
            const rule = screenerState.rules.find(r => r.id === id);
            if (rule) rule.value = target.value;
        });
        el.addEventListener('keydown', (e) => {
            if ((e as KeyboardEvent).key === 'Enter') runScreenerScan();
        });
    });

    container.querySelectorAll('.scr-remove-rule').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = Number((e.currentTarget as HTMLElement).dataset.ruleId);
            screenerState.rules = screenerState.rules.filter(r => r.id !== id);
            renderScreenerView();
        });
    });

    document.getElementById('scr-sma200-select')?.addEventListener('change', (e) => {
        screenerState.priceVsSma200 = (e.currentTarget as HTMLSelectElement).value as any;
    });

    document.getElementById('scr-macd-check')?.addEventListener('change', (e) => {
        screenerState.macdBullish = (e.currentTarget as HTMLInputElement).checked;
    });

    document.getElementById('scr-add-rule-btn')?.addEventListener('click', () => {
        screenerState.rules.push({ id: nextScreenerRuleId++, field: 'pe', op: 'lt', value: '20' });
        renderScreenerView();
    });

    document.getElementById('scr-clear-rules-btn')?.addEventListener('click', () => {
        screenerState.rules = [];
        screenerState.priceVsSma200 = 'any';
        screenerState.macdBullish = false;
        renderScreenerView();
    });

    document.getElementById('scr-run-btn')?.addEventListener('click', () => {
        runScreenerScan();
    });

    container.querySelectorAll('.scr-sort-th').forEach(th => {
        th.addEventListener('click', (e) => {
            const key = (e.currentTarget as HTMLElement).dataset.sort!;
            if (screenerState.sortBy === key) {
                screenerState.sortOrder = screenerState.sortOrder === 'desc' ? 'asc' : 'desc';
            } else {
                screenerState.sortBy = key;
                screenerState.sortOrder = 'desc';
            }
            // Natychmiastowe lokalne sortowanie bez ponownego zapytania do sieci
            const dir = screenerState.sortOrder === 'asc' ? 1 : -1;
            screenerState.rows.sort((a, b) => {
                const va = a[key];
                const vb = b[key];
                if (va == null && vb == null) return 0;
                if (va == null) return 1;
                if (vb == null) return -1;
                if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
                return (Number(va) - Number(vb)) * dir;
            });
            renderScreenerView();
        });
    });
}
