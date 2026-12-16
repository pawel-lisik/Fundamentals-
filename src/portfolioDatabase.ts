import * as path from 'path';
import { app } from 'electron';

const sqlite3 = require('sqlite3') as typeof import('sqlite3');

const dbPath = path.join(app.getPath('userData'), 'portfolio.db');
export const db = new sqlite3.Database(dbPath);

export function initPortfolioDB() {
    db.serialize(() => {
        db.run(`CREATE TABLE IF NOT EXISTS deposits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT,
            amount REAL,
            currency TEXT,
            exchange_rate REAL,
            amount_pln REAL,
            destination TEXT
        )`);

        db.run(`ALTER TABLE deposits ADD COLUMN target_currency TEXT DEFAULT NULL`, () => {});

        db.run(`CREATE TABLE IF NOT EXISTS assets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT,
            type TEXT,
            purchase_date TEXT,
            price REAL,
            quantity REAL,
            coupon_date TEXT,
            coupon_rate REAL,
            coupon_freq TEXT
        )`);

        db.run(`ALTER TABLE assets ADD COLUMN currency TEXT DEFAULT 'PLN'`, () => {});
        db.run(`ALTER TABLE assets ADD COLUMN coupon_tax REAL DEFAULT 0`, () => {});

        db.run(`CREATE TABLE IF NOT EXISTS profits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT,
            broker TEXT,
            category TEXT,
            amount REAL,
            tax REAL
        )`);

        db.run(`ALTER TABLE profits ADD COLUMN withheld_pct REAL DEFAULT 19`, () => {});

        db.run(`CREATE TABLE IF NOT EXISTS journal (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            date TEXT,
            buy_reason TEXT,
            sell_reason TEXT,
            closed_on_plan TEXT,
            followed_strategy TEXT,
            improvement TEXT,
            profit_percent REAL,
            rating INTEGER,
            image_data TEXT
        )`);

        db.run(`CREATE TABLE IF NOT EXISTS watchlist (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticker TEXT UNIQUE,
            date_added TEXT
        )`);
    });
}

export const addDeposit = (deposit: any): Promise<number> =>
    new Promise((resolve, reject) => {
        const stmt = db.prepare(
            `INSERT INTO deposits (date, amount, currency, exchange_rate, amount_pln, target_currency, destination) VALUES (?, ?, ?, ?, ?, ?, ?)`
        );
        stmt.run(
            [deposit.date, deposit.amount, deposit.currency, deposit.exchange_rate, deposit.amount_pln, deposit.target_currency ?? null, deposit.destination],
            function (this: any, err: Error | null) {
                if (err) reject(err);
                else resolve(this.lastID);
            }
        );
    });

export const getDeposits = (): Promise<any[]> =>
    new Promise((resolve, reject) => {
        db.all(`SELECT * FROM deposits ORDER BY date DESC`, (err: Error | null, rows: any[]) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });

export const updateDeposit = (id: number, deposit: any): Promise<number> =>
    new Promise((resolve, reject) => {
        db.run(
            `UPDATE deposits 
             SET date = ?, amount = ?, currency = ?, exchange_rate = ?, amount_pln = ?, target_currency = ?, destination = ? 
             WHERE id = ?`,
            [deposit.date, deposit.amount, deposit.currency, deposit.exchange_rate, deposit.amount_pln, deposit.target_currency ?? null, deposit.destination, id],
            function (this: any, err: Error | null) {
                if (err) reject(err);
                else resolve(this.changes);
            }
        );
    });

export const deleteDeposit = (id: number): Promise<number> =>
    new Promise((resolve, reject) => {
        db.run(`DELETE FROM deposits WHERE id = ?`, [id], function (this: any, err: Error | null) {
            if (err) reject(err);
            else resolve(this.changes);
        });
    });

export const addProfit = (profit: any): Promise<number> =>
    new Promise((resolve, reject) => {
        const stmt = db.prepare(
            `INSERT INTO profits (date, broker, category, amount, tax, withheld_pct) VALUES (?, ?, ?, ?, ?, ?)`
        );
        stmt.run(
            [profit.date, profit.broker, profit.category, profit.amount, profit.tax, profit.withheld_pct],
            function (this: any, err: Error | null) {
                if (err) reject(err);
                else resolve(this.lastID);
            }
        );
    });

export const updateProfit = (id: number, profit: any): Promise<void> =>
    new Promise((resolve, reject) => {
        db.run(
            `UPDATE profits SET date = ?, broker = ?, category = ?, amount = ?, tax = ?, withheld_pct = ? WHERE id = ?`,
            [profit.date, profit.broker, profit.category, profit.amount, profit.tax, profit.withheld_pct, id],
            (err: Error | null) => {
                if (err) reject(err);
                else resolve();
            }
        );
    });

export const getProfits = (): Promise<any[]> =>
    new Promise((resolve, reject) => {
        db.all(`SELECT * FROM profits ORDER BY date DESC`, (err: Error | null, rows: any[]) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });

export const deleteProfit = (id: number): Promise<void> =>
    new Promise((resolve, reject) => {
        db.run(`DELETE FROM profits WHERE id = ?`, [id], (err: Error | null) => {
            if (err) reject(err);
            else resolve();
        });
    });

export const addAsset = (asset: any): Promise<number> =>
    new Promise((resolve, reject) => {
        const stmt = db.prepare(
            `INSERT INTO assets (name, type, purchase_date, price, quantity, coupon_date, coupon_rate, coupon_freq, currency, coupon_tax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        const safeCurrency = asset.currency ? asset.currency : 'PLN';
        stmt.run(
            [asset.name, asset.type, asset.purchase_date, asset.price, asset.quantity, asset.coupon_date, asset.coupon_rate, asset.coupon_freq, safeCurrency, asset.coupon_tax],
            function (this: any, err: Error | null) {
                if (err) reject(err);
                else resolve(this.lastID);
            }
        );
    });

export const getAssets = (): Promise<any[]> =>
    new Promise((resolve, reject) => {
        db.all(`SELECT * FROM assets ORDER BY purchase_date DESC`, (err: Error | null, rows: any[]) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });

export const updateAssetQuantity = (id: number, quantity: number): Promise<void> =>
    new Promise((resolve, reject) => {
        db.run(`UPDATE assets SET quantity = ? WHERE id = ?`, [quantity, id], (err: Error | null) => {
            if (err) reject(err);
            else resolve();
        });
    });

export const deleteAsset = (id: number): Promise<void> =>
    new Promise((resolve, reject) => {
        db.run(`DELETE FROM assets WHERE id = ?`, [id], (err: Error | null) => {
            if (err) reject(err);
            else resolve();
        });
    });

export const addJournalEntry = (entry: any): Promise<number> =>
    new Promise((resolve, reject) => {
        const stmt = db.prepare(
            `INSERT INTO journal (date, buy_reason, sell_reason, closed_on_plan, followed_strategy, improvement, profit_percent, rating, image_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        stmt.run(
            [entry.date, entry.buy_reason, entry.sell_reason, entry.closed_on_plan, entry.followed_strategy, entry.improvement, entry.profit_percent, entry.rating, entry.image_data],
            function (this: any, err: Error | null) {
                if (err) reject(err);
                else resolve(this.lastID);
            }
        );
    });

export const getJournalEntries = (): Promise<any[]> =>
    new Promise((resolve, reject) => {
        db.all(`SELECT * FROM journal ORDER BY date DESC, id DESC`, (err: Error | null, rows: any[]) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });

export const updateJournalEntry = (id: number, entry: any): Promise<void> =>
    new Promise((resolve, reject) => {
        const stmt = db.prepare(
            `UPDATE journal SET date = ?, buy_reason = ?, sell_reason = ?, closed_on_plan = ?, followed_strategy = ?, improvement = ?, profit_percent = ?, rating = ?, image_data = ? WHERE id = ?`
        );
        stmt.run(
            [entry.date, entry.buy_reason, entry.sell_reason, entry.closed_on_plan, entry.followed_strategy, entry.improvement, entry.profit_percent, entry.rating, entry.image_data, id],
            (err: Error | null) => {
                if (err) reject(err);
                else resolve();
            }
        );
    });

export const deleteJournalEntry = (id: number): Promise<void> =>
    new Promise((resolve, reject) => {
        db.run(`DELETE FROM journal WHERE id = ?`, [id], (err: Error | null) => {
            if (err) reject(err);
            else resolve();
        });
    });

export const addWatchlistTicker = (ticker: string): Promise<void> =>
    new Promise((resolve, reject) => {
        const stmt = db.prepare(`INSERT OR IGNORE INTO watchlist (ticker, date_added) VALUES (?, ?)`);
        stmt.run([ticker, new Date().toISOString().split('T')[0]], (err: Error | null) => {
            if (err) reject(err);
            else resolve();
        });
    });

export const getWatchlist = (): Promise<any[]> =>
    new Promise((resolve, reject) => {
        db.all(`SELECT * FROM watchlist ORDER BY ticker ASC`, (err: Error | null, rows: any[]) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });

export const deleteWatchlistTicker = (id: number): Promise<void> =>
    new Promise((resolve, reject) => {
        const stmt = db.prepare(`DELETE FROM watchlist WHERE id = ?`);
        stmt.run([id], (err: Error | null) => {
            if (err) reject(err);
            else resolve();
        });
    });
