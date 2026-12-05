import * as path from 'path';
import * as fs from 'fs';
import { app, BrowserWindow } from 'electron';

const LOCAL_LLAMA_FILENAME = 'Llama-3.2-3B-Instruct-Q4_K_M.gguf';
const LOCAL_LLAMA_URL =
    'https://' +
    'huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf';

const LOCAL_LLAMA_IDLE_MS = 3 * 60 * 1000;

let localLlamaInstance: any = null;
let localLlamaModel: any = null;
let localLlamaIdleTimer: ReturnType<typeof setTimeout> | null = null;
let localLlamaDownloading = false;
let localLlamaDownloadPct = 0;
let localLlamaLoadPromise: Promise<{ llama: any; model: any }> | null = null;
let localLlamaQueue: Promise<any> = Promise.resolve();

export function getLocalLlamaModelPath(): string {
    const dir = path.join(app.getPath('userData'), 'models');
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
    return path.join(dir, LOCAL_LLAMA_FILENAME);
}

export function isLocalLlamaDownloaded(): boolean {
    try {
        const p = getLocalLlamaModelPath();
        if (!fs.existsSync(p)) return false;
        return fs.statSync(p).size > 1_500_000_000;
    } catch {
        return false;
    }
}

export function getLocalLlamaStatus() {
    return {
        downloaded: isLocalLlamaDownloaded(),
        ramLoaded: Boolean(localLlamaModel),
        downloading: localLlamaDownloading,
        progressPct: localLlamaDownloadPct,
        modelPath: getLocalLlamaModelPath()
    };
}

export function broadcastLlamaStatus(payload: {
    stage: 'idle' | 'downloading' | 'loading_ram' | 'inferring' | 'ready' | 'unloaded' | 'error';
    progressPct?: number;
    downloadedMB?: number;
    totalMB?: number;
    message?: string;
}) {
    const full = {
        ...payload,
        ramLoaded: Boolean(localLlamaModel),
        downloaded: isLocalLlamaDownloaded()
    };
    BrowserWindow.getAllWindows().forEach(win => {
        if (!win.isDestroyed()) {
            win.webContents.send('splc-llama-progress', full);
        }
    });
}

function touchLocalLlamaIdleTimer() {
    if (localLlamaIdleTimer) clearTimeout(localLlamaIdleTimer);
    localLlamaIdleTimer = setTimeout(() => {
        unloadLocalLlamaFromRam();
    }, LOCAL_LLAMA_IDLE_MS);
}

export async function downloadLocalLlamaModelFile(): Promise<string> {
    const destPath = getLocalLlamaModelPath();
    if (isLocalLlamaDownloaded()) return destPath;
    if (localLlamaDownloading) throw new Error('Llama-3.2-3B download already in progress.');

    localLlamaDownloading = true;
    localLlamaDownloadPct = 0;
    const partPath = destPath + '.part';

    try {
        broadcastLlamaStatus({
            stage: 'downloading',
            progressPct: 0,
            message: 'Connecting to HuggingFace (Llama-3.2-3B-Instruct Q4_K_M)...'
        });

        const resp = await fetch(LOCAL_LLAMA_URL, {
            headers: { 'User-Agent': 'PortfolioTrackerApp/1.0' }
        });
        if (!resp.ok || !resp.body) {
            throw new Error(`HuggingFace download error: HTTP ${resp.status}`);
        }

        const totalBytes = Number(resp.headers.get('content-length') || 2_020_000_000);
        const totalMB = Math.round(totalBytes / (1024 * 1024));
        const fileStream = fs.createWriteStream(partPath);
        const reader = (resp.body as any).getReader();

        let downloadedBytes = 0;
        let lastBroadcastMs = 0;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
                const buf = Buffer.from(value);
                if (!fileStream.write(buf)) {
                    await new Promise<void>(res => fileStream.once('drain', () => res()));
                }
                downloadedBytes += buf.length;
                const pct = Math.min(99, Math.round((downloadedBytes / totalBytes) * 100));
                localLlamaDownloadPct = pct;

                const now = Date.now();
                if (now - lastBroadcastMs > 250) {
                    lastBroadcastMs = now;
                    const downloadedMB = Math.round(downloadedBytes / (1024 * 1024));
                    broadcastLlamaStatus({
                        stage: 'downloading',
                        progressPct: pct,
                        downloadedMB,
                        totalMB,
                        message: `Downloading Llama-3.2-3B: ${pct}% (${downloadedMB} / ${totalMB} MB)`
                    });
                }
            }
        }

        await new Promise<void>((resolve, reject) => {
            fileStream.end((err?: Error | null) => (err ? reject(err) : resolve()));
        });

        fs.renameSync(partPath, destPath);
        localLlamaDownloadPct = 100;
        broadcastLlamaStatus({
            stage: 'ready',
            progressPct: 100,
            message: 'Llama-3.2-3B saved to disk and ready.'
        });
        return destPath;
    } catch (err: any) {
        try {
            if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
        } catch {}
        broadcastLlamaStatus({
            stage: 'error',
            message: err?.message || 'Error downloading Llama-3.2-3B'
        });
        throw err;
    } finally {
        localLlamaDownloading = false;
    }
}

async function importNodeLlamaCpp(): Promise<any> {
    const loader = new Function('specifier', 'return import(specifier)');
    return loader('node-llama-cpp');
}

function enqueueLlamaTask<T>(task: () => Promise<T>): Promise<T> {
    const next = localLlamaQueue.then(task, task);
    localLlamaQueue = next.catch(() => {});
    return next;
}

export async function unloadLocalLlamaFromRam() {
    if (localLlamaIdleTimer) {
        clearTimeout(localLlamaIdleTimer);
        localLlamaIdleTimer = null;
    }
    localLlamaLoadPromise = null;
    try {
        if (localLlamaModel) {
            await localLlamaModel.dispose?.();
            localLlamaModel = null;
        }
        if (localLlamaInstance) {
            await localLlamaInstance.dispose?.();
            localLlamaInstance = null;
        }
    } catch (err) {
        console.warn('[LocalLlama] Error unloading RAM:', err);
    }
    broadcastLlamaStatus({ stage: 'unloaded', message: 'Llama-3.2-3B unloaded from unified memory.' });
}

async function ensureLocalLlamaLoaded(): Promise<{ llama: any; model: any }> {
    if (localLlamaModel && localLlamaInstance) {
        touchLocalLlamaIdleTimer();
        return { llama: localLlamaInstance, model: localLlamaModel };
    }

    if (!localLlamaLoadPromise) {
        localLlamaLoadPromise = (async () => {
            const modelPath = await downloadLocalLlamaModelFile();
            broadcastLlamaStatus({
                stage: 'loading_ram',
                message: 'Loading Llama-3.2-3B into unified memory (Apple Metal)...'
            });

            const llamaModule = await importNodeLlamaCpp();
            const inst = await llamaModule.getLlama();
            try {
                const mdl = await inst.loadModel({ modelPath });
                localLlamaInstance = inst;
                localLlamaModel = mdl;
                touchLocalLlamaIdleTimer();
                return { llama: inst, model: mdl };
            } catch (err) {
                await inst.dispose?.().catch(() => {});
                throw err;
            }
        })().catch((err) => {
            localLlamaLoadPromise = null;
            throw err;
        });
    }

    return localLlamaLoadPromise;
}

export interface RunLlamaJsonOptions {
    systemPrompt: string;
    prompt: string;
    schema: any;
    contextSize?: number;
    maxTokens?: number;
    statusMessage?: string;
    doneMessage?: string;
}

export async function runLocalLlamaJson(opts: RunLlamaJsonOptions): Promise<string> {
    return enqueueLlamaTask(async () => {
        const { llama, model } = await ensureLocalLlamaLoaded();
        const llamaModule = await importNodeLlamaCpp();

        broadcastLlamaStatus({
            stage: 'inferring',
            message: opts.statusMessage || 'Llama-3.2-3B processing...'
        });

        const context = await model.createContext({
            contextSize: opts.contextSize ?? 4096,
            batchSize: 256
        });

        try {
            const grammar = await llama.createGrammarForJsonSchema(opts.schema);
            const session = new llamaModule.LlamaChatSession({
                contextSequence: context.getSequence(),
                systemPrompt: opts.systemPrompt
            });

            const out = await session.prompt(opts.prompt, {
                grammar,
                temperature: 0,
                seed: 42,
                repeatPenalty: {
                    penalty: 1.15,
                    lastTokens: 64
                },
                maxTokens: opts.maxTokens ?? 1000
            });

            touchLocalLlamaIdleTimer();
            if (opts.doneMessage) {
                broadcastLlamaStatus({
                    stage: 'ready',
                    message: opts.doneMessage
                });
            }
            return out;
        } finally {
            await context.dispose();
        }
    });
}

export function parseStrictLlmJson(rawText: string): any {
    let stripped = (rawText || '').trim();
    if (stripped.startsWith('```json')) stripped = stripped.slice(7).trim();
    else if (stripped.startsWith('```')) stripped = stripped.slice(3).trim();
    if (stripped.endsWith('```')) stripped = stripped.slice(0, -3).trim();

    const start = stripped.indexOf('{');
    const end = stripped.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('Model did not return valid JSON.');
    return JSON.parse(stripped.slice(start, end + 1));
}
