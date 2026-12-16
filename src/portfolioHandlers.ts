import { ipcMain, shell } from 'electron';
import {
    initPortfolioDB,
    addDeposit,
    getDeposits,
    updateDeposit,
    deleteDeposit,
    addProfit,
    getProfits,
    updateProfit,
    deleteProfit,
    addAsset,
    getAssets,
    updateAssetQuantity,
    deleteAsset,
    addJournalEntry,
    getJournalEntries,
    updateJournalEntry,
    deleteJournalEntry,
    addWatchlistTicker,
    getWatchlist,
    deleteWatchlistTicker
} from './portfolioDatabase';

export function registerPortfolioHandlers(yahooFinance: any) {
    initPortfolioDB();

    // Depozyty
    ipcMain.handle('pf-add-deposit', async (_e, deposit: any) => addDeposit(deposit));
    ipcMain.handle('pf-get-deposits', async () => getDeposits());
    ipcMain.handle('pf-update-deposit', async (_e, id: number, deposit: any) => updateDeposit(id, deposit));
    ipcMain.handle('pf-delete-deposit', async (_e, id: number) => deleteDeposit(id));

    // Zyski i podatki
    ipcMain.handle('pf-add-profit', async (_e, profit: any) => addProfit(profit));
    ipcMain.handle('pf-get-profits', async () => getProfits());
    ipcMain.handle('pf-update-profit', async (_e, id: number, profit: any) => updateProfit(id, profit));
    ipcMain.handle('pf-delete-profit', async (_e, id: number) => deleteProfit(id));

    // Aktywa (Akcje / Obligacje)
    ipcMain.handle('pf-add-asset', async (_e, asset: any) => addAsset(asset));
    ipcMain.handle('pf-get-assets', async () => getAssets());
    ipcMain.handle('pf-update-asset-quantity', async (_e, payload: { id: number; quantity: number }) =>
        updateAssetQuantity(payload.id, payload.quantity)
    );
    ipcMain.handle('pf-delete-asset', async (_e, id: number) => deleteAsset(id));

    // Dziennik transakcji
    ipcMain.handle('pf-add-journal-entry', async (_e, entry: any) => addJournalEntry(entry));
    ipcMain.handle('pf-get-journal-entries', async () => getJournalEntries());
    ipcMain.handle('pf-update-journal-entry', async (_e, payload: { id: number; entry: any }) =>
        updateJournalEntry(payload.id, payload.entry)
    );
    ipcMain.handle('pf-delete-journal-entry', async (_e, id: number) => deleteJournalEntry(id));

    // Watchlista portfelowa
    ipcMain.handle('pf-add-watchlist-ticker', async (_e, ticker: string) => addWatchlistTicker(ticker));
    ipcMain.handle('pf-get-watchlist', async () => getWatchlist());
    ipcMain.handle('pf-delete-watchlist-ticker', async (_e, id: number) => deleteWatchlistTicker(id));

    // Yahoo Finance & linki zewnętrzne
    ipcMain.handle('pf-get-ticker-price', async (_e, ticker: string) => {
        try {
            const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}`);
            if (!response.ok) return null;
            const data: any = await response.json();
            return data?.chart?.result?.[0]?.meta?.regularMarketPrice ?? null;
        } catch (error) {
            console.error('[Portfolio] Błąd pobierania kursu:', error);
            return null;
        }
    });

    ipcMain.handle('pf-get-yahoo-fundamentals', async (_e, ticker: string) => {
        try {
            return await yahooFinance.quoteSummary(
                ticker,
                { modules: ['summaryDetail', 'defaultKeyStatistics', 'price'] },
                { validateResult: false }
            );
        } catch (e) {
            console.error('[Portfolio] Błąd pobierania fundamentów dla:', ticker, e);
            return null;
        }
    });

    ipcMain.handle('pf-open-external', async (_e, url: string) => {
        if (url && /^https?:\/\//i.test(url)) {
            await shell.openExternal(url);
        }
        return { ok: true };
    });
}
