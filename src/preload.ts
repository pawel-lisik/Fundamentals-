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

});

