import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('electronAPI', {
    fetchSecData: (ticker: string) => ipcRenderer.invoke('fetch-sec-data', ticker),
    fetchWatchlistQuotes: (tickers: string[]) => ipcRenderer.invoke('fetch-watchlist-quotes', tickers),
    getHistoricalPrices: (ticker: string) => ipcRenderer.invoke('get-historical-prices', ticker),
    getYahooQuote: (ticker: string) => ipcRenderer.invoke('get-yahoo-quote', ticker), 
    getCompanyNews: (ticker: string) => ipcRenderer.invoke('get-company-news', ticker),
    getSectorHistoricalPrices: (sector: string) => ipcRenderer.invoke('get-sector-historical-prices', sector),
    getSimilarCompanies: (ticker:string) => ipcRenderer.invoke('get-similar-companies', ticker),
    getMacroData: (countryCode: string) => ipcRenderer.invoke('get-macro-data', countryCode),
    getEarningsData: (ticker:string) => ipcRenderer.invoke('get-earnings-data', ticker),
    getSplits: (ticker:string) => ipcRenderer.invoke('getSplits', ticker),
    getFallbackEps: (ticker: string) => ipcRenderer.invoke('get-fallback-eps', ticker),
    getDividends: (ticker: string) => ipcRenderer.invoke('getDividends', ticker),
    getFinvizData: (ticker: string) => ipcRenderer.invoke('get-finviz-data', ticker),
    getNormalizedIncome: (ticker: string) => ipcRenderer.invoke('get-normalized-income', ticker),
    taChart: (params: { symbol: string; interval?: string; range?: string }) => ipcRenderer.invoke('ta-chart', params),
    taQuote: (symbol: string) => ipcRenderer.invoke('ta-quote', symbol),
    taSearch: (query: string) => ipcRenderer.invoke('ta-search', query),
    getCalendarEarnings: (tickers: string[], forceRefresh?: boolean) =>
        ipcRenderer.invoke('get-calendar-earnings', tickers, forceRefresh),
    getCalendarMacro: (params: { fromIso: string; toIso: string; countries: string[]; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-calendar-macro', params),
    runEquityScreener: (params: any) => ipcRenderer.invoke('run-equity-screener', params),
    getAnalystRecommendations: (ticker: string) =>
    ipcRenderer.invoke('get-analyst-recommendations', ticker),
    getSecurityOwnership: (ticker: string) =>
    ipcRenderer.invoke('get-security-ownership', ticker),
    getSecFilings: (ticker: string) => ipcRenderer.invoke('get-sec-filings', ticker),
    getSupplyChain: (params: { ticker: string; llmConfig?: any; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-supply-chain', params),
    getSupplyChainQuotes: (tickers: string[]) =>
        ipcRenderer.invoke('get-supply-chain-quotes', tickers),
    getLocalLlamaStatus: () =>
        ipcRenderer.invoke('splc-llama-status-get'),
    downloadLocalLlama: () =>
        ipcRenderer.invoke('splc-llama-download'),
    unloadLocalLlama: () =>
        ipcRenderer.invoke('splc-llama-unload'),
    onLocalLlamaProgress: (callback: (data: any) => void) => {
        const listener = (_event: any, data: any) => callback(data);
        ipcRenderer.on('splc-llama-progress', listener);
        return () => ipcRenderer.removeListener('splc-llama-progress', listener);
    },

    getTranscriptData: (params: { ticker: string; companyName?: string; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('transcript-fetch', params),
    analyzeTranscriptWithLlama: (params: { ticker: string }) =>
        ipcRenderer.invoke('transcript-analyze-llama', params),
    analyzeCustomTranscript: (params: { ticker: string; companyName?: string; rawText: string; title?: string }) =>
        ipcRenderer.invoke('transcript-analyze-custom', params),

    getEsgData: (params: { ticker: string; lsegQuery?: string | null; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-esg-data', params),

    getCompanyNewsFull: (params: { ticker: string; companyName?: string; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-company-news-full', params),
    getTopNews: (forceRefresh?: boolean) =>
        ipcRenderer.invoke('get-top-news', forceRefresh),
    getNewsArticle: (url: string) =>
        ipcRenderer.invoke('get-news-article', url),
    openInAppDocument: (params: { url: string; title?: string }) =>
        ipcRenderer.invoke('open-in-app-document', params),

    getGlobalCorporateActions: (params: { category: string; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-global-corporate-actions', params),
    getTickerCorporateActions: (params: { ticker: string; companyName?: string; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-ticker-corporate-actions', params),
    getKpicData: (params: any) => ipcRenderer.invoke('get-kpic-data', params),
    getWeiOverview: (params?: { period?: string; targetCurrency?: string; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-wei-overview', params),
    getWeiImap: (params: { indexId: string; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-wei-imap', params),
    getCompanyRisks: (params: { ticker: string; formType?: '10-K' | '10-Q'; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-company-risks', params),
    getEcfcData: (params: any) => ipcRenderer.invoke('get-ecfc-data', params),
    getWirpData: (params?: any) => ipcRenderer.invoke('get-wirp-data', params),

    getIfmoData: (params?: any) => ipcRenderer.invoke('get-ifmo-data', params),
    getCrisData: (params?: any) => ipcRenderer.invoke('get-cris-data', params),
    getEcsuData: (params?: any) => ipcRenderer.invoke('get-ecsu-data', params),

    pfInvoke: (channel: string, ...args: any[]) => {
            if (channel.startsWith('pf-') || channel === 'get-yahoo-quote') {
                return ipcRenderer.invoke(channel, ...args);
            }
            throw new Error(`Niedozwolony kanał Portfolio IPC: ${channel}`);
        },
    getRvData: (params: any) => ipcRenderer.invoke('get-rv-data', params),
    getEqrvData: (params: any) => ipcRenderer.invoke('get-eqrv-data', params),
    getBetaData: (params: any) => ipcRenderer.invoke('get-beta-data', params),

    searchInvestors: (query: string) => ipcRenderer.invoke('ip-search-investors', query),
    getInvestorProfile: (params: { cik: string; quarters?: number; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('ip-get-investor-profile', params),

    getOptionChain: (params: { ticker: string; expirationIso?: string; forceRefresh?: boolean }) =>
    ipcRenderer.invoke('omon-get-chain', params),
    getSegmentsData: (params: { ticker: string; period?: 'annual' | 'quarterly'; forceRefresh?: boolean }) =>
        ipcRenderer.invoke('get-segments-data', params),
    getCompData: (params: any) => ipcRenderer.invoke('get-comp-data', params),

    getIndexHistoricalPe: (params: any) => ipcRenderer.invoke('get-index-historical-pe', params),




});

