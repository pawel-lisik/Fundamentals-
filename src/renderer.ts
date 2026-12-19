declare const Chart: any;
let sectorPriceData: any[] | null = null;
let periodEndDates: Record<string, number> = {};

let chartInstance: any = null; // Przechowuje instancję wykresu do jej niszczenia prz
let peChartInstance: any = null;
let currentNews: any[] = [];
let similarCompaniesData: any[] = [];
let currentLoadedTicker: string | null = null;


type AssetClass = 'equity' | 'index' | 'commodity' | 'currency';

let currentAssetClass: AssetClass = 'equity';

const lastLoadedByClass: Record<AssetClass, string | null> = {
    equity: null,
    index: '^GSPC',
    commodity: 'GC=F',
    currency: 'EURUSD=X'
};

const COMMODITY_ALIAS_MAP: Record<string, string> = {
    GOLD: 'GC=F', XAU: 'GC=F', 'GC=F': 'GC=F',
    SILVER: 'SI=F', XAG: 'SI=F', 'SI=F': 'SI=F',
    OIL: 'CL=F', WTI: 'CL=F', CRUDE: 'CL=F', 'CL=F': 'CL=F',
    BRENT: 'BZ=F', 'BZ=F': 'BZ=F',
    NATGAS: 'NG=F', GAS: 'NG=F', 'NG=F': 'NG=F',
    COPPER: 'HG=F', 'HG=F': 'HG=F',
    PLATINUM: 'PL=F', 'PL=F': 'PL=F',
    PALLADIUM: 'PA=F', 'PA=F': 'PA=F',
    CORN: 'ZC=F', 'ZC=F': 'ZC=F',
    WHEAT: 'ZW=F', 'ZW=F': 'ZW=F',
    SOYBEANS: 'ZS=F', 'ZS=F': 'ZS=F',
    COFFEE: 'KC=F', 'KC=F': 'KC=F',
    COCOA: 'CC=F', 'CC=F': 'CC=F'
};

const CURRENCY_ALIAS_MAP: Record<string, string> = {
    EURUSD: 'EURUSD=X', 'EUR/USD': 'EURUSD=X', 'EURUSD=X': 'EURUSD=X',
    USDPLN: 'USDPLN=X', 'USD/PLN': 'USDPLN=X', 'USDPLN=X': 'USDPLN=X',
    EURPLN: 'EURPLN=X', 'EUR/PLN': 'EURPLN=X', 'EURPLN=X': 'EURPLN=X',
    GBPUSD: 'GBPUSD=X', 'GBP/USD': 'GBPUSD=X', 'GBPUSD=X': 'GBPUSD=X',
    USDJPY: 'USDJPY=X', 'USD/JPY': 'USDJPY=X', 'USDJPY=X': 'USDJPY=X',
    USDCHF: 'USDCHF=X', 'USD/CHF': 'USDCHF=X', 'USDCHF=X': 'USDCHF=X',
    CHFPLN: 'CHFPLN=X', 'CHF/PLN': 'CHFPLN=X', 'CHFPLN=X': 'CHFPLN=X',
    GBPPLN: 'GBPPLN=X', 'GBP/PLN': 'GBPPLN=X', 'GBPPLN=X': 'GBPPLN=X',
    AUDUSD: 'AUDUSD=X', 'AUD/USD': 'AUDUSD=X', 'AUDUSD=X': 'AUDUSD=X',
    USDCAD: 'USDCAD=X', 'USD/CAD': 'USDCAD=X', 'USDCAD=X': 'USDCAD=X',
    DXY: 'DX-Y.NYB', 'DX-Y.NYB': 'DX-Y.NYB'
};

function resolveAssetSymbol(rawTicker: string): string {
    const clean = String(rawTicker || '').trim().toUpperCase();
    if (!clean) return '';
    if (WEI_INDEX_ALIAS_MAP[clean]) {
        return WEI_INDEX_YAHOO_MAP[WEI_INDEX_ALIAS_MAP[clean]] || clean;
    }
    if (COMMODITY_ALIAS_MAP[clean]) return COMMODITY_ALIAS_MAP[clean];
    if (CURRENCY_ALIAS_MAP[clean]) return CURRENCY_ALIAS_MAP[clean];
    return clean;
}

function detectAssetClass(ticker: string | null, quoteInfo?: any): AssetClass {
    const qt = String(quoteInfo?.quoteType || '').toUpperCase();
    if (qt === 'INDEX') return 'index';
    if (qt === 'FUTURE') return 'commodity';
    if (qt === 'CURRENCY') return 'currency';

    const tk = String(ticker || '').trim().toUpperCase();
    if (!tk) return 'equity';
    if (tk.endsWith('=X') || tk === 'DX-Y.NYB' || Boolean(CURRENCY_ALIAS_MAP[tk])) return 'currency';
    if (tk.endsWith('=F') || Boolean(COMMODITY_ALIAS_MAP[tk])) return 'commodity';
    if (
        tk.startsWith('^') ||
        Boolean(WEI_INDEX_ALIAS_MAP[tk]) ||
        Object.values(WEI_INDEX_YAHOO_MAP).includes(tk)
    ) {
        return 'index';
    }
    return 'equity';
}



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
let currentMainTab: 'overview' | 'statements' | 'indicators' | 'dividends' | 'macro' | 'earnings' | 'ta' | 'calendar' | 'screener' | 'anr' | 'ownership' | 'filings' | 'supplychain' | 'transcript' | 'esg' | 'news' | 'topnews' | 'corpactions' | 'tickeractions' | 'finder' | 'companyCalendar' | 'watchlists' | 'kpic' | 'neco' | 'wei' | 'rskc' | 'ecfc' | 'wirp' | 'ifmo' | 'cris' | 'ecsu' | 'fxca' | 'pdf' | 'portfolio'| 'rv'| 'eqrv' | 'beta' | 'ip' | 'omon' | 'gf' = 'overview';

type StatementSubTab = 'income' | 'balance' | 'cashflow' | 'ratios' | 'segments';
let currentTab: StatementSubTab = 'income';


let currentPeriod: 'annual' | 'quarterly' = 'annual';

let lastSecLoadedTicker: string | null = null;
let pendingSecTicker: string | null = null;

let currentAnrData: any = null;
let anrRange: '6M' | '1Y' | '2Y' | '5Y' | 'MAX' = '2Y';
let anrFilterMode: 'latest_per_firm' | 'all' = 'latest_per_firm';
let anrSearchFirm = '';
let anrMainChartInstance: any = null;
let anrSpreadChartInstance: any = null;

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


    if (msg.type === 'PF_OPEN_SETTINGS') {
    navigateToBbgAction(BBG_ACTIONS.PDF, null);
    return;
    }

    if (msg.type === 'TA_TOGGLE_SIDEBAR') {
        document.body.classList.toggle('sidebar-hidden');
        syncSidebarStateToTa();
        return;
    }

    if (msg.type === 'TA_TOGGLE_BBG_MENU') {
        const modal = document.getElementById('bbg-menu-modal');
        if (modal?.style.display === 'flex') closeBbgMenu();
        else openBbgMenu();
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

    if (msg.type === 'PF_IPC_REQ') {
        const { reqId, channel, args } = msg;
        const api = (window as any).electronAPI;
        try {
            const data = await api.pfInvoke(channel, ...(Array.isArray(args) ? args : []));
            (e.source as WindowProxy | null)?.postMessage({ type: 'PF_IPC_RES', reqId, data }, '*');
        } catch (err: any) {
            (e.source as WindowProxy | null)?.postMessage(
                { type: 'PF_IPC_RES', reqId, error: err?.message || 'Błąd komunikacji Portfolio IPC' },
                '*'
            );
        }
        return;
    }

    if (msg.type === 'PF_OPEN_IN_FUNDAMENTALS' && msg.ticker) {
        navigateToBbgAction(BBG_ACTIONS.DES, String(msg.ticker));
        return;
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



let indChartProfit: any = null;
let indChartAssetUtil: any = null;
let indChartLeverage: any = null;
let indChartLiquid: any = null;
let indChartGrowth: any = null;


let activeProfitChart = 'Return on Equity';
let activeAssetUtilChart = 'Asset Turnover';
let activeLeverageChart = 'Debt to Equity';
let activeLiquidChart = 'Current';
let activeGrowthChart = 'Revenue Growth';

(window as any).switchIndChart = function(section: string, chartName: string) {
    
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
            if (reportBtn) {
        reportBtn.style.display = currentAssetClass === 'equity' && rawSecData ? 'flex' : 'none';
    }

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
type MainTab =
    | 'overview'
    | 'statements'
    | 'indicators'
    | 'dividends'
    | 'macro'
    | 'earnings'
    | 'ta'
    | 'calendar'
    | 'screener'
    | 'anr'
    | 'ownership'
    | 'filings'
    | 'supplychain'
    | 'transcript'
    | 'esg'
    | 'news'
    | 'topnews'
    | 'corpactions'
    | 'tickeractions'
    | 'finder'
    | 'companyCalendar'
    | 'watchlists'
    | 'kpic'
    | 'neco'
    | 'wei'
    | 'rskc'
    | 'ecfc' 
    | 'wirp'
    | 'ifmo' 
    | 'cris' 
    | 'ecsu'
    | 'fxca'
    | 'pdf'
    | 'portfolio'
    | 'rv'
    | 'eqrv'
    | 'beta'
    | 'ip'
    | 'omon'
    | 'gf'
    ;

const VIEW_CONTAINERS = [
    'overview-info-container',
    'table-container',
    'chart-wrapper',
    'no-data-msg',
    'dividend-table-container',
    'earnings-container',
    'macro-container',
    'calendar-container',
    'screener-container',
    'anr-container',
    'ownership-container',
    'filings-container',
    'supplychain-container',
    'transcript-container',
    'esg-container',
    'news-container',
    'topnews-container',
    'corpactions-container',
    'tickeractions-container',
    'finder-container',
    'companyCalendar-container',
    'watchlists-container',
    'kpic-container',
    'neco-container',
    'wei-container',
    'rskc-container',
    'ecfc-container', 
    'wirp-container',

    'ifmo-container', 
    'cris-container', 
    'ecsu-container',
    'fxca-container',
    'pdf-container',
    'rv-container',
    'eqrv-container',
    'beta-container',
    'ip-container',
    'omon-container',
    'gf-container'
] as const;

const TAB_LAYOUT: Record<MainTab, {
    show?: string[];
    subTabs?: boolean;
    periodToggle?: boolean;
    statementsInfo?: boolean;
    dupontBtn?: boolean;
    standalone?: boolean; // zakładki niezależne od wybranej spółki (nie czekają na SEC)
}> = {
    overview:   { show: ['overview-info-container'] },
    statements: { show: ['table-container'], subTabs: true, periodToggle: true, statementsInfo: true },
    indicators: { show: ['table-container'], periodToggle: true, dupontBtn: true },
    dividends:  { show: ['table-container', 'dividend-table-container'], periodToggle: true },
    earnings:   { show: ['earnings-container'] },
    anr:        { show: ['anr-container'] },
    macro:      { show: ['macro-container'], standalone: true },
    calendar:   { show: ['calendar-container'], standalone: true },
    screener:   { show: ['screener-container'], standalone: true },
    ta:         { standalone: true },
    ownership: { show: ['ownership-container'] },
    filings: { show: ['filings-container'] },
    supplychain: { show: ['supplychain-container'] },
    transcript: { show: ['transcript-container'] },
    esg: { show: ['esg-container'] },
    news:    { show: ['news-container'] },
    topnews: { show: ['topnews-container'], standalone: true },
    corpactions:   { show: ['corpactions-container'], standalone: true },
    tickeractions: { show: ['tickeractions-container'] },
    finder: { show: ['finder-container'] },
    watchlists: { show: ['watchlists-container'] },
    kpic: { show: ['kpic-container'] },
    neco: { show: ['neco-container'] },
    companyCalendar: { show: ['companyCalendar-container'], standalone: true },
    wei: {show: ['wei-container'], standalone: true },
    rskc: { show: ['rskc-container'] },
    ecfc: { show: ['ecfc-container'], standalone: true },
    wirp: { show: ['wirp-container'], standalone: true },

    ifmo: { show: ['ifmo-container'], standalone: true },
    cris: { show: ['cris-container'], standalone: true },
    ecsu: { show: ['ecsu-container'], standalone: true },
    fxca: { show: ['fxca-container'], standalone: true },
    pdf: { show: ['pdf-container'], standalone: true },
    portfolio: { standalone: true },
    rv:   { show: ['rv-container'] },
    eqrv: { show: ['eqrv-container'] },
    beta: { show: ['beta-container'] },
    ip: { show: ['ip-container'], standalone: true },
    omon: { show: ['omon-container'] },
    gf: { show: ['gf-container'] },




};

function setDisplay(id: string, display: string) {
    const el = document.getElementById(id);
    if (el) el.style.display = display;
}

let pendingPortfolioView: string | null = null;
let currentPortfolioView: string = 'dashboard';

function postToPortfolio(payload: any) {
    const frame = document.getElementById('portfolio-frame') as HTMLIFrameElement | null;
    frame?.contentWindow?.postMessage(payload, '*');
}

type AppThemeMode = 'system' | 'dark' | 'light';

function getSavedAppTheme(): AppThemeMode {
    const val = localStorage.getItem('appTheme');
    return val === 'dark' || val === 'light' || val === 'system' ? val : 'system';
}

function resolveEffectiveTheme(mode: AppThemeMode): 'dark' | 'light' {
    if (mode === 'dark' || mode === 'light') return mode;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function broadcastThemeToIframes(mode: AppThemeMode) {
    const resolved = resolveEffectiveTheme(mode);
    const payload = { type: 'APP_THEME_CHANGE', theme: mode, resolved };
    postToTa(payload);
    postToPortfolio(payload);
}

function applyGlobalTheme(mode: AppThemeMode, persist = true) {
    if (persist) localStorage.setItem('appTheme', mode);
    const resolved = resolveEffectiveTheme(mode);
    document.documentElement.dataset.theme = resolved;
    broadcastThemeToIframes(mode);
}

function notifyPortfolioSettingsUpdated() {
    postToPortfolio({ type: 'APP_SETTINGS_UPDATED' });
}

// Inicjalizacja motywu przy starcie aplikacji i nasłuch zmian motywu systemu
applyGlobalTheme(getSavedAppTheme(), false);

window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (getSavedAppTheme() === 'system') {
        applyGlobalTheme('system', false);
    }
});

// Wysłanie aktualnego motywu do ta-frame od razu po jego załadowaniu
document.addEventListener('DOMContentLoaded', () => {
    const taFrame = document.getElementById('ta-frame') as HTMLIFrameElement | null;
    taFrame?.addEventListener('load', () => {
        broadcastThemeToIframes(getSavedAppTheme());
    });
});

function syncMainTabLayout(tab: MainTab) {
    updateActiveFunctionHeader();
    const isTa = tab === 'ta';
    const isPortfolio = tab === 'portfolio';

    setDisplay('main-content', (isTa || isPortfolio) ? 'none' : 'block');
    setDisplay('ta-container', isTa ? 'block' : 'none');
    setDisplay('portfolio-container', isPortfolio ? 'block' : 'none');

    if (isTa) {
        postToTa({ type: 'TA_VISIBLE', ticker: currentLoadedTicker });
        syncSidebarStateToTa();
        return;
    }
    postToTa({ type: 'TA_HIDDEN' });

    if (isPortfolio) {

        
        const pfFrame = document.getElementById('portfolio-frame') as HTMLIFrameElement | null;

        
        if (pfFrame && !pfFrame.getAttribute('src')) {
            const targetSrc = pfFrame.dataset.src || 'portfolio.html';
            pfFrame.setAttribute('src', targetSrc);
            pfFrame.addEventListener('load', () => {
                broadcastThemeToIframes(getSavedAppTheme());
                postToPortfolio({ type: 'PF_VISIBLE', subView: pendingPortfolioView });
                pendingPortfolioView = null;
            }, { once: true });
        } else {
            postToPortfolio({ type: 'PF_VISIBLE', subView: pendingPortfolioView });
            pendingPortfolioView = null;
        }
        return;
    }

    // 1. Twardy reset wszystkich kontenerów widoków
    VIEW_CONTAINERS.forEach(id => setDisplay(id, 'none'));

    // 2. Włączenie tylko kontenerów i kontrolek przypisanych do aktywnej zakładki
    const cfg = TAB_LAYOUT[tab];
    (cfg.show || []).forEach(id => setDisplay(id, 'block'));




    const isStatementsRatios = tab === 'statements' && currentTab === 'ratios';
    const isStatementsSegments = tab === 'statements' && currentTab === 'segments';

    setDisplay('sub-tabs-container', cfg.subTabs ? 'flex' : 'none');
    setDisplay('period-toggle-btn', cfg.periodToggle ? 'flex' : 'none');
    setDisplay('statements-info-label', (cfg.statementsInfo && !isStatementsRatios && !isStatementsSegments) ? 'block' : 'none');
    setDisplay('show-dupont-piramid', (cfg.dupontBtn || isStatementsRatios) ? 'flex' : 'none');


}


function renderActiveTab() {
    if (currentMainTab === 'ta' || currentMainTab === 'portfolio') return;

    if (currentMainTab === 'macro') { loadMacroTab(); return; }
    if (currentMainTab === 'calendar') { loadCalendarTab(); return; }
    if (currentMainTab === 'screener') { initAndRenderScreener(); return; }
    if (currentMainTab === 'earnings') { renderEarnings(); return; }
    if (currentMainTab === 'anr') { renderAnrTab(); return; }
    if (currentMainTab === 'ownership') { loadAndRenderOwnershipTab(); return; }
    if (currentMainTab === 'filings') { loadAndRenderFilingsTab(); return; }
    if (currentMainTab === 'supplychain') { loadAndRenderSupplyChainTab(); return; }
    if (currentMainTab === 'transcript') { loadAndRenderTranscriptTab(); return; }
    if (currentMainTab === 'esg') { loadAndRenderEsgTab(); return; }
    if (currentMainTab === 'news') { loadAndRenderNewsTab(); return; }
    if (currentMainTab === 'topnews') { loadAndRenderTopNewsTab(); return; }
    if (currentMainTab === 'corpactions') { loadAndRenderCorpActionsTab(); return; }
    if (currentMainTab === 'tickeractions') { loadAndRenderTickerActionsTab(); return; }
    if (currentMainTab === 'finder') { loadAndRenderFinderTab(); return; }
    if (currentMainTab === 'companyCalendar') { loadAndRenderCompanyCalendarTab(); return; }
    if (currentMainTab === 'watchlists') { loadAndRenderWatchlistsTab(); return; }
    if (currentMainTab === 'kpic') { loadAndRenderKpicTab(); return; }
    if (currentMainTab === 'neco') { loadAndRenderNecoTab(); return; }
    if (currentMainTab === 'wei') { loadAndRenderWeiTab(); return; } 
    if (currentMainTab === 'rskc') { loadAndRenderRskcTab(); return; }
    if (currentMainTab === 'ecfc') { loadAndRenderEcfcTab(); return; }
    if (currentMainTab === 'wirp') { loadAndRenderWirpTab(); return; }

    if (currentMainTab === 'ifmo') { loadAndRenderIfmoTab(); return; }
    if (currentMainTab === 'cris') { loadAndRenderCrisTab(); return; }
    if (currentMainTab === 'ecsu') { loadAndRenderEcsuTab(); return; }
    if (currentMainTab === 'fxca') { loadAndRenderFxcaTab(); return; }
    if (currentMainTab === 'pdf') { loadAndRenderPdfTab(); return; }

    if (currentMainTab === 'rv') { loadAndRenderRvTab(); return; }
    if (currentMainTab === 'eqrv') { loadAndRenderEqrvTab(); return; }
    if (currentMainTab === 'beta') { loadAndRenderBetaTab(); return; }
    if (currentMainTab === 'ip') { loadAndRenderIpTab(); return; }
    if (currentMainTab === 'omon') { loadAndRenderOmonTab(); return; }
    if (currentMainTab === 'gf') { loadAndRenderGfTab(); return; }



    if (rawSecData || (currentMainTab === 'overview' && currentQuoteInfo)) {
        renderData();
    } else {
        setDisplay('no-data-msg', 'block');
    }

}


document.addEventListener('DOMContentLoaded', () => {


    const toggleWatchlistBtn = document.getElementById('hide-watchlist-btn') ?? document.getElementById('toggle-watchlist-btn');

    document.getElementById('open-gp-btn')?.addEventListener('click', () => {
        navigateToBbgAction(BBG_ACTIONS.GF, currentLoadedTicker);
    });

    // --- NOWE: Obsługa przycisku Piramidy DuPont ---
    const dupontBtn = document.getElementById('show-dupont-piramid');
    if (dupontBtn) {
        dupontBtn.addEventListener('click', () => {
            isDupontViewActive = !isDupontViewActive;
            document.body.classList.add('sidebar-hidden');
            updateActiveFunctionHeader();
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

    document.querySelectorAll('.main-tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const target = e.currentTarget as HTMLButtonElement;
            const nextTab = target.dataset.maintab as MainTab;
            if (!nextTab || !(nextTab in TAB_LAYOUT)) return;

            document.querySelectorAll('.main-tab-btn').forEach(b => b.classList.remove('active'));
            target.classList.add('active');
            currentMainTab = nextTab;

            syncMainTabLayout(currentMainTab);

            // Jeśli na TA zmieniono spółkę, dociągnij jej dane przy powrocie na zakładkę spółkową
            if (!TAB_LAYOUT[currentMainTab].standalone && pendingSecTicker && pendingSecTicker !== lastSecLoadedTicker) {
                const tickerToLoad = pendingSecTicker;
                pendingSecTicker = null;
                loadSecData(tickerToLoad);
                return;
            }

            renderActiveTab();
        });
    });





// 2. Podzakładki (Income, Balance, Cashflow, Ratios, Segments)
document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        const target = e.currentTarget as HTMLButtonElement;
        target.classList.add('active');
        currentTab = target.dataset.tab as StatementSubTab;

        if (currentTab !== 'ratios' && isDupontViewActive) {
            syncDupontButtonVisual(false);
        }
        syncMainTabLayout(currentMainTab);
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

async function loadSecData(rawTicker: string) {
    if (!rawTicker) return;

    const ticker = resolveAssetSymbol(rawTicker);
    currentLoadedTicker = ticker;
    const prelimClass = detectAssetClass(ticker);
    currentAssetClass = prelimClass;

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

    // Reset stanów spółkowych
    currentFinvizData = null;
    currentOwnershipData = null;
    ownershipLoadedTicker = null;
    currentFilingsData = null;
    filingsLoadedTicker = null;
    currentSupplyChainData = null;
    supplyChainLoadedTicker = null;
    currentTranscriptData = null;
    transcriptLoadedTicker = null;
    currentEsgData = null;
    esgLoadedTicker = null;
    currentCompanyNewsFull = null;
    companyNewsLoadedTicker = null;
    currentTickerActionsData = null;
    tickerActionsLoadedTicker = null;
    currentKpicData = null;
    kpicLoadedTicker = null;
    kpicSelectedMetricId = null;
    currentRskcData = null;
    rskcLoadedTicker = null;

    omonState.data = null;
    omonState.loadedTicker = null;
    omonState.selectedExp = null;
    gfState.primaryTicker = null;

    rvState.data = null;
    rvState.loadedTicker = null;
    eqrvState.data = null;
    eqrvState.loadedTicker = null;
    betaState.data = null;
    betaState.loadedTicker = null;

    segmentsState.data = null;
    segmentsState.loadedKey = null;
    segmentsState.selectedGroupId = null;



    try {
        // SZYBKA ŚCIEŻKA: Indeksy, Commodities, Currencies (bez SEC i Finviz)
        if (prelimClass !== 'equity') {
            const [priceRes, quoteRes, newsRes] = await Promise.all([
                (window as any).electronAPI.getHistoricalPrices(ticker).catch(() => []),
                (window as any).electronAPI.getYahooQuote(ticker).catch(() => null),
                (window as any).electronAPI.getCompanyNews(ticker).catch(() => [])
            ]);

            rawSecData = null;
            rawPriceData = priceRes || [];
            currentQuoteInfo = quoteRes;
            currentNews = newsRes || [];
            similarCompaniesData = [];
            currentEarningsData = null;
            rawSplitsData = [];
            fallbackEpsData = null;
            rawDividendsData = [];
            rawNormalizedIncomeData = { annualValues: [], quarterlyValues: [], ttm: null };
            currentAnrData = null;
            sectorPriceData = null;

            currentAssetClass = detectAssetClass(ticker, quoteRes);
            lastLoadedByClass[currentAssetClass] = ticker;

            if (currentAssetClass === 'index') {
                const matchedId = Object.entries(WEI_INDEX_YAHOO_MAP).find(([, sym]) => sym === ticker)?.[0];
                if (matchedId) weiState.imapIndexId = matchedId;
            }

            syncMainTabLayout(currentMainTab);
            renderActiveTab();
            updateWatchlistButtonState();
            return;
        }

        // ŚCIEŻKA SPÓŁKOWA (Equity) — jak dotychczas, z bezpiecznym catch na fetchSecData
        const finvizWrapper = document.getElementById('finviz-row-wrapper');
        if (finvizWrapper) {
            finvizWrapper.style.display = 'block';
            finvizWrapper.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Pobieranie danych analitycznych (Finviz)...';
            finvizWrapper.style.cssText = 'margin-bottom: 24px; padding: 16px; text-align: center; color: var(--text-secondary); background: var(--bg-secondary); border-radius: 8px; border: 1px dashed var(--border-color);';
        }

        const [secRes, priceRes, quoteRes, newsRes, similarRes, earningsRes, splitsRes, fallbackRes, dividendsRes, normIncomeRes, anrRes] = await Promise.all([
            (window as any).electronAPI.fetchSecData(ticker).catch(() => null),
            (window as any).electronAPI.getHistoricalPrices(ticker).catch(() => []),
            (window as any).electronAPI.getYahooQuote(ticker).catch(() => null),
            (window as any).electronAPI.getCompanyNews(ticker).catch(() => []),
            (window as any).electronAPI.getSimilarCompanies(ticker).catch(() => []),
            (window as any).electronAPI.getEarningsData(ticker).catch(() => null),
            (window as any).electronAPI.getSplits ? (window as any).electronAPI.getSplits(ticker).catch(() => []) : Promise.resolve([]),
            (window as any).electronAPI.getFallbackEps(ticker).catch(() => null),
            (window as any).electronAPI.getDividends ? (window as any).electronAPI.getDividends(ticker).catch(() => []) : Promise.resolve([]),
            (window as any).electronAPI.getNormalizedIncome ? (window as any).electronAPI.getNormalizedIncome(ticker).catch(() => ({ annualValues: [], quarterlyValues: [], ttm: null })) : Promise.resolve({ annualValues: [], quarterlyValues: [], ttm: null }),
            (window as any).electronAPI.getAnalystRecommendations ? (window as any).electronAPI.getAnalystRecommendations(ticker).catch(() => null) : Promise.resolve(null),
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
        currentAnrData = anrRes;

        currentAssetClass = detectAssetClass(ticker, quoteRes);
        lastLoadedByClass[currentAssetClass] = ticker;

        if (currentQuoteInfo && currentQuoteInfo.sector && currentAssetClass === 'equity') {
            sectorPriceData = await (window as any).electronAPI.getSectorHistoricalPrices(currentQuoteInfo.sector);
        } else {
            sectorPriceData = null;
        }

        syncMainTabLayout(currentMainTab);
        renderActiveTab();
        updateWatchlistButtonState();

        if (currentAssetClass === 'equity' && (window as any).electronAPI.getFinvizData) {
            (window as any).electronAPI.getFinvizData(ticker).then((finvizRes: any) => {
                if (currentLoadedTicker === ticker.toUpperCase()) {
                    currentFinvizData = finvizRes;
                    if (currentMainTab === 'earnings') renderFinvizRow();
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
    const isNonEquityOverview =
        currentMainTab === 'overview' &&
        currentAssetClass !== 'equity' &&
        Boolean(currentQuoteInfo);

    if (!rawSecData && !isNonEquityOverview) {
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

    const isRatiosView = currentMainTab === 'indicators' || (currentMainTab === 'statements' && currentTab === 'ratios');
    const isSegmentsView = currentMainTab === 'statements' && currentTab === 'segments';

    if (dupontBtn) {
        dupontBtn.style.display = isRatiosView ? 'flex' : 'none';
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

        const equityView = document.getElementById('equity-des-view');
        const assetView = document.getElementById('asset-des-view');

        if (currentAssetClass !== 'equity') {
            if (equityView) equityView.style.display = 'none';
            if (assetView) assetView.style.display = 'block';
            renderNonEquityDes();
            renderChart([], []);
            return;
        }

        if (equityView) equityView.style.display = 'block';
        if (assetView) assetView.style.display = 'none';
        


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

    // Dla pozostałych tabów (Statements, Indicators, Dividends)
    overviewContainer.style.display = 'none';
    tableContainer.style.display = 'block';
    subTabs.style.display = currentMainTab === 'statements' ? 'flex' : 'none';

    // --- 1. PODZAKŁADKA SEGMENTS ---
    if (isSegmentsView) {
        const chartWrapper = document.getElementById('chart-wrapper');
        if (chartWrapper) chartWrapper.style.display = 'none';
        loadAndRenderSegmentsTab();
        return;
    }

    const columns = currentPeriod === 'annual' ? getAnnualColumns() : getQuarterlyColumns();
    const displayColumns = columns
        .filter(col => parseInt(col.substring(0, 4)) >= 2009)
        .reverse();

    // --- 2. PODZAKŁADKA RATIOS (dawne Indicators) + PIRAMIDA DUPONT ---
    if (isRatiosView) {
        const chartWrapper = document.getElementById('chart-wrapper');
        if (chartWrapper) chartWrapper.style.display = 'none';

        const calcInd = calculateIndicators(columns);

        if (isDupontViewActive) {
            const dupontColumns = displayColumns.slice(-7);
            const getRows = (source: any[], labels: string[]) => labels.map(l => source.find(r => r.label === l)).filter(Boolean);

            const roe = getRows(calcInd.profitability, ['Return on Equity']);

            const netMargin = getRows(calcInd.profitability, ['Net Profit Margin']);
            const levEquity = getRows(calcInd.leverage, ['Total Asset to Equity']);
            const assetTurn = getRows(calcInd.assetUtilization, ['Asset Turnover']);

            const ebtMargin = getRows(calcInd.profitability, ['EBT Margin']);
            const taxRev = getRows(calcInd.profitability, ['Tax % of Revenue']);
            const ebitMargin = getRows(calcInd.profitability, ['EBIT Margin']);
            const otherNonOp = getRows(calcInd.profitability, ['Other Non Operating Expense % of Revenue']);
            const ebitdaMargin = getRows(calcInd.profitability, ['EBITDA Margin']);
            const deprRev = getRows(calcInd.profitability, ['Depreciation % of Revenue']);
            const grossMargin = getRows(calcInd.profitability, ['Gross Margin']);
            const otherOpex = getRows(calcInd.profitability, ['Other Operating Expenses % of Revenue']);
            const sgaRev = getRows(calcInd.profitability, ['SG&A % of Revenue']);

            const cashTurn = getRows(calcInd.assetUtilization, ['Cash Turnover']);
            const arTurn = getRows(calcInd.assetUtilization, ['A/R Turnover']);
            const invTurn = getRows(calcInd.assetUtilization, ['Inventory Turnover']);
            const ppeTurn = getRows(calcInd.assetUtilization, ['PPE Turnover (Capital Asset Turnover)']);

            const grow = getRows(calcInd.growth, ['Revenue Growth', 'EBITDA Growth', 'EBIT Growth', 'Net Income Growth', 'Total Asset Growth', 'Degree of Total Leverage', 'Degree of Operating Leverage', 'Degree of Financial Leverage']);
            const wc = getRows(calcInd.assetUtilization, ['Cash Days', 'A/R Days', 'Inventory Days', 'A/P Days', 'Cash Conversion Cycle / WC Funding Gap']);
            const levBottom = getRows(calcInd.leverage, ['Debt to Equity', 'Debt to EBITDA']).concat(getRows(calcInd.liquidity, ['Current', 'Quick', 'Interest Coverage']));

            const makeBox = (title: string, content: string, titleColor: string = 'var(--text-primary)', hideTitle: boolean = false) => {
                const header = hideTitle ? '' : `<div style="padding: 3px 6px; font-weight: 600; text-align: center; color: ${titleColor}; font-size: 10px; border-bottom: 1px dashed var(--border-color); text-transform: uppercase;">${title}</div>`;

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
                    .dupont-wrapper {
                        width: 100%;
                        display: flex;
                        flex-direction: column;
                        gap: 6px;
                        box-sizing: border-box;
                        zoom: 0.85;
                    }
                    .dupont-wrapper .tv-table {
                        width: 100%;
                        margin: 0 !important;
                        table-layout: fixed;
                    }
                    .dupont-wrapper .tv-table th,
                    .dupont-wrapper .tv-table td {
                        padding: 2px !important;
                        font-size: 9px !important;
                        text-align: center !important;
                        letter-spacing: -0.3px;
                        white-space: nowrap;
                    }
                    .dupont-wrapper .tv-table td.sticky-col,
                    .dupont-wrapper .tv-table th.sticky-col {
                        width: 90px !important;
                        min-width: 90px !important;
                        max-width: 90px !important;
                        white-space: normal !important;
                        text-align: left !important;
                        line-height: 1.1 !important;
                        padding-left: 4px !important;
                        word-wrap: break-word;
                    }
                    .dupont-wrapper .tv-table span {
                        font-size: 8px !important;
                    }
                </style>

                <div class="dupont-wrapper">
                    <div style="align-self: center; width: 100%; max-width: 400px; margin-bottom: 2px;">
                        ${makeBox('Return on Equity', generateTableHTML(roe, dupontColumns), '#FFB300', true)}
                    </div>

                    <div style="display: flex; justify-content: center; width: 100%; margin-bottom: 4px;">
                        <div style="width: 58%; display: flex; justify-content: space-between; border-top: 1px dashed var(--border-color); height: 12px;">
                            <div style="border-left: 1px dashed var(--border-color); height: 100%;"></div>
                            <div style="border-left: 1px dashed var(--border-color); height: 100%;"></div>
                            <div style="border-right: 1px dashed var(--border-color); height: 100%;"></div>
                        </div>
                    </div>

                    <div style="display: flex; width: 100%; gap: 6px; align-items: stretch;">
                        <div style="flex: 2; display: flex; flex-direction: column; align-items: center; gap: 4px;">
                            <div style="width: 100%; max-width: calc(50% - 2px);">
                                ${makeBox('Net Profit Margin', generateTableHTML(netMargin, dupontColumns), 'var(--text-primary)', true)}
                            </div>
                            <div style="height: 8px; border-left: 1px dashed var(--border-color);"></div>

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

                        <div style="flex: 1; display: flex; flex-direction: column; align-items: center;">
                            ${makeBox('Total Asset to Equity', generateTableHTML(levEquity, dupontColumns), 'var(--text-primary)', true)}
                        </div>

                        <div style="flex: 1; display: flex; flex-direction: column; align-items: center; gap: 4px;">
                            ${makeBox('Asset Turnover', generateTableHTML(assetTurn, dupontColumns), 'var(--text-primary)', true)}
                            <div style="height: 8px; border-left: 1px dashed var(--border-color);"></div>

                            <div style="display: flex; flex-direction: column; width: 100%; gap: 2px;">
                                ${makeBox('Cash Turnover', generateTableHTML(cashTurn, dupontColumns), 'var(--text-primary)', true)}
                                ${makeBox('A/R Turnover', generateTableHTML(arTurn, dupontColumns), 'var(--text-primary)', true)}
                                ${makeBox('Inventory Turnover', generateTableHTML(invTurn, dupontColumns), 'var(--text-primary)', true)}
                                ${makeBox('PPE Turnover', generateTableHTML(ppeTurn, dupontColumns), 'var(--text-primary)', true)}
                            </div>
                        </div>
                    </div>

                    <div style="width: 100%; border-top: 1px solid var(--border-color); margin: 8px 0;"></div>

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
            return;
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

                <h3 style="margin-bottom: 0px;">Other Financial Information</h3>
                <div style="padding: 0 16px 16px 16px; margin-top: 0px;">
                    ${generateTableHTML(calcInd.otherFinancialInfo, displayColumns)}
                </div>
            </div>
        `;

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

    // --- 3. STANDARDOWE SPRAWOZDANIA (Income, Balance, Cash Flow) I DIVIDENDS ---
    const metricsToUse = currentMainTab === 'statements' ? METRICS_MAP[currentTab] : METRICS_MAP[currentMainTab];
    if (!metricsToUse) return;

    const tableData = processSecData(metricsToUse, columns);

    if (currentMainTab === 'dividends' && (!rawDividendsData || rawDividendsData.length === 0)) {
        tableContainer.style.display = 'none';
        const chartWrapper = document.getElementById('chart-wrapper');
        if (chartWrapper) chartWrapper.style.display = 'none';
        renderDividendHistoryTable();
        return;
    }

    renderCleanTable(tableData, displayColumns);

    let chartDataToRender = (currentMainTab === 'statements' || currentMainTab === 'dividends')
        ? tableData
        : processSecData(METRICS_MAP.income, columns);
    let chartColsToRender = displayColumns;

    if (currentMainTab === 'dividends' && currentPeriod === 'annual') {
        const qColsAll = getQuarterlyColumns();
        chartColsToRender = qColsAll.filter(col => parseInt(col.substring(0, 4)) >= 2009).reverse();
        chartDataToRender = processSecData(METRICS_MAP.dividends, qColsAll, true);
    }

    renderChart(chartDataToRender, chartColsToRender);

    if (currentMainTab === 'dividends') {
        renderDividendHistoryTable();
    }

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


function calcAssetReturn(dataArray: any[], monthsAgo: number | 'ytd'): number | null {
    if (!dataArray || dataArray.length < 2) return null;
    const latest = dataArray[dataArray.length - 1];
    const latestPrice = Number(latest.adjClose ?? latest.close);
    if (!Number.isFinite(latestPrice)) return null;

    const latestDate = new Date(latest.date);
    const targetDate = new Date(latestDate);
    if (monthsAgo === 'ytd') {
        targetDate.setMonth(0, 1);
        targetDate.setHours(0, 0, 0, 0);
    } else {
        targetDate.setMonth(targetDate.getMonth() - monthsAgo);
    }
    const targetTime = targetDate.getTime();

    let histPrice: number | null = null;
    for (let i = dataArray.length - 1; i >= 0; i--) {
        const q = dataArray[i];
        if (new Date(q.date).getTime() <= targetTime) {
            histPrice = Number(q.adjClose ?? q.close);
            break;
        }
    }
    if (!histPrice || !Number.isFinite(histPrice) || histPrice <= 0) return null;
    return ((latestPrice - histPrice) / histPrice) * 100;
}

function calcRealizedVol30d(dataArray: any[]): number | null {
    if (!dataArray || dataArray.length < 32) return null;
    const slice = dataArray.slice(-31);
    const rets: number[] = [];
    for (let i = 1; i < slice.length; i++) {
        const p0 = Number(slice[i - 1].close);
        const p1 = Number(slice[i].close);
        if (p0 > 0 && p1 > 0) rets.push(Math.log(p1 / p0));
    }
    if (rets.length < 15) return null;
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
    return Math.sqrt(variance * 252) * 100;
}

function renderNonEquityDes() {
    const container = document.getElementById('asset-des-view');
    if (!container || !currentQuoteInfo) return;

    const q = currentQuoteInfo;
    const tk = currentLoadedTicker || '';
    const isFx = currentAssetClass === 'currency';
    const dec = isFx ? 4 : 2;
    const fmtPx = (v: number | null | undefined) =>
        v != null && Number.isFinite(Number(v)) ? Number(v).toFixed(dec) : '—';

    const badgeMap: Record<Exclude<AssetClass, 'equity'>, { label: string; color: string }> = {
        index:     { label: 'INDEX',     color: '#448AFF' },
        commodity: { label: 'COMMODITY', color: '#FFB300' },
        currency:  { label: 'CURRENCY',  color: '#00E676' }
    };
    const badge = badgeMap[currentAssetClass as Exclude<AssetClass, 'equity'>];

    // Aktualizacja głównego nagłówka strony
    const titleEl = document.getElementById('company-title');
    if (titleEl) {
        const chg = q.changePercent;
        const chgColor = chg == null ? 'var(--text-secondary)' : chg >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';
        const chgStr = chg != null ? `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%` : '';
        titleEl.innerHTML = `
            ${escapeWeiHtml(tk)}
            <span style="background: ${badge.color}24; color: ${badge.color}; font-size: 11px; font-weight: 700; padding: 2px 7px; border-radius: 4px; vertical-align: middle; margin-left: 8px;">${badge.label}</span>
            <span style="color: var(--text-secondary); font-size: 16px; font-weight: normal; margin-left: 10px;">${escapeWeiHtml(q.name || '')}</span>
            ${q.price != null ? `<span style="font-size: 16px; font-weight: 600; margin-left: 14px;">${fmtPx(q.price)} ${escapeWeiHtml(q.currency || '')}</span> <span style="font-size: 14px; color: ${chgColor}; font-weight: 600;">${chgStr}</span>` : ''}
        `;
    }

    const dist52H = q.price && q.fiftyTwoWeekHigh ? ((q.price - q.fiftyTwoWeekHigh) / q.fiftyTwoWeekHigh) * 100 : null;
    const dist200 = q.price && q.twoHundredDayAverage ? ((q.price - q.twoHundredDayAverage) / q.twoHundredDayAverage) * 100 : null;
    const vol30d = calcRealizedVol30d(rawPriceData || []);

    const stats: { label: string; value: string }[] = [
        { label: 'Last Price', value: `${fmtPx(q.price)}${q.currency ? ' ' + q.currency : ''}` },
        { label: 'Day Range (L – H)', value: q.dayLow != null && q.dayHigh != null ? `${fmtPx(q.dayLow)} – ${fmtPx(q.dayHigh)}` : '—' },
        { label: '52W Range (L – H)', value: q.fiftyTwoWeekLow != null && q.fiftyTwoWeekHigh != null ? `${fmtPx(q.fiftyTwoWeekLow)} – ${fmtPx(q.fiftyTwoWeekHigh)}` : '—' },
        { label: 'Open / Prev Close', value: `${fmtPx(q.open)} / ${fmtPx(q.prevClose)}` },
        { label: '50D / 200D SMA', value: `${fmtPx(q.fiftyDayAverage)} / ${fmtPx(q.twoHundredDayAverage)}` },
        { label: 'vs 200D SMA / 52W High', value: `${dist200 != null ? (dist200 >= 0 ? '+' : '') + dist200.toFixed(2) + '%' : '—'} / ${dist52H != null ? dist52H.toFixed(2) + '%' : '—'}` },
        { label: '30D Volatility (Ann.)', value: vol30d != null ? `${vol30d.toFixed(2)}%` : '—' },
        { label: 'Exchange / Market', value: `${q.exchange || '—'}${q.marketState ? ' · ' + q.marketState : ''}` },
        currentAssetClass === 'currency'
            ? { label: 'Bid / Ask', value: q.bid != null && q.ask != null ? `${fmtPx(q.bid)} / ${fmtPx(q.ask)}` : '—' }
            : currentAssetClass === 'commodity'
            ? { label: 'Volume / Open Interest', value: `${formatCompactQty(q.volume)} / ${formatCompactQty(q.openInterest)}` }
            : { label: 'Volume', value: formatCompactQty(q.volume) }
    ];

    const returnsDef: { label: string; span: number | 'ytd' }[] = [
        { label: '1M', span: 1 },
        { label: '3M', span: 3 },
        { label: '6M', span: 6 },
        { label: 'YTD', span: 'ytd' },
        { label: '1Y', span: 12 },
        { label: '3Y', span: 36 },
        { label: '5Y', span: 60 },
        { label: '10Y', span: 120 }
    ];

    const returnsHtml = returnsDef.map(r => {
        const val = calcAssetReturn(rawPriceData || [], r.span);
        const bg = val == null ? 'var(--no-return-bg, #374151)' : val >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';
        const txt = val == null ? '—' : `${val >= 0 ? '+' : ''}${val.toFixed(2)}%`;
        return `
            <div style="display: flex; flex-direction: column; gap: 6px;">
                <div class="stat-label" style="text-align: right; font-weight: bold;">${r.label}</div>
                <div style="background-color: ${bg}; padding: 6px 8px; border-radius: 8px; color: white; text-align: right; font-size: 10pt; font-weight: 600;">${txt}</div>
            </div>`;
    }).join('');

    const matchedWeiId = currentAssetClass === 'index'
        ? Object.entries(WEI_INDEX_YAHOO_MAP).find(([, sym]) => sym === tk)?.[0] || null
        : null;

    const quickActionsHtml = `
        <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 18px;">
            <button class="toggle-btn asset-des-nav-btn" data-code="GP" style="font-size: 12px; padding: 6px 12px;">
                <i class="fa-solid fa-chart-line" style="margin-right: 5px;"></i>Technical Chart (GP)
            </button>
            ${matchedWeiId ? `
                <button class="toggle-btn asset-des-nav-btn" data-code="IMAP" style="font-size: 12px; padding: 6px 12px;">Intraday Map (IMAP)</button>
                <button class="toggle-btn asset-des-nav-btn" data-code="MEMB" style="font-size: 12px; padding: 6px 12px;">Members (MEMB)</button>
                <button class="toggle-btn asset-des-nav-btn" data-code="MOV" style="font-size: 12px; padding: 6px 12px;">Movers (MOV)</button>
            ` : ''}
            ${currentAssetClass === 'currency' ? `
                <button class="toggle-btn asset-des-nav-btn" data-code="ECST" style="font-size: 12px; padding: 6px 12px;">Macro &amp; FX (ECST)</button>
            ` : ''}
        </div>`;

    const newsHtml = currentNews && currentNews.length > 0
        ? currentNews.map(item => {
              const dt = new Date(item.pubDate);
              const dateStr = !isNaN(dt.getTime())
                  ? dt.toLocaleString('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
                  : '';
              return `
                  <div style="padding: 12px; border-radius: 8px; border: 1px solid var(--border-color); display: flex; flex-direction: column;">
                      <a href="${escapeNewsHtml(item.link)}" target="_blank" style="color: var(--text-primary); font-weight: 600; text-decoration: none; font-size: 14px; margin-bottom: 6px;">
                          ${escapeNewsHtml(item.title)}
                      </a>
                      <div style="font-size: 12px; color: var(--text-secondary); margin-top: auto;">
                          Yahoo Finance ${dateStr ? '• ' + dateStr : ''}
                      </div>
                  </div>`;
          }).join('')
        : '<div style="color: var(--text-secondary); font-size: 13px;">Brak najnowszych wiadomości dla tego instrumentu.</div>';

    container.innerHTML = `
        ${quickActionsHtml}
        <div class="overview-stats-grid">
            ${stats.map(s => `
                <div class="stat-box">
                    <span class="stat-label">${escapeWeiHtml(s.label)}</span>
                    <span class="stat-value">${escapeWeiHtml(s.value)}</span>
                </div>
            `).join('')}
        </div>

        <h3>Return Rates</h3>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(95px, 1fr)); gap: 12px; padding: 16px 0; border-top: 1px solid var(--border-color);">
            ${returnsHtml}
        </div>

        ${q.description ? `
            <h3>About</h3>
            <div style="color: var(--text-secondary); text-align: justify; padding-top: 14px; border-top: 1px solid var(--border-color); line-height: 1.55;">
                ${escapeWeiHtml(q.description)}
            </div>` : ''}

        <div style="margin-top: 24px; padding-bottom: 24px;">
            <h3 style="margin: 0 0 14px 0; font-size: 18px; color: var(--text-primary); border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                Latest News
            </h3>
            <div style="display: grid; grid-template-columns: repeat(2, 1fr); gap: 14px;">
                ${newsHtml}
            </div>
        </div>
    `;

    container.querySelectorAll('.asset-des-nav-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const code = (e.currentTarget as HTMLElement).dataset.code || '';
            if (BBG_ACTIONS[code]) navigateToBbgAction(BBG_ACTIONS[code], tk);
        });
    });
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
        const showPe = currentAssetClass === 'equity' && Boolean(rawSecData);
        const isFx = currentAssetClass === 'currency';
        const priceDecimals = isFx ? 4 : 2;
        const priceUnit = currentQuoteInfo?.currency || (currentAssetClass === 'equity' ? 'USD' : '');

        const prices: number[] = [];
        const volumes: number[] = [];
        const pes: (number | null)[] = [];
        const labels: string[] = [];

        const quarterlyEpsDict: { time: number; ttmEps: number }[] = [];
        if (showPe) {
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
                        quarterlyEpsDict.push({ time: targetTime + (45 * 86400000), ttmEps: ttmSum });
                    }
                }
                quarterlyEpsDict.sort((a, b) => a.time - b.time);
            }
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

                labels.push(dateObj.toISOString().split('T')[0]);
                prices.push(Number(price));
                volumes.push(Number(volume) || 0);

                if (showPe) {
                    while (epsIdx < quarterlyEpsDict.length && quarterlyEpsDict[epsIdx].time <= quoteTime) {
                        currentTtmEps = quarterlyEpsDict[epsIdx].ttmEps;
                        epsIdx++;
                    }
                    if (currentTtmEps && currentTtmEps > 0 && price) {
                        const dailyPE = Number(price) / currentTtmEps;
                        pes.push(dailyPE > 0 && dailyPE < 500 ? dailyPE : null);
                    } else {
                        pes.push(null);
                    }
                }
            }
        }

        const maxVolume = Math.max(...volumes, 0);
        const hasVolume = maxVolume > 1;
        const maxPrice = Math.max(...prices, 1);
        const normalizedVolumes = hasVolume ? volumes.map(v => (v / maxVolume) * (maxPrice * 0.66)) : [];

        const datasets: any[] = [
            {
                type: 'line',
                label: priceUnit ? `Price (${priceUnit})` : 'Price',
                data: prices,
                borderColor: '#3CD859',
                backgroundColor: (context: any) => {
                    const { ctx, chartArea, scales } = context.chart;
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
            }
        ];

        if (hasVolume) {
            datasets.push({
                type: 'bar',
                label: 'Volume',
                data: normalizedVolumes,
                yAxisID: 'yPrice',
                backgroundColor: 'rgba(150, 150, 150, 0.25)',
                borderWidth: 0,
                barPercentage: 1.0,
                categoryPercentage: 1.0,
                order: 2
            });
        }

        if (showPe) {
            datasets.push({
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
            });
        }

        const scales: any = {
            x: { ticks: { maxTicksLimit: 10 } },
            yPrice: {
                type: 'linear',
                position: 'left',
                ...(showPe ? { stack: 'mainStack', stackWeight: 2 } : {}),
                title: { display: true, text: priceUnit ? `Price (${priceUnit})` : 'Price' },
                grid: { color: 'rgba(150, 150, 150, 0.2)' }
            }
        };

        if (showPe) {
            scales.yPE = {
                type: 'linear',
                position: 'left',
                stack: 'mainStack',
                stackWeight: 1,
                title: { display: true, text: 'P/E Ratio' },
                grid: { color: 'rgba(150, 150, 150, 0.2)' }
            };
        }

        chartInstance = new Chart(ctx, {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    tooltip: {
                        position: 'nearest',
                        callbacks: {
                            label: function (context: any) {
                                const dsLabel = context.dataset.label;
                                if (dsLabel === 'Volume') {
                                    return 'Volume: ' + (volumes[context.dataIndex] ?? 0).toLocaleString('en-US');
                                }
                                if (dsLabel.startsWith('Price')) {
                                    return `Price: ${Number(context.parsed.y).toFixed(priceDecimals)}${priceUnit ? ' ' + priceUnit : ''}`;
                                }
                                if (dsLabel === 'P/E Ratio') {
                                    return context.parsed.y == null ? 'P/E: brak danych' : 'P/E: ' + Number(context.parsed.y).toFixed(2);
                                }
                                return `${dsLabel}: ${context.parsed.y}`;
                            }
                        }
                    },
                    legend: { display: false }
                },
                scales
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
    searchQuery: string;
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
    error: null,
    searchQuery: ''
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

    const calQ = calendarState.searchQuery.trim().toLowerCase();
    if (calQ) {
        merged = merged.filter((ev) => {
            const hay = ev.kind === 'EVTS'
                ? `${ev.ticker} ${ev.name} ${(ev.watchlists || []).join(' ')} ${ev.session}`
                : `${ev.title} ${ev.country} ${ev.currency} ${ev.category} ${ev.period || ''}`;
            return hay.toLowerCase().includes(calQ);
        });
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

                <input id="cal-search-input" type="text" value="${calendarState.searchQuery.replace(/"/g, '&quot;')}"
                    placeholder="Szukaj w kalendarzu (ticker, CPI, Fed, PL)..."
                    style="padding: 5px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none; width: 230px;" />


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

    const calSearch = document.getElementById('cal-search-input') as HTMLInputElement | null;
    calSearch?.addEventListener('input', (e) => {
        calendarState.searchQuery = (e.currentTarget as HTMLInputElement).value;
        renderCalendarView();
        const fresh = document.getElementById('cal-search-input') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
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



// ==========================================
// --- MODUŁ ANALYST RECOMMENDATIONS (ANR) ---
// ==========================================

function formatAnrDate(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

function getAnrPriceOnOrAfter(targetMs: number): { price: number; time: number } | null {
    if (!rawPriceData || rawPriceData.length === 0) return null;
    for (let i = 0; i < rawPriceData.length; i++) {
        const q = rawPriceData[i];
        const t = new Date(q.date).getTime();
        if (t >= targetMs && (q.close ?? q.adjClose) != null) {
            return { price: Number(q.adjClose ?? q.close), time: t };
        }
    }
    return null;
}

function getAnrPriceOnOrBefore(targetMs: number): { price: number; time: number } | null {
    if (!rawPriceData || rawPriceData.length === 0) return null;
    for (let i = rawPriceData.length - 1; i >= 0; i--) {
        const q = rawPriceData[i];
        const t = new Date(q.date).getTime();
        if (t <= targetMs && (q.close ?? q.adjClose) != null) {
            return { price: Number(q.adjClose ?? q.close), time: t };
        }
    }
    return null;
}

function calcAnr1YrReturn(dateIso: string): { pct: number | null; isPartial: boolean } {
    if (!rawPriceData || rawPriceData.length === 0) return { pct: null, isPartial: false };
    const startMs = new Date(dateIso).getTime();
    if (isNaN(startMs)) return { pct: null, isPartial: false };

    const startPt = getAnrPriceOnOrAfter(startMs) ?? getAnrPriceOnOrBefore(startMs);
    if (!startPt || startPt.price <= 0) return { pct: null, isPartial: false };

    const latestQ = rawPriceData[rawPriceData.length - 1];
    const latestMs = new Date(latestQ.date).getTime();
    const latestPrice = Number(latestQ.adjClose ?? latestQ.close);
    const oneYrMs = startMs + 365 * 86400000;

    if (latestMs >= oneYrMs) {
        const endPt = getAnrPriceOnOrBefore(oneYrMs);
        if (!endPt) return { pct: null, isPartial: false };
        return { pct: ((endPt.price - startPt.price) / startPt.price) * 100, isPartial: false };
    }

    // Rekomendacja młodsza niż 1 rok -> zwrot od daty rekomendacji do dziś
    if (!Number.isFinite(latestPrice)) return { pct: null, isPartial: true };
    return { pct: ((latestPrice - startPt.price) / startPt.price) * 100, isPartial: true };
}

function calcAnrLtmReturn(): number | null {
    if (!rawPriceData || rawPriceData.length < 2) return null;
    const latestQ = rawPriceData[rawPriceData.length - 1];
    const latestPrice = Number(latestQ.adjClose ?? latestQ.close);
    const targetMs = new Date(latestQ.date).getTime() - 365 * 86400000;
    const oldPt = getAnrPriceOnOrBefore(targetMs);
    if (!oldPt || oldPt.price <= 0 || !Number.isFinite(latestPrice)) return null;
    return ((latestPrice - oldPt.price) / oldPt.price) * 100;
}

function buildAnrTimeSeries(data: any, range: typeof anrRange) {
    if (!rawPriceData || rawPriceData.length === 0) {
        return { labels: [], pctBuy: [], pctHold: [], pctSell: [], prices: [], targets: [], spreads: [] };
    }

    const latestQ = rawPriceData[rawPriceData.length - 1];
    const latestMs = new Date(latestQ.date).getTime();

    let minMs = 0;
    if (range === '6M') minMs = latestMs - 183 * 86400000;
    else if (range === '1Y') minMs = latestMs - 365 * 86400000;
    else if (range === '2Y') minMs = latestMs - 730 * 86400000;
    else if (range === '5Y') minMs = latestMs - 1826 * 86400000;

    // Próbkowanie miesięczne (lub co 2 tyg. dla 6M) z notowań historycznych
    const filteredQuotes = rawPriceData.filter((q: any) => new Date(q.date).getTime() >= minMs);
    const sampled: { label: string; ms: number; price: number }[] = [];
    const seenKeys = new Set<string>();

    for (let i = 0; i < filteredQuotes.length; i++) {
        const q = filteredQuotes[i];
        const d = new Date(q.date);
        const price = Number(q.close ?? q.adjClose);
        if (!Number.isFinite(price)) continue;

        const key = range === '6M'
            ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate() <= 15 ? '1' : '2'}`
            : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

        if (!seenKeys.has(key) || i === filteredQuotes.length - 1) {
            seenKeys.add(key);
            const lbl = d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
            sampled.push({ label: lbl, ms: d.getTime(), price });
        }
    }

    // Posortowana rosnąco historia ocen domów maklerskich
    const ascHistory = [...(data.history || [])]
        .filter((h: any) => h?.dateIso && h?.firm)
        .sort((a: any, b: any) => a.dateIso.localeCompare(b.dateIso));

    const trendMap = new Map<string, any>();
    for (const t of data.trend || []) {
        trendMap.set(t.period, t);
    }

    const labels: string[] = [];
    const pctBuy: (number | null)[] = [];
    const pctHold: (number | null)[] = [];
    const pctSell: (number | null)[] = [];
    const prices: number[] = [];
    const targets: (number | null)[] = [];
    const spreads: (number | null)[] = [];

    const STALE_WINDOW_MS = 540 * 86400000; // 18 mies. ważności pojedynczej rekomendacji
    let lastKnownTarget: number | null = null;

    sampled.forEach((pt, idx) => {
        labels.push(pt.label);
        prices.push(pt.price);

        // Aktywne oceny per dom maklerski na moment pt.ms
        const latestByFirm = new Map<string, any>();
        for (const h of ascHistory) {
            const hMs = new Date(h.dateIso).getTime();
            if (hMs > pt.ms) break;
            if (pt.ms - hMs <= STALE_WINDOW_MS) {
                latestByFirm.set(h.firm.toLowerCase(), h);
            }
        }

        let b = 0, hld = 0, s = 0;
        const activeTargets: number[] = [];

        latestByFirm.forEach((rec) => {
            if (rec.bucket === 'buy') b++;
            else if (rec.bucket === 'sell') s++;
            else hld++;
            if (rec.targetPrice != null && Number.isFinite(rec.targetPrice)) {
                activeTargets.push(rec.targetPrice);
            }
        });

        // Dla ostatnich 4 miesięcy używamy oficjalnego recommendationTrend z Yahoo (jeśli dostępny)
        const monthsFromEnd = sampled.length - 1 - idx;
        if (range !== '6M' && monthsFromEnd <= 3) {
            const pKey = monthsFromEnd === 0 ? '0m' : `-${monthsFromEnd}m`;
            const tr = trendMap.get(pKey);
            if (tr) {
                b = tr.strongBuy + tr.buy;
                hld = tr.hold;
                s = tr.sell + tr.strongSell;
            }
        }

        const total = b + hld + s;
        if (total > 0) {
            pctBuy.push(Number(((b / total) * 100).toFixed(1)));
            pctHold.push(Number(((hld / total) * 100).toFixed(1)));
            pctSell.push(Number(((s / total) * 100).toFixed(1)));
        } else {
            pctBuy.push(null);
            pctHold.push(null);
            pctSell.push(null);
        }

        // Średnia cena docelowa 12M (ostatni punkt kotwiczymy do oficjalnego targetMean Yahoo)
        let avgTgt: number | null = null;
        if (idx === sampled.length - 1 && data.targetMean != null) {
            avgTgt = Number(data.targetMean);
        } else if (activeTargets.length > 0) {
            avgTgt = activeTargets.reduce((acc, v) => acc + v, 0) / activeTargets.length;
        } else if (lastKnownTarget != null) {
            avgTgt = lastKnownTarget;
        }

        if (avgTgt != null) lastKnownTarget = avgTgt;

        targets.push(avgTgt != null ? Number(avgTgt.toFixed(2)) : null);
        spreads.push(avgTgt != null ? Number((avgTgt - pt.price).toFixed(2)) : null);
    });

    return { labels, pctBuy, pctHold, pctSell, prices, targets, spreads };
}

function renderAnrCharts(series: ReturnType<typeof buildAnrTimeSeries>, currency: string) {
    if (anrMainChartInstance) {
        anrMainChartInstance.destroy();
        anrMainChartInstance = null;
    }
    if (anrSpreadChartInstance) {
        anrSpreadChartInstance.destroy();
        anrSpreadChartInstance = null;
    }

    const mainCtx = document.getElementById('anr-main-chart') as HTMLCanvasElement | null;
    if (mainCtx && series.labels.length > 0) {
        anrMainChartInstance = new Chart(mainCtx, {
            type: 'bar',
            data: {
                labels: series.labels,
                datasets: [
                    {
                        type: 'line',
                        label: '12M Tgt Px',
                        data: series.targets,
                        borderColor: '#448AFF',
                        backgroundColor: '#448AFF',
                        borderWidth: 2,
                        pointRadius: 0,
                        tension: 0.15,
                        spanGaps: true,
                        yAxisID: 'yPrice',
                        order: 1
                    },
                    {
                        type: 'line',
                        label: 'Price',
                        data: series.prices,
                        borderColor: '#00E676',
                        backgroundColor: '#00E676',
                        borderWidth: 2,
                        pointRadius: 0,
                        tension: 0.15,
                        yAxisID: 'yPrice',
                        order: 2
                    },
                    {
                        type: 'bar',
                        label: '%Buy',
                        data: series.pctBuy,
                        backgroundColor: 'rgba(60, 216, 89, 0.35)',
                        borderWidth: 0,
                        stack: 'recs',
                        yAxisID: 'yPct',
                        barPercentage: 0.96,
                        categoryPercentage: 0.96,
                        order: 3
                    },
                    {
                        type: 'bar',
                        label: '%Hold',
                        data: series.pctHold,
                        backgroundColor: 'rgba(255, 179, 0, 0.35)',
                        borderWidth: 0,
                        stack: 'recs',
                        yAxisID: 'yPct',
                        barPercentage: 0.96,
                        categoryPercentage: 0.96,
                        order: 3
                    },
                    {
                        type: 'bar',
                        label: '%Sell',
                        data: series.pctSell,
                        backgroundColor: 'rgba(255, 82, 82, 0.35)',
                        borderWidth: 0,
                        stack: 'recs',
                        yAxisID: 'yPct',
                        barPercentage: 0.96,
                        categoryPercentage: 0.96,
                        order: 3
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
                            label: (ctx: any) => {
                                const v = ctx.parsed.y;
                                if (v == null) return null;
                                if (ctx.dataset.yAxisID === 'yPct') return `${ctx.dataset.label}: ${v.toFixed(1)}%`;
                                return `${ctx.dataset.label}: ${v.toFixed(2)} ${currency}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        stacked: true,
                        grid: { display: false },
                        ticks: { maxTicksLimit: 10, color: 'var(--text-secondary)', font: { size: 11 } }
                    },
                    yPct: {
                        stacked: true,
                        position: 'left',
                        min: 0,
                        max: 100,
                        grid: { color: 'rgba(150, 150, 150, 0.08)' },
                        ticks: {
                            color: 'var(--text-secondary)',
                            font: { size: 11 },
                            callback: (v: any) => `${v}%`
                        }
                    },
                    yPrice: {
                        position: 'right',
                        grid: { drawOnChartArea: false },
                        ticks: { color: 'var(--text-secondary)', font: { size: 11 } }
                    }
                }
            }
        });
    }

    const spreadCtx = document.getElementById('anr-spread-chart') as HTMLCanvasElement | null;
    if (spreadCtx && series.labels.length > 0) {
        anrSpreadChartInstance = new Chart(spreadCtx, {
            type: 'line',
            data: {
                labels: series.labels,
                datasets: [{
                    label: 'Price Spread (Tgt - Px)',
                    data: series.spreads,
                    borderColor: '#448AFF',
                    borderWidth: 1.5,
                    pointRadius: 0,
                    tension: 0.15,
                    spanGaps: true,
                    fill: {
                        target: 'origin',
                        above: 'rgba(60, 216, 89, 0.25)',
                        below: 'rgba(255, 82, 82, 0.25)'
                    }
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx: any) => {
                                const v = ctx.parsed.y;
                                if (v == null) return null;
                                const sign = v >= 0 ? '+' : '';
                                return `Spread (Tgt - Px): ${sign}${v.toFixed(2)} ${currency}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        grid: { display: false },
                        ticks: { maxTicksLimit: 10, color: 'var(--text-secondary)', font: { size: 10 } }
                    },
                    y: {
                        position: 'right',
                        grid: { color: 'rgba(150, 150, 150, 0.1)' },
                        ticks: { color: 'var(--text-secondary)', font: { size: 10 } }
                    }
                }
            }
        });
    }
}

function renderAnrTab() {
    const container = document.getElementById('anr-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby wyświetlić rekomendacje analityków (ANR).
            </div>`;
        return;
    }

    if (!currentAnrData) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Brak danych rekomendacji analityków dla <strong>${currentLoadedTicker}</strong>.
            </div>`;
        return;
    }

    const d = currentAnrData;
    const latestTrend = (d.trend || []).find((t: any) => t.period === '0m') || (d.trend || [])[0] || null;

    // 1. Podsumowanie Buy / Hold / Sell + Bloomberg Consensus Rating (1.0 - 5.0, gdzie 5 = Buy)
    const buys = latestTrend ? latestTrend.strongBuy + latestTrend.buy : 0;
    const holds = latestTrend ? latestTrend.hold : 0;
    const sells = latestTrend ? latestTrend.sell + latestTrend.strongSell : 0;
    const totalTrend = buys + holds + sells;

    const pctBuy = totalTrend > 0 ? (buys / totalTrend) * 100 : null;
    const pctHold = totalTrend > 0 ? (holds / totalTrend) * 100 : null;
    const pctSell = totalTrend > 0 ? (sells / totalTrend) * 100 : null;

    let consensusBloomberg: number | null = null;
    if (totalTrend > 0) {
        consensusBloomberg = (buys * 5 + holds * 3 + sells * 1) / totalTrend;
    } else if (d.recommendationMeanYahoo != null) {
        consensusBloomberg = Math.max(1, Math.min(5, 6 - Number(d.recommendationMeanYahoo)));
    }

    const lastPrice = d.lastPrice ?? currentQuoteInfo?.price ?? null;
    const targetMean = d.targetMean ?? null;
    const returnPotential = (lastPrice && targetMean)
        ? ((targetMean - lastPrice) / lastPrice) * 100
        : null;
    const ltmReturn = calcAnrLtmReturn();
    const currentSpread = (lastPrice != null && targetMean != null) ? targetMean - lastPrice : null;

    // 2. Filtrowanie tabeli (najnowsza ocena per dom maklerski vs pełna historia)
    const allHistory: any[] = d.history || [];
    const uniqueLatestList: any[] = [];
    const seenFirms = new Set<string>();
    for (const row of allHistory) {
        const key = (row.firm || '').toLowerCase().trim();
        if (!seenFirms.has(key)) {
            seenFirms.add(key);
            uniqueLatestList.push(row);
        }
    }

    const baseList = anrFilterMode === 'latest_per_firm' ? uniqueLatestList : allHistory;
    const filteredList = anrSearchFirm.trim()
        ? baseList.filter(r => r.firm.toLowerCase().includes(anrSearchFirm.trim().toLowerCase()))
        : baseList;

    const firmsWithTarget = uniqueLatestList.filter(r => r.targetPrice != null).length;
    const targetCountRatio = d.numberOfAnalysts
        ? `${d.numberOfAnalysts}${totalTrend ? '/' + totalTrend : ''}`
        : (firmsWithTarget > 0 ? `${firmsWithTarget}/${uniqueLatestList.length}` : '—');

    const getGradeColor = (bucket: string) =>
        bucket === 'buy' ? 'var(--green, #3CD859)' : bucket === 'sell' ? 'var(--red, #FF5252)' : '#FFB300';

    const getActionBadge = (action: string) => {
        const a = (action || '').toLowerCase();
        if (a.includes('up')) return `<span style="background: rgba(60,216,89,0.16); color: #3CD859; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;">UPGRADE</span>`;
        if (a.includes('down')) return `<span style="background: rgba(255,82,82,0.16); color: #FF5252; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;">DOWNGRADE</span>`;
        if (a.includes('init')) return `<span style="background: rgba(68,138,255,0.16); color: #448AFF; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;">INIT</span>`;
        return `<span style="background: rgba(150,150,150,0.14); color: var(--text-secondary); padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600;">${(action || 'MAIN').toUpperCase().slice(0, 6)}</span>`;
    };

    const rowsHtml = filteredList.length === 0
        ? `<tr><td colspan="8" style="text-align: center; padding: 32px; color: var(--text-secondary);">Brak pojedynczych rekomendacji domów maklerskich dla tej spółki.</td></tr>`
        : filteredList.slice(0, 80).map((r: any, idx: number) => {
            const ret1y = calcAnr1YrReturn(r.dateIso);
            const ret1yStr = ret1y.pct != null
                ? `${ret1y.pct >= 0 ? '+' : ''}${ret1y.pct.toFixed(2)}%${ret1y.isPartial ? '*' : ''}`
                : '—';
            const ret1yColor = ret1y.pct == null
                ? 'var(--text-secondary)'
                : ret1y.pct >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';

            const impliedUpside = (r.targetPrice != null && lastPrice != null && lastPrice > 0)
                ? ((r.targetPrice - lastPrice) / lastPrice) * 100
                : null;
            const upsideStr = impliedUpside != null
                ? `${impliedUpside >= 0 ? '+' : ''}${impliedUpside.toFixed(1)}%`
                : '—';
            const upsideColor = impliedUpside == null
                ? 'var(--text-secondary)'
                : impliedUpside >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';

            const tgtStr = r.targetPrice != null
                ? (r.priorTargetPrice != null && r.priorTargetPrice !== r.targetPrice
                    ? `<span style="color: var(--text-secondary); font-size: 11px;">${r.priorTargetPrice.toFixed(0)} → </span><strong>${r.targetPrice.toFixed(2)}</strong>`
                    : `<strong>${r.targetPrice.toFixed(2)}</strong>`)
                : '—';

            const gradeText = r.fromGrade && r.fromGrade !== r.toGrade
                ? `<span style="color: var(--text-secondary); font-size: 11px;">${r.fromGrade} → </span><span style="color: ${getGradeColor(r.bucket)}; font-weight: 600;">${r.toGrade || '—'}</span>`
                : `<span style="color: ${getGradeColor(r.bucket)}; font-weight: 600;">${r.toGrade || '—'}</span>`;

            return `
                <tr class="row-normal">
                    <td style="text-align: right; color: var(--text-secondary); width: 34px;">${idx + 1})</td>
                    <td style="text-align: left; font-weight: 600; color: var(--text-primary);">${r.firm}</td>
                    <td style="text-align: left;">${getActionBadge(r.action)}</td>
                    <td style="text-align: left;">${gradeText}</td>
                    <td style="text-align: right; color: var(--text-primary); white-space: nowrap;">${tgtStr}</td>
                    <td style="text-align: right; color: var(--text-secondary); white-space: nowrap;">${formatAnrDate(r.dateIso)}</td>
                    <td style="text-align: right; color: ${ret1yColor}; font-weight: 600; white-space: nowrap;" title="${ret1y.isPartial ? 'Zwrot od daty rekomendacji do dziś (< 1 rok)' : 'Zwrot 12M od daty rekomendacji'}">${ret1yStr}</td>
                    <td style="text-align: right; color: ${upsideColor}; white-space: nowrap;">${upsideStr}</td>
                </tr>`;
        }).join('');

    const rangeButtons = (['6M', '1Y', '2Y', '5Y', 'MAX'] as const).map(r => `
        <button class="toggle-btn anr-range-btn ${anrRange === r ? 'active' : ''}" data-range="${r}" style="font-size: 11px; padding: 4px 10px;">
            ${r}
        </button>
    `).join('');

    const todayStr = new Date().toLocaleDateString('pl-PL');

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 18px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                        Analyst Recommendations (ANR) · <span style="color: var(--text-secondary); font-weight: 500;">${d.name}</span>
                    </h2>
                </div>
                <div style="font-size: 12px; color: var(--text-secondary);">
                    As of <strong style="color: var(--text-primary);">${todayStr}</strong>
                </div>
            </div>

            <!-- Górny panel 2-kolumnowy jak w Bloomberg ANR -->
            <div style="display: grid; grid-template-columns: minmax(280px, 340px) minmax(0, 1fr); gap: 16px; align-items: stretch;">
                <!-- LEWA KARTA: Konsensus i metryki cenowe -->
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 10px; font-size: 13px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 8px; border-bottom: 1px solid var(--border-color);">
                        <span style="color: var(--text-secondary); font-weight: 600;">Consensus Rating (1–5)</span>
                        <span style="font-size: 18px; font-weight: 700; color: var(--text-primary);" title="Skala Bloomberga: 5.0 = Strong Buy, 3.0 = Hold, 1.0 = Sell">
                            ${consensusBloomberg != null ? consensusBloomberg.toFixed(2) : '—'}
                        </span>
                    </div>

                    <div style="display: grid; grid-template-columns: 1fr auto 42px; row-gap: 6px; column-gap: 12px; align-items: center;">
                        <span style="color: var(--text-primary);">Buys</span>
                        <span style="color: var(--green, #3CD859); font-weight: 600; text-align: right;">${pctBuy != null ? pctBuy.toFixed(1) + '%' : '—'}</span>
                        <span style="color: var(--green, #3CD859); font-weight: 700; text-align: right;">${buys}</span>

                        <span style="color: var(--text-primary);">Holds</span>
                        <span style="color: #FFB300; font-weight: 600; text-align: right;">${pctHold != null ? pctHold.toFixed(1) + '%' : '—'}</span>
                        <span style="color: #FFB300; font-weight: 700; text-align: right;">${holds}</span>

                        <span style="color: var(--text-primary);">Sells</span>
                        <span style="color: var(--red, #FF5252); font-weight: 600; text-align: right;">${pctSell != null ? pctSell.toFixed(1) + '%' : '—'}</span>
                        <span style="color: var(--red, #FF5252); font-weight: 700; text-align: right;">${sells}</span>
                    </div>

                    <!-- Pasek rozkładu -->
                    ${totalTrend > 0 ? `
                    <div style="display: flex; height: 8px; border-radius: 4px; overflow: hidden; margin: 4px 0;">
                        <div style="width: ${pctBuy}%; background: var(--green, #3CD859);"></div>
                        <div style="width: ${pctHold}%; background: #FFB300;"></div>
                        <div style="width: ${pctSell}%; background: var(--red, #FF5252);"></div>
                    </div>` : ''}

                    <div style="height: 1px; background: var(--border-color); margin: 4px 0;"></div>

                    <div style="display: grid; grid-template-columns: 1fr auto; row-gap: 7px; column-gap: 10px;">
                        <span style="color: var(--text-secondary);">12M Tgt Px <small style="opacity: 0.75;">(${targetCountRatio})</small></span>
                        <span style="font-weight: 700; color: var(--text-primary); text-align: right;">
                            ${targetMean != null ? targetMean.toFixed(2) : '—'}
                        </span>

                        ${(d.targetLow != null && d.targetHigh != null) ? `
                        <span style="color: var(--text-secondary); font-size: 12px;">Target Range (Low – High)</span>
                        <span style="color: var(--text-secondary); font-size: 12px; text-align: right;">
                            ${d.targetLow.toFixed(2)} – ${d.targetHigh.toFixed(2)}
                        </span>` : ''}

                        <span style="color: var(--text-secondary);">Last Price</span>
                        <span style="font-weight: 600; color: var(--text-primary); text-align: right;">
                            ${lastPrice != null ? lastPrice.toFixed(2) : '—'}
                        </span>

                        <span style="color: var(--text-secondary);">Pricing Currency</span>
                        <span style="color: var(--text-primary); text-align: right;">${d.currency || 'USD'}</span>

                        <span style="color: var(--text-secondary);">Return Potential</span>
                        <span style="font-weight: 700; text-align: right; color: ${returnPotential == null ? 'var(--text-secondary)' : returnPotential >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)'};">
                            ${returnPotential != null ? (returnPotential >= 0 ? '+' : '') + returnPotential.toFixed(1) + '%' : '—'}
                        </span>

                        <span style="color: var(--text-secondary);">LTM Return</span>
                        <span style="font-weight: 600; text-align: right; color: ${ltmReturn == null ? 'var(--text-secondary)' : ltmReturn >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)'};">
                            ${ltmReturn != null ? (ltmReturn >= 0 ? '+' : '') + ltmReturn.toFixed(1) + '%' : '—'}
                        </span>
                    </div>
                </div>

                <!-- PRAWA KARTA: Wykres główny + sub-wykres Price Spread -->
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                        <div style="display: flex; gap: 4px;">${rangeButtons}</div>
                        <span style="font-size: 11px; color: var(--text-secondary);">
                            %Buy / %Hold / %Sell (lewa oś) · Cena i 12M Target (prawa oś)
                        </span>
                    </div>

                    <div style="height: 220px; width: 100%; position: relative;">
                        <canvas id="anr-main-chart"></canvas>
                    </div>

                    <div style="border-top: 1px solid var(--border-color); padding-top: 8px;">
                        <div style="font-size: 11px; color: var(--text-secondary); margin-bottom: 4px; display: flex; justify-content: space-between;">
                            <span>Price Spread (Tgt - Px)</span>
                            <strong style="color: ${currentSpread == null ? 'var(--text-secondary)' : currentSpread >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)'};">
                                ${currentSpread != null ? (currentSpread >= 0 ? '+' : '') + currentSpread.toFixed(2) + ' ' + (d.currency || '') : '—'}
                            </strong>
                        </div>
                        <div style="height: 85px; width: 100%; position: relative;">
                            <canvas id="anr-spread-chart"></canvas>
                        </div>
                    </div>
                </div>
            </div>

            <!-- DOLNA SEKCJA: Tabela rekomendacji domów maklerskich -->
            <div style="display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div style="font-size: 13px; color: var(--text-secondary);">
                        Showing <strong style="color: var(--text-primary);">${Math.min(filteredList.length, 80)}</strong> of
                        <strong style="color: var(--text-primary);">${baseList.length}</strong> sources
                        <span style="font-size: 11px; opacity: 0.75; margin-left: 8px;">(* zwrot cząstkowy &lt; 1 rok)</span>
                    </div>

                    <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                        <input id="anr-firm-search" type="text" value="${anrSearchFirm}" placeholder="Filtruj firmę..."
                            style="padding: 5px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none; width: 170px;">
                        <button class="toggle-btn anr-mode-btn ${anrFilterMode === 'latest_per_firm' ? 'active' : ''}" data-mode="latest_per_firm" style="font-size: 12px; padding: 5px 10px;">
                            Najnowsze (1 / firma)
                        </button>
                        <button class="toggle-btn anr-mode-btn ${anrFilterMode === 'all' ? 'active' : ''}" data-mode="all" style="font-size: 12px; padding: 5px 10px;">
                            Pełna historia
                        </button>
                    </div>
                </div>

                <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                    <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                        <thead>
                            <tr>
                                <th style="text-align: right; width: 34px;">#</th>
                                <th style="text-align: left;">Firm</th>
                                <th style="text-align: left;">Action</th>
                                <th style="text-align: left;">Recommendation</th>
                                <th style="text-align: right;">Tgt Px</th>
                                <th style="text-align: right;">Date</th>
                                <th style="text-align: right;">1 Yr Rtn</th>
                                <th style="text-align: right;">vs Last Px</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${rowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    `;

    // Rysowanie wykresów
    const series = buildAnrTimeSeries(d, anrRange);
    renderAnrCharts(series, d.currency || 'USD');

    // Event listenery kontrolek
    container.querySelectorAll('.anr-range-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            anrRange = (e.currentTarget as HTMLElement).dataset.range as typeof anrRange;
            renderAnrTab();
        });
    });

    container.querySelectorAll('.anr-mode-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            anrFilterMode = (e.currentTarget as HTMLElement).dataset.mode as typeof anrFilterMode;
            renderAnrTab();
        });
    });

    const searchInput = document.getElementById('anr-firm-search') as HTMLInputElement | null;
    searchInput?.addEventListener('input', (e) => {
        anrSearchFirm = (e.currentTarget as HTMLInputElement).value;
        renderAnrTab();
        const freshInput = document.getElementById('anr-firm-search') as HTMLInputElement | null;
        if (freshInput) {
            freshInput.focus();
            freshInput.setSelectionRange(freshInput.value.length, freshInput.value.length);
        }
    });
}


// ==========================================
// --- MODUŁ SECURITY OWNERSHIP (13F / F4) ---
// ==========================================

let currentOwnershipData: any = null;
let ownershipLoadedTicker: string | null = null;
let ownershipLoading = false;

let ownershipSharePeriod: 'annual' | 'quarterly' = 'annual';
let ownershipHoldersTab: 'institutions' | 'funds' = 'institutions';
let ownershipInsiderMode: 'open_market' | 'all' = 'open_market';
let ownershipHide10b51 = false;
let ownershipInsiderSearch = '';

let ownershipSharesChartInstance: any = null;
let ownershipBuybackChartInstance: any = null;

const OWNERSHIP_SBC_BUYBACK_METRICS: MetricDef[] = [
    {
        label: 'Buybacks',
        tags: [
            'PaymentsForRepurchaseOfCommonStock',
            'StockRepurchasedAndRetiredDuringPeriodValue',
            'PaymentsForRepurchaseOfEquity'
        ],
        style: 'normal'
    },
    {
        label: 'SBC',
        tags: [
            'ShareBasedCompensation',
            'AllocatedShareBasedCompensationExpense',
            'EmployeeBenefitsAndShareBasedCompensation'
        ],
        style: 'normal'
    }
];

async function loadAndRenderOwnershipTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderOwnershipTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && ownershipLoadedTicker === tk && currentOwnershipData) {
        renderOwnershipTab();
        return;
    }

    ownershipLoading = true;
    renderOwnershipTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getSecurityOwnership
            ? await api.getSecurityOwnership(tk)
            : null;

        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentOwnershipData = res;
            ownershipLoadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania Security Ownership:', err);
        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentOwnershipData = null;
        }
    } finally {
        ownershipLoading = false;
        if (currentMainTab === 'ownership') {
            renderOwnershipTab();
        }
    }
}

function formatSharesCount(val: number | null): string {
    if (val == null || !Number.isFinite(val)) return '—';
    const abs = Math.abs(val);
    if (abs >= 1e9) return (val / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return (val / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return (val / 1e3).toFixed(1) + 'K';
    return val.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

function formatUsdCompact(val: number | null): string {
    if (val == null || !Number.isFinite(val)) return '—';
    const sign = val < 0 ? '-' : '';
    const abs = Math.abs(val);
    if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
    return `${sign}$${abs.toFixed(0)}`;
}

function buildShareCountAndBuybackSeries() {
    if (!rawSecData) {
        return {
            shareLabels: [] as string[],
            dilutedSharesM: [] as (number | null)[],
            annualLabels: [] as string[],
            buybacksM: [] as (number | null)[],
            sbcM: [] as (number | null)[],
            latestShares: null as number | null,
            change1Y: null as number | null,
            change5Y: null as number | null,
            change10Y: null as number | null,
            sum5YBuybacks: 0,
            sum5YSbc: 0
        };
    }

    // 1. Trend liczby akcji rozwodnionych (roczny lub kwartalny)
    const rawCols = ownershipSharePeriod === 'annual' ? getAnnualColumns() : getQuarterlyColumns();
    const incRows = processSecData(METRICS_MAP.income, rawCols, ownershipSharePeriod === 'quarterly');
    const dilRow = incRows.find(r => r.label === 'Shares (Diluted)');
    const basRow = incRows.find(r => r.label === 'Shares (Basic)');
    const niRow = incRows.find(r => r.label === 'Net Income');
    const epsRow = incRows.find(r => r.label === 'Diluted') ?? incRows.find(r => r.label === 'Basic');

    const getSharesAt = (col: string): number | null => {
        const d = dilRow?.values?.[col];
        if (d != null && d > 0) return Number(d);
        const b = basRow?.values?.[col];
        if (b != null && b > 0) return Number(b);
        const ni = niRow?.values?.[col];
        const eps = epsRow?.values?.[col];
        if (ni != null && eps != null && eps !== 0) return Math.abs(ni / eps);
        return null;
    };

    const orderedCols = rawCols
        .filter(c => parseInt(c.substring(0, 4), 10) >= 2009)
        .reverse();

    const shareLabels: string[] = [];
    const dilutedSharesM: (number | null)[] = [];
    for (const col of orderedCols) {
        const sh = getSharesAt(col);
        if (sh != null) {
            shareLabels.push(col);
            dilutedSharesM.push(Number((sh / 1e6).toFixed(2)));
        }
    }

    // 2. Roczne KPI zmian liczby akcji + roczne Buybacks vs SBC
    const aColsDesc = getAnnualColumns();
    const aInc = processSecData(METRICS_MAP.income, aColsDesc, false);
    const aFlow = processSecData(OWNERSHIP_SBC_BUYBACK_METRICS, aColsDesc, false);

    const aDilRow = aInc.find(r => r.label === 'Shares (Diluted)');
    const aBasRow = aInc.find(r => r.label === 'Shares (Basic)');
    const buybackRow = aFlow.find(r => r.label === 'Buybacks');
    const sbcRow = aFlow.find(r => r.label === 'SBC');

    const annualValidShares: { year: number; shares: number }[] = [];
    for (const col of aColsDesc) {
        const s = aDilRow?.values?.[col] ?? aBasRow?.values?.[col];
        if (s != null && s > 0) {
            annualValidShares.push({ year: parseInt(col, 10), shares: Number(s) });
        }
    }

    const latestA = annualValidShares[0] || null;
    const findNYearsBack = (n: number) => {
        if (!latestA) return null;
        return annualValidShares.find(x => x.year <= latestA.year - n) || null;
    };
    const pctDiff = (curr: number | null, prev: number | null) =>
        curr != null && prev != null && prev > 0 ? ((curr - prev) / prev) * 100 : null;

    const y1 = findNYearsBack(1);
    const y5 = findNYearsBack(5);
    const y10 = findNYearsBack(10);

    const aColsAsc = aColsDesc.filter(c => parseInt(c, 10) >= 2012).reverse();
    const annualLabels: string[] = [];
    const buybacksM: (number | null)[] = [];
    const sbcM: (number | null)[] = [];

    for (const col of aColsAsc) {
        const bb = buybackRow?.values?.[col];
        const sbc = sbcRow?.values?.[col];
        if (bb != null || sbc != null) {
            annualLabels.push(col);
            buybacksM.push(bb != null ? Number((Math.abs(bb) / 1e6).toFixed(1)) : 0);
            sbcM.push(sbc != null ? Number((Math.abs(sbc) / 1e6).toFixed(1)) : 0);
        }
    }

    const sum5YBuybacks = buybacksM.slice(-5).reduce<number>((acc, v) => acc + (v ?? 0), 0);
    const sum5YSbc = sbcM.slice(-5).reduce<number>((acc, v) => acc + (v ?? 0), 0);


    return {
        shareLabels,
        dilutedSharesM,
        annualLabels,
        buybacksM,
        sbcM,
        latestShares: latestA?.shares ?? null,
        change1Y: pctDiff(latestA?.shares ?? null, y1?.shares ?? null),
        change5Y: pctDiff(latestA?.shares ?? null, y5?.shares ?? null),
        change10Y: pctDiff(latestA?.shares ?? null, y10?.shares ?? null),
        sum5YBuybacks,
        sum5YSbc
    };
}

function renderOwnershipCharts(sc: ReturnType<typeof buildShareCountAndBuybackSeries>) {
    if (ownershipSharesChartInstance) {
        ownershipSharesChartInstance.destroy();
        ownershipSharesChartInstance = null;
    }
    if (ownershipBuybackChartInstance) {
        ownershipBuybackChartInstance.destroy();
        ownershipBuybackChartInstance = null;
    }

    const sharesCtx = document.getElementById('ownership-shares-chart') as HTMLCanvasElement | null;
    if (sharesCtx && sc.shareLabels.length > 0) {
        const isShrinking =
            sc.dilutedSharesM.length >= 2 &&
            (sc.dilutedSharesM[sc.dilutedSharesM.length - 1] ?? 0) <= (sc.dilutedSharesM[0] ?? 0);
        const lineColor = isShrinking ? '#3CD859' : '#FF5252';

        ownershipSharesChartInstance = new Chart(sharesCtx, {
            type: 'line',
            data: {
                labels: sc.shareLabels,
                datasets: [{
                    label: 'Diluted Shares (M)',
                    data: sc.dilutedSharesM,
                    borderColor: lineColor,
                    backgroundColor: isShrinking ? 'rgba(60, 216, 89, 0.14)' : 'rgba(255, 82, 82, 0.14)',
                    borderWidth: 2,
                    pointRadius: ownershipSharePeriod === 'annual' ? 3 : 0,
                    fill: true,
                    tension: 0.2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: (ctx: any) => `Akcje rozwodnione: ${Number(ctx.parsed.y).toLocaleString('en-US', { maximumFractionDigits: 2 })} M`
                        }
                    }
                },
                scales: {
                    x: { grid: { display: false }, ticks: { maxTicksLimit: 10, color: 'var(--text-secondary)', font: { size: 11 } } },
                    y: {
                        grid: { color: 'rgba(150, 150, 150, 0.1)' },
                        ticks: {
                            color: 'var(--text-secondary)',
                            font: { size: 11 },
                            callback: (v: any) => `${v}M`
                        }
                    }
                }
            }
        });
    }

    const bbCtx = document.getElementById('ownership-buyback-sbc-chart') as HTMLCanvasElement | null;
    if (bbCtx && sc.annualLabels.length > 0) {
        ownershipBuybackChartInstance = new Chart(bbCtx, {
            type: 'bar',
            data: {
                labels: sc.annualLabels,
                datasets: [
                    {
                        label: 'Share Buybacks ($M)',
                        data: sc.buybacksM,
                        backgroundColor: 'rgba(60, 216, 89, 0.78)',
                        borderRadius: 3
                    },
                    {
                        label: 'Stock-Based Comp ($M)',
                        data: sc.sbcM,
                        backgroundColor: 'rgba(255, 82, 82, 0.78)',
                        borderRadius: 3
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
                        labels: { usePointStyle: true, boxWidth: 8, color: 'var(--text-primary)', font: { size: 11 } }
                    },
                    tooltip: {
                        callbacks: {
                            label: (ctx: any) => `${ctx.dataset.label}: $${Number(ctx.parsed.y).toLocaleString('en-US', { maximumFractionDigits: 1 })}M`
                        }
                    }
                },
                scales: {
                    x: { grid: { display: false }, ticks: { color: 'var(--text-secondary)', font: { size: 11 } } },
                    y: {
                        grid: { color: 'rgba(150, 150, 150, 0.1)' },
                        ticks: {
                            color: 'var(--text-secondary)',
                            font: { size: 11 },
                            callback: (v: any) => `$${v}M`
                        }
                    }
                }
            }
        });
    }
}

function getForm4CodeBadge(code: string, adCode: string): string {
    if (code === 'P') {
        return `<span style="background: rgba(60,216,89,0.18); color: #3CD859; padding: 2px 7px; border-radius: 4px; font-size: 10px; font-weight: 700;">BUY (P)</span>`;
    }
    if (code === 'S') {
        return `<span style="background: rgba(255,82,82,0.18); color: #FF5252; padding: 2px 7px; border-radius: 4px; font-size: 10px; font-weight: 700;">SELL (S)</span>`;
    }
    const labels: Record<string, string> = {
        M: 'OPTION (M)',
        A: 'AWARD (A)',
        F: 'TAX (F)',
        G: 'GIFT (G)',
        C: 'CONV (C)',
        J: 'OTHER (J)'
    };
    const lbl = labels[code] || `${code} (${adCode || '?'})`;
    return `<span style="background: rgba(150,150,150,0.16); color: var(--text-secondary); padding: 2px 7px; border-radius: 4px; font-size: 10px; font-weight: 600;">${lbl}</span>`;
}

function renderOwnershipTab() {
    const container = document.getElementById('ownership-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby zobaczyć strukturę akcjonariatu, Short Interest i transakcje insiderów (SEC Form 4).
            </div>`;
        return;
    }

    if (ownershipLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Pobieranie SEC Form 4, akcjonariatu 13F i Short Interest dla <strong>${currentLoadedTicker}</strong>...
            </div>`;
        return;
    }

    const d = currentOwnershipData;
    const sc = buildShareCountAndBuybackSeries();

    // --- Werdykt Buybacks vs SBC ---
    let dilutionBadge = `<span style="background: rgba(150,150,150,0.16); color: var(--text-secondary); padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">BRAK DANYCH SEC</span>`;
    if (sc.change5Y != null) {
        if (sc.change5Y <= -3) {
            dilutionBadge = `<span style="background: rgba(60,216,89,0.18); color: #3CD859; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">NET BUYBACK (CANNIBAL)</span>`;
        } else if (sc.change5Y >= 3) {
            dilutionBadge = `<span style="background: rgba(255,82,82,0.18); color: #FF5252; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">ROZWODNIENIE (DILUTER)</span>`;
        } else {
            dilutionBadge = `<span style="background: rgba(255,179,0,0.18); color: #FFB300; padding: 3px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">NEUTRALNY (OFFSET SBC)</span>`;
        }
    }

    const fmtShareDelta = (v: number | null) => {
        if (v == null) return '<span style="color: var(--text-secondary);">—</span>';
        const color = v <= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';
        const sign = v > 0 ? '+' : '';
        return `<span style="color: ${color}; font-weight: 700;">${sign}${v.toFixed(1)}%</span>`;
    };

    // --- Sekcja 13F + Short Interest ---
    const mh = d?.majorHolders || {};
    const si = d?.shortInterest || {};
    const instPct = mh.institutionsPct ?? null;
    const insPct = mh.insidersPct ?? null;
    const otherPct = instPct != null || insPct != null
        ? Math.max(0, 100 - (instPct ?? 0) - (insPct ?? 0))
        : null;

    const holdersList: any[] = ownershipHoldersTab === 'institutions'
        ? (d?.institutions || [])
        : (d?.funds || []);

    const holdersRowsHtml = holdersList.length === 0
        ? `<tr><td colspan="6" style="text-align: center; padding: 28px; color: var(--text-secondary);">Brak danych o akcjonariuszach dla tej spółki.</td></tr>`
        : holdersList.map((h: any, idx: number) => {
            const chgColor = h.pctChange == null
                ? 'var(--text-secondary)'
                : h.pctChange >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';
            const chgStr = h.pctChange != null ? `${h.pctChange >= 0 ? '+' : ''}${h.pctChange.toFixed(2)}%` : '—';
            const dateStr = h.reportDate ? new Date(h.reportDate).toLocaleDateString('pl-PL') : '—';

            return `
                <tr class="row-normal">
                    <td style="text-align: right; color: var(--text-secondary); width: 32px;">${idx + 1}.</td>
                    <td style="text-align: left; font-weight: 600; color: var(--text-primary);">${h.organization}</td>
                    <td style="text-align: right; font-weight: 700; color: #448AFF;">${h.pctHeld != null ? h.pctHeld.toFixed(2) + '%' : '—'}</td>
                    <td style="text-align: right; color: var(--text-primary);">${formatSharesCount(h.position)}</td>
                    <td style="text-align: right; color: var(--text-primary);">${formatUsdCompact(h.value)}</td>
                    <td style="text-align: right; color: ${chgColor}; font-weight: 600;">${chgStr}</td>
                    <td style="text-align: right; color: var(--text-secondary);">${dateStr}</td>
                </tr>`;
        }).join('');

    // --- Sekcja SEC Form 4 (Insider Trading) ---
    const allInsiders: any[] = d?.insiders || [];
    const openMarketNon10b51 = allInsiders.filter(t => (t.code === 'P' || t.code === 'S') && !t.is10b51);
    const openBuysVal = openMarketNon10b51.filter(t => t.code === 'P').reduce((a, t) => a + (t.value ?? 0), 0);
    const openSellsVal = openMarketNon10b51.filter(t => t.code === 'S').reduce((a, t) => a + (t.value ?? 0), 0);

    let filteredInsiders = allInsiders.filter(t => {
        if (ownershipInsiderMode === 'open_market' && t.code !== 'P' && t.code !== 'S') return false;
        if (ownershipHide10b51 && t.is10b51) return false;
        if (ownershipInsiderSearch.trim()) {
            const q = ownershipInsiderSearch.trim().toLowerCase();
            if (!t.ownerName.toLowerCase().includes(q) && !t.role.toLowerCase().includes(q)) return false;
        }
        return true;
    });

    const insiderRowsHtml = filteredInsiders.length === 0
        ? `<tr><td colspan="9" style="text-align: center; padding: 32px; color: var(--text-secondary);">Brak transakcji Form 4 spełniających wybrane filtry (dla spółek spoza USA SEC nie publikuje Form 4).</td></tr>`
        : filteredInsiders.slice(0, 60).map((t: any) => {
            const planBadge = t.is10b51
                ? `<span style="background: rgba(179,136,255,0.18); color: #B388FF; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 700;" title="Automatyczny plan sprzedaży/zakupu SEC Rule 10b5-1">10b5-1</span>`
                : `<span style="background: rgba(68,138,255,0.14); color: #448AFF; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600;" title="Transakcja uznaniowa (brak deklaracji 10b5-1)">Open / Discretionary</span>`;

            const valColor = t.code === 'P' ? 'var(--green, #3CD859)' : t.code === 'S' ? 'var(--red, #FF5252)' : 'var(--text-primary)';

            return `
                <tr class="row-normal">
                    <td style="text-align: left; white-space: nowrap; color: var(--text-secondary);">${t.date}</td>
                    <td style="text-align: left;">
                        <div style="font-weight: 600; color: var(--text-primary);">${t.ownerName}</div>
                        <div style="font-size: 11px; color: var(--text-secondary);">${t.role}</div>
                    </td>
                    <td style="text-align: left; white-space: nowrap;">${getForm4CodeBadge(t.code, t.adCode)}</td>
                    <td style="text-align: left; white-space: nowrap;">${planBadge}</td>
                    <td style="text-align: right; color: var(--text-primary); font-weight: 600;">${formatSharesCount(t.shares)}</td>
                    <td style="text-align: right; color: var(--text-secondary);">${t.avgPrice != null ? '$' + t.avgPrice.toFixed(2) : '—'}</td>
                    <td style="text-align: right; color: ${valColor}; font-weight: 700;">${formatUsdCompact(t.value)}</td>
                    <td style="text-align: right; color: var(--text-secondary);">${formatSharesCount(t.sharesAfter)}</td>
                    <td style="text-align: right;">
                        <a href="${t.filingUrl}" target="_blank" style="color: #448AFF; text-decoration: none; font-size: 12px;" title="Otwórz raport Form 4 w SEC EDGAR">
                            <i class="fa-solid fa-arrow-up-right-from-square"></i>
                        </a>
                    </td>
                </tr>`;
        }).join('');

    const shortRatioColor =
        si.shortRatio == null ? 'var(--text-primary)' : si.shortRatio >= 5 ? '#FF5252' : si.shortRatio >= 3 ? '#FFB300' : 'var(--text-primary)';
    const shortPctColor =
        si.shortPercentOfFloat == null ? 'var(--text-primary)' : si.shortPercentOfFloat >= 10 ? '#FF5252' : si.shortPercentOfFloat >= 5 ? '#FFB300' : 'var(--text-primary)';

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 22px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                        Security Ownership · <span style="color: var(--text-secondary); font-weight: 500;">${d?.name || currentLoadedTicker}</span>
                    </h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        SEC Form 4 (Insider Trading) · Struktura 13F i Short Interest · Trend liczby akcji (Buybacks vs SBC)
                    </div>
                </div>
                <button id="own-refresh-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 6px;"></i>Odśwież
                </button>
            </div>

            <!-- ========================================================== -->
            <!-- SEKCJA 1: BUYBACKS & SHARE COUNT TREND                     -->
            <!-- ========================================================== -->
            <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <h3 style="margin: 0; font-size: 15px; color: var(--text-primary);">Buybacks &amp; Share Count Trend (Diluted)</h3>
                        ${dilutionBadge}
                    </div>
                    <div style="display: flex; gap: 4px;">
                        <button class="toggle-btn own-share-period-btn ${ownershipSharePeriod === 'annual' ? 'active' : ''}" data-period="annual" style="font-size: 11px; padding: 4px 10px;">Annual</button>
                        <button class="toggle-btn own-share-period-btn ${ownershipSharePeriod === 'quarterly' ? 'active' : ''}" data-period="quarterly" style="font-size: 11px; padding: 4px 10px;">Quarterly</button>
                    </div>
                </div>

                <!-- KPI liczby akcji i Buybacks vs SBC -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px;">
                    <div style="border: 1px solid var(--border-color); border-radius: 6px; padding: 10px;">
                        <div style="font-size: 11px; color: var(--text-secondary);">Diluted Shares</div>
                        <div style="font-size: 16px; font-weight: 700; color: var(--text-primary); margin-top: 3px;">${formatSharesCount(sc.latestShares)}</div>
                    </div>
                    <div style="border: 1px solid var(--border-color); border-radius: 6px; padding: 10px;">
                        <div style="font-size: 11px; color: var(--text-secondary);">Zmiana 1Y / 5Y / 10Y</div>
                        <div style="font-size: 13px; margin-top: 5px;">
                            ${fmtShareDelta(sc.change1Y)} · ${fmtShareDelta(sc.change5Y)} · ${fmtShareDelta(sc.change10Y)}
                        </div>
                    </div>
                    <div style="border: 1px solid var(--border-color); border-radius: 6px; padding: 10px;">
                        <div style="font-size: 11px; color: var(--text-secondary);">Buybacks (5Y suma)</div>
                        <div style="font-size: 16px; font-weight: 700; color: var(--green, #3CD859); margin-top: 3px;">${formatUsdCompact(sc.sum5YBuybacks * 1e6)}</div>
                    </div>
                    <div style="border: 1px solid var(--border-color); border-radius: 6px; padding: 10px;">
                        <div style="font-size: 11px; color: var(--text-secondary);">SBC (5Y suma)</div>
                        <div style="font-size: 16px; font-weight: 700; color: var(--red, #FF5252); margin-top: 3px;">${formatUsdCompact(sc.sum5YSbc * 1e6)}</div>
                    </div>
                    <div style="border: 1px solid var(--border-color); border-radius: 6px; padding: 10px;">
                        <div style="font-size: 11px; color: var(--text-secondary);">Net Buyback (5Y − SBC)</div>
                        <div style="font-size: 16px; font-weight: 700; color: ${sc.sum5YBuybacks - sc.sum5YSbc >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)'}; margin-top: 3px;">
                            ${formatUsdCompact((sc.sum5YBuybacks - sc.sum5YSbc) * 1e6)}
                        </div>
                    </div>
                </div>

                <!-- Dwa wykresy obok siebie -->
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px;">
                    <div>
                        <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 6px;">Liczba akcji rozwodnionych (w mln, skorygowana o splity)</div>
                        <div style="height: 230px; width: 100%; position: relative;">
                            <canvas id="ownership-shares-chart"></canvas>
                        </div>
                    </div>
                    <div>
                        <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 6px;">Skup akcji (Buybacks) vs Stock-Based Compensation (rocznie, $M)</div>
                        <div style="height: 230px; width: 100%; position: relative;">
                            <canvas id="ownership-buyback-sbc-chart"></canvas>
                        </div>
                    </div>
                </div>
            </div>

            <!-- ========================================================== -->
            <!-- SEKCJA 2: STRUKTURA AKCJONARIATU (13F) + SHORT INTEREST    -->
            <!-- ========================================================== -->
            <div style="display: flex; flex-direction: column; gap: 12px;">
                <h3 style="margin: 0; font-size: 15px; color: var(--text-primary);">Struktura akcjonariatu (13F) &amp; Short Interest</h3>

                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 10px;">
                    <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                        <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Instytucje (13F)</div>
                        <div style="font-size: 18px; font-weight: 700; color: #448AFF; margin-top: 4px;">
                            ${instPct != null ? instPct.toFixed(2) + '%' : '—'}
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                            ${mh.institutionsCount != null ? `${Number(mh.institutionsCount).toLocaleString('en-US')} instytucji` : '—'}
                        </div>
                    </div>

                    <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                        <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Insiderzy</div>
                        <div style="font-size: 18px; font-weight: 700; color: #00E676; margin-top: 4px;">
                            ${insPct != null ? insPct.toFixed(2) + '%' : '—'}
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                            Pozostali / Retail: ${otherPct != null ? otherPct.toFixed(1) + '%' : '—'}
                        </div>
                    </div>

                    <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                        <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Short % of Float</div>
                        <div style="font-size: 18px; font-weight: 700; color: ${shortPctColor}; margin-top: 4px;">
                            ${si.shortPercentOfFloat != null ? si.shortPercentOfFloat.toFixed(2) + '%' : '—'}
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                            Akcje na krótko: ${formatSharesCount(si.sharesShort)}
                        </div>
                    </div>

                    <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                        <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase;">Days to Cover</div>
                        <div style="font-size: 18px; font-weight: 700; color: ${shortRatioColor}; margin-top: 4px;">
                            ${si.shortRatio != null ? si.shortRatio.toFixed(2) + ' dni' : '—'}
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                            Zmiana MoM: ${si.shortChangeMomPct != null ? `${si.shortChangeMomPct >= 0 ? '+' : ''}${si.shortChangeMomPct.toFixed(1)}%` : '—'}
                        </div>
                    </div>
                </div>

                ${(instPct != null || insPct != null) ? `
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 14px;">
                    <div style="display: flex; height: 10px; border-radius: 5px; overflow: hidden; margin-bottom: 8px;">
                        <div style="width: ${Math.min(100, instPct ?? 0)}%; background: #448AFF;" title="Instytucje"></div>
                        <div style="width: ${Math.min(100, insPct ?? 0)}%; background: #00E676;" title="Insiderzy"></div>
                        <div style="width: ${Math.max(0, otherPct ?? 0)}%; background: rgba(150,150,150,0.35);" title="Pozostali"></div>
                    </div>
                    <div style="display: flex; gap: 16px; font-size: 11px; color: var(--text-secondary); flex-wrap: wrap;">
                        <span><strong style="color: #448AFF;">●</strong> Instytucje: ${instPct != null ? instPct.toFixed(1) + '%' : '—'}</span>
                        <span><strong style="color: #00E676;">●</strong> Insiderzy: ${insPct != null ? insPct.toFixed(1) + '%' : '—'}</span>
                        <span><strong style="color: var(--text-secondary);">●</strong> Pozostali / Float: ${otherPct != null ? otherPct.toFixed(1) + '%' : '—'}</span>
                    </div>
                </div>` : ''}

                <div style="display: flex; gap: 6px; align-items: center;">
                    <button class="toggle-btn own-holders-tab-btn ${ownershipHoldersTab === 'institutions' ? 'active' : ''}" data-htab="institutions" style="font-size: 12px; padding: 5px 12px;">
                        Top Instytucje (13F)
                    </button>
                    <button class="toggle-btn own-holders-tab-btn ${ownershipHoldersTab === 'funds' ? 'active' : ''}" data-htab="funds" style="font-size: 12px; padding: 5px 12px;">
                        Top Fundusze / ETF
                    </button>
                </div>

                <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                    <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                        <thead>
                            <tr>
                                <th style="text-align: right; width: 32px;">#</th>
                                <th style="text-align: left;">Akcjonariusz</th>
                                <th style="text-align: right;">Udział (%)</th>
                                <th style="text-align: right;">Liczba akcji</th>
                                <th style="text-align: right;">Wartość</th>
                                <th style="text-align: right;">Zmiana</th>
                                <th style="text-align: right;">Raport 13F</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${holdersRowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- ========================================================== -->
            <!-- SEKCJA 3: INSIDER TRADING (SEC FORM 4)                     -->
            <!-- ========================================================== -->
            <div style="display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                    <div>
                        <h3 style="margin: 0; font-size: 15px; color: var(--text-primary);">Insider Trading (SEC Form 4)</h3>
                        <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                            Otwarte zakupy (bez 10b5-1): <strong style="color: var(--green, #3CD859);">${formatUsdCompact(openBuysVal)}</strong> ·
                            Otwarte sprzedaże (bez 10b5-1): <strong style="color: var(--red, #FF5252);">${formatUsdCompact(openSellsVal)}</strong>
                        </div>
                    </div>

                    <div style="display: flex; gap: 8px; align-items: center; flex-wrap: wrap;">
                        <input id="own-insider-search" type="text" value="${ownershipInsiderSearch}" placeholder="Szukaj (np. CEO, nazwisko)..."
                            style="padding: 5px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none; width: 185px;">
                        <button class="toggle-btn own-insider-mode-btn ${ownershipInsiderMode === 'open_market' ? 'active' : ''}" data-imode="open_market" style="font-size: 12px; padding: 5px 10px;">
                            Open Market (P / S)
                        </button>
                        <button class="toggle-btn own-insider-mode-btn ${ownershipInsiderMode === 'all' ? 'active' : ''}" data-imode="all" style="font-size: 12px; padding: 5px 10px;">
                            Wszystkie (w tym opcje/SBC)
                        </button>
                        <label style="display: flex; align-items: center; gap: 5px; font-size: 12px; color: var(--text-primary); cursor: pointer;">
                            <input type="checkbox" id="own-hide-10b51" ${ownershipHide10b51 ? 'checked' : ''}>
                            Ukryj 10b5-1
                        </label>
                    </div>
                </div>

                <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                    <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                        <thead>
                            <tr>
                                <th style="text-align: left;">Data</th>
                                <th style="text-align: left;">Insider / Funkcja</th>
                                <th style="text-align: left;">Transakcja</th>
                                <th style="text-align: left;">Tryb / Plan</th>
                                <th style="text-align: right;">Akcje</th>
                                <th style="text-align: right;">Śr. cena</th>
                                <th style="text-align: right;">Wartość</th>
                                <th style="text-align: right;">Po transakcji</th>
                                <th style="text-align: right;">SEC</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${insiderRowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    `;

    // Rysowanie wykresów Share Count + Buybacks vs SBC
    renderOwnershipCharts(sc);

    // Event listenery
    document.getElementById('own-refresh-btn')?.addEventListener('click', () => {
        loadAndRenderOwnershipTab(true);
    });

    container.querySelectorAll('.own-share-period-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            ownershipSharePeriod = (e.currentTarget as HTMLElement).dataset.period as 'annual' | 'quarterly';
            renderOwnershipTab();
        });
    });

    container.querySelectorAll('.own-holders-tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            ownershipHoldersTab = (e.currentTarget as HTMLElement).dataset.htab as 'institutions' | 'funds';
            renderOwnershipTab();
        });
    });

    container.querySelectorAll('.own-insider-mode-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            ownershipInsiderMode = (e.currentTarget as HTMLElement).dataset.imode as 'open_market' | 'all';
            renderOwnershipTab();
        });
    });

    document.getElementById('own-hide-10b51')?.addEventListener('change', (e) => {
        ownershipHide10b51 = (e.currentTarget as HTMLInputElement).checked;
        renderOwnershipTab();
    });

    const searchInput = document.getElementById('own-insider-search') as HTMLInputElement | null;
    searchInput?.addEventListener('input', (e) => {
        ownershipInsiderSearch = (e.currentTarget as HTMLInputElement).value;
        renderOwnershipTab();
        const fresh = document.getElementById('own-insider-search') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });
}


// ==========================================
// --- COMPANY DOCUMENT SEARCH (SEC) ---
// ==========================================

type FilingCategory = 'ALL' | '10-K' | '10-Q' | '8-K' | 'PROXY' | 'INSIDER' | 'OTHER';

let currentFilingsData: any = null;
let filingsLoadedTicker: string | null = null;
let filingsLoading = false;

let filingsCategory: FilingCategory = 'ALL';
let filingsYearFilter = 'ALL';
let filingsSearchQuery = '';
let filingsDisplayLimit = 100;

async function loadAndRenderFilingsTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderFilingsTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && filingsLoadedTicker === tk && currentFilingsData) {
        renderFilingsTab();
        return;
    }

    filingsLoading = true;
    filingsDisplayLimit = 100;
    renderFilingsTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getSecFilings ? await api.getSecFilings(tk) : null;
        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentFilingsData = res;
            filingsLoadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania SEC Documents:', err);
        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentFilingsData = null;
        }
    } finally {
        filingsLoading = false;
        if (currentMainTab === 'filings') {
            renderFilingsTab();
        }
    }
}

function classifySecForm(form: string): Exclude<FilingCategory, 'ALL'> {
    const f = (form || '').toUpperCase().trim();
    if (/^(10-K|20-F|40-F)/.test(f)) return '10-K';
    if (/^(10-Q|6-K)/.test(f)) return '10-Q';
    if (/^8-K/.test(f)) return '8-K';
    if (/^(DEF 14A|DEFA14A|PRE 14A|DEF 14C)/.test(f)) return 'PROXY';
    if (/^(3|4|5)(\/A)?$/.test(f)) return 'INSIDER';
    return 'OTHER';
}

function getFormBadgeHtml(form: string): string {
    const cat = classifySecForm(form);
    const styles: Record<Exclude<FilingCategory, 'ALL'>, { bg: string; fg: string }> = {
        '10-K':    { bg: 'rgba(41, 98, 255, 0.20)',  fg: '#448AFF' },
        '10-Q':    { bg: 'rgba(0, 176, 255, 0.18)',  fg: '#00B0FF' },
        '8-K':     { bg: 'rgba(255, 179, 0, 0.20)',  fg: '#FFB300' },
        'PROXY':   { bg: 'rgba(179, 136, 255, 0.20)', fg: '#B388FF' },
        'INSIDER': { bg: 'rgba(60, 216, 89, 0.18)',  fg: '#3CD859' },
        'OTHER':   { bg: 'rgba(150, 150, 150, 0.16)', fg: 'var(--text-secondary)' }
    };
    const st = styles[cat];
    return `<span style="background: ${st.bg}; color: ${st.fg}; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; white-space: nowrap;">${form}</span>`;
}

function formatFileSize(bytes: number | null): string {
    if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return '—';
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function renderFilingsTab() {
    const container = document.getElementById('filings-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby przeszukać jej raporty SEC EDGAR.
            </div>`;
        return;
    }

    if (filingsLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Pobieranie listy dokumentów SEC EDGAR dla <strong>${currentLoadedTicker}</strong>...
            </div>`;
        return;
    }

    const d = currentFilingsData;
    const allFilings: any[] = Array.isArray(d?.filings) ? d.filings : [];

    // Zliczanie kategorii do plakietek na przyciskach
    const counts: Record<FilingCategory, number> = {
        ALL: allFilings.length,
        '10-K': 0,
        '10-Q': 0,
        '8-K': 0,
        PROXY: 0,
        INSIDER: 0,
        OTHER: 0
    };
    const yearsSet = new Set<string>();

    for (const f of allFilings) {
        counts[classifySecForm(f.form)]++;
        if (f.filingDate && f.filingDate.length >= 4) {
            yearsSet.add(f.filingDate.slice(0, 4));
        }
    }

    const availableYears = Array.from(yearsSet).sort((a, b) => b.localeCompare(a));

    // Filtrowanie
    const q = filingsSearchQuery.trim().toLowerCase();
    const filtered = allFilings.filter(f => {
        if (filingsCategory !== 'ALL' && classifySecForm(f.form) !== filingsCategory) return false;
        if (filingsYearFilter !== 'ALL' && !(f.filingDate || '').startsWith(filingsYearFilter)) return false;
        if (q) {
            const haystack = `${f.form} ${f.filingDate} ${f.reportDate} ${f.description} ${(f.items || []).join(' ')} ${f.accessionNumber}`.toLowerCase();
            if (!haystack.includes(q)) return false;
        }
        return true;
    });

    const visibleRows = filtered.slice(0, filingsDisplayLimit);

    const filterDefs: { id: FilingCategory; label: string }[] = [
        { id: 'ALL',     label: `Wszystkie (${counts.ALL})` },
        { id: '10-K',    label: `10-K (${counts['10-K']})` },
        { id: '10-Q',    label: `10-Q (${counts['10-Q']})` },
        { id: '8-K',     label: `8-K (${counts['8-K']})` },
        { id: 'PROXY',   label: `DEF 14A (${counts.PROXY})` },
        { id: 'INSIDER', label: `Form 4 (${counts.INSIDER})` },
        { id: 'OTHER',   label: `Inne (${counts.OTHER})` }
    ];

    const filterPillsHtml = filterDefs.map(fd => `
        <button class="toggle-btn sec-doc-cat-btn ${filingsCategory === fd.id ? 'active' : ''}" data-cat="${fd.id}" style="font-size: 12px; padding: 5px 10px;">
            ${fd.label}
        </button>
    `).join('');

    const yearOptionsHtml = [
        `<option value="ALL" ${filingsYearFilter === 'ALL' ? 'selected' : ''}>Wszystkie lata</option>`,
        ...availableYears.map(y => `<option value="${y}" ${filingsYearFilter === y ? 'selected' : ''}>${y}</option>`)
    ].join('');

    let tbodyHtml = '';
    if (d?.error) {
        tbodyHtml = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 36px; color: var(--red, #FF5252);">
                    ${d.error}
                </td>
            </tr>`;
    } else if (visibleRows.length === 0) {
        tbodyHtml = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 42px; color: var(--text-secondary);">
                    ${allFilings.length === 0
                        ? 'Brak zgłoszeń w SEC EDGAR dla tej spółki (spółki spoza USA nie raportują do SEC).'
                        : 'Brak dokumentów pasujących do wybranych filtrów.'}
                </td>
            </tr>`;
    } else {
        tbodyHtml = visibleRows.map(f => {
            const itemsText = Array.isArray(f.items) && f.items.length > 0
                ? f.items.join(' · ')
                : (f.description || '—');

            return `
                <tr class="row-normal sec-doc-row" data-direct-url="${f.directUrl}" style="cursor: pointer;" title="Kliknij, aby otworzyć raport ${f.form} bezpośrednio">
                    <td style="text-align: left; white-space: nowrap; color: var(--text-primary); font-weight: 500;">
                        ${f.filingDate || '—'}
                    </td>
                    <td style="text-align: left; white-space: nowrap; color: var(--text-secondary);">
                        ${f.reportDate || '—'}
                    </td>
                    <td style="text-align: left; white-space: nowrap;">
                        ${getFormBadgeHtml(f.form)}
                    </td>
                    <td style="text-align: left; color: var(--text-primary); max-width: 420px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;" title="${itemsText.replace(/"/g, '&quot;')}">
                        ${itemsText}
                    </td>
                    <td style="text-align: right; white-space: nowrap; color: var(--text-secondary); font-size: 12px;">
                        ${formatFileSize(f.size)}
                    </td>
                    <td style="text-align: right; white-space: nowrap;">
                        <a href="${f.indexUrl}" target="_blank" class="sec-doc-index-link" style="color: var(--text-secondary); text-decoration: none; font-size: 12px; padding: 4px 6px;" title="Otwórz indeks raportu i wszystkie załączniki (Exhibits)">
                            <i class="fa-solid fa-paperclip"></i>
                        </a>
                    </td>
                </tr>`;
        }).join('');
    }

    const loadMoreHtml = filtered.length > filingsDisplayLimit
        ? `<div style="text-align: center; padding: 12px;">
               <button id="sec-doc-load-more" class="toggle-btn" style="font-size: 12px; padding: 6px 16px;">
                   Pokaż więcej (wyświetlono ${visibleRows.length} z ${filtered.length})
               </button>
           </div>`
        : '';

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                        Company Document Search · <span style="color: var(--text-secondary); font-weight: 500;">${d?.companyName || currentLoadedTicker}</span>
                    </h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        ${d?.cik ? `CIK ${d.cik}` : 'Brak CIK w SEC'}${d?.sicDescription ? ` · ${d.sicDescription}` : ''} · Kliknij wiersz, aby otworzyć raport bezpośrednio
                    </div>
                </div>
                <button id="sec-doc-refresh-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 6px;"></i>Odśwież
                </button>
            </div>

            <!-- Pasek filtrów -->
            <div style="display: flex; flex-direction: column; gap: 10px; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 12px;">
                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                    ${filterPillsHtml}
                </div>

                <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
                    <input id="sec-doc-search" type="text" value="${filingsSearchQuery}" placeholder="Szukaj (np. 10-K, 8-K, Earnings, S-8, 2025)..."
                        style="flex: 1; min-width: 220px; padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none;">
                    <select id="sec-doc-year" style="padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none;">
                        ${yearOptionsHtml}
                    </select>
                    <span style="font-size: 12px; color: var(--text-secondary);">
                        Znaleziono: <strong style="color: var(--text-primary);">${filtered.length}</strong>
                    </span>
                </div>
            </div>

            <!-- Tabela dokumentów -->
            <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                    <thead>
                        <tr>
                            <th style="text-align: left; width: 110px;">Data złożenia</th>
                            <th style="text-align: left; width: 110px;">Okres</th>
                            <th style="text-align: left; width: 100px;">Formularz</th>
                            <th style="text-align: left;">Opis / Zakres (8-K)</th>
                            <th style="text-align: right; width: 85px;">Rozmiar</th>
                            <th style="text-align: right; width: 55px;" title="Indeks załączników">Index</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
                ${loadMoreHtml}
            </div>
        </div>
    `;

    // Kliknięcie wiersza -> otwarcie dokumentu SEC w oknie aplikacji z wyszukiwarką
    container.querySelectorAll('.sec-doc-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            const url = el.dataset.directUrl;
            const formTxt = el.querySelector('td:nth-child(3)')?.textContent?.trim() || 'SEC Filing';
            if (url) openInAppDoc(url, `${currentLoadedTicker || ''} · ${formTxt}`);
        });
    });

    // Kliknięcie w ikonę załączników (Index) -> również w oknie aplikacji
    container.querySelectorAll('.sec-doc-index-link').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const href = (e.currentTarget as HTMLAnchorElement).getAttribute('href');
            if (href) openInAppDoc(href, `${currentLoadedTicker || ''} · SEC Index`);
        });
    });


    // Filtry i kontrolki
    container.querySelectorAll('.sec-doc-cat-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            filingsCategory = (e.currentTarget as HTMLElement).dataset.cat as FilingCategory;
            filingsDisplayLimit = 100;
            renderFilingsTab();
        });
    });

    document.getElementById('sec-doc-year')?.addEventListener('change', (e) => {
        filingsYearFilter = (e.currentTarget as HTMLSelectElement).value;
        filingsDisplayLimit = 100;
        renderFilingsTab();
    });

    document.getElementById('sec-doc-refresh-btn')?.addEventListener('click', () => {
        loadAndRenderFilingsTab(true);
    });

    document.getElementById('sec-doc-load-more')?.addEventListener('click', () => {
        filingsDisplayLimit += 100;
        renderFilingsTab();
    });

    const searchInput = document.getElementById('sec-doc-search') as HTMLInputElement | null;
    searchInput?.addEventListener('input', (e) => {
        filingsSearchQuery = (e.currentTarget as HTMLInputElement).value;
        filingsDisplayLimit = 100;
        renderFilingsTab();
        const fresh = document.getElementById('sec-doc-search') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });
}


// ==========================================
// --- MODUŁ SUPPLY CHAIN ANALYSIS (SPLC) ---
// ==========================================

// ==========================================
// --- MODUŁ SUPPLY CHAIN ANALYSIS (SPLC) ---
// ==========================================

type SplcRole = 'supplier' | 'customer' | 'partner';

interface SplcManualEntry {
    id: string;
    role: SplcRole;
    name: string;
    ticker: string | null;
    exposurePct: number | null;
    exposureNote: string;
    criticality: 'high' | 'medium' | 'low';
}

interface SplcManualStore {
    [ticker: string]: {
        entries: SplcManualEntry[];
        hiddenKeys: string[];
    };
}

interface SplcUiLlmConfig {
    provider: 'macroplane' | 'none' | 'local_llama';
    autoFallback: boolean;
    fallbackEngine: 'none' | 'local_llama';
}

const SPLC_MANUAL_STORAGE_KEY = 'mySupplyChainManualData';
const SPLC_LLM_CONFIG_KEY = 'mySupplyChainLlmConfig';

let currentSupplyChainData: any = null;
let supplyChainLoadedTicker: string | null = null;
let supplyChainLoading = false;
let supplyChainTrail: string[] = [];
let splcManualQuotesCache: Record<string, any> = {};

let splcShowAddModal = false;
let splcAddDefaultRole: SplcRole = 'supplier';
let splcShowSettingsModal = false;

let splcLlamaStatus = {
    downloaded: false,
    ramLoaded: false,
    downloading: false,
    progressPct: 0,
    message: ''
};
let splcProgressListenerBound = false;

function bindSplcLlamaProgressOnce() {
    if (splcProgressListenerBound) return;
    const api = (window as any).electronAPI;
    if (!api?.onLocalLlamaProgress) return;
    splcProgressListenerBound = true;

    api.onLocalLlamaProgress((st: any) => {
        splcLlamaStatus = {
            downloaded: Boolean(st?.downloaded),
            ramLoaded: Boolean(st?.ramLoaded),
            downloading: st?.stage === 'downloading',
            progressPct: Number(st?.progressPct || 0),
            message: String(st?.message || '')
        };

        const liveBanner = document.getElementById('splc-llama-live-status');
        if (liveBanner) liveBanner.textContent = splcLlamaStatus.message;

        const progBar = document.getElementById('splc-llama-prog-bar') as HTMLElement | null;
        if (progBar) progBar.style.width = `${splcLlamaStatus.progressPct}%`;

        if (st?.stage === 'ready' || st?.stage === 'unloaded' || st?.stage === 'error') {
            if (currentMainTab === 'supplychain' && !supplyChainLoading) {
                renderSupplyChainTab();
            }
        }
    });
}

async function refreshLocalLlamaStatus() {
    bindSplcLlamaProgressOnce();
    const api = (window as any).electronAPI;
    if (!api?.getLocalLlamaStatus) return;
    try {
        const st = await api.getLocalLlamaStatus();
        if (st) {
            splcLlamaStatus.downloaded = Boolean(st.downloaded);
            splcLlamaStatus.ramLoaded = Boolean(st.ramLoaded);
            splcLlamaStatus.downloading = Boolean(st.downloading);
            splcLlamaStatus.progressPct = Number(st.progressPct || 0);
        }
    } catch {}
}

function escapeSplcHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function loadSplcManualStore(): SplcManualStore {
    try {
        const raw = localStorage.getItem(SPLC_MANUAL_STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

function saveSplcManualStore(store: SplcManualStore) {
    localStorage.setItem(SPLC_MANUAL_STORAGE_KEY, JSON.stringify(store));
}

function getManualBucket(ticker: string) {
    const store = loadSplcManualStore();
    const tk = ticker.toUpperCase();
    return store[tk] || { entries: [], hiddenKeys: [] };
}

function loadSplcLlmConfig(): SplcUiLlmConfig {
    try {
        const raw = localStorage.getItem(SPLC_LLM_CONFIG_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            const validProviders = ['macroplane', 'none', 'local_llama'];
            const provider = validProviders.includes(parsed?.provider) ? parsed.provider : 'macroplane';
            return {
                provider,
                autoFallback: Boolean(parsed?.autoFallback ?? false),
                fallbackEngine: parsed?.fallbackEngine === 'local_llama' ? 'local_llama' : 'none'
            };
        }
    } catch {}
    return {
        provider: 'macroplane',
        autoFallback: false,
        fallbackEngine: 'none'
    };
}

function saveSplcLlmConfig(cfg: SplcUiLlmConfig) {
    localStorage.setItem(SPLC_LLM_CONFIG_KEY, JSON.stringify(cfg));
}

function makeSplcNodeKey(role: SplcRole, name: string, ticker: string | null): string {
    return `${role}::${(ticker || name).toLowerCase().trim()}`;
}

async function hydrateManualQuotes(ticker: string) {
    const bucket = getManualBucket(ticker);
    const missing = bucket.entries
        .map(e => e.ticker)
        .filter((t): t is string => Boolean(t && !splcManualQuotesCache[t.toUpperCase()]));

    if (missing.length === 0) return;

    try {
        const api = (window as any).electronAPI;
        if (api?.getSupplyChainQuotes) {
            const quotes = await api.getSupplyChainQuotes(missing);
            splcManualQuotesCache = { ...splcManualQuotesCache, ...(quotes || {}) };
        }
    } catch (err) {
        console.warn('Błąd pobierania notowań dla ręcznych wpisów SPLC:', err);
    }
}

async function loadAndRenderSupplyChainTab(forceRefresh = false, overrideConfig?: SplcUiLlmConfig) {
    await refreshLocalLlamaStatus();

    if (!currentLoadedTicker) {
        renderSupplyChainTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (supplyChainTrail.length === 0 || supplyChainTrail[supplyChainTrail.length - 1] !== tk) {
        if (!supplyChainTrail.includes(tk)) {
            supplyChainTrail = [...supplyChainTrail.slice(-5), tk];
        }
    }

    if (!forceRefresh && !overrideConfig && supplyChainLoadedTicker === tk && currentSupplyChainData) {
        await hydrateManualQuotes(tk);
        renderSupplyChainTab();
        return;
    }

    supplyChainLoading = true;
    renderSupplyChainTab();

    try {
        const api = (window as any).electronAPI;
        const llmConfig = overrideConfig || loadSplcLlmConfig();

        const [res] = await Promise.all([
            api?.getSupplyChain
                ? api.getSupplyChain({ ticker: tk, llmConfig, forceRefresh })
                : Promise.resolve(null),
            hydrateManualQuotes(tk)
        ]);

        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentSupplyChainData = res;
            supplyChainLoadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania Supply Chain:', err);
    } finally {
        supplyChainLoading = false;
        await refreshLocalLlamaStatus();
        if (currentMainTab === 'supplychain') {
            renderSupplyChainTab();
        }
    }
}

function getCentralCompanySecFinancials() {
    if (!rawSecData) return null;
    const aCols = getAnnualColumns();
    const inc = processSecData(METRICS_MAP.income, aCols, false);
    const cf = processSecData(METRICS_MAP.cashflow, aCols, false);

    const revRow = inc.find(r => r.label === 'Revenue');
    const cogsRow = inc.find(r => r.label === 'Cost of Goods Sold');
    const gpRow = inc.find(r => r.label === 'Gross Profit');
    const capexRow = cf.find(r => r.label === 'Capital Expenditure');

    const latestCol = aCols.find(c => revRow?.values?.[c] != null);
    if (!latestCol) return null;

    const revenue = revRow?.values?.[latestCol] ?? null;
    const cogs = cogsRow?.values?.[latestCol] ?? null;
    const gp = gpRow?.values?.[latestCol] ?? null;
    const capex = capexRow?.values?.[latestCol] ?? null;
    const grossMargin = revenue && gp != null ? (gp / revenue) * 100 : null;

    return { year: latestCol, revenue, cogs, grossMargin, capex: capex != null ? Math.abs(capex) : null };
}

function drillDownSupplyChain(targetTicker: string) {
    if (!targetTicker) return;
    const tk = targetTicker.toUpperCase();
    const idx = supplyChainTrail.indexOf(tk);
    if (idx !== -1) {
        supplyChainTrail = supplyChainTrail.slice(0, idx + 1);
    } else {
        supplyChainTrail = [...supplyChainTrail.slice(-5), tk];
    }
    loadSecData(tk);
}

(window as any).drillDownSupplyChain = drillDownSupplyChain;

function renderSplcNodeCard(node: any, role: SplcRole, centralTicker: string) {
    const isManual = node.sourceType === 'MANUAL';
    const nodeKey = makeSplcNodeKey(role, node.name, node.ticker);

    const chg = node.changePercent;
    const chgColor = chg == null ? 'var(--text-secondary)' : chg >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';
    const chgStr = chg != null ? `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%` : '';

    const critColor =
        node.criticality === 'high' ? '#FF5252' : node.criticality === 'low' ? 'var(--text-secondary)' : '#FFB300';

    const srcBadge =
        node.sourceType === 'MACROPLANE'
            ? `<span style="background: rgba(0,230,118,0.16); color: #00E676; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700;">MACROPLANE</span>`
            : node.sourceType === 'MANUAL'
            ? `<span style="background: rgba(179,136,255,0.2); color: #B388FF; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700;">MANUAL</span>`
            : node.sourceType === 'REVERSE-10K'
            ? `<span style="background: rgba(0,176,255,0.18); color: #00B0FF; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700;">REV 10-K</span>`
            : node.sourceType === 'WEB'
            ? `<span style="background: rgba(60,216,89,0.18); color: #3CD859; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700;">WEB</span>`
            : `<span style="background: rgba(41,98,255,0.18); color: #448AFF; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700;">10-K</span>`;

    const exposureBadge =
        node.exposurePct != null
            ? `<span style="background: rgba(255,179,0,0.18); color: #FFB300; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">${node.exposurePct.toFixed(1)}%</span>`
            : '';

    const tickerChip = node.ticker
        ? `<button onclick="window.drillDownSupplyChain('${escapeSplcHtml(node.ticker)}')" title="Przejdź do analizy ${escapeSplcHtml(node.ticker)}"
              style="background: var(--search-bg); border: 1px solid var(--border-color); color: #448AFF; font-weight: 700; font-size: 12px; padding: 2px 7px; border-radius: 4px; cursor: pointer;">
              ${escapeSplcHtml(node.ticker)} <i class="fa-solid fa-arrow-right" style="font-size: 9px; margin-left: 2px;"></i>
           </button>`
        : `<span style="font-size: 10px; color: var(--text-secondary); border: 1px dashed var(--border-color); padding: 2px 6px; border-radius: 4px;">PRIVATE</span>`;

    const removeBtn = isManual
        ? `<button class="splc-del-manual-btn" data-id="${escapeSplcHtml(node.id)}" title="Usuń ręczny wpis"
              style="background: none; border: none; color: var(--text-secondary); cursor: pointer; padding: 2px 4px; font-size: 11px;">
              <i class="fa-solid fa-trash"></i>
           </button>`
        : `<button class="splc-hide-ai-btn" data-node-key="${escapeSplcHtml(nodeKey)}" title="Ukryj tę relację dla ${escapeSplcHtml(centralTicker)}"
              style="background: none; border: none; color: var(--text-secondary); cursor: pointer; padding: 2px 4px; font-size: 11px; opacity: 0.65;">
              <i class="fa-solid fa-eye-slash"></i>
           </button>`;

    return `
        <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-left: 3px solid ${critColor}; border-radius: 7px; padding: 11px 12px; display: flex; flex-direction: column; gap: 7px;">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 8px;">
                <div style="display: flex; align-items: center; gap: 7px; flex-wrap: wrap;">
                    ${tickerChip}
                    <span style="font-weight: 600; font-size: 13px; color: var(--text-primary);">${escapeSplcHtml(node.name)}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
                    ${exposureBadge}
                    ${srcBadge}
                    ${removeBtn}
                </div>
            </div>

            ${node.price != null ? `
            <div style="display: flex; gap: 10px; font-size: 11px; color: var(--text-secondary); flex-wrap: wrap;">
                <span><strong style="color: var(--text-primary);">${node.price.toFixed(2)} ${escapeSplcHtml(node.currency || 'USD')}</strong> <span style="color: ${chgColor}; font-weight: 600;">${chgStr}</span></span>
                <span>MCap: <strong style="color: var(--text-primary);">${formatLargeNumber(node.marketCap)}</strong></span>
                ${node.pe != null ? `<span>P/E: <strong style="color: var(--text-primary);">${node.pe.toFixed(1)}</strong></span>` : ''}
            </div>` : ''}

            ${node.exposureNote ? `<div style="font-size: 12px; color: var(--text-primary); line-height: 1.35;">${escapeSplcHtml(node.exposureNote)}</div>` : ''}

            ${node.evidence && node.sourceType !== 'MACROPLANE' ? `
            <div style="font-size: 11px; color: var(--text-secondary); background: rgba(150,150,150,0.06); padding: 6px 8px; border-radius: 4px; line-height: 1.35; display: flex; justify-content: space-between; gap: 8px; align-items: flex-start;">
                <span style="font-style: italic;">„${escapeSplcHtml(node.evidence)}”</span>
                ${node.filingUrl ? `<a href="${escapeSplcHtml(node.filingUrl)}" target="_blank" style="color: #448AFF; flex-shrink: 0;" title="Otwórz źródło"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>` : ''}
            </div>` : ''}
        </div>
    `;
}

function renderSupplyChainTab() {
    const container = document.getElementById('supplychain-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby uruchomić analizę łańcucha dostaw (SPLC).
            </div>`;
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    const llmConfig = loadSplcLlmConfig();

    const providerLabelMap: Record<SplcUiLlmConfig['provider'], string> = {
        macroplane: 'Macroplane.com',
        none: 'Surowe dane TS',
        local_llama: 'Llama-3.2-3B (Local)'
    };

    if (supplyChainLoading) {
        const loadingSubtext =
            llmConfig.provider === 'macroplane'
                ? 'Pobieranie dostawców, klientów i partnerów z Macroplane.com...'
                : (splcLlamaStatus.message || 'Pobieranie i skanowanie raportów SEC 10-K / Reverse 10-K / Web...');

        container.innerHTML = `
            <div style="text-align: center; padding: 64px 20px; color: var(--text-secondary); max-width: 520px; margin: 0 auto;">
                <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 22px; margin-bottom: 12px; display: block; color: var(--accent-color, #2962FF);"></i>
                <div style="font-size: 14px; color: var(--text-primary); font-weight: 600; margin-bottom: 6px;">
                    Analiza łańcucha dostaw dla ${escapeSplcHtml(tk)} (${providerLabelMap[llmConfig.provider]})
                </div>
                <div id="splc-llama-live-status" style="font-size: 12px; color: var(--text-secondary); margin-bottom: 10px;">
                    ${escapeSplcHtml(loadingSubtext)}
                </div>
                ${splcLlamaStatus.downloading ? `
                <div style="width: 100%; height: 7px; background: var(--bg-secondary); border-radius: 4px; overflow: hidden; border: 1px solid var(--border-color);">
                    <div id="splc-llama-prog-bar" style="width: ${splcLlamaStatus.progressPct}%; height: 100%; background: #3CD859; transition: width 0.2s;"></div>
                </div>` : ''}
            </div>`;
        return;
    }

    const d = currentSupplyChainData || {
        ticker: tk,
        companyName: currentQuoteInfo?.name || tk,
        secAvailable: false,
        filing: null,
        reverseHitsCount: 0,
        llmProviderUsed: llmConfig.provider,
        llmError: null,
        summary: '',
        unnamedConcentrations: [],
        suppliers: [],
        customers: [],
        partners: [],
        peers: []
    };

    const manualBucket = getManualBucket(tk);
    const hiddenSet = new Set(manualBucket.hiddenKeys || []);

    const mapManual = (role: SplcRole) =>
        (manualBucket.entries || [])
            .filter(e => e.role === role)
            .map(e => {
                const q = e.ticker ? splcManualQuotesCache[e.ticker.toUpperCase()] : null;
                return {
                    ...e,
                    evidence: '',
                    sourceType: 'MANUAL',
                    filingUrl: null,
                    price: q?.price ?? null,
                    changePercent: q?.changePercent ?? null,
                    marketCap: q?.marketCap ?? null,
                    pe: q?.pe ?? null,
                    currency: q?.currency ?? 'USD'
                };
            });

    const mergeRole = (list: any[], role: SplcRole) => {
        const manualNodes = mapManual(role);
        const manualKeys = new Set(manualNodes.map(n => makeSplcNodeKey(role, n.name, n.ticker)));
        const filtered = (list || []).filter(n => {
            const key = makeSplcNodeKey(role, n.name, n.ticker);
            return !hiddenSet.has(key) && !manualKeys.has(key);
        });
        return [...manualNodes, ...filtered];
    };

    const suppliers = mergeRole(d.suppliers, 'supplier');
    const customers = mergeRole(d.customers, 'customer');
    const partners = mergeRole(d.partners, 'partner');
    const totalFound = suppliers.length + customers.length + partners.length;
    const secFin = getCentralCompanySecFinancials();

    const trailHtml = supplyChainTrail.length > 1
        ? `<div style="display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-secondary); flex-wrap: wrap;">
               <span style="opacity: 0.7;">Ścieżka:</span>
               ${supplyChainTrail.map((item, i) => `
                   ${i > 0 ? '<i class="fa-solid fa-chevron-right" style="font-size: 9px; opacity: 0.5;"></i>' : ''}
                   <button onclick="window.drillDownSupplyChain('${escapeSplcHtml(item)}')"
                       style="background: ${item === tk ? 'var(--accent-color)' : 'var(--bg-secondary)'}; color: ${item === tk ? '#fff' : 'var(--text-primary)'}; border: 1px solid var(--border-color); border-radius: 4px; padding: 2px 8px; font-size: 11px; font-weight: 600; cursor: pointer;">
                       ${escapeSplcHtml(item)}
                   </button>
               `).join('')}
           </div>`
        : '';

    const concHtml = Array.isArray(d.unnamedConcentrations) && d.unnamedConcentrations.length > 0
        ? `<div style="background: rgba(255,179,0,0.09); border: 1px solid rgba(255,179,0,0.35); border-radius: 8px; padding: 10px 14px; display: flex; flex-direction: column; gap: 6px;">
               <div style="font-size: 12px; font-weight: 700; color: #FFB300;">
                   <i class="fa-solid fa-triangle-exclamation" style="margin-right: 6px;"></i>
                   Ujawniona koncentracja przychodów / dostawców (anonimowa w 10-K)
               </div>
               <div style="display: flex; gap: 10px; flex-wrap: wrap;">
                   ${d.unnamedConcentrations.map((u: any) => `
                       <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 6px; padding: 5px 9px; font-size: 12px;">
                           <strong style="color: var(--text-primary);">${escapeSplcHtml(u.label)}</strong>
                           ${u.pct != null ? ` · <strong style="color: #FFB300;">${u.pct}%</strong>` : ''}
                           ${u.note ? `<span style="color: var(--text-secondary); margin-left: 4px;">(${escapeSplcHtml(u.note)})</span>` : ''}
                       </div>
                   `).join('')}
               </div>
           </div>`
        : '';

    const peersChipsHtml = (d.peers || []).length > 0
        ? (d.peers || []).map((p: any) => {
            const c = p.changePercent;
            const cColor = c == null ? 'var(--text-secondary)' : c >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';
            return `
                <button onclick="window.drillDownSupplyChain('${escapeSplcHtml(p.ticker)}')"
                     style="display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 5px; cursor: pointer; background: var(--search-bg); border: 1px solid var(--border-color); font-size: 11px;">
                    <strong style="color: #448AFF;">${escapeSplcHtml(p.ticker)}</strong>
                    <span style="color: ${cColor}; font-weight: 600;">${c != null ? (c >= 0 ? '+' : '') + c.toFixed(1) + '%' : '—'}</span>
                    ${p.pe != null ? `<span style="color: var(--text-secondary);">P/E ${p.pe.toFixed(1)}</span>` : ''}
                </button>`;
        }).join('')
        : '<span style="font-size: 11px; color: var(--text-secondary);">Brak danych</span>';

    const emptyMacroplaneBanner = llmConfig.provider === 'macroplane' && totalFound === 0
        ? `<div style="background: rgba(68,138,255,0.10); border: 1px solid rgba(68,138,255,0.35); border-radius: 8px; padding: 12px 14px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
               <div style="font-size: 12px; color: var(--text-primary);">
                   Brak danych dla <strong>${escapeSplcHtml(tk)}</strong> na Macroplane.com. Możesz jednorazowo uruchomić fallback (SEC 10-K + Web).
               </div>
               <div style="display: flex; gap: 8px;">
                   <button id="splc-run-fb-ts" class="toggle-btn" style="font-size: 12px; padding: 5px 10px;">Uruchom fallback (TS)</button>
                   <button id="splc-run-fb-llama" class="toggle-btn" style="font-size: 12px; padding: 5px 10px;">Uruchom fallback (Llama)</button>
               </div>
           </div>`
        : '';

    const addModalHtml = splcShowAddModal ? `
        <div id="splc-add-modal-bg" style="position: fixed; inset: 0; background: rgba(0,0,0,0.55); z-index: 9999; display: flex; align-items: center; justify-content: center;">
            <div style="background: var(--bg-color, #131722); border: 1px solid var(--border-color); border-radius: 10px; padding: 18px; width: 420px; max-width: 92vw; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h3 style="margin: 0; font-size: 15px;">Dodaj relację do ${escapeSplcHtml(tk)} (localStorage)</h3>
                    <button id="splc-close-add" style="background: none; border: none; color: var(--text-secondary); cursor: pointer; font-size: 16px;">✕</button>
                </div>

                <div style="display: flex; gap: 8px;">
                    <select id="splc-add-role" style="flex: 1; padding: 7px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary);">
                        <option value="supplier" ${splcAddDefaultRole === 'supplier' ? 'selected' : ''}>Dostawca (Supplier)</option>
                        <option value="customer" ${splcAddDefaultRole === 'customer' ? 'selected' : ''}>Klient (Customer)</option>
                        <option value="partner" ${splcAddDefaultRole === 'partner' ? 'selected' : ''}>Partner (Partner)</option>
                    </select>
                    <select id="splc-add-crit" style="width: 130px; padding: 7px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary);">
                        <option value="high">Krytyczny (High)</option>
                        <option value="medium" selected>Średni (Med)</option>
                        <option value="low">Niski (Low)</option>
                    </select>
                </div>

                <input id="splc-add-name" type="text" placeholder="Nazwa firmy (np. Foxconn / TSMC) *"
                    style="padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary);">

                <div style="display: flex; gap: 8px;">
                    <input id="splc-add-ticker" type="text" placeholder="Ticker (opcjonalnie, np. TSM)"
                        style="flex: 1; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary);">
                    <input id="splc-add-pct" type="number" step="0.1" placeholder="Ekspozycja %"
                        style="width: 120px; padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary);">
                </div>

                <textarea id="splc-add-note" rows="2" placeholder="Notatka / rola w łańcuchu"
                    style="padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); resize: vertical;"></textarea>

                <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px;">
                    <button id="splc-cancel-add" class="toggle-btn" style="padding: 7px 14px;">Anuluj</button>
                    <button id="splc-save-add" style="background: var(--accent-color); color: #fff; border: none; border-radius: 6px; padding: 7px 16px; font-weight: 600; cursor: pointer;">Zapisz</button>
                </div>
            </div>
        </div>` : '';

    const settingsModalHtml = splcShowSettingsModal ? `
        <div id="splc-cfg-modal-bg" style="position: fixed; inset: 0; background: rgba(0,0,0,0.55); z-index: 9999; display: flex; align-items: center; justify-content: center;">
            <div style="background: var(--bg-color, #131722); border: 1px solid var(--border-color); border-radius: 10px; padding: 18px; width: 470px; max-width: 92vw; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h3 style="margin: 0; font-size: 15px;">Źródło danych Supply Chain</h3>
                    <button id="splc-close-cfg" style="background: none; border: none; color: var(--text-secondary); cursor: pointer; font-size: 16px;">✕</button>
                </div>

                <label style="font-size: 12px; color: var(--text-secondary);">Wybierz tryb pobierania danych:</label>
                <select id="splc-cfg-provider" style="padding: 8px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary);">
                    <option value="macroplane" ${llmConfig.provider === 'macroplane' ? 'selected' : ''}>Macroplane.com (bez metod fallbackowych)</option>
                    <option value="none" ${llmConfig.provider === 'none' ? 'selected' : ''}>Surowe dane z TS (Fallback: SEC 10-K + Web)</option>
                    <option value="local_llama" ${llmConfig.provider === 'local_llama' ? 'selected' : ''}>Lokalna Llama-3.2-3B z surowymi danymi (Fallback)</option>
                </select>

                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px; font-size: 12px; display: flex; flex-direction: column; gap: 8px;">
                    <label style="display: flex; align-items: center; gap: 8px; cursor: pointer; color: var(--text-primary);">
                        <input type="checkbox" id="splc-cfg-autofb" ${llmConfig.autoFallback ? 'checked' : ''}>
                        <span>Automatyczny fallback, gdy brak spółki na Macroplane.com</span>
                    </label>
                    <div style="display: flex; align-items: center; justify-content: space-between; gap: 8px;">
                        <span style="color: var(--text-secondary);">Silnik fallbacku:</span>
                        <select id="splc-cfg-fb-engine" style="padding: 5px 8px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px;">
                            <option value="none" ${llmConfig.fallbackEngine === 'none' ? 'selected' : ''}>Surowe dane z TS</option>
                            <option value="local_llama" ${llmConfig.fallbackEngine === 'local_llama' ? 'selected' : ''}>Lokalna Llama-3.2-3B</option>
                        </select>
                    </div>
                </div>

                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px; font-size: 12px; display: flex; flex-direction: column; gap: 8px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span>Llama-3.2-3B-Instruct Q4_K_M (~2.02 GB):</span>
                        <strong style="color: ${splcLlamaStatus.downloaded ? '#3CD859' : '#FFB300'};">
                            ${splcLlamaStatus.downloaded ? 'Pobrana na dysk' : 'Niepobrana'}
                        </strong>
                    </div>
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <span>Pamięć RAM (auto-zwolnienie po 3 min):</span>
                        <strong style="color: ${splcLlamaStatus.ramLoaded ? '#448AFF' : 'var(--text-secondary)'};">
                            ${splcLlamaStatus.ramLoaded ? 'Załadowana (Metal GPU)' : 'Zwolniona (0 MB)'}
                        </strong>
                    </div>
                    <div style="display: flex; gap: 8px;">
                        ${!splcLlamaStatus.downloaded ? `
                            <button id="splc-dl-llama-btn" class="toggle-btn" style="flex: 1; padding: 6px 10px; font-size: 12px; color: #3CD859;">
                                <i class="fa-solid fa-download" style="margin-right: 5px;"></i>Pobierz Llama-3.2-3B
                            </button>
                        ` : ''}
                        ${splcLlamaStatus.ramLoaded ? `
                            <button id="splc-unload-llama-btn" class="toggle-btn" style="flex: 1; padding: 6px 10px; font-size: 12px; color: #FF5252;">
                                <i class="fa-solid fa-memory" style="margin-right: 5px;"></i>Zwolnij RAM teraz
                            </button>
                        ` : ''}
                    </div>
                    <div id="splc-llama-live-status" style="font-size: 11px; color: var(--text-secondary);">
                        ${escapeSplcHtml(splcLlamaStatus.message)}
                    </div>
                </div>

                <div style="display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px;">
                    <button id="splc-cancel-cfg" class="toggle-btn" style="padding: 7px 14px;">Anuluj</button>
                    <button id="splc-save-cfg" style="background: var(--accent-color); color: #fff; border: none; border-radius: 6px; padding: 7px 16px; font-weight: 600; cursor: pointer;">Zapisz i analizuj</button>
                </div>
            </div>
        </div>` : '';

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px;">
                <div style="display: flex; flex-direction: column; gap: 6px;">
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                        Supply Chain Analysis (SPLC) · <span style="color: var(--text-secondary); font-weight: 500;">${escapeSplcHtml(d.companyName)}</span>
                    </h2>
                    <div style="font-size: 12px; color: var(--text-secondary);">
                        ${d.filing ? `Źródło: <a href="${escapeSplcHtml(d.filing.directUrl)}" target="_blank" style="color: #448AFF; text-decoration: none;">${escapeSplcHtml(d.filing.form)} (${escapeSplcHtml(d.filing.filingDate)})</a>` : 'Tryb ręczny / brak źródła'}
                        ${d.reverseHitsCount > 0 ? ` · Reverse 10-K: <strong>${d.reverseHitsCount}</strong>` : ''}
                        · Tryb: <strong style="text-transform: uppercase;">${escapeSplcHtml(d.llmProviderUsed)}</strong>
                        ${hiddenSet.size > 0 ? ` · <button id="splc-restore-hidden" style="background: none; border: none; color: #448AFF; cursor: pointer; font-size: 12px; padding: 0;">Przywróć ukryte (${hiddenSet.size})</button>` : ''}
                    </div>
                    ${trailHtml}
                </div>

                <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center;">
                    ${splcLlamaStatus.ramLoaded ? `
                        <button id="splc-header-unload-btn" class="toggle-btn" title="Zwolnij ~2.1 GB RAM zajęte przez Llama-3.2-3B" style="font-size: 11px; padding: 6px 10px; border-color: rgba(68,138,255,0.45); color: #448AFF;">
                            <i class="fa-solid fa-memory" style="margin-right: 4px;"></i>Zwolnij RAM
                        </button>
                    ` : ''}
                    <button id="splc-open-add-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                        <i class="fa-solid fa-plus" style="margin-right: 5px;"></i>Dodaj relację
                    </button>
                    <button id="splc-open-cfg-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                        <i class="fa-solid fa-sliders" style="margin-right: 5px;"></i>${providerLabelMap[llmConfig.provider]}
                    </button>
                    <button id="splc-refresh-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                        <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                    </button>
                </div>
            </div>

            ${d.llmError ? `
            <div style="background: rgba(255,82,82,0.12); border: 1px solid rgba(255,82,82,0.35); color: #FF5252; border-radius: 6px; padding: 9px 12px; font-size: 12px;">
                <strong>Uwaga fallbacku:</strong> ${escapeSplcHtml(d.llmError)} — wyświetlono wyniki z silnika TS.
            </div>` : ''}

            ${emptyMacroplaneBanner}
            ${concHtml}

            <!-- KOMPAKTOWY PANEL BADANEJ SPÓŁKI + PEERS -->
            <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-top: 2px solid var(--accent-color, #2962FF); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px;">
                <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px;">
                    <div style="display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap;">
                        <span style="font-size: 18px; font-weight: 800; color: var(--text-primary);">${escapeSplcHtml(tk)}</span>
                        <span style="font-size: 13px; color: var(--text-secondary);">${escapeSplcHtml(d.companyName)}</span>
                    </div>
                    <div style="display: flex; gap: 16px; flex-wrap: wrap; font-size: 12px;">
                        <span>MCap: <strong>${formatLargeNumber(currentQuoteInfo?.marketCap ?? null)}</strong></span>
                        ${secFin ? `
                            <span>Rev (${secFin.year}): <strong>${formatLargeNumber(secFin.revenue)}</strong></span>
                            <span>COGS: <strong>${formatLargeNumber(secFin.cogs)}</strong></span>
                            <span>GM: <strong>${secFin.grossMargin != null ? secFin.grossMargin.toFixed(1) + '%' : '—'}</strong></span>
                            <span>CapEx: <strong>${formatLargeNumber(secFin.capex)}</strong></span>
                        ` : ''}
                    </div>
                </div>

                ${d.summary ? `<div style="font-size: 12px; color: var(--text-secondary); line-height: 1.45;">${escapeSplcHtml(d.summary)}</div>` : ''}

                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; border-top: 1px solid var(--border-color); padding-top: 8px;">
                    <span style="font-size: 11px; font-weight: 700; text-transform: uppercase; color: var(--text-secondary);">Peers:</span>
                    ${peersChipsHtml}
                </div>
            </div>

            <!-- 3 KOLUMNY: SUPPLIERS | CUSTOMERS | PARTNERS -->
            <div style="display: grid; grid-template-columns: repeat(3, minmax(240px, 1fr)); gap: 14px; align-items: start;">
                <!-- KOLUMNA 1: SUPPLIERS -->
                <div style="display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 6px; border-bottom: 2px solid #448AFF;">
                        <span style="font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px;">
                            Suppliers · ${suppliers.length}
                        </span>
                        <button class="splc-quick-add" data-role="supplier" style="background: none; border: none; color: #448AFF; cursor: pointer; font-size: 12px;">+ Dodaj</button>
                    </div>
                    ${suppliers.length > 0
                        ? suppliers.map(s => renderSplcNodeCard(s, 'supplier', tk)).join('')
                        : `<div style="background: var(--bg-secondary); border: 1px dashed var(--border-color); border-radius: 8px; padding: 22px 12px; text-align: center; font-size: 12px; color: var(--text-secondary);">
                               Brak wykrytych dostawców.
                           </div>`}
                </div>

                <!-- KOLUMNA 2: CUSTOMERS -->
                <div style="display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 6px; border-bottom: 2px solid #3CD859;">
                        <span style="font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px;">
                            Customers · ${customers.length}
                        </span>
                        <button class="splc-quick-add" data-role="customer" style="background: none; border: none; color: #3CD859; cursor: pointer; font-size: 12px;">+ Dodaj</button>
                    </div>
                    ${customers.length > 0
                        ? customers.map(c => renderSplcNodeCard(c, 'customer', tk)).join('')
                        : `<div style="background: var(--bg-secondary); border: 1px dashed var(--border-color); border-radius: 8px; padding: 22px 12px; text-align: center; font-size: 12px; color: var(--text-secondary);">
                               Brak wykrytych odbiorców.
                           </div>`}
                </div>

                <!-- KOLUMNA 3: PARTNERS -->
                <div style="display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; padding-bottom: 6px; border-bottom: 2px solid #B388FF;">
                        <span style="font-size: 13px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px;">
                            Partners · ${partners.length}
                        </span>
                        <button class="splc-quick-add" data-role="partner" style="background: none; border: none; color: #B388FF; cursor: pointer; font-size: 12px;">+ Dodaj</button>
                    </div>
                    ${partners.length > 0
                        ? partners.map(p => renderSplcNodeCard(p, 'partner', tk)).join('')
                        : `<div style="background: var(--bg-secondary); border: 1px dashed var(--border-color); border-radius: 8px; padding: 22px 12px; text-align: center; font-size: 12px; color: var(--text-secondary);">
                               Brak wykrytych partnerów.
                           </div>`}
                </div>
            </div>
        </div>
        ${addModalHtml}
        ${settingsModalHtml}
    `;

    // --- EVENT LISTENERY ---
    document.getElementById('splc-refresh-btn')?.addEventListener('click', () => loadAndRenderSupplyChainTab(true));

    document.getElementById('splc-run-fb-ts')?.addEventListener('click', () => {
        loadAndRenderSupplyChainTab(true, { provider: 'none', autoFallback: false, fallbackEngine: 'none' });
    });

    document.getElementById('splc-run-fb-llama')?.addEventListener('click', () => {
        loadAndRenderSupplyChainTab(true, { provider: 'local_llama', autoFallback: false, fallbackEngine: 'local_llama' });
    });

    document.getElementById('splc-header-unload-btn')?.addEventListener('click', async () => {
        await (window as any).electronAPI?.unloadLocalLlama?.();
        await refreshLocalLlamaStatus();
        renderSupplyChainTab();
    });

    document.getElementById('splc-unload-llama-btn')?.addEventListener('click', async () => {
        await (window as any).electronAPI?.unloadLocalLlama?.();
        await refreshLocalLlamaStatus();
        renderSupplyChainTab();
    });

    document.getElementById('splc-dl-llama-btn')?.addEventListener('click', async () => {
        try {
            await (window as any).electronAPI?.downloadLocalLlama?.();
            await refreshLocalLlamaStatus();
            renderSupplyChainTab();
        } catch (err: any) {
            alert(err?.message || 'Błąd pobierania modelu');
        }
    });

    document.getElementById('splc-open-add-btn')?.addEventListener('click', () => {
        splcAddDefaultRole = 'supplier';
        splcShowAddModal = true;
        renderSupplyChainTab();
    });

    container.querySelectorAll('.splc-quick-add').forEach(btn => {
        btn.addEventListener('click', (e) => {
            splcAddDefaultRole = ((e.currentTarget as HTMLElement).dataset.role as SplcRole) || 'supplier';
            splcShowAddModal = true;
            renderSupplyChainTab();
        });
    });

    document.getElementById('splc-open-cfg-btn')?.addEventListener('click', async () => {
        await refreshLocalLlamaStatus();
        splcShowSettingsModal = true;
        renderSupplyChainTab();
    });

    container.querySelectorAll('.splc-del-manual-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = (e.currentTarget as HTMLElement).dataset.id;
            const store = loadSplcManualStore();
            if (store[tk]) {
                store[tk].entries = store[tk].entries.filter(item => item.id !== id);
                saveSplcManualStore(store);
                renderSupplyChainTab();
            }
        });
    });

    container.querySelectorAll('.splc-hide-ai-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const key = (e.currentTarget as HTMLElement).dataset.nodeKey;
            if (!key) return;
            const store = loadSplcManualStore();
            if (!store[tk]) store[tk] = { entries: [], hiddenKeys: [] };
            if (!store[tk].hiddenKeys.includes(key)) store[tk].hiddenKeys.push(key);
            saveSplcManualStore(store);
            renderSupplyChainTab();
        });
    });

    document.getElementById('splc-restore-hidden')?.addEventListener('click', () => {
        const store = loadSplcManualStore();
        if (store[tk]) {
            store[tk].hiddenKeys = [];
            saveSplcManualStore(store);
            renderSupplyChainTab();
        }
    });

    const closeAdd = () => { splcShowAddModal = false; renderSupplyChainTab(); };
    document.getElementById('splc-close-add')?.addEventListener('click', closeAdd);
    document.getElementById('splc-cancel-add')?.addEventListener('click', closeAdd);
    document.getElementById('splc-save-add')?.addEventListener('click', async () => {
        const name = (document.getElementById('splc-add-name') as HTMLInputElement)?.value.trim();
        if (!name) return;

        const role = (document.getElementById('splc-add-role') as HTMLSelectElement).value as SplcRole;
        const criticality = (document.getElementById('splc-add-crit') as HTMLSelectElement).value as 'high' | 'medium' | 'low';
        const rawTicker = (document.getElementById('splc-add-ticker') as HTMLInputElement)?.value.trim().toUpperCase();
        const rawPct = parseFloat((document.getElementById('splc-add-pct') as HTMLInputElement)?.value || '');
        const exposureNote = (document.getElementById('splc-add-note') as HTMLTextAreaElement)?.value.trim();

        const store = loadSplcManualStore();
        if (!store[tk]) store[tk] = { entries: [], hiddenKeys: [] };

        store[tk].entries.unshift({
            id: `man_${Date.now()}`,
            role,
            name,
            ticker: rawTicker || null,
            exposurePct: Number.isFinite(rawPct) ? rawPct : null,
            exposureNote,
            criticality
        });
        saveSplcManualStore(store);

        splcShowAddModal = false;
        await hydrateManualQuotes(tk);
        renderSupplyChainTab();
    });

    const closeCfg = () => { splcShowSettingsModal = false; renderSupplyChainTab(); };
    document.getElementById('splc-close-cfg')?.addEventListener('click', closeCfg);
    document.getElementById('splc-cancel-cfg')?.addEventListener('click', closeCfg);

    document.getElementById('splc-save-cfg')?.addEventListener('click', () => {
        const provider = (document.getElementById('splc-cfg-provider') as HTMLSelectElement).value as SplcUiLlmConfig['provider'];
        const autoFallback = (document.getElementById('splc-cfg-autofb') as HTMLInputElement)?.checked ?? false;
        const fallbackEngine = ((document.getElementById('splc-cfg-fb-engine') as HTMLSelectElement)?.value === 'local_llama'
            ? 'local_llama'
            : 'none') as 'none' | 'local_llama';

        saveSplcLlmConfig({ provider, autoFallback, fallbackEngine });
        splcShowSettingsModal = false;
        loadAndRenderSupplyChainTab(true);
    });
}


// ==========================================
// --- MODUŁ TRANSCRIPT ANALYZER (AI/8-K) ---
// ==========================================

let currentTranscriptData: any = null;
let transcriptLoadedTicker: string | null = null;
let transcriptLoading = false;
let transcriptAiRunning = false;
let transcriptError: string | null = null;

let transcriptSubTab: 'ai' | 'release' | 'full' = 'ai';
let transcriptSectionView: 'all' | 'prepared' | 'qa' = 'all';
let transcriptSearchTerm = '';
let transcriptShowPasteModal = false;

const TRANSCRIPT_QUICK_KEYWORDS = [
    'guidance',
    'margin',
    'capex',
    'AI',
    'demand',
    'pricing',
    'headwind',
    'buyback'
];

function escapeTrHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function highlightTrText(rawText: string, query: string): string {
    const q = (query || '').trim();
    const safeRe = q.length >= 2 ? new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi') : null;

    const applyMark = (s: string) =>
        safeRe
            ? s.replace(
                  safeRe,
                  '<mark style="background: rgba(255, 179, 0, 0.35); color: var(--text-primary); padding: 0 2px; border-radius: 3px;">$1</mark>'
              )
            : s;

    return String(rawText || '')
        .split(/\n{2,}/)
        .map(block => {
            const trimmed = block.trim();
            if (!trimmed) return '';

            if (trimmed.startsWith('•')) {
                const body = trimmed.replace(/^•\s*/, '');
                return `
                    <div style="display: flex; align-items: flex-start; gap: 8px; padding-left: 6px; margin-bottom: 8px;">
                        <span style="color: var(--text-secondary); flex-shrink: 0; font-weight: 700;">•</span>
                        <span style="flex: 1;">${applyMark(escapeTrHtml(body))}</span>
                    </div>`;
            }

            const escaped = applyMark(escapeTrHtml(trimmed));
            if (/^[A-Z0-9 &/-]{3,40}$/.test(trimmed) || /^(Prepared Remarks|Questions & Answers|Question-and-Answer Session)$/i.test(trimmed)) {
                return `<div style="font-weight: 700; font-size: 13px; letter-spacing: 0.4px; margin: 16px 0 8px 0; color: var(--text-primary); border-bottom: 1px solid var(--border-color); padding-bottom: 4px;">${escaped}</div>`;
            }
            return `<p style="margin: 0 0 10px 0;">${escaped.replace(/\n/g, '<br>')}</p>`;
        })
        .join('');
}



async function loadAndRenderTranscriptTab(forceRefresh = false) {
    await refreshLocalLlamaStatus();

    if (!currentLoadedTicker) {
        renderTranscriptTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && transcriptLoadedTicker === tk && currentTranscriptData) {
        renderTranscriptTab();
        return;
    }

    transcriptLoading = true;
    transcriptError = null;
    renderTranscriptTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getTranscriptData
            ? await api.getTranscriptData({
                  ticker: tk,
                  companyName: currentQuoteInfo?.name || tk,
                  forceRefresh
              })
            : null;

        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentTranscriptData = res;
            transcriptLoadedTicker = tk;
        }
    } catch (err: any) {
        if (currentLoadedTicker?.toUpperCase() === tk) {
            transcriptError = err?.message || 'Błąd pobierania danych transkryptu.';
        }
    } finally {
        transcriptLoading = false;
        if (currentMainTab === 'transcript') {
            renderTranscriptTab();
        }
    }
}

async function triggerTranscriptLlamaAnalysis() {
    if (!currentLoadedTicker || transcriptAiRunning) return;
    const tk = currentLoadedTicker.toUpperCase();
    transcriptAiRunning = true;
    transcriptError = null;
    transcriptSubTab = 'ai';
    renderTranscriptTab();

    try {
        const api = (window as any).electronAPI;
        const updated = await api.analyzeTranscriptWithLlama({ ticker: tk });
        if (currentLoadedTicker?.toUpperCase() === tk && updated) {
            currentTranscriptData = updated;
        }
    } catch (err: any) {
        transcriptError = err?.message || 'Błąd analizy lokalnej Llama-3.2-3B.';
    } finally {
        transcriptAiRunning = false;
        await refreshLocalLlamaStatus();
        if (currentMainTab === 'transcript') {
            renderTranscriptTab();
        }
    }
}

function renderTranscriptTab() {
    const container = document.getElementById('transcript-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby uruchomić Transcript Analyzer.
            </div>`;
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();

    if (transcriptLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 64px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 22px; margin-bottom: 12px; display: block; color: var(--accent-color, #2962FF);"></i>
                Pobieranie komunikatu SEC 8-K (Ex-99.1) oraz najnowszego transkryptu dla <strong>${escapeTrHtml(tk)}</strong>...
            </div>`;
        return;
    }

    const d = currentTranscriptData;
    const ai = d?.aiSummary || null;
    const secRel = d?.secRelease || null;
    const tr = d?.transcript || null;

    // --- 1. ZAWARTOŚĆ PODZAKŁADKI: AI SUMMARY & INSIGHTS ---
    let subTabContentHtml = '';

    if (transcriptSubTab === 'ai') {
        if (transcriptAiRunning) {
            subTabContentHtml = `
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 48px 20px; text-align: center; max-width: 560px; margin: 12px auto;">
                    <i class="fa-solid fa-microchip fa-spin" style="font-size: 24px; color: #448AFF; margin-bottom: 12px; display: block;"></i>
                    <div style="font-size: 14px; font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">
                        Lokalna Llama-3.2-3B analizuje wyniki ${escapeTrHtml(tk)}...
                    </div>
                    <div id="splc-llama-live-status" style="font-size: 12px; color: var(--text-secondary); margin-bottom: 12px;">
                        ${escapeTrHtml(splcLlamaStatus.message || 'Przygotowywanie porcji tekstu (Map-Reduce)...')}
                    </div>
                    ${splcLlamaStatus.downloading ? `
                    <div style="width: 100%; height: 7px; background: var(--bg-color); border-radius: 4px; overflow: hidden; border: 1px solid var(--border-color);">
                        <div id="splc-llama-prog-bar" style="width: ${splcLlamaStatus.progressPct}%; height: 100%; background: #3CD859;"></div>
                    </div>` : ''}
                </div>`;
        } else if (!ai) {
            const canRun = Boolean(tr || secRel);
            subTabContentHtml = `
                <div style="background: var(--bg-secondary); border: 1px dashed var(--border-color); border-radius: 8px; padding: 42px 24px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px;">
                    <i class="fa-solid fa-wand-magic-sparkles" style="font-size: 28px; color: #448AFF;"></i>
                    <div style="font-size: 15px; font-weight: 700; color: var(--text-primary);">
                        Gotowe do wygenerowania streszczenia AI (Llama-3.2-3B)
                    </div>
                    <div style="font-size: 12px; color: var(--text-secondary); max-width: 520px; line-height: 1.5;">
                        ${canRun
                            ? `Dostępne źródła: ${[tr ? `Transkrypt (${tr.source}, ~${tr.wordCount} słów)` : null, secRel ? `SEC 8-K Ex-99.1 (${secRel.filingDate})` : null].filter(Boolean).join(' + ')}. Model uruchomi 2-etapową ekstrakcję Map-Reduce (ok. 20–40 s) i zapisze wynik w cache.`
                            : 'Nie znaleziono automatycznie transkryptu ani 8-K dla tej spółki. Kliknij „Wklej tekst”, aby przeanalizować dowolny raport lub transkrypt.'}
                    </div>
                    <div style="display: flex; gap: 10px; margin-top: 6px; flex-wrap: wrap; justify-content: center;">
                        ${canRun ? `
                        <button id="tr-run-llama-btn" style="background: var(--accent-color, #2962FF); color: #fff; border: none; border-radius: 6px; padding: 8px 18px; font-weight: 600; font-size: 13px; cursor: pointer;">
                            <i class="fa-solid fa-play" style="margin-right: 6px;"></i>Generuj streszczenie AI
                        </button>` : ''}
                        <button id="tr-empty-paste-btn" class="toggle-btn" style="padding: 8px 14px; font-size: 13px;">
                            <i class="fa-solid fa-paste" style="margin-right: 6px;"></i>Wklej własny transkrypt
                        </button>
                    </div>
                </div>`;
        } else {
            const sentMap: Record<string, { label: string; bg: string; fg: string }> = {
                bullish:  { label: 'BULLISH',  bg: 'rgba(60, 216, 89, 0.18)',  fg: '#3CD859' },
                cautious: { label: 'CAUTIOUS', bg: 'rgba(255, 82, 82, 0.18)',  fg: '#FF5252' },
                neutral:  { label: 'NEUTRAL',  bg: 'rgba(255, 179, 0, 0.18)',  fg: '#FFB300' }
            };
            const st = sentMap[ai.sentiment] || sentMap.neutral;

            const renderBulletList = (items: string[], accent: string) =>
                items && items.length > 0
                    ? `<div style="display: flex; flex-direction: column; gap: 7px; font-size: 13px; color: var(--text-primary); line-height: 1.48;">
                           ${items
                               .map(it => String(it || '').replace(/^[\s*•\-–—]+/, '').trim())
                               .filter(Boolean)
                               .map(
                                   clean => `
                                   <div style="display: flex; align-items: flex-start; gap: 8px;">
                                       <span style="color: ${accent}; flex-shrink: 0; font-weight: 700;">•</span>
                                       <span style="flex: 1;">${escapeTrHtml(clean)}</span>
                                   </div>`
                               )
                               .join('')}
                       </div>`
                    : `<div style="font-size: 12px; color: var(--text-secondary);">No items extracted.</div>`;


            const qaHtml =
                Array.isArray(ai.topQa) && ai.topQa.length > 0
                    ? `<div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; gap: 10px;">
                           <h3 style="margin: 0; font-size: 14px; color: var(--text-primary);">
                               <i class="fa-solid fa-comments" style="color: #B388FF; margin-right: 6px;"></i>Najważniejsze pytania analityków (Top Q&amp;A)
                           </h3>
                           <div style="display: flex; flex-direction: column; gap: 10px;">
                               ${ai.topQa.map((q: any) => `
                                   <div style="border-left: 3px solid #B388FF; padding: 6px 12px; background: rgba(150,150,150,0.05); border-radius: 0 6px 6px 0;">
                                       <div style="font-size: 12px; font-weight: 700; color: var(--text-primary); margin-bottom: 4px;">Q: ${escapeTrHtml(q.question)}</div>
                                       <div style="font-size: 12px; color: var(--text-secondary); line-height: 1.45;">A: ${escapeTrHtml(q.answer)}</div>
                                   </div>
                               `).join('')}
                           </div>
                       </div>`
                    : '';

            subTabContentHtml = `
                <div style="display: flex; flex-direction: column; gap: 14px;">
                    <!-- Karta główna: Sentyment + Executive Summary -->
                    <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-top: 3px solid ${st.fg}; border-radius: 8px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px;">
                        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                            <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                                <span style="background: ${st.bg}; color: ${st.fg}; padding: 3px 9px; border-radius: 4px; font-size: 11px; font-weight: 800; letter-spacing: 0.4px;">${st.label}</span>
                                <strong style="font-size: 14px; color: var(--text-primary);">${escapeTrHtml(ai.quarterLabel)}</strong>
                                <span style="font-size: 12px; color: var(--text-secondary);">— ${escapeTrHtml(ai.sentimentReason)}</span>
                            </div>
                            <button id="tr-rerun-llama-btn" class="toggle-btn" style="font-size: 11px; padding: 4px 10px;">
                                <i class="fa-solid fa-rotate" style="margin-right: 4px;"></i>Wygeneruj ponownie
                            </button>
                        </div>
                        <div style="font-size: 13px; color: var(--text-primary); line-height: 1.55;">
                            ${escapeTrHtml(ai.executiveSummary)}
                        </div>
                        <div style="font-size: 11px; color: var(--text-secondary);">
                            Źródło analizy: ${escapeTrHtml(ai.sourceBasis)} · Wygenerowano: ${new Date(ai.generatedAt).toLocaleString('pl-PL')}
                        </div>
                    </div>

                                        <!-- Wyniki historyczne vs Marże i Cash Flow -->
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px;">
                        <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px;">
                            <h3 style="margin: 0 0 10px 0; font-size: 14px; color: var(--text-primary);">
                                <i class="fa-solid fa-chart-column" style="color: #00B0FF; margin-right: 6px;"></i>Wyniki historyczne (GAAP vs non-GAAP)
                            </h3>
                            ${renderBulletList(ai.historicalResults || [], '#00B0FF')}
                        </div>
                        <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px;">
                            <h3 style="margin: 0 0 10px 0; font-size: 14px; color: var(--text-primary);">
                                <i class="fa-solid fa-coins" style="color: #FFB300; margin-right: 6px;"></i>Marże, Bookings &amp; Cash Flow (FCF / CapEx)
                            </h3>
                            ${renderBulletList(ai.marginsAndCashFlow || [], '#FFB300')}
                        </div>
                    </div>


                    <!-- Guidance & Outlook -->
                    <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px;">
                        <h3 style="margin: 0 0 10px 0; font-size: 14px; color: var(--text-primary);">
                            <i class="fa-solid fa-bullseye" style="color: #448AFF; margin-right: 6px;"></i>Guidance &amp; Outlook (Prognozy zarządu)
                        </h3>
                        ${renderBulletList(ai.guidance, '#448AFF')}
                    </div>

                    <!-- 2 kolumny: Key Drivers vs Headwinds -->
                    <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px;">
                        <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-left: 3px solid #3CD859; border-radius: 8px; padding: 14px;">
                            <h3 style="margin: 0 0 10px 0; font-size: 14px; color: #3CD859;">
                                <i class="fa-solid fa-arrow-trend-up" style="margin-right: 6px;"></i>Key Drivers (Plusy)
                            </h3>
                            ${renderBulletList(ai.keyDrivers, '#3CD859')}
                        </div>
                        <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-left: 3px solid #FF5252; border-radius: 8px; padding: 14px;">
                            <h3 style="margin: 0 0 10px 0; font-size: 14px; color: #FF5252;">
                                <i class="fa-solid fa-triangle-exclamation" style="margin-right: 6px;"></i>Headwinds &amp; Risks (Ryzyka)
                            </h3>
                            ${renderBulletList(ai.headwinds, '#FF5252')}
                        </div>
                    </div>

                    ${qaHtml}
                </div>`;
        }
    }

    // --- 2. ZAWARTOŚĆ PODZAKŁADKI: SEC 8-K EXHIBIT 99.1 ---
    // --- 2. ZAWARTOŚĆ PODZAKŁADKI: SEC 8-K EXHIBIT 99.1 ---
    if (transcriptSubTab === 'release') {
        if (!secRel) {
            subTabContentHtml = `
                <div style="background: var(--bg-secondary); border: 1px dashed var(--border-color); border-radius: 8px; padding: 40px 20px; text-align: center; color: var(--text-secondary); font-size: 13px;">
                    Brak komunikatu 8-K (Item 2.02 / Exhibit 99.1) w bazie SEC EDGAR dla <strong>${escapeTrHtml(tk)}</strong>.
                </div>`;
        } else {
            const releaseBodyHtml = secRel.html
                ? secRel.html
                : highlightTrText(secRel.text, transcriptSearchTerm);

            subTabContentHtml = `
                <style>
                    .sec-release-body {
                        font-size: 13px;
                        color: var(--text-primary);
                        line-height: 1.6;
                        max-height: 68vh;
                        overflow-y: auto;
                        padding-right: 10px;
                    }
                    .sec-release-body p, .sec-release-body div {
                        margin: 0 0 9px 0;
                    }
                    .sec-release-body h1, .sec-release-body h2, .sec-release-body h3, .sec-release-body h4 {
                        margin: 16px 0 8px 0;
                        font-size: 14px;
                        font-weight: 700;
                        color: var(--text-primary);
                    }
                    .sec-release-body ul, .sec-release-body ol {
                        margin: 6px 0 12px 0;
                        padding-left: 22px;
                    }
                    .sec-release-body li {
                        margin-bottom: 6px;
                        padding-left: 4px;
                    }
                    .sec-release-body .sec-rel-table-wrap {
                        width: 100%;
                        overflow-x: auto;
                        margin: 14px 0;
                        border: 1px solid var(--border-color);
                        border-radius: 6px;
                    }
                    .sec-release-body table {
                        width: 100%;
                        border-collapse: collapse;
                        font-size: 12px;
                        background: var(--bg-color, transparent);
                    }
                    .sec-release-body th, .sec-release-body td {
                        padding: 6px 10px;
                        border-bottom: 1px solid var(--border-color);
                        text-align: left;
                        vertical-align: top;
                    }
                    .sec-release-body th {
                        background: rgba(150, 150, 150, 0.12);
                        font-weight: 700;
                        white-space: nowrap;
                    }
                    .sec-release-body td[data-num="1"], .sec-release-body th[data-num="1"] {
                        text-align: right;
                        font-variant-numeric: tabular-nums;
                        white-space: nowrap;
                    }
                    .sec-release-body tr:nth-child(even) td {
                        background: rgba(150, 150, 150, 0.04);
                    }
                    .sec-release-body tr:last-child td {
                        border-bottom: none;
                    }
                </style>
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--border-color);">
                        <div style="font-size: 12px; color: var(--text-secondary);">
                            Form 8-K · Data złożenia: <strong style="color: var(--text-primary);">${escapeTrHtml(secRel.filingDate)}</strong>
                            · Załącznik: <strong>${escapeTrHtml(secRel.exhibitName)}</strong>
                        </div>
                            <button class="tr-open-inapp" data-url="${escapeTrHtml(secRel.url)}" data-title="${escapeTrHtml(`${tk} SEC 8-K ${secRel.exhibitName}`)}"
                                style="background: none; border: none; color: #448AFF; font-size: 12px; font-weight: 600; cursor: pointer; padding: 0;">
                                Otwórz oryginał w SEC EDGAR <i class="fa-solid fa-arrow-up-right-from-square" style="margin-left: 4px;"></i>
                            </button>

                    </div>
                    <div class="sec-release-body">
                        ${releaseBodyHtml}
                    </div>
                </div>`;
        }
    }


    // --- 3. ZAWARTOŚĆ PODZAKŁADKI: FULL TRANSCRIPT ---
    if (transcriptSubTab === 'full') {
        if (!tr) {
            subTabContentHtml = `
                <div style="background: var(--bg-secondary); border: 1px dashed var(--border-color); border-radius: 8px; padding: 40px 20px; text-align: center; color: var(--text-secondary); font-size: 13px; display: flex; flex-direction: column; align-items: center; gap: 12px;">
                    <div>Nie znaleziono automatycznie transkryptu dla <strong>${escapeTrHtml(tk)}</strong>.</div>
                    <button id="tr-empty-paste-btn" class="toggle-btn" style="padding: 7px 14px; font-size: 12px;">
                        <i class="fa-solid fa-paste" style="margin-right: 6px;"></i>Wklej transkrypt ręcznie
                    </button>
                </div>`;
        } else {
            const activeText =
                transcriptSectionView === 'prepared'
                    ? tr.preparedRemarks || tr.fullText
                    : transcriptSectionView === 'qa'
                    ? tr.qaSection || 'Brak wyodrębnionej sekcji Q&A w tym transkrypcie.'
                    : tr.fullText;

            const chipsHtml = TRANSCRIPT_QUICK_KEYWORDS.map(kw => {
                const active = transcriptSearchTerm.toLowerCase() === kw.toLowerCase();
                return `<button class="tr-kw-chip toggle-btn ${active ? 'active' : ''}" data-kw="${kw}" style="font-size: 11px; padding: 3px 9px;">${kw}</button>`;
            }).join('');

            subTabContentHtml = `
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--border-color);">
                        <div>
                            <div style="font-size: 14px; font-weight: 700; color: var(--text-primary);">${escapeTrHtml(tr.title)}</div>
                            <div style="font-size: 11px; color: var(--text-secondary); margin-top: 2px;">
                                Źródło: <strong>${escapeTrHtml(tr.source)}</strong>${tr.date ? ` · ${escapeTrHtml(tr.date)}` : ''} · ~${tr.wordCount.toLocaleString('pl-PL')} słów
                            </div>
                        </div>
                            ${tr.url ? `<button class="tr-open-inapp" data-url="${escapeTrHtml(tr.url)}" data-title="${escapeTrHtml(tr.title)}"
                                style="background: none; border: none; color: #448AFF; font-size: 12px; font-weight: 600; cursor: pointer; padding: 0;">
                                Otwórz oryginał <i class="fa-solid fa-arrow-up-right-from-square" style="margin-left: 4px;"></i>
                            </button>` : ''}

                    </div>

                    <!-- Sekcje + wyszukiwarka fraz -->
                    <div style="display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between;">
                        <div style="display: flex; gap: 4px;">
                            <button class="tr-sec-btn toggle-btn ${transcriptSectionView === 'all' ? 'active' : ''}" data-sec="all" style="font-size: 11px; padding: 4px 10px;">Całość</button>
                            <button class="tr-sec-btn toggle-btn ${transcriptSectionView === 'prepared' ? 'active' : ''}" data-sec="prepared" style="font-size: 11px; padding: 4px 10px;">Prepared Remarks</button>
                            <button class="tr-sec-btn toggle-btn ${transcriptSectionView === 'qa' ? 'active' : ''}" data-sec="qa" style="font-size: 11px; padding: 4px 10px;">Q&amp;A</button>
                        </div>
                    </div>

                    <div style="display: flex; gap: 5px; flex-wrap: wrap; align-items: center;">
                        <span style="font-size: 11px; color: var(--text-secondary); margin-right: 4px;">Szybkie filtry:</span>
                        ${chipsHtml}
                        ${transcriptSearchTerm ? `<button id="tr-clear-kw" style="background: none; border: none; color: #FF5252; cursor: pointer; font-size: 11px; margin-left: 4px;">Wyczyść</button>` : ''}
                    </div>

                    <div style="font-size: 13px; color: var(--text-primary); line-height: 1.68; max-height: 65vh; overflow-y: auto; padding-right: 8px;">
                        ${ highlightTrText(activeText, '') }
                    </div>
                </div>`;
        }
    }

    // --- MODAL WKLEJANIA WŁASNEGO TEKSTU ---
    const pasteModalHtml = transcriptShowPasteModal ? `
        <div id="tr-paste-modal-bg" style="position: fixed; inset: 0; background: rgba(0,0,0,0.6); z-index: 9999; display: flex; align-items: center; justify-content: center;">
            <div style="background: var(--bg-color, #131722); border: 1px solid var(--border-color); border-radius: 10px; padding: 18px; width: 580px; max-width: 94vw; display: flex; flex-direction: column; gap: 12px;">
                <div style="display: flex; justify-content: space-between; align-items: center;">
                    <h3 style="margin: 0; font-size: 15px;">Wklej transkrypt lub raport wynikowy dla ${escapeTrHtml(tk)}</h3>
                    <button id="tr-close-paste" style="background: none; border: none; color: var(--text-secondary); cursor: pointer; font-size: 16px;">✕</button>
                </div>
                <input id="tr-paste-title" type="text" placeholder="Tytuł (opcjonalnie, np. Q1 2026 Earnings Call)"
                    style="padding: 8px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px;">
                <textarea id="tr-paste-text" rows="12" placeholder="Wklej pełny tekst transkryptu lub komunikatu wynikowego (np. z Investing.com, Seeking Alpha lub raportu GPW)..."
                    style="padding: 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; resize: vertical; line-height: 1.45;"></textarea>
                <div style="display: flex; justify-content: flex-end; gap: 8px;">
                    <button id="tr-cancel-paste" class="toggle-btn" style="padding: 7px 14px;">Anuluj</button>
                    <button id="tr-submit-paste" style="background: var(--accent-color, #2962FF); color: #fff; border: none; border-radius: 6px; padding: 7px 16px; font-weight: 600; cursor: pointer;">
                        Zapisz i analizuj Llamą
                    </button>
                </div>
            </div>
        </div>` : '';

    const warningsHtml =
        Array.isArray(d?.warnings) && d.warnings.length > 0
            ? `<div style="background: rgba(255,179,0,0.1); border: 1px solid rgba(255,179,0,0.35); color: #FFB300; border-radius: 6px; padding: 8px 12px; font-size: 12px;">
                   ${d.warnings.map((w: string) => `<div>• ${escapeTrHtml(w)}</div>`).join('')}
               </div>`
            : '';

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                        Transcript Analyzer · <span style="color: var(--text-secondary); font-weight: 500;">${escapeTrHtml(d?.companyName || currentQuoteInfo?.name || tk)}</span>
                    </h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        Lokalna analiza wyników (Llama-3.2-3B) · SEC 8-K Exhibit 99.1 · Pełny transkrypt Q&amp;A
                    </div>
                </div>
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button id="tr-open-paste-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                        <i class="fa-solid fa-paste" style="margin-right: 5px;"></i>Wklej tekst
                    </button>
                    <button id="tr-refresh-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                        <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                    </button>
                </div>
            </div>

            ${transcriptError ? `
            <div style="background: rgba(255,82,82,0.12); border: 1px solid rgba(255,82,82,0.35); color: #FF5252; border-radius: 6px; padding: 9px 12px; font-size: 12px;">
                ${escapeTrHtml(transcriptError)}
            </div>` : ''}

            ${warningsHtml}

            <!-- 3 podzakładki u góry -->
            <div style="display: flex; gap: 6px; border-bottom: 1px solid var(--border-color); padding-bottom: 10px; flex-wrap: wrap;">
                <button class="tr-subtab-btn toggle-btn ${transcriptSubTab === 'ai' ? 'active' : ''}" data-sub="ai" style="font-size: 12px; padding: 6px 14px;">
                    <i class="fa-solid fa-wand-magic-sparkles" style="margin-right: 6px;"></i>AI Summary &amp; Insights
                </button>
                <button class="tr-subtab-btn toggle-btn ${transcriptSubTab === 'release' ? 'active' : ''}" data-sub="release" style="font-size: 12px; padding: 6px 14px;">
                    <i class="fa-solid fa-file-lines" style="margin-right: 6px;"></i>Earnings Release (SEC 8-K) ${secRel ? '✓' : ''}
                </button>
                <button class="tr-subtab-btn toggle-btn ${transcriptSubTab === 'full' ? 'active' : ''}" data-sub="full" style="font-size: 12px; padding: 6px 14px;">
                    <i class="fa-solid fa-microphone-lines" style="margin-right: 6px;"></i>Full Transcript ${tr ? '✓' : ''}
                </button>
            </div>
            
            <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 7px; padding: 7px 10px;">
                <i class="fa-solid fa-magnifying-glass" style="font-size: 11px; color: var(--text-secondary);"></i>
                <input id="tr-dom-find-input" type="text" value="${escapeTrHtml(transcriptSearchTerm)}" placeholder="Szukaj frazy w tej zakładce (Cmd/Ctrl+F, np. guidance, margin, capex)..."
                    style="flex: 1; min-width: 220px; padding: 4px 8px; border-radius: 5px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none;" />
                <span id="tr-dom-find-count" style="font-size: 11.5px; color: var(--text-secondary); min-width: 48px; text-align: center;"></span>
                <button id="tr-dom-find-prev" class="toggle-btn" style="font-size: 10px; padding: 3px 8px;" title="Poprzedni (Shift+Enter)">▲</button>
                <button id="tr-dom-find-next" class="toggle-btn" style="font-size: 10px; padding: 3px 8px;" title="Następny (Enter)">▼</button>
                <button id="tr-dom-find-clear" class="toggle-btn" style="font-size: 10px; padding: 3px 8px;" title="Wyczyść">✕</button>
            </div>
            <div id="tr-searchable-content">
                ${subTabContentHtml}
            </div>
        </div>
        ${pasteModalHtml}
    `;

    // --- EVENT LISTENERY ---
    container.querySelectorAll('.tr-subtab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            transcriptSubTab = (e.currentTarget as HTMLElement).dataset.sub as 'ai' | 'release' | 'full';
            renderTranscriptTab();
        });
    });

    container.querySelectorAll('.tr-sec-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            transcriptSectionView = (e.currentTarget as HTMLElement).dataset.sec as 'all' | 'prepared' | 'qa';
            renderTranscriptTab();
        });
    });

    container.querySelectorAll('.tr-kw-chip').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const kw = (e.currentTarget as HTMLElement).dataset.kw || '';
            transcriptSearchTerm = transcriptSearchTerm.toLowerCase() === kw.toLowerCase() ? '' : kw;
            renderTranscriptTab();
        });
    });

    document.getElementById('tr-clear-kw')?.addEventListener('click', () => {
        transcriptSearchTerm = '';
        renderTranscriptTab();
    });

    const trSearch = document.getElementById('tr-search-input') as HTMLInputElement | null;
    trSearch?.addEventListener('input', (e) => {
        transcriptSearchTerm = (e.currentTarget as HTMLInputElement).value;
        renderTranscriptTab();
        const fresh = document.getElementById('tr-search-input') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });

    document.getElementById('tr-refresh-btn')?.addEventListener('click', () => loadAndRenderTranscriptTab(true));
    document.getElementById('tr-run-llama-btn')?.addEventListener('click', () => triggerTranscriptLlamaAnalysis());
    document.getElementById('tr-rerun-llama-btn')?.addEventListener('click', () => triggerTranscriptLlamaAnalysis());

    const openPaste = () => {
        transcriptShowPasteModal = true;
        renderTranscriptTab();
    };
    document.getElementById('tr-open-paste-btn')?.addEventListener('click', openPaste);
    document.getElementById('tr-empty-paste-btn')?.addEventListener('click', openPaste);

    const closePaste = () => {
        transcriptShowPasteModal = false;
        renderTranscriptTab();
    };
    document.getElementById('tr-close-paste')?.addEventListener('click', closePaste);
    document.getElementById('tr-cancel-paste')?.addEventListener('click', closePaste);

        const trFinder = attachDomSearch({
        root: document.getElementById('tr-searchable-content'),
        input: document.getElementById('tr-dom-find-input') as HTMLInputElement | null,
        countEl: document.getElementById('tr-dom-find-count'),
        prevBtn: document.getElementById('tr-dom-find-prev'),
        nextBtn: document.getElementById('tr-dom-find-next'),
        clearBtn: document.getElementById('tr-dom-find-clear'),
        initialQuery: transcriptSearchTerm,
        onQueryChange: (q) => { transcriptSearchTerm = q; }
    });

    // Szybkie chipy (guidance, margin, capex...) od razu wpisują frazę i skaczą do 1. trafienia
    container.querySelectorAll('.tr-kw-chip').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const kw = (e.currentTarget as HTMLElement).dataset.kw || '';
            const nextVal = transcriptSearchTerm.toLowerCase() === kw.toLowerCase() ? '' : kw;
            transcriptSearchTerm = nextVal;
            const inp = document.getElementById('tr-dom-find-input') as HTMLInputElement | null;
            if (inp) inp.value = nextVal;
            trFinder?.runSearch(nextVal);
        });
    });

    container.querySelectorAll('.tr-open-inapp').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            if (el.dataset.url) openInAppDoc(el.dataset.url, el.dataset.title);
        });
    });


    document.getElementById('tr-submit-paste')?.addEventListener('click', async () => {
        const rawText = (document.getElementById('tr-paste-text') as HTMLTextAreaElement)?.value.trim() || '';
        const title = (document.getElementById('tr-paste-title') as HTMLInputElement)?.value.trim() || '';
        if (rawText.length < 100) {
            alert('Wklej co najmniej 100 znaków tekstu.');
            return;
        }

        transcriptShowPasteModal = false;
        transcriptAiRunning = true;
        transcriptSubTab = 'ai';
        transcriptError = null;
        renderTranscriptTab();

        try {
            const api = (window as any).electronAPI;
            const updated = await api.analyzeCustomTranscript({
                ticker: tk,
                companyName: currentQuoteInfo?.name || tk,
                rawText,
                title
            });
            if (currentLoadedTicker?.toUpperCase() === tk && updated) {
                currentTranscriptData = updated;
                transcriptLoadedTicker = tk;
            }
        } catch (err: any) {
            transcriptError = err?.message || 'Błąd analizy wklejonego tekstu.';
        } finally {
            transcriptAiRunning = false;
            await refreshLocalLlamaStatus();
            if (currentMainTab === 'transcript') {
                renderTranscriptTab();
            }
        }
    });
}


// ==========================================
// --- MODUŁ ESG ANALYSIS (ESG / LSEG) ---
// ==========================================

let currentEsgData: any = null;
let esgLoadedTicker: string | null = null;
let esgLoading = false;
let esgPillarChartInstance: any = null;

function escapeEsgHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

async function loadAndRenderEsgTab(forceRefresh = false, lsegQueryOverride?: string | null) {
    if (!currentLoadedTicker) {
        renderEsgTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && !lsegQueryOverride && esgLoadedTicker === tk && currentEsgData) {
        renderEsgTab();
        return;
    }

    esgLoading = true;
    renderEsgTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getEsgData
            ? await api.getEsgData({
                  ticker: tk,
                  lsegQuery: lsegQueryOverride || null,
                  forceRefresh
              })
            : null;

        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentEsgData = res;
            esgLoadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania ESG:', err);
    } finally {
        esgLoading = false;
        if (currentMainTab === 'esg') {
            renderEsgTab();
        }
    }
}

function getIssRiskColor(val: number | null): string {
    if (val == null) return 'var(--text-secondary)';
    if (val <= 3) return '#3CD859';
    if (val <= 6) return '#FFB300';
    return '#FF5252';
}

function formatLsegScore(val: number | null): string {
    if (val == null || !Number.isFinite(val)) return '—';
    return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

function getLsegScoreColor(val: number | null): string {
    if (val == null) return 'var(--text-secondary)';
    if (val >= 4.0) return '#00897B'; // Advanced / Leading
    if (val >= 3.0) return '#3CD859'; // Established
    if (val >= 2.0) return '#FFB300'; // Developing
    return '#FF5252';                 // Limited / Not engaging
}

function renderEsgPillarChart(d: any) {
    if (esgPillarChartInstance) {
        esgPillarChartInstance.destroy();
        esgPillarChartInstance = null;
    }

    const ctx = document.getElementById('esg-pillars-chart') as HTMLCanvasElement | null;
    if (!ctx) return;

    const lseg = d.lseg || {};
    const hasPillars =
        lseg.environmental != null || lseg.social != null || lseg.governance != null;

    if (!hasPillars) return;

    esgPillarChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: ['Environmental (E)', 'Social (S)', 'Governance (G)'],
            datasets: [
                {
                    label: `${d.ticker} LSEG Score (0–5, wyżej = lepiej)`,
                    data: [lseg.environmental ?? 0, lseg.social ?? 0, lseg.governance ?? 0],
                    backgroundColor: ['#00897B', '#448AFF', '#7E57C2'],
                    borderRadius: 5,
                    barPercentage: 0.48
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: true, position: 'top', labels: { color: 'var(--text-primary)', boxWidth: 10 } },
                tooltip: {
                    callbacks: {
                        label: (c: any) => `${c.dataset.label}: ${formatLsegScore(c.parsed.y)} / 5`
                    }
                }
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: 'var(--text-primary)' } },
                y: {
                    min: 0,
                    max: 5,
                    ticks: { stepSize: 1, color: 'var(--text-secondary)' },
                    grid: { color: 'rgba(150,150,150,0.1)' }
                }
            }
        }
    });
}

function renderEsgTab() {
    const container = document.getElementById('esg-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby wyświetlić analizę ESG (LSEG + ISS + KnowESG).
            </div>`;
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();

    if (esgLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 64px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 22px; margin-bottom: 10px; display: block; color: var(--accent-color, #2962FF);"></i>
                Pobieranie danych LSEG Sustainability Ratings, ISS Governance i KnowESG dla <strong>${escapeEsgHtml(tk)}</strong>...
            </div>`;
        return;
    }

    const d = currentEsgData;
    if (!d) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Brak danych ESG dla <strong>${escapeEsgHtml(tk)}</strong>.
            </div>`;
        return;
    }

    const lseg = d.lseg || {};
    const iss = d.issGovernance || {};
    const know = d.knowEsg || {};

    const mainLsegScore = lseg.combinedScore ?? lseg.esgScore ?? null;
    const mainLsegColor = getLsegScoreColor(mainLsegScore);

    // Przycisk pobrania raportu ESG (KnowESG PDF lub awaryjne wyszukiwanie PDF)
    const fallbackReportSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(
        `"${d.companyName}" "sustainability report" OR "ESG report" filetype:pdf`
    )}`;
    const reportHref = know.reportUrl || fallbackReportSearchUrl;
    const reportBtnLabel = know.reportUrl ? `Download ${d.ticker} ESG Report` : `Szukaj raportu ESG (PDF)`;

    // Paski ISS Governance QualityScore (1-10)
    const issMetrics = [
        { label: 'Audit Risk', val: iss.auditRisk, hint: 'Jakość audytu i ryzyko księgowe' },
        { label: 'Board Risk', val: iss.boardRisk, hint: 'Niezależność i skład rady nadzorczej' },
        { label: 'Compensation Risk', val: iss.compensationRisk, hint: 'Powiązanie premii zarządu z wynikami' },
        { label: 'Shareholder Rights', val: iss.shareHolderRightsRisk, hint: 'Prawa głosu, klasy akcji, przejęcia' }
    ];

    const issBarsHtml = iss.available
        ? issMetrics
              .map((m) => {
                  const pct = m.val != null ? Math.min(100, (m.val / 10) * 100) : 0;
                  const col = getIssRiskColor(m.val);
                  return `
                    <div style="display: flex; flex-direction: column; gap: 4px;" title="${m.hint}">
                        <div style="display: flex; justify-content: space-between; font-size: 12px;">
                            <span style="color: var(--text-primary);">${m.label}</span>
                            <strong style="color: ${col};">${m.val != null ? `${m.val} / 10` : '—'}</strong>
                        </div>
                        <div style="height: 7px; border-radius: 4px; background: rgba(150,150,150,0.16); overflow: hidden;">
                            <div style="width: ${pct}%; height: 100%; background: ${col}; border-radius: 4px;"></div>
                        </div>
                    </div>`;
              })
              .join('')
        : `<div style="font-size: 12px; color: var(--text-secondary);">Brak oceny ISS Governance QualityScore dla tej spółki.</div>`;

    // Podkategorie LSEG (np. Emissions, Resource Use, Workforce, Shareholders...)
    const lsegCategories: any[] = Array.isArray(lseg.categories) ? lseg.categories : [];
    const pillarSections = [
        { key: 'E', title: 'Environmental', score: lseg.environmental, color: '#00897B' },
        { key: 'S', title: 'Social', score: lseg.social, color: '#448AFF' },
        { key: 'G', title: 'Governance', score: lseg.governance, color: '#7E57C2' }
    ];

    const lsegBreakdownHtml = pillarSections
        .map((sec) => {
            const items = lsegCategories.filter((c: any) => c.pillar === sec.key);
            if (sec.score == null && items.length === 0) return '';

            return `
                <div style="border-top: 1px solid var(--border-color); padding-top: 10px; display: flex; flex-direction: column; gap: 6px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <div style="display: flex; align-items: center; gap: 7px;">
                            <span style="width: 10px; height: 10px; border-radius: 3px; background: ${sec.color}; display: inline-block;"></span>
                            <strong style="font-size: 13px; color: var(--text-primary);">${sec.title}</strong>
                        </div>
                        <strong style="font-size: 14px; color: ${sec.color};">${formatLsegScore(sec.score)} <span style="font-size: 11px; color: var(--text-secondary); font-weight: 400;">/ 5</span></strong>
                    </div>
                    ${items
                        .map((it: any) => {
                            const pct = Math.min(100, (Number(it.score) / 5) * 100);
                            return `
                                <div style="display: grid; grid-template-columns: 1fr 90px 30px; align-items: center; gap: 8px; font-size: 12px; padding-left: 17px;">
                                    <span style="color: var(--text-secondary);">${escapeEsgHtml(it.name)}</span>
                                    <div style="height: 6px; border-radius: 3px; background: rgba(150,150,150,0.16); overflow: hidden;">
                                        <div style="width: ${pct}%; height: 100%; background: ${sec.color}; opacity: 0.85; border-radius: 3px;"></div>
                                    </div>
                                    <strong style="text-align: right; color: var(--text-primary);">${formatLsegScore(it.score)}</strong>
                                </div>`;
                        })
                        .join('')}
                </div>`;
        })
        .filter(Boolean)
        .join('');


    // Sekcja Key Insights (KnowESG)
    const insightsList: string[] = Array.isArray(know.keyInsights) ? know.keyInsights : [];
    const keyInsightsHtml =
        insightsList.length > 0
            ? `<div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-left: 3px solid #448AFF; border-radius: 8px; padding: 14px 16px; display: flex; flex-direction: column; gap: 10px;">
                   <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                       <h3 style="margin: 0; font-size: 14px; color: var(--text-primary);">
                           <i class="fa-solid fa-lightbulb" style="color: #FFB300; margin-right: 6px;"></i>Key Insights (KnowESG)
                       </h3>
                       ${know.reportUrl ? `
                       <button class="esg-open-inapp" data-url="${escapeEsgHtml(know.reportUrl)}" data-title="${escapeEsgHtml(`${d.ticker} ESG Report`)}"
                           style="background: none; border: none; padding: 0; cursor: pointer; color: #448AFF; font-size: 12px; font-weight: 600;">
                           <i class="fa-solid fa-file-arrow-down" style="margin-right: 5px;"></i>${escapeEsgHtml(know.reportLabel || 'Download ESG Report')} ↗
                       </button>` : ''}
                   </div>
                   <div style="display: flex; flex-direction: column; gap: 8px; font-size: 13px; color: var(--text-primary); line-height: 1.5;">
                       ${insightsList
                           .map(
                               (item) => `
                               <div style="display: flex; align-items: flex-start; gap: 8px;">
                                   <span style="color: #448AFF; font-weight: 700; flex-shrink: 0;">•</span>
                                   <span>${escapeEsgHtml(item)}</span>
                               </div>`
                           )
                           .join('')}
                   </div>
               </div>`
            : '';

    // Tabela Peers (ISS Governance QualityScore + P/E)
    const allPeerRows = [
        {
            isMain: true,
            ticker: d.ticker,
            name: d.companyName,
            pe: d.pe,
            issOverallRisk: iss.overallRisk,
            auditRisk: iss.auditRisk,
            boardRisk: iss.boardRisk,
            compensationRisk: iss.compensationRisk,
            shareHolderRightsRisk: iss.shareHolderRightsRisk
        },
        ...(d.peers || []).map((p: any) => ({ ...p, isMain: false }))
    ];

    const fmtIssCell = (val: number | null) =>
        val != null
            ? `<span style="color: ${getIssRiskColor(val)}; font-weight: 600;">${val}/10</span>`
            : '<span style="color: var(--text-secondary);">—</span>';

    const peerRowsHtml = allPeerRows
        .map((p: any) => {
            const rowStyle = p.isMain
                ? 'background: rgba(41, 98, 255, 0.12); font-weight: 600;'
                : 'cursor: pointer;';
            const clickAttr = p.isMain
                ? ''
                : `onclick="window.openScreenerTicker('${escapeEsgHtml(p.ticker)}', 'overview')"`;

            return `
                <tr class="row-normal" style="${rowStyle}" ${clickAttr}>
                    <td style="text-align: left;">
                        <span style="font-weight: 700; color: ${p.isMain ? '#448AFF' : 'var(--text-primary)'};">${escapeEsgHtml(p.ticker)}</span>
                        <span style="font-size: 11px; color: var(--text-secondary); margin-left: 6px;">${escapeEsgHtml(p.name)}</span>
                    </td>
                    <td style="text-align: right;">${fmtIssCell(p.issOverallRisk)}</td>
                    <td style="text-align: right;">${fmtIssCell(p.auditRisk)}</td>
                    <td style="text-align: right;">${fmtIssCell(p.boardRisk)}</td>
                    <td style="text-align: right;">${fmtIssCell(p.compensationRisk)}</td>
                    <td style="text-align: right;">${fmtIssCell(p.shareHolderRightsRisk)}</td>
                    <td style="text-align: right;">${p.pe != null ? p.pe.toFixed(1) : '—'}</td>
                </tr>`;
        })
        .join('');

    // Tabela kadry zarządzającej (Governance - wynagrodzenia)
    const officersHtml =
        (d.officers || []).length === 0
            ? `<tr><td colspan="4" style="text-align: center; padding: 20px; color: var(--text-secondary);">Brak danych o wynagrodzeniach zarządu.</td></tr>`
            : d.officers
                  .map(
                      (o: any) => `
                    <tr class="row-normal">
                        <td style="text-align: left; font-weight: 600; color: var(--text-primary);">${escapeEsgHtml(o.name)}</td>
                        <td style="text-align: left; color: var(--text-secondary); font-size: 12px;">${escapeEsgHtml(o.title)}</td>
                        <td style="text-align: right; color: var(--text-secondary);">${o.age ?? '—'}</td>
                        <td style="text-align: right; font-weight: 600; color: var(--text-primary);">${o.totalPay != null ? formatUsdCompact(o.totalPay) : '—'}</td>
                    </tr>`
                  )
                  .join('');

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 18px;">
            <!-- Nagłówek + przyciski raportów -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 12px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                        ESG &amp; Governance Analysis · <span style="color: var(--text-secondary); font-weight: 500;">${escapeEsgHtml(d.companyName)}</span>
                    </h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        ${escapeEsgHtml(d.sector)} · ${escapeEsgHtml(d.industry)}
                        ${lseg.industryName ? ` · LSEG: ${escapeEsgHtml(lseg.industryName)}` : ''}
                        ${lseg.fiscalYear ? ` · ${escapeEsgHtml(lseg.fiscalYear)}` : ''}
                    </div>
                </div>

                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <button class="esg-open-inapp" data-url="${escapeEsgHtml(reportHref)}" data-title="${escapeEsgHtml(`${d.ticker} ESG Report`)}"
                        style="border: none; cursor: pointer; background: var(--accent-color, #2962FF); color: #fff; border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 600;">
                        <i class="fa-solid fa-file-pdf" style="margin-right: 6px;"></i>${escapeEsgHtml(reportBtnLabel)}
                    </button>
                    ${d.secProxy ? `
                    <button class="toggle-btn esg-open-inapp" data-url="${escapeEsgHtml(d.secProxy.url)}" data-title="${escapeEsgHtml(`${d.ticker} SEC ${d.secProxy.form}`)}"
                        style="font-size: 12px; padding: 6px 12px; cursor: pointer;">
                        <i class="fa-solid fa-scale-balanced" style="margin-right: 5px;"></i>SEC ${escapeEsgHtml(d.secProxy.form)} (${escapeEsgHtml(d.secProxy.filingDate)})
                    </button>` : ''}
                    <a href="${escapeEsgHtml(lseg.url)}" target="_blank" class="toggle-btn" style="text-decoration: none; font-size: 12px; padding: 6px 12px;">
                        LSEG Finder <i class="fa-solid fa-arrow-up-right-from-square" style="margin-left: 4px; font-size: 10px;"></i>
                    </a>
                    <a href="${escapeEsgHtml(know.pageUrl)}" target="_blank" class="toggle-btn" style="text-decoration: none; font-size: 12px; padding: 6px 12px;">
                        KnowESG <i class="fa-solid fa-arrow-up-right-from-square" style="margin-left: 4px; font-size: 10px;"></i>
                    </a>
                    <button id="esg-refresh-btn" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                        <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                    </button>
                </div>
            </div>

            <!-- 4 GÓRNE KARTY KPI (LSEG + ISS GOVERNANCE) -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px;">
                <!-- Karta 1: LSEG Combined / Overall ESG Score -->
<!-- Karta 1: LSEG ESG Score (0-5) -->
<div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; gap: 6px;">
    <div style="display: flex; justify-content: space-between; align-items: center;">
        <span style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">LSEG ESG Score</span>
        <a href="${escapeEsgHtml(lseg.url)}" target="_blank" style="color: #448AFF; font-size: 11px; text-decoration: none;">LSEG ↗</a>
    </div>
    <div style="display: flex; align-items: baseline; gap: 8px;">
        <span style="font-size: 26px; font-weight: 800; color: ${mainLsegColor};">
            ${lseg.esgScore != null ? `${formatLsegScore(lseg.esgScore)}<span style="font-size: 13px; color: var(--text-secondary); font-weight: 500;"> / 5</span>` : '—'}
        </span>
        ${lseg.tier ? `<span style="background: rgba(68,138,255,0.14); color: ${mainLsegColor}; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">${escapeEsgHtml(lseg.tier)}</span>` : ''}
    </div>
    <div style="font-size: 11px; color: var(--text-secondary);">
        Skala LSEG 0–5 (0 Not engaging · 5 Leading)
    </div>
    <div style="display: flex; gap: 6px; margin-top: auto; padding-top: 4px;">
        <input id="esg-lseg-query-input" type="text" value="${escapeEsgHtml(lseg.queryUsed || d.companyName)}" placeholder="Nazwa w LSEG..."
            style="flex: 1; min-width: 0; padding: 3px 7px; border-radius: 4px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 11px;">
        <button id="esg-lseg-query-btn" class="toggle-btn" style="font-size: 11px; padding: 3px 8px;">Szukaj</button>
    </div>
</div>

<!-- Karta 2: LSEG Filary E / S / G -->
<div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; gap: 8px;">
    <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">LSEG Filary (E / S / G)</div>
    <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; text-align: center; margin-top: 2px;">
        <div>
            <div style="font-size: 11px; color: var(--text-secondary);">Env</div>
            <div style="font-size: 21px; font-weight: 800; color: #00897B;">${formatLsegScore(lseg.environmental)}</div>
        </div>
        <div>
            <div style="font-size: 11px; color: var(--text-secondary);">Soc</div>
            <div style="font-size: 21px; font-weight: 800; color: #448AFF;">${formatLsegScore(lseg.social)}</div>
        </div>
        <div>
            <div style="font-size: 11px; color: var(--text-secondary);">Gov</div>
            <div style="font-size: 21px; font-weight: 800; color: #7E57C2;">${formatLsegScore(lseg.governance)}</div>
        </div>
    </div>
    <div style="font-size: 11px; color: var(--text-secondary); margin-top: auto;">
        Średnie sekcji w skali 0–5 (wyżej = lepiej)
    </div>
</div>

<!-- Karta 3: LSEG Industry Rank -->
<div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; gap: 6px;">
    <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">LSEG Industry Rank</div>
    <div style="font-size: 22px; font-weight: 800; color: var(--text-primary); margin-top: 2px;">
        ${lseg.industryRank ? escapeEsgHtml(lseg.industryRank) : '—'}
    </div>
    <div style="font-size: 11px; color: var(--text-secondary); margin-top: auto;">
        ${lseg.industryName ? escapeEsgHtml(lseg.industryName) : 'Pozycja w grupie branżowej TRBC'}
    </div>
</div>


                <!-- Karta 4: ISS Governance QualityScore -->
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px; display: flex; flex-direction: column; gap: 6px;">
                    <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">ISS Governance Risk</div>
                    <div style="font-size: 24px; font-weight: 800; color: ${getIssRiskColor(iss.overallRisk)};">
                        ${iss.overallRisk != null ? `${iss.overallRisk}<span style="font-size: 13px; color: var(--text-secondary); font-weight: 500;"> / 10</span>` : '—'}
                    </div>
                    <div style="font-size: 11px; color: var(--text-secondary);">
                        1 = wzorowy ład · 10 = wysokie ryzyko
                    </div>
                    <div style="font-size: 11px; color: var(--text-secondary); margin-top: auto;">
                        Audyt: <strong>${iss.auditRisk ?? '—'}</strong> · Zarząd: <strong>${iss.boardRisk ?? '—'}</strong> · Płace: <strong>${iss.compensationRisk ?? '—'}</strong>
                    </div>
                </div>
            </div>

            ${keyInsightsHtml}

            <!-- ŚRODKOWY PANEL 2-KOLUMNOWY: WYKRES LSEG (E/S/G) + ISS GOVERNANCE QUALITYSCORE -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px;">
                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <h3 style="margin: 0; font-size: 14px; color: var(--text-primary);">LSEG Rozbicie na filary (E / S / G)</h3>
                        <span style="font-size: 11px; color: var(--text-secondary);">0–5 (wyżej = lepiej)</span>
                    </div>
                    <div style="height: 220px; width: 100%; position: relative;">
                        <canvas id="esg-pillars-chart"></canvas>
                    </div>
                    ${lsegBreakdownHtml}
                </div>

                <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 12px;">
                    <div style="display: flex; justify-content: space-between; align-items: center;">
                        <h3 style="margin: 0; font-size: 14px; color: var(--text-primary);">Ład korporacyjny (ISS QualityScore)</h3>
                        <span style="font-size: 11px; color: var(--text-secondary);">1–10 (niżej = bezpieczniej)</span>
                    </div>
                    <div style="display: flex; flex-direction: column; gap: 12px;">
                        ${issBarsHtml}
                    </div>
                </div>
            </div>

            <!-- PEER BENCHMARK GOVERNANCE vs WYCENA -->
            <div style="display: flex; flex-direction: column; gap: 8px;">
                <h3 style="margin: 0; font-size: 15px; color: var(--text-primary);">Porównanie ładu korporacyjnego w grupie porównawczej (Peers)</h3>
                <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                    <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                        <thead>
                            <tr>
                                <th style="text-align: left;">Spółka</th>
                                <th style="text-align: right;">ISS Overall</th>
                                <th style="text-align: right;">Audit</th>
                                <th style="text-align: right;">Board</th>
                                <th style="text-align: right;">Compensation</th>
                                <th style="text-align: right;">Shareholder Rights</th>
                                <th style="text-align: right;">P/E</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${peerRowsHtml}
                        </tbody>
                    </table>
                </div>
            </div>

            <!-- WYNAGRODZENIA ZARZĄDU (GOVERNANCE) -->
            <div style="display: flex; flex-direction: column; gap: 8px;">
                <h3 style="margin: 0; font-size: 15px; color: var(--text-primary);">Kluczowa kadra zarządzająca i wynagrodzenia (Governance)</h3>
                <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                    <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                        <thead>
                            <tr>
                                <th style="text-align: left;">Imię i nazwisko</th>
                                <th style="text-align: left;">Stanowisko</th>
                                <th style="text-align: right;">Wiek</th>
                                <th style="text-align: right;">Total Pay</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${officersHtml}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    `;

    renderEsgPillarChart(d);

    document.getElementById('esg-refresh-btn')?.addEventListener('click', () => {
        loadAndRenderEsgTab(true);
    });

    container.querySelectorAll('.esg-open-inapp').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            if (el.dataset.url) openInAppDoc(el.dataset.url, el.dataset.title);
        });
    });


    const triggerLsegCustomSearch = () => {
        const qVal = (document.getElementById('esg-lseg-query-input') as HTMLInputElement)?.value.trim();
        if (qVal) loadAndRenderEsgTab(true, qVal);
    };

    document.getElementById('esg-lseg-query-btn')?.addEventListener('click', triggerLsegCustomSearch);
    document.getElementById('esg-lseg-query-input')?.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter') triggerLsegCustomSearch();
    });
}



// ==========================================
// --- MODUŁ NEWS (COMPANY CN + TOP NEWS) ---
// ==========================================

let currentCompanyNewsFull: any[] | null = null;
let companyNewsLoadedTicker: string | null = null;
let companyNewsLoading = false;
let companyNewsProviderFilter: 'ALL' | 'Yahoo' | 'Google News' | 'Bing' | 'Nasdaq' | 'Seeking Alpha' = 'ALL';
let companyNewsSearch = '';

let currentTopNews: any[] | null = null;
let topNewsLoading = false;
let topNewsSearch = '';
let topNewsPaused = false;
let topNewsCategoryFilter: 'ALL' | 'Deals' | 'ESG' | 'Finance' | 'Eco & Gov' | 'Tech' = 'ALL';

function escapeNewsHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatTerminalNewsTime(iso: string): string {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    const now = new Date();
    const isToday =
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth() &&
        d.getDate() === now.getDate();

    if (isToday) {
        return d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
}

function getTerminalNewsCSS(): string {
    return `
    <style>
        .bbg-news-wrap {
            background: var(--bg-color);
            overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        }
        .bbg-news-toolbar {
            display: flex;
            align-items: center;
            gap: 8px;
            flex-wrap: wrap;
            padding: 8px 10px;
            border-bottom: 1px solid var(--border-color, #2a2e39);
            background: rgba(150, 150, 150, 0.04);
        }
        .bbg-narrow-input {
            background: rgba(255, 179, 0, 0.14);
            border: 1px solid rgba(255, 179, 0, 0.45);
            color: var(--text-primary);
            padding: 4px 8px;
            border-radius: 4px;
            font-size: 12px;
            width: 210px;
            outline: none;
        }
        .bbg-narrow-input::placeholder {
            color: var(--orange);
            opacity: 0.85;
        }
        .bbg-sec-header {
            padding: 6px 12px;
            font-size: 12px;
            font-weight: 700;
            color: var(--text-primary);
            background: rgba(150, 150, 150, 0.08);
            border-top: 1px solid var(--border-color, #2a2e39);
            border-bottom: 1px solid var(--border-color, #2a2e39);
            letter-spacing: 0.2px;
        }
        .bbg-news-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12.5px;
        }
        .bbg-news-row {
            border-bottom: 1px solid rgba(150, 150, 150, 0.08);
            cursor: pointer;
            transition: background-color 0.1s;
        }
        .bbg-news-row:hover {
            background: rgba(255, 179, 0, 0.09);
        }
        .bbg-news-row td {
            padding: 5px 8px;
            vertical-align: middle;
        }
        .bbg-col-idx {
            width: 34px;
            text-align: right;
            color: var(--text-secondary);
            font-variant-numeric: tabular-nums;
            font-size: 11px;
            padding-right: 4px !important;
        }
        .bbg-col-title {
            color: var(--orange);
            font-weight: 500;
            line-height: 1.3;
        }
        .bbg-news-row:hover .bbg-col-title {
            text-decoration: underline;
        }
        .bbg-col-src {
            width: 72px;
            text-align: right;
            color: var(--orange);
            font-weight: 700;
            font-size: 11px;
            white-space: nowrap;
        }
        .bbg-col-time {
            width: 58px;
            text-align: right;
            color: var(--text-secondary);
            font-variant-numeric: tabular-nums;
            font-size: 11.5px;
            white-space: nowrap;
            padding-right: 12px !important;
        }
        .bbg-footer-bar {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
            padding: 7px 12px;
            border-top: 1px solid var(--border-color, #2a2e39);
            background: rgba(150, 150, 150, 0.05);
            font-size: 11.5px;
            color: var(--text-secondary);
        }
    </style>
    `;
}

function renderTerminalNewsRows(items: any[], startIndex = 1): string {
    if (!items || items.length === 0) {
        return `<tr><td colspan="4" style="padding: 18px; text-align: center; color: var(--text-secondary); font-size: 12px;">Brak wiadomości spełniających kryteria.</td></tr>`;
    }

    return items
        .map((item, i) => {
            const idx = startIndex + i;
            const timeStr = formatTerminalNewsTime(item.publishedIso);
            const fullDateTip = `${item.publisher} (${item.provider}) · ${new Date(item.publishedIso).toLocaleString('pl-PL')}`;

            return `
                <tr class="bbg-news-row" data-news-id="${escapeNewsHtml(item.id)}" data-news-url="${escapeNewsHtml(item.link)}" title="${escapeNewsHtml(fullDateTip)}">
                    <td class="bbg-col-idx">${idx})</td>
                    <td class="bbg-col-title">${escapeNewsHtml(item.title)}</td>
                    <td class="bbg-col-src">${escapeNewsHtml(item.sourceCode)}</td>
                    <td class="bbg-col-time">${escapeNewsHtml(timeStr)}</td>
                </tr>`;

        })
        .join('');
}

// ------------------------------------------
// 1. ZAKŁADKA COMPANY NEWS (CN)
// ------------------------------------------

async function loadAndRenderNewsTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderNewsTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && companyNewsLoadedTicker === tk && currentCompanyNewsFull) {
        renderNewsTab();
        return;
    }

    companyNewsLoading = true;
    renderNewsTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getCompanyNewsFull
            ? await api.getCompanyNewsFull({
                  ticker: tk,
                  companyName: currentQuoteInfo?.name || tk,
                  forceRefresh
              })
            : [];

        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentCompanyNewsFull = Array.isArray(res) ? res : [];
            companyNewsLoadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania Company News:', err);
        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentCompanyNewsFull = [];
        }
    } finally {
        companyNewsLoading = false;
        if (currentMainTab === 'news') renderNewsTab();
    }
}

function renderNewsTab() {
    const container = document.getElementById('news-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby wyświetlić jej wiadomości (CN).
            </div>`;
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();

    if (companyNewsLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Pobieranie wiadomości z Yahoo, Google News, Seeking Alpha i Finviz dla <strong>${escapeNewsHtml(tk)}</strong>...
            </div>`;
        return;
    }

    const all = currentCompanyNewsFull || [];
    const counts = {
        ALL: all.length,
        Yahoo: all.filter(x => x.provider === 'Yahoo').length,
        'Google News': all.filter(x => x.provider === 'Google News').length,
        Bing: all.filter(x => x.provider === 'Bing').length,
        Nasdaq: all.filter(x => x.provider === 'Nasdaq').length,
        'Seeking Alpha': all.filter(x => x.provider === 'Seeking Alpha').length
    };


    const q = companyNewsSearch.trim().toLowerCase();
    const filtered = all.filter(item => {
        if (companyNewsProviderFilter !== 'ALL' && item.provider !== companyNewsProviderFilter) return false;
        if (q) {
            const hay = `${item.title} ${item.publisher} ${item.sourceCode}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    });

    const providers: (keyof typeof counts)[] = ['ALL', 'Yahoo', 'Google News', 'Bing', 'Nasdaq', 'Seeking Alpha'];

    const filterBtns = providers
        .map(p => `
            <button class="toggle-btn cn-prov-btn ${companyNewsProviderFilter === p ? 'active' : ''}" data-prov="${p}" style="font-size: 11px; padding: 4px 9px;">
                ${p === 'ALL' ? 'All Sources' : p} (${counts[p]})
            </button>
        `)
        .join('');

    container.innerHTML = `
        ${getTerminalNewsCSS()}
        <div style="display: flex; flex-direction: column; gap: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <div>
                    <h2 style="margin: 0; font-size: 17px; color: var(--text-primary);">
                        Company News (CN) · <span style="color: var(--text-secondary); font-weight: 500;">${escapeNewsHtml(currentQuoteInfo?.name || tk)}</span>
                    </h2>
                </div>
                <button id="cn-refresh-btn" class="toggle-btn" style="font-size: 11.5px; padding: 5px 10px;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                </button>
            </div>

            <div class="bbg-news-wrap">
                <div class="bbg-news-toolbar">
                    <input id="cn-narrow-input" class="bbg-narrow-input" type="text" value="${escapeNewsHtml(companyNewsSearch)}" placeholder="<Narrow> filtruj tytuł / źródło..." />
                    <div style="display: flex; gap: 5px; flex-wrap: wrap;">${filterBtns}</div>
                    <span style="margin-left: auto; font-size: 11px; color: var(--text-secondary);">
                        Wyświetlono: <strong style="color: var(--text-primary);">${filtered.length}</strong>
                    </span>
                </div>

                <div class="bbg-sec-header">Latest Stories for ${escapeNewsHtml(tk)}</div>
                <table class="bbg-news-table">
                    <tbody>
                        ${renderTerminalNewsRows(filtered.slice(0, 100), 1)}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    container.querySelectorAll('.bbg-news-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const id = (e.currentTarget as HTMLElement).dataset.newsId;
            const item = all.find(x => x.id === id);
            if (item) openNewsPreviewModal(item);
        });
    });


    container.querySelectorAll('.cn-prov-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            companyNewsProviderFilter = (e.currentTarget as HTMLElement).dataset.prov as any;
            renderNewsTab();
        });
    });

    document.getElementById('cn-refresh-btn')?.addEventListener('click', () => loadAndRenderNewsTab(true));

    const inp = document.getElementById('cn-narrow-input') as HTMLInputElement | null;
    inp?.addEventListener('input', (e) => {
        companyNewsSearch = (e.currentTarget as HTMLInputElement).value;
        renderNewsTab();
        const fresh = document.getElementById('cn-narrow-input') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });
}

// ------------------------------------------
// 2. ZAKŁADKA TOP NEWS (OGÓLNA — STYL TOP)
// ------------------------------------------

async function loadAndRenderTopNewsTab(forceRefresh = false) {
    if (!forceRefresh && currentTopNews && currentTopNews.length > 0) {
        renderTopNewsTab();
        return;
    }
    if (topNewsPaused && !forceRefresh) {
        renderTopNewsTab();
        return;
    }

    topNewsLoading = true;
    renderTopNewsTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getTopNews ? await api.getTopNews(forceRefresh) : [];
        currentTopNews = Array.isArray(res) ? res : [];
    } catch (err) {
        console.error('Błąd ładowania Top News:', err);
        currentTopNews = [];
    } finally {
        topNewsLoading = false;
        if (currentMainTab === 'topnews') renderTopNewsTab();
    }
}

function renderTopNewsTab() {
    const container = document.getElementById('topnews-container');
    if (!container) return;

    if (topNewsLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Ładowanie globalnego strumienia Top News (CNBC, MarketWatch, Google News, Seeking Alpha)...
            </div>`;
        return;
    }

    const all = currentTopNews || [];
    const q = topNewsSearch.trim().toLowerCase();

    const matchesFilter = (item: any) => {
        if (topNewsCategoryFilter !== 'ALL') {
            const cats: string[] = item.categories || [];
            if (!cats.includes(topNewsCategoryFilter)) return false;
        }
        if (q) {
            const hay = `${item.title} ${item.publisher} ${item.sourceCode}`.toLowerCase();
            if (!hay.includes(q)) return false;
        }
        return true;
    };

    const filtered = all.filter(matchesFilter);

    const topStories = filtered.filter(x => x.section === 'top').slice(0, 10);
    const featuredStories = filtered.filter(x => x.section === 'featured').slice(0, 14);
    const opinionStories = filtered.filter(x => x.section === 'opinion').slice(0, 12);

    const startFeatured = topStories.length + 1;
    const startOpinion = startFeatured + featuredStories.length;

    const categories: (typeof topNewsCategoryFilter)[] = ['ALL', 'Deals', 'ESG', 'Finance', 'Eco & Gov', 'Tech'];
    const catBtns = categories
        .map(cat => `
            <button class="toggle-btn top-cat-btn ${topNewsCategoryFilter === cat ? 'active' : ''}" data-cat="${cat}" style="font-size: 11px; padding: 3px 9px;">
                ${cat === 'ALL' ? 'All Stories' : cat}
            </button>
        `)
        .join('');

    container.innerHTML = `
        ${getTerminalNewsCSS()}
        <div style="display: flex; flex-direction: column; gap: 12px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px;">
                <div style="display: flex; gap: 6px;">
                    <button id="top-pause-btn" class="toggle-btn ${topNewsPaused ? 'active' : ''}" style="font-size: 11.5px; padding: 5px 10px;">
                        <i class="fa-solid ${topNewsPaused ? 'fa-play' : 'fa-pause'}" style="margin-right: 5px;"></i>${topNewsPaused ? 'Resume' : 'Pause'}
                    </button>
                    <button id="top-refresh-btn" class="toggle-btn" style="font-size: 11.5px; padding: 5px 10px;">
                        <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                    </button>
                </div>
            </div>

            <div class="bbg-news-wrap">
                <div class="bbg-news-toolbar">
                    <input id="top-narrow-input" class="bbg-narrow-input" type="text" value="${escapeNewsHtml(topNewsSearch)}" placeholder="<Narrow> szukaj w nagłówkach..." />
                    <div style="display: flex; gap: 5px; flex-wrap: wrap;">${catBtns}</div>
                </div>

                <div class="bbg-sec-header">Top Stories · Global Markets</div>
                <table class="bbg-news-table">
                    <tbody>${renderTerminalNewsRows(topStories, 1)}</tbody>
                </table>

                <div class="bbg-sec-header">Featured Stories · Markets, Macro &amp; Tech</div>
                <table class="bbg-news-table">
                    <tbody>${renderTerminalNewsRows(featuredStories, startFeatured)}</tbody>
                </table>

                <div class="bbg-sec-header">Opinion, Research &amp; Analysis</div>
                <table class="bbg-news-table">
                    <tbody>${renderTerminalNewsRows(opinionStories, startOpinion)}</tbody>
                </table>

                <div class="bbg-footer-bar">
                    <span>Źródła: <strong>CNBC</strong> · <strong>MarketWatch</strong> · <strong>Google News</strong> · <strong>Seeking Alpha</strong></span>
                    <span style="margin-left: auto;">Łącznie w buforze: <strong>${filtered.length}</strong></span>
                </div>
            </div>
        </div>
    `;

    container.querySelectorAll('.bbg-news-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const id = (e.currentTarget as HTMLElement).dataset.newsId;
            const item = all.find(x => x.id === id);
            if (item) openNewsPreviewModal(item);
        });
    });


    container.querySelectorAll('.top-cat-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            topNewsCategoryFilter = (e.currentTarget as HTMLElement).dataset.cat as any;
            renderTopNewsTab();
        });
    });

    document.getElementById('top-pause-btn')?.addEventListener('click', () => {
        topNewsPaused = !topNewsPaused;
        renderTopNewsTab();
    });

    document.getElementById('top-refresh-btn')?.addEventListener('click', () => loadAndRenderTopNewsTab(true));

    const inp = document.getElementById('top-narrow-input') as HTMLInputElement | null;
    inp?.addEventListener('input', (e) => {
        topNewsSearch = (e.currentTarget as HTMLInputElement).value;
        renderTopNewsTab();
        const fresh = document.getElementById('top-narrow-input') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });
}

// ==========================================
// --- READER MODAL (PODGLĄD ARTYKUŁU) ---
// ==========================================

let activeNewsPreviewReqId = 0;

function closeNewsPreviewModal() {
    document.getElementById('news-reader-modal-bg')?.remove();
}

async function openNewsPreviewModal(item: any) {
    closeNewsPreviewModal();
    const reqId = ++activeNewsPreviewReqId;

    const fullDate = new Date(item.publishedIso).toLocaleString('pl-PL', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });

    const modalBg = document.createElement('div');
    modalBg.id = 'news-reader-modal-bg';
    modalBg.style.cssText =
        'position: fixed; inset: 0; background: rgba(0, 0, 0, 0.68); z-index: 10000; display: flex; align-items: center; justify-content: center; padding: 24px;';

    modalBg.innerHTML = `
        <div id="news-reader-card" style="background: var(--bg-color, #131722); border: 1px solid var(--border-color, #2a2e39); border-radius: 10px; width: 780px; max-width: 94vw; max-height: 86vh; display: flex; flex-direction: column; overflow: hidden; box-shadow: 0 18px 48px rgba(0,0,0,0.55);">
            <!-- Górny pasek narzędzi -->
            <div style="display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--border-color, #2a2e39); background: var(--bg-secondary, rgba(150,150,150,0.06));">
                <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0;">
                    <span style="background: rgba(255,138,101,0.18); color: #FF8A65; padding: 2px 7px; border-radius: 4px; font-size: 11px; font-weight: 700;">
                        ${escapeNewsHtml(item.sourceCode || 'NEWS')}
                    </span>
                    <span style="font-size: 12px; font-weight: 600; color: var(--text-primary);">
                        ${escapeNewsHtml(item.publisher || item.provider || '')}
                    </span>
                    <span style="font-size: 11.5px; color: var(--text-secondary);">
                        · ${escapeNewsHtml(fullDate)}
                    </span>
                </div>

                <div style="display: flex; align-items: center; gap: 8px; flex-shrink: 0;">
                    <button id="news-reader-open-orig" style="background: var(--accent-color, #2962FF); color: #fff; border: none; border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;">
                        Otwórz oryginał <i class="fa-solid fa-arrow-up-right-from-square" style="font-size: 10px;"></i>
                    </button>
                    <button id="news-reader-close" title="Zamknij (Esc)" style="background: none; border: 1px solid var(--border-color); color: var(--text-secondary); border-radius: 6px; width: 30px; height: 30px; cursor: pointer; font-size: 14px;">
                        ✕
                    </button>
                </div>
            </div>
                        <!-- Pasek wyszukiwania w artykule -->
            <div style="display: flex; align-items: center; gap: 6px; padding: 7px 16px; border-bottom: 1px solid var(--border-color, #2a2e39); background: rgba(150,150,150,0.03);">
                <i class="fa-solid fa-magnifying-glass" style="font-size: 11px; color: var(--text-secondary);"></i>
                <input id="news-reader-find-input" type="text" placeholder="Szukaj w artykule (Cmd/Ctrl+F)..."
                    style="flex: 1; padding: 4px 8px; border-radius: 5px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none;" />
                <span id="news-reader-find-count" style="font-size: 11px; color: var(--text-secondary); min-width: 44px; text-align: center;"></span>
                <button id="news-reader-find-prev" class="toggle-btn" style="font-size: 10px; padding: 3px 7px;" title="Poprzedni">▲</button>
                <button id="news-reader-find-next" class="toggle-btn" style="font-size: 10px; padding: 3px 7px;" title="Następny">▼</button>
                <button id="news-reader-find-clear" class="toggle-btn" style="font-size: 10px; padding: 3px 7px;" title="Wyczyść">✕</button>
            </div>


            <!-- Treść artykułu -->
            <div id="news-reader-body" style="padding: 20px 24px; overflow-y: auto; flex: 1; line-height: 1.65; color: var(--text-primary);">
                <h2 style="margin: 0 0 14px 0; font-size: 20px; line-height: 1.35; color: #FFB300;">
                    ${escapeNewsHtml(item.title)}
                </h2>
                <div style="padding: 36px 0; text-align: center; color: var(--text-secondary); font-size: 13px;">
                    <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                    Pobieranie pełnej treści artykułu...
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modalBg);

    let resolvedUrl = item.link;

    const openOriginal = () => {
        if (resolvedUrl) window.open(resolvedUrl, '_blank');
    };

    const onEsc = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
            closeNewsPreviewModal();
            document.removeEventListener('keydown', onEsc);
        }
    };
    document.addEventListener('keydown', onEsc);

    modalBg.addEventListener('click', (e) => {
        if (e.target === modalBg) {
            closeNewsPreviewModal();
            document.removeEventListener('keydown', onEsc);
        }
    });

    document.getElementById('news-reader-close')?.addEventListener('click', () => {
        closeNewsPreviewModal();
        document.removeEventListener('keydown', onEsc);
    });

    document.getElementById('news-reader-open-orig')?.addEventListener('click', openOriginal);

    // Pobieranie pełnej treści z main.ts
    try {
        const api = (window as any).electronAPI;
        const res = api?.getNewsArticle ? await api.getNewsArticle(item.link) : null;

        // Jeśli użytkownik w międzyczasie zamknął okno lub kliknął inny artykuł
        if (reqId !== activeNewsPreviewReqId) return;
        const bodyEl = document.getElementById('news-reader-body');
        if (!bodyEl) return;

        if (res?.finalUrl) resolvedUrl = res.finalUrl;

        const bylineHtml = res?.byline
            ? `<div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 14px;">${escapeNewsHtml(res.byline)}</div>`
            : '';

        const imgHtml = res?.image
            ? `<img src="${escapeNewsHtml(res.image)}" alt="" style="width: 100%; max-height: 300px; object-fit: cover; border-radius: 8px; margin-bottom: 16px; border: 1px solid var(--border-color);" onerror="this.style.display='none';" />`
            : '';

        if (res?.ok && Array.isArray(res.paragraphs) && res.paragraphs.length > 0) {
            const contentHtml = res.paragraphs
                .map((p: string) => {
                    if (p.startsWith('## ')) {
                        return `<h3 style="margin: 18px 0 8px 0; font-size: 15px; font-weight: 700; color: var(--text-primary);">${escapeNewsHtml(p.slice(3))}</h3>`;
                    }
                    return `<p style="margin: 0 0 13px 0; font-size: 14px; color: var(--text-primary);">${escapeNewsHtml(p)}</p>`;
                })
                .join('');

            bodyEl.innerHTML = `
                <h2 style="margin: 0 0 8px 0; font-size: 20px; line-height: 1.35; color: #FFB300;">
                    ${escapeNewsHtml(item.title)}
                </h2>
                ${bylineHtml}
                ${imgHtml}
                ${contentHtml}
                <div style="margin-top: 22px; padding-top: 14px; border-top: 1px solid var(--border-color); display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap;">
                    <span style="font-size: 11.5px; color: var(--text-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 480px;">
                        ${escapeNewsHtml(resolvedUrl)}
                    </span>
                    <button id="news-reader-footer-orig" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                        Czytaj na oryginalnej stronie ↗
                    </button>
                </div>
            `;
            document.getElementById('news-reader-footer-orig')?.addEventListener('click', openOriginal);
        } else {
            const snippetHtml = item.description
                ? `<p style="margin: 0 0 16px 0; font-size: 14px; color: var(--text-primary);">${escapeNewsHtml(item.description)}</p>`
                : '';

            bodyEl.innerHTML = `
                <h2 style="margin: 0 0 10px 0; font-size: 20px; line-height: 1.35; color: #FFB300;">
                    ${escapeNewsHtml(item.title)}
                </h2>
                ${bylineHtml}
                ${imgHtml}
                ${snippetHtml}
                <div style="background: rgba(255, 179, 0, 0.09); border: 1px solid rgba(255, 179, 0, 0.35); border-radius: 8px; padding: 14px 16px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                    <div style="font-size: 12.5px; color: var(--text-secondary);">
                        ${escapeNewsHtml(res?.blockedReason || 'Nie udało się pobrać pełnej treści tego artykułu.')}
                    </div>
                    <button id="news-reader-fallback-orig" style="background: var(--accent-color, #2962FF); color: #fff; border: none; border-radius: 6px; padding: 7px 14px; font-size: 12px; font-weight: 600; cursor: pointer;">
                        Otwórz w przeglądarce ↗
                    </button>
                </div>
            `;
            document.getElementById('news-reader-fallback-orig')?.addEventListener('click', openOriginal);
        }
        attachDomSearch({
            root: bodyEl,
            input: document.getElementById('news-reader-find-input') as HTMLInputElement | null,
            countEl: document.getElementById('news-reader-find-count'),
            prevBtn: document.getElementById('news-reader-find-prev'),
            nextBtn: document.getElementById('news-reader-find-next'),
            clearBtn: document.getElementById('news-reader-find-clear')
        });

    } catch {
        if (reqId !== activeNewsPreviewReqId) return;
        const bodyEl = document.getElementById('news-reader-body');
        if (bodyEl) {
            bodyEl.innerHTML = `
                <h2 style="margin: 0 0 12px 0; font-size: 20px; color: #FFB300;">${escapeNewsHtml(item.title)}</h2>
                <p style="color: var(--text-secondary); font-size: 13px;">Wystąpił błąd podczas pobierania podglądu. Użyj przycisku „Otwórz oryginał” u góry.</p>
            `;
        }
    }
}


// ==========================================
// --- IN-APP VIEWER & DOM FIND (CMD/CTRL+F) ---
// ==========================================

function openInAppDoc(url: string, title?: string) {
    if (!url) return;
    const api = (window as any).electronAPI;
    if (api?.openInAppDocument) {
        api.openInAppDocument({ url, title: title || 'Document' });
    } else {
        window.open(url, '_blank');
    }
}
(window as any).openInAppDoc = openInAppDoc;

function injectInAppFindStylesOnce() {
    if (document.getElementById('inapp-find-styles')) return;
    const st = document.createElement('style');
    st.id = 'inapp-find-styles';
    st.textContent = `
        mark.inapp-find-mark {
            background: rgba(255, 193, 7, 0.38);
            color: inherit;
            padding: 0 2px;
            border-radius: 3px;
        }
        mark.inapp-find-mark.inapp-find-active {
            background: #FF9100;
            color: #0b0e14;
            font-weight: 700;
        }
    `;
    document.head.appendChild(st);
}

function attachDomSearch(opts: {
    root: HTMLElement | null;
    input: HTMLInputElement | null;
    countEl?: HTMLElement | null;
    prevBtn?: HTMLElement | null;
    nextBtn?: HTMLElement | null;
    clearBtn?: HTMLElement | null;
    initialQuery?: string;
    onQueryChange?: (q: string) => void;
}) {
    const { root, input, countEl, prevBtn, nextBtn, clearBtn } = opts;
    if (!root || !input) return;
    injectInAppFindStylesOnce();

    let marks: HTMLElement[] = [];
    let activeIdx = -1;

    const unwrapMarks = () => {
        const existing = root.querySelectorAll('mark.inapp-find-mark');
        existing.forEach((m) => {
            const parent = m.parentNode;
            if (!parent) return;
            parent.replaceChild(document.createTextNode(m.textContent || ''), m);
            parent.normalize();
        });
        marks = [];
        activeIdx = -1;
    };

    const updateCounter = (query: string) => {
        if (!countEl) return;
        if (!query) {
            countEl.textContent = '';
        } else if (marks.length === 0) {
            countEl.textContent = '0 / 0';
        } else {
            countEl.textContent = `${activeIdx + 1} / ${marks.length}`;
        }
    };

    const focusMatch = (idx: number) => {
        if (marks.length === 0) return;
        marks.forEach((m) => m.classList.remove('inapp-find-active'));
        activeIdx = ((idx % marks.length) + marks.length) % marks.length;
        const target = marks[activeIdx];
        target.classList.add('inapp-find-active');
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
        updateCounter(input.value.trim());
    };

    const runSearch = (query: string) => {
        unwrapMarks();
        const q = query.trim();
        opts.onQueryChange?.(query);
        if (q.length < 1) {
            updateCounter('');
            return;
        }

        const safeRe = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode: (node) => {
                const p = node.parentElement;
                if (!p || p.tagName === 'SCRIPT' || p.tagName === 'STYLE' || p.tagName === 'MARK') {
                    return NodeFilter.FILTER_REJECT;
                }
                return node.nodeValue && safeRe.test(node.nodeValue)
                    ? NodeFilter.FILTER_ACCEPT
                    : NodeFilter.FILTER_SKIP;
            }
        });

        const textNodes: Text[] = [];
        let n: Node | null;
        while ((n = walker.nextNode())) {
            safeRe.lastIndex = 0;
            textNodes.push(n as Text);
        }

        for (const textNode of textNodes) {
            const val = textNode.nodeValue || '';
            safeRe.lastIndex = 0;
            const frag = document.createDocumentFragment();
            let lastPos = 0;
            let m: RegExpExecArray | null;
            while ((m = safeRe.exec(val)) !== null) {
                if (m.index > lastPos) {
                    frag.appendChild(document.createTextNode(val.slice(lastPos, m.index)));
                }
                const mark = document.createElement('mark');
                mark.className = 'inapp-find-mark';
                mark.textContent = m[0];
                frag.appendChild(mark);
                marks.push(mark);
                lastPos = m.index + m[0].length;
                if (marks.length >= 400) break;
            }
            if (lastPos < val.length) {
                frag.appendChild(document.createTextNode(val.slice(lastPos)));
            }
            textNode.parentNode?.replaceChild(frag, textNode);
            if (marks.length >= 400) break;
        }

        if (marks.length > 0) {
            focusMatch(0);
        } else {
            updateCounter(q);
        }
    };

    input.addEventListener('input', () => runSearch(input.value));
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (marks.length > 0) focusMatch(activeIdx + (e.shiftKey ? -1 : 1));
        } else if (e.key === 'Escape') {
            input.value = '';
            runSearch('');
        }
    });
    prevBtn?.addEventListener('click', () => {
        if (marks.length > 0) focusMatch(activeIdx - 1);
    });
    nextBtn?.addEventListener('click', () => {
        if (marks.length > 0) focusMatch(activeIdx + 1);
    });
    clearBtn?.addEventListener('click', () => {
        input.value = '';
        runSearch('');
        input.focus();
    });

    if (opts.initialQuery) {
        input.value = opts.initialQuery;
        runSearch(opts.initialQuery);
    }

    return { runSearch };
}

// Globalny skrót Cmd+F / Ctrl+F — automatycznie ustawia fokus na aktywnej wyszukiwarce
document.addEventListener('keydown', (e) => {
    if (!((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f')) return;

    const candidates = [
        'news-reader-find-input', // otwarty podgląd artykułu
        'tr-dom-find-input',      // Transcripts (AI / SEC 8-K / Full)
        'cal-search-input',       // Calendar
        'sec-doc-search',         // Documents (SEC Filings)
        'cn-narrow-input',        // Company News
        'top-narrow-input',        // Top News
        'rskc-dom-find-input'
    ];

    for (const id of candidates) {
        const el = document.getElementById(id) as HTMLInputElement | null;
        if (el && el.offsetParent !== null) {
            e.preventDefault();
            el.focus();
            el.select();
            return;
        }
    }
});


// ==========================================
// --- MODUŁ CORPORATE ACTIONS (GLOBAL + TICKER) ---
// ==========================================

type CorpActionTabKey =
    | 'listed'
    | 'delisted'
    | 'splits'
    | 'changes'
    | 'spinoffs'
    | 'bankruptcies'
    | 'acquisitions'
    | 'potential_mergers';

const CORP_ACTION_TABS: { key: CorpActionTabKey; label: string }[] = [
    { key: 'listed', label: 'Listed' },
    { key: 'delisted', label: 'Delisted' },
    { key: 'splits', label: 'Splits' },
    { key: 'changes', label: 'Changes' },
    { key: 'spinoffs', label: 'Spinoffs' },
    { key: 'bankruptcies', label: 'Bankruptcies' },
    { key: 'acquisitions', label: 'Acquisitions' },
    { key: 'potential_mergers', label: 'Potential Mergers' }
];

// Stan globalnej zakładki
let activeGlobalActionSubTab: CorpActionTabKey = 'listed';
let globalActionsCacheUi: Partial<Record<CorpActionTabKey, any>> = {};
let globalActionsLoading = false;
let globalActionsSearch = '';

// Stan zakładki per ticker
let activeTickerActionSubTab: CorpActionTabKey | 'all' = 'all';
let currentTickerActionsData: any = null;
let tickerActionsLoadedTicker: string | null = null;
let tickerActionsLoading = false;
let tickerActionsSearch = '';

function escapeCaHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

// --- 1. GLOBALNA ZAKŁADKA CORPORATE ACTIONS ---
async function loadAndRenderCorpActionsTab(forceRefresh = false) {
    const cat = activeGlobalActionSubTab;
    if (!forceRefresh && globalActionsCacheUi[cat]) {
        renderCorpActionsTab();
        return;
    }

    globalActionsLoading = true;
    renderCorpActionsTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getGlobalCorporateActions
            ? await api.getGlobalCorporateActions({ category: cat, forceRefresh })
            : null;
        if (res) globalActionsCacheUi[cat] = res;
    } catch (err) {
        console.error('Błąd Corporate Actions:', err);
    } finally {
        globalActionsLoading = false;
        if (currentMainTab === 'corpactions') renderCorpActionsTab();
    }
}

function renderCorpActionsTab() {
    const container = document.getElementById('corpactions-container');
    if (!container) return;

    const data = globalActionsCacheUi[activeGlobalActionSubTab];
    const headers: string[] = data?.headers || [];
    const allRows: string[][] = data?.rows || [];
    const links: Record<string, string> = data?.links || {};

    const q = globalActionsSearch.trim().toLowerCase();
    const filteredRows = allRows
        .map((row, origIdx) => ({ row, origIdx }))
        .filter(({ row }) => !q || row.join(' ').toLowerCase().includes(q));

    const tabsHtml = CORP_ACTION_TABS.map(t => `
        <button class="toggle-btn ca-global-subtab ${activeGlobalActionSubTab === t.key ? 'active' : ''}" data-cat="${t.key}" style="font-size: 12px; padding: 6px 12px;">
            ${t.label}
        </button>
    `).join('');

    let tableContent = '';
    if (globalActionsLoading) {
        tableContent = `
            <div style="text-align: center; padding: 56px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Pobieranie danych (${activeGlobalActionSubTab === 'potential_mergers' ? 'ListingTrack.io' : 'StockAnalysis.com'})...
            </div>`;
    } else if (filteredRows.length === 0) {
        tableContent = `
            <div style="text-align: center; padding: 48px 20px; color: var(--text-secondary);">
                Brak wyników do wyświetlenia.
            </div>`;
    } else {
        const theadHtml = headers.map(h => `<th style="text-align: left;">${escapeCaHtml(h)}</th>`).join('');
        const tbodyHtml = filteredRows.slice(0, 200).map(({ row, origIdx }) => {
            const tds = row.map((cell, cIdx) => {
                const isSymbolCol = /symbol|ticker/i.test(headers[cIdx] || '') && /^[A-Z]{1,5}(\.[A-Z])?$/.test(cell);
                const targetTickerMatch = /^(target|acquirer)$/i.test(headers[cIdx] || '')
                    ? cell.match(/^([A-Z]{1,5})\s*·\s*(.+)$/)
                    : null;
                const linkUrl = links[`${origIdx}:${cIdx}`];

                if (isSymbolCol) {
                    return `<td style="text-align: left;">
                        <button class="ca-jump-ticker" data-ticker="${escapeCaHtml(cell)}" style="background: none; border: none; color: #448AFF; font-weight: 700; cursor: pointer; padding: 0;">
                            ${escapeCaHtml(cell)}
                        </button>
                    </td>`;
                }
                if (targetTickerMatch) {
                    const [, tkSym, compName] = targetTickerMatch;
                    return `<td style="text-align: left;">
                        <button class="ca-jump-ticker" data-ticker="${escapeCaHtml(tkSym)}" style="background: none; border: none; color: #448AFF; font-weight: 700; cursor: pointer; padding: 0; margin-right: 6px;">
                            ${escapeCaHtml(tkSym)}
                        </button>
                        <span style="color: var(--text-secondary); font-size: 12px;">${escapeCaHtml(compName)}</span>
                    </td>`;
                }

                if (linkUrl && cIdx <= 2) {
                    return `<td style="text-align: left;">
                        <a href="${escapeCaHtml(linkUrl)}" target="_blank" style="color: var(--text-primary); text-decoration: none;">${escapeCaHtml(cell)}</a>
                    </td>`;
                }
                return `<td style="text-align: left; color: var(--text-primary);">${escapeCaHtml(cell)}</td>`;
            }).join('');
            return `<tr class="row-normal">${tds}</tr>`;
        }).join('');

        tableContent = `
            <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                    <thead><tr>${theadHtml}</tr></thead>
                    <tbody>${tbodyHtml}</tbody>
                </table>
            </div>`;
    }

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">Corporate Actions</h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        Źródło: ${data?.sourceUrl ? `<a href="${escapeCaHtml(data.sourceUrl)}" target="_blank" style="color: #448AFF; text-decoration: none;">${escapeCaHtml(data.sourceUrl)}</a>` : 'StockAnalysis / ListingTrack'}
                    </div>
                </div>
                <button id="ca-global-refresh" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 6px;"></i>Odśwież
                </button>
            </div>

            <div style="display: flex; gap: 6px; flex-wrap: wrap; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                ${tabsHtml}
            </div>

            <div style="display: flex; align-items: center; gap: 10px;">
                <input id="ca-global-search" type="text" value="${escapeCaHtml(globalActionsSearch)}" placeholder="Filtruj tabelę (ticker, nazwa, data)..."
                    style="padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; width: 280px; outline: none;" />
                <span style="font-size: 12px; color: var(--text-secondary);">Wierszy: <strong>${filteredRows.length}</strong></span>
            </div>

            ${tableContent}
        </div>
    `;

    container.querySelectorAll('.ca-global-subtab').forEach(btn => {
        btn.addEventListener('click', (e) => {
            activeGlobalActionSubTab = (e.currentTarget as HTMLElement).dataset.cat as CorpActionTabKey;
            loadAndRenderCorpActionsTab(false);
        });
    });

    container.querySelectorAll('.ca-jump-ticker').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.ticker;
            if (!tk) return;
            const targetBtn = document.querySelector('.main-tab-btn[data-maintab="tickeractions"]') as HTMLButtonElement | null;
            if (targetBtn) targetBtn.click();
            loadSecData(tk);
        });
    });

    document.getElementById('ca-global-refresh')?.addEventListener('click', () => loadAndRenderCorpActionsTab(true));

    const searchInp = document.getElementById('ca-global-search') as HTMLInputElement | null;
    searchInp?.addEventListener('input', (e) => {
        globalActionsSearch = (e.currentTarget as HTMLInputElement).value;
        renderCorpActionsTab();
        const fresh = document.getElementById('ca-global-search') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });
}

// --- 2. ZAKŁADKA CORPORATE ACTIONS DLA KONKRETNEGO TICKERA ---
let tickerActionsReqId = 0;

async function loadAndRenderTickerActionsTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        tickerActionsLoading = false;
        renderTickerActionsTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && tickerActionsLoadedTicker === tk && currentTickerActionsData) {
        tickerActionsLoading = false;
        renderTickerActionsTab();
        return;
    }

    const myReqId = ++tickerActionsReqId;
    tickerActionsLoading = true;
    renderTickerActionsTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getTickerCorporateActions
            ? await api.getTickerCorporateActions({
                  ticker: tk,
                  companyName: currentQuoteInfo?.name || tk,
                  forceRefresh
              })
            : null;
        if (myReqId === tickerActionsReqId && currentLoadedTicker?.toUpperCase() === tk) {
            currentTickerActionsData = res;
            tickerActionsLoadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd Ticker Corporate Actions:', err);
    } finally {
        if (myReqId === tickerActionsReqId) {
            tickerActionsLoading = false;
            if (currentMainTab === 'tickeractions') renderTickerActionsTab();
        }
    }
}


function renderTickerActionsTab() {
    const container = document.getElementById('tickeractions-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby zobaczyć jej pełną historię Corporate Actions.
            </div>`;
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();

    if (tickerActionsLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Pobieranie pełnej historii Corporate Actions (SEC EDGAR + Yahoo Splits + ListingTrack) dla <strong>${escapeCaHtml(tk)}</strong>...
            </div>`;
        return;
    }

    const buckets: Record<CorpActionTabKey, any[]> = currentTickerActionsData?.buckets || {
        listed: [], delisted: [], splits: [], changes: [],
        spinoffs: [], bankruptcies: [], acquisitions: [], potential_mergers: []
    };

    const allCombined = CORP_ACTION_TABS.flatMap(t => buckets[t.key] || [])
        .sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const activeRows = activeTickerActionSubTab === 'all'
        ? allCombined
        : (buckets[activeTickerActionSubTab] || []);

    const q = tickerActionsSearch.trim().toLowerCase();
    const filtered = activeRows.filter(r =>
        !q || `${r.date} ${r.title} ${r.details || ''} ${r.extra || ''} ${r.source}`.toLowerCase().includes(q)
    );

    const tabsHtml = [
        `<button class="toggle-btn ca-tk-subtab ${activeTickerActionSubTab === 'all' ? 'active' : ''}" data-cat="all" style="font-size: 12px; padding: 5px 11px;">All (${allCombined.length})</button>`,
        ...CORP_ACTION_TABS.map(t => {
            const cnt = (buckets[t.key] || []).length;
            return `<button class="toggle-btn ca-tk-subtab ${activeTickerActionSubTab === t.key ? 'active' : ''}" data-cat="${t.key}" style="font-size: 12px; padding: 5px 11px; ${cnt === 0 ? 'opacity: 0.55;' : ''}">
                ${t.label} (${cnt})
            </button>`;
        })
    ].join('');

    const catBadgeColor: Record<CorpActionTabKey, string> = {
        listed: '#3CD859',
        delisted: '#FF5252',
        splits: '#448AFF',
        changes: '#FFB300',
        spinoffs: '#B388FF',
        bankruptcies: '#FF1744',
        acquisitions: '#00B0FF',
        potential_mergers: '#FF9100'
    };

    const tbodyHtml = filtered.length === 0
        ? `<tr><td colspan="5" style="text-align: center; padding: 36px; color: var(--text-secondary);">Brak zdarzeń w wybranej kategorii dla ${escapeCaHtml(tk)}.</td></tr>`
        : filtered.map(r => {
            const col = catBadgeColor[r.category as CorpActionTabKey] || '#448AFF';
            return `
                <tr class="row-normal ${r.url ? 'ca-tk-doc-row' : ''}" data-url="${escapeCaHtml(r.url || '')}" data-title="${escapeCaHtml(`${tk} · ${r.title}`)}" style="${r.url ? 'cursor: pointer;' : ''}">
                    <td style="text-align: left; white-space: nowrap; color: var(--text-primary); font-weight: 500;">${escapeCaHtml(r.date || '—')}</td>
                    <td style="text-align: left; white-space: nowrap;">
                        <span style="background: ${col}24; color: ${col}; padding: 2px 7px; border-radius: 4px; font-size: 10.5px; font-weight: 700; text-transform: uppercase;">
                            ${escapeCaHtml(String(r.category).replace('_', ' '))}
                        </span>
                    </td>
                    <td style="text-align: left; font-weight: 600; color: var(--text-primary);">${escapeCaHtml(r.title)}</td>
                    <td style="text-align: left; color: var(--text-secondary); font-size: 12px;">${escapeCaHtml(r.details || '—')}</td>
                    <td style="text-align: right; white-space: nowrap; color: var(--text-secondary); font-size: 11.5px;">
                        ${escapeCaHtml(r.source)} ${r.url ? '<i class="fa-solid fa-arrow-up-right-from-square" style="margin-left: 4px; color: #448AFF;"></i>' : ''}
                    </td>
                </tr>`;
        }).join('');

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
            <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;">
                <div>
                    <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                        Corporate Actions History · <span style="color: var(--text-secondary); font-weight: 500;">${escapeCaHtml(currentTickerActionsData?.companyName || tk)}</span>
                    </h2>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 2px;">
                        Pełna historia z SEC EDGAR (wraz z archiwum i formerNames), Yahoo Finance (Splits) oraz ListingTrack (Rumors)
                    </div>
                </div>
                <button id="ca-tk-refresh" class="toggle-btn" style="font-size: 12px; padding: 6px 12px;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 6px;"></i>Odśwież
                </button>
            </div>

            <div style="display: flex; gap: 6px; flex-wrap: wrap; border-bottom: 1px solid var(--border-color); padding-bottom: 10px;">
                ${tabsHtml}
            </div>

            <div style="display: flex; align-items: center; gap: 10px;">
                <input id="ca-tk-search" type="text" value="${escapeCaHtml(tickerActionsSearch)}" placeholder="Filtruj historię (np. split, 8-K, former name, 2020)..."
                    style="padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; width: 300px; outline: none;" />
                <span style="font-size: 12px; color: var(--text-secondary);">Zdarzeń: <strong>${filtered.length}</strong></span>
            </div>

            <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                <table class="ca-history-table" style="width: 100%; margin-bottom: 0; table-layout: fixed; width: 100%; white-space: normal !important;">
                    <thead>
                        <tr>
                            <th style="text-align: left; width: 105px;">Data</th>
                            <th style="text-align: left; width: 145px;">Kategoria</th>
                            <th style="text-align: left;">Zdarzenie</th>
                            <th style="text-align: left;">Szczegóły</th>
                            <th style="text-align: right; width: 120px;">Źródło</th>
                        </tr>
                    </thead>
                    <tbody>${tbodyHtml}</tbody>
                </table>
            </div>
        </div>
    `;

    container.querySelectorAll('.ca-tk-subtab').forEach(btn => {
        btn.addEventListener('click', (e) => {
            activeTickerActionSubTab = (e.currentTarget as HTMLElement).dataset.cat as any;
            renderTickerActionsTab();
        });
    });

    container.querySelectorAll('.ca-tk-doc-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            if (el.dataset.url) openInAppDoc(el.dataset.url, el.dataset.title);
        });
    });

    document.getElementById('ca-tk-refresh')?.addEventListener('click', () => loadAndRenderTickerActionsTab(true));

    const searchInp = document.getElementById('ca-tk-search') as HTMLInputElement | null;
    searchInp?.addEventListener('input', (e) => {
        tickerActionsSearch = (e.currentTarget as HTMLInputElement).value;
        renderTickerActionsTab();
        const fresh = document.getElementById('ca-tk-search') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });
}



// ==========================================
// --- BLOOMBERG COMMAND & FUNCTION MENU ---
// ==========================================
// ==========================================
// --- BLOOMBERG COMMAND & FUNCTION MENU ---
// ==========================================

type BbgLevelId = string;


interface BbgActionDef {
    code: string;
    aliases?: string[];
    label: string;
    tab: MainTab;
    subTab?: StatementSubTab;
    weiView?: 'wei' | 'imap' | 'memb' | 'mov' | 'ics';
    portfolioView?: 'dashboard' | 'history' | 'taxes' | 'portfolio-bonds' | 'portfolio-stocks' | 'journal' | 'calculator';
    dupont?: boolean;
    scope: 'company' | 'market';
}


interface BbgMenuEntry {
    kind: 'action' | 'folder' | 'header';
    category?: string;
    col: 1 | 2;
    actionCode?: string;
    targetLevel?: BbgLevelId;
    label?: string;
    highlight?: boolean;
}

interface ResolvedBbgRow {
    num: number;
    kind: 'action' | 'folder' | 'header';
    category: string;
    col: 1 | 2;
    code?: string;
    label: string;
    highlight?: boolean;
    action?: BbgActionDef;
    targetLevel?: BbgLevelId;
}


interface BbgCategoryHeaderTarget {
    actionCode?: string;     // otwiera bezpośrednio zakładkę (np. 'TOP')
    targetLevel?: BbgLevelId; // otwiera podmenu (np. 'economic')
}

interface BbgLevelDef {
    id: BbgLevelId;
    title: (ticker: string | null) => string;
    parent: BbgLevelId | null;
    categoryHeaders?: Record<string, BbgCategoryHeaderTarget>;
    entries: BbgMenuEntry[];
}


// 1. GLOBALNY REJESTR WSZYSTKICH KOMEND (działa z paska komend na każdym poziomie)
const BBG_ACTIONS: Record<string, BbgActionDef> = {
    DES:    { code: 'DES',    aliases: ['OV', 'OVERVIEW'],              label: 'Security Description',          tab: 'overview',      scope: 'company' },
    CN:     { code: 'CN',     aliases: ['NEWS'],                        label: 'Individual Company News',       tab: 'news',          scope: 'company' },
    SPLC:   { code: 'SPLC',   aliases: ['SUPPLY', 'CHAIN'],             label: 'Supply Chain Analysis',         tab: 'supplychain',   scope: 'company' },
    CACT:   { code: 'CACT',   aliases: ['ACTIONS', 'TICKERACTIONS'],    label: 'Corporate Actions History',     tab: 'tickeractions', scope: 'company' },

    FA:     { code: 'FA',     aliases: ['STATEMENTS', 'FIN'],           label: 'Financial Analysis',            tab: 'statements',    scope: 'company' },
    IS:     { code: 'IS',     aliases: ['INCOME'],                      label: 'Income Statement',              tab: 'statements',    subTab: 'income',   scope: 'company' },
    BS:     { code: 'BS',     aliases: ['BALANCE'],                     label: 'Balance Sheet',                 tab: 'statements',    subTab: 'balance',  scope: 'company' },
    CF:     { code: 'CF',     aliases: ['CASHFLOW'],                    label: 'Cash Flow Statement',           tab: 'statements',    subTab: 'cashflow', scope: 'company' },
    RATIOS: { code: 'RATIOS', aliases: ['RATIO', 'IND', 'FINANCIALS', 'MARGINS'], label: 'Ratios', tab: 'statements', subTab: 'ratios', dupont: false, scope: 'company' },
    DUPONT: { code: 'DUPONT', aliases: ['ROE'], label: '5-Step DuPont Pyramid', tab: 'statements', subTab: 'ratios', dupont: true, scope: 'company' },
    SEG:    { code: 'SEG',    aliases: ['SEGMENTS', 'REVSEG'], label: 'Revenue Segments', tab: 'statements', subTab: 'segments', scope: 'company' },

    GF:     { code: 'GF',     aliases: ['GRAPH', 'GRAPHFUND'], label: 'Graph Fundamentals', tab: 'gf', scope: 'company' },


    DVD:    { code: 'DVD',    aliases: ['DIV', 'DIVIDENDS'],            label: 'Dividends & Payout History',    tab: 'dividends',     scope: 'company' },

    GP:     { code: 'GP',     aliases: ['TA', 'CHART', 'TECH'],         label: 'Technical Chart',       tab: 'ta',            scope: 'company' },

    EEG:    { code: 'EEG',    aliases: ['EE', 'FORECAST', 'EARNINGS'],  label: 'Earnings Estimates & Forecast', tab: 'earnings',      scope: 'company' },
    ANR:    { code: 'ANR',    aliases: ['REC', 'ANALYSTS'],             label: 'Analyst Recommendations',       tab: 'anr',           scope: 'company' },
    TRAN:   { code: 'TRAN',   aliases: ['TRANSCRIPT', 'CALL', '8K'],    label: 'Transcript Analyzer (AI/8-K)',  tab: 'transcript',    scope: 'company' },
    DS:     { code: 'DS',     aliases: ['DOC', 'FILINGS', 'EDGAR'],     label: 'Company Document Search',       tab: 'filings',       scope: 'company' },

    OWN:    { code: 'OWN',    aliases: ['HDS', 'INSIDERS', '13F'],      label: 'Ownership Summary & Form 4',    tab: 'ownership',     scope: 'company' },
    ESG:   { code: 'ESG',   aliases: ['ESG', 'LSEG'],                 label: 'ESG & Governance Solutions',    tab: 'esg',           scope: 'company' },

    TOP:    { code: 'TOP',    aliases: ['TOPNEWS'],                     label: 'Global Top Market News',        tab: 'topnews',       scope: 'market' },
    EQS:    { code: 'EQS',    aliases: ['SCREEN', 'SCREENER'],          label: 'Equity Screening',              tab: 'screener',      scope: 'market' },
    EVTS:   { code: 'EVTS',   aliases: ['ECO', 'CAL', 'CALENDAR'],      label: 'Events Calendar',    tab: 'calendar',      scope: 'market' },
    ECST:   { code: 'ECST',   aliases: ['MACRO', 'FX', 'CURRENCIES'],   label: 'World Economic Statistics',           tab: 'macro',         scope: 'market' },
    CACS:   { code: 'CACS',   aliases: ['CORP', 'CORPACTIONS'],         label: 'Global Corporate Actions',      tab: 'corpactions',   scope: 'market' },
    
    
    SECF:   { code: 'SECF',   aliases: ['SECURITY', 'FINDER'],          label: 'Security Finder',                tab: 'finder',        scope: 'market' },
    EVT:   { code: 'EVT',   aliases: ['EVENTS'],                        label: 'Company Events',                 tab: 'companyCalendar',      scope: 'market' },
    WL:     { code: 'WL',     aliases: ['WATCHLIST'],                     label: 'Watchlists',                       tab: 'watchlists',     scope: 'market' },
    KPIC:   { code: 'KPIC',   aliases: ['KEY', 'INDICATORS'],              label: 'KPI Comparison',                 tab: 'kpic',       scope: 'market' },
    NECO:   { code: 'NECO',   aliases: ['NEWS', 'ECONOMIC'],              label: 'Economic News',                 tab: 'neco',       scope: 'market' },
    WEI:  { code: 'WEI',  aliases: ['INDICES', 'INDEX'],        label: 'World Equity Indices', tab: 'wei', weiView: 'wei',  scope: 'market' },
    IMAP: { code: 'IMAP', aliases: ['MAP', 'HEATMAP', 'GICS'],  label: 'Intraday Market Map',  tab: 'wei', weiView: 'imap', scope: 'market' },
    MEMB: { code: 'MEMB', aliases: ['MEMBERS', 'WEIGHTS', 'CONST'],     label: 'Member Weightings',          tab: 'wei', weiView: 'memb', scope: 'market' },
    MOV:  { code: 'MOV',  aliases: ['MOVERS', 'LEADERS', 'LAGGARDS'],   label: 'Equity Index Movers',        tab: 'wei', weiView: 'mov',  scope: 'market' },
    ICS:  { code: 'ICS',  aliases: ['CLASSIFICATION', 'INDUSTRY', 'BICS'], label: 'Classification Browser',  tab: 'wei', weiView: 'ics',  scope: 'market' },
    RSKC: { code: 'RSKC', aliases: ['RISK', 'RISKS', '1A'], label: 'Company Risk', tab: 'rskc', scope: 'company' },
    ECFC: { code: 'ECFC', aliases: ['ECOS', 'FORECASTS', 'SEP'], label: 'Economic Forecasts',                tab: 'ecfc', scope: 'market' },
    WIRP: { code: 'WIRP', aliases: ['FEDWATCH', 'RATES', 'FOMC'], label: 'World Interest Rate Probability', tab: 'wirp', scope: 'market' },

    IFMO: { code: 'IFMO', aliases: ['INFLATION', 'CPI'],      label: 'Inflation Monitor',          tab: 'ifmo', scope: 'market' },
    CRIS: { code: 'CRIS', aliases: ['CRISIS', 'SOVEREIGN'],   label: 'Crisis Monitor',             tab: 'cris', scope: 'market' },
    ECSU: { code: 'ECSU', aliases: ['SURPRISE', 'SURPRISES'], label: 'Economic Surprise Monitor',  tab: 'ecsu', scope: 'market' },
  
    FXCA: { code: 'FXCA', aliases: ['FOREX', 'CALCULATOR', 'EXCHANGE', 'CONVERSION', 'CURRENCY'], label: 'Currency Conversion Calculator', tab: 'portfolio',  portfolioView: 'calculator', scope: 'market' },

    PDF: { code: 'PDF', aliases: ['PERSONAL', 'DEFAULTS', 'SETTINGS', 'PREFERENCES'], label: 'Settings & Defaults',  tab: 'pdf', scope: 'market' },

    RV:   { code: 'RV',   aliases: ['COMPS', 'PEERS', 'RELVAL'], label: 'Relative Valuation (Peers)',      tab: 'rv',   scope: 'company' },
    EQRV: { code: 'EQRV', aliases: ['EQVAL', 'FAIRVAL'],         label: 'Equity Relative Valuation',       tab: 'eqrv', scope: 'company' },
    BETA: { code: 'BETA', aliases: ['REG', 'REGRESSION'],        label: 'Historical Beta Analysis',        tab: 'beta', scope: 'company' },

    IP: { code: 'IP', aliases: ['INVESTORS', 'PROFILE', '13F'], label: 'Investor Profile', tab: 'ip', scope: 'market' }, 
    OMON: { code: 'OMON', aliases: ['OPT', 'OPTIONS', 'CHAIN'], label: 'Option Monitor', tab: 'omon', scope: 'company' },


    // portfolio tracker 
    PORT: { code: 'PORT', aliases: ['PRTU', 'PORTFOLIO'],      label: 'Portfolio Summary & Analytics', tab: 'portfolio', portfolioView: 'dashboard',        scope: 'market' },
    PHIS: { code: 'PHIS', aliases: ['DEPOSITS', 'WPLATY'],     label: 'Deposits & FX Transfers',       tab: 'portfolio', portfolioView: 'history',          scope: 'market' },
    PTAX: { code: 'PTAX', aliases: ['TAXES', 'PODATKI'],       label: 'Realized Profits & Taxes',      tab: 'portfolio', portfolioView: 'taxes',            scope: 'market' },
    PBND: { code: 'PBND', aliases: ['BONDS', 'OBLIGACJE'],     label: 'Listed Bonds Portfolio',        tab: 'portfolio', portfolioView: 'portfolio-bonds',  scope: 'market' },
    PSTK: { code: 'PSTK', aliases: ['PSTOCKS', 'AKCJE'],       label: 'Equity Holdings & Sectors',     tab: 'portfolio', portfolioView: 'portfolio-stocks', scope: 'market' },
    PJRN: { code: 'PJRN', aliases: ['JOURNAL', 'DZIENNIK'],    label: 'Trading Journal & Strategy',    tab: 'portfolio', portfolioView: 'journal',          scope: 'market' },

};

const BBG_ALL_ACTIONS: BbgActionDef[] = Object.values(BBG_ACTIONS);

// 2. HIERARCHIA POZIOMÓW MENU (Main Menu -> Equities -> Analyze Equity + podkategorie)
const BBG_LEVELS: Record<BbgLevelId, BbgLevelDef> = {
    main: {
        id: 'main',
        title: () => 'Main Menu of Functions',
        parent: null,
        // Tylko nagłówki wpisane tutaj są klikalne i mają strzałkę ">"
        categoryHeaders: {
            'News': { actionCode: 'TOP' }
        },
        entries: [
            // Kolumna 1 — "Markets" nie ma wpisu w categoryHeaders, więc jest białe i bez ">"
            { kind: 'folder', category: 'Markets', col: 1, targetLevel: 'sovereign', label: 'Sovereign' },
            { kind: 'folder', category: 'Markets', col: 1, targetLevel: 'credit', label: 'Credit' },
            { kind: 'folder', category: 'Markets', col: 1, targetLevel: 'equities', label: 'Equities' },
            { kind: 'folder', category: 'Markets', col: 1, targetLevel: 'indices', label: 'Indices' },
            { kind: 'folder', category: 'Markets', col: 1, targetLevel: 'commodities', label: 'Commodities' },
            { kind: 'folder', category: 'Markets', col: 1, targetLevel: 'currencies', label: 'Currencies' },

            // Sekcja "News" — ma wpis w categoryHeaders, więc ma ">" i otwiera TOP
            { kind: 'header', label: 'Top News', col: 1, actionCode: 'TOP' },

            { kind: 'header', label: 'Economic Analysis', col: 1, targetLevel: 'economic' },

            // Kolumna 2
            { kind: 'folder', category: 'Professional Applications', col: 2, targetLevel: 'portfolio', label: 'Portfolio Management & Risk' },

            { kind: 'header', label: 'Settings & Defaults', col: 2, actionCode: 'PDF' }

        ]
    },

    equities: {
        id: 'equities',
        title: () => 'Equities',
        parent: 'main',
        entries: [
            // Kolumna 1 (układ wzorowany na Bloomberg > Equities)
            { kind: 'action', category: 'Market Surveillance', col: 1, actionCode: 'SECF' },
            { kind: 'action', category: 'Market Surveillance', col: 1, actionCode: 'EVTS' },
            { kind: 'action', category: 'Market Surveillance', col: 1, actionCode: 'CACS' },
            { kind: 'action', category: 'Market Surveillance', col: 1, actionCode: 'IP' },

            { kind: 'action', category: 'Idea Generation', col: 1, actionCode: 'WL' },
            { kind: 'action', category: 'Idea Generation', col: 1, actionCode: 'EQS' },

            { kind: 'action', category: 'Top-Down Analysis', col: 1, actionCode: 'KPIC' },


            // Kolumna 2
            { kind: 'folder', category: '', col: 2, targetLevel: 'analyze', label: '__ANALYZE_CURRENT__', highlight: true },

        ]
    },

    indices: {
        id: 'indices',
        title: () => 'Indices',
        parent: 'main',
        entries: [
            { kind: 'action', category: 'x', col: 1, actionCode: 'WEI' },

            { kind: 'folder', category: '', col: 2, targetLevel: 'analyze_index', label: '__ANALYZE_CURRENT_INDEX__', highlight: true },
        ]
    },

        analyze_index: {
        id: 'analyze_index',
        title: (tk) => {
            const idx = getActiveIndexLabel(tk);
            return idx ? `Analyze ${idx} Index` : 'Analyze Index';
        },
        parent: 'indices',
        entries: [
            // Kolumna 1
            { kind: 'action', category: 'Overview', col: 1, actionCode: 'DES' },
            // EVT Company events 
            { kind: 'action', category: 'Overview', col: 1, actionCode: 'CN' },

            { kind: 'action', category: 'Composition & Performance', col: 1, actionCode: 'MEMB' },
            { kind: 'action', category: 'Composition & Performance', col: 1, actionCode: 'IMAP' },            
            { kind: 'action', category: 'Composition & Performance', col: 1, actionCode: 'MOV' },            
            { kind: 'action', category: 'Composition & Performance', col: 1, actionCode: 'ICS' },

            { kind: 'action', category: 'Charting', col: 2, actionCode: 'GP' },

            // Multiple Index Analysis
            
            
        ]
    },

    analyze: {
        id: 'analyze',
        title: (tk) => tk ? `Analyze ${tk} Equity` : 'Analyze Equity',
        parent: 'equities',
        entries: [
            // Kolumna 1
            { kind: 'action', category: 'Company Overview', col: 1, actionCode: 'DES' },
            { kind: 'action', category: 'Company Overview', col: 1, actionCode: 'RSKC' },
            { kind: 'action', category: 'Company Overview', col: 1, actionCode: 'CN' },
            


            // { kind: 'action', category: 'Financial Analysis', col: 1, actionCode: 'FA' },
            { kind: 'action', category: 'Financial Analysis', col: 1, actionCode: 'IS' },
            { kind: 'action', category: 'Financial Analysis', col: 1, actionCode: 'BS' },
            { kind: 'action', category: 'Financial Analysis', col: 1, actionCode: 'CF' },
            { kind: 'action', category: 'Financial Analysis', col: 1, actionCode: 'RATIOS' },
            { kind: 'action', category: 'Financial Analysis', col: 1, actionCode: 'SEG' },
            { kind: 'action', category: 'Financial Analysis', col: 1, actionCode: 'DVD' },
            
            // comps, dcf i opcje 
            { kind: 'action', category: 'Comparative Analytics', col: 1, actionCode: 'RV' },
            { kind: 'action', category: 'Comparative Analytics', col: 1, actionCode: 'EQRV' },
            { kind: 'action', category: 'Comparative Analytics', col: 1, actionCode: 'BETA' },
            



            // Kolumna 2
            { kind: 'action', category: 'Charting', col: 2, actionCode: 'GP' },
            { kind: 'action', category: 'Charting', col: 2, actionCode: 'GF' },
            { kind: 'action', category: 'Charting', col: 2, actionCode: 'DUPONT' },

            { kind: 'action', category: 'Company Analysis', col: 2, actionCode: 'DS' },
            { kind: 'action', category: 'Company Analysis', col: 2, actionCode: 'ANR' },
            { kind: 'action', category: 'Company Analysis', col: 2, actionCode: 'OWN' },
            { kind: 'action', category: 'Company Analysis', col: 2, actionCode: 'ESG' },
            { kind: 'action', category: 'Company Analysis', col: 2, actionCode: 'SPLC' },
            { kind: 'action', category: 'Company Analysis', col: 2, actionCode: 'CACT' },

            { kind: 'action', category: 'Earnings Analysis', col: 2, actionCode: 'EEG' }, 
            { kind: 'action', category: 'Earnings Analysis', col: 2, actionCode: 'EVT' },           
            { kind: 'action', category: 'Earnings Analysis', col: 2, actionCode: 'TRAN' },
            

            { kind: 'action', category: 'Derivatives', col: 2, actionCode: 'OMON' },
            
            
        ]
    },

    news_research: {
        id: 'news_research',
        title: () => 'News & Research',
        parent: 'main',
        entries: [
            { kind: 'action', category: 'News', col: 1, actionCode: 'TOP' },
            { kind: 'action', category: 'News', col: 1, actionCode: 'CN' },

            { kind: 'action', category: 'Research & Filings', col: 2, actionCode: 'TRAN' },
            { kind: 'action', category: 'Research & Filings', col: 2, actionCode: 'DS' },
            { kind: 'action', category: 'Research & Filings', col: 2, actionCode: 'ANR' },
            { kind: 'action', category: 'Research & Filings', col: 2, actionCode: 'EEG' }
        ]
    },

    economic: {
        id: 'economic',
        title: () => 'Economic Analysis',
        parent: 'main',
        entries: [
            { kind: 'action', category: 'Economic Calendars', col: 1, actionCode: 'EVTS' },

            { kind: 'action', category: 'Economic Data', col: 1, actionCode: 'ECST' },
            
            
            { kind: 'action', category: 'News & Research', col: 1, actionCode: 'NECO' },
            
            { kind: 'action', category: 'Monitors',           col: 1, actionCode: 'CRIS' },
            { kind: 'action', category: 'Monitors',           col: 1, actionCode: 'IFMO' },
            
            
            { kind: 'action', category: 'Analytics',     col: 2, actionCode: 'WIRP' },
            { kind: 'action', category: 'Analytics',           col: 2, actionCode: 'ECSU' },

            { kind: 'action', category: 'Forecasts', col: 2, actionCode: 'ECFC' },

            
        ]
    },







    commodities: {
        id: 'commodities',
        title: () => 'Commodities',
        parent: 'main',
        entries: [
            { kind: 'action', category: 'Market Surveillance', col: 1, actionCode: 'TOP' },
            { kind: 'folder', category: '', col: 2, targetLevel: 'analyze_commodity', label: '__ANALYZE_CURRENT_COMMODITY__', highlight: true }
        ]
    },

    analyze_commodity: {
        id: 'analyze_commodity',
        title: (tk) => {
            const sym = getActiveCommodityLabel(tk);
            return sym ? `Analyze ${sym} Commodity` : 'Analyze Commodity';
        },
        parent: 'commodities',
        entries: [
            { kind: 'action', category: 'Commodity Overview', col: 1, actionCode: 'DES' },
            { kind: 'action', category: 'Commodity Overview', col: 1, actionCode: 'CN' },
            { kind: 'action', category: 'Charting', col: 1, actionCode: 'GP' }
        ]
    },

    currencies: {
        id: 'currencies',
        title: () => 'Currencies',
        parent: 'main',
        entries: [
            { kind: 'action', category: 'Market Surveillance', col: 1, actionCode: 'ECST' },
            { kind: 'folder', category: '', col: 2, targetLevel: 'analyze_currency', label: '__ANALYZE_CURRENT_CURRENCY__', highlight: true }
        ]
    },

    analyze_currency: {
        id: 'analyze_currency',
        title: (tk) => {
            const sym = getActiveCurrencyLabel(tk);
            return sym ? `Analyze ${sym} Currency` : 'Analyze Currency';
        },
        parent: 'currencies',
        entries: [
            { kind: 'action', category: 'Currency Overview', col: 1, actionCode: 'DES' },
            { kind: 'action', category: 'Currency Overview', col: 1, actionCode: 'CN' },
            { kind: 'action', category: 'Charting', col: 1, actionCode: 'GP' },
            { kind: 'action', category: 'Macro & FX', col: 2, actionCode: 'ECST' },
            { kind: 'action', category: 'FX', col: 2, actionCode: 'FXCA' },
        ]
    },

    portfolio: {
        id: 'portfolio',
        title: () => 'Portfolio Management & Risk',
        parent: 'main',
        entries: [
            { kind: 'action', category: 'Portfolio & Holdings', col: 1, actionCode: 'PORT' },
            { kind: 'action', category: 'Portfolio & Holdings', col: 1, actionCode: 'PSTK' },
            { kind: 'action', category: 'Portfolio & Holdings', col: 1, actionCode: 'PBND' },

            { kind: 'action', category: 'Cash Flows, Tax & Journal', col: 2, actionCode: 'PHIS' },
            { kind: 'action', category: 'Cash Flows, Tax & Journal', col: 2, actionCode: 'PTAX' },
            { kind: 'action', category: 'Cash Flows, Tax & Journal', col: 2, actionCode: 'PJRN' }
        ]
    },


};

let bbgCurrentLevel: BbgLevelId = 'analyze';
let bbgSelectedIndex = -1;


function getActiveCommodityLabel(explicitTicker: string | null): string | null {
    if (explicitTicker) return resolveAssetSymbol(explicitTicker);
    if (currentAssetClass === 'commodity' && currentLoadedTicker) return currentLoadedTicker;
    return lastLoadedByClass.commodity;
}

function getActiveCurrencyLabel(explicitTicker: string | null): string | null {
    if (explicitTicker) return resolveAssetSymbol(explicitTicker);
    if (currentAssetClass === 'currency' && currentLoadedTicker) return currentLoadedTicker;
    return lastLoadedByClass.currency;
}


function getActiveIndexLabel(explicitTicker: string | null): string | null {
    if (explicitTicker) return explicitTicker;
    if (weiState?.imapData?.index?.name) return weiState.imapData.index.name;
    if (weiState?.imapIndexId) return weiState.imapIndexId;
    if (currentLoadedTicker && currentLoadedTicker.startsWith('^')) return currentLoadedTicker;
    return null;
}


function getBreadcrumbTrail(levelId: BbgLevelId): BbgLevelDef[] {
    const trail: BbgLevelDef[] = [];
    let cur: BbgLevelId | null = levelId;
    while (cur) {
        const def: BbgLevelDef = getBbgLevelDef(cur);
        trail.unshift(def);
        cur = def.parent;
    }
    return trail;
}

function getBbgLevelDef(levelId: BbgLevelId): BbgLevelDef {
    if (BBG_LEVELS[levelId]) return BBG_LEVELS[levelId];
    const prettyName = levelId.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    return {
        id: levelId,
        title: () => `${prettyName} (WIP)`,
        parent: 'main',
        entries: []
    };
}

function getLevelRows(levelId: BbgLevelId, activeTicker: string | null): ResolvedBbgRow[] {
    const level = getBbgLevelDef(levelId);
    let itemNum = 0;

    return level.entries.map((entry) => {
        if (entry.kind === 'header') {
            const act = entry.actionCode ? BBG_ACTIONS[entry.actionCode] : undefined;
            return {
                num: 0,
                kind: 'header',
                category: '',
                col: entry.col,
                label: entry.label || act?.label || '',
                action: act,
                targetLevel: entry.targetLevel
            };
        }

        itemNum++;

        if (entry.kind === 'folder') {
            let label = entry.label || '';
            if (entry.label === '__ANALYZE_CURRENT__') {
                label = activeTicker ? `Analyze ${activeTicker} Equity` : 'Analyze Equity';
            } else if (entry.label === '__ANALYZE_CURRENT_INDEX__') {
                const idx = getActiveIndexLabel(activeTicker);
                label = idx ? `Analyze ${idx} Index` : 'Analyze Index';
            } else if (entry.label === '__ANALYZE_CURRENT_COMMODITY__') {
                const cmd = getActiveCommodityLabel(activeTicker);
                label = cmd ? `Analyze ${cmd} Commodity` : 'Analyze Commodity';
            } else if (entry.label === '__ANALYZE_CURRENT_CURRENCY__') {
                const fx = getActiveCurrencyLabel(activeTicker);
                label = fx ? `Analyze ${fx} Currency` : 'Analyze Currency';
            }


            return {
                num: itemNum,
                kind: 'folder',
                category: entry.category || '',
                col: entry.col,
                label,
                highlight: entry.highlight,
                targetLevel: entry.targetLevel
            };
        }


        const act = entry.actionCode ? BBG_ACTIONS[entry.actionCode] : undefined;
        return {
            num: itemNum,
            kind: 'action',
            category: entry.category || '',
            col: entry.col,
            code: act?.code || entry.actionCode || 'WIP',
            label: entry.label || act?.label || 'Wkrótce...',
            action: act
        };
    });
}

function activateBbgRow(row: ResolvedBbgRow, explicitTicker: string | null, input: HTMLInputElement) {
    if (row.targetLevel) {
        input.value = explicitTicker ? `${explicitTicker} ` : '';
        setBbgLevel(row.targetLevel);
        input.focus();
        return;
    }
    if (row.action) {
        closeBbgMenu();
        navigateToBbgAction(row.action, explicitTicker);
    }
}


function findBbgActionByToken(token: string): BbgActionDef | null {
    const t = token.trim().toUpperCase();
    if (!t) return null;
    return (
        BBG_ALL_ACTIONS.find(
            a => a.code === t || (a.aliases && a.aliases.includes(t))
        ) || null
    );
}

function isLikelyTickerToken(token: string): boolean {
    return /^[A-Z0-9^][A-Z0-9.\-=]{0,9}$/.test(token);
}

interface ParsedBbgCommand {
    ticker: string | null;
    action: BbgActionDef | null;
    levelNum: number | null;
    filterText: string;
}

function parseBbgCommand(rawInput: string): ParsedBbgCommand {
    const cleaned = rawInput.trim().toUpperCase();
    if (!cleaned) return { ticker: null, action: null, levelNum: null, filterText: '' };

    const parts = cleaned.split(/\s+/).filter(Boolean);

    if (parts.length === 1) {
        if (/^\d+$/.test(parts[0])) {
            return { ticker: null, action: null, levelNum: parseInt(parts[0], 10), filterText: parts[0] };
        }
        const directAct = findBbgActionByToken(parts[0]);
        if (directAct) return { ticker: null, action: directAct, levelNum: null, filterText: parts[0] };
        return {
            ticker: isLikelyTickerToken(parts[0]) ? parts[0] : null,
            action: null,
            levelNum: null,
            filterText: parts[0]
        };
    }

    // np. "NVDA FA" lub "FA NVDA"
    const lastAct = findBbgActionByToken(parts[parts.length - 1]);
    if (lastAct && isLikelyTickerToken(parts[0]) && !findBbgActionByToken(parts[0])) {
        return { ticker: parts[0], action: lastAct, levelNum: null, filterText: parts[parts.length - 1] };
    }

    const firstAct = findBbgActionByToken(parts[0]);
    if (firstAct && isLikelyTickerToken(parts[parts.length - 1])) {
        return { ticker: parts[parts.length - 1], action: firstAct, levelNum: null, filterText: parts[0] };
    }

    if (isLikelyTickerToken(parts[0]) && !findBbgActionByToken(parts[0])) {
        return { ticker: parts[0], action: null, levelNum: null, filterText: parts.slice(1).join(' ') };
    }

    return { ticker: null, action: null, levelNum: null, filterText: cleaned };
}

function syncDupontButtonVisual(active: boolean) {
    const dupontBtn = document.getElementById('show-dupont-piramid');
    const toggleWatchlistBtn = document.getElementById('hide-watchlist-btn') ?? document.getElementById('toggle-watchlist-btn');

    isDupontViewActive = active;
    if (active) {
        document.body.classList.add('sidebar-hidden');
        if (dupontBtn) {
            dupontBtn.style.color = 'var(--text-primary)';
            dupontBtn.innerHTML = '<i class="fa-solid fa-list"></i>';
            dupontBtn.title = 'Wróć do standardowej listy wskaźników';
        }
        if (toggleWatchlistBtn) toggleWatchlistBtn.style.display = 'none';
    } else {
        if (dupontBtn) {
            dupontBtn.style.color = 'var(--text-secondary)';
            dupontBtn.innerHTML = '<i class="fa-solid fa-play fa-rotate-270"></i>';
            dupontBtn.title = 'Otwórz piramidę Dupont';
        }
        if (toggleWatchlistBtn) toggleWatchlistBtn.style.display = 'block';
    }
    updateActiveFunctionHeader();
}


const WEI_INDEX_ALIAS_MAP: Record<string, string> = {
    // Americas
    DJI: 'DJI', '^DJI': 'DJI', DOW: 'DJI',
    SPX: 'SPX', '^GSPC': 'SPX', SP500: 'SPX', GSPC: 'SPX',
    IXIC: 'IXIC', '^IXIC': 'IXIC', NDX: 'IXIC', NASDAQ: 'IXIC',
    TSX: 'TSX', '^GSPTSE': 'TSX',
    IPC: 'IPC', '^MXX': 'IPC',
    IBOV: 'IBOV', '^BVSP': 'IBOV',
    RUT: 'RUT', '^RUT': 'RUT', RUSSELL: 'RUT', RUSSELL2000: 'RUT',
    // EMEA
    SX5E: 'SX5E', '^STOXX50E': 'SX5E', STOXX50: 'SX5E',
    UKX: 'UKX', '^FTSE': 'UKX', FTSE: 'UKX', FTSE100: 'UKX',
    CAC: 'CAC', '^FCHI': 'CAC', CAC40: 'CAC',
    DAX: 'DAX', '^GDAXI': 'DAX', GDAXI: 'DAX',
    IBEX: 'IBEX', '^IBEX': 'IBEX',
    FTSEMIB: 'FTSEMIB', 'FTSEMIB.MI': 'FTSEMIB',
    OMX: 'OMX', '^OMX': 'OMX',
    SMI: 'SMI', '^SSMI': 'SMI',
    WIG20: 'WIG20', 'WIG20.WA': 'WIG20',
    MWIG40: 'MWIG40', 'MWIG40.WA': 'MWIG40', MWIG: 'MWIG40',
    SWIG80: 'SWIG80', 'SWIG80.WA': 'SWIG80', SWIG: 'SWIG80',
    // Asia/Pacific
    NKY: 'NKY', '^N225': 'NKY', NIKKEI: 'NKY',
    HSI: 'HSI', '^HSI': 'HSI',
    CSI300: 'CSI300', '000300.SS': 'CSI300',
    AS51: 'AS51', '^AXJO': 'AS51', ASX200: 'AS51'
};

const WEI_INDEX_YAHOO_MAP: Record<string, string> = {
    DJI: '^DJI',
    SPX: '^GSPC',
    IXIC: '^IXIC',
    RUT: '^RUT',
    TSX: '^GSPTSE',
    IPC: '^MXX',
    IBOV: '^BVSP',
    SX5E: '^STOXX50E',
    UKX: '^FTSE',
    CAC: '^FCHI',
    DAX: '^GDAXI',
    IBEX: '^IBEX',
    FTSEMIB: 'FTSEMIB.MI',
    OMX: '^OMX',
    SMI: '^SSMI',
    WIG20: 'WIG20.WA',
    MWIG40: 'MWIG40.WA',
    SWIG80: 'SWIG80.WA',
    NKY: '^N225',
    HSI: '^HSI',
    CSI300: '000300.SS',
    AS51: '^AXJO'
};

function resolveWeiYahooSymbol(explicitTicker?: string | null): string | null {
    const clean = explicitTicker?.trim().toUpperCase() || '';
    if (clean) {
        const mappedId = WEI_INDEX_ALIAS_MAP[clean];
        if (mappedId && WEI_INDEX_YAHOO_MAP[mappedId]) return WEI_INDEX_YAHOO_MAP[mappedId];
        return clean;
    }

    if (weiState.imapData?.index?.yahooSymbol) return weiState.imapData.index.yahooSymbol;
    if (weiState.imapIndexId && WEI_INDEX_YAHOO_MAP[weiState.imapIndexId]) {
        return WEI_INDEX_YAHOO_MAP[weiState.imapIndexId];
    }
    return null;
}


function resolveWeiIndexId(explicitTicker?: string | null): string {
    const tryMap = (raw?: string | null) => {
        if (!raw) return null;
        const clean = raw.trim().toUpperCase();
        return WEI_INDEX_ALIAS_MAP[clean] || null;
    };

    return (
        tryMap(explicitTicker) ||
        weiState.imapIndexId ||
        tryMap(currentLoadedTicker) ||
        'SPX'
    );
}


function navigateToBbgAction(action: BbgActionDef | null, explicitTicker: string | null) {
    const targetTab: MainTab = action
        ? action.tab
        : (TAB_LAYOUT[currentMainTab].standalone ? 'overview' : currentMainTab);

    if (action) {
        if (levelContainsAction(bbgCurrentLevel, action.code)) {
            bbgLastActionContext = { actionCode: action.code, levelId: bbgCurrentLevel };
        } else {
            bbgLastActionContext = null;
        }
    }


    document.querySelectorAll('.main-tab-btn').forEach(b => b.classList.remove('active'));
    const tabBtn = document.querySelector(`.main-tab-btn[data-maintab="${targetTab}"]`);
    if (tabBtn) tabBtn.classList.add('active');
    currentMainTab = targetTab;

    if (targetTab === 'statements' && action?.subTab) {
        currentTab = action.subTab;
        document.querySelectorAll('.tab-btn').forEach(b => {
            const el = b as HTMLElement;
            el.classList.toggle('active', el.dataset.tab === action.subTab);
        });
    }

    if ((targetTab === 'indicators' || (targetTab === 'statements' && currentTab === 'ratios')) && action?.dupont !== undefined) {
        syncDupontButtonVisual(action.dupont);
    } else if (targetTab === 'statements' && currentTab !== 'ratios' && isDupontViewActive) {
        syncDupontButtonVisual(false);
    }

    if (targetTab === 'wei') {
        if (action?.weiView && action.weiView !== 'wei') {
            weiState.view = action.weiView;
            weiState.imapIndexId = resolveWeiIndexId(explicitTicker);
            weiState.imapSector = null;
            weiState.imapIndustry = null;
        } else if (action?.weiView === 'wei') {
            weiState.view = 'wei';
        }
    }


    if (targetTab === 'portfolio' && action?.portfolioView) {
        pendingPortfolioView = action.portfolioView;
        currentPortfolioView = action.portfolioView;
    }


    syncMainTabLayout(currentMainTab);


    const rawExplicit = explicitTicker?.trim().toUpperCase() || null;
    let tickerToUse = rawExplicit ? resolveAssetSymbol(rawExplicit) : null;

    // Jeśli użytkownik uruchomił DES/GP/CN z poziomu Analyze bez podania nowego tickera,
    // dobierz ostatni symbol dla tej klasy aktywów (lub domyślny: ^GSPC / GC=F / EURUSD=X)
    if (!tickerToUse && (targetTab === 'overview' || targetTab === 'ta' || targetTab === 'news')) {
        if (bbgCurrentLevel === 'analyze_index') {
            tickerToUse = resolveWeiYahooSymbol(null) || lastLoadedByClass.index;
        } else if (bbgCurrentLevel === 'analyze_commodity') {
            tickerToUse = getActiveCommodityLabel(null);
        } else if (bbgCurrentLevel === 'analyze_currency') {
            tickerToUse = getActiveCurrencyLabel(null);
        }
    }


    if (targetTab === 'ta') {
        const isFromIndexContext =
            bbgCurrentLevel === 'analyze_index' ||
            weiState.view !== 'wei' ||
            Boolean(tickerToUse && WEI_INDEX_ALIAS_MAP[tickerToUse]);

        const chartSymbol = isFromIndexContext
            ? (resolveWeiYahooSymbol(tickerToUse) || tickerToUse)
            : tickerToUse;

        if (chartSymbol) {
            currentLoadedTicker = chartSymbol;
            pendingSecTicker = chartSymbol;
            updateWatchlistButtonState();
            sendTickerToTa(chartSymbol);
        }
        return;
    }


    if (TAB_LAYOUT[targetTab].standalone) {
        renderActiveTab();
        return;
    }

    const neededTicker = tickerToUse || (pendingSecTicker && pendingSecTicker !== lastSecLoadedTicker ? pendingSecTicker : null);
    if (neededTicker && (neededTicker !== lastSecLoadedTicker || !rawSecData)) {
        pendingSecTicker = null;
        loadSecData(neededTicker);
        return;
    }

    renderActiveTab();
}

function getVisibleBbgRows(rawQuery: string): { rows: ResolvedBbgRow[]; isGlobalSearch: boolean } {
    const parsed = parseBbgCommand(rawQuery);
    const activeTicker = parsed.ticker || currentLoadedTicker;
    const levelRows = getLevelRows(bbgCurrentLevel, activeTicker);

    const f = parsed.filterText.toLowerCase();
    // Puste pole albo sam ticker (np. "NVDA") -> pokaż bieżący poziom hierarchii
    if (!f || (parsed.ticker && !parsed.action && parsed.filterText === parsed.ticker)) {
        return { rows: levelRows, isGlobalSearch: false };
    }

    // Wpisano numer pozycji (np. "1") -> dopasuj numer z aktualnego poziomu
    if (parsed.levelNum !== null) {
        return {
            rows: levelRows.filter(r => r.num === parsed.levelNum),
            isGlobalSearch: false
        };
    }
    

// Wpisano tekst/mnemonik -> szukaj globalnie po folderach i funkcjach
    const folderMatches: ResolvedBbgRow[] = Object.values(BBG_LEVELS)
        .filter(lvl => lvl.id !== 'main' && lvl.title(activeTicker).toLowerCase().includes(f))
        .map(lvl => ({
            num: 0,
            kind: 'folder' as const,
            category: 'Menus & Categories',
            col: 1 as const,
            label: lvl.title(activeTicker),
            highlight: lvl.id === 'analyze' || lvl.id === 'analyze_index',
            targetLevel: lvl.id
        }));

    const matchedActions = BBG_ALL_ACTIONS.filter(a => {
        const hay = `${a.code} ${(a.aliases || []).join(' ')} ${a.label}`.toLowerCase();
        return hay.includes(f);
    });

    const combined: ResolvedBbgRow[] = [
        ...folderMatches,
        ...matchedActions.map(act => ({
            num: 0,
            kind: 'action' as const,
            category: act.scope === 'company' ? 'Company Functions' : 'Market & Macro Functions',
            col: 1 as const,
            code: act.code,
            label: act.label,
            action: act
        }))
    ];

    const half = Math.ceil(combined.length / 2);
    combined.forEach((row, idx) => {
        row.num = idx + 1;
        row.col = idx < half ? 1 : 2;
    });

    return { rows: combined, isGlobalSearch: true };

}

function setBbgLevel(levelId: BbgLevelId) {
    bbgCurrentLevel = levelId;
    bbgSelectedIndex = -1;
    renderBbgMenu();
}

function renderBbgMenu() {
    const grid = document.getElementById('bbg-menu-grid');
    const previewEl = document.getElementById('bbg-cmd-preview');
    const bcPathEl = document.getElementById('bbg-breadcrumb-path');
    const backBtn = document.getElementById('bbg-back-btn');
    const input = document.getElementById('bbg-cmd-input') as HTMLInputElement | null;
    if (!grid || !input) return;

    const raw = input.value;
    const parsed = parseBbgCommand(raw);
    const activeTicker = parsed.ticker || currentLoadedTicker;

    // 1. Render klikalnego breadcrumba
    if (bcPathEl) {
        const trail = getBreadcrumbTrail(bbgCurrentLevel);
        bcPathEl.innerHTML =
            `<i class="fa-solid fa-house"></i>` +
            trail
                .map((lvl, idx) => {
                    const isLast = idx === trail.length - 1;
                    const title = lvl.title(activeTicker);
                    const sep = idx > 0 ? `<span class="bbg-bc-sep">&gt;</span>` : '';
                    return isLast
                        ? `${sep}<span class="bbg-bc-current">${title}</span>`
                        : `${sep}<span class="bbg-bc-link" data-bc-level="${lvl.id}">${title}</span>`;
                })
                .join('');

        bcPathEl.querySelectorAll('.bbg-bc-link').forEach(el => {
            el.addEventListener('click', (e) => {
                const lvl = (e.currentTarget as HTMLElement).dataset.bcLevel as BbgLevelId;
                if (lvl) {
                    input.value = parsed.ticker ? `${parsed.ticker} ` : '';
                    setBbgLevel(lvl);
                    input.focus();
                }
            });
        });
    }

    if (backBtn) {
    backBtn.style.display = getBbgLevelDef(bbgCurrentLevel).parent ? 'inline-flex' : 'none';
    }

    // 2. Pasek podglądu komendy
    const { rows, isGlobalSearch } = getVisibleBbgRows(raw);
    if (bbgSelectedIndex >= rows.length) bbgSelectedIndex = rows.length - 1;

    if (previewEl) {
        if (parsed.levelNum !== null && rows.length === 1) {
            const r = rows[0];
            previewEl.style.display = 'flex';
            previewEl.innerHTML = r.kind === 'folder'
                ? `<span>Pozycja <strong>${r.num})</strong> → Otwórz podmenu <strong>${r.label}</strong></span><span style="opacity:0.8;">Enter &lt;GO&gt;</span>`
                : `<span>Pozycja <strong>${r.num}) ${r.code}</strong> → Otwórz <strong>${r.label}</strong></span><span style="opacity:0.8;">Enter &lt;GO&gt;</span>`;
        } else if (parsed.ticker && parsed.action) {
            previewEl.style.display = 'flex';
            previewEl.innerHTML = `
                <span>Komenda: <strong>${parsed.ticker} ${parsed.action.code}</strong> → Załaduj <strong>${parsed.ticker}</strong> i otwórz <strong>${parsed.action.label}</strong></span>
                <span style="opacity: 0.8;">Enter &lt;GO&gt;</span>`;
        } else if (parsed.action) {
            const desc = parsed.action.scope === 'market'
                ? parsed.action.label
                : `${parsed.action.label}${currentLoadedTicker ? ` (${currentLoadedTicker})` : ''}`;
            previewEl.style.display = 'flex';
            previewEl.innerHTML = `
                <span>Funkcja: <strong>${parsed.action.code}</strong> → Otwórz <strong>${desc}</strong></span>
                <span style="opacity: 0.8;">Enter &lt;GO&gt;</span>`;
        } else if (parsed.ticker && raw.trim().split(/\s+/).length === 1) {
            previewEl.style.display = 'flex';
            previewEl.innerHTML = `
                <span>Ticker: <strong>${parsed.ticker}</strong> → Wybierz funkcję z menu lub naciśnij Enter, aby załadować <strong>${parsed.ticker}</strong></span>
                <span style="opacity: 0.8;">np. dopisz FA / GP / OWN</span>`;
        } else {
            previewEl.style.display = 'none';
        }
    }

    // 3. Render 2-kolumnowej siatki
    if (rows.length === 0) {
        grid.innerHTML = `
            <div style="grid-column: span 2; text-align: center; padding: 36px 12px; color: #7c8291; font-size: 13px;">
                Brak pasującej funkcji dla „${raw.trim()}”. Naciśnij <strong>Enter</strong>, aby wyszukać jako ticker.
            </div>`;
        return;
    }

    const levelDef = getBbgLevelDef(bbgCurrentLevel);
    const catHeaders = isGlobalSearch ? {} : (levelDef.categoryHeaders || {});

    const renderColumn = (colNum: 1 | 2) => {
        const colRows = rows.filter(r => r.col === colNum);

        const groups: { catName: string; items: ResolvedBbgRow[] }[] = [];
        for (const r of colRows) {
            if (r.kind === 'header') {
                groups.push({ catName: '', items: [r] });
                continue;
            }
            const last = groups[groups.length - 1];
            if (last && last.items[0]?.kind !== 'header' && last.catName === r.category) {
                last.items.push(r);
            } else {
                groups.push({ catName: r.category, items: [r] });
            }
        }

        let html = '<div class="bbg-col">';
        for (const group of groups) {
            // Samodzielny nagłówek bez treści pod spodem
            if (group.items.length === 1 && group.items[0].kind === 'header') {
                const h = group.items[0];
                const flatIdx = rows.indexOf(h);
                const isClickable = Boolean(h.action || h.targetLevel);
                const selClass = flatIdx === bbgSelectedIndex ? 'selected' : '';
                html += `
                    <div class="bbg-category-title ${isClickable ? 'is-clickable bbg-menu-item-trigger' : ''} ${selClass}"
                         ${isClickable ? `data-row-idx="${flatIdx}"` : ''}>
                        ${h.label}
                    </div>`;
                continue;
            }

            const catTarget = group.catName ? catHeaders[group.catName] : undefined;
            const clickableClass = catTarget ? 'is-clickable' : '';
            const dataAttr = catTarget ? `data-cat-header="${group.catName.replace(/"/g, '&quot;')}"` : '';

            html += `<div>`;
            if (group.catName) {
                html += `<div class="bbg-category-title ${clickableClass}" ${dataAttr}>${group.catName}</div>`;
            }

            for (const item of group.items) {
                const flatIdx = rows.indexOf(item);
                const selClass = flatIdx === bbgSelectedIndex ? 'selected' : '';

                if (item.kind === 'folder') {
                    const hlClass = item.highlight ? 'is-highlight' : '';
                    html += `
                        <div class="bbg-menu-item is-folder ${hlClass} ${selClass}" data-row-idx="${flatIdx}">
                            <span class="bbg-item-num">${item.num})</span>
                            <span class="bbg-folder-label">${item.label}</span>
                            <span class="bbg-folder-arrow">&gt;</span>
                        </div>`;
                } else {
                    html += `
                        <div class="bbg-menu-item ${selClass}" data-row-idx="${flatIdx}">
                            <span class="bbg-item-num">${item.num})</span>
                            <span class="bbg-item-code">${item.code}</span>
                            <span class="bbg-item-label">${item.label}</span>
                        </div>`;
                }
            }
            html += '</div>';
        }
        html += '</div>';
        return html;
    };



    const searchHeader = isGlobalSearch
        ? `<div style="grid-column: span 2; font-size: 11px; color: #9ca3af; margin-bottom: -8px;">Wyniki wyszukiwania globalnego (${rows.length}):</div>`
        : '';

        grid.innerHTML = searchHeader + renderColumn(1) + renderColumn(2);

    // 1. Kliknięcie w pozycję menu lub folder (tego brakowało)
    grid.querySelectorAll('.bbg-menu-item, .bbg-menu-item-trigger').forEach(el => {
        el.addEventListener('click', (e) => {
            const idx = Number((e.currentTarget as HTMLElement).dataset.rowIdx);
            const row = rows[idx];
            if (!row) return;
            activateBbgRow(row, parsed.ticker, input);
        });
    });


    // 2. Kliknięcie w klikalny nagłówek kategorii (np. News >)
    grid.querySelectorAll('.bbg-category-title.is-clickable').forEach(el => {
        el.addEventListener('click', (e) => {
            const catName = (e.currentTarget as HTMLElement).dataset.catHeader || '';
            const target = catHeaders[catName];
            if (!target) return;

            if (target.actionCode && BBG_ACTIONS[target.actionCode]) {
                closeBbgMenu();
                navigateToBbgAction(BBG_ACTIONS[target.actionCode], parsed.ticker);
                return;
            }
            if (target.targetLevel) {
                input.value = parsed.ticker ? `${parsed.ticker} ` : '';
                setBbgLevel(target.targetLevel);
                input.focus();
            }
        });
    });

}



function executeBbgCommandInput() {
    const input = document.getElementById('bbg-cmd-input') as HTMLInputElement | null;
    if (!input) return;

    const raw = input.value.trim();
    if (!raw) return;

    const parsed = parseBbgCommand(raw);
    const { rows } = getVisibleBbgRows(raw);

    if (bbgSelectedIndex >= 0 && rows[bbgSelectedIndex]) {
        activateBbgRow(rows[bbgSelectedIndex], parsed.ticker, input);
        return;
    }

    if (parsed.levelNum !== null && rows.length === 1) {
        activateBbgRow(rows[0], parsed.ticker, input);
        return;
    }

    if (parsed.action) {
        closeBbgMenu();
        navigateToBbgAction(parsed.action, parsed.ticker);
        return;
    }

    if (parsed.ticker && parsed.filterText && parsed.filterText !== parsed.ticker && rows.length > 0) {
        activateBbgRow(rows[0], parsed.ticker, input);
        return;
    }

    if (parsed.ticker && raw.split(/\s+/).length === 1) {
        closeBbgMenu();
        navigateToBbgAction(null, parsed.ticker);
        return;
    }

    if (rows.length > 0) {
        activateBbgRow(rows[0], parsed.ticker, input);
    }
}

let bbgCloseTimer: ReturnType<typeof setTimeout> | null = null;

let bbgLastActionContext: { actionCode: string; levelId: BbgLevelId } | null = null;

function levelContainsAction(levelId: BbgLevelId, actionCode: string): boolean {
    const def = BBG_LEVELS[levelId];
    if (!def) return false;
    if (def.entries.some(e => e.actionCode === actionCode)) return true;
    if (def.categoryHeaders && Object.values(def.categoryHeaders).some(h => h.actionCode === actionCode)) {
        return true;
    }
    return false;
}

function getCurrentActiveActionCode(): string | null {
    if (currentMainTab === 'wei') {
        if (weiState.view === 'imap') return 'IMAP';
        if (weiState.view === 'memb') return 'MEMB';
        if (weiState.view === 'mov') return 'MOV';
        if (weiState.view === 'ics') return 'ICS';
        return 'WEI';
    }
    if (currentMainTab === 'indicators') {
        return isDupontViewActive ? 'DUPONT' : 'RATIOS';
    }

    if (currentMainTab === 'statements') {
        if (currentTab === 'balance') return 'BS';
        if (currentTab === 'cashflow') return 'CF';
        if (currentTab === 'ratios') return isDupontViewActive ? 'DUPONT' : 'RATIOS';
        if (currentTab === 'segments') return 'SEG';
        return 'IS';
    }

    if (currentMainTab === 'portfolio') {
    const pfAct = BBG_ALL_ACTIONS.find(
        a => a.tab === 'portfolio' && a.portfolioView === currentPortfolioView
    );
        return pfAct ? pfAct.code : 'PORT';
    }
    const found = BBG_ALL_ACTIONS.find(a => a.tab === currentMainTab);
    return found ? found.code : null;
}

function resolveBbgLevelForCurrentView(): BbgLevelId {
    const activeCode = getCurrentActiveActionCode();
    if (!activeCode) return currentLoadedTicker ? 'analyze' : 'main';

    // Funkcje współdzielone między klasami aktywów -> zawsze kieruj po aktualnej klasie tickera
    if (activeCode === 'DES' || activeCode === 'GP' || activeCode === 'CN') {
        const cls = detectAssetClass(currentLoadedTicker, currentQuoteInfo);
        if (cls === 'index') return 'analyze_index';
        if (cls === 'commodity') return 'analyze_commodity';
        if (cls === 'currency') return 'analyze_currency';
        return 'analyze';
    }

    // Jeśli użytkownik otworzył tę funkcję bezpośrednio z konkretnego poziomu (np. EVTS z Equities vs Economic), zachowaj ten poziom
    if (bbgLastActionContext && bbgLastActionContext.actionCode === activeCode) {
        return bbgLastActionContext.levelId;
    }

    // Wyjątek dla TOP: domyślnie Main Menu
    if (activeCode === 'TOP') return 'main';

    // Automatyczne wyszukanie poziomu w BBG_LEVELS (nowe funkcje dodane do BBG_LEVELS zadziałają same)
    const searchOrder: BbgLevelId[] = [
        'portfolio',
        'economic',
        'indices',
        'analyze_index',
        'commodities',
        'analyze_commodity',
        'currencies',
        'analyze_currency',
        'equities',
        'analyze',
        'main'
    ];

    for (const lvlId of searchOrder) {
        if (levelContainsAction(lvlId, activeCode)) {
            return lvlId;
        }
    }

    return currentLoadedTicker ? 'analyze' : 'main';
}



function openBbgMenu(initialLevel?: BbgLevelId) {
    const modal = document.getElementById('bbg-menu-modal');
    const input = document.getElementById('bbg-cmd-input') as HTMLInputElement | null;
    if (!modal || !input) return;

    if (bbgCloseTimer) {
        clearTimeout(bbgCloseTimer);
        bbgCloseTimer = null;
    }

    modal.classList.remove('is-closing');
    bbgCurrentLevel = initialLevel || resolveBbgLevelForCurrentView();
    bbgSelectedIndex = -1;
    input.value = '';
    modal.style.display = 'flex';
    renderBbgMenu();
    window.focus();
    setTimeout(() => input.focus(), 10);
}


function closeBbgMenu() {
    const modal = document.getElementById('bbg-menu-modal');
    if (!modal || modal.style.display === 'none' || modal.classList.contains('is-closing')) return;

    modal.classList.add('is-closing');
    bbgCloseTimer = setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('is-closing');
        bbgCloseTimer = null;
    }, 140);
}


document.addEventListener('DOMContentLoaded', () => {
    const menuBtn = document.getElementById('bbg-menu-btn');
    const modal = document.getElementById('bbg-menu-modal');
    const closeBtn = document.getElementById('bbg-menu-close');
    const goBtn = document.getElementById('bbg-cmd-go');
    const backBtn = document.getElementById('bbg-back-btn');
    const input = document.getElementById('bbg-cmd-input') as HTMLInputElement | null;

    menuBtn?.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (modal?.style.display === 'flex') closeBbgMenu();
        else openBbgMenu();
    });

    updateActiveFunctionHeader();
    document.getElementById('active-function-badge')?.addEventListener('click', () => {
        openBbgMenu();
    });

    closeBtn?.addEventListener('click', closeBbgMenu);
    goBtn?.addEventListener('click', executeBbgCommandInput);

    // w DOMContentLoaded (backBtn):
    backBtn?.addEventListener('click', () => {
        const parent = getBbgLevelDef(bbgCurrentLevel).parent;
        if (parent) {
            setBbgLevel(parent);
            input?.focus();
        }
    });

    modal?.addEventListener('click', (e) => {
        if (e.target === modal) closeBbgMenu();
    });

    input?.addEventListener('input', () => {
        bbgSelectedIndex = -1;
        renderBbgMenu();
    });

    input?.addEventListener('keydown', (e) => {
        const { rows } = getVisibleBbgRows(input.value);
        if (e.key === 'Enter') {
            e.preventDefault();
            executeBbgCommandInput();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            closeBbgMenu();
        } else if (e.key === 'Backspace' && input.value === '' && getBbgLevelDef(bbgCurrentLevel).parent) {
            e.preventDefault();
            setBbgLevel(getBbgLevelDef(bbgCurrentLevel).parent!);
        } else if (e.key === 'ArrowDown' && rows.length > 0) {
            e.preventDefault();
            bbgSelectedIndex = (bbgSelectedIndex + 1) % rows.length;
            renderBbgMenu();
        } else if (e.key === 'ArrowUp' && rows.length > 0) {
            e.preventDefault();
            bbgSelectedIndex = bbgSelectedIndex <= 0 ? rows.length - 1 : bbgSelectedIndex - 1;
            renderBbgMenu();
        }
    });

    document.addEventListener('keydown', (e) => {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
            e.preventDefault();
            if (modal?.style.display === 'flex') closeBbgMenu();
            else openBbgMenu();
        } else if (e.key === 'Escape' && modal?.style.display === 'flex') {
            closeBbgMenu();
        }
    });
});

function loadAndRenderFinderTab() {
    return
}

function loadAndRenderCompanyCalendarTab() {
    return
}

function loadAndRenderWatchlistsTab() {
    return
}

// ==========================================
// --- MODUŁ KPI COMPARISON / DRIVERS (KPIC) ---
// ==========================================

let currentKpicData: any = null;
let kpicLoadedTicker: string | null = null;
let kpicLoading = false;
let kpicCategoryFilter: 'operational' | 'all' | 'segment' | 'financial' = 'operational';
let kpicSourceMode: 'auto' | 'stockie' | 'businessofapps' | 'sec_edgar' = 'auto';
let kpicSearchQuery = '';
let kpicCustomUrl = '';
let kpicSelectedMetricId: string | null = null;
let kpicChartInstance: any = null;

function escapeKpicHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

async function loadAndRenderKpicTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderKpicTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && kpicLoadedTicker === tk && currentKpicData) {
        renderKpicTab();
        return;
    }

    kpicLoading = true;
    renderKpicTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getKpicData
            ? await api.getKpicData({
                  ticker: tk,
                  companyName: currentQuoteInfo?.name || tk,
                  customUrl: kpicCustomUrl || undefined,
                  preferSource: kpicSourceMode,
                  forceRefresh
              })
            : null;

        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentKpicData = res;
            kpicLoadedTicker = tk;
            kpicSelectedMetricId = res?.metrics?.[0]?.id || null;
        }
    } catch (err) {
        console.error('Błąd ładowania KPIC:', err);
        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentKpicData = null;
        }
    } finally {
        kpicLoading = false;
        if (currentMainTab === 'kpic') renderKpicTab();
    }
}

function renderKpicChart(metric: any) {
    if (kpicChartInstance) {
        kpicChartInstance.destroy();
        kpicChartInstance = null;
    }

    const ctx = document.getElementById('kpic-main-chart') as HTMLCanvasElement | null;
    if (!ctx || !metric || !Array.isArray(metric.series) || metric.series.length === 0) return;

    const labels = metric.series.map((p: any) => p.period);
    const values = metric.series.map((p: any) => p.value);

    kpicChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [
                {
                    label: `${metric.name}${metric.unit ? ` (${metric.unit})` : ''}`,
                    data: values,
                    backgroundColor: 'rgba(68, 138, 255, 0.78)',
                    borderColor: '#448AFF',
                    borderWidth: 1,
                    borderRadius: 4,
                    barPercentage: 0.65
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
                    labels: { color: 'var(--text-primary)', boxWidth: 10 }
                },
                tooltip: {
                    callbacks: {
                        label: (c: any) => {
                            const pt = metric.series[c.dataIndex];
                            return `${metric.name}: ${pt?.raw || c.parsed.y}${metric.unit && !String(pt?.raw || '').includes(metric.unit) ? ' ' + metric.unit : ''}`;
                        }
                    }
                }
            },
            scales: {
                x: { grid: { display: false }, ticks: { color: 'var(--text-secondary)' } },
                y: { grid: { color: 'rgba(150,150,150,0.1)' }, ticks: { color: 'var(--text-secondary)' } }
            }
        }
    });
}

function renderKpicTab() {
    const container = document.getElementById('kpic-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby pobrać jej drivery operacyjne (KPI).
            </div>`;
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();

    if (kpicLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 64px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 22px; margin-bottom: 10px; display: block; color: var(--accent-color, #2962FF);"></i>
                Pobieranie driverów operacyjnych KPI dla <strong>${escapeKpicHtml(tk)}</strong> (Stockie.io → fallback SEC EDGAR)...
            </div>`;
        return;
    }

    const d = currentKpicData;
    const allMetrics: any[] = Array.isArray(d?.metrics) ? d.metrics : [];
    const highlights: string[] = Array.isArray(d?.highlights) ? d.highlights : [];

    const counts = {
        all: allMetrics.length,
        operational: allMetrics.filter(m => m.category === 'operational').length,
        segment: allMetrics.filter(m => m.category === 'segment').length,
        financial: allMetrics.filter(m => m.category === 'financial').length
    };

    // Jeśli filtr operacyjny jest pusty, ale istnieją inne metryki, pokaż wszystkie
    const effectiveFilter =
        kpicCategoryFilter === 'operational' && counts.operational === 0 && counts.all > 0
            ? 'all'
            : kpicCategoryFilter;

    const q = kpicSearchQuery.trim().toLowerCase();
    const filtered = allMetrics.filter(m => {
        if (effectiveFilter !== 'all' && m.category !== effectiveFilter) return false;
        if (q && !m.name.toLowerCase().includes(q)) return false;
        return true;
    });

    const activeMetric =
        filtered.find(m => m.id === kpicSelectedMetricId) || filtered[0] || null;
    if (activeMetric) kpicSelectedMetricId = activeMetric.id;

    // Zbieramy unikalne okresy (np. ostatnie 8 kolumn) dla tabeli zbiorczej
    const periodSortVal = (p: string): number => {
        const s = String(p || '').trim();
        let m = s.match(/^Q([1-4])\s*'?(\d{2,4})$/i);
        if (m) return (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) * 10 + Number(m[1]);
        m = s.match(/^(\d{4})\s*Q([1-4])$/i);
        if (m) return Number(m[1]) * 10 + Number(m[2]);
        m = s.match(/^(?:FY\s*'?)?(\d{4})$/i);
        if (m) return Number(m[1]) * 10;
        return /^TTM$/i.test(s) ? 99999 : 0;
    };

    const periodSet = new Set<string>();
    filtered.forEach(m => (m.series || []).forEach((p: any) => periodSet.add(p.period)));
    const allPeriods = Array.from(periodSet)
        .sort((a, b) => periodSortVal(a) - periodSortVal(b))
        



    

    const sourceBadge =
        d?.source === 'stockie'
            ? `<span style="background: rgba(60,216,89,0.18); color: #3CD859; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">STOCKIE.IO</span>`
            : d?.source === 'businessofapps'
            ? `<span style="background: rgba(0,176,255,0.18); color: #00B0FF; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">BUSINESS OF APPS</span>`
            : d?.source === 'sec_edgar'
            ? `<span style="background: rgba(255,179,0,0.18); color: #FFB300; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">SEC EDGAR (FALLBACK)</span>`
            : `<span style="background: rgba(150,150,150,0.16); color: var(--text-secondary); padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">BRAK DANYCH</span>`;



    const catBadge = (cat: string) => {
        if (cat === 'operational') return `<span style="background: rgba(68,138,255,0.16); color: #448AFF; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700;">DRIVER</span>`;
        if (cat === 'segment') return `<span style="background: rgba(179,136,255,0.16); color: #B388FF; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700;">SEGMENT</span>`;
        return `<span style="background: rgba(150,150,150,0.16); color: var(--text-secondary); padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 600;">FIN</span>`;
    };

    const tbodyHtml =
        filtered.length === 0
            ? `<tr><td colspan="${4 + allPeriods.length}" style="text-align: center; padding: 40px; color: var(--text-secondary);">Brak metryk KPI dla wybranych filtrów. Możesz zmienić źródło lub wkleić bezpośredni URL ze Stockie.io / BusinessOfApps.</td></tr>`
            : filtered
                  .map(m => {
                      const isSel = activeMetric && m.id === activeMetric.id;
                      const seriesMap = new Map<string, any>();
                      (m.series || []).forEach((p: any) => seriesMap.set(p.period, p));

                      const yoy = m.yoyChangePct;
                      const yoyStr = yoy != null ? `${yoy >= 0 ? '+' : ''}${yoy.toFixed(1)}%` : '—';
                      const yoyColor =
                          yoy == null ? 'var(--text-secondary)' : yoy >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';

                      const periodCells = allPeriods
                          .map(per => {
                              const pt = seriesMap.get(per);
                              return `<td style="text-align: right; color: var(--text-primary);">${pt ? escapeKpicHtml(pt.raw || String(pt.value ?? '—')) : '—'}</td>`;
                          })
                          .join('');

                      return `
                        <tr class="row-normal kpic-metric-row" data-metric-id="${escapeKpicHtml(m.id)}"
                            style="cursor: pointer; ${isSel ? 'background: rgba(41,98,255,0.14);' : ''}">
                            <td class="sticky-col" style="text-align: left; font-weight: ${isSel ? '700' : '500'}; color: var(--text-primary);">
                                <div style="display: flex; align-items: center; gap: 6px;">
                                    ${catBadge(m.category)}
                                    <span>${escapeKpicHtml(m.name)}</span>
                                </div>
                            </td>
                            <td style="text-align: right; color: var(--text-secondary); font-size: 11px;">${escapeKpicHtml(m.unit || '—')}</td>
                            <td style="text-align: right; font-weight: 700; color: var(--text-primary); white-space: nowrap;">
                                ${escapeKpicHtml(m.latestValue)} <span style="font-size: 10px; color: var(--text-secondary); font-weight: 400;">(${escapeKpicHtml(m.latestPeriod)})</span>
                            </td>
                            <td style="text-align: right; font-weight: 700; color: ${yoyColor}; white-space: nowrap;">${yoyStr}</td>
                            ${periodCells}
                        </tr>`;
                  })
                  .join('');

    const highlightsHtml =
        highlights.length > 0
            ? `<div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-left: 3px solid #FFB300; border-radius: 8px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px;">
                   <h3 style="margin: 0; font-size: 14px; color: var(--text-primary);">Kluczowe statystyki operacyjne</h3>
                   <div style="display: flex; flex-direction: column; gap: 6px; font-size: 12.5px; color: var(--text-primary); line-height: 1.45;">
                       ${highlights.map(h => `<div>• ${escapeKpicHtml(h)}</div>`).join('')}
                   </div>
               </div>`
            : '';

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 16px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
                        <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                            Operational KPIs (KPIC) · <span style="color: var(--text-secondary); font-weight: 500;">${escapeKpicHtml(d?.companyName || currentQuoteInfo?.name || tk)}</span>
                        </h2>
                        ${sourceBadge}
                    </div>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 3px;">
                        ${d?.sourceUrl ? `Źródło: <a href="${escapeKpicHtml(d.sourceUrl)}" target="_blank" style="color: #448AFF; text-decoration: none;">${escapeKpicHtml(d.sourceUrl)}</a>` : 'Stockie.io (primary) + BusinessOfApps.com (fallback)'}
                    </div>
                </div>

                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                    <button class="toggle-btn kpic-src-btn ${kpicSourceMode === 'auto' ? 'active' : ''}" data-src="auto" style="font-size: 11.5px; padding: 5px 10px;">Auto</button>
                    <button class="toggle-btn kpic-src-btn ${kpicSourceMode === 'stockie' ? 'active' : ''}" data-src="stockie" style="font-size: 11.5px; padding: 5px 10px;">Stockie.io</button>
                    <button class="toggle-btn kpic-src-btn ${kpicSourceMode === 'businessofapps' ? 'active' : ''}" data-src="businessofapps" style="font-size: 11.5px; padding: 5px 10px;">Business of Apps</button>
                    <button class="toggle-btn kpic-src-btn ${kpicSourceMode === 'sec_edgar' ? 'active' : ''}" data-src="sec_edgar" style="font-size: 11.5px; padding: 5px 10px;">SEC EDGAR</button>
                    <button id="kpic-refresh-btn" class="toggle-btn" style="font-size: 11.5px; padding: 5px 11px;">
                        <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                    </button>
                </div>

            </div>

            ${Array.isArray(d?.warnings) && d.warnings.length > 0 ? `
            <div style="background: rgba(255,179,0,0.1); border: 1px solid rgba(255,179,0,0.35); color: #FFB300; border-radius: 6px; padding: 8px 12px; font-size: 12px;">
                ${d.warnings.map((w: string) => `<div>• ${escapeKpicHtml(w)}</div>`).join('')}
            </div>` : ''}

            <!-- Pasek filtrów + ręczny URL -->
            <div style="display: flex; gap: 8px; flex-wrap: wrap; align-items: center; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px;">
                <button class="toggle-btn kpic-cat-btn ${effectiveFilter === 'operational' ? 'active' : ''}" data-cat="operational" style="font-size: 12px; padding: 5px 10px;">Drivery operacyjne (${counts.operational})</button>
                <button class="toggle-btn kpic-cat-btn ${effectiveFilter === 'all' ? 'active' : ''}" data-cat="all" style="font-size: 12px; padding: 5px 10px;">Wszystkie (${counts.all})</button>
                <button class="toggle-btn kpic-cat-btn ${effectiveFilter === 'segment' ? 'active' : ''}" data-cat="segment" style="font-size: 12px; padding: 5px 10px;">Segmenty (${counts.segment})</button>
                <button class="toggle-btn kpic-cat-btn ${effectiveFilter === 'financial' ? 'active' : ''}" data-cat="financial" style="font-size: 12px; padding: 5px 10px;">Finansowe (${counts.financial})</button>

                <input id="kpic-search-input" type="text" value="${escapeKpicHtml(kpicSearchQuery)}" placeholder="Filtruj KPI (np. subscribers, vehicles)..."
                    style="padding: 5px 9px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; width: 210px; outline: none;" />

                <div style="display: flex; gap: 6px; margin-left: auto; align-items: center;">
                    <input id="kpic-custom-url" type="text" value="${escapeKpicHtml(kpicCustomUrl)}" placeholder="Opcjonalny URL (stockie.io lub sec.gov)..."
                        style="padding: 5px 9px; border-radius: 6px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 11.5px; width: 250px; outline: none;" />
                    <button id="kpic-load-url-btn" class="toggle-btn" style="font-size: 11.5px; padding: 5px 10px;">Pobierz URL</button>
                </div>
            </div>

            <!-- Wykres wybranego drivera -->
            ${activeMetric ? `
            <div style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 14px;">
                <div style="display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 8px; flex-wrap: wrap; gap: 8px;">
                    <strong style="font-size: 14px; color: var(--text-primary);">${escapeKpicHtml(activeMetric.name)}</strong>
                    <span style="font-size: 12px; color: var(--text-secondary);">Kliknij dowolny wiersz w tabeli poniżej, aby przełączyć wykres</span>
                </div>
                <div style="height: 240px; width: 100%; position: relative;">
                    <canvas id="kpic-main-chart"></canvas>
                </div>
            </div>` : ''}

            ${highlightsHtml}

            <!-- Tabela historyczna KPI -->
            <div style="overflow-x: auto; border-radius: 8px; border: 1px solid var(--border-color);">
                <table class="tv-table" style="width: 100%; margin-bottom: 0;">
                    <thead>
                        <tr>
                            <th class="sticky-col" style="text-align: left; min-width: 240px;">KPI / Driver operacyjny</th>
                            <th style="text-align: right;">Jedn.</th>
                            <th style="text-align: right;">Ostatni</th>
                            <th style="text-align: right;">YoY</th>
                            ${allPeriods.map(p => `<th style="text-align: right;">${escapeKpicHtml(p)}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    if (activeMetric) renderKpicChart(activeMetric);
    setTimeout(() => {
        const tblWrap = container.querySelector('.tv-table')?.parentElement;
        if (tblWrap) tblWrap.scrollLeft = tblWrap.scrollWidth;
    }, 30);


    // Event listenery
    container.querySelectorAll('.kpic-metric-row').forEach(row => {
        row.addEventListener('click', (e) => {
            kpicSelectedMetricId = (e.currentTarget as HTMLElement).dataset.metricId || null;
            renderKpicTab();
        });
    });

    container.querySelectorAll('.kpic-cat-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            kpicCategoryFilter = (e.currentTarget as HTMLElement).dataset.cat as any;
            renderKpicTab();
        });
    });

    container.querySelectorAll('.kpic-src-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            kpicSourceMode = (e.currentTarget as HTMLElement).dataset.src as any;
            loadAndRenderKpicTab(true);
        });
    });

    document.getElementById('kpic-refresh-btn')?.addEventListener('click', () => loadAndRenderKpicTab(true));

    document.getElementById('kpic-load-url-btn')?.addEventListener('click', () => {
        kpicCustomUrl = (document.getElementById('kpic-custom-url') as HTMLInputElement)?.value.trim() || '';
        loadAndRenderKpicTab(true);
    });

    const searchInp = document.getElementById('kpic-search-input') as HTMLInputElement | null;
    searchInp?.addEventListener('input', (e) => {
        kpicSearchQuery = (e.currentTarget as HTMLInputElement).value;
        renderKpicTab();
        const fresh = document.getElementById('kpic-search-input') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });
}

function loadAndRenderNecoTab() {
    return
}

// ==========================================
// --- MODUŁ WEI (WORLD EQUITY INDICES) + IMAP ---
// ==========================================

type WeiPeriodKey = '1M' | '3M' | 'YTD' | '1Y';
type WeiCurrencyKey = 'USD' | 'EUR' | 'PLN';

type WeiViewKey = 'wei' | 'imap' | 'memb' | 'mov' | 'ics';

let weiMovChartInstance: any = null;

const weiState = {
    view: 'wei' as WeiViewKey,
    loading: false,
    period: '3M' as WeiPeriodKey,
    targetCurrency: 'USD' as WeiCurrencyKey,
    showMovers: true,
    showVolatility: true,
    overviewData: null as any,

    // Wspólny cache składników indeksu (IMAP / MEMB / MOV / ICS)
    imapLoading: false,
    imapIndexId: null as string | null,
    imapData: null as any,
    imapLayout: 'both' as 'both' | 'table' | 'pie',
    imapSector: null as string | null,
    imapIndustry: null as string | null,

    // MEMB
    membGroupBy: 'none' as 'none' | 'sector' | 'industry',
    membSearch: '',
    membSortBy: 'weightPct' as 'ticker' | 'name' | 'weightPct' | 'shares' | 'price' | 'changePct',
    membSortDir: 'desc' as 'asc' | 'desc',

    // MOV
    movSortMetric: 'changeAbs' as 'changeAbs' | 'changePct',
    movGroupSector: 'ALL',

    // ICS
    icsSearch: '',
    icsExpandedSectors: new Set<string>(),
    icsSelectedSector: null as string | null,
    icsSelectedIndustry: null as string | null,
    icsMinCapB: '',
    icsSortBy: 'revenue' as 'marketCap' | 'revenue' | 'pctRev' | 'pe'
};


function escapeWeiHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function getWeiCSS(): string {
    return `
    <style>
        .wei-shell {
            background: #0b0e14;
            color: #e2e8f0;
            --text-primary: #e2e8f0;
            --text-secondary: #94a3b8;
            --border-color: #2a2e39;
            border: 1px solid var(--border-color);
            border-radius: 6px;
            overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace;
        }

        .wei-banner {
            display: flex;
            justify-content: space-between;
            align-items: center;
            padding: 7px 12px;
            background: linear-gradient(90deg, #7f1d1d 0%, #991b1b 100%);
            color: #fff;
            font-size: 13px;
            font-weight: 700;
            letter-spacing: 0.3px;
        }
        .wei-toolbar {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
            padding: 7px 12px;
            background: rgba(150, 150, 150, 0.06);
            border-bottom: 1px solid var(--border-color, #2a2e39);
            font-size: 12px;
            color: var(--text-primary);
        }
        .wei-toolbar label {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            cursor: pointer;
            user-select: none;
        }
        .wei-select {
            background: #d97706;
            color: #111;
            font-weight: 700;
            border: none;
            border-radius: 3px;
            padding: 3px 7px;
            font-size: 11.5px;
            cursor: pointer;
            outline: none;
        }
        .wei-table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12px;
            font-variant-numeric: tabular-nums;
        }
        .wei-table th {
            padding: 6px 8px;
            text-align: right;
            font-weight: 600;
            color: var(--text-secondary);
            background: rgba(150, 150, 150, 0.08);
            border-bottom: 1px solid var(--border-color);
            white-space: nowrap;
        }
        .wei-table th.left { text-align: left; }
        .wei-region-row td {
            padding: 6px 10px;
            font-weight: 700;
            color: var(--text-primary);
            background: rgba(150, 150, 150, 0.05);
            border-top: 1px solid var(--border-color);
            border-bottom: 1px solid rgba(150, 150, 150, 0.12);
        }
        .wei-row {
            border-bottom: 1px solid rgba(150, 150, 150, 0.08);
            cursor: pointer;
            transition: background-color 0.1s;
        }
        .wei-row:hover {
            background: rgba(255, 179, 0, 0.10);
        }
        .wei-row td {
            padding: 5px 8px;
            text-align: right;
            white-space: nowrap;
            vertical-align: middle;
        }
        .wei-row td.left { text-align: left; }
        .wei-idx-name { color: #FFB300; font-weight: 600; }
        .wei-pos { color: #3CD859; font-weight: 600; }
        .wei-neg { color: #FF5252; font-weight: 600; }
        .wei-dim { color: var(--text-secondary); }
        .wei-bar-wrap {
            display: inline-flex;
            align-items: center;
            width: 66px;
            height: 11px;
            position: relative;
        }
        .wei-bar-half {
            width: 50%;
            height: 100%;
            display: flex;
            align-items: center;
        }
        .wei-bar-half.neg { justify-content: flex-end; border-right: 1px solid rgba(150,150,150,0.35); }
        .wei-bar-half.pos { justify-content: flex-start; }
        .wei-bar-fill.pos { height: 9px; background: #22c55e; }
        .wei-bar-fill.neg { height: 9px; background: #ef4444; }
        .imap-tooltip {
            position: fixed;
            pointer-events: none;
            z-index: 10001;
            background: #dbeafe;
            color: #0f172a;
            border: 1px solid #60a5fa;
            border-radius: 4px;
            padding: 7px 10px;
            font-size: 11.5px;
            line-height: 1.4;
            box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
            display: none;
        }
        .imap-arc {
            cursor: pointer;
            transition: opacity 0.12s;
        }
        .imap-arc:hover {
            opacity: 0.85;
            stroke: #fff;
            stroke-width: 1.5;
        }
        .imap-bc-link {
            color: #60a5fa;
            cursor: pointer;
            text-decoration: none;
        }
        .imap-bc-link:hover {
            text-decoration: underline;
        }


        .wei-shell .toggle-btn {
            background: #1e293b;
            color: #e2e8f0;
            border: 1px solid #334155;
        }
        .wei-shell .toggle-btn:hover {
            background: #273549;
        }
        .wei-shell .toggle-btn.active {
            background: #2563eb;
            color: #ffffff;
            border-color: #2563eb;
        }

        .tab-btn {
            background: var(--panel-bg);
            color: var(--toggle-btn-text);
            border-radius: 10px;
            align-items: center;      /* Centruje idealnie góra-dół */
            justify-content: center;  /* Centruje idealnie lewo-prawo */
            border: none;
        }

        .tab-btn.active {
            background: var(--toggle-btn-active-bg);
            color: var(--toggle-btn-active-text);
            border-radius: 10px;
            align-items: center;      /* Centruje idealnie góra-dół */
            justify-content: center;  /* Centruje idealnie lewo-prawo */
            border: none;
        }

    </style>
    `;
}

function build2DaySparklineSvg(spark: any, pctChg: number | null, width = 76, height = 22): string {
    const prev: number[] = Array.isArray(spark?.prevDay) ? spark.prevDay : [];
    const curr: number[] = Array.isArray(spark?.currDay) ? spark.currDay : [];
    const all = [...prev, ...curr];
    if (all.length < 2) return `<svg width="${width}" height="${height}"></svg>`;

    const min = Math.min(...all);
    const max = Math.max(...all);
    const span = max - min || 1;
    const pad = 2;

    const toY = (v: number) => pad + (height - pad * 2) * (1 - (v - min) / span);
    const totalPts = all.length;
    const toX = (idx: number) => (idx / Math.max(1, totalPts - 1)) * width;

    const prevPath = prev.length >= 2
        ? prev.map((v, i) => `${i === 0 ? 'M' : 'L'}${toX(i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ')
        : '';

    const currStartIdx = Math.max(0, prev.length - 1);
    const currPts = prev.length > 0 && curr.length > 0 ? [prev[prev.length - 1], ...curr] : curr;
    const currPath = currPts.length >= 2
        ? currPts.map((v, i) => `${i === 0 ? 'M' : 'L'}${toX(currStartIdx + i).toFixed(1)},${toY(v).toFixed(1)}`).join(' ')
        : '';

    const splitX = prev.length > 0 && curr.length > 0 ? toX(prev.length - 1).toFixed(1) : null;
    const currColor = (pctChg ?? 0) >= 0 ? '#3CD859' : '#FF5252';

    return `
        <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display: block;">
            ${splitX ? `<line x1="${splitX}" y1="0" x2="${splitX}" y2="${height}" stroke="rgba(150,150,150,0.35)" stroke-width="1" stroke-dasharray="2,2" />` : ''}
            ${prevPath ? `<path d="${prevPath}" fill="none" stroke="#9ca3af" stroke-width="1.2" />` : ''}
            ${currPath ? `<path d="${currPath}" fill="none" stroke="${currColor}" stroke-width="1.35" />` : ''}
        </svg>`;
}

function buildDivergingBarHtml(pct: number | null, maxAbs = 2.5): string {
    if (pct == null || !Number.isFinite(pct)) return '<div class="wei-bar-wrap"></div>';
    const ratio = Math.min(1, Math.abs(pct) / maxAbs) * 100;
    const isPos = pct >= 0;
    return `
        <div class="wei-bar-wrap">
            <div class="wei-bar-half neg">${!isPos ? `<div class="wei-bar-fill neg" style="width:${ratio.toFixed(0)}%;"></div>` : ''}</div>
            <div class="wei-bar-half pos">${isPos ? `<div class="wei-bar-fill pos" style="width:${ratio.toFixed(0)}%;"></div>` : ''}</div>
        </div>`;
}

function getImapHeatColor(pct: number): string {
    if (pct >= 2.0) return '#15803d';
    if (pct >= 0.75) return '#166534';
    if (pct > 0.05) return '#14532d';
    if (pct >= -0.05) return '#374151';
    if (pct > -0.75) return '#7f1d1d';
    if (pct > -2.0) return '#991b1b';
    return '#b91c1c';
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
    const rad = ((angleDeg - 90) * Math.PI) / 180;
    return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeRingArc(cx: number, cy: number, rInner: number, rOuter: number, startAngle: number, endAngle: number): string {
    // Zabezpieczenie dla pełnego koła 360°
    const safeEnd = endAngle - startAngle >= 359.9 ? startAngle + 359.85 : endAngle;
    const largeArc = safeEnd - startAngle > 180 ? 1 : 0;

    const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
    const p2 = polarToCartesian(cx, cy, rOuter, safeEnd);
    const p3 = polarToCartesian(cx, cy, rInner, safeEnd);
    const p4 = polarToCartesian(cx, cy, rInner, startAngle);

    return [
        `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
        `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
        `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
        'Z'
    ].join(' ');
}

function buildImapSunburstSvg(imap: any): string {
    const size = 470;
    const cx = size / 2;
    const cy = size / 2;
    const rCenter = 64;
    const rInnerOut = 148;
    const rOuterOut = 205;

    const sectors: any[] = imap.sectors || [];
    const activeSector = weiState.imapSector
        ? sectors.find((s: any) => s.name === weiState.imapSector) || null
        : null;
    const activeIndustry = activeSector && weiState.imapIndustry
        ? (activeSector.industries || []).find((ind: any) => ind.name === weiState.imapIndustry) || null
        : null;

    let centerTitle = `${imap.index.name} by GICS`;
    let centerRet = imap.totalReturnPct ?? 0;

    // Przygotowanie poziomów pierścieni (innerRing = poziom bieżący, outerRing = podpoziom)
    type RingSlice = {
        name: string;
        returnPct: number;
        weightPct: number;
        count: number;
        drillType: 'sector' | 'industry' | 'stock';
        drillValue: string;
        children?: RingSlice[];
    };

    let primarySlices: RingSlice[] = [];

    if (!activeSector) {
        primarySlices = sectors.map((s: any) => ({
            name: s.name,
            returnPct: s.returnPct,
            weightPct: s.weightPct,
            count: s.count,
            drillType: 'sector',
            drillValue: s.name,
            children: (s.industries || []).map((ind: any) => ({
                name: ind.name,
                returnPct: ind.returnPct,
                weightPct: ind.weightPct,
                count: ind.count,
                drillType: 'industry',
                drillValue: `${s.name}|||${ind.name}`
            }))
        }));
    } else if (!activeIndustry) {
        centerTitle = activeSector.name;
        centerRet = activeSector.returnPct;
        const secCap = activeSector.marketCap || 1;
        primarySlices = (activeSector.industries || []).map((ind: any) => ({
            name: ind.name,
            returnPct: ind.returnPct,
            weightPct: (ind.marketCap / secCap) * 100,
            count: ind.count,
            drillType: 'industry',
            drillValue: `${activeSector.name}|||${ind.name}`,
            children: (ind.stocks || []).map((st: any) => ({
                name: `${st.ticker} · ${st.name}`,
                returnPct: st.changePct,
                weightPct: (st.marketCap / secCap) * 100,
                count: 1,
                drillType: 'stock',
                drillValue: st.yahooTicker
            }))
        }));
    } else {
        centerTitle = activeIndustry.name;
        centerRet = activeIndustry.returnPct;
        const indCap = activeIndustry.marketCap || 1;
        primarySlices = (activeIndustry.stocks || []).map((st: any) => ({
            name: `${st.ticker} · ${st.name}`,
            returnPct: st.changePct,
            weightPct: (st.marketCap / indCap) * 100,
            count: 1,
            drillType: 'stock',
            drillValue: st.yahooTicker
        }));
    }

    const totalWeight = primarySlices.reduce((a, s) => a + Math.max(s.weightPct, 0.1), 0) || 1;
    let curAngle = 0;
    const paths: string[] = [];
    const labels: string[] = [];

    for (const slice of primarySlices) {
        const sweep = (Math.max(slice.weightPct, 0.1) / totalWeight) * 360;
        const startA = curAngle;
        const endA = curAngle + sweep;
        curAngle = endA;

        const hasOuter = Array.isArray(slice.children) && slice.children.length > 0;
        const rOutForPrimary = hasOuter ? rInnerOut : rOuterOut;
        const dPath = describeRingArc(cx, cy, rCenter + 2, rOutForPrimary, startA, endA);

        paths.push(`
            <path class="imap-arc"
                d="${dPath}"
                fill="${getImapHeatColor(slice.returnPct)}"
                stroke="#0b0e14" stroke-width="1"
                data-drill-type="${slice.drillType}"
                data-drill-val="${escapeWeiHtml(slice.drillValue)}"
                data-tip-name="${escapeWeiHtml(slice.name)}"
                data-tip-ret="${slice.returnPct.toFixed(2)}"
                data-tip-wt="${slice.weightPct.toFixed(2)}"
                data-tip-cnt="${slice.count}" />
        `);

        // Zewnętrzny pierścień (branże lub spółki)
        if (hasOuter && slice.children) {
            const subTotal = slice.children.reduce((a, c) => a + Math.max(c.weightPct, 0.05), 0) || 1;
            let subAngle = startA;
            for (const sub of slice.children) {
                const subSweep = (Math.max(sub.weightPct, 0.05) / subTotal) * sweep;
                const subEnd = subAngle + subSweep;
                const subPath = describeRingArc(cx, cy, rInnerOut + 2, rOuterOut, subAngle, subEnd);
                paths.push(`
                    <path class="imap-arc"
                        d="${subPath}"
                        fill="${getImapHeatColor(sub.returnPct)}"
                        stroke="#0b0e14" stroke-width="0.9"
                        data-drill-type="${sub.drillType}"
                        data-drill-val="${escapeWeiHtml(sub.drillValue)}"
                        data-tip-name="${escapeWeiHtml(sub.name)}"
                        data-tip-ret="${sub.returnPct.toFixed(2)}"
                        data-tip-wt="${sub.weightPct.toFixed(2)}"
                        data-tip-cnt="${sub.count}" />
                `);
                subAngle = subEnd;
            }
        }

        // Etykieta zewnętrzna dla większych wycinków (>= 18°)
        if (sweep >= 18) {
            const midA = (startA + endA) / 2;
            const pos = polarToCartesian(cx, cy, rOuterOut + 14, midA);
            const anchor = pos.x >= cx ? 'start' : 'end';
            const shortName = slice.name.length > 20 ? slice.name.slice(0, 19) + '…' : slice.name;
            const retStr = `${slice.returnPct >= 0 ? '+' : ''}${slice.returnPct.toFixed(2)}%`;
            labels.push(`
                <text x="${pos.x.toFixed(1)}" y="${pos.y.toFixed(1)}" text-anchor="${anchor}" fill="#e2e8f0" font-size="10" style="pointer-events:none;">
                    <tspan x="${pos.x.toFixed(1)}" dy="0">${escapeWeiHtml(shortName)}</tspan>
                    <tspan x="${pos.x.toFixed(1)}" dy="11" fill="${slice.returnPct >= 0 ? '#3CD859' : '#FF5252'}" font-weight="700">${retStr}</tspan>
                </text>
            `);
        }
    }

    const centerRetStr = `${centerRet >= 0 ? '+' : ''}${centerRet.toFixed(2)}%`;
    const shortCenter = centerTitle.length > 18 ? centerTitle.slice(0, 17) + '…' : centerTitle;

    return `
        <svg viewBox="-65 -20 ${size + 130} ${size + 40}" style="width: 100%; max-width: 560px; height: auto; display: block; margin: 0 auto;">
            ${paths.join('')}
            <circle cx="${cx}" cy="${cy}" r="${rCenter}" fill="${getImapHeatColor(centerRet)}" stroke="#1e293b" stroke-width="1.5"
                class="imap-center-back" style="cursor: pointer;" />
            <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="#f8fafc" font-size="10.5" font-weight="700" style="pointer-events:none;">
                ${escapeWeiHtml(shortCenter)}
            </text>
            <text x="${cx}" y="${cy + 12}" text-anchor="middle" fill="#e2e8f0" font-size="11" font-weight="700" style="pointer-events:none;">
                ${centerRetStr}
            </text>
            ${labels.join('')}
        </svg>`;
}

async function loadAndRenderWeiTab(forceRefresh = false) {
    if (weiState.view !== 'wei' && weiState.imapIndexId) {
        await loadWeiImap(weiState.imapIndexId, forceRefresh, weiState.view);
        return;
    }

    if (!forceRefresh && weiState.overviewData &&
        weiState.overviewData.period === weiState.period &&
        weiState.overviewData.targetCurrency === weiState.targetCurrency) {
        renderWeiTab();
        return;
    }

    weiState.loading = true;
    renderWeiTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getWeiOverview
            ? await api.getWeiOverview({
                  period: weiState.period,
                  targetCurrency: weiState.targetCurrency,
                  forceRefresh
              })
            : null;
        weiState.overviewData = res;
    } catch (err) {
        console.error('Błąd ładowania WEI:', err);
    } finally {
        weiState.loading = false;
        if (currentMainTab === 'wei') renderWeiTab();
    }
}

async function loadWeiImap(indexId: string, forceRefresh = false, targetView: WeiViewKey = 'imap') {
    weiState.view = targetView;
    weiState.imapIndexId = indexId;

    const yahooSym = WEI_INDEX_YAHOO_MAP[indexId];
    if (yahooSym) {
        currentLoadedTicker = yahooSym;
        pendingSecTicker = yahooSym;
    }

    if (!forceRefresh && weiState.imapData?.index?.id === indexId) {
        renderWeiTab();
        return;
    }

    weiState.imapSector = null;
    weiState.imapIndustry = null;
    weiState.icsSelectedSector = null;
    weiState.icsSelectedIndustry = null;
    weiState.imapLoading = true;
    renderWeiTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getWeiImap
            ? await api.getWeiImap({ indexId, forceRefresh })
            : null;
        weiState.imapData = res;
    } catch (err) {
        console.error('Błąd ładowania danych indeksu:', err);
        weiState.imapData = null;
    } finally {
        weiState.imapLoading = false;
        if (currentMainTab === 'wei') renderWeiTab();
    }
}


function renderWeiOverviewView(container: HTMLElement) {
    const data = weiState.overviewData;
    const rows: any[] = data?.rows || [];
    const regions: Array<{ num: number; name: string }> = [
        { num: 1, name: 'Americas' },
        { num: 2, name: 'EMEA' },
        { num: 3, name: 'Asia/Pacific' }
    ];

    const colSpan = 6 + (weiState.showMovers ? 1 : 0) + (weiState.showVolatility ? 2 : 0) + 2;

    let tbodyHtml = '';
    if (weiState.loading) {
        tbodyHtml = `
            <tr>
                <td colspan="${colSpan}" style="text-align: center; padding: 54px; color: var(--text-secondary);">
                    <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                    Pobieranie światowych indeksów giełdowych (WEI)...
                </td>
            </tr>`;
    } else if (rows.length === 0) {
        tbodyHtml = `
            <tr>
                <td colspan="${colSpan}" style="text-align: center; padding: 48px; color: var(--text-secondary);">
                    Brak danych indeksów. Kliknij Odśwież.
                </td>
            </tr>`;
    } else {
        const fmtPct = (v: number | null) => {
            if (v == null || !Number.isFinite(v)) return '<span class="wei-dim">—</span>';
            const cls = v >= 0 ? 'wei-pos' : 'wei-neg';
            return `<span class="${cls}">${v >= 0 ? '+' : ''}${v.toFixed(2)}%</span>`;
        };

        for (const reg of regions) {
            const regRows = rows.filter(r => r.region === reg.name);
            if (regRows.length === 0) continue;

            tbodyHtml += `
                <tr class="wei-region-row">
                    <td colspan="${colSpan}" class="left">${reg.num}) ${reg.name}</td>
                </tr>`;

            for (const r of regRows) {
                const netCls = r.netChg == null ? 'wei-dim' : r.netChg >= 0 ? 'wei-pos' : 'wei-neg';
                const netStr = r.netChg != null ? `${r.netChg >= 0 ? '+' : ''}${r.netChg.toFixed(2)}` : '—';
                const valStr = r.value != null
                    ? `${r.value.toFixed(2)}${r.delayed ? ' <span class="wei-dim" style="font-size:10px;">d</span>' : ''}`
                    : '—';
                const advDclStr = r.adv != null && r.dcl != null
                    ? `<span style="color:#FFB300;">${r.adv}</span> / <span class="wei-dim">${r.dcl}</span>`
                    : '<span class="wei-dim">—</span>';

                tbodyHtml += `
                    <tr class="wei-row" data-index-id="${escapeWeiHtml(r.id)}" title="Kliknij, aby otworzyć mapę sektorową IMAP dla ${escapeWeiHtml(r.name)}">
                        <td class="left">
                            <span class="wei-dim" style="margin-right: 6px;">${r.num})</span>
                            <span class="wei-idx-name">${escapeWeiHtml(r.name)}</span>
                        </td>
                        <td style="padding: 2px 6px;">${build2DaySparklineSvg(r.sparkline, r.pctChg)}</td>
                        <td style="font-weight: 600; color: var(--text-primary);">${valStr}</td>
                        <td class="${netCls}">${netStr}</td>
                        <td>
                            <div style="display: inline-flex; align-items: center; gap: 6px; justify-content: flex-end;">
                                ${buildDivergingBarHtml(r.pctChg)}
                                <span style="min-width: 54px; text-align: right;">${fmtPct(r.pctChg)}</span>
                            </div>
                        </td>
                        <td style="color: #FFB300;">${escapeWeiHtml(r.marketTime)}</td>
                        ${weiState.showMovers ? `<td>${advDclStr}</td>` : ''}
                        ${weiState.showVolatility ? `
                            <td style="color: #FFB300;">${r.vol10d != null ? r.vol10d.toFixed(2) : '—'}</td>
                            <td style="color: #FFB300;">${r.vol30d != null ? r.vol30d.toFixed(2) : '—'}</td>
                        ` : ''}
                        <td>${fmtPct(r.periodReturnLocal)}</td>
                        <td>${fmtPct(r.periodReturnCur)}</td>
                    </tr>`;
            }
        }
    }

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>WEI · World Equity Indices</span>
                <button id="wei-refresh-btn" style="background: rgba(0,0,0,0.28); color: #fff; border: 1px solid rgba(255,255,255,0.25); border-radius: 4px; padding: 3px 10px; font-size: 11.5px; cursor: pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                </button>
            </div>

            <div class="wei-toolbar">
                <label>
                    <input type="checkbox" id="wei-chk-movers" ${weiState.showMovers ? 'checked' : ''} />
                    Movers (Adv/Dcl)
                </label>
                <label>
                    <input type="checkbox" id="wei-chk-vol" ${weiState.showVolatility ? 'checked' : ''} />
                    Volatility (10D / 30D)
                </label>

                <div style="display: inline-flex; align-items: center; gap: 6px; margin-left: 8px;">
                    <span class="wei-dim">Okres:</span>
                    <select id="wei-period-sel" class="wei-select">
                        <option value="1M" ${weiState.period === '1M' ? 'selected' : ''}>%Chg 1M</option>
                        <option value="3M" ${weiState.period === '3M' ? 'selected' : ''}>%Chg 3M</option>
                        <option value="YTD" ${weiState.period === 'YTD' ? 'selected' : ''}>%Chg YTD</option>
                        <option value="1Y" ${weiState.period === '1Y' ? 'selected' : ''}>%Chg 1Y</option>
                    </select>
                </div>

                <div style="display: inline-flex; align-items: center; gap: 6px;">
                    <span class="wei-dim">Waluta:</span>
                    <select id="wei-cur-sel" class="wei-select">
                        <option value="USD" ${weiState.targetCurrency === 'USD' ? 'selected' : ''}>USD</option>
                        <option value="EUR" ${weiState.targetCurrency === 'EUR' ? 'selected' : ''}>EUR</option>
                        <option value="PLN" ${weiState.targetCurrency === 'PLN' ? 'selected' : ''}>PLN</option>
                    </select>
                </div>

                <span class="wei-dim" style="margin-left: auto; font-size: 11px;">
                    Kliknij dowolny indeks, aby otworzyć mapę sektorową <strong>IMAP</strong>
                </span>
            </div>

            <div style="overflow-x: auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Index</th>
                            <th style="text-align: center;">2Day</th>
                            <th>Value</th>
                            <th>Net Chg</th>
                            <th>%Chg</th>
                            <th>Time</th>
                            ${weiState.showMovers ? '<th>Adv/Dcl</th>' : ''}
                            ${weiState.showVolatility ? '<th>10D Vol</th><th>30D Vol</th>' : ''}
                            <th>%${weiState.period}</th>
                            <th>%${weiState.period} (${weiState.targetCurrency})</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    document.getElementById('wei-refresh-btn')?.addEventListener('click', () => loadAndRenderWeiTab(true));

    document.getElementById('wei-chk-movers')?.addEventListener('change', (e) => {
        weiState.showMovers = (e.currentTarget as HTMLInputElement).checked;
        renderWeiTab();
    });

    document.getElementById('wei-chk-vol')?.addEventListener('change', (e) => {
        weiState.showVolatility = (e.currentTarget as HTMLInputElement).checked;
        renderWeiTab();
    });

    document.getElementById('wei-period-sel')?.addEventListener('change', (e) => {
        weiState.period = (e.currentTarget as HTMLSelectElement).value as WeiPeriodKey;
        loadAndRenderWeiTab(false);
    });

    document.getElementById('wei-cur-sel')?.addEventListener('change', (e) => {
        weiState.targetCurrency = (e.currentTarget as HTMLSelectElement).value as WeiCurrencyKey;
        loadAndRenderWeiTab(false);
    });

    container.querySelectorAll('.wei-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const idxId = (e.currentTarget as HTMLElement).dataset.indexId;
            if (idxId) loadWeiImap(idxId, false);
        });
    });
}

function renderWeiImapView(container: HTMLElement) {
    if (weiState.imapLoading) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding: 60px 20px; text-align: center; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Ładowanie mapy sektorowej IMAP (GICS)...
            </div>`;
        return;
    }

    const imap = weiState.imapData;
    if (!imap) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding: 40px 20px; text-align: center; color: var(--text-secondary);">
                Nie udało się pobrać danych IMAP.
                <div style="margin-top: 12px;">
                    <button id="imap-back-wei" class="toggle-btn">← Wróć do WEI</button>
                </div>
            </div>`;
        document.getElementById('imap-back-wei')?.addEventListener('click', () => {
            weiState.view = 'wei';
            renderWeiTab();
        });
        return;
    }

    const idx = imap.index;
    const sectors: any[] = imap.sectors || [];
    const activeSector = weiState.imapSector
        ? sectors.find((s: any) => s.name === weiState.imapSector) || null
        : null;
    const activeIndustry = activeSector && weiState.imapIndustry
        ? (activeSector.industries || []).find((i: any) => i.name === weiState.imapIndustry) || null
        : null;

    const netCls = (idx.netChg ?? 0) >= 0 ? 'wei-pos' : 'wei-neg';
    const netArrow = (idx.netChg ?? 0) >= 0 ? '↑' : '↓';

    // Lista po prawej stronie (All Securities + aktualny poziom)
    let listTitleCount = imap.totalCount;
    let summaryRet = imap.totalReturnPct ?? 0;
    let rightRows: { num: number; name: string; ret: number; drillType: string; drillVal: string; hasArrow: boolean; extra?: string }[] = [];

    if (!activeSector) {
        rightRows = sectors.map((s: any, i: number) => ({
            num: i + 2,
            name: s.name,
            ret: s.returnPct,
            drillType: 'sector',
            drillVal: s.name,
            hasArrow: true,
            extra: `${s.count}`
        }));
    } else if (!activeIndustry) {
        listTitleCount = activeSector.count;
        summaryRet = activeSector.returnPct;
        rightRows = (activeSector.industries || []).map((ind: any, i: number) => ({
            num: i + 2,
            name: ind.name,
            ret: ind.returnPct,
            drillType: 'industry',
            drillVal: `${activeSector.name}|||${ind.name}`,
            hasArrow: true,
            extra: `${ind.count}`
        }));
    } else {
        listTitleCount = activeIndustry.count;
        summaryRet = activeIndustry.returnPct;
        rightRows = (activeIndustry.stocks || []).map((st: any, i: number) => ({
            num: i + 2,
            name: `${st.ticker} · ${st.name}`,
            ret: st.changePct,
            drillType: 'stock',
            drillVal: st.yahooTicker,
            hasArrow: false,
            extra: st.price != null ? st.price.toFixed(2) : ''
        }));
    }

    const fmtRet = (v: number) => `<span class="${v >= 0 ? 'wei-pos' : 'wei-neg'}">${v >= 0 ? '+' : ''}${v.toFixed(2)}%</span>`;

    const rightTableHtml = `
        <div style="overflow-x: auto;">
            <table class="wei-table">
                <thead>
                    <tr>
                        <th class="left">Name</th>
                        <th>Return</th>
                    </tr>
                </thead>
                <tbody>
                    <tr class="wei-row" data-drill-type="root" data-drill-val="">
                        <td class="left"><span class="wei-dim">1)</span> <span class="wei-idx-name">All Securities</span></td>
                        <td>
                            <div style="display: inline-flex; align-items: center; gap: 6px; justify-content: flex-end;">
                                ${buildDivergingBarHtml(summaryRet, 3)}
                                <span style="min-width: 54px; text-align: right;">${fmtRet(summaryRet)}</span>
                            </div>
                        </td>
                    </tr>
                    ${rightRows.map(r => `
                        <tr class="wei-row imap-table-row" data-drill-type="${r.drillType}" data-drill-val="${escapeWeiHtml(r.drillVal)}">
                            <td class="left" style="max-width: 240px; overflow: hidden; text-overflow: ellipsis;">
                                <span class="wei-dim">${r.num})</span>
                                ${r.hasArrow ? '<span class="wei-dim" style="margin: 0 3px;">&gt;</span>' : ''}
                                <span class="wei-idx-name">${escapeWeiHtml(r.name)}</span>
                            </td>
                            <td>
                                <div style="display: inline-flex; align-items: center; gap: 6px; justify-content: flex-end;">
                                    ${buildDivergingBarHtml(r.ret, 3)}
                                    <span style="min-width: 54px; text-align: right;">${fmtRet(r.ret)}</span>
                                </div>
                            </td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>`;

    const pieHtml = sectors.length > 0
        ? buildImapSunburstSvg(imap)
        : `<div style="padding: 48px 20px; text-align: center; color: var(--text-secondary);">Brak składników GICS ze skanera dla indeksu ${escapeWeiHtml(idx.name)}.</div>`;

    const gridCols = weiState.imapLayout === 'both' ? 'minmax(320px, 1.25fr) minmax(260px, 0.9fr)' : '1fr';

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <!-- Górny pasek notowań indeksu (styl Bloomberg IMAP) -->
            <div style="padding: 10px 14px; display: flex; flex-direction: column; gap: 5px; border-bottom: 1px solid var(--border-color);">
                <div style="display: flex; align-items: center; gap: 14px; flex-wrap: wrap;">
                    <strong style="font-size: 16px; color: var(--text-primary);">${escapeWeiHtml(idx.name)}</strong>
                    <span class="${netCls}" style="font-size: 16px;">
                        ${netArrow} ${idx.value != null ? idx.value.toFixed(2) : '—'}
                    </span>
                    <span class="${netCls}" style="font-size: 14px;">
                        ${idx.netChg != null ? `${idx.netChg >= 0 ? '+' : ''}${idx.netChg.toFixed(2)}` : ''}
                        ${idx.pctChg != null ? `(${idx.pctChg >= 0 ? '+' : ''}${idx.pctChg.toFixed(2)}%)` : ''}
                    </span>
                    ${build2DaySparklineSvg(idx.sparkline, idx.pctChg, 92, 22)}
                    <div style="margin-left: auto; display: flex; gap: 6px;">
                        <button id="imap-back-wei" class="toggle-btn" style="font-size: 11.5px; padding: 4px 10px;">← WEI</button>
                        <button id="imap-refresh-btn" class="toggle-btn" style="font-size: 11.5px; padding: 4px 10px;">
                            <i class="fa-solid fa-rotate-right"></i>
                        </button>
                    </div>
                </div>
                <div style="font-size: 12px; color: var(--text-secondary); display: flex; gap: 14px; flex-wrap: wrap;">
                    <span>At <strong style="color:#FFB300;">${escapeWeiHtml(idx.marketTime)}</strong></span>
                    <span>O <strong style="color:var(--text-primary);">${idx.open != null ? idx.open.toFixed(2) : '—'}</strong></span>
                    <span>H <strong style="color:var(--text-primary);">${idx.high != null ? idx.high.toFixed(2) : '—'}</strong></span>
                    <span>L <strong style="color:var(--text-primary);">${idx.low != null ? idx.low.toFixed(2) : '—'}</strong></span>
                    <span>Prev <strong style="color:var(--text-primary);">${idx.prevClose != null ? idx.prevClose.toFixed(2) : '—'}</strong></span>
                    <span style="margin-left: auto;"><strong>${listTitleCount}</strong> Securities</span>
                </div>
            </div>

            <div class="wei-banner">
                <span>IMAP · Intraday Market Map (${escapeWeiHtml(idx.name)})</span>
                <span style="font-size: 11.5px; font-weight: 500; opacity: 0.9;">Intraday Return by GICS Sector</span>
            </div>

            <!-- Breadcrumb + zakładki widoku -->
            <div class="wei-toolbar" style="justify-content: space-between;">
                <div style="display: flex; align-items: center; gap: 6px; font-size: 12px;">
                    <span class="imap-bc-link" data-bc="wei">WEI</span>
                    <span class="wei-dim">&gt;</span>
                    <span class="imap-bc-link" data-bc="gics">${escapeWeiHtml(idx.name)} &gt; GICS</span>
                    ${activeSector ? `
                        <span class="wei-dim">&gt;</span>
                        <span class="imap-bc-link" data-bc="sector">${escapeWeiHtml(activeSector.name)}</span>
                    ` : ''}
                    ${activeIndustry ? `
                        <span class="wei-dim">&gt;</span>
                        <strong style="color: #FFB300;">${escapeWeiHtml(activeIndustry.name)}</strong>
                    ` : ''}
                </div>

                <div style="display: flex; gap: 4px;">
                    <button class="toggle-btn imap-layout-btn ${weiState.imapLayout === 'both' ? 'active' : ''}" data-layout="both" style="font-size: 11px; padding: 3px 9px;">Pie Chart &amp; Table</button>
                    <button class="toggle-btn imap-layout-btn ${weiState.imapLayout === 'table' ? 'active' : ''}" data-layout="table" style="font-size: 11px; padding: 3px 9px;">Table</button>
                    <button class="toggle-btn imap-layout-btn ${weiState.imapLayout === 'pie' ? 'active' : ''}" data-layout="pie" style="font-size: 11px; padding: 3px 9px;">Pie Chart</button>
                </div>
            </div>

            <!-- Główna siatka IMAP -->
            <div style="display: grid; grid-template-columns: ${gridCols}; gap: 12px; padding: 14px; align-items: start;">
                ${weiState.imapLayout !== 'table' ? `<div style="position: relative;">${pieHtml}</div>` : ''}
                ${weiState.imapLayout !== 'pie' ? `<div style="border-left: ${weiState.imapLayout === 'both' ? '1px solid var(--border-color)' : 'none'}; padding-left: ${weiState.imapLayout === 'both' ? '10px' : '0'};">${rightTableHtml}</div>` : ''}
            </div>
        </div>
        <div id="imap-hover-tooltip" class="imap-tooltip"></div>
    `;

    const handleDrill = (type: string, val: string) => {
        if (type === 'root') {
            weiState.imapSector = null;
            weiState.imapIndustry = null;
            renderWeiTab();
        } else if (type === 'sector') {
            weiState.imapSector = val;
            weiState.imapIndustry = null;
            renderWeiTab();
        } else if (type === 'industry') {
            const [sec, ind] = val.split('|||');
            weiState.imapSector = sec;
            weiState.imapIndustry = ind;
            renderWeiTab();
        } else if (type === 'stock' && val) {
            openScreenerTicker(val, 'overview');
        }
    };

    document.getElementById('imap-back-wei')?.addEventListener('click', () => {
        weiState.view = 'wei';
        renderWeiTab();
    });

    document.getElementById('imap-refresh-btn')?.addEventListener('click', () => {
        if (weiState.imapIndexId) loadWeiImap(weiState.imapIndexId, true);
    });

    container.querySelectorAll('.imap-layout-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            weiState.imapLayout = (e.currentTarget as HTMLElement).dataset.layout as any;
            renderWeiTab();
        });
    });

    container.querySelectorAll('.imap-bc-link').forEach(el => {
        el.addEventListener('click', (e) => {
            const bc = (e.currentTarget as HTMLElement).dataset.bc;
            if (bc === 'wei') weiState.view = 'wei';
            else if (bc === 'gics') { weiState.imapSector = null; weiState.imapIndustry = null; }
            else if (bc === 'sector') { weiState.imapIndustry = null; }
            renderWeiTab();
        });
    });

    // Kliknięcie środka koła cofa o 1 poziom
    container.querySelector('.imap-center-back')?.addEventListener('click', () => {
        if (weiState.imapIndustry) weiState.imapIndustry = null;
        else if (weiState.imapSector) weiState.imapSector = null;
        else weiState.view = 'wei';
        renderWeiTab();
    });

    container.querySelectorAll('.imap-table-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            handleDrill(el.dataset.drillType || '', el.dataset.drillVal || '');
        });
    });

    const tooltip = document.getElementById('imap-hover-tooltip');
    container.querySelectorAll('.imap-arc').forEach(arc => {
        arc.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            handleDrill(el.dataset.drillType || '', el.dataset.drillVal || '');
        });

        arc.addEventListener('mousemove', (e) => {
            if (!tooltip) return;
            const me = e as MouseEvent;
            const el = e.currentTarget as HTMLElement;
            const name = el.dataset.tipName || '';
            const ret = Number(el.dataset.tipRet || 0);
            const wt = el.dataset.tipWt || '0';
            const cnt = el.dataset.tipCnt || '0';
            tooltip.style.display = 'block';
            tooltip.style.left = `${me.clientX + 14}px`;
            tooltip.style.top = `${me.clientY + 14}px`;
            tooltip.innerHTML = `
                <strong>${escapeWeiHtml(name)}</strong><br/>
                Total Return: <strong style="color:${ret >= 0 ? '#15803d' : '#b91c1c'};">${ret >= 0 ? '+' : ''}${ret.toFixed(2)}%</strong><br/>
                Weight (%): ${wt}%<br/>
                Count: ${cnt}<br/>
                <span style="opacity:0.75; font-size:10.5px;">Click to drill down.</span>
            `;
        });

        arc.addEventListener('mouseleave', () => {
            if (tooltip) tooltip.style.display = 'none';
        });
    });
}


interface FlatIndexMember {
    ticker: string;
    yahooTicker: string;
    name: string;
    exchange: string;
    sector: string;
    industry: string;
    price: number | null;
    changePct: number | null;
    changeAbs: number | null;
    volume: number | null;
    marketCap: number | null;
    weightPct: number | null;
    shares: number | null;
    pe: number | null;
    revenue: number | null;
    revGrowth: number | null;
}

function getFlatIndexMembers(imap: any): FlatIndexMember[] {
    const out: FlatIndexMember[] = [];
    const seen = new Set<string>();
    let totalCap = 0;

    for (const sec of imap?.sectors || []) {
        for (const ind of sec.industries || []) {
            for (const st of ind.stocks || []) {
                const key = String(st.yahooTicker || st.ticker || '').toUpperCase();
                if (!key || seen.has(key)) continue;
                seen.add(key);

                const price = st.price != null ? Number(st.price) : null;
                const changePct = st.changePct != null ? Number(st.changePct) : null;
                const mcap = st.marketCap != null && Number(st.marketCap) > 0 ? Number(st.marketCap) : null;
                if (mcap) totalCap += mcap;

                let changeAbs = st.changeAbs != null ? Number(st.changeAbs) : null;
                if (changeAbs == null && price != null && changePct != null && changePct !== -100) {
                    const prev = price / (1 + changePct / 100);
                    changeAbs = price - prev;
                }

                let shares = st.shares != null && Number(st.shares) > 0 ? Number(st.shares) : null;
                if (shares == null && mcap != null && price != null && price > 0) {
                    shares = mcap / price;
                }

                out.push({
                    ticker: String(st.ticker || key),
                    yahooTicker: String(st.yahooTicker || st.ticker || key),
                    name: String(st.name || st.ticker || ''),
                    exchange: String(st.exchange || ''),
                    sector: String(sec.name || 'Other'),
                    industry: String(ind.name || 'Other'),
                    price,
                    changePct,
                    changeAbs,
                    volume: st.volume != null ? Number(st.volume) : null,
                    marketCap: mcap,
                    weightPct: null,
                    shares,
                    pe: st.pe != null && Number(st.pe) > 0 ? Number(st.pe) : null,
                    revenue: st.revenue != null && Number(st.revenue) > 0 ? Number(st.revenue) : null,
                    revGrowth: st.revGrowth != null ? Number(st.revGrowth) : null
                });
            }
        }
    }

    if (totalCap > 0) {
        for (const m of out) {
            if (m.marketCap != null) {
                m.weightPct = (m.marketCap / totalCap) * 100;
            }
        }
    }
    return out;
}

function formatCompactQty(n: number | null): string {
    if (n == null || !Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return (n / 1e6).toFixed(2) + 'M';
    if (abs >= 1e3) return (n / 1e3).toFixed(1) + 'k';
    return n.toFixed(0);
}

function buildIndexSubNavHtml(active: WeiViewKey): string {
    const tabs: { id: WeiViewKey; label: string }[] = [
        { id: 'wei',  label: '← WEI' },
        { id: 'imap', label: 'IMAP' },
        { id: 'memb', label: 'MEMB' },
        { id: 'mov',  label: 'MOV' },
        { id: 'ics',  label: 'ICS' }
    ];
    return `
        <div style="display: flex; gap: 5px; align-items: center;">
            ${tabs.map(t => `
                <button class="toggle-btn wei-subview-btn ${active === t.id ? 'active' : ''}" data-view="${t.id}"
                    style="font-size: 11px; padding: 3px 9px; font-weight: 700;">
                    ${t.label}
                </button>
            `).join('')}
            <button id="wei-idx-refresh-btn" class="toggle-btn" style="font-size: 11px; padding: 3px 9px;" title="Odśwież dane indeksu">
                <i class="fa-solid fa-rotate-right"></i>
            </button>
        </div>`;
}

function bindIndexSubNav(container: HTMLElement) {
    container.querySelectorAll('.wei-subview-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const v = (e.currentTarget as HTMLElement).dataset.view as WeiViewKey;
            if (!v) return;
            weiState.view = v;
            renderWeiTab();
        });
    });
    document.getElementById('wei-idx-refresh-btn')?.addEventListener('click', () => {
        if (weiState.imapIndexId) loadWeiImap(weiState.imapIndexId, true, weiState.view);
    });
}

// ==========================================
// 1. MEMB — MEMBER WEIGHTINGS
// ==========================================
function renderWeiMembView(container: HTMLElement) {
    const imap = weiState.imapData;
    const idx = imap.index;
    const allMembers = getFlatIndexMembers(imap);

    const q = weiState.membSearch.trim().toLowerCase();
    let list = allMembers.filter(m =>
        !q || `${m.ticker} ${m.name} ${m.sector} ${m.industry}`.toLowerCase().includes(q)
    );

    const dir = weiState.membSortDir === 'asc' ? 1 : -1;
    const sortKey = weiState.membSortBy;
    list.sort((a, b) => {
        const va = (a as any)[sortKey];
        const vb = (b as any)[sortKey];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
        return (Number(va) - Number(vb)) * dir;
    });

    const arrow = (k: string) => weiState.membSortBy === k ? (weiState.membSortDir === 'asc' ? ' ▲' : ' ▼') : '';

    const renderRow = (m: FlatIndexMember, rowNum: number) => {
        const chgCls = m.changePct == null ? 'wei-dim' : m.changePct >= 0 ? 'wei-pos' : 'wei-neg';
        const chgStr = m.changePct != null ? `${m.changePct >= 0 ? '+' : ''}${m.changePct.toFixed(2)}%` : '—';
        return `
            <tr class="wei-row memb-stock-row" data-ticker="${escapeWeiHtml(m.yahooTicker)}">
                <td class="left" style="width: 48px;"><span class="wei-dim">${rowNum})</span></td>
                <td class="left">
                    <span class="wei-idx-name">${escapeWeiHtml(m.ticker)}</span>
                    ${m.exchange ? `<span class="wei-dim" style="font-size:10px; margin-left:6px;">${escapeWeiHtml(m.exchange)}</span>` : ''}
                </td>
                <td class="left" style="color: #FFB300; max-width: 260px; overflow: hidden; text-overflow: ellipsis;">${escapeWeiHtml(m.name)}</td>
                <td class="left wei-dim" style="font-size: 11px;">${escapeWeiHtml(m.sector)}</td>
                <td style="font-weight: 700; color: var(--text-primary);">${m.weightPct != null ? m.weightPct.toFixed(2) + '%' : '—'}</td>
                <td style="color: #FFB300;">${formatCompactQty(m.shares)}</td>
                <td style="color: var(--text-primary); font-weight: 600;">${m.price != null ? m.price.toFixed(2) : '—'}</td>
                <td class="${chgCls}">${chgStr}</td>
            </tr>`;
    };

    let tbodyHtml = '';
    if (weiState.membGroupBy === 'none') {
        tbodyHtml = list.map((m, i) => renderRow(m, i + 1)).join('');
    } else {
        const groups = new Map<string, FlatIndexMember[]>();
        for (const m of list) {
            const gKey = weiState.membGroupBy === 'sector' ? m.sector : m.industry;
            if (!groups.has(gKey)) groups.set(gKey, []);
            groups.get(gKey)!.push(m);
        }
        const sortedGroups = Array.from(groups.entries()).sort((a, b) => {
            const wa = a[1].reduce((s, x) => s + (x.weightPct || 0), 0);
            const wb = b[1].reduce((s, x) => s + (x.weightPct || 0), 0);
            return wb - wa;
        });

        let counter = 1;
        for (const [gName, items] of sortedGroups) {
            const sumWt = items.reduce((s, x) => s + (x.weightPct || 0), 0);
            tbodyHtml += `
                <tr class="wei-region-row">
                    <td colspan="4" class="left">${escapeWeiHtml(gName)} <span class="wei-dim">(${items.length})</span></td>
                    <td style="text-align: right; color: #FFB300;">${sumWt.toFixed(2)}%</td>
                    <td colspan="3"></td>
                </tr>`;
            for (const m of items) tbodyHtml += renderRow(m, counter++);
        }
    }

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(idx.name)} · MEMB · Member Weightings</span>
                <div style="display: flex; align-items: center; gap: 12px;">
                    <span style="font-size: 12px; font-weight: 500;">${list.length} / ${allMembers.length} Members</span>
                    ${buildIndexSubNavHtml('memb')}
                </div>
            </div>

            <div class="wei-toolbar">
                <div style="display: inline-flex; align-items: center; gap: 6px;">
                    <span class="wei-dim">Group by:</span>
                    <select id="memb-group-sel" class="wei-select">
                        <option value="none" ${weiState.membGroupBy === 'none' ? 'selected' : ''}>None</option>
                        <option value="sector" ${weiState.membGroupBy === 'sector' ? 'selected' : ''}>GICS Sector</option>
                        <option value="industry" ${weiState.membGroupBy === 'industry' ? 'selected' : ''}>Industry</option>
                    </select>
                </div>

                <input id="memb-search-inp" type="text" value="${escapeWeiHtml(weiState.membSearch)}"
                    placeholder="Szukaj spółki (ticker, nazwa, sektor)..."
                    style="padding: 4px 9px; border-radius: 4px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; width: 240px; outline: none;" />

                <span class="wei-dim" style="margin-left: auto; font-size: 11px;">
                    *Weight (%) szacowane na bazie kapitalizacji rynkowej (Market Cap)
                </span>
            </div>

            <div style="overflow-x: auto; max-height: 74vh; overflow-y: auto;">
                <table class="wei-table">
                    <thead style="position: sticky; top: 0; z-index: 2;">
                        <tr>
                            <th class="left">#</th>
                            <th class="left memb-sort-th" data-sort="ticker" style="cursor:pointer;">Ticker${arrow('ticker')}</th>
                            <th class="left memb-sort-th" data-sort="name" style="cursor:pointer;">Name${arrow('name')}</th>
                            <th class="left">Sector</th>
                            <th class="memb-sort-th" data-sort="weightPct" style="cursor:pointer;">Weight (%)*${arrow('weightPct')}</th>
                            <th class="memb-sort-th" data-sort="shares" style="cursor:pointer;">Shares${arrow('shares')}</th>
                            <th class="memb-sort-th" data-sort="price" style="cursor:pointer;">Price${arrow('price')}</th>
                            <th class="memb-sort-th" data-sort="changePct" style="cursor:pointer;">%Chg${arrow('changePct')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml || `<tr><td colspan="8" style="text-align:center; padding:36px; color:var(--text-secondary);">Brak składników.</td></tr>`}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    bindIndexSubNav(container);

    document.getElementById('memb-group-sel')?.addEventListener('change', (e) => {
        weiState.membGroupBy = (e.currentTarget as HTMLSelectElement).value as any;
        renderWeiTab();
    });

    const inp = document.getElementById('memb-search-inp') as HTMLInputElement | null;
    inp?.addEventListener('input', (e) => {
        weiState.membSearch = (e.currentTarget as HTMLInputElement).value;
        renderWeiTab();
        const fresh = document.getElementById('memb-search-inp') as HTMLInputElement | null;
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
    });

    container.querySelectorAll('.memb-sort-th').forEach(th => {
        th.addEventListener('click', (e) => {
            const k = (e.currentTarget as HTMLElement).dataset.sort as any;
            if (weiState.membSortBy === k) {
                weiState.membSortDir = weiState.membSortDir === 'desc' ? 'asc' : 'desc';
            } else {
                weiState.membSortBy = k;
                weiState.membSortDir = k === 'ticker' || k === 'name' ? 'asc' : 'desc';
            }
            renderWeiTab();
        });
    });

    container.querySelectorAll('.memb-stock-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.ticker;
            if (tk) openScreenerTicker(tk, 'overview');
        });
    });
}

// ==========================================
// 2. MOV — EQUITY INDEX MOVERS
// ==========================================
function renderWeiMovView(container: HTMLElement) {
    if (weiMovChartInstance) {
        weiMovChartInstance.destroy();
        weiMovChartInstance = null;
    }

    const imap = weiState.imapData;
    const idx = imap.index;
    const allMembers = getFlatIndexMembers(imap);

    const sectorsList = Array.from(new Set(allMembers.map(m => m.sector))).sort();
    const scoped = weiState.movGroupSector === 'ALL'
        ? allMembers
        : allMembers.filter(m => m.sector === weiState.movGroupSector);

    const upCount = scoped.filter(m => (m.changePct ?? 0) > 0.0001).length;
    const downCount = scoped.filter(m => (m.changePct ?? 0) < -0.0001).length;
    const unchCount = scoped.length - upCount - downCount;
    const totalVol = scoped.reduce((s, m) => s + (m.volume || 0), 0);

    const metric = weiState.movSortMetric;
    const valid = scoped.filter(m => (m as any)[metric] != null);

    const leaders = [...valid]
        .sort((a, b) => Number((b as any)[metric]) - Number((a as any)[metric]))
        .slice(0, 25);

    const laggards = [...valid]
        .sort((a, b) => Number((a as any)[metric]) - Number((b as any)[metric]))
        .slice(0, 25);

    const netCls = (idx.netChg ?? 0) >= 0 ? 'wei-pos' : 'wei-neg';

    const renderMovTable = (title: string, rows: FlatIndexMember[], isLeader: boolean) => `
        <div style="border: 1px solid var(--border-color); border-radius: 5px; overflow: hidden;">
            <div style="padding: 6px 10px; font-weight: 700; font-size: 12px; background: rgba(150,150,150,0.08); border-bottom: 1px solid var(--border-color); color: ${isLeader ? '#3CD859' : '#FF5252'};">
                ${title}
            </div>
            <div style="overflow-x: auto; max-height: 46vh; overflow-y: auto;">
                <table class="wei-table">
                    <thead style="position: sticky; top: 0; z-index: 2;">
                        <tr>
                            <th class="left">#</th>
                            <th class="left">Ticker</th>
                            <th>Price</th>
                            <th>${metric === 'changeAbs' ? 'Net Chg' : '% Chg'}</th>
                            <th>${metric === 'changeAbs' ? '% Chg' : 'Net Chg'}</th>
                            <th>Volume</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map((m, i) => {
                            const val1 = metric === 'changeAbs' ? m.changeAbs : m.changePct;
                            const val2 = metric === 'changeAbs' ? m.changePct : m.changeAbs;
                            const fmt1 = val1 != null
                                ? `${val1 >= 0 ? '+' : ''}${val1.toFixed(2)}${metric === 'changePct' ? '%' : ''}`
                                : '—';
                            const fmt2 = val2 != null
                                ? `${val2 >= 0 ? '+' : ''}${val2.toFixed(2)}${metric === 'changeAbs' ? '%' : ''}`
                                : '—';
                            const cls = (val1 ?? 0) >= 0 ? 'wei-pos' : 'wei-neg';
                            return `
                                <tr class="wei-row mov-stock-row" data-ticker="${escapeWeiHtml(m.yahooTicker)}" title="${escapeWeiHtml(m.name)}">
                                    <td class="left wei-dim" style="width: 30px;">${i + 1}.</td>
                                    <td class="left">
                                        <span class="wei-idx-name">${escapeWeiHtml(m.ticker)}</span>
                                        <span class="wei-dim" style="font-size:10px; margin-left:4px;">${escapeWeiHtml(m.exchange)}</span>
                                    </td>
                                    <td style="color: #FFB300;">${m.price != null ? m.price.toFixed(2) : '—'}</td>
                                    <td class="${cls}">${fmt1}</td>
                                    <td class="wei-dim">${fmt2}</td>
                                    <td style="color: var(--text-primary);">${formatCompactQty(m.volume)}</td>
                                </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>
        </div>`;

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(idx.name)} · MOV · Equity Index Movers</span>
                ${buildIndexSubNavHtml('mov')}
            </div>

            <div class="wei-toolbar">
                <div style="display: inline-flex; align-items: center; gap: 6px;">
                    <span class="wei-dim">Group By Sector:</span>
                    <select id="mov-sector-sel" class="wei-select">
                        <option value="ALL" ${weiState.movGroupSector === 'ALL' ? 'selected' : ''}>All Sectors</option>
                        ${sectorsList.map(s => `<option value="${escapeWeiHtml(s)}" ${weiState.movGroupSector === s ? 'selected' : ''}>${escapeWeiHtml(s)}</option>`).join('')}
                    </select>
                </div>

                <div style="display: inline-flex; align-items: center; gap: 4px; margin-left: 8px;">
                    <span class="wei-dim">Sort:</span>
                    <button class="toggle-btn mov-metric-btn ${metric === 'changeAbs' ? 'active' : ''}" data-metric="changeAbs" style="font-size: 11px; padding: 3px 9px;">Net Chg</button>
                    <button class="toggle-btn mov-metric-btn ${metric === 'changePct' ? 'active' : ''}" data-metric="changePct" style="font-size: 11px; padding: 3px 9px;">% Chg</button>
                </div>
            </div>

            <!-- Górny panel: Statystyki + Wykres Intraday -->
            <div style="display: grid; grid-template-columns: minmax(250px, 320px) minmax(0, 1fr); gap: 14px; padding: 12px; border-bottom: 1px solid var(--border-color); align-items: stretch;">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 14px; font-size: 12px; background: rgba(150,150,150,0.04); border: 1px solid var(--border-color); border-radius: 5px; padding: 10px 12px;">
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Last</span><strong>${idx.value != null ? idx.value.toFixed(2) : '—'}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Open</span><strong>${idx.open != null ? idx.open.toFixed(2) : '—'}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Net Chg</span><span class="${netCls}">${idx.netChg != null ? `${idx.netChg >= 0 ? '+' : ''}${idx.netChg.toFixed(2)}` : '—'}</span></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">High</span><strong>${idx.high != null ? idx.high.toFixed(2) : '—'}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">% Chg</span><span class="${netCls}">${idx.pctChg != null ? `${idx.pctChg >= 0 ? '+' : ''}${idx.pctChg.toFixed(2)}%` : '—'}</span></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Low</span><strong>${idx.low != null ? idx.low.toFixed(2) : '—'}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Vol</span><strong>${formatCompactQty(totalVol)}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">#Up</span><strong class="wei-pos">${upCount}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Time</span><strong style="color:#FFB300;">${escapeWeiHtml(idx.marketTime || '—')}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">#Down</span><strong class="wei-neg">${downCount}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Prev</span><strong>${idx.prevClose != null ? idx.prevClose.toFixed(2) : '—'}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">#Unch</span><strong>${unchCount}</strong></div>
                </div>

                <div style="height: 165px; position: relative; background: rgba(0,0,0,0.18); border: 1px solid var(--border-color); border-radius: 5px; padding: 6px;">
                    <canvas id="wei-mov-intraday-chart"></canvas>
                </div>
            </div>

            <!-- Dolny panel: Leaders vs Laggards -->
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 12px; padding: 12px;">
                ${renderMovTable('Leaders', leaders, true)}
                ${renderMovTable('Laggards', laggards, false)}
            </div>
        </div>
    `;

    // Rysowanie wykresu intraday ze sparkline
    const ctx = document.getElementById('wei-mov-intraday-chart') as HTMLCanvasElement | null;
    const pts: number[] = Array.isArray(idx.sparkline?.currDay) && idx.sparkline.currDay.length >= 2
        ? idx.sparkline.currDay
        : (Array.isArray(idx.sparkline?.prevDay) ? idx.sparkline.prevDay : []);

    if (ctx && pts.length >= 2) {
        weiMovChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels: pts.map((_, i) => String(i)),
                datasets: [{
                    label: idx.name,
                    data: pts,
                    borderColor: '#eab308',
                    backgroundColor: 'rgba(234, 179, 8, 0.12)',
                    borderWidth: 1.6,
                    pointRadius: 0,
                    fill: true,
                    tension: 0.1
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { display: false },
                    y: {
                        position: 'right',
                        grid: { color: 'rgba(150,150,150,0.12)' },
                        ticks: { color: '#94a3b8', font: { size: 10 } }
                    }
                }
            }
        });
    }

    bindIndexSubNav(container);

    document.getElementById('mov-sector-sel')?.addEventListener('change', (e) => {
        weiState.movGroupSector = (e.currentTarget as HTMLSelectElement).value;
        renderWeiTab();
    });

    container.querySelectorAll('.mov-metric-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            weiState.movSortMetric = (e.currentTarget as HTMLElement).dataset.metric as any;
            renderWeiTab();
        });
    });

    container.querySelectorAll('.mov-stock-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.ticker;
            if (tk) openScreenerTicker(tk, 'overview');
        });
    });
}

// ==========================================
// 3. ICS — INDUSTRY CLASSIFICATION BROWSER
// ==========================================
function renderWeiIcsView(container: HTMLElement) {
    const imap = weiState.imapData;
    const idx = imap.index;
    const allMembers = getFlatIndexMembers(imap);

    // Budowa drzewa Sector -> Industry
    const sectorMap = new Map<string, { name: string; members: FlatIndexMember[]; industries: Map<string, FlatIndexMember[]> }>();
    for (const m of allMembers) {
        if (!sectorMap.has(m.sector)) {
            sectorMap.set(m.sector, { name: m.sector, members: [], industries: new Map() });
        }
        const sObj = sectorMap.get(m.sector)!;
        sObj.members.push(m);
        if (!sObj.industries.has(m.industry)) sObj.industries.set(m.industry, []);
        sObj.industries.get(m.industry)!.push(m);
    }

    const sectorsArr = Array.from(sectorMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    if (!weiState.icsSelectedSector && sectorsArr.length > 0) {
        weiState.icsSelectedSector = sectorsArr[0].name;
    }

    const searchQ = weiState.icsSearch.trim().toLowerCase();

    // Lewa kolumna: drzewo klasyfikacji
    let treeHtml = '';
    for (const sec of sectorsArr) {
        const indEntries = Array.from(sec.industries.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        const matchingInds = searchQ
            ? indEntries.filter(([indName]) => indName.toLowerCase().includes(searchQ))
            : indEntries;

        const secMatches = !searchQ || sec.name.toLowerCase().includes(searchQ) || matchingInds.length > 0;
        if (!secMatches) continue;

        const isExp = weiState.icsExpandedSectors.has(sec.name) || Boolean(searchQ && matchingInds.length > 0);
        const isSelSec = weiState.icsSelectedSector === sec.name && !weiState.icsSelectedIndustry;

        treeHtml += `
            <tr class="wei-row ics-sec-row" data-sec="${escapeWeiHtml(sec.name)}"
                style="${isSelSec ? 'background: rgba(37, 99, 235, 0.35);' : ''}">
                <td class="left" style="font-weight: 700; color: var(--text-primary);">
                    <span class="ics-toggle-btn" data-sec="${escapeWeiHtml(sec.name)}"
                        style="display:inline-block; width:16px; text-align:center; border:1px solid var(--border-color); margin-right:6px; font-size:10px; line-height:14px;">
                        ${isExp ? '−' : '+'}
                    </span>
                    ${escapeWeiHtml(sec.name)}
                </td>
                <td style="color: var(--text-primary); font-weight: 600;">${sec.members.length}</td>
            </tr>`;

        if (isExp) {
            for (const [indName, indMembers] of matchingInds) {
                const isSelInd = weiState.icsSelectedSector === sec.name && weiState.icsSelectedIndustry === indName;
                treeHtml += `
                    <tr class="wei-row ics-ind-row" data-sec="${escapeWeiHtml(sec.name)}" data-ind="${escapeWeiHtml(indName)}"
                        style="${isSelInd ? 'background: rgba(37, 99, 235, 0.35);' : ''}">
                        <td class="left" style="padding-left: 28px; color: #FFB300; font-size: 11.5px;">
                            ${escapeWeiHtml(indName)}
                        </td>
                        <td class="wei-dim" style="font-size: 11.5px;">${indMembers.length}</td>
                    </tr>`;
            }
        }
    }

    // Prawa kolumna: Industry Summary dla wybranego sektora lub branży
    const activeSecObj = weiState.icsSelectedSector ? sectorMap.get(weiState.icsSelectedSector) : null;
    let activeMembers: FlatIndexMember[] = activeSecObj
        ? (weiState.icsSelectedIndustry
            ? (activeSecObj.industries.get(weiState.icsSelectedIndustry) || [])
            : activeSecObj.members)
        : allMembers;

    const minCapB = parseFloat(weiState.icsMinCapB);
    if (Number.isFinite(minCapB) && minCapB > 0) {
        activeMembers = activeMembers.filter(m => (m.marketCap || 0) >= minCapB * 1e9);
    }

    const totalMcap = activeMembers.reduce((s, m) => s + (m.marketCap || 0), 0);
    const totalRev = activeMembers.reduce((s, m) => s + (m.revenue || 0), 0);

    const peItems = activeMembers.filter(m => m.pe != null && m.pe > 0 && m.pe < 200);
    const avgPe = peItems.length > 0
        ? peItems.reduce((s, m) => s + (m.pe || 0), 0) / peItems.length
        : null;

    const grItems = activeMembers.filter(m => m.revGrowth != null);
    const avgRevGrowth = grItems.length > 0
        ? grItems.reduce((s, m) => s + (m.revGrowth || 0), 0) / grItems.length
        : null;

    const sortedMembers = [...activeMembers].sort((a, b) => {
        if (weiState.icsSortBy === 'marketCap') return (b.marketCap || 0) - (a.marketCap || 0);
        if (weiState.icsSortBy === 'pe') return (b.pe || 0) - (a.pe || 0);
        return (b.revenue || 0) - (a.revenue || 0);
    });

    const selectedTitle = weiState.icsSelectedIndustry
        ? `${weiState.icsSelectedSector} › ${weiState.icsSelectedIndustry}`
        : (weiState.icsSelectedSector || idx.name);

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(idx.name)} · ICS · Classification Browser</span>
                ${buildIndexSubNavHtml('ics')}
            </div>

            <div class="wei-toolbar" style="justify-content: space-between;">
                <div>
                    <span class="wei-dim">Classification:</span> <strong style="color:#FFB300;">GICS</strong>
                    <span class="wei-dim" style="margin-left: 12px;">Selected Industry:</span>
                    <strong style="color: var(--text-primary);">${escapeWeiHtml(selectedTitle)}</strong>
                </div>
                <button id="ics-open-eqs-btn" class="toggle-btn" style="font-size: 11px; padding: 3px 10px; color: #FFB300;">
                    Equity Screening | EQS »
                </button>
            </div>

            <div style="display: grid; grid-template-columns: minmax(260px, 340px) minmax(0, 1fr); gap: 0; align-items: stretch;">
                <!-- LEWY PANEL: Hierarchia -->
                <div style="border-right: 1px solid var(--border-color); display: flex; flex-direction: column;">
                    <div style="padding: 8px; border-bottom: 1px solid var(--border-color);">
                        <input id="ics-search-inp" type="text" value="${escapeWeiHtml(weiState.icsSearch)}"
                            placeholder="<Search for an Industry>"
                            style="width: 100%; box-sizing: border-box; padding: 5px 8px; border-radius: 4px; border: 1px solid #d97706; background: rgba(217,119,6,0.16); color: var(--text-primary); font-size: 12px; outline: none;" />
                    </div>
                    <div style="overflow-y: auto; max-height: 66vh;">
                        <table class="wei-table">
                            <thead>
                                <tr>
                                    <th class="left">Classification Hierarchy</th>
                                    <th>Count</th>
                                </tr>
                            </thead>
                            <tbody>${treeHtml}</tbody>
                        </table>
                    </div>
                </div>

                <!-- PRAWY PANEL: Industry Summary + Member Companies -->
                <div style="padding: 12px; display: flex; flex-direction: column; gap: 12px;">
                    <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap; font-size: 12px;">
                        <strong style="font-size: 13px; color: var(--text-primary);">Industry Summary</strong>
                        <label style="margin-left: auto; display: inline-flex; align-items: center; gap: 6px;">
                            <span class="wei-dim">Mkt Cap ($B) &gt;</span>
                            <input id="ics-mincap-inp" type="number" step="1" value="${escapeWeiHtml(weiState.icsMinCapB)}" placeholder="0"
                                style="width: 72px; padding: 3px 6px; border-radius: 4px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px;" />
                        </label>
                    </div>

                    <!-- Aggregate Statistics -->
                    <div style="border: 1px solid var(--border-color); border-radius: 5px; overflow: hidden;">
                        <table class="wei-table">
                            <thead>
                                <tr>
                                    <th class="left">Aggregate Statistics</th>
                                    <th>Value</th>
                                    <th>Count</th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr class="wei-row"><td class="left" style="color:#FFB300;">Total Market Cap</td><td style="font-weight:700;">${formatLargeNumber(totalMcap)}</td><td>${activeMembers.filter(m => m.marketCap).length}</td></tr>
                                <tr class="wei-row"><td class="left" style="color:#FFB300;">Average Price/Earnings</td><td style="font-weight:700;">${avgPe != null ? avgPe.toFixed(2) : '—'}</td><td>${peItems.length}</td></tr>
                                <tr class="wei-row"><td class="left" style="color:#FFB300;">Total Industry Revenue (TTM)</td><td style="font-weight:700;">${totalRev > 0 ? formatLargeNumber(totalRev) : '—'}</td><td>${activeMembers.filter(m => m.revenue).length}</td></tr>
                                <tr class="wei-row"><td class="left" style="color:#FFB300;">Industry Rev. 1YR Growth (Avg)</td><td class="${avgRevGrowth == null ? 'wei-dim' : avgRevGrowth >= 0 ? 'wei-pos' : 'wei-neg'}">${avgRevGrowth != null ? `${avgRevGrowth >= 0 ? '+' : ''}${avgRevGrowth.toFixed(2)}%` : '—'}</td><td>${grItems.length}</td></tr>
                            </tbody>
                        </table>
                    </div>

                    <!-- Member Companies -->
                    <div style="border: 1px solid var(--border-color); border-radius: 5px; overflow: hidden; max-height: 44vh; overflow-y: auto;">
                        <table class="wei-table">
                            <thead style="position: sticky; top: 0; z-index: 2;">
                                <tr>
                                    <th class="left">#</th>
                                    <th class="left">Member Companies</th>
                                    <th class="ics-sort-th" data-sort="marketCap" style="cursor:pointer;">Mkt Cap${weiState.icsSortBy === 'marketCap' ? ' ▼' : ''}</th>
                                    <th class="ics-sort-th" data-sort="revenue" style="cursor:pointer;">Ind Rev${weiState.icsSortBy === 'revenue' ? ' ▼' : ''}</th>
                                    <th>% Tot Rev</th>
                                    <th class="ics-sort-th" data-sort="pe" style="cursor:pointer;">P/E${weiState.icsSortBy === 'pe' ? ' ▼' : ''}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${sortedMembers.map((m, i) => {
                                    const pctRev = totalRev > 0 && m.revenue != null ? (m.revenue / totalRev) * 100 : null;
                                    return `
                                        <tr class="wei-row ics-comp-row" data-ticker="${escapeWeiHtml(m.yahooTicker)}">
                                            <td class="left wei-dim" style="width: 34px;">${i + 1})</td>
                                            <td class="left">
                                                <span class="wei-idx-name">${escapeWeiHtml(m.ticker)}</span>
                                                <span style="color: var(--text-secondary); margin-left: 6px; font-size: 11px;">${escapeWeiHtml(m.name)}</span>
                                            </td>
                                            <td style="color: #FFB300;">${formatLargeNumber(m.marketCap)}</td>
                                            <td style="color: #FFB300;">${m.revenue != null ? formatLargeNumber(m.revenue) : '—'}</td>
                                            <td style="color: var(--text-primary);">${pctRev != null ? pctRev.toFixed(2) + '%' : '—'}</td>
                                            <td class="wei-dim">${m.pe != null ? m.pe.toFixed(1) : '—'}</td>
                                        </tr>`;
                                }).join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    `;

    bindIndexSubNav(container);

    document.getElementById('ics-open-eqs-btn')?.addEventListener('click', () => {
        navigateToBbgAction(BBG_ACTIONS.EQS, null);
    });

    const searchInp = document.getElementById('ics-search-inp') as HTMLInputElement | null;
    searchInp?.addEventListener('input', (e) => {
        weiState.icsSearch = (e.currentTarget as HTMLInputElement).value;
        renderWeiTab();
        const fresh = document.getElementById('ics-search-inp') as HTMLInputElement | null;
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
    });

    const minCapInp = document.getElementById('ics-mincap-inp') as HTMLInputElement | null;
    minCapInp?.addEventListener('input', (e) => {
        weiState.icsMinCapB = (e.currentTarget as HTMLInputElement).value;
        renderWeiTab();
        const fresh = document.getElementById('ics-mincap-inp') as HTMLInputElement | null;
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
    });

    container.querySelectorAll('.ics-toggle-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const sec = (e.currentTarget as HTMLElement).dataset.sec!;
            if (weiState.icsExpandedSectors.has(sec)) weiState.icsExpandedSectors.delete(sec);
            else weiState.icsExpandedSectors.add(sec);
            renderWeiTab();
        });
    });

    container.querySelectorAll('.ics-sec-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const sec = (e.currentTarget as HTMLElement).dataset.sec!;
            weiState.icsSelectedSector = sec;
            weiState.icsSelectedIndustry = null;
            renderWeiTab();
        });
    });

    container.querySelectorAll('.ics-ind-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            weiState.icsSelectedSector = el.dataset.sec || null;
            weiState.icsSelectedIndustry = el.dataset.ind || null;
            renderWeiTab();
        });
    });

    container.querySelectorAll('.ics-sort-th').forEach(th => {
        th.addEventListener('click', (e) => {
            weiState.icsSortBy = (e.currentTarget as HTMLElement).dataset.sort as any;
            renderWeiTab();
        });
    });

    container.querySelectorAll('.ics-comp-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.ticker;
            if (tk) openScreenerTicker(tk, 'overview');
        });
    });
}


function renderWeiTab() {
    updateActiveFunctionHeader();
    const container = document.getElementById('wei-container');
    if (!container) return;

    if (weiState.view === 'wei') {
        renderWeiOverviewView(container);
        return;
    }

    if (weiState.imapLoading || !weiState.imapData) {
        renderWeiImapView(container); // obsługuje wspólny loader i komunikat błędu
        return;
    }

    if (weiState.view === 'memb') renderWeiMembView(container);
    else if (weiState.view === 'mov') renderWeiMovView(container);
    else if (weiState.view === 'ics') renderWeiIcsView(container);
    else renderWeiImapView(container);
}



// ==========================================
// --- MODUŁ COMPANY RISK FACTORS (RSKC) ---
// ==========================================

let currentRskcData: any = null;
let rskcLoadedTicker: string | null = null;
let rskcLoading = false;
let rskcFormType: '10-K' | '10-Q' = '10-K';
let rskcCategoryFilter = 'ALL';
let rskcSearchTerm = '';
let rskcExpandedIds = new Set<string>();
let rskcAllExpanded = false;

const RSKC_QUICK_KEYWORDS = [
    'tariff',
    'AI',
    'China',
    'supply chain',
    'cyber',
    'litigation',
    'debt',
    'competition'
];

function escapeRskcHtml(str: string): string {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

async function loadAndRenderRskcTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderRskcTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    const cacheMatches =
        !forceRefresh &&
        rskcLoadedTicker === tk &&
        currentRskcData &&
        ((rskcFormType === '10-Q' && currentRskcData.form === '10-Q') ||
            (rskcFormType === '10-K' && currentRskcData.form !== '10-Q'));

    if (cacheMatches) {
        renderRskcTab();
        return;
    }

    rskcLoading = true;
    renderRskcTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getCompanyRisks
            ? await api.getCompanyRisks({
                  ticker: tk,
                  formType: rskcFormType,
                  forceRefresh
              })
            : null;

        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentRskcData = res;
            rskcLoadedTicker = tk;
            rskcExpandedIds.clear();
            rskcAllExpanded = false;
            // Domyślnie rozwijamy pierwsze 3 sekcje dla wygody czytania
            (res?.sections || []).slice(0, 3).forEach((s: any) => rskcExpandedIds.add(s.id));
        }
    } catch (err) {
        console.error('Błąd ładowania RSKC:', err);
        if (currentLoadedTicker?.toUpperCase() === tk) {
            currentRskcData = null;
        }
    } finally {
        rskcLoading = false;
        if (currentMainTab === 'rskc') renderRskcTab();
    }
}

function getRskcCatStyle(cat: string): { bg: string; fg: string } {
    switch (cat) {
        case 'Regulatory & Legal':     return { bg: 'rgba(255, 82, 82, 0.16)',   fg: '#FF5252' };
        case 'Market & Macro':         return { bg: 'rgba(255, 179, 0, 0.16)',   fg: '#FFB300' };
        case 'Tech, AI & Cyber':       return { bg: 'rgba(0, 176, 255, 0.16)',   fg: '#00B0FF' };
        case 'Operations & Supply':    return { bg: 'rgba(179, 136, 255, 0.16)', fg: '#B388FF' };
        case 'Financial & Debt':       return { bg: 'rgba(255, 112, 67, 0.16)',  fg: '#FF7043' };
        case 'Competition & Strategy': return { bg: 'rgba(60, 216, 89, 0.16)',   fg: '#3CD859' };
        default:                       return { bg: 'rgba(150, 150, 150, 0.16)', fg: 'var(--text-secondary)' };
    }
}

function renderRskcTab() {
    const container = document.getElementById('rskc-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `
            <div style="text-align: center; padding: 60px 20px; color: var(--text-secondary);">
                Wybierz spółkę z watchlisty lub wyszukiwarki, aby wyświetlić czynniki ryzyka (SEC Item 1A · RSKC).
            </div>`;
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();

    if (rskcLoading) {
        container.innerHTML = `
            <div style="text-align: center; padding: 64px 20px; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 22px; margin-bottom: 10px; display: block; color: var(--accent-color, #2962FF);"></i>
                Pobieranie i parsowanie sekcji <strong>Item 1A. Risk Factors</strong> (${rskcFormType}) z SEC EDGAR dla <strong>${escapeRskcHtml(tk)}</strong>...
            </div>`;
        return;
    }

    const d = currentRskcData;
    const allSections: any[] = Array.isArray(d?.sections) ? d.sections : [];

    // Zliczanie kategorii
    const catCounts: Record<string, number> = { ALL: allSections.length };
    for (const sec of allSections) {
        for (const c of sec.categories || []) {
            catCounts[c] = (catCounts[c] || 0) + 1;
        }
    }

    const categoryOrder = [
        'ALL',
        'Regulatory & Legal',
        'Market & Macro',
        'Tech, AI & Cyber',
        'Operations & Supply',
        'Financial & Debt',
        'Competition & Strategy',
        'Other'
    ].filter(c => c === 'ALL' || (catCounts[c] || 0) > 0);

    const filteredSections = allSections.filter(sec => {
        if (rskcCategoryFilter !== 'ALL' && !(sec.categories || []).includes(rskcCategoryFilter)) {
            return false;
        }
        return true;
    });

    const catPillsHtml = categoryOrder
        .map(cat => `
            <button class="toggle-btn rskc-cat-btn ${rskcCategoryFilter === cat ? 'active' : ''}" data-cat="${escapeRskcHtml(cat)}" style="font-size: 11.5px; padding: 4px 10px;">
                ${cat === 'ALL' ? 'Wszystkie' : escapeRskcHtml(cat)} (${catCounts[cat] || 0})
            </button>
        `)
        .join('');

    const kwChipsHtml = RSKC_QUICK_KEYWORDS.map(kw => `
        <button class="toggle-btn rskc-kw-chip ${rskcSearchTerm.toLowerCase() === kw.toLowerCase() ? 'active' : ''}" data-kw="${kw}" style="font-size: 11px; padding: 3px 8px;">
            ${kw}
        </button>
    `).join('');

    let bodyHtml = '';
    if (d?.error && allSections.length === 0) {
        bodyHtml = `
            <div style="background: rgba(255,82,82,0.10); border: 1px solid rgba(255,82,82,0.35); color: #FF5252; border-radius: 8px; padding: 18px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;">
                <span>${escapeRskcHtml(d.error)}</span>
                ${d.filingUrl ? `<button class="rskc-open-inapp toggle-btn" data-url="${escapeRskcHtml(d.filingUrl)}" data-title="${escapeRskcHtml(`${tk} ${d.form || 'SEC'}`)}">Otwórz raport w SEC ↗</button>` : ''}
            </div>`;
    } else if (filteredSections.length === 0) {
        bodyHtml = `
            <div style="text-align: center; padding: 42px; color: var(--text-secondary); background: var(--bg-secondary); border: 1px dashed var(--border-color); border-radius: 8px;">
                Brak czynników ryzyka dla wybranej kategorii.
            </div>`;
    } else {
        bodyHtml = filteredSections
            .map((sec, idx) => {
                const isOpen = rskcAllExpanded || rskcExpandedIds.has(sec.id) || rskcSearchTerm.trim().length > 0;
                const badgesHtml = (sec.categories || [])
                    .map((c: string) => {
                        const st = getRskcCatStyle(c);
                        return `<span style="background:${st.bg}; color:${st.fg}; padding: 1px 6px; border-radius: 3px; font-size: 10px; font-weight: 700; white-space: nowrap;">${escapeRskcHtml(c)}</span>`;
                    })
                    .join('');

                const parasHtml = (sec.paragraphs || [])
                    .map((p: string) => `<p style="margin: 0 0 10px 0; font-size: 13px; color: var(--text-primary); line-height: 1.62;">${escapeRskcHtml(p)}</p>`)
                    .join('');

                return `
                    <div class="rskc-card" style="background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; overflow: hidden;">
                        <div class="rskc-card-header" data-sec-id="${escapeRskcHtml(sec.id)}"
                            style="padding: 11px 14px; cursor: pointer; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; background: rgba(150,150,150,0.04);">
                            <div style="display: flex; align-items: flex-start; gap: 8px; flex: 1;">
                                <i class="fa-solid ${isOpen ? 'fa-chevron-down' : 'fa-chevron-right'}" style="font-size: 11px; color: var(--text-secondary); margin-top: 4px; width: 12px;"></i>
                                <div>
                                    <div style="font-size: 13.5px; font-weight: 700; color: var(--text-primary); line-height: 1.35;">
                                        <span style="color: var(--text-secondary); font-weight: 500; margin-right: 4px;">${idx + 1}.</span>
                                        ${escapeRskcHtml(sec.title)}
                                    </div>
                                    <div style="display: flex; gap: 5px; flex-wrap: wrap; margin-top: 5px;">
                                        ${badgesHtml}
                                    </div>
                                </div>
                            </div>
                            <span style="font-size: 11px; color: var(--text-secondary); white-space: nowrap;">
                                ${sec.paragraphs?.length || 0} akap.
                            </span>
                        </div>
                        ${isOpen ? `<div style="padding: 12px 16px 6px 34px; border-top: 1px solid var(--border-color);">${parasHtml}</div>` : ''}
                    </div>`;
            })
            .join('');
    }

    container.innerHTML = `
        <div style="display: flex; flex-direction: column; gap: 14px;">
            <!-- Nagłówek -->
            <div style="display: flex; justify-content: space-between; align-items: flex-start; flex-wrap: wrap; gap: 10px;">
                <div>
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                        <h2 style="margin: 0; font-size: 18px; color: var(--text-primary);">
                            Company Risk Factors (RSKC) · <span style="color: var(--text-secondary); font-weight: 500;">${escapeRskcHtml(d?.companyName || currentQuoteInfo?.name || tk)}</span>
                        </h2>
                        ${d?.form ? `<span style="background: rgba(255,82,82,0.18); color: #FF5252; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700;">SEC ${escapeRskcHtml(d.form)} · Item 1A</span>` : ''}
                    </div>
                    <div style="font-size: 12px; color: var(--text-secondary); margin-top: 3px;">
                        ${d?.filingDate ? `Data złożenia: <strong style="color: var(--text-primary);">${escapeRskcHtml(d.filingDate)}</strong>` : 'Brak daty raportu'}
                        ${d?.reportDate ? ` · Okres: ${escapeRskcHtml(d.reportDate)}` : ''}
                        ${d?.wordCount ? ` · ~${d.wordCount.toLocaleString('pl-PL')} słów · ${allSections.length} sekcji` : ''}
                    </div>
                </div>

                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                    <button class="toggle-btn rskc-form-btn ${rskcFormType === '10-K' ? 'active' : ''}" data-form="10-K" style="font-size: 11.5px; padding: 5px 10px;">10-K / 20-F (Roczny)</button>
                    <button class="toggle-btn rskc-form-btn ${rskcFormType === '10-Q' ? 'active' : ''}" data-form="10-Q" style="font-size: 11.5px; padding: 5px 10px;">10-Q (Kwartalny)</button>
                    ${d?.filingUrl ? `
                    <button class="toggle-btn rskc-open-inapp" data-url="${escapeRskcHtml(d.filingUrl)}" data-title="${escapeRskcHtml(`${tk} · SEC ${d.form} Risk Factors`)}" style="font-size: 11.5px; padding: 5px 10px; color: #448AFF;">
                        Oryginał SEC ↗
                    </button>` : ''}
                    <button id="rskc-toggle-all-btn" class="toggle-btn" style="font-size: 11.5px; padding: 5px 10px;">
                        ${rskcAllExpanded ? 'Zwiń wszystkie' : 'Rozwiń wszystkie'}
                    </button>
                    <button id="rskc-refresh-btn" class="toggle-btn" style="font-size: 11.5px; padding: 5px 10px;">
                        <i class="fa-solid fa-rotate-right" style="margin-right: 4px;"></i>Odśwież
                    </button>
                </div>
            </div>

            <!-- Kategorie ryzyk -->
            <div style="display: flex; gap: 6px; flex-wrap: wrap; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 10px 12px;">
                ${catPillsHtml}
            </div>

            <!-- Wyszukiwarka DOM (Cmd/Ctrl+F) + szybkie frazy -->
            <div style="display: flex; flex-direction: column; gap: 8px; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 8px; padding: 8px 12px;">
                <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
                    <i class="fa-solid fa-magnifying-glass" style="font-size: 11px; color: var(--text-secondary);"></i>
                    <input id="rskc-dom-find-input" type="text" value="${escapeRskcHtml(rskcSearchTerm)}" placeholder="Szukaj w czynnikach ryzyka (Cmd/Ctrl+F, np. tariff, China, AI, lawsuit)..."
                        style="flex: 1; min-width: 220px; padding: 4px 8px; border-radius: 5px; border: 1px solid var(--border-color); background: var(--search-bg); color: var(--text-primary); font-size: 12px; outline: none;" />
                    <span id="rskc-dom-find-count" style="font-size: 11.5px; color: var(--text-secondary); min-width: 48px; text-align: center;"></span>
                    <button id="rskc-dom-find-prev" class="toggle-btn" style="font-size: 10px; padding: 3px 8px;" title="Poprzedni (Shift+Enter)">▲</button>
                    <button id="rskc-dom-find-next" class="toggle-btn" style="font-size: 10px; padding: 3px 8px;" title="Następny (Enter)">▼</button>
                    <button id="rskc-dom-find-clear" class="toggle-btn" style="font-size: 10px; padding: 3px 8px;" title="Wyczyść">✕</button>
                </div>
                <div style="display: flex; gap: 5px; flex-wrap: wrap; align-items: center;">
                    <span style="font-size: 11px; color: var(--text-secondary); margin-right: 4px;">Szybkie frazy:</span>
                    ${kwChipsHtml}
                </div>
            </div>

            <!-- Lista czynników ryzyka -->
            <div id="rskc-searchable-content" style="display: flex; flex-direction: column; gap: 10px; padding-bottom: 24px;">
                ${bodyHtml}
            </div>
        </div>
    `;

    // Event listenery
    container.querySelectorAll('.rskc-form-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const nextForm = (e.currentTarget as HTMLElement).dataset.form as '10-K' | '10-Q';
            if (nextForm && nextForm !== rskcFormType) {
                rskcFormType = nextForm;
                loadAndRenderRskcTab(false);
            }
        });
    });

    container.querySelectorAll('.rskc-cat-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            rskcCategoryFilter = (e.currentTarget as HTMLElement).dataset.cat || 'ALL';
            renderRskcTab();
        });
    });

    container.querySelectorAll('.rskc-card-header').forEach(hdr => {
        hdr.addEventListener('click', (e) => {
            const id = (e.currentTarget as HTMLElement).dataset.secId;
            if (!id) return;
            if (rskcAllExpanded) {
                rskcAllExpanded = false;
                rskcExpandedIds = new Set(allSections.map(s => s.id));
                rskcExpandedIds.delete(id);
            } else if (rskcExpandedIds.has(id)) {
                rskcExpandedIds.delete(id);
            } else {
                rskcExpandedIds.add(id);
            }
            renderRskcTab();
        });
    });

    document.getElementById('rskc-toggle-all-btn')?.addEventListener('click', () => {
        rskcAllExpanded = !rskcAllExpanded;
        if (!rskcAllExpanded) rskcExpandedIds.clear();
        renderRskcTab();
    });

    document.getElementById('rskc-refresh-btn')?.addEventListener('click', () => loadAndRenderRskcTab(true));

    container.querySelectorAll('.rskc-open-inapp').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            if (el.dataset.url) openInAppDoc(el.dataset.url, el.dataset.title);
        });
    });

    const finder = attachDomSearch({
        root: document.getElementById('rskc-searchable-content'),
        input: document.getElementById('rskc-dom-find-input') as HTMLInputElement | null,
        countEl: document.getElementById('rskc-dom-find-count'),
        prevBtn: document.getElementById('rskc-dom-find-prev'),
        nextBtn: document.getElementById('rskc-dom-find-next'),
        clearBtn: document.getElementById('rskc-dom-find-clear'),
        initialQuery: rskcSearchTerm,
        onQueryChange: (q) => {
            const hadTerm = rskcSearchTerm.trim().length > 0;
            const hasTerm = q.trim().length > 0;
            rskcSearchTerm = q;
            // Gdy użytkownik zaczyna wpisywać frazę, rozwijamy wszystkie sekcje, żeby przeszukać cały dokument
            if (!hadTerm && hasTerm && !rskcAllExpanded) {
                rskcAllExpanded = true;
                renderRskcTab();
                const fresh = document.getElementById('rskc-dom-find-input') as HTMLInputElement | null;
                if (fresh) {
                    fresh.focus();
                    fresh.setSelectionRange(fresh.value.length, fresh.value.length);
                }
            }
        }
    });

    container.querySelectorAll('.rskc-kw-chip').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const kw = (e.currentTarget as HTMLElement).dataset.kw || '';
            const nextVal = rskcSearchTerm.toLowerCase() === kw.toLowerCase() ? '' : kw;
            rskcSearchTerm = nextVal;
            if (nextVal) rskcAllExpanded = true;
            renderRskcTab();
            finder?.runSearch(nextVal);
        });
    });
}



// ==========================================
// --- MODUŁ ECFC (ECONOMIC FORECASTS) ---
// ==========================================

const ecfcState = {
    country: 'US',
    contributor: 'imf' as 'imf' | 'fomc',
    loading: false,
    data: null as any,
    selectedRowId: 'gdp' as string | null
};
let ecfcChartInstance: any = null;

async function loadAndRenderEcfcTab(forceRefresh = false) {
    if (!forceRefresh && ecfcState.data &&
        ecfcState.data.countryCode === ecfcState.country &&
        ecfcState.data.contributor === ecfcState.contributor) {
        renderEcfcTab();
        return;
    }

    ecfcState.loading = true;
    renderEcfcTab();

    try {
        const api = (window as any).electronAPI;
        ecfcState.data = api?.getEcfcData
            ? await api.getEcfcData({
                  country: ecfcState.country,
                  contributor: ecfcState.contributor,
                  forceRefresh
              })
            : null;
    } catch (err) {
        console.error('Błąd ładowania ECFC:', err);
        ecfcState.data = null;
    } finally {
        ecfcState.loading = false;
        if (currentMainTab === 'ecfc') renderEcfcTab();
    }
}

function renderEcfcTab() {
    const container = document.getElementById('ecfc-container');
    if (!container) return;

    if (ecfcChartInstance) {
        ecfcChartInstance.destroy();
        ecfcChartInstance = null;
    }

    const d = ecfcState.data;
    const countries = [
        { code: 'US', label: 'United States' },
        { code: 'PL', label: 'Poland' },
        { code: 'EA', label: 'Euro Area' },
        { code: 'DE', label: 'Germany' },
        { code: 'UK', label: 'United Kingdom' },
        { code: 'JP', label: 'Japan' },
        { code: 'AU', label: 'Australia' },
        { code: 'CN', label: 'China' },
        { code: 'CA', label: 'Canada' }
    ];

    if (ecfcState.loading) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding: 60px 20px; text-align: center; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Pobieranie prognoz makroekonomicznych (ECFC)...
            </div>`;
        return;
    }

    const years: string[] = d?.years || [];
    const cutoff = d?.actualCutoffYear ?? (new Date().getFullYear() - 1);
    const sections: any[] = d?.sections || [];

    const allRows = sections.flatMap(s => s.rows || []);
    const activeRow = allRows.find(r => r.id === ecfcState.selectedRowId) || allRows[0] || null;
    if (activeRow) ecfcState.selectedRowId = activeRow.id;

    let rowCounter = 1;
    const tbodyHtml = sections.map(sec => {
        const headerRow = `
            <tr class="wei-region-row">
                <td colspan="${years.length + 1}" class="left" style="color: #60a5fa;">${escapeWeiHtml(sec.title)}</td>
            </tr>`;

        const rowsHtml = (sec.rows || []).map((r: any) => {
            const idx = rowCounter++;
            const isSel = activeRow && activeRow.id === r.id;
            const cells = years.map(y => {
                const v = r.values?.[y];
                const isForecast = Number(y) > cutoff;
                const color = isForecast ? '#f8fafc' : '#FFB300';
                const weight = isForecast ? '700' : '500';
                return `<td style="color:${v != null ? color : 'var(--text-secondary)'}; font-weight:${weight};">${v != null ? Number(v).toFixed(2) : '—'}</td>`;
            }).join('');

            return `
                <tr class="wei-row ecfc-metric-row" data-row-id="${escapeWeiHtml(r.id)}"
                    style="${isSel ? 'background: rgba(37,99,235,0.28);' : ''}">
                    <td class="left">
                        <span class="wei-dim" style="margin-right: 6px;">${idx})</span>
                        <span class="wei-idx-name">${escapeWeiHtml(r.label)}</span>
                    </td>
                    ${cells}
                </tr>`;
        }).join('');

        return headerRow + rowsHtml;
    }).join('');

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>ECFC · Economic Forecasts (${escapeWeiHtml(d?.countryName || ecfcState.country)})</span>
                <button id="ecfc-refresh-btn" style="background: rgba(0,0,0,0.28); color: #fff; border: 1px solid rgba(255,255,255,0.25); border-radius: 4px; padding: 3px 10px; font-size: 11.5px; cursor: pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                </button>
            </div>

            <div class="wei-toolbar">
                <div style="display: inline-flex; align-items: center; gap: 6px;">
                    <span class="wei-dim">Country:</span>
                    <select id="ecfc-country-sel" class="wei-select">
                        ${countries.map(c => `<option value="${c.code}" ${ecfcState.country === c.code ? 'selected' : ''}>${c.label}</option>`).join('')}
                    </select>
                </div>

                <div style="display: inline-flex; align-items: center; gap: 6px; margin-left: 8px;">
                    <span class="wei-dim">Contributor:</span>
                    <select id="ecfc-contrib-sel" class="wei-select">
                        <option value="imf" ${ecfcState.contributor === 'imf' ? 'selected' : ''}>IMF WEO (Official)</option>
                        ${ecfcState.country === 'US' ? `<option value="fomc" ${ecfcState.contributor === 'fomc' ? 'selected' : ''}>FOMC SEP (Federal Reserve)</option>` : ''}
                    </select>
                </div>

                <span style="margin-left: auto; font-size: 11px;">
                    <span style="color: #FFB300; font-weight: 700;">■ Actual</span>
                    <span style="color: #f8fafc; font-weight: 700; margin-left: 10px;">■ Forecast</span>
                </span>
            </div>

            <div style="overflow-x: auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Indicator</th>
                            ${years.map(y => `<th>${y}${Number(y) > cutoff ? 'E' : ''}</th>`).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml || `<tr><td colspan="6" style="text-align:center; padding:36px;" class="wei-dim">Brak danych.</td></tr>`}
                    </tbody>
                </table>
            </div>

            ${activeRow ? `
            <div style="padding: 12px 14px; border-top: 1px solid var(--border-color);">
                <div style="font-size: 12px; color: var(--text-secondary); margin-bottom: 6px;">
                    Wykres: <strong style="color: #FFB300;">${escapeWeiHtml(activeRow.label)}</strong> · ${escapeWeiHtml(d?.contributorLabel || '')}
                </div>
                <div style="height: 200px; position: relative;">
                    <canvas id="ecfc-row-chart"></canvas>
                </div>
            </div>` : ''}
        </div>
    `;

    if (activeRow) {
        const ctx = document.getElementById('ecfc-row-chart') as HTMLCanvasElement | null;
        if (ctx) {
            const vals = years.map(y => activeRow.values?.[y] ?? null);
            const colors = years.map(y => Number(y) > cutoff ? 'rgba(96, 165, 250, 0.85)' : 'rgba(255, 179, 0, 0.85)');
            ecfcChartInstance = new Chart(ctx, {
                type: 'bar',
                data: {
                    labels: years.map(y => Number(y) > cutoff ? `${y}E` : y),
                    datasets: [{
                        label: activeRow.label,
                        data: vals,
                        backgroundColor: colors,
                        borderRadius: 3,
                        barPercentage: 0.55
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { display: false }, ticks: { color: '#94a3b8' } },
                        y: { grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8' } }
                    }
                }
            });
        }
    }

    document.getElementById('ecfc-refresh-btn')?.addEventListener('click', () => loadAndRenderEcfcTab(true));
    document.getElementById('ecfc-country-sel')?.addEventListener('change', (e) => {
        ecfcState.country = (e.currentTarget as HTMLSelectElement).value;
        if (ecfcState.country !== 'US') ecfcState.contributor = 'imf';
        loadAndRenderEcfcTab(false);
    });
    document.getElementById('ecfc-contrib-sel')?.addEventListener('change', (e) => {
        ecfcState.contributor = (e.currentTarget as HTMLSelectElement).value as 'imf' | 'fomc';
        loadAndRenderEcfcTab(false);
    });
    container.querySelectorAll('.ecfc-metric-row').forEach(row => {
        row.addEventListener('click', (e) => {
            ecfcState.selectedRowId = (e.currentTarget as HTMLElement).dataset.rowId || null;
            renderEcfcTab();
        });
    });
}

// ==========================================
// --- MODUŁ WIRP (WORLD INTEREST RATE PROB) ---
// ==========================================

const wirpState = {
    loading: false,
    data: null as any,
    checkedMeetings: new Set<string>(),
    histMeeting: null as string | null
};
let wirpBarChartInstance: any = null;
let wirpHistChartInstance: any = null;

async function loadAndRenderWirpTab(forceRefresh = false) {
    if (!forceRefresh && wirpState.data) {
        renderWirpTab();
        return;
    }

    wirpState.loading = true;
    renderWirpTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getWirpData ? await api.getWirpData({ forceRefresh }) : null;
        wirpState.data = res;
        if (res?.meetings?.length > 0) {
            wirpState.checkedMeetings = new Set(res.meetings.slice(0, 2).map((m: any) => m.meetingDate));
            wirpState.histMeeting = res.meetings[0].meetingDate;
        }
    } catch (err) {
        console.error('Błąd ładowania WIRP:', err);
        wirpState.data = null;
    } finally {
        wirpState.loading = false;
        if (currentMainTab === 'wirp') renderWirpTab();
    }
}

function renderWirpTab() {
    const container = document.getElementById('wirp-container');
    if (!container) return;

    if (wirpBarChartInstance) { wirpBarChartInstance.destroy(); wirpBarChartInstance = null; }
    if (wirpHistChartInstance) { wirpHistChartInstance.destroy(); wirpHistChartInstance = null; }

    if (wirpState.loading) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding: 60px 20px; text-align: center; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right: 8px;"></i>
                Wyliczanie prawdopodobieństw stóp procentowych z 30-Day Fed Funds Futures (WIRP)...
            </div>`;
        return;
    }

    const d = wirpState.data;
    const meetings: any[] = d?.meetings || [];
    const rateCols: string[] = d?.rateColumns || [];

    if (!d || meetings.length === 0) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding: 48px 20px; text-align: center; color: var(--text-secondary);">
                Brak danych WIRP. Kliknij Odśwież.
            </div>`;
        return;
    }

    const activeHist = meetings.find(m => m.meetingDate === wirpState.histMeeting) || meetings[0];
    const barColors = ['#ef4444', '#38bdf8', '#22c55e', '#f59e0b', '#a855f7'];

    const tbodyHtml = meetings.map(m => {
        const isChecked = wirpState.checkedMeetings.has(m.meetingDate);
        const cells = rateCols.map(rc => {
            const p = m.probs?.[rc] ?? 0;
            return `<td style="color:${p > 0 ? '#FFB300' : 'var(--text-secondary)'}; font-weight:${p >= 50 ? '700' : '500'};">${p > 0 ? p.toFixed(1) + '%' : '--'}</td>`;
        }).join('');

        return `
            <tr class="wei-row wirp-meet-row" data-date="${m.meetingDate}">
                <td class="left" style="width: 28px;">
                    <input type="checkbox" class="wirp-chk" data-date="${m.meetingDate}" ${isChecked ? 'checked' : ''} />
                </td>
                <td class="left" style="color:#FFB300; font-weight:600;">${m.meetingDate}</td>
                <td style="color:var(--text-primary); font-weight:700;">${m.impliedRate.toFixed(2)}%</td>
                <td class="${m.hikesCuts25 >= 0 ? 'wei-pos' : 'wei-neg'}">${m.hikesCuts25 >= 0 ? '+' : ''}${m.hikesCuts25.toFixed(2)}</td>
                ${cells}
            </tr>`;
    }).join('');

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>WIRP · World Interest Rate Probability (${escapeWeiHtml(d.country)})</span>
                <button id="wirp-refresh-btn" style="background: rgba(0,0,0,0.28); color: #fff; border: 1px solid rgba(255,255,255,0.25); border-radius: 4px; padding: 3px 10px; font-size: 11.5px; cursor: pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right: 5px;"></i>Odśwież
                </button>
            </div>

            <div class="wei-toolbar" style="justify-content: space-between;">
                <div style="display:flex; gap:14px; flex-wrap:wrap;">
                    <span>Instrument: <strong style="color:#FFB300;">${escapeWeiHtml(d.instrument)}</strong></span>
                    <span>Current Target: <strong style="color:#3CD859;">${escapeWeiHtml(d.currentRange)}</strong> (EFFR ${d.currentEffective.toFixed(2)}%)</span>
                </div>
                <span class="wei-dim">Calculated: <strong style="color:#FFB300;">${escapeWeiHtml(d.calculatedDate)}</strong></span>
            </div>

            <!-- Górny panel: Wykres słupkowy zaznaczonych posiedzeń + Tabela prawdopodobieństw -->
            <div style="display: grid; grid-template-columns: minmax(280px, 0.95fr) minmax(360px, 1.35fr); gap: 12px; padding: 12px; border-bottom: 1px solid var(--border-color); align-items: stretch;">
                <div style="background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 5px; padding: 10px; display: flex; flex-direction: column;">
                    <div style="font-size: 12px; font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">Current Implied Probabilities (%)</div>
                    <div style="flex: 1; min-height: 220px; position: relative;">
                        <canvas id="wirp-bar-chart"></canvas>
                    </div>
                </div>

                <div style="overflow-x: auto; border: 1px solid var(--border-color); border-radius: 5px;">
                    <table class="wei-table">
                        <thead>
                            <tr>
                                <th class="left"></th>
                                <th class="left">Meeting</th>
                                <th>Impl. Rate</th>
                                <th>#Hikes/Cuts</th>
                                ${rateCols.map(rc => `<th>${rc}%</th>`).join('')}
                            </tr>
                        </thead>
                        <tbody>${tbodyHtml}</tbody>
                    </table>
                </div>
            </div>

            <!-- Dolny panel: Historical Analysis for Meeting -->
            <div style="padding: 12px;">
                <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 8px; flex-wrap: wrap;">
                    <strong style="font-size: 12.5px; color: var(--text-primary);">Historical Analysis for Meeting:</strong>
                    <select id="wirp-hist-sel" class="wei-select">
                        ${meetings.map(m => `<option value="${m.meetingDate}" ${activeHist.meetingDate === m.meetingDate ? 'selected' : ''}>${m.meetingDate} (${m.symbol})</option>`).join('')}
                    </select>
                </div>
                <div style="height: 200px; position: relative; background: rgba(0,0,0,0.2); border: 1px solid var(--border-color); border-radius: 5px; padding: 8px;">
                    <canvas id="wirp-hist-chart"></canvas>
                </div>
            </div>
        </div>
    `;

    // 1. Wykres słupkowy dla zaznaczonych posiedzeń
    const barCtx = document.getElementById('wirp-bar-chart') as HTMLCanvasElement | null;
    if (barCtx) {
        const selectedList = meetings.filter(m => wirpState.checkedMeetings.has(m.meetingDate));
        const datasets = selectedList.map((m, idx) => ({
            label: m.meetingDate,
            data: rateCols.map(rc => m.probs?.[rc] ?? 0),
            backgroundColor: barColors[idx % barColors.length],
            borderRadius: 2
        }));

        wirpBarChartInstance = new Chart(barCtx, {
            type: 'bar',
            data: { labels: rateCols.map(r => `${r}%`), datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 11 } } } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: '#94a3b8' } },
                    y: { min: 0, max: 100, grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8', callback: (v: any) => `${v}%` } }
                }
            }
        });
    }

    // 2. Wykres historyczny prawdopodobieństw dla wybranego posiedzenia
    const histCtx = document.getElementById('wirp-hist-chart') as HTMLCanvasElement | null;
    if (histCtx && activeHist?.history?.length > 0) {
        const labels = activeHist.history.map((h: any) => h.date);
        const topRates: string[] = activeHist.topRates || [];
        const lineColors = ['#eab308', '#ef4444', '#38bdf8'];

        wirpHistChartInstance = new Chart(histCtx, {
            type: 'line',
            data: {
                labels,
                datasets: topRates.map((rateKey, idx) => ({
                    label: `Target ${rateKey}%`,
                    data: activeHist.history.map((h: any) => h.probs?.[rateKey] ?? 0),
                    borderColor: lineColors[idx % lineColors.length],
                    borderWidth: 1.8,
                    pointRadius: 0,
                    tension: 0.1
                }))
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 11 } } } },
                scales: {
                    x: { grid: { display: false }, ticks: { maxTicksLimit: 10, color: '#94a3b8', font: { size: 10 } } },
                    y: { min: 0, max: 100, position: 'right', grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8', callback: (v: any) => `${v}%` } }
                }
            }
        });
    }

    document.getElementById('wirp-refresh-btn')?.addEventListener('click', () => loadAndRenderWirpTab(true));

    container.querySelectorAll('.wirp-chk').forEach(chk => {
        chk.addEventListener('change', (e) => {
            const el = e.currentTarget as HTMLInputElement;
            const dt = el.dataset.date!;
            if (el.checked) wirpState.checkedMeetings.add(dt);
            else wirpState.checkedMeetings.delete(dt);
            renderWirpTab();
        });
    });

    document.getElementById('wirp-hist-sel')?.addEventListener('change', (e) => {
        wirpState.histMeeting = (e.currentTarget as HTMLSelectElement).value;
        renderWirpTab();
    });
}



// ==========================================
// --- MODUŁ IFMO (INFLATION MONITOR) ---
// ==========================================

const ifmoState = {
    loading: false,
    data: null as any,
    checked: new Set<string>(['US', 'EA', 'PL'])
};
let ifmoChartInstance: any = null;

async function loadAndRenderIfmoTab(forceRefresh = false) {
    if (!forceRefresh && ifmoState.data) { renderIfmoTab(); return; }
    ifmoState.loading = true;
    renderIfmoTab();
    try {
        const api = (window as any).electronAPI;
        ifmoState.data = api?.getIfmoData ? await api.getIfmoData({ forceRefresh }) : null;
    } catch (err) {
        console.error('Błąd IFMO:', err);
    } finally {
        ifmoState.loading = false;
        if (currentMainTab === 'ifmo') renderIfmoTab();
    }
}

function renderIfmoTab() {
    const container = document.getElementById('ifmo-container');
    if (!container) return;
    if (ifmoChartInstance) { ifmoChartInstance.destroy(); ifmoChartInstance = null; }

    if (ifmoState.loading) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:60px 20px; text-align:center;" class="wei-dim"><i class="fa-solid fa-circle-notch fa-spin" style="margin-right:8px;"></i>Ładowanie Inflation Monitor (IFMO)...</div>`;
        return;
    }

    const d = ifmoState.data;
    const rows: any[] = d?.rows || [];
    const news: any[] = d?.news || [];
    const palette = ['#38bdf8', '#f87171', '#facc15', '#4ade80', '#c084fc', '#fb923c', '#2dd4bf', '#f472b6'];

    const fmtNum = (v: number | null) => v != null ? v.toFixed(2) : '—';
    const fmtDiff = (diff: number | null, inRange: boolean) => {
        if (diff == null) return '<span class="wei-dim">—</span>';
        if (inRange) return '<span style="color:#4ade80; font-weight:600;">In Range</span>';
        return `<span class="${diff > 0 ? 'wei-neg' : 'wei-pos'}">${diff > 0 ? '+' : ''}${diff.toFixed(1)}</span>`;
    };

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>IFMO · Inflation Monitor (G-10 + Poland)</span>
                <button id="ifmo-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right:5px;"></i>Odśwież
                </button>
            </div>

            <div style="overflow-x:auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Country</th>
                            <th>Headline CPI (%)</th>
                            <th>Target (%)</th>
                            <th>Actual vs Tgt</th>
                            <th>IMF Forecast (%)</th>
                            <th>Fcst vs Tgt</th>
                            <th>Policy Nominal</th>
                            <th>Real Rate (%)</th>
                            <th>Output Gap (%)</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map(r => `
                            <tr class="wei-row">
                                <td class="left wei-idx-name">${escapeWeiHtml(r.name)}</td>
                                <td style="font-weight:700; color:#FFB300;">${fmtNum(r.headline)}</td>
                                <td>${escapeWeiHtml(r.targetLabel)}</td>
                                <td>${fmtDiff(r.diffTarget, r.inRangeActual)}</td>
                                <td style="color:#f8fafc; font-weight:600;">${fmtNum(r.forecast)}</td>
                                <td>${fmtDiff(r.diffFcst, r.inRangeFcst)}</td>
                                <td style="color:#FFB300;">${fmtNum(r.nominalRate)}</td>
                                <td class="${r.realRate == null ? 'wei-dim' : r.realRate >= 0 ? 'wei-pos' : 'wei-neg'}">${fmtNum(r.realRate)}</td>
                                <td class="${r.outputGap == null ? 'wei-dim' : r.outputGap >= 0 ? 'wei-pos' : 'wei-neg'}">${fmtNum(r.outputGap)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>

            <!-- Dolny panel: Checkboxy krajów + Wykres CPI YoY -->
            <div style="display:grid; grid-template-columns: 180px minmax(0,1fr); gap:12px; padding:12px; border-top:1px solid var(--border-color);">
                <div style="display:flex; flex-direction:column; gap:5px; font-size:12px;">
                    <strong style="margin-bottom:4px; color:#60a5fa;">CPI YoY Chart (%)</strong>
                    ${rows.map((r, i) => `
                        <label style="display:flex; align-items:center; gap:7px; cursor:pointer;">
                            <input type="checkbox" class="ifmo-chk" data-code="${r.code}" ${ifmoState.checked.has(r.code) ? 'checked' : ''} />
                            <span style="width:9px; height:9px; border-radius:2px; background:${palette[i % palette.length]}; display:inline-block;"></span>
                            <span class="wei-idx-name">${escapeWeiHtml(r.name)}</span>
                        </label>
                    `).join('')}
                </div>
                <div style="height:230px; position:relative; background:rgba(0,0,0,0.22); border:1px solid var(--border-color); border-radius:5px; padding:8px;">
                    <canvas id="ifmo-cpi-chart"></canvas>
                </div>
            </div>

            ${news.length > 0 ? `
            <div style="border-top:1px solid var(--border-color); padding:8px 12px;">
                <div style="font-size:11.5px; font-weight:700; color:#60a5fa; margin-bottom:5px;">Inflation News</div>
                ${news.map((n, i) => `
                    <div style="font-size:12px; padding:3px 0; display:flex; gap:8px;">
                        <span class="wei-dim">${i + 1})</span>
                        <span style="color:#94a3b8; width:42px;">${escapeWeiHtml(n.time)}</span>
                        <a href="${escapeWeiHtml(n.link)}" target="_blank" style="color:#FFB300; text-decoration:none;">${escapeWeiHtml(n.title)}</a>
                    </div>
                `).join('')}
            </div>` : ''}
        </div>
    `;

    // Rysowanie wykresu CPI dla zaznaczonych krajów
    const ctx = document.getElementById('ifmo-cpi-chart') as HTMLCanvasElement | null;
    if (ctx && rows.length > 0) {
        const selected = rows.filter(r => ifmoState.checked.has(r.code) && r.history?.length > 0);
        const dateSet = new Set<string>();
        selected.forEach(r => r.history.forEach((p: any) => dateSet.add(p.date.slice(0, 7))));
        const labels = Array.from(dateSet).sort();

        const datasets = selected.map((r) => {
            const idx = rows.findIndex(x => x.code === r.code);
            const map = new Map<string, number>();
            r.history.forEach((p: any) => map.set(p.date.slice(0, 7), p.value));
            return {
                label: r.name,
                data: labels.map(ym => map.get(ym) ?? null),
                borderColor: palette[idx % palette.length],
                borderWidth: 1.8,
                pointRadius: 0,
                spanGaps: true,
                tension: 0.15
            };
        });

        ifmoChartInstance = new Chart(ctx, {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 11 } } } },
                scales: {
                    x: { grid: { display: false }, ticks: { maxTicksLimit: 10, color: '#94a3b8', font: { size: 10 } } },
                    y: { position: 'right', grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8', callback: (v: any) => `${v}%` } }
                }
            }
        });
    }

    document.getElementById('ifmo-refresh-btn')?.addEventListener('click', () => loadAndRenderIfmoTab(true));
    container.querySelectorAll('.ifmo-chk').forEach(chk => {
        chk.addEventListener('change', (e) => {
            const el = e.currentTarget as HTMLInputElement;
            const code = el.dataset.code!;
            if (el.checked) ifmoState.checked.add(code);
            else ifmoState.checked.delete(code);
            renderIfmoTab();
        });
    });
}

// ==========================================
// --- MODUŁ CRIS (CRISIS MONITOR) ---
// ==========================================

const crisState = {
    loading: false,
    data: null as any,
    checked: new Set<string>(['IT', 'ES', 'GR', 'PL', 'DE'])
};
let crisChartInstance: any = null;

async function loadAndRenderCrisTab(forceRefresh = false) {
    if (!forceRefresh && crisState.data) { renderCrisTab(); return; }
    crisState.loading = true;
    renderCrisTab();
    try {
        const api = (window as any).electronAPI;
        crisState.data = api?.getCrisData ? await api.getCrisData({ forceRefresh }) : null;
    } catch (err) {
        console.error('Błąd CRIS:', err);
    } finally {
        crisState.loading = false;
        if (currentMainTab === 'cris') renderCrisTab();
    }
}

function renderCrisTab() {
    const container = document.getElementById('cris-container');
    if (!container) return;
    if (crisChartInstance) { crisChartInstance.destroy(); crisChartInstance = null; }

    if (crisState.loading) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:60px 20px; text-align:center;" class="wei-dim"><i class="fa-solid fa-circle-notch fa-spin" style="margin-right:8px;"></i>Ładowanie Crisis Monitor (CRIS)...</div>`;
        return;
    }

    const d = crisState.data;
    const rows: any[] = d?.rows || [];
    const news: any[] = d?.news || [];
    const palette = ['#38bdf8', '#facc15', '#c084fc', '#f87171', '#4ade80', '#fb923c', '#2dd4bf', '#f472b6', '#a3e635', '#e879f9'];

    const fmt = (v: number | null) => v != null ? v.toFixed(2) : '—';

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>CRIS · Sovereign &amp; Market Crisis Monitor</span>
                <button id="cris-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right:5px;"></i>Odśwież
                </button>
            </div>

            <div style="overflow-x:auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Country</th>
                            <th>Equity Last</th>
                            <th>Equity %Chg</th>
                            <th>10Y Yield (%)</th>
                            <th>Chg (bps)</th>
                            <th>Spread vs Bund</th>
                            <th>GDP %YoY</th>
                            <th>Debt %GDP</th>
                            <th>Budget %GDP</th>
                            <th>CPI %YoY</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${rows.map(r => `
                            <tr class="wei-row">
                                <td class="left wei-idx-name">${escapeWeiHtml(r.name)}</td>
                                <td>${r.idxLast != null ? r.idxLast.toFixed(2) : '—'}</td>
                                <td class="${r.idxChgPct == null ? 'wei-dim' : r.idxChgPct >= 0 ? 'wei-pos' : 'wei-neg'}">${r.idxChgPct != null ? `${r.idxChgPct >= 0 ? '+' : ''}${r.idxChgPct.toFixed(2)}%` : '—'}</td>
                                <td style="color:#FFB300; font-weight:700;">${fmt(r.yield10y)}</td>
                                <td class="${r.yieldChgBps == null ? 'wei-dim' : r.yieldChgBps > 0 ? 'wei-neg' : 'wei-pos'}">${r.yieldChgBps != null ? `${r.yieldChgBps > 0 ? '+' : ''}${r.yieldChgBps}` : '—'}</td>
                                <td style="color:${(r.spreadBundBps ?? 0) >= 150 ? '#FF5252' : '#FFB300'}; font-weight:600;">${r.spreadBundBps != null ? `${r.spreadBundBps > 0 ? '+' : ''}${r.spreadBundBps} bps` : '—'}</td>
                                <td class="${(r.gdp ?? 0) < 0 ? 'wei-neg' : 'wei-idx-name'}">${fmt(r.gdp)}</td>
                                <td style="color:${(r.debtGdp ?? 0) >= 100 ? '#FF5252' : '#FFB300'};">${fmt(r.debtGdp)}</td>
                                <td class="${(r.budgetGdp ?? 0) <= -3 ? 'wei-neg' : 'wei-idx-name'}">${fmt(r.budgetGdp)}</td>
                                <td class="wei-idx-name">${fmt(r.cpi)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>

            <!-- Wykres 10Y Bond Yields (5Y) -->
            <div style="display:grid; grid-template-columns: 185px minmax(0,1fr); gap:12px; padding:12px; border-top:1px solid var(--border-color);">
                <div style="display:flex; flex-direction:column; gap:4px; font-size:12px;">
                    <strong style="margin-bottom:4px; color:#60a5fa;">10Y Yields History (%)</strong>
                    ${rows.map((r, i) => `
                        <label style="display:flex; align-items:center; justify-content:space-between; cursor:pointer;">
                            <span style="display:inline-flex; align-items:center; gap:6px;">
                                <input type="checkbox" class="cris-chk" data-code="${r.code}" ${crisState.checked.has(r.code) ? 'checked' : ''} />
                                <span style="width:8px; height:8px; border-radius:2px; background:${palette[i % palette.length]}; display:inline-block;"></span>
                                <span class="wei-idx-name">${escapeWeiHtml(r.name)}</span>
                            </span>
                            <span class="wei-dim" style="font-size:11px;">${r.yield10y != null ? r.yield10y.toFixed(2) + '%' : ''}</span>
                        </label>
                    `).join('')}
                </div>
                <div style="height:230px; position:relative; background:rgba(0,0,0,0.22); border:1px solid var(--border-color); border-radius:5px; padding:8px;">
                    <canvas id="cris-bonds-chart"></canvas>
                </div>
            </div>

            ${news.length > 0 ? `
            <div style="border-top:1px solid var(--border-color); padding:8px 12px;">
                <div style="font-size:11.5px; font-weight:700; color:#60a5fa; margin-bottom:5px;">Top News and Commentary</div>
                ${news.map((n, i) => `
                    <div style="font-size:12px; padding:3px 0; display:flex; gap:8px;">
                        <span class="wei-dim">${i + 1})</span>
                        <span style="color:#94a3b8; width:42px;">${escapeWeiHtml(n.time)}</span>
                        <a href="${escapeWeiHtml(n.link)}" target="_blank" style="color:#FFB300; text-decoration:none;">${escapeWeiHtml(n.title)}</a>
                    </div>
                `).join('')}
            </div>` : ''}
        </div>
    `;

    const ctx = document.getElementById('cris-bonds-chart') as HTMLCanvasElement | null;
    if (ctx && rows.length > 0) {
        const selected = rows.filter(r => crisState.checked.has(r.code) && r.bondHistory?.length > 0);
        const dateSet = new Set<string>();
        selected.forEach(r => r.bondHistory.forEach((p: any) => dateSet.add(p.date.slice(0, 7))));
        const labels = Array.from(dateSet).sort();

        const datasets = selected.map((r) => {
            const idx = rows.findIndex(x => x.code === r.code);
            const map = new Map<string, number>();
            r.bondHistory.forEach((p: any) => map.set(p.date.slice(0, 7), p.value));
            return {
                label: `${r.name} 10Y`,
                data: labels.map(ym => map.get(ym) ?? null),
                borderColor: palette[idx % palette.length],
                borderWidth: 1.8,
                pointRadius: 0,
                spanGaps: true,
                tension: 0.15
            };
        });

        crisChartInstance = new Chart(ctx, {
            type: 'line',
            data: { labels, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 11 } } } },
                scales: {
                    x: { grid: { display: false }, ticks: { maxTicksLimit: 10, color: '#94a3b8', font: { size: 10 } } },
                    y: { position: 'right', grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8', callback: (v: any) => `${v}%` } }
                }
            }
        });
    }

    document.getElementById('cris-refresh-btn')?.addEventListener('click', () => loadAndRenderCrisTab(true));
    container.querySelectorAll('.cris-chk').forEach(chk => {
        chk.addEventListener('change', (e) => {
            const el = e.currentTarget as HTMLInputElement;
            const code = el.dataset.code!;
            if (el.checked) crisState.checked.add(code);
            else crisState.checked.delete(code);
            renderCrisTab();
        });
    });
}

// ==========================================
// --- MODUŁ ECSU (ECONOMIC SURPRISE MONITOR) ---
// ==========================================

const ecsuState = {
    country: 'US',
    loading: false,
    data: null as any
};
let ecsuHistChartInstance: any = null;
let ecsuSecChartInstance: any = null;

async function loadAndRenderEcsuTab(forceRefresh = false) {
    if (!forceRefresh && ecsuState.data?.country === ecsuState.country) { renderEcsuTab(); return; }
    ecsuState.loading = true;
    renderEcsuTab();
    try {
        const api = (window as any).electronAPI;
        ecsuState.data = api?.getEcsuData ? await api.getEcsuData({ country: ecsuState.country, forceRefresh }) : null;
    } catch (err) {
        console.error('Błąd ECSU:', err);
    } finally {
        ecsuState.loading = false;
        if (currentMainTab === 'ecsu') renderEcsuTab();
    }
}

function renderEcsuTab() {
    const container = document.getElementById('ecsu-container');
    if (!container) return;
    if (ecsuHistChartInstance) { ecsuHistChartInstance.destroy(); ecsuHistChartInstance = null; }
    if (ecsuSecChartInstance) { ecsuSecChartInstance.destroy(); ecsuSecChartInstance = null; }

    if (ecsuState.loading) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:60px 20px; text-align:center;" class="wei-dim"><i class="fa-solid fa-circle-notch fa-spin" style="margin-right:8px;"></i>Wyliczanie Economic Surprise Index (ECSU)...</div>`;
        return;
    }

    const d = ecsuState.data;
    const sectors: any[] = d?.sectors || [];
    const history: any[] = d?.history || [];

    let idxNum = 11;
    const leftRowsHtml = sectors.map(sec => {
        const secCls = sec.avgSurprise >= 0 ? 'wei-pos' : 'wei-neg';
        const header = `
            <tr class="wei-region-row">
                <td colspan="3" class="left" style="color:#60a5fa;">${idxNum++}) ${escapeWeiHtml(sec.name)}</td>
                <td class="${secCls}">${sec.avgSurprise >= 0 ? '+' : ''}${sec.avgSurprise.toFixed(2)}</td>
            </tr>`;
        const items = (sec.items || []).map((it: any) => `
            <tr class="wei-row">
                <td class="left" style="color:#FFB300; max-width:210px; overflow:hidden; text-overflow:ellipsis;" title="${escapeWeiHtml(it.title)}">${escapeWeiHtml(it.title)}</td>
                <td class="wei-dim" style="font-size:11px;">${it.date.slice(5)}</td>
                <td style="color:#e2e8f0;">${it.actual}${escapeWeiHtml(it.scale || it.unit)}</td>
                <td class="${it.surprise >= 0 ? 'wei-pos' : 'wei-neg'}">${it.surprise >= 0 ? '+' : ''}${it.surprise.toFixed(2)}</td>
            </tr>
        `).join('');
        return header + items;
    }).join('');

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>ECSU · Economic Surprise Monitor (${escapeWeiHtml(ecsuState.country)})</span>
                <button id="ecsu-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right:5px;"></i>Odśwież
                </button>
            </div>

            <div class="wei-toolbar" style="justify-content:space-between;">
                <div style="display:flex; align-items:center; gap:8px;">
                    <span class="wei-dim">Region:</span>
                    <select id="ecsu-country-sel" class="wei-select">
                        <option value="US" ${ecsuState.country === 'US' ? 'selected' : ''}>United States (US)</option>
                        <option value="EU" ${ecsuState.country === 'EU' ? 'selected' : ''}>Euro Area (EU)</option>
                        <option value="GB" ${ecsuState.country === 'GB' ? 'selected' : ''}>United Kingdom (UK)</option>
                        <option value="PL" ${ecsuState.country === 'PL' ? 'selected' : ''}>Poland (PL)</option>
                    </select>
                </div>
                <span>ECO Surprise Index: <strong class="${(d?.overallIndex ?? 0) >= 0 ? 'wei-pos' : 'wei-neg'}">${d?.overallIndex != null ? `${d.overallIndex >= 0 ? '+' : ''}${d.overallIndex.toFixed(2)}` : '—'}</strong></span>
            </div>

            <div style="display:grid; grid-template-columns: minmax(340px, 1.05fr) minmax(360px, 1.25fr); gap:12px; padding:12px; align-items:start;">
                <!-- Lewa strona: Surprise Releases -->
                <div style="border:1px solid var(--border-color); border-radius:5px; overflow:hidden; max-height:68vh; overflow-y:auto;">
                    <table class="wei-table">
                        <thead style="position:sticky; top:0; z-index:2;">
                            <tr>
                                <th class="left">Surprise Releases</th>
                                <th>Date</th>
                                <th>Actual</th>
                                <th>Surprise</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${leftRowsHtml || `<tr><td colspan="4" style="text-align:center; padding:36px;" class="wei-dim">Brak opublikowanych odczytów z prognozą w ostatnich 60 dniach.</td></tr>`}
                        </tbody>
                    </table>
                </div>

                <!-- Prawa strona: Surprise History + Surprise Snapshot -->
                <div style="display:flex; flex-direction:column; gap:12px;">
                    <div style="background:rgba(0,0,0,0.22); border:1px solid var(--border-color); border-radius:5px; padding:10px;">
                        <div style="font-size:12px; font-weight:700; color:#e2e8f0; margin-bottom:6px;">Surprise History (vs S&amp;P 500)</div>
                        <div style="height:230px; position:relative;"><canvas id="ecsu-hist-chart"></canvas></div>
                    </div>

                    <div style="background:rgba(0,0,0,0.22); border:1px solid var(--border-color); border-radius:5px; padding:10px;">
                        <div style="font-size:12px; font-weight:700; color:#e2e8f0; margin-bottom:6px;">Surprise Snapshot by Sector</div>
                        <div style="height:200px; position:relative;"><canvas id="ecsu-sec-chart"></canvas></div>
                    </div>
                </div>
            </div>
        </div>
    `;

    // 1. Surprise History vs S&P 500
    const hCtx = document.getElementById('ecsu-hist-chart') as HTMLCanvasElement | null;
    if (hCtx && history.length > 0) {
        const labels = history.map((h: any) => h.date);
        const benchMap = new Map<string, number>();
        (d?.benchmark || []).forEach((b: any) => benchMap.set(b.date, b.close));

        ecsuHistChartInstance = new Chart(hCtx, {
            type: 'line',
            data: {
                labels,
                datasets: [
                    {
                        label: `ECO ${ecsuState.country} Surprise`,
                        data: history.map((h: any) => h.index),
                        borderColor: '#e2e8f0',
                        borderWidth: 1.8,
                        pointRadius: 0,
                        yAxisID: 'y',
                        fill: { target: 'origin', above: 'rgba(34,197,94,0.35)', below: 'rgba(239,68,68,0.35)' }
                    },
                    {
                        label: 'S&P 500',
                        data: labels.map(dt => benchMap.get(dt) ?? null),
                        borderColor: '#f59e0b',
                        borderWidth: 1.5,
                        pointRadius: 0,
                        spanGaps: true,
                        yAxisID: 'yBench'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 11 } } } },
                scales: {
                    x: { grid: { display: false }, ticks: { maxTicksLimit: 8, color: '#94a3b8', font: { size: 10 } } },
                    y: { position: 'right', grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8' } },
                    yBench: { position: 'left', grid: { display: false }, ticks: { color: '#f59e0b', font: { size: 10 } } }
                }
            }
        });
    }

    // 2. Surprise Snapshot per sektor
    const sCtx = document.getElementById('ecsu-sec-chart') as HTMLCanvasElement | null;
    if (sCtx && sectors.length > 0) {
        ecsuSecChartInstance = new Chart(sCtx, {
            type: 'bar',
            data: {
                labels: sectors.map(s => s.name),
                datasets: [{
                    label: 'Avg Surprise',
                    data: sectors.map(s => s.avgSurprise),
                    backgroundColor: sectors.map(s => s.avgSurprise >= 0 ? '#22c55e' : '#ef4444'),
                    borderRadius: 3
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    x: { grid: { display: false }, ticks: { color: '#cbd5e1', font: { size: 10 } } },
                    y: { position: 'right', grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8' } }
                }
            }
        });
    }

    document.getElementById('ecsu-refresh-btn')?.addEventListener('click', () => loadAndRenderEcsuTab(true));
    document.getElementById('ecsu-country-sel')?.addEventListener('change', (e) => {
        ecsuState.country = (e.currentTarget as HTMLSelectElement).value;
        loadAndRenderEcsuTab(false);
    });
}

function loadAndRenderFxcaTab() {
    return
}

const PDF_BROKER_TYPES = [
    'Akcje',
    'Obligacje skarbowe krajowe',
    'Obligacje korporacyjne i zagraniczne',
    'Konta oszczędnościowe',
    'Kryptowaluty',
    'Metale szlachetne',
    'Inne'
];

function getPortfolioBrokersFromStorage(): { name: string; type: string }[] {
    try {
        const raw = JSON.parse(localStorage.getItem('userBrokers') || '[]');
        if (Array.isArray(raw) && raw.length > 0) {
            return typeof raw[0] === 'string'
                ? raw.map((b: string) => ({ name: b, type: 'Inne' }))
                : raw;
        }
    } catch {}
    const defaults = [
        { name: 'Akcje XTB', type: 'Akcje' },
        { name: 'Konto Oszczędnościowe', type: 'Konta oszczędnościowe' }
    ];
    localStorage.setItem('userBrokers', JSON.stringify(defaults));
    return defaults;
}

function loadAndRenderPdfTab() {
    const container = document.getElementById('pdf-container');
    if (!container) return;

    const currentTheme = getSavedAppTheme();
    const sp500Enabled = localStorage.getItem('sp500Enabled') !== 'false';
    const fmpEnabled = localStorage.getItem('fmpEnabled') === 'true';
    const fmpApiKey = localStorage.getItem('fmpApiKey') || '';
    const portfolioThreshold = localStorage.getItem('userPortfolioThreshold') || '20';
    const brokers = getPortfolioBrokersFromStorage();

    const brokersHtml = brokers.length === 0
        ? `<div style="padding: 12px; text-align: center; font-size: 12px; color: var(--text-secondary);">Brak dodanych kont.</div>`
        : brokers.map((b, idx) => `
            <div class="pdf-broker-item">
                <span><strong>${escapeWeiHtml(b.name)}</strong> <small style="color: var(--text-secondary);">(${escapeWeiHtml(b.type)})</small></span>
                <button class="pdf-del-broker" data-idx="${idx}" title="Usuń konto"
                    style="background: var(--red); color: #fff; border: none; border-radius: 6px; padding: 5px 10px; cursor: pointer; font-size: 12px;">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
        `).join('');

    container.innerHTML = `
        <div class="pdf-wrap">
            <div>
                <h2 style="margin: 0; font-size: 20px; color: var(--text-primary);">Settings &amp; Defaults (PDF)</h2>
                <div style="font-size: 12.5px; color: var(--text-secondary); margin-top: 3px;">
                    Globalne ustawienia motywu dla całej aplikacji (w tym wykresów TA i Portfolio) oraz konfiguracja modułu Portfolio
                </div>
            </div>

            <!-- 1. WYGLĄD GLOBALNY -->
            <div class="pdf-card">
                <h3>Wygląd aplikacji</h3>
                <div class="pdf-row">
                    <div class="pdf-row-label">
                        <strong>Motyw aplikacji</strong>
                        <small>Zmienia motyw w głównym oknie oraz w modułach Technical Analysis i Portfolio.</small>
                    </div>
                    <select id="pdf-setting-theme" class="pdf-select">
                        <option value="system" ${currentTheme === 'system' ? 'selected' : ''}>Systemowy (Domyślny)</option>
                        <option value="dark" ${currentTheme === 'dark' ? 'selected' : ''}>Ciemny</option>
                        <option value="light" ${currentTheme === 'light' ? 'selected' : ''}>Jasny</option>
                    </select>
                </div>
            </div>

            <!-- 2. PORTFOLIO: WYKRESY I WATCHLISTA -->
            <div class="pdf-card">
                <h3>Portfolio – Wykresy i Lista Obserwowanych</h3>

                <div class="pdf-row">
                    <div class="pdf-row-label">
                        <strong>Stopa zwrotu S&amp;P 500</strong>
                        <small>Wyświetla porównanie do S&amp;P 500 na wykresie rocznej stopy zwrotu TWR.</small>
                    </div>
                    <label class="pdf-switch">
                        <input type="checkbox" id="pdf-sp500-toggle" ${sp500Enabled ? 'checked' : ''}>
                        <span class="pdf-slider"></span>
                    </label>
                </div>

                <div class="pdf-row">
                    <div class="pdf-row-label">
                        <strong>Zaawansowane wyceny (FMP API)</strong>
                        <small>Pobiera wycenę DCF i Target Price w Liście Obserwowanych Portfolio.</small>
                    </div>
                    <label class="pdf-switch">
                        <input type="checkbox" id="pdf-fmp-toggle" ${fmpEnabled ? 'checked' : ''}>
                        <span class="pdf-slider"></span>
                    </label>
                </div>

                <div id="pdf-fmp-key-wrap" class="pdf-row" style="display: ${fmpEnabled ? 'flex' : 'none'};">
                    <div class="pdf-row-label">
                        <strong>Klucz API FMP</strong>
                        <small>Darmowy klucz z financialmodelingprep.com</small>
                    </div>
                    <input type="password" id="pdf-fmp-key" class="pdf-input" style="min-width: 280px;"
                        value="${escapeWeiHtml(fmpApiKey)}" placeholder="Wklej klucz API FMP">
                </div>
            </div>

            <!-- 3. PORTFOLIO: STYL INWESTOWANIA I KONTA -->
            <div class="pdf-card">
                <h3>Portfolio – Profil ryzyka i Konta Maklerskie</h3>

                <div class="pdf-row">
                    <div class="pdf-row-label">
                        <strong>Styl inwestowania</strong>
                        <small>Próg udziału akcji, po którego przekroczeniu wyświetla się ostrzeżenie w Portfolio.</small>
                    </div>
                    <select id="pdf-portfolio-type" class="pdf-select">
                        <option value="20" ${portfolioThreshold === '20' ? 'selected' : ''}>Konserwatywny: 80/20 (max 20% akcji)</option>
                        <option value="40" ${portfolioThreshold === '40' ? 'selected' : ''}>Umiarkowany: 60/40 (max 40% akcji)</option>
                        <option value="50" ${portfolioThreshold === '50' ? 'selected' : ''}>Zrównoważony: 50/50 (max 50% akcji)</option>
                        <option value="70" ${portfolioThreshold === '70' ? 'selected' : ''}>Agresywny: 30/70 (max 70% akcji)</option>
                        <option value="90" ${portfolioThreshold === '90' ? 'selected' : ''}>Spekulacyjny: 10/90 (max 90% akcji)</option>
                    </select>
                </div>

                <div style="padding: 10px 12px; background: rgba(255, 152, 0, 0.1); border: 1px solid #ff9800; border-radius: 6px; color: #ff9800; font-size: 12.5px;">
                    <i class="fa-solid fa-circle-info"></i> Jeśli dotyczy: pamiętaj, aby w nazwie konta uwzględnić typ – <i>IKE</i>, <i>IKZE</i>, <i>OKI</i> lub <i>OIPE</i>.
                </div>

                <!-- Dodawanie nowego brokera -->
                <div style="display: flex; gap: 8px; flex-wrap: wrap;">
                    <input type="text" id="pdf-new-broker-name" class="pdf-input" style="flex: 1; min-width: 190px;"
                        placeholder="Nazwa konta (np. XTB, mBank IKE)">
                    <select id="pdf-new-broker-type" class="pdf-select">
                        ${PDF_BROKER_TYPES.map(t => `<option value="${t}">${t}</option>`).join('')}
                    </select>
                    <button id="pdf-add-broker-btn" class="toggle-btn active" style="padding: 7px 14px; font-weight: 600;">
                        <i class="fa-solid fa-plus" style="margin-right: 5px;"></i>Dodaj konto
                    </button>
                </div>

                <!-- Lista zapisanych kont -->
                <div style="border: 1px solid var(--border-color); border-radius: 6px; background: var(--bg-color);">
                    ${brokersHtml}
                </div>
            </div>

            <small style="color: var(--text-secondary); line-height: 1.5;">
                Dane zawarte w niniejszej aplikacji nie stanowią porady podatkowej, prawnej, inwestycyjnej, ani finansowej.
                Jesteś odpowiedzialny za swoje inwestycje oraz za dane wprowadzone do PIT.<br>
                v1.0.0. 2026. Autor aplikacji: Paweł Lisik.
            </small>
        </div>
    `;

    // --- LISTENERY ---
    document.getElementById('pdf-setting-theme')?.addEventListener('change', (e) => {
        const nextTheme = (e.currentTarget as HTMLSelectElement).value as AppThemeMode;
        applyGlobalTheme(nextTheme, true);
    });

    document.getElementById('pdf-sp500-toggle')?.addEventListener('change', (e) => {
        const checked = (e.currentTarget as HTMLInputElement).checked;
        localStorage.setItem('sp500Enabled', String(checked));
        notifyPortfolioSettingsUpdated();
    });

    document.getElementById('pdf-fmp-toggle')?.addEventListener('change', (e) => {
        const checked = (e.currentTarget as HTMLInputElement).checked;
        localStorage.setItem('fmpEnabled', String(checked));
        const keyWrap = document.getElementById('pdf-fmp-key-wrap');
        if (keyWrap) keyWrap.style.display = checked ? 'flex' : 'none';
        notifyPortfolioSettingsUpdated();
    });

    const fmpKeyInput = document.getElementById('pdf-fmp-key') as HTMLInputElement | null;
    fmpKeyInput?.addEventListener('change', () => {
        localStorage.setItem('fmpApiKey', fmpKeyInput.value.trim());
        notifyPortfolioSettingsUpdated();
    });

    document.getElementById('pdf-portfolio-type')?.addEventListener('change', (e) => {
        const val = (e.currentTarget as HTMLSelectElement).value;
        localStorage.setItem('userPortfolioThreshold', val);
        notifyPortfolioSettingsUpdated();
    });

    document.getElementById('pdf-add-broker-btn')?.addEventListener('click', () => {
        const nameInp = document.getElementById('pdf-new-broker-name') as HTMLInputElement | null;
        const typeSel = document.getElementById('pdf-new-broker-type') as HTMLSelectElement | null;
        const name = nameInp?.value.trim() || '';
        const type = typeSel?.value || 'Inne';
        if (!name) return;

        const list = getPortfolioBrokersFromStorage();
        if (list.some(b => b.name.toLowerCase() === name.toLowerCase())) {
            alert('Konto o takiej nazwie już istnieje.');
            return;
        }
        list.push({ name, type });
        localStorage.setItem('userBrokers', JSON.stringify(list));
        notifyPortfolioSettingsUpdated();
        loadAndRenderPdfTab();
    });

    container.querySelectorAll('.pdf-del-broker').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const idx = Number((e.currentTarget as HTMLElement).dataset.idx);
            if (!confirm('Czy na pewno chcesz trwale usunąć tego brokera/konto?')) return;
            const list = getPortfolioBrokersFromStorage();
            list.splice(idx, 1);
            localStorage.setItem('userBrokers', JSON.stringify(list));
            notifyPortfolioSettingsUpdated();
            loadAndRenderPdfTab();
        });
    });
}

function updateActiveFunctionHeader() {
    const codeEl = document.getElementById('active-fn-code');
    const labelEl = document.getElementById('active-fn-label');
    const badgeEl = document.getElementById('active-function-badge');

    const code = getCurrentActiveActionCode();
    const action = code ? BBG_ACTIONS[code] : null;

    if (action) {
        if (codeEl) codeEl.textContent = action.code;
        if (labelEl) labelEl.textContent = action.label;
        if (badgeEl) badgeEl.style.display = 'inline-flex';
        document.title = `${action.code} · ${action.label}`;
    } else {
        if (badgeEl) badgeEl.style.display = 'none';
        document.title = 'Fundamentals';
    }
}


// ==========================================
// --- WSPÓLNE HELPERY WIZUALNE (RV / EQRV) ---
// ==========================================

function buildRangeDotBarSvg(
    low: number | null,
    high: number | null,
    current: number | null,
    histAvgOrMedian: number | null,
    width = 130,
    height = 18
): string {
    if (low == null || high == null || high <= low) {
        return `<span class="wei-dim">—</span>`;
    }
    const pad = 8;
    const span = high - low;
    const toX = (v: number) => {
        const clamped = Math.max(low, Math.min(high, v));
        return pad + ((clamped - low) / span) * (width - pad * 2);
    };
    const cy = height / 2;
    const avgX = histAvgOrMedian != null ? toX(histAvgOrMedian) : null;
    const curX = current != null ? toX(current) : null;

    return `
        <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display: inline-block; vertical-align: middle;">
            <line x1="${pad}" y1="${cy}" x2="${width - pad}" y2="${cy}" stroke="#64748b" stroke-width="1.4" />
            ${avgX != null ? `<polygon points="${avgX.toFixed(1)},${cy - 4.5} ${(avgX + 4.5).toFixed(1)},${cy} ${avgX.toFixed(1)},${cy + 4.5} ${(avgX - 4.5).toFixed(1)},${cy}" fill="#f97316" />` : ''}
            ${curX != null ? `<circle cx="${curX.toFixed(1)}" cy="${cy}" r="4.2" fill="#38bdf8" stroke="#0b0e14" stroke-width="1" />` : ''}
        </svg>`;
}

function buildMiniSparklineSvg(vals: number[], width = 56, height = 18): string {
    if (!Array.isArray(vals) || vals.length < 2) return '';
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max - min || 1;
    const pad = 2;
    const pts = vals
        .map((v, i) => {
            const x = (i / (vals.length - 1)) * width;
            const y = pad + (height - pad * 2) * (1 - (v - min) / span);
            return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="display:inline-block; vertical-align:middle;">
        <path d="${pts}" fill="none" stroke="#cbd5e1" stroke-width="1.2" />
    </svg>`;
}

// ==========================================
// --- 1. MODUŁ RV (RELATIVE VALUATION) ---
// ==========================================

const rvState = {
    loading: false,
    loadedTicker: null as string | null,
    data: null as any,
    subTab: 'overview' as 'overview' | 'valuation' | 'profitability' | 'balance' | 'markets',
    customPeersInput: '',
    customPeers: [] as string[],
    sortBy: 'marketCap' as string,
    sortDir: 'desc' as 'asc' | 'desc'
};

async function loadAndRenderRvTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderRvTab();
        return;
    }
    const tk = currentLoadedTicker.toUpperCase();
    if (!forceRefresh && rvState.loadedTicker === tk && rvState.data) {
        renderRvTab();
        return;
    }

    rvState.loading = true;
    renderRvTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getRvData
            ? await api.getRvData({
                  ticker: tk,
                  customPeers: rvState.customPeers.length > 0 ? rvState.customPeers : undefined,
                  forceRefresh
              })
            : null;
        if (currentLoadedTicker?.toUpperCase() === tk) {
            rvState.data = res;
            rvState.loadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania RV:', err);
    } finally {
        rvState.loading = false;
        if (currentMainTab === 'rv') renderRvTab();
    }
}

function renderRvTab() {
    const container = document.getElementById('rv-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `<div style="text-align:center; padding:60px 20px; color:var(--text-secondary);">Wybierz spółkę, aby otworzyć Relative Valuation (RV).</div>`;
        return;
    }

    if (rvState.loading) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:60px 20px; text-align:center; color:var(--text-secondary);"><i class="fa-solid fa-circle-notch fa-spin" style="margin-right:8px;"></i>Pobieranie grupy porównawczej (RV) dla <strong>${escapeWeiHtml(currentLoadedTicker)}</strong>...</div>`;
        return;
    }

    const d = rvState.data;
    if (!d?.target) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:48px 20px; text-align:center; color:var(--text-secondary);">Brak danych RV dla ${escapeWeiHtml(currentLoadedTicker)}.</div>`;
        return;
    }

    const fmtX = (v: number | null) => v != null && Number.isFinite(v) ? `${v.toFixed(2)}` : '—';
    const fmtPct = (v: number | null, colored = false) => {
        if (v == null || !Number.isFinite(v)) return '<span class="wei-dim">—</span>';
        const txt = `${v >= 0 && colored ? '+' : ''}${v.toFixed(2)}%`;
        if (!colored) return txt;
        return `<span class="${v >= 0 ? 'wei-pos' : 'wei-neg'}">${txt}</span>`;
    };

    const tabCols: Record<typeof rvState.subTab, { key: string; label: string; fmt: (v: number | null) => string }[]> = {
        overview: [
            { key: 'marketCap', label: 'Mkt Cap', fmt: v => formatLargeNumber(v) },
            { key: 'price', label: 'Last Px', fmt: fmtX },
            { key: 'change1d', label: 'Chg 1D', fmt: v => fmtPct(v, true) },
            { key: 'change1m', label: 'Chg 1M', fmt: v => fmtPct(v, true) },
            { key: 'revGrowth1y', label: 'Rev 1Y Gr', fmt: v => fmtPct(v, true) },
            { key: 'epsGrowth1y', label: 'EPS 1Y Gr', fmt: v => fmtPct(v, true) },
            { key: 'pe', label: 'P/E', fmt: fmtX },
            { key: 'roe', label: 'ROE', fmt: v => fmtPct(v) },
            { key: 'divYield', label: 'Dvd Yld', fmt: v => fmtPct(v) }
        ],
        valuation: [
            { key: 'pe', label: 'P/E (TTM)', fmt: fmtX },
            { key: 'fwdPe', label: 'Fwd P/E', fmt: fmtX },
            { key: 'evEbitda', label: 'EV/EBITDA', fmt: fmtX },
            { key: 'evEbit', label: 'EV/EBIT', fmt: fmtX },
            { key: 'evRev', label: 'EV/Sales', fmt: fmtX },
            { key: 'ps', label: 'P/Sales', fmt: fmtX },
            { key: 'pb', label: 'P/Book', fmt: fmtX },
            { key: 'pfcf', label: 'P/FCF', fmt: fmtX },
            { key: 'marketCap', label: 'Mkt Cap', fmt: v => formatLargeNumber(v) }
        ],
        profitability: [
            { key: 'grossMargin', label: 'Gross Mgn', fmt: v => fmtPct(v) },
            { key: 'ebitdaMargin', label: 'EBITDA Mgn', fmt: v => fmtPct(v) },
            { key: 'opMargin', label: 'Oper Mgn', fmt: v => fmtPct(v) },
            { key: 'netMargin', label: 'Net Mgn', fmt: v => fmtPct(v) },
            { key: 'roe', label: 'ROE', fmt: v => fmtPct(v) },
            { key: 'roa', label: 'ROA', fmt: v => fmtPct(v) },
            { key: 'roic', label: 'ROIC', fmt: v => fmtPct(v) }
        ],
        balance: [
            { key: 'marketCap', label: 'Mkt Cap', fmt: v => formatLargeNumber(v) },
            { key: 'debtToEquity', label: 'Debt/Eq', fmt: fmtX },
            { key: 'debtToEbitda', label: 'Debt/EBITDA', fmt: fmtX },
            { key: 'currentRatio', label: 'Curr Ratio', fmt: fmtX },
            { key: 'totalDebt', label: 'Total Debt', fmt: v => formatLargeNumber(v) },
            { key: 'cash', label: 'Cash & ST', fmt: v => formatLargeNumber(v) }
        ],
        markets: [
            { key: 'price', label: 'Last Px', fmt: fmtX },
            { key: 'change1d', label: '1D %', fmt: v => fmtPct(v, true) },
            { key: 'change1m', label: '1M %', fmt: v => fmtPct(v, true) },
            { key: 'changeYtd', label: 'YTD %', fmt: v => fmtPct(v, true) },
            { key: 'beta', label: 'Beta 1Y', fmt: fmtX },
            { key: 'divYield', label: 'Div Yld', fmt: v => fmtPct(v) },
            { key: 'marketCap', label: 'Mkt Cap', fmt: v => formatLargeNumber(v) }
        ]
    };

    const activeCols = tabCols[rvState.subTab];
    const dir = rvState.sortDir === 'asc' ? 1 : -1;
    const sortedPeers = [...(d.peers || [])].sort((a, b) => {
        const va = a[rvState.sortBy];
        const vb = b[rvState.sortBy];
        if (va == null && vb == null) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        return (Number(va) - Number(vb)) * dir;
    });

    const summaryRowsHtml = (d.rangeSummary || []).map((r: any) => `
        <tr class="wei-row">
            <td class="left" style="color:#cbd5e1;">${escapeWeiHtml(r.label)}</td>
            <td style="color:#38bdf8; font-weight:700;">${r.targetVal != null ? r.targetVal.toFixed(2) : '—'}</td>
            <td class="wei-dim">${r.low != null ? r.low.toFixed(2) : '—'}</td>
            <td style="text-align:center;">${buildRangeDotBarSvg(r.low, r.high, r.targetVal, r.median, 140, 16)}</td>
            <td class="wei-dim">${r.high != null ? r.high.toFixed(2) : '—'}</td>
        </tr>
    `).join('');

    const renderDataRow = (row: any, idxLabel: string, isTarget = false) => `
        <tr class="wei-row ${isTarget ? '' : 'rv-peer-row'}" data-ticker="${escapeWeiHtml(row.yahooTicker)}"
            style="${isTarget ? 'background: rgba(56, 189, 248, 0.14); font-weight: 700;' : ''}">
            <td class="left" style="color: ${isTarget ? '#38bdf8' : '#FFB300'};">
                <span class="wei-dim" style="margin-right:6px;">${idxLabel}</span>
                <strong>${escapeWeiHtml(row.ticker)}</strong>
                <span class="wei-dim" style="margin-left:6px; font-size:11px;">${escapeWeiHtml(row.name.slice(0, 26))}</span>
            </td>
            ${activeCols.map(c => `<td>${c.fmt(row[c.key])}</td>`).join('')}
        </tr>`;

    const subTabs: { id: typeof rvState.subTab; label: string }[] = [
        { id: 'overview', label: '21) Overview' },
        { id: 'valuation', label: '22) Equity Valuation' },
        { id: 'profitability', label: '23) Profitability' },
        { id: 'balance', label: '24) Balance Sheet' },
        { id: 'markets', label: '25) Markets' }
    ];

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(d.target.ticker)} · RV · Relative Valuation (${escapeWeiHtml(d.target.industry)})</span>
                <div style="display:flex; gap:8px; align-items:center;">
                    <button id="rv-open-eqrv" style="background:#d97706; color:#111; border:none; border-radius:4px; padding:3px 10px; font-size:11.5px; font-weight:700; cursor:pointer;">Open EQRV »</button>
                    <button id="rv-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                        <i class="fa-solid fa-rotate-right" style="margin-right:4px;"></i>Odśwież
                    </button>
                </div>
            </div>

            <!-- Górny panel: Kontrola Peerów + Zakresy (Comp Range) -->
            <div style="display:grid; grid-template-columns: minmax(250px, 0.9fr) minmax(360px, 1.3fr); gap:12px; padding:12px; border-bottom:1px solid var(--border-color); align-items:start;">
                <div style="display:flex; flex-direction:column; gap:8px; font-size:12px;">
                    <div><span class="wei-dim">Comp Source:</span> <strong style="color:#FFB300;">${escapeWeiHtml(d.peerSource)}</strong></div>
                    <div><span class="wei-dim">Sector / Industry:</span> <strong>${escapeWeiHtml(d.target.sector)} · ${escapeWeiHtml(d.target.industry)}</strong></div>
                    <div style="display:flex; gap:6px; margin-top:4px;">
                        <input id="rv-custom-peers" type="text" value="${escapeWeiHtml(rvState.customPeersInput)}"
                            placeholder="Własne peery (np. MSFT, GOOGL, META)..."
                            style="flex:1; padding:5px 8px; border-radius:4px; border:1px solid var(--border-color); background:#141824; color:#e2e8f0; font-size:12px; outline:none;" />
                        <button id="rv-apply-peers" class="wei-select">Zastosuj</button>
                        ${rvState.customPeers.length > 0 ? `<button id="rv-reset-peers" class="toggle-btn" style="font-size:11px; padding:3px 8px;">Auto</button>` : ''}
                    </div>
                    <div style="font-size:11px; color:#94a3b8; margin-top:4px;">
                        <span style="color:#38bdf8;">●</span> ${escapeWeiHtml(d.target.ticker)} &nbsp;&nbsp;
                        <span style="color:#f97316;">◆</span> Group Median
                    </div>
                </div>

                <div style="overflow-x:auto; border:1px solid var(--border-color); border-radius:4px;">
                    <table class="wei-table">
                        <thead>
                            <tr>
                                <th class="left">Metric</th>
                                <th>${escapeWeiHtml(d.target.ticker)}</th>
                                <th>Low</th>
                                <th style="text-align:center;">Comp Range</th>
                                <th>High</th>
                            </tr>
                        </thead>
                        <tbody>${summaryRowsHtml}</tbody>
                    </table>
                </div>
            </div>

            <!-- Podzakładki tabeli (jak 21-25 w Bloomberg RV) -->
            <div class="wei-toolbar" style="gap:6px;">
                ${subTabs.map(t => `
                    <button class="toggle-btn rv-subtab-btn ${rvState.subTab === t.id ? 'active' : ''}" data-sub="${t.id}" style="font-size:11.5px; padding:4px 10px;">
                        ${t.label}
                    </button>
                `).join('')}
            </div>

            <!-- Główna tabela porównawcza -->
            <div style="overflow-x:auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Name (${d.peers.length + 1} Companies)</th>
                            ${activeCols.map(c => `
                                <th class="rv-sort-th" data-sort="${c.key}" style="cursor:pointer;">
                                    ${c.label}${rvState.sortBy === c.key ? (rvState.sortDir === 'asc' ? ' ▲' : ' ▼') : ''}
                                </th>
                            `).join('')}
                        </tr>
                    </thead>
                    <tbody>
                        <tr class="wei-region-row">
                            <td class="left">Average</td>
                            ${activeCols.map(c => `<td style="text-align:right; color:#e2e8f0;">${c.fmt(d.average[c.key])}</td>`).join('')}
                        </tr>
                        <tr class="wei-region-row">
                            <td class="left" style="color:#f97316;">Median</td>
                            ${activeCols.map(c => `<td style="text-align:right; color:#f97316;">${c.fmt(d.median[c.key])}</td>`).join('')}
                        </tr>
                        ${renderDataRow(d.target, '100)', true)}
                        ${sortedPeers.map((p, i) => renderDataRow(p, `${101 + i})`, false)).join('')}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    document.getElementById('rv-refresh-btn')?.addEventListener('click', () => loadAndRenderRvTab(true));
    document.getElementById('rv-open-eqrv')?.addEventListener('click', () => navigateToBbgAction(BBG_ACTIONS.EQRV, currentLoadedTicker));

    const applyCustom = () => {
        const val = (document.getElementById('rv-custom-peers') as HTMLInputElement)?.value || '';
        rvState.customPeersInput = val;
        rvState.customPeers = val.split(/[\s,;]+/).map(s => s.trim().toUpperCase()).filter(Boolean);
        loadAndRenderRvTab(true);
    };
    document.getElementById('rv-apply-peers')?.addEventListener('click', applyCustom);
    document.getElementById('rv-custom-peers')?.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter') applyCustom();
    });
    document.getElementById('rv-reset-peers')?.addEventListener('click', () => {
        rvState.customPeersInput = '';
        rvState.customPeers = [];
        loadAndRenderRvTab(true);
    });

    container.querySelectorAll('.rv-subtab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            rvState.subTab = (e.currentTarget as HTMLElement).dataset.sub as any;
            renderRvTab();
        });
    });

    container.querySelectorAll('.rv-sort-th').forEach(th => {
        th.addEventListener('click', (e) => {
            const k = (e.currentTarget as HTMLElement).dataset.sort!;
            if (rvState.sortBy === k) rvState.sortDir = rvState.sortDir === 'desc' ? 'asc' : 'desc';
            else { rvState.sortBy = k; rvState.sortDir = 'desc'; }
            renderRvTab();
        });
    });

    container.querySelectorAll('.rv-peer-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.ticker;
            if (tk) loadSecData(tk);
        });
    });
}

// ==========================================
// --- 2. MODUŁ EQRV (EQUITY RELATIVE VAL) ---
// ==========================================
// ==========================================
// --- 2. MODUŁ EQRV (EQUITY RELATIVE VAL) ---
// ==========================================

type EqrvMetricKey = 'pe' | 'norm_pe' | 'pb' | 'evEbitda' | 'evEbit' | 'evRev';
type EqrvHorizon = '3M' | '6M' | '1Y' | '2Y' | '5Y' | 'MAX';

const eqrvState = {
    loading: false,
    loadedTicker: null as string | null,
    data: null as any,
    subTab: 'vs_comps' as 'vs_comps' | 'group_dynamics' | 'vs_self',
    horizon: '2Y' as EqrvHorizon,
    selectedMetric: 'pe' as EqrvMetricKey
};
let eqrvSelfChartInstance: any = null;

function buildEqrvSelfFromSec(horizon: EqrvHorizon) {
    if (!rawSecData || !rawPriceData || rawPriceData.length === 0) return null;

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
        const dil = getVal(getRow(incomeRows, 'Shares (Diluted)'), col);
        const bas = getVal(getRow(incomeRows, 'Shares (Basic)'), col);
        if (dil && dil > 0) return dil;
        if (bas && bas > 0) return bas;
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

    const qEquityRow = getRow(qBalance, 'Total Shareholders Equity');
    const qStDebtRow = getRow(qBalance, 'Loans / Short-Term Debt');
    const qLtDebtRow = getRow(qBalance, 'Long-Term Debt');
    const qCashRow = getRow(qBalance, 'Cash & Equivalents');
    const qAssetsRow = getRow(qBalance, 'Total Assets');

    const peDict: { time: number; val: number }[] = [];
    const normPeMap = new Map<number, number>();
    const pbDict: { time: number; val: number }[] = [];
    const evEbitdaDict: { time: number; shares: number; netDebt: number; denom: number }[] = [];
    const evEbitDict: { time: number; shares: number; netDebt: number; denom: number }[] = [];
    const evRevDict: { time: number; shares: number; netDebt: number; denom: number }[] = [];

    for (let i = 0; i < qCols.length; i++) {
        const col = qCols[i];
        const time = getColEffectiveTime(col);
        const shares = getShares(qIncome, col);

        // 1. P/E Ratio (4Q TTM Diluted EPS)
        const ttmEps = get4QSum(qEpsRow, i);
        if (ttmEps !== null && ttmEps > 0) {
            peDict.push({ time, val: ttmEps });
        }

        // 2. Normalized P/E (4Q TTM Normalized Income / Shares)
        const ttmNormInc = get4QSum(qNormRow, i);
        if (ttmNormInc !== null && ttmNormInc > 0 && shares && shares > 0) {
            normPeMap.set(time, ttmNormInc / shares);
        }

        // 3. P/BV Ratio (Book Value per Share)
        const equity = getVal(qEquityRow, col);
        if (equity !== null && equity > 0 && shares && shares > 0) {
            pbDict.push({ time, val: equity / shares });
        }

        // 4. EV Multiples (EV/EBITDA, EV/EBIT, EV/Rev)
        const hasBalance = getVal(qAssetsRow, col) !== null || equity !== null || getVal(qCashRow, col) !== null;
        if (shares && shares > 0 && hasBalance) {
            const stDebt = getVal(qStDebtRow, col) ?? 0;
            const ltDebt = getVal(qLtDebtRow, col) ?? 0;
            const cash = getVal(qCashRow, col) ?? 0;
            const netDebt = (stDebt + ltDebt) - cash;

            const ttmEbit = get4QSum(qEbitRow, i);
            const ttmDepr = get4QSum(qDeprRow, i);
            const ttmEbitdaFromInc = get4QSum(qEbitdaRow, i);
            const ttmEbitda = (ttmEbit !== null && ttmDepr !== null) ? (ttmEbit + ttmDepr) : ttmEbitdaFromInc;
            const ttmRev = get4QSum(qRevRow, i);

            if (ttmEbitda !== null && ttmEbitda > 0) evEbitdaDict.push({ time, shares, netDebt, denom: ttmEbitda });
            if (ttmEbit !== null && ttmEbit > 0) evEbitDict.push({ time, shares, netDebt, denom: ttmEbit });
            if (ttmRev !== null && ttmRev > 0) evRevDict.push({ time, shares, netDebt, denom: ttmRev });
        }
    }

    // Uzupełnienie historii Normalized P/E o dane roczne + najnowszy TTM z Yahoo
    for (const col of aCols) {
        const normInc = getVal(aNormRow, col);
        const shares = getShares(aIncome, col);
        if (normInc !== null && normInc > 0 && shares && shares > 0) {
            const time = getColEffectiveTime(col);
            if (!normPeMap.has(time)) normPeMap.set(time, normInc / shares);
        }
    }
    const latestNorm = getLatestNormalizedTtmEps();
    let normPeDict = Array.from(normPeMap.entries())
        .map(([time, val]) => ({ time, val }))
        .sort((a, b) => a.time - b.time);
    if (latestNorm && latestNorm.eps > 0) {
        normPeDict = normPeDict.filter(pt => pt.time < latestNorm.startTime);
        normPeDict.push({ time: latestNorm.startTime, val: latestNorm.eps });
    }

    peDict.sort((a, b) => a.time - b.time);
    pbDict.sort((a, b) => a.time - b.time);
    evEbitdaDict.sort((a, b) => a.time - b.time);
    evEbitDict.sort((a, b) => a.time - b.time);
    evRevDict.sort((a, b) => a.time - b.time);

    const latestQuote = rawPriceData[rawPriceData.length - 1];
    const latestTime = new Date(latestQuote.date).getTime();
    const latestPrice = Number(latestQuote.close ?? latestQuote.adjClose);

    const horizonDaysMap: Record<Exclude<EqrvHorizon, 'MAX'>, number> = {
        '3M': 92,
        '6M': 184,
        '1Y': 365,
        '2Y': 730,
        '5Y': 1826
    };
    const minTime = horizon === 'MAX' ? 0 : latestTime - horizonDaysMap[horizon] * 86400000;

    const buildPerShareSeries = (dict: { time: number; val: number }[], maxCap = 500) => {
        const dates: string[] = [];
        const values: (number | null)[] = [];
        let idx = 0;
        let curFund: number | null = null;

        for (const q of rawPriceData!) {
            if (!q?.date) continue;
            const dObj = new Date(q.date);
            const t = dObj.getTime();
            const px = Number(q.close ?? q.adjClose);
            while (idx < dict.length && dict[idx].time <= t) {
                curFund = dict[idx].val;
                idx++;
            }
            if (t < minTime) continue;
            dates.push(dObj.toISOString().slice(0, 10));
            if (curFund && curFund > 0 && Number.isFinite(px) && px > 0) {
                const ratio = px / curFund;
                values.push(ratio > 0 && ratio < maxCap ? ratio : null);
            } else {
                values.push(null);
            }
        }
        return { dates, values };
    };

    const buildEvSeries = (dict: { time: number; shares: number; netDebt: number; denom: number }[], maxCap = 500) => {
        const dates: string[] = [];
        const values: (number | null)[] = [];
        let idx = 0;
        let cur: { shares: number; netDebt: number; denom: number } | null = null;

        for (const q of rawPriceData!) {
            if (!q?.date) continue;
            const dObj = new Date(q.date);
            const t = dObj.getTime();
            const px = Number(q.close ?? q.adjClose);
            while (idx < dict.length && dict[idx].time <= t) {
                cur = dict[idx];
                idx++;
            }
            if (t < minTime) continue;
            dates.push(dObj.toISOString().slice(0, 10));
            if (cur && cur.denom > 0 && Number.isFinite(px) && px > 0) {
                const ev = px * cur.shares + cur.netDebt;
                const ratio = ev / cur.denom;
                values.push(ratio > 0 && ratio < maxCap ? ratio : null);
            } else {
                values.push(null);
            }
        }
        return { dates, values };
    };

    const defs: { key: EqrvMetricKey; label: string; series: { dates: string[]; values: (number | null)[] } }[] = [
        { key: 'pe',       label: 'P/E Ratio',            series: buildPerShareSeries(peDict) },
        { key: 'norm_pe',  label: 'Normalized P/E Ratio', series: buildPerShareSeries(normPeDict) },
        { key: 'pb',       label: 'P/BV Ratio',           series: buildPerShareSeries(pbDict) },
        { key: 'evEbitda', label: 'EV/EBITDA',            series: buildEvSeries(evEbitdaDict) },
        { key: 'evEbit',   label: 'EV/EBIT',              series: buildEvSeries(evEbitDict) },
        { key: 'evRev',    label: 'EV/Rev',               series: buildEvSeries(evRevDict) }
    ];

    const vsSelfRows: any[] = [];
    const selfSeriesByMetric: Record<string, any> = {};

    for (const def of defs) {
        const { dates, values } = def.series;
        const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
        const current = valid.length > 0 ? valid[valid.length - 1] : null;
        const histAvg = valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
        const sd = histAvg != null && valid.length > 1
            ? Math.sqrt(valid.reduce((acc, v) => acc + (v - histAvg) ** 2, 0) / (valid.length - 1))
            : 0;
        const diffPct = current != null && histAvg != null && histAvg > 0
            ? ((current / histAvg) - 1) * 100
            : null;
        const zScore = current != null && histAvg != null && sd > 0
            ? (current - histAvg) / sd
            : null;
        const impliedPrice =
            Number.isFinite(latestPrice) && latestPrice > 0 && histAvg != null && current != null && current > 0
                ? latestPrice * (histAvg / current)
                : null;

        vsSelfRows.push({
            key: def.key,
            label: def.label,
            current,
            histAvg,
            diffPct,
            zScore,
            low: valid.length > 0 ? Math.min(...valid) : null,
            high: valid.length > 0 ? Math.max(...valid) : null,
            trend3M: values.slice(-63).filter((v): v is number => v !== null),
            impliedPrice
        });

        selfSeriesByMetric[def.key] = {
            dates,
            values,
            mean: histAvg,
            plus1Sd: histAvg != null ? histAvg + sd : null,
            minus1Sd: histAvg != null ? Math.max(0, histAvg - sd) : null
        };
    }

    return { currentPrice: latestPrice, vsSelfRows, selfSeriesByMetric };
}

async function loadAndRenderEqrvTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderEqrvTab();
        return;
    }
    const tk = currentLoadedTicker.toUpperCase();
    const apiHorizon = eqrvState.horizon === 'MAX' ? '5Y' : eqrvState.horizon;
    if (!forceRefresh && eqrvState.loadedTicker === tk && eqrvState.data?.horizon === apiHorizon) {
        renderEqrvTab();
        return;
    }

    eqrvState.loading = true;
    renderEqrvTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getEqrvData
            ? await api.getEqrvData({
                  ticker: tk,
                  customPeers: rvState.customPeers.length > 0 ? rvState.customPeers : undefined,
                  horizon: apiHorizon,
                  forceRefresh
              })
            : null;
        if (currentLoadedTicker?.toUpperCase() === tk) {
            eqrvState.data = res;
            eqrvState.loadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania EQRV:', err);
    } finally {
        eqrvState.loading = false;
        if (currentMainTab === 'eqrv') renderEqrvTab();
    }
}

function renderEqrvTab() {
    const container = document.getElementById('eqrv-container');
    if (!container) return;

    if (eqrvSelfChartInstance) {
        eqrvSelfChartInstance.destroy();
        eqrvSelfChartInstance = null;
    }

    if (!currentLoadedTicker) {
        container.innerHTML = `<div style="text-align:center; padding:60px 20px; color:var(--text-secondary);">Wybierz spółkę, aby otworzyć Equity Relative Valuation (EQRV).</div>`;
        return;
    }

    if (eqrvState.loading) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:60px 20px; text-align:center; color:var(--text-secondary);"><i class="fa-solid fa-circle-notch fa-spin" style="margin-right:8px;"></i>Wyliczanie wyceny relatywnej (EQRV · ${eqrvState.horizon}) dla <strong>${escapeWeiHtml(currentLoadedTicker)}</strong>...</div>`;
        return;
    }

    const d = eqrvState.data;
    if (!d) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:48px 20px; text-align:center; color:var(--text-secondary);">Brak danych EQRV.</div>`;
        return;
    }

    const secSelf = buildEqrvSelfFromSec(eqrvState.horizon);

    const fmtPrem = (v: number | null) => v != null ? `${v.toFixed(0)}%` : '—';
    const fmtDiffColor = (v: number | null) => v == null ? 'wei-dim' : v > 0 ? 'wei-neg' : 'wei-pos';
    const fmtMult = (v: number | null) => v != null ? `${v.toFixed(2)}x` : '—';
    const fmtPx = (v: number | null) => v != null ? v.toFixed(2) : '—';

    let bodyHtml = '';

    // --- PODZAKŁADKA 1: vs Comps ---
    if (eqrvState.subTab === 'vs_comps') {
        const rowsHtml = (d.vsCompsRows || []).map((r: any, idx: number) => `
            <tr class="wei-row">
                <td class="left" style="color:#FFB300;"><span class="wei-dim" style="margin-right:6px;">${11 + idx})</span>${escapeWeiHtml(r.label)}</td>
                <td style="color:#38bdf8; font-weight:700;">${fmtPrem(r.currentPrem)}</td>
                <td style="color:#FFB300;">${fmtPrem(r.histAvgPrem)}</td>
                <td class="${fmtDiffColor(r.diff)}">${fmtPrem(r.diff)}</td>
                <td class="${fmtDiffColor(r.zScore)}">${r.zScore != null ? r.zScore.toFixed(1) : '—'}</td>
                <td style="text-align:center;">${buildMiniSparklineSvg(r.trend3M)}</td>
                <td class="wei-dim">${fmtPrem(r.low)}</td>
                <td style="text-align:center;">${buildRangeDotBarSvg(r.low, r.high, r.currentPrem, r.histAvgPrem)}</td>
                <td class="wei-dim">${fmtPrem(r.high)}</td>
                <td style="color:#FFB300;">${fmtMult(r.impliedMultiple)}</td>
                <td style="color:#FFB300; font-weight:700;">${fmtPx(r.impliedPrice)}</td>
            </tr>
        `).join('');

        const cs = d.currentSummary;
        const summaryTableHtml = `
            <div style="border-top:1px solid var(--border-color); margin-top:12px;">
                <div style="padding:7px 12px; font-weight:700; font-size:12.5px; color:#e2e8f0; background:rgba(150,150,150,0.06);">
                    Summary of Current Multiples
                </div>
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Name</th>
                            <th>${d.horizon} Corr</th>
                            <th>Mkt Cap (${escapeWeiHtml(d.currency)})</th>
                            <th>P/E</th>
                            <th>EV/EBITDA</th>
                            <th>EV/EBIT</th>
                            <th>EV/Rev</th>
                            <th>P/BV</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr class="wei-row" style="background:rgba(56,189,248,0.12); font-weight:700;">
                            <td class="left" style="color:#38bdf8;">1) ${escapeWeiHtml(cs.target.name)}</td>
                            <td class="wei-dim">—</td>
                            <td style="color:#38bdf8;">${formatLargeNumber(cs.target.marketCap)}</td>
                            <td style="color:#38bdf8;">${fmtMult(cs.target.pe)}</td>
                            <td style="color:#38bdf8;">${fmtMult(cs.target.evEbitda)}</td>
                            <td style="color:#38bdf8;">${fmtMult(cs.target.evEbit)}</td>
                            <td style="color:#38bdf8;">${fmtMult(cs.target.evRev)}</td>
                            <td style="color:#38bdf8;">${fmtMult(cs.target.pb)}</td>
                        </tr>
                        <tr class="wei-region-row">
                            <td class="left">Mean (Including ${escapeWeiHtml(d.ticker)})</td>
                            <td></td>
                            <td style="text-align:right;">${formatLargeNumber(cs.mean.marketCap)}</td>
                            <td style="text-align:right;">${fmtMult(cs.mean.pe)}</td>
                            <td style="text-align:right;">${fmtMult(cs.mean.evEbitda)}</td>
                            <td style="text-align:right;">${fmtMult(cs.mean.evEbit)}</td>
                            <td style="text-align:right;">${fmtMult(cs.mean.evRev)}</td>
                            <td style="text-align:right;">${fmtMult(cs.mean.pb)}</td>
                        </tr>
                        ${(cs.peers || []).map((p: any, i: number) => `
                            <tr class="wei-row eqrv-peer-row" data-ticker="${escapeWeiHtml(p.ticker)}">
                                <td class="left" style="color:#FFB300;">${i + 2}) ${escapeWeiHtml(p.name)}</td>
                                <td style="color:#FFB300;">${p.corr2y != null ? p.corr2y.toFixed(2) : '—'}</td>
                                <td>${formatLargeNumber(p.marketCap)}</td>
                                <td>${fmtMult(p.pe)}</td>
                                <td>${fmtMult(p.evEbitda)}</td>
                                <td>${fmtMult(p.evEbit)}</td>
                                <td>${fmtMult(p.evRev)}</td>
                                <td>${fmtMult(p.pb)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>`;

        bodyHtml = `
            <div style="overflow-x:auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Metric (Premium to Comps)</th>
                            <th>Current</th>
                            <th>Hist Avg</th>
                            <th>Diff</th>
                            <th># SD</th>
                            <th style="text-align:center;">3M Trend</th>
                            <th>Low</th>
                            <th style="text-align:center;">${d.horizon} Range (<span style="color:#38bdf8;">●</span> Cur <span style="color:#f97316;">◆</span> Avg)</th>
                            <th>High</th>
                            <th>Impl. Mult</th>
                            <th>Impl. Price (${escapeWeiHtml(d.currency)})</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr class="wei-region-row">
                            <td class="left" style="color:#38bdf8;">Current Price</td>
                            <td colspan="9"></td>
                            <td style="text-align:right; color:#38bdf8; font-weight:700;">${fmtPx(d.currentPrice)}</td>
                        </tr>
                        ${rowsHtml}
                    </tbody>
                </table>
            </div>
            ${summaryTableHtml}
        `;
    }

    // --- PODZAKŁADKA 2: Group Dynamics ---
    if (eqrvState.subTab === 'group_dynamics') {
        const gdKey = eqrvState.selectedMetric === 'norm_pe' ? 'pe' : eqrvState.selectedMetric;
        const gd = d.groupDynamicsByMetric?.[gdKey] || { groupMeanCurrent: null, rows: [] };
        const metricOpts = [
            { k: 'pe', l: 'P/E' },
            { k: 'evEbitda', l: 'EV/EBITDA' },
            { k: 'evEbit', l: 'EV/EBIT' },
            { k: 'evRev', l: 'EV/Rev' },
            { k: 'pb', l: 'P/BV' }
        ];

        bodyHtml = `
            <div class="wei-toolbar" style="border-top:none;">
                <span class="wei-dim">Metric:</span>
                <select id="eqrv-gd-metric" class="wei-select">
                    ${metricOpts.map(m => `<option value="${m.k}" ${gdKey === m.k ? 'selected' : ''}>${m.l}</option>`).join('')}
                </select>
                <span class="wei-dim" style="margin-left:10px;">Peers Benchmarked Against Group Average</span>
            </div>
            <div style="overflow-x:auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Name</th>
                            <th>Current Metric</th>
                            <th>Prem</th>
                            <th>Hist Avg</th>
                            <th>Diff</th>
                            <th># SD</th>
                            <th style="text-align:center;">3M Trend</th>
                            <th>Low</th>
                            <th style="text-align:center;">${d.horizon} Premium Range</th>
                            <th>High</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr class="wei-region-row">
                            <td class="left">Peer Group Average</td>
                            <td style="text-align:right;">${fmtMult(gd.groupMeanCurrent)}</td>
                            <td colspan="8"></td>
                        </tr>
                        ${(gd.rows || []).map((r: any, i: number) => `
                            <tr class="wei-row ${r.isTarget ? '' : 'eqrv-peer-row'}" data-ticker="${escapeWeiHtml(r.ticker)}"
                                style="${r.isTarget ? 'background:rgba(56,189,248,0.14); font-weight:700;' : ''}">
                                <td class="left" style="color:${r.isTarget ? '#38bdf8' : '#FFB300'};">${11 + i}) ${escapeWeiHtml(r.name)}</td>
                                <td>${fmtMult(r.currentMetric)}</td>
                                <td style="color:#38bdf8;">${fmtPrem(r.currentPrem)}</td>
                                <td style="color:#FFB300;">${fmtPrem(r.histAvgPrem)}</td>
                                <td class="${fmtDiffColor(r.diff)}">${fmtPrem(r.diff)}</td>
                                <td class="${fmtDiffColor(r.zScore)}">${r.zScore != null ? r.zScore.toFixed(1) : '—'}</td>
                                <td style="text-align:center;">${buildMiniSparklineSvg(r.trend3M)}</td>
                                <td class="wei-dim">${fmtPrem(r.low)}</td>
                                <td style="text-align:center;">${buildRangeDotBarSvg(r.low, r.high, r.currentPrem, r.histAvgPrem)}</td>
                                <td class="wei-dim">${fmtPrem(r.high)}</td>
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    // --- PODZAKŁADKA 3: vs Self (z prawdziwych danych SEC + Yahoo Normalized EPS) ---
    const activeSelfRows = secSelf ? secSelf.vsSelfRows : (d.vsSelfRows || []);
    const activeSelfSeriesMap = secSelf ? secSelf.selfSeriesByMetric : (d.selfSeriesByMetric || {});
    const activePrice = secSelf?.currentPrice ?? d.currentPrice;

    if (eqrvState.subTab === 'vs_self') {
        const selectedRow = activeSelfRows.find((r: any) => r.key === eqrvState.selectedMetric) || activeSelfRows[0];
        if (selectedRow) eqrvState.selectedMetric = selectedRow.key;

        const selfRowsHtml = activeSelfRows.map((r: any) => {
            const isSel = r.key === eqrvState.selectedMetric;
            return `
                <tr class="wei-row eqrv-self-row" data-metric="${r.key}" style="${isSel ? 'background:rgba(37,99,235,0.28);' : ''}">
                    <td class="left" style="color:#FFB300;">
                        <span style="display:inline-block; width:10px; height:10px; border-radius:50%; margin-right:7px; background:${isSel ? '#38bdf8' : '#475569'};"></span>
                        ${escapeWeiHtml(r.label)}
                    </td>
                    <td style="color:#38bdf8; font-weight:700;">${fmtMult(r.current)}</td>
                    <td style="color:#FFB300;">${fmtMult(r.histAvg)}</td>
                    <td class="${fmtDiffColor(r.diffPct)}">${fmtPrem(r.diffPct)}</td>
                    <td class="${fmtDiffColor(r.zScore)}">${r.zScore != null ? r.zScore.toFixed(1) : '—'}</td>
                    <td style="text-align:center;">${buildMiniSparklineSvg(r.trend3M)}</td>
                    <td class="wei-dim">${fmtMult(r.low)}</td>
                    <td style="text-align:center;">${buildRangeDotBarSvg(r.low, r.high, r.current, r.histAvg)}</td>
                    <td class="wei-dim">${fmtMult(r.high)}</td>
                    <td style="color:#FFB300;">${fmtMult(r.histAvg)}</td>
                    <td style="color:#FFB300; font-weight:700;">${fmtPx(r.impliedPrice)}</td>
                </tr>`;
        }).join('');

        bodyHtml = `
            <div style="overflow-x:auto;">
                <table class="wei-table">
                    <thead>
                        <tr>
                            <th class="left">Metric (SEC EDGAR Daily · Click to chart)</th>
                            <th>Current</th>
                            <th>Hist Avg</th>
                            <th>Diff</th>
                            <th># SD</th>
                            <th style="text-align:center;">3M Trend</th>
                            <th>Low</th>
                            <th style="text-align:center;">${eqrvState.horizon} Historical Range</th>
                            <th>High</th>
                            <th>Hist Avg</th>
                            <th>Implied Price (${escapeWeiHtml(d.currency)})</th>
                        </tr>
                    </thead>
                    <tbody>
                        <tr class="wei-region-row">
                            <td class="left" style="color:#38bdf8;">Current Price</td>
                            <td colspan="9"></td>
                            <td style="text-align:right; color:#38bdf8; font-weight:700;">${fmtPx(activePrice)}</td>
                        </tr>
                        ${selfRowsHtml}
                    </tbody>
                </table>
            </div>
            <div style="padding:12px; border-top:1px solid var(--border-color);">
                <div style="font-size:12px; color:#e2e8f0; margin-bottom:6px; font-weight:700;">
                    Historical Multiple &amp; ±1 SD Bands (${escapeWeiHtml(d.ticker)} · ${escapeWeiHtml(selectedRow?.label || '')})
                </div>
                <div style="height:280px; position:relative; background:rgba(0,0,0,0.22); border:1px solid var(--border-color); border-radius:5px; padding:8px;">
                    <canvas id="eqrv-self-chart"></canvas>
                </div>
            </div>
        `;
    }

    const horizons: EqrvHorizon[] = ['3M', '6M', '1Y', '2Y', '5Y', 'MAX'];

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(d.ticker)} · EQRV · Equity Relative Valuation (${escapeWeiHtml(d.companyName)})</span>
                <button id="eqrv-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right:4px;"></i>Odśwież
                </button>
            </div>

            <div class="wei-toolbar" style="justify-content:space-between;">
                <div style="display:flex; gap:5px;">
                    <button class="tab-btn eqrv-subtab ${eqrvState.subTab === 'vs_comps' ? 'active' : ''}" data-sub="vs_comps" style="font-size:11.5px; padding:4px 12px;">vs Comps</button>
                    <button class="tab-btn eqrv-subtab ${eqrvState.subTab === 'group_dynamics' ? 'active' : ''}" data-sub="group_dynamics" style="font-size:11.5px; padding:4px 12px;">Group Dynamics</button>
                    <button class="tab-btn eqrv-subtab ${eqrvState.subTab === 'vs_self' ? 'active' : ''}" data-sub="vs_self" style="font-size:11.5px; padding:4px 12px;">vs Self</button>
                </div>

                <div style="display:flex; gap:4px; align-items:center;">
                    <span class="wei-dim" style="margin-right:4px;">Horizon:</span>
                    ${horizons.map(h => `
                        <button class="toggle-btn eqrv-hor-btn ${eqrvState.horizon === h ? 'active' : ''}" data-hor="${h}" style="font-size:11px; padding:3px 9px;">${h}</button>
                    `).join('')}
                </div>
            </div>

            ${bodyHtml}
        </div>
    `;

    // Rysowanie wykresu vs Self (z liniami Mean, +1 SD, -1 SD)
    if (eqrvState.subTab === 'vs_self') {
        const sData = activeSelfSeriesMap?.[eqrvState.selectedMetric];
        const ctx = document.getElementById('eqrv-self-chart') as HTMLCanvasElement | null;
        if (ctx && sData && sData.dates.length > 0) {
            const len = sData.dates.length;
            eqrvSelfChartInstance = new Chart(ctx, {
                type: 'line',
                data: {
                    labels: sData.dates,
                    datasets: [
                        {
                            label: `${d.ticker} Multiple (Daily)`,
                            data: sData.values,
                            borderColor: '#38bdf8',
                            backgroundColor: 'rgba(56, 189, 248, 0.12)',
                            borderWidth: 1.6,
                            pointRadius: 0,
                            fill: true,
                            spanGaps: false,
                            tension: 0.1
                        },
                        {
                            label: `Hist Avg (${sData.mean != null ? sData.mean.toFixed(2) : '—'})`,
                            data: Array(len).fill(sData.mean),
                            borderColor: '#f97316',
                            borderDash: [5, 4],
                            borderWidth: 1.5,
                            pointRadius: 0,
                            fill: false
                        },
                        {
                            label: `+1 SD (${sData.plus1Sd != null ? sData.plus1Sd.toFixed(2) : '—'})`,
                            data: Array(len).fill(sData.plus1Sd),
                            borderColor: '#eab308',
                            borderDash: [4, 4],
                            borderWidth: 1.2,
                            pointRadius: 0,
                            fill: false
                        },
                        {
                            label: `-1 SD (${sData.minus1Sd != null ? sData.minus1Sd.toFixed(2) : '—'})`,
                            data: Array(len).fill(sData.minus1Sd),
                            borderColor: '#eab308',
                            borderDash: [4, 4],
                            borderWidth: 1.2,
                            pointRadius: 0,
                            fill: false
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    interaction: { mode: 'index', intersect: false },
                    plugins: { legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 11 } } } },
                    scales: {
                        x: { grid: { display: false }, ticks: { maxTicksLimit: 10, color: '#94a3b8', font: { size: 10 } } },
                        y: { position: 'right', grid: { color: 'rgba(150,150,150,0.12)' }, ticks: { color: '#94a3b8' } }
                    }
                }
            });
        }
    }

    document.getElementById('eqrv-refresh-btn')?.addEventListener('click', () => loadAndRenderEqrvTab(true));
    container.querySelectorAll('.eqrv-subtab').forEach(btn => {
        btn.addEventListener('click', (e) => {
            eqrvState.subTab = (e.currentTarget as HTMLElement).dataset.sub as any;
            renderEqrvTab();
        });
    });
    container.querySelectorAll('.eqrv-hor-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            eqrvState.horizon = (e.currentTarget as HTMLElement).dataset.hor as EqrvHorizon;
            if (eqrvState.subTab === 'vs_self') renderEqrvTab();
            else loadAndRenderEqrvTab(false);
        });
    });
    document.getElementById('eqrv-gd-metric')?.addEventListener('change', (e) => {
        eqrvState.selectedMetric = (e.currentTarget as HTMLSelectElement).value as EqrvMetricKey;
        renderEqrvTab();
    });
    container.querySelectorAll('.eqrv-self-row').forEach(row => {
        row.addEventListener('click', (e) => {
            eqrvState.selectedMetric = (e.currentTarget as HTMLElement).dataset.metric as EqrvMetricKey;
            renderEqrvTab();
        });
    });
    container.querySelectorAll('.eqrv-peer-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.ticker;
            if (tk) loadSecData(tk);
        });
    });
}


// ==========================================
// --- 3. MODUŁ BETA (HISTORICAL BETA) ---
// ==========================================

const betaState = {
    loading: false,
    loadedTicker: null as string | null,
    data: null as any,
    benchmark: '^GSPC',
    range: '2Y' as '6M' | '1Y' | '2Y' | '3Y' | '5Y',
    interval: '1wk' as '1d' | '1wk' | '1mo',
    winsorize: false
};
let betaScatterChartInstance: any = null;
let betaCompareChartInstance: any = null;

async function loadAndRenderBetaTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderBetaTab();
        return;
    }
    const tk = currentLoadedTicker.toUpperCase();
    if (
        !forceRefresh &&
        betaState.loadedTicker === tk &&
        betaState.data?.benchmark === betaState.benchmark &&
        betaState.data?.range === betaState.range &&
        betaState.data?.interval === betaState.interval &&
        betaState.data?.winsorize === betaState.winsorize
    ) {
        renderBetaTab();
        return;
    }

    betaState.loading = true;
    renderBetaTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getBetaData
            ? await api.getBetaData({
                  ticker: tk,
                  benchmark: betaState.benchmark,
                  range: betaState.range,
                  interval: betaState.interval,
                  winsorize: betaState.winsorize,
                  forceRefresh
              })
            : null;
        if (currentLoadedTicker?.toUpperCase() === tk) {
            betaState.data = res;
            betaState.loadedTicker = tk;
        }
    } catch (err) {
        console.error('Błąd ładowania BETA:', err);
    } finally {
        betaState.loading = false;
        if (currentMainTab === 'beta') renderBetaTab();
    }
}

function renderBetaTab() {
    const container = document.getElementById('beta-container');
    if (!container) return;

    if (betaScatterChartInstance) { betaScatterChartInstance.destroy(); betaScatterChartInstance = null; }
    if (betaCompareChartInstance) { betaCompareChartInstance.destroy(); betaCompareChartInstance = null; }

    if (!currentLoadedTicker) {
        container.innerHTML = `<div style="text-align:center; padding:60px 20px; color:var(--text-secondary);">Wybierz spółkę, aby uruchomić analizę Historical Beta (BETA).</div>`;
        return;
    }

    if (betaState.loading) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:60px 20px; text-align:center; color:var(--text-secondary);"><i class="fa-solid fa-circle-notch fa-spin" style="margin-right:8px;"></i>Obliczanie regresji BETA (${escapeWeiHtml(currentLoadedTicker)} vs ${escapeWeiHtml(betaState.benchmark)})...</div>`;
        return;
    }

    const d = betaState.data;
    if (!d || d.error) {
        container.innerHTML = `${getWeiCSS()}<div class="wei-shell" style="padding:48px 20px; text-align:center; color:#FF5252;">${escapeWeiHtml(d?.error || 'Brak danych BETA.')}</div>`;
        return;
    }

    const s = d.stats;
    const eqLabel = `Y = ${s.rawBeta.toFixed(3)} X ${s.alpha >= 0 ? '+' : '-'} ${Math.abs(s.alpha).toFixed(3)}`;

    const benchmarks = [
        { sym: '^GSPC', label: 'SPX Index (S&P 500)' },
        { sym: '^IXIC', label: 'NDX / NASDAQ Comp' },
        { sym: '^DJI',  label: 'DJI (Dow Jones)' },
        { sym: '^RUT',  label: 'RUT (Russell 2000)' },
        { sym: 'WIG20.WA', label: 'WIG20 (GPW)' },
        { sym: '^GDAXI', label: 'DAX (Germany)' }
    ];

    const ranges: (typeof betaState.range)[] = ['6M', '1Y', '2Y', '3Y', '5Y'];

    const statRows: [string, string][] = [
        ['Raw BETA', s.rawBeta.toFixed(3)],
        ['Adjusted BETA', s.adjustedBeta.toFixed(3)],
        ['ALPHA (Intercept)', s.alpha.toFixed(3)],
        ['R^2 (Correlation^2)', s.rSquared.toFixed(3)],
        ['R (Correlation)', s.r.toFixed(3)],
        ['Std Dev of Error', s.stdDevError.toFixed(3)],
        ['Std Error of ALPHA', s.stdErrorAlpha.toFixed(3)],
        ['Std Error of BETA', s.stdErrorBeta.toFixed(3)],
        ['t-Test', s.tTest.toFixed(3)],
        ['Significance (p-val)', s.significance.toFixed(4)],
        ['Last T-Value', s.lastTValue.toFixed(3)],
        ['Last P-Value', s.lastPValue.toFixed(3)],
        ['Number of Points', String(s.numberOfPoints)],
        ['Last Spread', s.lastSpread.toFixed(2)],
        ['Last Ratio', s.lastRatio != null ? s.lastRatio.toFixed(4) : '—']
    ];

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(d.ticker)} · BETA · Historical Beta (${escapeWeiHtml(d.startDate)} – ${escapeWeiHtml(d.endDate)})</span>
                <button id="beta-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right:4px;"></i>Odśwież
                </button>
            </div>

            <div class="wei-toolbar">
                <div style="display:inline-flex; align-items:center; gap:6px;">
                    <span class="wei-dim">Relative Index:</span>
                    <select id="beta-bench-sel" class="wei-select">
                        ${benchmarks.map(b => `<option value="${b.sym}" ${betaState.benchmark === b.sym ? 'selected' : ''}>${b.label}</option>`).join('')}
                    </select>
                </div>

                <div style="display:inline-flex; align-items:center; gap:6px;">
                    <span class="wei-dim">Period:</span>
                    <select id="beta-interval-sel" class="wei-select">
                        <option value="1d" ${betaState.interval === '1d' ? 'selected' : ''}>Daily</option>
                        <option value="1wk" ${betaState.interval === '1wk' ? 'selected' : ''}>Weekly</option>
                        <option value="1mo" ${betaState.interval === '1mo' ? 'selected' : ''}>Monthly</option>
                    </select>
                </div>

                <div style="display:inline-flex; gap:4px;">
                    ${ranges.map(r => `
                        <button class="toggle-btn beta-range-btn ${betaState.range === r ? 'active' : ''}" data-range="${r}" style="font-size:11px; padding:3px 8px;">${r}</button>
                    `).join('')}
                </div>

                <label style="margin-left:8px;">
                    <input type="checkbox" id="beta-wins-chk" ${betaState.winsorize ? 'checked' : ''} />
                    Winsorize 2 Std Dev
                </label>

                <span style="margin-left:auto; color:#FFB300; font-weight:700; font-size:12px;">${eqLabel}</span>
            </div>

            <!-- Główny panel: Scatter + Regression (lewo) | Statistics Table (prawo) -->
            <div style="display:grid; grid-template-columns: minmax(380px, 1.45fr) minmax(260px, 0.85fr); gap:12px; padding:12px; align-items:stretch;">
                <div style="display:flex; flex-direction:column; gap:12px;">
                    <div style="height:310px; position:relative; background:rgba(0,0,0,0.28); border:1px solid var(--border-color); border-radius:5px; padding:8px;">
                        <canvas id="beta-scatter-chart"></canvas>
                    </div>
                    <div style="height:175px; position:relative; background:rgba(0,0,0,0.28); border:1px solid var(--border-color); border-radius:5px; padding:8px;">
                        <canvas id="beta-compare-chart"></canvas>
                    </div>
                </div>

                <div style="border:1px solid var(--border-color); border-radius:5px; overflow:hidden; display:flex; flex-direction:column;">
                    <div style="padding:7px 10px; background:rgba(150,150,150,0.08); border-bottom:1px solid var(--border-color); font-size:11.5px;">
                        <div><strong style="color:#38bdf8;">Y = ${escapeWeiHtml(d.companyName)}</strong></div>
                        <div><strong style="color:#FFB300;">X = ${escapeWeiHtml(d.benchmarkName)}</strong></div>
                    </div>
                    <table class="wei-table">
                        <thead>
                            <tr>
                                <th class="left">Linear Beta</th>
                                <th>Range 1</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${statRows.map(([lbl, val]) => `
                                <tr class="wei-row">
                                    <td class="left" style="color:#FFB300;">${lbl}</td>
                                    <td style="font-weight:700; color:#e2e8f0;">${val}</td>
                                </tr>
                            `).join('')}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    `;

    // 1. Wykres rozrzutu (Scatter) + linia regresji OLS
    const sCtx = document.getElementById('beta-scatter-chart') as HTMLCanvasElement | null;
    if (sCtx) {
        betaScatterChartInstance = new Chart(sCtx, {
            type: 'scatter',
            data: {
                datasets: [
                    {
                        label: `${d.ticker} vs ${d.benchmark} (%)`,
                        data: d.points,
                        backgroundColor: '#f59e0b',
                        borderColor: '#fbbf24',
                        pointStyle: 'rectRot',
                        pointRadius: 3.8
                    },
                    {
                        type: 'line',
                        label: eqLabel,
                        data: d.regressionLine,
                        borderColor: '#ef4444',
                        borderWidth: 2.2,
                        pointRadius: 0,
                        fill: false
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 11 } } },
                    tooltip: {
                        callbacks: {
                            label: (c: any) => {
                                const pt = c.raw;
                                if (pt?.date) {
                                    return `${pt.date}: ${d.benchmark} ${pt.x.toFixed(2)}% | ${d.ticker} ${pt.y.toFixed(2)}%`;
                                }
                                return `${c.dataset.label}`;
                            }
                        }
                    }
                },
                scales: {
                    x: {
                        title: { display: true, text: `${d.benchmark} Return (%)`, color: '#94a3b8', font: { size: 11 } },
                        grid: { color: 'rgba(150,150,150,0.14)' },
                        ticks: { color: '#94a3b8' }
                    },
                    y: {
                        title: { display: true, text: `${d.ticker} Return (%)`, color: '#94a3b8', font: { size: 11 } },
                        grid: { color: 'rgba(150,150,150,0.14)' },
                        ticks: { color: '#94a3b8' }
                    }
                }
            }
        });
    }

    // 2. Dolny wykres porównawczy cen (Stock vs Benchmark na dwóch osiach Y)
    const cCtx = document.getElementById('beta-compare-chart') as HTMLCanvasElement | null;
    if (cCtx && d.history?.dates?.length > 0) {
        betaCompareChartInstance = new Chart(cCtx, {
            type: 'line',
            data: {
                labels: d.history.dates,
                datasets: [
                    {
                        label: d.ticker,
                        data: d.history.stockPrices,
                        borderColor: '#f59e0b',
                        borderWidth: 1.6,
                        pointRadius: 0,
                        yAxisID: 'yStock'
                    },
                    {
                        label: d.benchmark,
                        data: d.history.benchPrices,
                        borderColor: '#94a3b8',
                        borderWidth: 1.4,
                        pointRadius: 0,
                        yAxisID: 'yBench'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: { legend: { position: 'top', labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 10.5 } } } },
                scales: {
                    x: { grid: { display: false }, ticks: { maxTicksLimit: 8, color: '#94a3b8', font: { size: 10 } } },
                    yStock: { position: 'left', grid: { color: 'rgba(150,150,150,0.1)' }, ticks: { color: '#f59e0b', font: { size: 10 } } },
                    yBench: { position: 'right', grid: { display: false }, ticks: { color: '#94a3b8', font: { size: 10 } } }
                }
            }
        });
    }

    document.getElementById('beta-refresh-btn')?.addEventListener('click', () => loadAndRenderBetaTab(true));
    document.getElementById('beta-bench-sel')?.addEventListener('change', (e) => {
        betaState.benchmark = (e.currentTarget as HTMLSelectElement).value;
        loadAndRenderBetaTab(false);
    });
    document.getElementById('beta-interval-sel')?.addEventListener('change', (e) => {
        betaState.interval = (e.currentTarget as HTMLSelectElement).value as any;
        loadAndRenderBetaTab(false);
    });
    document.getElementById('beta-wins-chk')?.addEventListener('change', (e) => {
        betaState.winsorize = (e.currentTarget as HTMLInputElement).checked;
        loadAndRenderBetaTab(false);
    });
    container.querySelectorAll('.beta-range-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            betaState.range = (e.currentTarget as HTMLElement).dataset.range as any;
            loadAndRenderBetaTab(false);
        });
    });
}



// ==========================================
// --- MODUŁ IP (INVESTOR PROFILE / 13F) ---
// ==========================================

const IP_QUICK_INVESTORS = [
    { cik: '0001067983', label: 'Berkshire Hathaway' },
    { cik: '0001336528', label: 'Pershing Square' },
    { cik: '0001037389', label: 'Renaissance Tech' },
    { cik: '0001649339', label: 'Scion (Burry)' },
    { cik: '0001350694', label: 'Bridgewater' },
    { cik: '0001536411', label: 'Duquesne' },
    { cik: '0001423053', label: 'Citadel' },
    { cik: '0001697748', label: 'ARK Invest' }
];

const IP_PALETTE = [
    '#38bdf8', '#c084fc', '#f472b6', '#fb923c', '#facc15',
    '#4ade80', '#2dd4bf', '#60a5fa', '#a78bfa', '#94a3b8'
];

const ipState = {
    selectedCik: '0001067983', // Domyślnie Berkshire Hathaway
    loading: false,
    data: null as any,
    subTab: 'summary' as 'summary' | 'holdings',
    breakdownMode: 'sector' as 'sector' | 'cap',
    quarters: 6,

    // Wyszukiwarka funduszy
    investorQuery: '',
    searchResults: [] as any[],
    searchOpen: false,

    // Filtry zakładki Holdings (lewy panel jak na screenie Bloomberga)
    showFilters: true,
    filterActivities: new Set<string>(),
    filterSectors: new Set<string>(),
    filterIndustries: new Set<string>(),
    includeOptions: true,
    holdingSearch: '',
    sortBy: 'mv' as 'ticker' | 'issuer' | 'mv' | 'pctPort' | 'mvDelta' | 'shares' | 'sharesDeltaPct',
    sortDir: 'desc' as 'asc' | 'desc',
    displayLimit: 100
};

let ipHistoryChartInstance: any = null;
let ipSearchDebounce: ReturnType<typeof setTimeout> | null = null;

async function loadAndRenderIpTab(forceRefresh = false, cikOverride?: string) {
    if (cikOverride) {
        ipState.selectedCik = cikOverride;
        ipState.filterActivities.clear();
        ipState.filterSectors.clear();
        ipState.filterIndustries.clear();
        ipState.holdingSearch = '';
        ipState.displayLimit = 100;
    }

    if (!forceRefresh && ipState.data && ipState.data.cik === ipState.selectedCik && !ipState.data.error) {
        renderIpTab();
        return;
    }

    ipState.loading = true;
    renderIpTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getInvestorProfile
            ? await api.getInvestorProfile({
                  cik: ipState.selectedCik,
                  quarters: ipState.quarters,
                  forceRefresh
              })
            : { error: 'Brak podpiętego API getInvestorProfile w preload.ts.' };

        ipState.data = res;
    } catch (err: any) {
        ipState.data = { error: err?.message || 'Błąd ładowania Investor Profile.' };
    } finally {
        ipState.loading = false;
        if (currentMainTab === 'ip') renderIpTab();
    }
}

function formatIpUsd(val: number | null | undefined, signed = false): string {
    if (val == null || !Number.isFinite(val)) return '—';
    const sign = val < 0 ? '-' : (signed && val > 0 ? '+' : '');
    const abs = Math.abs(val);
    if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
    if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
    return `${sign}$${abs.toFixed(0)}`;
}

function buildIpAboutText(d: any): string {
    const topSectors: any[] = (d.sectorBreakdown || []).slice(0, 2);
    const topCaps: any[] = (d.capBreakdown || []).slice(0, 2);
    const topHoldings: any[] = (d.holdings || []).filter((h: any) => h.activity !== 'Sell Off').slice(0, 3);

    const p1 = `${d.name} is an institutional ${d.instType.toLowerCase()} with total reported 13F equity assets of ${formatIpUsd(d.totalMvUsd)} invested across ${d.holdingsCount.toLocaleString('en-US')} positions (as of ${d.reportDate}).`;

    const p2 = topSectors.length > 0
        ? `By industry sector, its largest current exposures are in ${topSectors
              .map(s => `${s.name} (${s.pctPort.toFixed(1)}%)`)
              .join(' and ')}.`
        : '';

    const p3 = topCaps.length > 0
        ? `By market capitalization, its largest exposures are in ${topCaps
              .map(c => `${c.name} (${c.pctPort.toFixed(1)}%)`)
              .join(' and ')} equities.`
        : '';

    const p4 = topHoldings.length > 0
        ? `Top equity holdings include ${topHoldings
              .map(h => `${h.ticker || h.issuer} (${h.pctPort.toFixed(1)}%)`)
              .join(', ')}.`
        : '';

    return [p1, p2, p3, p4]
        .filter(Boolean)
        .map(p => `<p style="margin: 0 0 12px 0; color: #FFB300; line-height: 1.5; font-size: 12.5px;">${escapeWeiHtml(p)}</p>`)
        .join('');
}

function renderIpHistoryChart(d: any) {
    if (ipHistoryChartInstance) {
        ipHistoryChartInstance.destroy();
        ipHistoryChartInstance = null;
    }

    const ctx = document.getElementById('ip-history-chart') as HTMLCanvasElement | null;
    const history: any[] = d?.history || [];
    if (!ctx || history.length === 0) return;

    const labels = history.map(h => h.quarter);
    const isSector = ipState.breakdownMode === 'sector';
    const breakdownList: any[] = isSector ? (d.sectorBreakdown || []) : (d.capBreakdown || []);
    const topKeys = breakdownList.slice(0, 7).map(b => b.name);

    const barDatasets: any[] = topKeys.map((key, idx) => ({
        type: 'bar',
        label: key,
        data: history.map(h => (isSector ? h.sectorPcts?.[key] : h.capPcts?.[key]) ?? 0),
        backgroundColor: IP_PALETTE[idx % IP_PALETTE.length],
        stack: 'port',
        yAxisID: 'yPct',
        order: 2
    }));

    // Pozostałe kategorie zgrupowane jako "Other"
    if (breakdownList.length > 7) {
        barDatasets.push({
            type: 'bar',
            label: 'Other',
            data: history.map(h => {
                const map = isSector ? (h.sectorPcts || {}) : (h.capPcts || {});
                let sum = 0;
                for (const [k, v] of Object.entries(map)) {
                    if (!topKeys.includes(k)) sum += Number(v) || 0;
                }
                return Number(sum.toFixed(2));
            }),
            backgroundColor: '#475569',
            stack: 'port',
            yAxisID: 'yPct',
            order: 2
        });
    }

    const lineDataset = {
        type: 'line',
        label: 'Total Equity Assets ($B)',
        data: history.map(h => Number((h.totalMvUsd / 1e9).toFixed(2))),
        borderColor: '#ffffff',
        backgroundColor: '#ffffff',
        borderWidth: 2.2,
        pointRadius: 3,
        tension: 0.15,
        yAxisID: 'yAssets',
        order: 1
    };

    ipHistoryChartInstance = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: [lineDataset, ...barDatasets]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: {
                    position: 'right',
                    labels: { color: '#cbd5e1', boxWidth: 10, font: { size: 10.5 } }
                },
                tooltip: {
                    callbacks: {
                        label: (c: any) => {
                            if (c.dataset.yAxisID === 'yAssets') {
                                return `${c.dataset.label}: $${Number(c.parsed.y).toFixed(2)}B`;
                            }
                            return `${c.dataset.label}: ${Number(c.parsed.y).toFixed(1)}%`;
                        }
                    }
                }
            },
            scales: {
                x: {
                    stacked: true,
                    grid: { display: false },
                    ticks: { color: '#94a3b8', font: { size: 10.5 } }
                },
                yPct: {
                    stacked: true,
                    position: 'left',
                    min: 0,
                    max: 100,
                    title: { display: true, text: '% Port', color: '#94a3b8', font: { size: 10.5 } },
                    grid: { color: 'rgba(150,150,150,0.12)' },
                    ticks: { color: '#94a3b8', font: { size: 10 }, callback: (v: any) => `${v}%` }
                },
                yAssets: {
                    position: 'right',
                    title: { display: true, text: 'Total Equity Assets ($B)', color: '#e2e8f0', font: { size: 10.5 } },
                    grid: { drawOnChartArea: false },
                    ticks: { color: '#e2e8f0', font: { size: 10 }, callback: (v: any) => `$${v}B` }
                }
            }
        }
    });
}

function renderIpTab() {
    const container = document.getElementById('ip-container');
    if (!container) return;

    if (ipHistoryChartInstance) {
        ipHistoryChartInstance.destroy();
        ipHistoryChartInstance = null;
    }

    const d = ipState.data;

    const searchDropdownHtml =
        ipState.searchOpen && ipState.searchResults.length > 0
            ? `<div id="ip-search-dropdown" style="position:absolute; top:100%; left:0; width:390px; max-width:90vw; max-height:280px; overflow-y:auto; background:#111622; border:1px solid #d97706; border-radius:4px; z-index:999; box-shadow:0 10px 28px rgba(0,0,0,0.6);">
                   ${ipState.searchResults
                       .map(
                           r => `
                       <div class="ip-search-opt" data-cik="${escapeWeiHtml(r.cik)}"
                           style="padding:7px 10px; cursor:pointer; border-bottom:1px solid rgba(150,150,150,0.12); display:flex; justify-content:space-between; gap:8px;">
                           <div>
                               <div style="color:#FFB300; font-weight:700; font-size:12px;">${escapeWeiHtml(r.name)}</div>
                               <div style="color:#94a3b8; font-size:10.5px;">${escapeWeiHtml(r.manager || r.instType)}</div>
                           </div>
                           <span style="color:#64748b; font-size:10.5px; white-space:nowrap;">CIK ${escapeWeiHtml(r.cik)}</span>
                       </div>`
                       )
                       .join('')}
               </div>`
            : '';

    const quickChipsHtml = IP_QUICK_INVESTORS.map(inv => `
        <button class="toggle-btn ip-quick-btn ${ipState.selectedCik === inv.cik ? 'active' : ''}" data-cik="${inv.cik}"
            style="font-size:11px; padding:3px 8px;">
            ${escapeWeiHtml(inv.label)}
        </button>
    `).join('');

    let mainBodyHtml = '';

    if (ipState.loading) {
        mainBodyHtml = `
            <div style="padding: 64px 20px; text-align: center; color: var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="font-size: 20px; margin-bottom: 10px; display: block; color: #FFB300;"></i>
                Pobieranie raportów SEC 13F-HR, mapowanie CUSIP → Ticker i sektorów...
            </div>`;
    } else if (!d || d.error) {
        mainBodyHtml = `
            <div style="padding: 48px 20px; text-align: center; color: #FF5252;">
                ${escapeWeiHtml(d?.error || 'Nie udało się załadować profilu inwestora.')}
            </div>`;
    } else if (ipState.subTab === 'summary') {
        const activeBreakdown: any[] = ipState.breakdownMode === 'sector' ? (d.sectorBreakdown || []) : (d.capBreakdown || []);

        mainBodyHtml = `
            <!-- Pasek metadanych funduszu (jak górna część 1. screena Bloomberga) -->
            <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:8px 18px; padding:10px 14px; border-bottom:1px solid var(--border-color); font-size:12px; background:rgba(150,150,150,0.03);">
                <div style="display:flex; flex-direction:column; gap:4px;">
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Total Equity Assets</span><strong style="color:#e2e8f0;">${formatIpUsd(d.totalMvUsd)}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Holdings</span><strong style="color:#e2e8f0;">${d.holdingsCount.toLocaleString('en-US')}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Report Period</span><strong style="color:#e2e8f0;">${escapeWeiHtml(d.quarterLabel)} (${escapeWeiHtml(d.reportDate)})</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Filing Date</span><strong style="color:#e2e8f0;">${escapeWeiHtml(d.filingDate)}</strong></div>
                </div>
                <div style="display:flex; flex-direction:column; gap:4px;">
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Inst Type</span><strong style="color:#e2e8f0;">${escapeWeiHtml(d.instType)}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Management Style</span><strong style="color:#e2e8f0;">${escapeWeiHtml(d.style)}</strong></div>
                    <div style="display:flex; justify-content:space-between;"><span class="wei-dim">Filer Type</span><strong style="color:#e2e8f0;">${escapeWeiHtml(d.filerType)} · CIK ${escapeWeiHtml(d.cik)}</strong></div>
                    ${d.manager ? `<div style="display:flex; justify-content:space-between;"><span class="wei-dim">Manager</span><strong style="color:#FFB300;">${escapeWeiHtml(d.manager)}</strong></div>` : ''}
                </div>
                <div style="display:flex; flex-direction:column; gap:4px;">
                    <div style="display:flex; justify-content:space-between; gap:8px;"><span class="wei-dim">Address</span><span style="color:#e2e8f0; text-align:right;">${escapeWeiHtml(d.address)}</span></div>
                    <div style="display:flex; justify-content:space-between; gap:8px;">
                        <span class="wei-dim">SEC Filing</span>
                        <button id="ip-open-sec-btn" style="background:none; border:none; color:#60a5fa; cursor:pointer; padding:0; font-size:12px;">Open 13F-HR Index ↗</button>
                    </div>
                </div>
            </div>

            <!-- Dwukolumnowy układ Summary: About (lewo) | Historical Breakdown + Tabela (prawo) -->
            <div style="display:grid; grid-template-columns: minmax(260px, 0.85fr) minmax(380px, 1.45fr); gap:14px; padding:14px; align-items:start;">
                <div style="border:1px solid var(--border-color); border-radius:5px; padding:12px 14px; background:rgba(0,0,0,0.2);">
                    <div style="font-size:13px; font-weight:700; color:#e2e8f0; border-bottom:1px solid var(--border-color); padding-bottom:6px; margin-bottom:10px;">About</div>
                    ${buildIpAboutText(d)}
                </div>

                <div style="display:flex; flex-direction:column; gap:12px;">
                    <div style="border:1px solid var(--border-color); border-radius:5px; padding:10px 12px; background:rgba(0,0,0,0.2);">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; flex-wrap:wrap; gap:8px;">
                            <strong style="font-size:13px; color:#e2e8f0;">Historical Breakdown</strong>
                            <div style="display:flex; gap:8px; align-items:center; font-size:12px;">
                                <span class="wei-dim">Breakdown by:</span>
                                <button class="toggle-btn ip-bd-btn ${ipState.breakdownMode === 'sector' ? 'active' : ''}" data-bd="sector" style="font-size:11px; padding:3px 9px;">Sector</button>
                                <button class="toggle-btn ip-bd-btn ${ipState.breakdownMode === 'cap' ? 'active' : ''}" data-bd="cap" style="font-size:11px; padding:3px 9px;">Market Cap</button>
                            </div>
                        </div>
                        <div style="height:220px; position:relative;">
                            <canvas id="ip-history-chart"></canvas>
                        </div>
                    </div>

                    <div style="border:1px solid var(--border-color); border-radius:5px; overflow:hidden;">
                        <table class="wei-table">
                            <thead>
                                <tr>
                                    <th class="left">${ipState.breakdownMode === 'sector' ? 'Sector' : 'Market Cap'}</th>
                                    <th>%Port</th>
                                    <th>MV ▼</th>
                                    <th>MV Δ (QoQ)</th>
                                    <th># Sec</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${activeBreakdown
                                    .map(b => {
                                        const dCls = b.mvDelta == null ? 'wei-dim' : b.mvDelta >= 0 ? 'wei-pos' : 'wei-neg';
                                        return `
                                            <tr class="wei-row ip-summary-bd-row" data-bd-name="${escapeWeiHtml(b.name)}" title="Kliknij, aby przefiltrować Holdings">
                                                <td class="left wei-idx-name">${escapeWeiHtml(b.name)}</td>
                                                <td style="color:#e2e8f0; font-weight:600;">${b.pctPort.toFixed(1)}%</td>
                                                <td style="color:#FFB300; font-weight:600;">${formatIpUsd(b.mv)}</td>
                                                <td class="${dCls}">${formatIpUsd(b.mvDelta, true)}</td>
                                                <td style="color:#FFB300;">${b.count}</td>
                                            </tr>`;
                                    })
                                    .join('')}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        `;
    } else {
        // --- ZAKŁADKA HOLDINGS (jak na 2. screenie Bloomberga) ---
        const allHoldings: any[] = d.holdings || [];
        const q = ipState.holdingSearch.trim().toLowerCase();

        const filtered = allHoldings.filter(h => {
            if (!ipState.includeOptions && h.putCall !== 'SH') return false;
            if (ipState.filterActivities.size > 0 && !ipState.filterActivities.has(h.activity)) return false;
            if (ipState.filterSectors.size > 0 && !ipState.filterSectors.has(h.sector)) return false;
            if (ipState.filterIndustries.size > 0 && !ipState.filterIndustries.has(h.industry)) return false;
            if (q && !`${h.ticker || ''} ${h.issuer} ${h.cusip} ${h.sector}`.toLowerCase().includes(q)) return false;
            return true;
        });

        const dir = ipState.sortDir === 'asc' ? 1 : -1;
        const sk = ipState.sortBy;
        filtered.sort((a, b) => {
            const va = a[sk];
            const vb = b[sk];
            if (va == null && vb == null) return 0;
            if (va == null) return 1;
            if (vb == null) return -1;
            if (typeof va === 'string' && typeof vb === 'string') return va.localeCompare(vb) * dir;
            return (Number(va) - Number(vb)) * dir;
        });

        const filteredMv = filtered.reduce((s, h) => s + (h.mv || 0), 0);
        const filteredMvDelta = filtered.reduce((s, h) => s + (h.mvDelta || 0), 0);
        const filteredPctPort = d.totalMvUsd > 0 ? (filteredMv / d.totalMvUsd) * 100 : 0;

        const arrow = (k: string) => (ipState.sortBy === k ? (ipState.sortDir === 'asc' ? ' ▲' : ' ▼') : '');
        const actBadge = (act: string) => {
            const map: Record<string, { bg: string; fg: string }> = {
                'New Buy':   { bg: 'rgba(56,189,248,0.2)',  fg: '#38bdf8' },
                'Increased': { bg: 'rgba(60,216,89,0.2)',   fg: '#3CD859' },
                'Decreased': { bg: 'rgba(255,179,0,0.2)',   fg: '#FFB300' },
                'Static':    { bg: 'rgba(148,163,184,0.16)', fg: '#94a3b8' },
                'Sell Off':  { bg: 'rgba(255,82,82,0.2)',   fg: '#FF5252' }
            };
            const st = map[act] || map['Static'];
            return `<span style="background:${st.bg}; color:${st.fg}; padding:1px 6px; border-radius:3px; font-size:10px; font-weight:700;">${act}</span>`;
        };

        const actItems = [
            { key: 'Increased', label: 'Increased Holdings', val: `${d.activityPct.increased.toFixed(1)}%` },
            { key: 'Decreased', label: 'Decreased Holdings', val: `${d.activityPct.decreased.toFixed(1)}%` },
            { key: 'New Buy',   label: 'New Buys',           val: `${d.activityPct.newBuy.toFixed(1)}%` },
            { key: 'Static',    label: 'Static Holdings',    val: `${d.activityPct.static.toFixed(1)}%` },
            { key: 'Sell Off',  label: 'Sell Offs',          val: `${d.activityPct.soldOutCount} pos.` }
        ];

        const hasActiveFilters =
            ipState.filterActivities.size > 0 ||
            ipState.filterSectors.size > 0 ||
            ipState.filterIndustries.size > 0 ||
            !ipState.includeOptions;

        const leftFiltersHtml = ipState.showFilters
            ? `<div style="border-right:1px solid var(--border-color); padding:10px; display:flex; flex-direction:column; gap:12px; font-size:11.5px; background:rgba(150,150,150,0.03); max-height:74vh; overflow-y:auto;">
                   <div style="display:flex; justify-content:space-between; align-items:center;">
                       <strong style="color:#e2e8f0;">Filters</strong>
                       ${hasActiveFilters ? `<button id="ip-clear-filters" style="background:none; border:none; color:#60a5fa; cursor:pointer; font-size:11px; padding:0;">Clear all</button>` : ''}
                   </div>

                   <label style="display:flex; align-items:center; gap:6px; cursor:pointer; color:#cbd5e1;">
                       <input type="checkbox" id="ip-chk-options" ${ipState.includeOptions ? 'checked' : ''} />
                       Include CALL / PUT options
                   </label>

                   <div>
                       <div style="font-weight:700; color:#e2e8f0; margin-bottom:5px;">▾ Activity</div>
                       ${actItems
                           .map(
                               it => `
                           <label style="display:flex; justify-content:space-between; align-items:center; padding:2px 0; cursor:pointer;">
                               <span style="display:inline-flex; align-items:center; gap:6px; color:#FFB300;">
                                   <input type="checkbox" class="ip-flt-act" data-val="${it.key}" ${ipState.filterActivities.has(it.key) ? 'checked' : ''} />
                                   ${it.label}
                               </span>
                               <span class="wei-dim">${it.val}</span>
                           </label>`
                           )
                           .join('')}
                   </div>

                   <div>
                       <div style="font-weight:700; color:#e2e8f0; margin-bottom:5px;">▾ Sector</div>
                       ${(d.sectorBreakdown || [])
                           .slice(0, 12)
                           .map(
                               (s: any) => `
                           <label style="display:flex; justify-content:space-between; align-items:center; padding:2px 0; cursor:pointer; gap:6px;">
                               <span style="display:inline-flex; align-items:center; gap:6px; color:#FFB300; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                                   <input type="checkbox" class="ip-flt-sec" data-val="${escapeWeiHtml(s.name)}" ${ipState.filterSectors.has(s.name) ? 'checked' : ''} />
                                   ${escapeWeiHtml(s.name)}
                               </span>
                               <span class="wei-dim">${s.pctPort.toFixed(1)}%</span>
                           </label>`
                           )
                           .join('')}
                   </div>

                   <div>
                       <div style="font-weight:700; color:#e2e8f0; margin-bottom:5px;">▾ Top Industries</div>
                       ${(d.industryBreakdown || [])
                           .slice(0, 8)
                           .map(
                               (ind: any) => `
                           <label style="display:flex; justify-content:space-between; align-items:center; padding:2px 0; cursor:pointer; gap:6px;">
                               <span style="display:inline-flex; align-items:center; gap:6px; color:#FFB300; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;" title="${escapeWeiHtml(ind.name)}">
                                   <input type="checkbox" class="ip-flt-ind" data-val="${escapeWeiHtml(ind.name)}" ${ipState.filterIndustries.has(ind.name) ? 'checked' : ''} />
                                   ${escapeWeiHtml(ind.name)}
                               </span>
                               <span class="wei-dim">${ind.pctPort.toFixed(1)}%</span>
                           </label>`
                           )
                           .join('')}
                   </div>
               </div>`
            : '';

        const visibleRows = filtered.slice(0, ipState.displayLimit);

        mainBodyHtml = `
            <div style="display:grid; grid-template-columns: ${ipState.showFilters ? '235px minmax(0,1fr)' : '1fr'}; align-items:start;">
                ${leftFiltersHtml}
                <div style="display:flex; flex-direction:column;">
                    <!-- Pasek KPI nad tabelą Holdings -->
                    <div class="wei-toolbar" style="justify-content:space-between; font-size:12px;">
                        <div style="display:flex; gap:14px; align-items:center; flex-wrap:wrap;">
                            <button id="ip-toggle-filters" class="toggle-btn" style="font-size:11px; padding:3px 8px;">
                                ${ipState.showFilters ? '« Hide Filters' : '» Show Filters'}
                            </button>
                            <span>MV <strong style="color:#FFB300;">${formatIpUsd(filteredMv)}</strong></span>
                            <span>MV Δ vs Prev <strong class="${filteredMvDelta >= 0 ? 'wei-pos' : 'wei-neg'}">${formatIpUsd(filteredMvDelta, true)}</strong></span>
                            <span># Sec <strong>${filtered.length.toLocaleString('en-US')}</strong></span>
                            <span>%Port <strong>${filteredPctPort.toFixed(1)}%</strong></span>
                        </div>
                        <input id="ip-holdings-search" type="text" value="${escapeWeiHtml(ipState.holdingSearch)}"
                            placeholder="Filtruj ticker / spółkę..."
                            style="padding:4px 8px; border-radius:4px; border:1px solid var(--border-color); background:#141824; color:#e2e8f0; font-size:11.5px; width:190px; outline:none;" />
                    </div>

                    <div style="overflow-x:auto; max-height:70vh; overflow-y:auto;">
                        <table class="wei-table">
                            <thead style="position:sticky; top:0; z-index:2;">
                                <tr>
                                    <th class="left" style="width:42px;">#</th>
                                    <th class="left ip-sort-th" data-sort="ticker" style="cursor:pointer;">Ticker${arrow('ticker')}</th>
                                    <th class="left ip-sort-th" data-sort="issuer" style="cursor:pointer;">Security${arrow('issuer')}</th>
                                    <th class="left">Activity</th>
                                    <th class="ip-sort-th" data-sort="mv" style="cursor:pointer;">MV${arrow('mv')}</th>
                                    <th class="ip-sort-th" data-sort="pctPort" style="cursor:pointer;">%Port${arrow('pctPort')}</th>
                                    <th class="ip-sort-th" data-sort="mvDelta" style="cursor:pointer;">MV Δ vs Prev${arrow('mvDelta')}</th>
                                    <th class="ip-sort-th" data-sort="shares" style="cursor:pointer;">Shares${arrow('shares')}</th>
                                    <th class="ip-sort-th" data-sort="sharesDeltaPct" style="cursor:pointer;">Shrs Δ%${arrow('sharesDeltaPct')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${visibleRows.length === 0
                                    ? `<tr><td colspan="9" style="text-align:center; padding:36px;" class="wei-dim">Brak pozycji spełniających wybrane filtry.</td></tr>`
                                    : visibleRows
                                          .map((h, i) => {
                                              const mvCls = h.mvDelta == null ? 'wei-dim' : h.mvDelta >= 0 ? 'wei-pos' : 'wei-neg';
                                              const shCls = h.sharesDeltaPct == null ? 'wei-dim' : h.sharesDeltaPct >= 0 ? 'wei-pos' : 'wei-neg';
                                              const optTag = h.putCall !== 'SH'
                                                  ? `<span style="background:rgba(168,85,247,0.22); color:#c084fc; font-size:9.5px; font-weight:700; padding:1px 4px; border-radius:3px; margin-left:4px;">${h.putCall}</span>`
                                                  : '';

                                              return `
                                                <tr class="wei-row ${h.ticker ? 'ip-holding-row' : ''}" data-ticker="${escapeWeiHtml(h.ticker || '')}"
                                                    style="${h.ticker ? 'cursor:pointer;' : 'cursor:default;'}">
                                                    <td class="left wei-dim">${i + 1})</td>
                                                    <td class="left">
                                                        ${h.ticker
                                                            ? `<span style="color:#FFB300; font-weight:700;">${escapeWeiHtml(h.ticker)}</span>`
                                                            : `<span class="wei-dim" style="font-size:10.5px;">${escapeWeiHtml(h.cusip)}</span>`}
                                                        ${optTag}
                                                    </td>
                                                    <td class="left" style="color:#e2e8f0; max-width:250px; overflow:hidden; text-overflow:ellipsis;" title="${escapeWeiHtml(h.issuer)} · ${escapeWeiHtml(h.sector)}">
                                                        ${escapeWeiHtml(h.issuer)}
                                                    </td>
                                                    <td class="left">${actBadge(h.activity)}</td>
                                                    <td style="color:#FFB300; font-weight:700;">${formatIpUsd(h.mv)}</td>
                                                    <td style="color:#e2e8f0;">${h.pctPort.toFixed(2)}%</td>
                                                    <td class="${mvCls}">${formatIpUsd(h.mvDelta, true)}</td>
                                                    <td style="color:#cbd5e1;">${formatCompactQty(h.shares)}</td>
                                                    <td class="${shCls}">${h.sharesDeltaPct != null ? `${h.sharesDeltaPct >= 0 ? '+' : ''}${h.sharesDeltaPct.toFixed(1)}%` : '—'}</td>
                                                </tr>`;
                                          })
                                          .join('')}
                            </tbody>
                        </table>
                        ${filtered.length > ipState.displayLimit ? `
                        <div style="text-align:center; padding:10px;">
                            <button id="ip-load-more" class="toggle-btn" style="font-size:11.5px; padding:5px 14px;">
                                Pokaż więcej (${visibleRows.length} z ${filtered.length})
                            </button>
                        </div>` : ''}
                    </div>
                </div>
            </div>
        `;
    }

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <!-- Górny pasek w stylu Bloomberga -->
            <div class="wei-banner">
                <div style="display:flex; align-items:center; gap:10px; position:relative;">
                    <div style="position:relative;">
                        <input id="ip-investor-search" type="text" value="${escapeWeiHtml(ipState.investorQuery)}"
                            placeholder="<Search 13F Fund / CIK>"
                            style="background:#d97706; color:#111; font-weight:700; border:none; border-radius:3px; padding:4px 9px; font-size:12px; width:215px; outline:none;" />
                        ${searchDropdownHtml}
                    </div>
                    <span>IP · Investor Profile</span>
                </div>
                <button id="ip-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right:5px;"></i>Odśwież
                </button>
            </div>

            <!-- Szybki wybór topowych funduszy -->
            <div class="wei-toolbar" style="gap:5px;">
                <span class="wei-dim" style="font-size:11px; margin-right:4px;">Popularne 13F:</span>
                ${quickChipsHtml}
            </div>

            <!-- Nazwa aktualnego funduszu + zakładki Summary / Holdings -->
            <div style="padding:8px 14px 0 14px; border-bottom:1px solid var(--border-color); background:rgba(150,150,150,0.04);">
                <div style="display:flex; align-items:baseline; gap:14px; margin-bottom:8px; flex-wrap:wrap;">
                    <span style="color:#38bdf8; font-size:15px; font-weight:700;">${escapeWeiHtml(d?.name || 'Investor Profile')}</span>
                    <span style="color:#FFB300; font-size:12px;">Currency <strong style="color:#e2e8f0;">USD</strong></span>
                    ${d?.prevQuarterLabel ? `<span class="wei-dim" style="font-size:11.5px;">Porównanie: ${escapeWeiHtml(d.quarterLabel)} vs ${escapeWeiHtml(d.prevQuarterLabel)}</span>` : ''}
                </div>
                <div style="display:flex; gap:4px;">
                    <button class="toggle-btn ip-subtab-btn ${ipState.subTab === 'summary' ? 'active' : ''}" data-sub="summary"
                        style="border-bottom-left-radius:0; border-bottom-right-radius:0; font-size:12px; padding:5px 16px;">
                        Summary
                    </button>
                    <button class="toggle-btn ip-subtab-btn ${ipState.subTab === 'holdings' ? 'active' : ''}" data-sub="holdings"
                        style="border-bottom-left-radius:0; border-bottom-right-radius:0; font-size:12px; padding:5px 16px;">
                        Holdings ${d?.holdingsCount ? `(${d.holdingsCount.toLocaleString('en-US')})` : ''}
                    </button>
                </div>
            </div>

            ${mainBodyHtml}
        </div>
    `;

    // Wykres Historical Breakdown w zakładce Summary
    if (!ipState.loading && d && !d.error && ipState.subTab === 'summary') {
        renderIpHistoryChart(d);
    }

    // --- EVENT LISTENERY ---
    document.getElementById('ip-refresh-btn')?.addEventListener('click', () => loadAndRenderIpTab(true));

    container.querySelectorAll('.ip-quick-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const cik = (e.currentTarget as HTMLElement).dataset.cik;
            if (cik) {
                ipState.searchOpen = false;
                loadAndRenderIpTab(false, cik);
            }
        });
    });

    container.querySelectorAll('.ip-subtab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            ipState.subTab = (e.currentTarget as HTMLElement).dataset.sub as 'summary' | 'holdings';
            renderIpTab();
        });
    });

    // Wyszukiwarka funduszy 13F
    const invInput = document.getElementById('ip-investor-search') as HTMLInputElement | null;
    invInput?.addEventListener('focus', async () => {
        if (ipState.searchResults.length === 0) {
            const api = (window as any).electronAPI;
            ipState.searchResults = api?.searchInvestors ? await api.searchInvestors(ipState.investorQuery) : [];
        }
        ipState.searchOpen = true;
        renderIpTab();
        const fresh = document.getElementById('ip-investor-search') as HTMLInputElement | null;
        fresh?.focus();
    });

    invInput?.addEventListener('input', (e) => {
        ipState.investorQuery = (e.currentTarget as HTMLInputElement).value;
        ipState.searchOpen = true;
        if (ipSearchDebounce) clearTimeout(ipSearchDebounce);
        ipSearchDebounce = setTimeout(async () => {
            const api = (window as any).electronAPI;
            ipState.searchResults = api?.searchInvestors ? await api.searchInvestors(ipState.investorQuery) : [];
            if (currentMainTab === 'ip') {
                renderIpTab();
                const fresh = document.getElementById('ip-investor-search') as HTMLInputElement | null;
                if (fresh) {
                    fresh.focus();
                    fresh.setSelectionRange(fresh.value.length, fresh.value.length);
                }
            }
        }, 280);
    });

    container.querySelectorAll('.ip-search-opt').forEach(opt => {
        opt.addEventListener('click', (e) => {
            const cik = (e.currentTarget as HTMLElement).dataset.cik;
            ipState.searchOpen = false;
            ipState.investorQuery = '';
            if (cik) loadAndRenderIpTab(false, cik);
        });
    });

    // Summary listenery
    document.getElementById('ip-open-sec-btn')?.addEventListener('click', () => {
        if (d?.filingUrl) openInAppDoc(d.filingUrl, `${d.name} · 13F-HR (${d.reportDate})`);
    });

    container.querySelectorAll('.ip-bd-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            ipState.breakdownMode = (e.currentTarget as HTMLElement).dataset.bd as 'sector' | 'cap';
            renderIpTab();
        });
    });

    container.querySelectorAll('.ip-summary-bd-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const name = (e.currentTarget as HTMLElement).dataset.bdName;
            if (!name || ipState.breakdownMode !== 'sector') return;
            ipState.filterSectors = new Set([name]);
            ipState.subTab = 'holdings';
            renderIpTab();
        });
    });

    // Holdings listenery
    document.getElementById('ip-toggle-filters')?.addEventListener('click', () => {
        ipState.showFilters = !ipState.showFilters;
        renderIpTab();
    });

    document.getElementById('ip-clear-filters')?.addEventListener('click', () => {
        ipState.filterActivities.clear();
        ipState.filterSectors.clear();
        ipState.filterIndustries.clear();
        ipState.includeOptions = true;
        renderIpTab();
    });

    document.getElementById('ip-chk-options')?.addEventListener('change', (e) => {
        ipState.includeOptions = (e.currentTarget as HTMLInputElement).checked;
        renderIpTab();
    });

    const bindSetFilter = (selector: string, targetSet: Set<string>) => {
        container.querySelectorAll(selector).forEach(chk => {
            chk.addEventListener('change', (e) => {
                const el = e.currentTarget as HTMLInputElement;
                const val = el.dataset.val!;
                if (el.checked) targetSet.add(val);
                else targetSet.delete(val);
                ipState.displayLimit = 100;
                renderIpTab();
            });
        });
    };
    bindSetFilter('.ip-flt-act', ipState.filterActivities);
    bindSetFilter('.ip-flt-sec', ipState.filterSectors);
    bindSetFilter('.ip-flt-ind', ipState.filterIndustries);

    const hSearch = document.getElementById('ip-holdings-search') as HTMLInputElement | null;
    hSearch?.addEventListener('input', (e) => {
        ipState.holdingSearch = (e.currentTarget as HTMLInputElement).value;
        ipState.displayLimit = 100;
        renderIpTab();
        const fresh = document.getElementById('ip-holdings-search') as HTMLInputElement | null;
        if (fresh) {
            fresh.focus();
            fresh.setSelectionRange(fresh.value.length, fresh.value.length);
        }
    });

    container.querySelectorAll('.ip-sort-th').forEach(th => {
        th.addEventListener('click', (e) => {
            const k = (e.currentTarget as HTMLElement).dataset.sort as typeof ipState.sortBy;
            if (ipState.sortBy === k) ipState.sortDir = ipState.sortDir === 'desc' ? 'asc' : 'desc';
            else {
                ipState.sortBy = k;
                ipState.sortDir = k === 'ticker' || k === 'issuer' ? 'asc' : 'desc';
            }
            renderIpTab();
        });
    });

    document.getElementById('ip-load-more')?.addEventListener('click', () => {
        ipState.displayLimit += 100;
        renderIpTab();
    });

    container.querySelectorAll('.ip-holding-row').forEach(row => {
        row.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.ticker;
            if (tk) openScreenerTicker(tk, 'overview');
        });
    });
}



// ==========================================
// --- MODUŁ OMON (OPTION MONITOR) ---
// ==========================================

const omonState = {
    loading: false,
    loadedTicker: null as string | null,
    selectedExp: null as string | null,
    data: null as any,
    viewMode: 'straddle' as 'straddle' | 'calls' | 'puts',
    strikesRange: '20' as '10' | '20' | '40' | 'all',
    moneyness: 'all' as 'all' | 'itm' | 'otm',
    showGreeks: true
};

async function loadAndRenderOmonTab(forceRefresh = false, expOverride?: string | null) {
    if (!currentLoadedTicker) {
        renderOmonTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (expOverride !== undefined) {
        omonState.selectedExp = expOverride;
    }

    const expMatches = !omonState.selectedExp || omonState.data?.activeExpiration === omonState.selectedExp;
    if (!forceRefresh && omonState.loadedTicker === tk && omonState.data && !omonState.data.error && expMatches) {
        renderOmonTab();
        return;
    }

    omonState.loading = true;
    renderOmonTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getOptionChain
            ? await api.getOptionChain({
                  ticker: tk,
                  expirationIso: omonState.selectedExp || undefined,
                  forceRefresh
              })
            : { error: 'Brak metody getOptionChain w preload.ts.' };

        if (currentLoadedTicker?.toUpperCase() === tk) {
            omonState.data = res;
            omonState.loadedTicker = tk;
            if (res?.activeExpiration) {
                omonState.selectedExp = res.activeExpiration;
            }
        }
    } catch (err: any) {
        if (currentLoadedTicker?.toUpperCase() === tk) {
            omonState.data = { error: err?.message || 'Błąd ładowania Option Monitor.' };
        }
    } finally {
        omonState.loading = false;
        if (currentMainTab === 'omon') renderOmonTab();
    }
}

function fmtOptNum(v: number | null | undefined, dec = 2): string {
    return v != null && Number.isFinite(v) ? v.toFixed(dec) : '—';
}

function fmtOptInt(v: number | null | undefined): string {
    return v != null && Number.isFinite(v) && v > 0 ? Math.round(v).toLocaleString('en-US') : '—';
}

function calcDteLabel(iso: string): string {
    const ms = Date.parse(`${iso}T21:00:00Z`) - Date.now();
    const days = Math.max(0, Math.ceil(ms / 86400000));
    return `${iso} (${days}d)`;
}

function filterStrikesAroundAtm<T extends { strike: number }>(rows: T[], atmStrike: number | null): T[] {
    if (omonState.strikesRange === 'all' || atmStrike == null || rows.length === 0) return rows;
    const half = Number(omonState.strikesRange) / 2;
    let atmIdx = 0;
    let bestDiff = Infinity;
    rows.forEach((r, idx) => {
        const diff = Math.abs(r.strike - atmStrike);
        if (diff < bestDiff) {
            bestDiff = diff;
            atmIdx = idx;
        }
    });
    const start = Math.max(0, atmIdx - half);
    const end = Math.min(rows.length, atmIdx + half + 1);
    return rows.slice(start, end);
}

function renderOmonTab() {
    const container = document.getElementById('omon-container');
    if (!container) return;

    if (!currentLoadedTicker) {
        container.innerHTML = `<div style="text-align:center; padding:60px 20px; color:var(--text-secondary);">Wybierz spółkę, aby otworzyć Option Monitor (OMON).</div>`;
        return;
    }

    if (omonState.loading) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding:60px 20px; text-align:center; color:var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="margin-right:8px; color:#FFB300;"></i>
                Pobieranie łańcucha opcji (OMON) i obliczanie Greeks dla <strong>${escapeWeiHtml(currentLoadedTicker)}</strong>...
            </div>`;
        return;
    }

    const d = omonState.data;
    if (!d || d.error) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding:48px 20px; text-align:center; color:#FF5252;">
                ${escapeWeiHtml(d?.error || `Brak danych opcyjnych dla ${currentLoadedTicker}.`)}
                <div style="margin-top:12px;">
                    <button id="omon-retry-btn" class="toggle-btn" style="font-size:12px; padding:5px 12px;">Spróbuj ponownie</button>
                </div>
            </div>`;
        document.getElementById('omon-retry-btn')?.addEventListener('click', () => loadAndRenderOmonTab(true));
        return;
    }

    const chgCls = (d.changePct ?? 0) >= 0 ? 'wei-pos' : 'wei-neg';
    const exps: string[] = d.expirations || [];
    const quickExps = exps.slice(0, 7);

    // --- BUDOWA TABELI (STRADDLE vs SINGLE SIDE) ---
    let tableHtml = '';

    if (omonState.viewMode === 'straddle') {
        const rows = filterStrikesAroundAtm<any>(d.straddleRows || [], d.atmStrike);
        const showG = omonState.showGreeks;

        tableHtml = `
            <table class="wei-table" style="font-size: 11.5px;">
                <thead style="position:sticky; top:0; z-index:2;">
                    <tr>
                        <th colspan="${showG ? 8 : 6}" style="text-align:center; background:rgba(56,189,248,0.14); color:#38bdf8; border-right:1px solid var(--border-color);">CALLS</th>
                        <th style="text-align:center; background:#1e293b; color:#FFB300;">STRIKE</th>
                        <th colspan="${showG ? 8 : 6}" style="text-align:center; background:rgba(255,179,0,0.14); color:#FFB300; border-left:1px solid var(--border-color);">PUTS</th>
                    </tr>
                    <tr>
                        <th>OI</th>
                        <th>Vol</th>
                        <th>IV%</th>
                        ${showG ? '<th>Δ</th><th>Θ</th>' : ''}
                        <th>Bid</th>
                        <th>Ask</th>
                        <th style="border-right:1px solid var(--border-color);">Last</th>
                        <th style="text-align:center; background:#1e293b; color:#FFB300;">Strike</th>
                        <th style="border-left:1px solid var(--border-color);">Last</th>
                        <th>Bid</th>
                        <th>Ask</th>
                        ${showG ? '<th>Δ</th><th>Θ</th>' : ''}
                        <th>IV%</th>
                        <th>Vol</th>
                        <th>OI</th>
                    </tr>
                </thead>
                <tbody>
                    ${rows
                        .map((r: any) => {
                            const c = r.call;
                            const p = r.put;
                            const isAtm = d.atmStrike != null && r.strike === d.atmStrike;
                            const callBg = c?.inTheMoney ? 'background:rgba(56,189,248,0.08);' : '';
                            const putBg = p?.inTheMoney ? 'background:rgba(255,179,0,0.08);' : '';
                            const atmBorder = isAtm ? 'border-top:2px solid #38bdf8; border-bottom:2px solid #38bdf8;' : '';

                            return `
                                <tr class="wei-row" style="${atmBorder}">
                                    <td style="${callBg}" class="wei-dim">${fmtOptInt(c?.openInterest)}</td>
                                    <td style="${callBg}">${fmtOptInt(c?.volume)}</td>
                                    <td style="${callBg} color:#cbd5e1;">${c?.ivPct != null ? c.ivPct.toFixed(1) + '%' : '—'}</td>
                                    ${showG ? `<td style="${callBg} color:#38bdf8;">${fmtOptNum(c?.delta, 2)}</td><td style="${callBg} color:#94a3b8;">${fmtOptNum(c?.theta, 2)}</td>` : ''}
                                    <td style="${callBg} color:#4ade80;">${fmtOptNum(c?.bid)}</td>
                                    <td style="${callBg} color:#f87171;">${fmtOptNum(c?.ask)}</td>
                                    <td style="${callBg} font-weight:700; color:#e2e8f0; border-right:1px solid var(--border-color);">${fmtOptNum(c?.last)}</td>

                                    <td style="text-align:center; font-weight:800; background:${isAtm ? '#1d4ed8' : '#141a26'}; color:${isAtm ? '#fff' : '#FFB300'};">
                                        ${r.strike.toFixed(2)}
                                    </td>

                                    <td style="${putBg} font-weight:700; color:#e2e8f0; border-left:1px solid var(--border-color);">${fmtOptNum(p?.last)}</td>
                                    <td style="${putBg} color:#4ade80;">${fmtOptNum(p?.bid)}</td>
                                    <td style="${putBg} color:#f87171;">${fmtOptNum(p?.ask)}</td>
                                    ${showG ? `<td style="${putBg} color:#FFB300;">${fmtOptNum(p?.delta, 2)}</td><td style="${putBg} color:#94a3b8;">${fmtOptNum(p?.theta, 2)}</td>` : ''}
                                    <td style="${putBg} color:#cbd5e1;">${p?.ivPct != null ? p.ivPct.toFixed(1) + '%' : '—'}</td>
                                    <td style="${putBg}">${fmtOptInt(p?.volume)}</td>
                                    <td style="${putBg}" class="wei-dim">${fmtOptInt(p?.openInterest)}</td>
                                </tr>`;
                        })
                        .join('')}
                </tbody>
            </table>`;
    } else {
        const isCall = omonState.viewMode === 'calls';
        let list: any[] = isCall ? (d.calls || []) : (d.puts || []);
        if (omonState.moneyness === 'itm') list = list.filter(x => x.inTheMoney);
        else if (omonState.moneyness === 'otm') list = list.filter(x => !x.inTheMoney);
        list = filterStrikesAroundAtm(list, d.atmStrike);

        tableHtml = `
            <table class="wei-table" style="font-size: 11.5px;">
                <thead style="position:sticky; top:0; z-index:2;">
                    <tr>
                        <th class="left">Contract</th>
                        <th>Strike</th>
                        <th>Last</th>
                        <th>Chg %</th>
                        <th>Bid</th>
                        <th>Ask</th>
                        <th>Mid</th>
                        <th>Vol</th>
                        <th>OI</th>
                        <th>IV %</th>
                        <th>Delta (Δ)</th>
                        <th>Gamma (Γ)</th>
                        <th>Theta (Θ)</th>
                        <th>Vega (ν)</th>
                    </tr>
                </thead>
                <tbody>
                    ${list
                        .map((o: any) => {
                            const isAtm = d.atmStrike != null && o.strike === d.atmStrike;
                            const rowBg = o.inTheMoney
                                ? (isCall ? 'background:rgba(56,189,248,0.08);' : 'background:rgba(255,179,0,0.08);')
                                : '';
                            const cCls = o.changePct == null ? 'wei-dim' : o.changePct >= 0 ? 'wei-pos' : 'wei-neg';

                            return `
                                <tr class="wei-row" style="${rowBg} ${isAtm ? 'border-top:2px solid #38bdf8; border-bottom:2px solid #38bdf8;' : ''}">
                                    <td class="left" style="color:#94a3b8; font-size:10.5px;">${escapeWeiHtml(o.contractSymbol)}</td>
                                    <td style="font-weight:800; color:#FFB300;">${o.strike.toFixed(2)}</td>
                                    <td style="font-weight:700; color:#e2e8f0;">${fmtOptNum(o.last)}</td>
                                    <td class="${cCls}">${o.changePct != null ? `${o.changePct >= 0 ? '+' : ''}${o.changePct.toFixed(1)}%` : '—'}</td>
                                    <td style="color:#4ade80;">${fmtOptNum(o.bid)}</td>
                                    <td style="color:#f87171;">${fmtOptNum(o.ask)}</td>
                                    <td style="color:#cbd5e1;">${fmtOptNum(o.mid)}</td>
                                    <td>${fmtOptInt(o.volume)}</td>
                                    <td class="wei-dim">${fmtOptInt(o.openInterest)}</td>
                                    <td style="color:#FFB300;">${o.ivPct != null ? o.ivPct.toFixed(1) + '%' : '—'}</td>
                                    <td style="color:#38bdf8; font-weight:600;">${fmtOptNum(o.delta, 3)}</td>
                                    <td class="wei-dim">${fmtOptNum(o.gamma, 4)}</td>
                                    <td style="color:#f87171;">${fmtOptNum(o.theta, 3)}</td>
                                    <td style="color:#c084fc;">${fmtOptNum(o.vega, 3)}</td>
                                </tr>`;
                        })
                        .join('')}
                </tbody>
            </table>`;
    }

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(d.ticker)} · OMON · Option Monitor (${escapeWeiHtml(d.companyName)})</span>
                <button id="omon-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 10px; font-size:11.5px; cursor:pointer;">
                    <i class="fa-solid fa-rotate-right" style="margin-right:5px;"></i>Odśwież
                </button>
            </div>

            <!-- Górny pasek wyceny instrumentu bazowego i metryk łańcucha -->
            <div style="display:flex; gap:18px; flex-wrap:wrap; align-items:center; padding:9px 14px; border-bottom:1px solid var(--border-color); background:rgba(150,150,150,0.04); font-size:12px;">
                <div>
                    <span class="wei-dim">Spot:</span>
                    <strong style="font-size:14px; color:#e2e8f0; margin-left:4px;">${fmtOptNum(d.spot)} ${escapeWeiHtml(d.currency)}</strong>
                    <span class="${chgCls}" style="margin-left:6px;">
                        ${d.change != null ? `${d.change >= 0 ? '+' : ''}${d.change.toFixed(2)}` : ''}
                        ${d.changePct != null ? `(${d.changePct >= 0 ? '+' : ''}${d.changePct.toFixed(2)}%)` : ''}
                    </span>
                </div>
                <div><span class="wei-dim">ATM IV:</span> <strong style="color:#FFB300;">${d.atmIvPct != null ? d.atmIvPct.toFixed(1) + '%' : '—'}</strong></div>
                <div>
                    <span class="wei-dim">Expected Move:</span>
                    <strong style="color:#38bdf8;">
                        ${d.expectedMoveUsd != null ? `±$${d.expectedMoveUsd.toFixed(2)} (±${d.expectedMovePct.toFixed(1)}%)` : '—'}
                    </strong>
                </div>
                <div><span class="wei-dim">Max Pain:</span> <strong style="color:#c084fc;">${d.maxPainStrike != null ? '$' + d.maxPainStrike.toFixed(2) : '—'}</strong></div>
                <div>
                    <span class="wei-dim">P/C Ratio (Vol / OI):</span>
                    <strong style="color:#e2e8f0;">
                        ${d.summary.pcrVol != null ? d.summary.pcrVol.toFixed(2) : '—'} / ${d.summary.pcrOi != null ? d.summary.pcrOi.toFixed(2) : '—'}
                    </strong>
                </div>
                <div style="margin-left:auto;" class="wei-dim">
                    r = ${d.riskFreeRatePct.toFixed(2)}% · DTE = <strong style="color:#FFB300;">${d.dte}d</strong>
                </div>
            </div>

            <!-- Pasek wyboru daty wygaśnięcia i widoku -->
            <div class="wei-toolbar" style="justify-content:space-between;">
                <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                    <span class="wei-dim">Expiry:</span>
                    <select id="omon-exp-sel" class="wei-select">
                        ${exps.map(e => `<option value="${e}" ${e === d.activeExpiration ? 'selected' : ''}>${calcDteLabel(e)}</option>`).join('')}
                    </select>
                    <div style="display:flex; gap:4px; flex-wrap:wrap; margin-left:4px;">
                        ${quickExps
                            .map(
                                e => `
                            <button class="toggle-btn omon-exp-pill ${e === d.activeExpiration ? 'active' : ''}" data-exp="${e}" style="font-size:10.5px; padding:3px 7px;">
                                ${e.slice(5)}
                            </button>`
                            )
                            .join('')}
                    </div>
                </div>

                <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                    <div style="display:flex; gap:3px;">
                        <button class="toggle-btn omon-view-btn ${omonState.viewMode === 'straddle' ? 'active' : ''}" data-view="straddle" style="font-size:11px; padding:3px 9px;">Calls &amp; Puts</button>
                        <button class="toggle-btn omon-view-btn ${omonState.viewMode === 'calls' ? 'active' : ''}" data-view="calls" style="font-size:11px; padding:3px 9px;">Calls</button>
                        <button class="toggle-btn omon-view-btn ${omonState.viewMode === 'puts' ? 'active' : ''}" data-view="puts" style="font-size:11px; padding:3px 9px;">Puts</button>
                    </div>

                    ${omonState.viewMode !== 'straddle' ? `
                    <select id="omon-money-sel" class="wei-select">
                        <option value="all" ${omonState.moneyness === 'all' ? 'selected' : ''}>All (ITM+OTM)</option>
                        <option value="itm" ${omonState.moneyness === 'itm' ? 'selected' : ''}>ITM Only</option>
                        <option value="otm" ${omonState.moneyness === 'otm' ? 'selected' : ''}>OTM Only</option>
                    </select>` : `
                    <label style="font-size:11.5px;">
                        <input type="checkbox" id="omon-greeks-chk" ${omonState.showGreeks ? 'checked' : ''} />
                        Greeks (Δ / Θ)
                    </label>`}

                    <select id="omon-range-sel" class="wei-select">
                        <option value="10" ${omonState.strikesRange === '10' ? 'selected' : ''}>10 Strikes</option>
                        <option value="20" ${omonState.strikesRange === '20' ? 'selected' : ''}>20 Strikes</option>
                        <option value="40" ${omonState.strikesRange === '40' ? 'selected' : ''}>40 Strikes</option>
                        <option value="all" ${omonState.strikesRange === 'all' ? 'selected' : ''}>All Strikes</option>
                    </select>
                </div>
            </div>

            <!-- Tabela łańcucha opcji -->
            <div style="overflow-x:auto; max-height:72vh; overflow-y:auto;">
                ${tableHtml}
            </div>
        </div>
    `;

    // --- LISTENERY ---
    document.getElementById('omon-refresh-btn')?.addEventListener('click', () => loadAndRenderOmonTab(true));

    document.getElementById('omon-exp-sel')?.addEventListener('change', (e) => {
        const exp = (e.currentTarget as HTMLSelectElement).value;
        loadAndRenderOmonTab(false, exp);
    });

    container.querySelectorAll('.omon-exp-pill').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const exp = (e.currentTarget as HTMLElement).dataset.exp;
            if (exp) loadAndRenderOmonTab(false, exp);
        });
    });

    container.querySelectorAll('.omon-view-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            omonState.viewMode = (e.currentTarget as HTMLElement).dataset.view as any;
            renderOmonTab();
        });
    });

    document.getElementById('omon-range-sel')?.addEventListener('change', (e) => {
        omonState.strikesRange = (e.currentTarget as HTMLSelectElement).value as any;
        renderOmonTab();
    });

    document.getElementById('omon-money-sel')?.addEventListener('change', (e) => {
        omonState.moneyness = (e.currentTarget as HTMLSelectElement).value as any;
        renderOmonTab();
    });

    document.getElementById('omon-greeks-chk')?.addEventListener('change', (e) => {
        omonState.showGreeks = (e.currentTarget as HTMLInputElement).checked;
        renderOmonTab();
    });
}


// ==========================================
// --- MODUŁ GF (GRAPH FUNDAMENTALS) ---
// ==========================================

type GfCategory =
    | 'Income Statement'
    | 'Balance Sheet'
    | 'Cash Flow'
    | 'Profitability & Margins'
    | 'Leverage & Liquidity'
    | 'Efficiency & Growth'
    | 'Valuation & Dividends';

interface GfFieldCatalogItem {
    id: string;
    label: string;
    category: GfCategory;
    format: ValueFormat;
}

interface GfDatasetBundle {
    ticker: string;
    name: string;
    annualCols: string[];
    quarterlyCols: string[];
    annualMap: Record<string, { label: string; format: ValueFormat; values: Record<string, number | null> }>;
    quarterlyMap: Record<string, { label: string; format: ValueFormat; values: Record<string, number | null> }>;
}

const GF_COLORS = [
    '#e2e8f0', '#3CD859', '#f59e0b', '#38bdf8', '#c084fc',
    '#f472b6', '#2dd4bf', '#fb7185', '#a3e635', '#60a5fa'
];

const gfTickerCache = new Map<string, GfDatasetBundle>();
let gfChartInstances: any[] = [];

const gfState = {
    primaryTicker: null as string | null,
    securities: [] as { ticker: string; enabled: boolean; loading?: boolean; error?: string | null }[],
    fields: [
        { id: 'income::Revenue', label: 'Revenue', format: 'currency' as ValueFormat, enabled: true },
        { id: 'income::Diluted', label: 'Diluted', format: 'decimal' as ValueFormat, enabled: true }
    ],
    period: 'quarterly' as 'annual' | 'quarterly',
    range: '5Y' as '3Y' | '5Y' | '7Y' | '10Y' | 'MAX',
    layout: 'panel_per_security' as 'single' | 'panel_per_field' | 'panel_per_security',
    chartStyle: 'line' as 'line' | 'bar',
    normalize: false,
    showSidePanel: true,
    showFieldsModal: false,
    showBrowseModal: false,
    fieldSearch: '',
    addTickerInput: '',
    addFieldInput: ''
};

function destroyGfCharts() {
    for (const ch of gfChartInstances) {
        try { ch?.destroy?.(); } catch {}
    }
    gfChartInstances = [];
}

function buildGfBundleFromCurrentGlobals(ticker: string): GfDatasetBundle {
    const prevPeriod = currentPeriod;
    const prevMainTab = currentMainTab;

    const buildForPeriod = (mode: 'annual' | 'quarterly') => {
        currentPeriod = mode;
        const isQ = mode === 'quarterly';
        const rawCols = isQ ? getQuarterlyColumns() : getAnnualColumns();

        const inc = processSecData(METRICS_MAP.income, rawCols, isQ);
        const bal = processSecData(METRICS_MAP.balance, rawCols, isQ);
        const cf = processSecData(METRICS_MAP.cashflow, rawCols, isQ);
        const indBase = processSecData(METRICS_MAP.indicators, rawCols, isQ);
        const divs = processSecData(METRICS_MAP.dividends, rawCols, isQ);
        const calc = calculateIndicators(rawCols);

        const displayCols = rawCols
            .filter(c => parseInt(c.substring(0, 4), 10) >= 2009)
            .reverse();

        const map: Record<string, { label: string; format: ValueFormat; values: Record<string, number | null> }> = {};

        const addRows = (prefix: string, rows: any[]) => {
            for (const r of rows || []) {
                if (!r?.label || r.style === 'empty' || r.style === 'header') continue;
                const id = `${prefix}::${r.label}`;
                if (!map[id]) {
                    map[id] = {
                        label: r.label,
                        format: (r.format || 'currency') as ValueFormat,
                        values: r.values || {}
                    };
                }
            }
        };

        addRows('income', inc);
        addRows('balance', bal);
        addRows('cashflow', cf);
        addRows('profit', calc.profitability);
        addRows('asset', calc.assetUtilization);
        addRows('leverage', calc.leverage);
        addRows('liquidity', calc.liquidity);
        addRows('growth', calc.growth);
        addRows('other', calc.otherFinancialInfo);
        addRows('val', indBase);
        addRows('div', divs);

        return { cols: displayCols, map };
    };

    try {
        const ann = buildForPeriod('annual');
        const qtr = buildForPeriod('quarterly');
        return {
            ticker,
            name: currentQuoteInfo?.name || ticker,
            annualCols: ann.cols,
            quarterlyCols: qtr.cols,
            annualMap: ann.map,
            quarterlyMap: qtr.map
        };
    } finally {
        currentPeriod = prevPeriod;
        currentMainTab = prevMainTab;
    }
}

async function ensureGfTickerBundle(rawTicker: string, forceRefresh = false) {
    const tk = String(rawTicker || '').trim().toUpperCase();
    if (!tk) return null;

    if (!forceRefresh && gfTickerCache.has(tk)) {
        return gfTickerCache.get(tk)!;
    }

    // Jeśli to aktualnie załadowana spółka w głównej aplikacji -> liczymy od ręki z pamięci
    if (lastSecLoadedTicker === tk && rawSecData) {
        const bundle = buildGfBundleFromCurrentGlobals(tk);
        gfTickerCache.set(tk, bundle);
        return bundle;
    }

    // W przeciwnym razie pobieramy dane porównawczej spółki w tle
    const api = (window as any).electronAPI;
    const [secRes, priceRes, quoteRes, splitsRes, fallbackRes, divsRes, normRes] = await Promise.all([
        api.fetchSecData ? api.fetchSecData(tk).catch(() => null) : Promise.resolve(null),
        api.getHistoricalPrices ? api.getHistoricalPrices(tk).catch(() => []) : Promise.resolve([]),
        api.getYahooQuote ? api.getYahooQuote(tk).catch(() => null) : Promise.resolve(null),
        api.getSplits ? api.getSplits(tk).catch(() => []) : Promise.resolve([]),
        api.getFallbackEps ? api.getFallbackEps(tk).catch(() => null) : Promise.resolve(null),
        api.getDividends ? api.getDividends(tk).catch(() => []) : Promise.resolve([]),
        api.getNormalizedIncome ? api.getNormalizedIncome(tk).catch(() => ({ annualValues: [], quarterlyValues: [], ttm: null })) : Promise.resolve({ annualValues: [], quarterlyValues: [], ttm: null })
    ]);

    if (!secRes || Object.keys(secRes).length === 0) {
        return null;
    }

    const prev = {
        rawSecData,
        rawPriceData,
        rawSplitsData,
        fallbackEpsData,
        rawDividendsData,
        rawNormalizedIncomeData,
        currentQuoteInfo,
        currentLoadedTicker,
        periodEndDates
    };

    try {
        rawSecData = secRes;
        rawPriceData = priceRes || [];
        rawSplitsData = splitsRes || [];
        fallbackEpsData = fallbackRes || null;
        rawDividendsData = divsRes || [];
        rawNormalizedIncomeData = normRes || { annualValues: [], quarterlyValues: [], ttm: null };
        currentQuoteInfo = quoteRes || null;
        currentLoadedTicker = tk;
        periodEndDates = {};

        const bundle = buildGfBundleFromCurrentGlobals(tk);
        gfTickerCache.set(tk, bundle);
        return bundle;
    } finally {
        rawSecData = prev.rawSecData;
        rawPriceData = prev.rawPriceData;
        rawSplitsData = prev.rawSplitsData;
        fallbackEpsData = prev.fallbackEpsData;
        rawDividendsData = prev.rawDividendsData;
        rawNormalizedIncomeData = prev.rawNormalizedIncomeData;
        currentQuoteInfo = prev.currentQuoteInfo;
        currentLoadedTicker = prev.currentLoadedTicker;
        periodEndDates = prev.periodEndDates;
    }
}

function getGfFieldCatalog(bundle: GfDatasetBundle | null): GfFieldCatalogItem[] {
    if (!bundle) return [];
    const src = gfState.period === 'annual' ? bundle.annualMap : bundle.quarterlyMap;
    const prefixToCat: Record<string, GfCategory> = {
        income: 'Income Statement',
        balance: 'Balance Sheet',
        cashflow: 'Cash Flow',
        profit: 'Profitability & Margins',
        leverage: 'Leverage & Liquidity',
        liquidity: 'Leverage & Liquidity',
        asset: 'Efficiency & Growth',
        growth: 'Efficiency & Growth',
        other: 'Balance Sheet',
        val: 'Valuation & Dividends',
        div: 'Valuation & Dividends'
    };

    return Object.entries(src).map(([id, item]) => {
        const prefix = id.split('::')[0];
        return {
            id,
            label: item.label,
            category: prefixToCat[prefix] || 'Income Statement',
            format: item.format
        };
    });
}

function formatGfAxisVal(v: number, fmt: ValueFormat, normalized: boolean): string {
    if (normalized) return `${v.toFixed(0)}%`;
    if (fmt === 'percent') return `${v.toFixed(1)}%`;
    if (fmt === 'ratio' || fmt === 'decimal') return v.toFixed(2);
    const abs = Math.abs(v);
    if (abs >= 1e12) return `${(v / 1e12).toFixed(1)}T`;
    if (abs >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
    if (abs >= 1e6) return `${(v / 1e6).toFixed(0)}M`;
    if (abs >= 1e3) return `${(v / 1e3).toFixed(0)}K`;
    return v.toFixed(1);
}

function formatGfTooltipVal(v: number, fmt: ValueFormat, normalized: boolean): string {
    if (normalized) return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
    if (fmt === 'percent') return `${v.toFixed(2)}%`;
    if (fmt === 'ratio' || fmt === 'decimal') return v.toFixed(2);
    if (fmt === 'shares') {
        const abs = Math.abs(v);
        if (abs >= 1e9) return `${(v / 1e9).toFixed(2)}B shs`;
        if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M shs`;
        return v.toLocaleString('en-US');
    }
    const sign = v < 0 ? '-' : '';
    const abs = Math.abs(v);
    if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
    if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
    if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(1)}M`;
    return `${sign}$${abs.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

function sliceGfColsByRange(cols: string[]): string[] {
    if (gfState.range === 'MAX') return cols;
    const years = parseInt(gfState.range.replace('Y', ''), 10);
    const count = gfState.period === 'quarterly' ? years * 4 : years;
    return cols.slice(-count);
}

function isLargeScaleFormat(fmt: ValueFormat): boolean {
    return fmt === 'currency' || fmt === 'shares';
}

function extractSeriesForCols(
    bundle: GfDatasetBundle,
    fieldId: string,
    cols: string[],
    normalize: boolean
): (number | null)[] {
    const map = gfState.period === 'annual' ? bundle.annualMap : bundle.quarterlyMap;
    const raw = cols.map(c => {
        const v = map[fieldId]?.values?.[c];
        return v != null && Number.isFinite(Number(v)) ? Number(v) : null;
    });

    if (!normalize) return raw;
    const base = raw.find(v => v != null && v !== 0);
    if (base == null) return raw.map(() => null);
    return raw.map(v => (v != null ? ((v - base) / Math.abs(base)) * 100 : null));
}

async function addSecurityToGf(rawTicker: string) {
    const tk = String(rawTicker || '').trim().toUpperCase();
    if (!tk) return;

    const existing = gfState.securities.find(s => s.ticker === tk);
    if (existing) {
        existing.enabled = true;
        renderGfTab();
        return;
    }

    const entry: { ticker: string; enabled: boolean; loading?: boolean; error?: string | null } = {
        ticker: tk,
        enabled: true,
        loading: true,
        error: null
    };
    gfState.securities.push(entry);
    renderGfTab();

    const bundle = await ensureGfTickerBundle(tk);
    entry.loading = false;
    if (!bundle) {
        entry.error = 'Brak danych SEC';
    }
    if (currentMainTab === 'gf') renderGfTab();
}

async function loadAndRenderGfTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderGfTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    if (gfState.primaryTicker !== tk) {
        gfState.primaryTicker = tk;
        gfState.securities = [{ ticker: tk, enabled: true, loading: false, error: null }];
    } else if (!gfState.securities.some(s => s.ticker === tk)) {
        gfState.securities.unshift({ ticker: tk, enabled: true, loading: false, error: null });
    }

    if (forceRefresh) {
        gfState.securities.forEach(s => gfTickerCache.delete(s.ticker));
    }

    await Promise.all(gfState.securities.map(s => ensureGfTickerBundle(s.ticker, forceRefresh)));
    if (currentMainTab === 'gf') renderGfTab();
}

function renderGfCharts(activeSecs: GfDatasetBundle[], activeFields: typeof gfState.fields, cols: string[]) {
    destroyGfCharts();
    if (activeSecs.length === 0 || activeFields.length === 0 || cols.length === 0) return;

    const createPanelChart = (
        canvasId: string,
        seriesList: { label: string; data: (number | null)[]; color: string; format: ValueFormat }[]
    ) => {
        const ctx = document.getElementById(canvasId) as HTMLCanvasElement | null;
        if (!ctx || seriesList.length === 0) return;

        // Podział na lewą i prawą oś Y, jeśli mieszamy skale (np. Revenue w $B i EPS/ROE w $/%)
        const hasLarge = seriesList.some(s => isLargeScaleFormat(s.format));
        const hasSmall = seriesList.some(s => !isLargeScaleFormat(s.format));
        const useDualAxis = !gfState.normalize && hasLarge && hasSmall;

        const datasets = seriesList.map(s => {
            const yAxisID = useDualAxis ? (isLargeScaleFormat(s.format) ? 'yRight' : 'yLeft') : 'yRight';
            const isBar = gfState.chartStyle === 'bar';
            return {
                type: isBar ? 'bar' : 'line',
                label: s.label,
                data: s.data,
                borderColor: s.color,
                backgroundColor: isBar ? s.color + 'B3' : s.color,
                borderWidth: isBar ? 1 : 2,
                pointRadius: cols.length <= 20 ? 2.5 : 0,
                pointHoverRadius: 4,
                tension: 0.12,
                spanGaps: true,
                fill: false,
                yAxisID,
                _fmt: s.format
            };
        });

        const rightFmt = seriesList.find(s => isLargeScaleFormat(s.format))?.format || seriesList[0].format;
        const leftFmt = seriesList.find(s => !isLargeScaleFormat(s.format))?.format || seriesList[0].format;

        const scales: any = {
            x: {
                grid: { color: 'rgba(150,150,150,0.08)' },
                ticks: { color: '#94a3b8', font: { size: 10 }, maxTicksLimit: 12 }
            },
            yRight: {
                position: 'right',
                grid: { color: 'rgba(150,150,150,0.12)' },
                ticks: {
                    color: '#cbd5e1',
                    font: { size: 10 },
                    callback: (v: any) => formatGfAxisVal(Number(v), rightFmt, gfState.normalize)
                }
            }
        };

        if (useDualAxis) {
            scales.yLeft = {
                position: 'left',
                grid: { drawOnChartArea: false },
                ticks: {
                    color: '#4ade80',
                    font: { size: 10 },
                    callback: (v: any) => formatGfAxisVal(Number(v), leftFmt, false)
                }
            };
        }

        const ch = new Chart(ctx, {
            type: gfState.chartStyle === 'bar' ? 'bar' : 'line',
            data: { labels: cols, datasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        display: true,
                        position: 'bottom',
                        align: 'start',
                        labels: { color: '#e2e8f0', boxWidth: 10, font: { size: 10.5 } }
                    },
                    tooltip: {
                        callbacks: {
                            label: (c: any) => {
                                const v = c.parsed.y;
                                if (v == null) return null;
                                const fmt: ValueFormat = c.dataset._fmt || 'currency';
                                return `${c.dataset.label}: ${formatGfTooltipVal(v, fmt, gfState.normalize)}`;
                            }
                        }
                    }
                },
                scales
            }
        });
        gfChartInstances.push(ch);
    };

    if (gfState.layout === 'single') {
        const seriesList: { label: string; data: (number | null)[]; color: string; format: ValueFormat }[] = [];
        let colorIdx = 0;
        for (const sec of activeSecs) {
            for (const f of activeFields) {
                seriesList.push({
                    label: activeSecs.length > 1 ? `${sec.ticker} · ${f.label}` : f.label,
                    data: extractSeriesForCols(sec, f.id, cols, gfState.normalize),
                    color: GF_COLORS[colorIdx++ % GF_COLORS.length],
                    format: f.format
                });
            }
        }
        createPanelChart('gf-chart-0', seriesList);
    } else if (gfState.layout === 'panel_per_security') {
        activeSecs.forEach((sec, sIdx) => {
            const seriesList = activeFields.map((f, fIdx) => ({
                label: f.label,
                data: extractSeriesForCols(sec, f.id, cols, gfState.normalize),
                color: GF_COLORS[fIdx % GF_COLORS.length],
                format: f.format
            }));
            createPanelChart(`gf-chart-${sIdx}`, seriesList);
        });
    } else {
        activeFields.forEach((f, fIdx) => {
            const seriesList = activeSecs.map((sec, sIdx) => ({
                label: `${sec.ticker}`,
                data: extractSeriesForCols(sec, f.id, cols, gfState.normalize),
                color: GF_COLORS[sIdx % GF_COLORS.length],
                format: f.format
            }));
            createPanelChart(`gf-chart-${fIdx}`, seriesList);
        });
    }
}

function renderGfTab() {
    const container = document.getElementById('gf-container');
    if (!container) return;

    destroyGfCharts();

    if (!currentLoadedTicker) {
        container.innerHTML = `<div style="text-align:center; padding:60px 20px; color:var(--text-secondary);">Wybierz spółkę z watchlisty lub wyszukiwarki, aby uruchomić Graph Fundamentals (GF).</div>`;
        return;
    }

    const primaryBundle = gfTickerCache.get(currentLoadedTicker.toUpperCase()) || null;
    if (!primaryBundle) {
        container.innerHTML = `
            ${getWeiCSS()}
            <div class="wei-shell" style="padding:54px 20px; text-align:center; color:var(--text-secondary);">
                Brak danych SEC dla <strong>${escapeWeiHtml(currentLoadedTicker)}</strong> (GF wymaga danych sprawozdawczych SEC).
            </div>`;
        return;
    }

    const activeSecs = gfState.securities
        .filter(s => s.enabled)
        .map(s => gfTickerCache.get(s.ticker))
        .filter((b): b is GfDatasetBundle => Boolean(b));

    const activeFields = gfState.fields.filter(f => f.enabled);

    // Wspólna oś czasu (odfiltrowana do kolumn z co najmniej 1 wartością)
    const rawCols = gfState.period === 'annual' ? primaryBundle.annualCols : primaryBundle.quarterlyCols;
    const nonEmptyCols = rawCols.filter(col =>
        activeSecs.some(sec => {
            const map = gfState.period === 'annual' ? sec.annualMap : sec.quarterlyMap;
            return activeFields.some(f => map[f.id]?.values?.[col] != null);
        })
    );
    const cols = sliceGfColsByRange(nonEmptyCols);

    const catalog = getGfFieldCatalog(primaryBundle);

    // --- KONTENERY WYKRESÓW (Single / Per Field / Per Security) ---
    let panelsMeta: { id: string; title: string; subtitle: string }[] = [];
    if (activeSecs.length === 0 || activeFields.length === 0) {
        panelsMeta = [];
    } else if (gfState.layout === 'single') {
        panelsMeta = [{
            id: 'gf-chart-0',
            title: activeSecs.map(s => s.ticker).join(' vs '),
            subtitle: activeFields.map(f => f.label).join(' · ')
        }];
    } else if (gfState.layout === 'panel_per_security') {
        panelsMeta = activeSecs.map((sec, idx) => ({
            id: `gf-chart-${idx}`,
            title: `${sec.ticker} Equity`,
            subtitle: sec.name
        }));
    } else {
        panelsMeta = activeFields.map((f, idx) => ({
            id: `gf-chart-${idx}`,
            title: f.label,
            subtitle: activeSecs.map(s => s.ticker).join(' · ')
        }));
    }

    const panelHeight = panelsMeta.length <= 1 ? 470 : panelsMeta.length === 2 ? 250 : 210;

    const chartsHtml = panelsMeta.length === 0
        ? `<div style="padding:60px 20px; text-align:center; color:var(--text-secondary);">Zaznacz przynajmniej jedną spółkę i jedną metrykę w panelu po prawej stronie.</div>`
        : panelsMeta
              .map(
                  p => `
              <div style="border-bottom:1px solid var(--border-color); padding:8px 10px 6px 10px; background:rgba(0,0,0,0.22);">
                  <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:4px;">
                      <strong style="font-size:12px; color:#FFB300;">${escapeWeiHtml(p.title)}</strong>
                      <span class="wei-dim" style="font-size:11px;">${escapeWeiHtml(p.subtitle)}</span>
                  </div>
                  <div style="height:${panelHeight}px; position:relative;">
                      <canvas id="${p.id}"></canvas>
                  </div>
              </div>`
              )
              .join('');

    // --- PRAWY PANEL (Securities / Fields / Layout) ---
    const sidePanelHtml = gfState.showSidePanel
        ? `<div style="border-left:1px solid var(--border-color); background:#0f131c; display:flex; flex-direction:column; font-size:12px;">
               <!-- 1. Select Securities -->
               <div style="padding:7px 10px; font-weight:700; background:rgba(150,150,150,0.1); border-bottom:1px solid var(--border-color);">Select Securities</div>
               <div style="padding:8px 10px; display:flex; flex-direction:column; gap:7px; border-bottom:1px solid var(--border-color);">
                   <div style="display:flex; gap:5px;">
                       <input id="gf-add-sec-inp" type="text" value="${escapeWeiHtml(gfState.addTickerInput)}" placeholder="<Add a Security>"
                           style="flex:1; min-width:0; background:#d97706; color:#111; font-weight:700; border:none; border-radius:3px; padding:4px 7px; font-size:11.5px; outline:none;" />
                       <button id="gf-browse-sec-btn" class="toggle-btn" style="font-size:11px; padding:4px 8px;">Browse</button>
                   </div>
                   <div style="display:flex; flex-direction:column; gap:4px;">
                       ${gfState.securities
                           .map(
                               s => `
                           <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                               <label style="display:flex; align-items:center; gap:6px; cursor:pointer; color:#FFB300; font-weight:600;">
                                   <input type="checkbox" class="gf-sec-chk" data-tk="${escapeWeiHtml(s.ticker)}" ${s.enabled ? 'checked' : ''} />
                                   <span>${escapeWeiHtml(s.ticker)} Equity</span>
                                   ${s.loading ? '<i class="fa-solid fa-circle-notch fa-spin" style="font-size:10px; color:#38bdf8;"></i>' : ''}
                                   ${s.error ? `<span style="color:#FF5252; font-size:10px;">(${escapeWeiHtml(s.error)})</span>` : ''}
                               </label>
                               ${s.ticker !== gfState.primaryTicker ? `
                               <button class="gf-rem-sec" data-tk="${escapeWeiHtml(s.ticker)}" style="background:none; border:none; color:#ef4444; cursor:pointer; font-size:12px; padding:0 3px;">✕</button>` : ''}
                           </div>`
                           )
                           .join('')}
                   </div>
               </div>

               <!-- 2. Select Fields -->
               <div style="padding:7px 10px; font-weight:700; background:rgba(150,150,150,0.1); border-bottom:1px solid var(--border-color);">Select Fields</div>
               <div style="padding:8px 10px; display:flex; flex-direction:column; gap:7px; border-bottom:1px solid var(--border-color);">
                   <div style="display:flex; gap:5px;">
                       <input id="gf-add-field-inp" list="gf-fields-datalist" type="text" value="${escapeWeiHtml(gfState.addFieldInput)}" placeholder="<Add a Field>"
                           style="flex:1; min-width:0; background:#d97706; color:#111; font-weight:700; border:none; border-radius:3px; padding:4px 7px; font-size:11.5px; outline:none;" />
                       <datalist id="gf-fields-datalist">
                           ${catalog.map(c => `<option value="${escapeWeiHtml(c.label)}">${escapeWeiHtml(c.category)}</option>`).join('')}
                       </datalist>
                       <button id="gf-open-fields-btn" class="toggle-btn" style="font-size:11px; padding:4px 8px;">Fields</button>
                   </div>
                   <div style="display:flex; flex-direction:column; gap:4px; max-height:220px; overflow-y:auto;">
                       ${gfState.fields
                           .map(
                               (f, idx) => `
                           <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                               <label style="display:flex; align-items:center; gap:6px; cursor:pointer; color:#e2e8f0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                                   <input type="checkbox" class="gf-fld-chk" data-id="${escapeWeiHtml(f.id)}" ${f.enabled ? 'checked' : ''} />
                                   <span style="width:8px; height:8px; border-radius:2px; background:${GF_COLORS[idx % GF_COLORS.length]}; flex-shrink:0;"></span>
                                   <span style="color:#FFB300; overflow:hidden; text-overflow:ellipsis;" title="${escapeWeiHtml(f.label)}">${escapeWeiHtml(f.label)}</span>
                               </label>
                               <button class="gf-rem-fld" data-id="${escapeWeiHtml(f.id)}" style="background:none; border:none; color:#ef4444; cursor:pointer; font-size:12px; padding:0 3px;">✕</button>
                           </div>`
                           )
                           .join('')}
                   </div>
               </div>

               <!-- 3. Select Chart Layout -->
               <div style="padding:7px 10px; font-weight:700; background:rgba(150,150,150,0.1); border-bottom:1px solid var(--border-color);">Select Chart Layout</div>
               <div style="padding:9px 10px; display:flex; flex-direction:column; gap:6px;">
                   <label style="display:flex; align-items:center; gap:7px; cursor:pointer; color:#FFB300;">
                       <input type="radio" name="gf-layout" class="gf-layout-rad" value="single" ${gfState.layout === 'single' ? 'checked' : ''} />
                       Single Panel
                   </label>
                   <label style="display:flex; align-items:center; gap:7px; cursor:pointer; color:#FFB300;">
                       <input type="radio" name="gf-layout" class="gf-layout-rad" value="panel_per_field" ${gfState.layout === 'panel_per_field' ? 'checked' : ''} />
                       Panel Per Field
                   </label>
                   <label style="display:flex; align-items:center; gap:7px; cursor:pointer; color:#FFB300;">
                       <input type="radio" name="gf-layout" class="gf-layout-rad" value="panel_per_security" ${gfState.layout === 'panel_per_security' ? 'checked' : ''} />
                       Panel Per Security
                   </label>
               </div>
           </div>`
        : '';

    // --- MODAL 1: POPULAR / ALL FIELDS (jak na 3. screenie) ---
    let fieldsModalHtml = '';
    if (gfState.showFieldsModal) {
        const categories: GfCategory[] = [
            'Income Statement',
            'Balance Sheet',
            'Cash Flow',
            'Profitability & Margins',
            'Leverage & Liquidity',
            'Efficiency & Growth',
            'Valuation & Dividends'
        ];
        const fq = gfState.fieldSearch.trim().toLowerCase();
        const activeIds = new Set(gfState.fields.map(f => f.id));

        const catBoxesHtml = categories
            .map(cat => {
                const items = catalog.filter(c => c.category === cat && (!fq || c.label.toLowerCase().includes(fq)));
                if (items.length === 0) return '';
                return `
                    <div style="background:#0b0e14; border:1px solid #2a2e39; border-radius:4px; overflow:hidden;">
                        <div style="padding:5px 8px; background:#1e293b; color:#e2e8f0; font-weight:700; font-size:11.5px;">${cat}</div>
                        <div style="padding:4px 6px; max-height:175px; overflow-y:auto; display:flex; flex-direction:column; gap:2px;">
                            ${items
                                .map((it, idx) => {
                                    const added = activeIds.has(it.id);
                                    return `
                                    <button class="gf-modal-pick-field" data-id="${escapeWeiHtml(it.id)}" data-label="${escapeWeiHtml(it.label)}" data-fmt="${it.format}"
                                        style="text-align:left; background:${added ? 'rgba(37,99,235,0.28)' : 'transparent'}; border:none; color:${added ? '#38bdf8' : '#FFB300'}; padding:3px 6px; border-radius:3px; cursor:pointer; font-size:11.5px; display:flex; justify-content:space-between;">
                                        <span>${idx + 1}) ${escapeWeiHtml(it.label)}</span>
                                        ${added ? '<span>✓</span>' : ''}
                                    </button>`;
                                })
                                .join('')}
                        </div>
                    </div>`;
            })
            .filter(Boolean)
            .join('');

        fieldsModalHtml = `
            <div id="gf-fields-modal-bg" style="position:fixed; inset:0; background:rgba(0,0,0,0.68); z-index:9999; display:flex; align-items:center; justify-content:center; padding:20px;">
                <div style="background:#111622; border:1px solid #475569; border-radius:6px; width:900px; max-width:95vw; max-height:85vh; display:flex; flex-direction:column; overflow:hidden;">
                    <div style="padding:8px 14px; background:#1e293b; display:flex; justify-content:space-between; align-items:center; gap:12px;">
                        <strong style="color:#fff; font-size:13px;">Popular &amp; All Fundamental Fields (SEC + Ratios)</strong>
                        <input id="gf-modal-field-search" type="text" value="${escapeWeiHtml(gfState.fieldSearch)}" placeholder="Filtruj metryki (np. ROE, Free Cash Flow, Margin)..."
                            style="flex:1; max-width:300px; padding:4px 8px; border-radius:4px; border:1px solid #475569; background:#0b0e14; color:#fff; font-size:12px; outline:none;" />
                        <button id="gf-close-fields-modal" class="toggle-btn" style="font-size:11.5px; padding:4px 10px;">Close</button>
                    </div>
                    <div style="padding:12px; overflow-y:auto; display:grid; grid-template-columns:repeat(auto-fit, minmax(250px, 1fr)); gap:10px;">
                        ${catBoxesHtml || '<div class="wei-dim">Brak pasujących metryk.</div>'}
                    </div>
                </div>
            </div>`;
    }

    // --- MODAL 2: COMPARE MORE SECURITIES (Browse — jak na 2. screenie) ---
    let browseModalHtml = '';
    if (gfState.showBrowseModal) {
        const peerTickers = (similarCompaniesData || []).map((c: any) => ({ ticker: String(c.ticker).toUpperCase(), name: c.name || c.ticker }));
        const wlTickers = getActiveWatchlist().map(t => ({ ticker: t.toUpperCase(), name: currentWatchlistName }));
        const addedSet = new Set(gfState.securities.map(s => s.ticker));

        browseModalHtml = `
            <div id="gf-browse-modal-bg" style="position:fixed; inset:0; background:rgba(0,0,0,0.68); z-index:9999; display:flex; align-items:center; justify-content:center; padding:20px;">
                <div style="background:#111622; border:1px solid #475569; border-radius:6px; width:560px; max-width:94vw; overflow:hidden; display:flex; flex-direction:column;">
                    <div style="padding:9px 14px; background:#1e293b; display:flex; justify-content:space-between; align-items:center;">
                        <strong style="color:#fff; font-size:13px;">Compare More Securities (Peers &amp; Watchlist)</strong>
                        <button id="gf-close-browse-modal" class="toggle-btn" style="font-size:11.5px; padding:3px 10px;">Close</button>
                    </div>
                    <div style="padding:12px; display:grid; grid-template-columns:1fr 1fr; gap:12px; max-height:60vh; overflow-y:auto;">
                        <div>
                            <div style="font-size:11.5px; font-weight:700; color:#e2e8f0; margin-bottom:6px; border-bottom:1px solid #2a2e39; padding-bottom:4px;">RV Comps / Similar Companies</div>
                            ${peerTickers.length === 0
                                ? '<div class="wei-dim" style="font-size:11.5px;">Brak podobnych spółek.</div>'
                                : peerTickers
                                      .map(
                                          p => `
                                      <button class="gf-modal-pick-sec" data-tk="${escapeWeiHtml(p.ticker)}"
                                          style="width:100%; text-align:left; background:${addedSet.has(p.ticker) ? 'rgba(37,99,235,0.28)' : 'transparent'}; border:none; padding:5px 7px; border-radius:3px; cursor:pointer; color:#FFB300; font-size:12px; display:flex; justify-content:space-between;">
                                          <span><strong>${escapeWeiHtml(p.ticker)}</strong> <span class="wei-dim" style="font-size:11px;">${escapeWeiHtml(p.name.slice(0, 18))}</span></span>
                                          ${addedSet.has(p.ticker) ? '<span style="color:#38bdf8;">✓</span>' : '+'}
                                      </button>`
                                      )
                                      .join('')}
                        </div>
                        <div>
                            <div style="font-size:11.5px; font-weight:700; color:#e2e8f0; margin-bottom:6px; border-bottom:1px solid #2a2e39; padding-bottom:4px;">Watchlist: ${escapeWeiHtml(currentWatchlistName)}</div>
                            ${wlTickers
                                .map(
                                    w => `
                                <button class="gf-modal-pick-sec" data-tk="${escapeWeiHtml(w.ticker)}"
                                    style="width:100%; text-align:left; background:${addedSet.has(w.ticker) ? 'rgba(37,99,235,0.28)' : 'transparent'}; border:none; padding:5px 7px; border-radius:3px; cursor:pointer; color:#FFB300; font-size:12px; display:flex; justify-content:space-between;">
                                    <span><strong>${escapeWeiHtml(w.ticker)}</strong> US Equity</span>
                                    ${addedSet.has(w.ticker) ? '<span style="color:#38bdf8;">✓</span>' : '+'}
                                </button>`
                                )
                                .join('')}
                        </div>
                    </div>
                </div>
            </div>`;
    }

    const ranges: (typeof gfState.range)[] = ['3Y', '5Y', '7Y', '10Y', 'MAX'];

    container.innerHTML = `
        ${getWeiCSS()}
        <div class="wei-shell">
            <div class="wei-banner">
                <span>${escapeWeiHtml(primaryBundle.ticker)} US Equity · GF · Graph Fundamentals</span>
                <div style="display:flex; gap:6px; align-items:center;">
                    <button id="gf-toggle-panel-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 9px; font-size:11px; cursor:pointer;">
                        ${gfState.showSidePanel ? 'Hide Side Panel »' : '« Fields/Securities'}
                    </button>
                    <button id="gf-refresh-btn" style="background:rgba(0,0,0,0.28); color:#fff; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:3px 9px; font-size:11px; cursor:pointer;">
                        <i class="fa-solid fa-rotate-right"></i>
                    </button>
                </div>
            </div>

            <!-- Górny pasek: zakresy czasu, okres (Annual/Quarterly), typ wykresu, normalizacja -->
            <div class="wei-toolbar" style="justify-content:space-between;">
                <div style="display:flex; gap:4px; align-items:center; flex-wrap:wrap;">
                    ${ranges
                        .map(
                            r => `
                        <button class="toggle-btn gf-range-btn ${gfState.range === r ? 'active' : ''}" data-range="${r}" style="font-size:11px; padding:3px 9px;">${r}</button>`
                        )
                        .join('')}
                    <select id="gf-period-sel" class="wei-select" style="margin-left:6px;">
                        <option value="quarterly" ${gfState.period === 'quarterly' ? 'selected' : ''}>Quarterly</option>
                        <option value="annual" ${gfState.period === 'annual' ? 'selected' : ''}>Annual</option>
                    </select>
                </div>

                <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
                    <div style="display:flex; gap:3px;">
                        <button class="toggle-btn gf-style-btn ${gfState.chartStyle === 'line' ? 'active' : ''}" data-style="line" style="font-size:11px; padding:3px 9px;">Line</button>
                        <button class="toggle-btn gf-style-btn ${gfState.chartStyle === 'bar' ? 'active' : ''}" data-style="bar" style="font-size:11px; padding:3px 9px;">Bar</button>
                    </div>
                    <label style="font-size:11.5px;">
                        <input type="checkbox" id="gf-norm-chk" ${gfState.normalize ? 'checked' : ''} />
                        Normalize (% Chg)
                    </label>
                </div>
            </div>

            <!-- Główny obszar: Wykresy (lewo) + Prawy panel sterowania -->
            <div style="display:grid; grid-template-columns: ${gfState.showSidePanel ? 'minmax(0, 1fr) 265px' : '1fr'}; align-items:stretch;">
                <div style="display:flex; flex-direction:column;">
                    ${chartsHtml}
                </div>
                ${sidePanelHtml}
            </div>
        </div>
        ${fieldsModalHtml}
        ${browseModalHtml}
    `;

    // Rysowanie wykresów Chart.js
    renderGfCharts(activeSecs, activeFields, cols);

    // --- LISTENERY ---
    document.getElementById('gf-refresh-btn')?.addEventListener('click', () => loadAndRenderGfTab(true));
    document.getElementById('gf-toggle-panel-btn')?.addEventListener('click', () => {
        gfState.showSidePanel = !gfState.showSidePanel;
        renderGfTab();
    });

    container.querySelectorAll('.gf-range-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            gfState.range = (e.currentTarget as HTMLElement).dataset.range as any;
            renderGfTab();
        });
    });

    document.getElementById('gf-period-sel')?.addEventListener('change', (e) => {
        gfState.period = (e.currentTarget as HTMLSelectElement).value as 'annual' | 'quarterly';
        renderGfTab();
    });

    container.querySelectorAll('.gf-style-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            gfState.chartStyle = (e.currentTarget as HTMLElement).dataset.style as 'line' | 'bar';
            renderGfTab();
        });
    });

    document.getElementById('gf-norm-chk')?.addEventListener('change', (e) => {
        gfState.normalize = (e.currentTarget as HTMLInputElement).checked;
        renderGfTab();
    });

    // Dodawanie spółki z pola <Add a Security>
    const secInp = document.getElementById('gf-add-sec-inp') as HTMLInputElement | null;
    secInp?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            const val = secInp.value.trim().toUpperCase();
            gfState.addTickerInput = '';
            if (val) addSecurityToGf(val);
        }
    });

    document.getElementById('gf-browse-sec-btn')?.addEventListener('click', () => {
        gfState.showBrowseModal = true;
        renderGfTab();
    });

    container.querySelectorAll('.gf-sec-chk').forEach(chk => {
        chk.addEventListener('change', (e) => {
            const el = e.currentTarget as HTMLInputElement;
            const item = gfState.securities.find(s => s.ticker === el.dataset.tk);
            if (item) item.enabled = el.checked;
            renderGfTab();
        });
    });

    container.querySelectorAll('.gf-rem-sec').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.tk;
            gfState.securities = gfState.securities.filter(s => s.ticker !== tk);
            renderGfTab();
        });
    });

    // Dodawanie pola z pola <Add a Field> (datalist + Enter)
    const addFieldByLabel = (rawLbl: string) => {
        const clean = rawLbl.trim().toLowerCase();
        if (!clean) return;
        const match = catalog.find(c => c.label.toLowerCase() === clean) || catalog.find(c => c.label.toLowerCase().includes(clean));
        if (!match) return;
        const existing = gfState.fields.find(f => f.id === match.id);
        if (existing) existing.enabled = true;
        else gfState.fields.push({ id: match.id, label: match.label, format: match.format, enabled: true });
        gfState.addFieldInput = '';
        renderGfTab();
    };

    const fldInp = document.getElementById('gf-add-field-inp') as HTMLInputElement | null;
    fldInp?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') addFieldByLabel(fldInp.value);
    });
    fldInp?.addEventListener('change', () => {
        if (catalog.some(c => c.label.toLowerCase() === fldInp.value.trim().toLowerCase())) {
            addFieldByLabel(fldInp.value);
        }
    });

    document.getElementById('gf-open-fields-btn')?.addEventListener('click', () => {
        gfState.showFieldsModal = true;
        renderGfTab();
    });

    container.querySelectorAll('.gf-fld-chk').forEach(chk => {
        chk.addEventListener('change', (e) => {
            const el = e.currentTarget as HTMLInputElement;
            const f = gfState.fields.find(x => x.id === el.dataset.id);
            if (f) f.enabled = el.checked;
            renderGfTab();
        });
    });

    container.querySelectorAll('.gf-rem-fld').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const id = (e.currentTarget as HTMLElement).dataset.id;
            gfState.fields = gfState.fields.filter(x => x.id !== id);
            renderGfTab();
        });
    });

    container.querySelectorAll('.gf-layout-rad').forEach(rad => {
        rad.addEventListener('change', (e) => {
            gfState.layout = (e.currentTarget as HTMLInputElement).value as any;
            renderGfTab();
        });
    });

    // Modale
    document.getElementById('gf-close-fields-modal')?.addEventListener('click', () => {
        gfState.showFieldsModal = false;
        renderGfTab();
    });
    document.getElementById('gf-fields-modal-bg')?.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).id === 'gf-fields-modal-bg') {
            gfState.showFieldsModal = false;
            renderGfTab();
        }
    });

    const modalSearch = document.getElementById('gf-modal-field-search') as HTMLInputElement | null;
    modalSearch?.addEventListener('input', (e) => {
        gfState.fieldSearch = (e.currentTarget as HTMLInputElement).value;
        renderGfTab();
        const fresh = document.getElementById('gf-modal-field-search') as HTMLInputElement | null;
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
    });

    container.querySelectorAll('.gf-modal-pick-field').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const el = e.currentTarget as HTMLElement;
            const id = el.dataset.id!;
            const label = el.dataset.label!;
            const format = (el.dataset.fmt || 'currency') as ValueFormat;
            const idx = gfState.fields.findIndex(f => f.id === id);
            if (idx >= 0) gfState.fields.splice(idx, 1);
            else gfState.fields.push({ id, label, format, enabled: true });
            renderGfTab();
        });
    });

    document.getElementById('gf-close-browse-modal')?.addEventListener('click', () => {
        gfState.showBrowseModal = false;
        renderGfTab();
    });
    document.getElementById('gf-browse-modal-bg')?.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).id === 'gf-browse-modal-bg') {
            gfState.showBrowseModal = false;
            renderGfTab();
        }
    });

    container.querySelectorAll('.gf-modal-pick-sec').forEach(btn => {
        btn.addEventListener('click', (e) => {
            const tk = (e.currentTarget as HTMLElement).dataset.tk;
            if (!tk) return;
            const exists = gfState.securities.some(s => s.ticker === tk);
            if (exists && tk !== gfState.primaryTicker) {
                gfState.securities = gfState.securities.filter(s => s.ticker !== tk);
                renderGfTab();
            } else {
                addSecurityToGf(tk);
            }
        });
    });
}




// ==========================================
// --- SUB-TAB: SEGMENTS (SEC XBRL R*.htm) ---
// ==========================================

const SEGMENTS_PALETTE = [
    '#448AFF', '#3CD859', '#FFB300', '#B388FF', '#00B0FF',
    '#FF7043', '#26A69A', '#EC407A', '#9CCC65', '#78909C'
];

const segmentsState = {
    loading: false,
    loadedKey: null as string | null,
    data: null as any,
    selectedGroupId: null as string | null
};

let segBarChartInstance: any = null;
let segPieChartInstance: any = null;

function destroySegmentCharts() {
    if (segBarChartInstance) { segBarChartInstance.destroy(); segBarChartInstance = null; }
    if (segPieChartInstance) { segPieChartInstance.destroy(); segPieChartInstance = null; }
}

async function loadAndRenderSegmentsTab(forceRefresh = false) {
    if (!currentLoadedTicker) {
        renderSegmentsTab();
        return;
    }

    const tk = currentLoadedTicker.toUpperCase();
    const key = `${tk}::${currentPeriod}`;
    if (!forceRefresh && segmentsState.loadedKey === key && segmentsState.data) {
        renderSegmentsTab();
        return;
    }

    segmentsState.loading = true;
    renderSegmentsTab();

    try {
        const api = (window as any).electronAPI;
        const res = api?.getSegmentsData
            ? await api.getSegmentsData({
                  ticker: tk,
                  period: currentPeriod,
                  forceRefresh
              })
            : { groups: [], error: 'Brak metody getSegmentsData w preload.ts.' };

        if (currentLoadedTicker?.toUpperCase() === tk) {
            segmentsState.data = res;
            segmentsState.loadedKey = key;
            segmentsState.selectedGroupId = res?.groups?.[0]?.id || null;
        }
    } catch (err: any) {
        if (currentLoadedTicker?.toUpperCase() === tk) {
            segmentsState.data = { groups: [], error: err?.message || 'Błąd ładowania segmentów.' };
        }
    } finally {
        segmentsState.loading = false;
        if (currentMainTab === 'statements' && currentTab === 'segments') {
            renderSegmentsTab();
        }
    }
}

function renderSegmentsTab() {
    const container = document.getElementById('table-container');
    if (!container) return;

    destroySegmentCharts();

    if (!currentLoadedTicker) {
        container.innerHTML = `<div style="text-align:center; padding:60px 20px; color:var(--text-secondary);">Wybierz spółkę, aby zobaczyć podział na segmenty.</div>`;
        return;
    }

    if (segmentsState.loading) {
        container.innerHTML = `
            <div style="text-align:center; padding:64px 20px; color:var(--text-secondary);">
                <i class="fa-solid fa-circle-notch fa-spin" style="font-size:20px; margin-bottom:10px; display:block; color:var(--accent-color, #2962FF);"></i>
                Pobieranie segmentów z SEC EDGAR (${currentPeriod === 'annual' ? '10-K' : '10-Q'}) dla <strong>${escapeWeiHtml(currentLoadedTicker)}</strong>...
            </div>`;
        return;
    }

    const d = segmentsState.data;
    const groups: any[] = d?.groups || [];

    if (!d || groups.length === 0) {
        container.innerHTML = `
            <div style="text-align:center; padding:54px 20px; color:var(--text-secondary); background:var(--bg-secondary); border:1px dashed var(--border-color); border-radius:8px;">
                <div style="margin-bottom:10px;">${escapeWeiHtml(d?.error || 'Brak danych segmentowych dla tej spółki.')}</div>
                <button id="seg-refresh-btn" class="toggle-btn" style="font-size:12px; padding:5px 12px;">Spróbuj ponownie</button>
            </div>`;
        document.getElementById('seg-refresh-btn')?.addEventListener('click', () => loadAndRenderSegmentsTab(true));
        return;
    }

    const activeGroup = groups.find(g => g.id === segmentsState.selectedGroupId) || groups[0];
    segmentsState.selectedGroupId = activeGroup.id;

    const periods: string[] = activeGroup.periods || [];
    const latestP = periods[periods.length - 1];
    const prevP = periods.length >= 2 ? periods[periods.length - 2] : null;
    const rows: any[] = activeGroup.rows || [];
    const dataRows = rows.filter(r => !r.isTotal);
    const totalRow = rows.find(r => r.isTotal) || null;

    const latestTotal = totalRow?.values?.[latestP]
        ?? dataRows.reduce((s, r) => s + Math.max(0, Number(r.values?.[latestP] ?? 0)), 0);

    const kindLabels: Record<string, string> = {
        business: 'Business Segments',
        disaggregation: 'Products / Disaggregated',
        geography: 'Geography'
    };

    const groupButtonsHtml = groups
        .map(g => `
            <button class="toggle-btn seg-grp-btn ${g.id === activeGroup.id ? 'active' : ''}" data-gid="${escapeWeiHtml(g.id)}" style="font-size:12px; padding:5px 12px;">
                ${kindLabels[g.kind] || escapeWeiHtml(g.title)}
            </button>
        `)
        .join('');

    const tbodyHtml = rows
        .map((r, idx) => {
            const curVal = r.values?.[latestP];
            const prevVal = prevP ? r.values?.[prevP] : null;
            const sharePct = !r.isTotal && latestTotal > 0 && curVal != null ? (curVal / latestTotal) * 100 : (r.isTotal ? 100 : null);
            const yoyPct = curVal != null && prevVal != null && prevVal !== 0 ? ((curVal - prevVal) / Math.abs(prevVal)) * 100 : null;
            const yoyColor = yoyPct == null ? 'var(--text-secondary)' : yoyPct >= 0 ? 'var(--green, #3CD859)' : 'var(--red, #FF5252)';
            const colorDot = !r.isTotal
                ? `<span style="display:inline-block; width:9px; height:9px; border-radius:2px; background:${SEGMENTS_PALETTE[idx % SEGMENTS_PALETTE.length]}; margin-right:7px;"></span>`
                : '';

            return `
                <tr class="${r.isTotal ? 'row-total' : 'row-normal'}">
                    <td class="sticky-col" style="text-align:left; font-weight:${r.isTotal ? '700' : '500'};">
                        ${colorDot}${escapeWeiHtml(r.label)}
                    </td>
                    ${periods
                        .map(p => {
                            const v = r.values?.[p];
                            return `<td>${v != null ? formatTypedValue(v, 'currency') : '—'}</td>`;
                        })
                        .join('')}
                    <td style="font-weight:600; color:var(--text-primary);">${sharePct != null ? sharePct.toFixed(1) + '%' : '—'}</td>
                    <td style="font-weight:600; color:${yoyColor};">${yoyPct != null ? `${yoyPct >= 0 ? '+' : ''}${yoyPct.toFixed(1)}%` : '—'}</td>
                </tr>`;
        })
        .join('');

    container.innerHTML = `
        <div style="display:flex; flex-direction:column; gap:18px; margin-top:6px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
                <div style="display:flex; gap:6px; flex-wrap:wrap; align-items:center;">
                    ${groupButtonsHtml}
                </div>
                <div style="display:flex; gap:8px; align-items:center;">
                    <span style="font-size:11.5px; color:var(--text-secondary);">Values in $M · ${escapeWeiHtml(activeGroup.title)}</span>
                    <button id="seg-open-sec" class="toggle-btn" style="font-size:11.5px; padding:4px 10px; color:#448AFF;">SEC Table ↗</button>
                    <button id="seg-refresh-btn" class="toggle-btn" style="font-size:11.5px; padding:4px 10px;">
                        <i class="fa-solid fa-rotate-right"></i>
                    </button>
                </div>
            </div>

            <!-- Wykresy: Stacked Bar (historia) + Doughnut (udział w ostatnim okresie) -->
            <div style="display:grid; grid-template-columns: minmax(340px, 1.55fr) minmax(240px, 0.85fr); gap:16px;">
                <div style="background:var(--bg-secondary); border:1px solid var(--border-color); border-radius:8px; padding:14px;">
                    <div style="font-size:12.5px; font-weight:700; color:var(--text-primary); margin-bottom:8px;">Segment Breakdown History</div>
                    <div style="height:260px; position:relative;">
                        <canvas id="seg-bar-chart"></canvas>
                    </div>
                </div>
                <div style="background:var(--bg-secondary); border:1px solid var(--border-color); border-radius:8px; padding:14px;">
                    <div style="font-size:12.5px; font-weight:700; color:var(--text-primary); margin-bottom:8px;">Share in ${escapeWeiHtml(latestP || '')}</div>
                    <div style="height:260px; position:relative;">
                        <canvas id="seg-pie-chart"></canvas>
                    </div>
                </div>
            </div>

            <!-- Tabela segmentów -->
            <div style="overflow-x:auto; border-radius:8px; border:1px solid var(--border-color);">
                <table class="tv-table" style="width:100%; margin-bottom:0;">
                    <thead>
                        <tr>
                            <th class="sticky-col" style="text-align:left; min-width:220px;">Segment</th>
                            ${periods.map(p => `<th>${escapeWeiHtml(p)}</th>`).join('')}
                            <th>% Share (${escapeWeiHtml(latestP || '')})</th>
                            <th>Change</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tbodyHtml}
                    </tbody>
                </table>
            </div>
        </div>
    `;

    // 1. Wykres słupkowy skumulowany
    const barCtx = document.getElementById('seg-bar-chart') as HTMLCanvasElement | null;
    if (barCtx && dataRows.length > 0) {
        segBarChartInstance = new Chart(barCtx, {
            type: 'bar',
            data: {
                labels: periods,
                datasets: dataRows.slice(0, 10).map((r, idx) => ({
                    label: r.label,
                    data: periods.map(p => r.values?.[p] ?? 0),
                    backgroundColor: SEGMENTS_PALETTE[idx % SEGMENTS_PALETTE.length],
                    borderRadius: 2
                }))
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'bottom', labels: { color: 'var(--text-primary)', boxWidth: 10, font: { size: 11 } } },
                    tooltip: {
                        callbacks: {
                            label: (c: any) => `${c.dataset.label}: ${formatTypedValue(c.parsed.y, 'currency')}M`
                        }
                    }
                },
                scales: {
                    x: { stacked: true, grid: { display: false }, ticks: { color: 'var(--text-secondary)' } },
                    y: {
                        stacked: true,
                        grid: { color: 'rgba(150,150,150,0.1)' },
                        ticks: {
                            color: 'var(--text-secondary)',
                            callback: (v: any) => Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(1) + 'B' : (v / 1e6).toFixed(0) + 'M'
                        }
                    }
                }
            }
        });
    }

    // 2. Wykres kołowy (Doughnut) dla najnowszego okresu
    const pieCtx = document.getElementById('seg-pie-chart') as HTMLCanvasElement | null;
    const pieRows = dataRows.filter(r => (r.values?.[latestP] ?? 0) > 0).slice(0, 10);
    if (pieCtx && pieRows.length > 0) {
        segPieChartInstance = new Chart(pieCtx, {
            type: 'doughnut',
            data: {
                labels: pieRows.map(r => r.label),
                datasets: [{
                    data: pieRows.map(r => r.values?.[latestP] ?? 0),
                    backgroundColor: pieRows.map((_, i) => SEGMENTS_PALETTE[i % SEGMENTS_PALETTE.length]),
                    borderWidth: 1,
                    borderColor: 'rgba(0,0,0,0.35)'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'right', labels: { color: 'var(--text-primary)', boxWidth: 10, font: { size: 11 } } },
                    tooltip: {
                        callbacks: {
                            label: (c: any) => {
                                const val = Number(c.parsed || 0);
                                const pct = latestTotal > 0 ? ((val / latestTotal) * 100).toFixed(1) : '0.0';
                                return `${c.label}: ${formatTypedValue(val, 'currency')}M (${pct}%)`;
                            }
                        }
                    }
                }
            }
        });
    }

    container.querySelectorAll('.seg-grp-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            segmentsState.selectedGroupId = (e.currentTarget as HTMLElement).dataset.gid || null;
            renderSegmentsTab();
        });
    });

    document.getElementById('seg-refresh-btn')?.addEventListener('click', () => loadAndRenderSegmentsTab(true));
    document.getElementById('seg-open-sec')?.addEventListener('click', () => {
        if (activeGroup?.filingUrl) openInAppDoc(activeGroup.filingUrl, `${currentLoadedTicker} · ${activeGroup.title}`);
    });
}
