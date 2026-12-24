const pendingReqs = new Map();
let reqSeq = 0;
let taTabVisible = false;
let pendingTicker = null;

function ipcRequest(channel, payload) {
  return new Promise((resolve, reject) => {
    const reqId = ++reqSeq;
    pendingReqs.set(reqId, { resolve, reject });
    window.parent.postMessage({ type: 'TA_IPC_REQ', reqId, channel, payload }, '*');
    setTimeout(() => {
      if (pendingReqs.has(reqId)) {
        pendingReqs.delete(reqId);
        reject(new Error('Przekroczono czas oczekiwania na backend Electrona'));
      }
    }, 20000);
  });
}

window.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'TA_IPC_RES') {
    const p = pendingReqs.get(msg.reqId);
    if (!p) return;
    pendingReqs.delete(msg.reqId);
    if (msg.error) p.reject(new Error(msg.error));
    else p.resolve(msg.data);
    return;
  }

  if (msg.type === 'TA_LOAD_TICKER' && msg.ticker) {
    const nextTk = String(msg.ticker).trim().toUpperCase();
    if (!nextTk) return;
    if (!taTabVisible) {
      pendingTicker = nextTk;
      return;
    }
    if (nextTk !== state.activeTicker) {
      state.targetTicker = nextTk;
      fetchYahoo(false, nextTk);
    }
    return;
  }

  if (msg.type === 'TA_SIDEBAR_STATE') {
    document.body.classList.toggle('sidebar-hidden', !!msg.hidden);
    return;
  }


  if (msg.type === 'TA_VISIBLE') {
    taTabVisible = true;
    const targetTk = (msg.ticker ? String(msg.ticker).trim().toUpperCase() : null) || pendingTicker;
    pendingTicker = null;
    requestAnimationFrame(() => {
      if (typeof resizeMainCanvas === 'function') resizeMainCanvas();
      if (typeof syncPriceScaleWidths === 'function') syncPriceScaleWidths();
      if (typeof fetchYahoo !== 'function') return;

      if (targetTk && targetTk !== state.activeTicker) {
        state.targetTicker = targetTk;
        fetchYahoo(false, targetTk);
      } else if (!state.rawData.length) {
        fetchYahoo().then((ok) => {
          if (!ok) loadSeries('DEMO', makeDemo(), false, '', false);
        });
      } else if (state.liveEnabled) {
        liveTick();
      }
    });
    return;
  }


  if (msg.type === 'APP_THEME_CHANGE') {
  if (typeof applyTaGlobalTheme === 'function') {
    applyTaGlobalTheme(msg.theme, true);
  }
  return;
  }

  if (msg.type === 'TA_HIDDEN') {
    taTabVisible = false;
  }
});

    /* =========================================================================
       1. STAŁE, DOMYŚLNE KONFIGURACJE I STAN APLIKACJI
       ========================================================================= */
    const $ = (s) => document.querySelector(s);
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

    const LS = {
      get(k, fallback) {
        try {
          const v = localStorage.getItem(k);
          return v == null ? fallback : JSON.parse(v);
        } catch (_) {
          return fallback;
        }
      },
      set(k, v) {
        try {
          localStorage.setItem(k, JSON.stringify(v));
          return true;
        } catch (_) {
          return false;
        }
      },
    };

    const UP = '#26a69a';
    const DN = '#ef5350';
    const MIN_PRICE_SCALE_W = 86;
    const INTERVALS = [['1d', '1D'], ['1wk', '1W'], ['1mo', '1M']];
    const SUB_META = [
      ['tech', 'Sub-Indicators'],
      ['fund', 'Valuation'],
    ];

    const TECH_INDICATORS = [
      ['rsi', 'RSI'],
      ['macd', 'MACD'],
      ['atr', 'ATR'],
      ['stoch', 'Stochastic'],
      ['vol', 'Wolumen'],
      ['weis', 'Weis Wave'],
      ['obv', 'OBV'],
      ['csize', 'Candle Size'],
    ];

    const OVERLAY_CATALOG = [
      ['sma', 'SMA'],
      ['ema', 'EMA'],
      ['wma', 'WMA'],
      ['bb', 'Bollinger Bands'],
      ['vwap', 'VWAP'],
      ['ichimoku', 'Ichimoku Cloud'],
      ['vpvr', 'Volume Profile'],
      ['vol_main', 'Wolumen (wykres)'],
      ['zigzag', 'ZigZag'],

    ];

    const DEF_VIS = () => ({ '1d': true, '1wk': true, '1mo': true });
    const DEF_FIB_RET = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
    const DEF_FIB_EXT = [0, 0.382, 0.5, 0.618, 1, 1.272, 1.618, 2, 2.618];

        const DEF_FIB_TZ = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144];
        const DEF_FIB_FAN = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
        const DEF_GANN_FAN = [
        [8, 1, '8/1'], [4, 1, '4/1'], [3, 1, '3/1'], [2, 1, '2/1'],
        [1, 1, '1/1'],
        [1, 2, '1/2'], [1, 3, '1/3'], [1, 4, '1/4'], [1, 8, '1/8'],
        ];
        const DEF_GANN_BOX = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];

        const DEF_GANN_SQ = [0.2, 0.4, 0.6, 0.8, 1];
    const DEF_PITCHFORK = [0.5, 1];

    const REQ_PTS = {
      h: 1, v: 1, txt: 1, plbl: 1, au: 1, ad: 1,
      t: 2, r: 2, f: 2, m: 2, ftz: 2, ffan: 2, gfan: 2, gbox: 2, gsq: 2,
      fe: 3, tri: 3, pchan: 3, pfork: 3,
      abcd: 4, ew3: 4, ewwxy: 4,
      xabcd: 5,
      ew5: 6, ewabcde: 6,
    };




    const ELLIOTT_LABELS = {
      ew5: ['(0)', '(1)', '(2)', '(3)', '(4)', '(5)'],
      ew3: ['(0)', '(A)', '(B)', '(C)'],
      ewabcde: ['(0)', '(A)', '(B)', '(C)', '(D)', '(E)'],
      ewwxy: ['(0)', '(W)', '(X)', '(Y)'],
    };

    const LINE_DASH = { solid: [], dashed: [6, 4], dotted: [2, 3] };

    const PALETTE = [
      '#f48fb1', '#d1d4dc', '#787b86', '#000000',
      '#90bff9', '#26a69a', '#4caf50', '#2962ff',
      '#00bcd4', '#7e57c2', '#ab47bc', '#e91e63',
      '#ef5350', '#ff6d00', '#f5a623', '#ffeb3b',
    ];

    const CHART_PRESETS = {
      bw: {
        bg: '#ffffff',
        vGrid: false,
        hGrid: false,
        bodyUp: '#ffffff',
        bodyDown: '#000000',
        borderUp: '#787b86',
        borderDown: '#000000',
        wickUp: '#787b86',
        wickDown: '#000000',
      },
      rg: {
        bg: '#ffffff',
        vGrid: true,
        hGrid: true,
        bodyUp: '#26a69a',
        bodyDown: '#ef5350',
        borderUp: '#26a69a',
        borderDown: '#ef5350',
        wickUp: '#26a69a',
        wickDown: '#ef5350',
      },
      dark: {
        bg: '#131722',
        vGrid: false,
        hGrid: false,
        bodyUp: '#26a69a',
        bodyDown: '#ef5350',
        borderUp: '#26a69a',
        borderDown: '#ef5350',
        wickUp: '#26a69a',
        wickDown: '#ef5350',        
      },
      bb: {
        bg: '#131722',
        vGrid: true,
        hGrid: true,
        bodyUp: '#131722',
        bodyDown: '#4a90d9',
        borderUp: '#787b86',
        borderDown: '#4a90d9',
        wickUp: '#787b86',
        wickDown: '#4a90d9',
      },

    };

    const DEF_TECH_CFG = {
      rsi: { length: 14, ob: 70, os: 30, color: '#7e57c2' },
      macd: { fast: 12, slow: 26, signal: 9 },
      atr: { length: 14, color: '#ff7043' },
      stoch: { mode: 'slow', kLen: 14, smoothK: 3, dLen: 3, kColor: '#2962ff', dColor: '#f5a623' },
      vol: { showSma: true, smaLen: 20, smaColor: '#f5a623' },
      weis: { trendLen: 2 },
      obv: { color: '#00bcd4', showSma: false, smaLen: 20, smaColor: '#f5a623' },
      csize: { lookback: 20, threshold: 11 },
    };

    const FUND_INDICATORS = [
    ['pe', 'P/E'],
    ['norm_pe', 'Normalized P/E'],
    ['ps', 'Price / Sales'],
    ['ev_ebitda', 'EV / EBITDA'],
    ];

    const DEF_FUND_CFG = {
    pe: { color: '#2962ff', showAvg: true, avgColor: '#ef5350' },
    norm_pe: { color: '#00bcd4', showAvg: true, avgColor: '#ef5350' },
    ps: { color: '#26a69a', showAvg: true, avgColor: '#ef5350' },
    ev_ebitda: { color: '#ff9800', showAvg: true, avgColor: '#ef5350' },
    };


    function createDefaultOverlay(type) {
      const id = 'ov_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
      const presets = {
        sma: { length: 20, color: '#f5a623', lw: 1.5 },
        ema: { length: 21, color: '#00bcd4', lw: 1.5 },
        wma: { length: 14, color: '#ff6d00', lw: 1.5 },
        bb: { length: 20, mult: 2, color: '#8d6ee6', lw: 1 },
        vwap: { mode: 'year', period: 20, color: '#e91e63', lw: 1.8 },
        ichimoku: { conv: 9, base: 26, spanB: 52, disp: 26 },
        vpvr: { rows: 24, widthPct: 24, side: 'right', showPoc: true, pocColor: '#f5a623' },
        vol_main: { showSma: false, smaLen: 20, smaColor: '#f5a623' },
        zigzag: { deviation: 5, depth: 1, color: '#2962ff', lw: 2 },

      };
      return { id, type, visible: true, vis: DEF_VIS(), params: { ...(presets[type] || {}) } };
    }

    const rawCfg = LS.get('tv:cfg', {});
    const cfg = Object.assign({
      overlays: null,
      subs: null,
      subHeights: { tech: 150, fund: 125 },
      techInd: 'rsi',
      techCfg: {},
      indVis: {},
      fundInd: 'pe',
      fundCfg: {},
      theme: '',
      log: false,
      autoScale: true,
      ctype: 'candle',
      pfCfg: { boxMode: 'traditional', boxSize: 2, atrLen: 14, reversal: 1 },
      renkoCfg: { boxMode: 'atr', boxSize: 2, atrLen: 14 },
      drawColor: '#f5a623',
      toolDefaults: {},
      groupActive: { lines: 't', shapes: 'r', annotations: 'txt', patterns: 'xabcd', fibgann: 'f' },
      chartStyle: { ...CHART_PRESETS.rg },
      events: { earnings: true, earningsRecentOnly: false, dividends: true, splits: true },
      applyChartTheme: true,
    }, rawCfg);

    if (!Array.isArray(cfg.overlays)) {
      cfg.overlays = [
        { id: 'ov_sma20', type: 'sma', visible: true, vis: DEF_VIS(), params: { length: 20, color: '#f5a623', lw: 1.5 } },
        { id: 'ov_sma50', type: 'sma', visible: true, vis: DEF_VIS(), params: { length: 50, color: '#2962ff', lw: 1.5 } },
        { id: 'ov_vol', type: 'vol_main', visible: true, vis: DEF_VIS(), params: { showSma: false, smaLen: 20, smaColor: '#f5a623' } },
      ];
    }

    if (!cfg.subs || typeof cfg.subs !== 'object' || (!('tech' in cfg.subs) && !('fund' in cfg.subs))) {
      cfg.subs = { tech: true, fund: false };
    } else {
      cfg.subs = { tech: !!cfg.subs.tech, fund: !!cfg.subs.fund };
    }
    cfg.subHeights = Object.assign({ tech: 150, fund: 125 }, cfg.subHeights || {});
    if (!TECH_INDICATORS.some(([k]) => k === cfg.techInd)) cfg.techInd = 'rsi';

    const mergedTech = {};
    for (const k in DEF_TECH_CFG) mergedTech[k] = Object.assign({}, DEF_TECH_CFG[k], (cfg.techCfg && cfg.techCfg[k]) || {});
    cfg.techCfg = mergedTech;

    if (!FUND_INDICATORS.some(([k]) => k === cfg.fundInd)) cfg.fundInd = 'pe';
const mergedFund = {};
for (const k in DEF_FUND_CFG) {
  mergedFund[k] = Object.assign({}, DEF_FUND_CFG[k], (cfg.fundCfg && cfg.fundCfg[k]) || {});
}
cfg.fundCfg = mergedFund;
cfg.events = Object.assign(
  { earnings: true, earningsRecentOnly: false, dividends: true, splits: true },
  cfg.events || {}
);



    cfg.pfCfg = Object.assign({ boxMode: 'traditional', boxSize: 2, atrLen: 14, reversal: 1 }, cfg.pfCfg || {});
    if (!['traditional', 'atr'].includes(cfg.pfCfg.boxMode)) cfg.pfCfg.boxMode = 'traditional';
    if (cfg.pfCfg.boxSize == null) cfg.pfCfg.boxSize = cfg.pfCfg.boxFixed || 2;
    if (![1, 2].includes(Number(cfg.pfCfg.reversal))) cfg.pfCfg.reversal = 1;
    cfg.chartStyle = Object.assign({}, CHART_PRESETS.rg, cfg.chartStyle || {});
    cfg.groupActive = Object.assign({ lines: 't', shapes: 'r', annotations: 'txt', patterns: 'xabcd', fibgann: 'f' }, cfg.groupActive || {});
    if (!cfg.toolDefaults || typeof cfg.toolDefaults !== 'object') cfg.toolDefaults = {};
    if (!cfg.indVis || typeof cfg.indVis !== 'object') cfg.indVis = {};

    cfg.renkoCfg = Object.assign({ boxMode: 'atr', boxSize: 2, atrLen: 14 }, cfg.renkoCfg || {});
    if (!['traditional', 'atr'].includes(cfg.renkoCfg.boxMode)) cfg.renkoCfg.boxMode = 'atr';
    if (!['candle', 'bar', 'line', 'area', 'hlc', 'renko', 'pf'].includes(cfg.ctype)) cfg.ctype = 'candle';


    const state = {
      sym: 'DEMO',
      activeTicker: '',
      activeInterval: '1d',
      isYahooSource: false,
      isLoading: false,
      hoverTime: undefined,
      metaInfo: '',
      rawData: [],
      pfCols: [],
      data: [],
      dataMs: [],
      dr: [],
      tool: 'cursor',
      pend: null,
      magnet: false,
      liveEnabled: true,
      liveInFlight: false,
      basePeriodVol: 0,
      baseDayVol: null,
      selIdx: -1,
      dragState: null,
      drawColor: cfg.drawColor || '#f5a623',
      targetTicker: 'AAPL',
      clipboard: null,
      ichiClouds: [],
      extQuote: null,
      redoStack: [],
      hideDrawings: false,
      renkoBricks: [],
      selectedIv: '1d|max',
      valuationData: null,
        valuationTicker: '',
        valuationLoading: false,
        valuationError: '',
        eventsData: null,
        eventsTicker: '',
        eventHits: [],
        hoveredEvent: null,

    };

    const saveCfg = () => LS.set('tv:cfg', cfg);
    const drStorageKey = () => 'tv:d:' + (state.activeTicker || 'DEMO');
    
     const saveDr = () => {
   const ok = LS.set(drStorageKey(), state.dr);
   if (typeof renderAllPanes === 'function') renderAllPanes();
   return ok;
 };


    function parseDayMs(t) {
      if (typeof t === 'number') return t * 1000;
      const ms = Date.parse(String(t) + 'T00:00:00Z');
      return isNaN(ms) ? 0 : ms;
    }

    function isLightColor(hex) {
      const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
      if (!m) return true;
      const n = parseInt(m[1], 16);
      const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      return (0.299 * r + 0.587 * g + 0.114 * b) > 140;
    }

    function isIndVisible(key, interval = state.activeInterval) {
      const v = cfg.indVis[key];
      if (!v || typeof v !== 'object') return true;
      return v[interval] !== false;
    }

    function isOverlayVisible(ovItem, interval = state.activeInterval) {
      if (!ovItem || !ovItem.visible) return false;
      if (!ovItem.vis || typeof ovItem.vis !== 'object') return true;
      return ovItem.vis[interval] !== false;
    }

    function isDrawingVisible(d, interval = state.activeInterval) {
      if (!d || !d.vis || typeof d.vis !== 'object') return true;
      return d.vis[interval] !== false;
    }

    function getToolDefaults(k) {
        const saved = cfg.toolDefaults[k] || {};
        const out = {
            c: saved.c || state.drawColor,
            lw: (k === 'au' || k === 'ad') ? 2 : (saved.lw || 1.5),
            ls: saved.ls || 'solid',
            vis: Object.assign(DEF_VIS(), saved.vis || {}),
        };
      if (k === 'f') {
        out.levels = Array.isArray(saved.levels) ? [...saved.levels] : [...DEF_FIB_RET];
        out.extL = !!saved.extL;
        out.extR = !!saved.extR;
      } else if (k === 'fe') {
        out.levels = Array.isArray(saved.levels) ? [...saved.levels] : [...DEF_FIB_EXT];
        out.extL = !!saved.extL;
        out.extR = !!saved.extR;
      } else if (k === 'txt' || k === 'plbl') {
        out.fs = saved.fs || 12;
        
      } else if (k === 'pchan') {
        out.extL = !!saved.extL;
        out.extR = !!saved.extR;
      } else if (k === 'ftz') {
        out.levels = Array.isArray(saved.levels) ? [...saved.levels] : [...DEF_FIB_TZ];
      } else if (k === 'ffan') {
        out.levels = Array.isArray(saved.levels) ? [...saved.levels] : [...DEF_FIB_FAN];
      } else if (k === 'gbox') {
        out.levels = Array.isArray(saved.levels) ? [...saved.levels] : [...DEF_GANN_BOX];
      } else if (k === 'gsq') {
        out.levels = Array.isArray(saved.levels) ? [...saved.levels] : [...DEF_GANN_SQ];
        out.arcs = saved.arcs !== false;
        out.fans = saved.fans !== false;
      } else if (k === 'pfork') {
        out.levels = Array.isArray(saved.levels) ? [...saved.levels] : [...DEF_PITCHFORK];
        out.pfMode = saved.pfMode || 'andrews';
      }

      
 
      return out;
    }

    function saveToolDefault(k, patch) {
      cfg.toolDefaults[k] = Object.assign({}, cfg.toolDefaults[k], patch);
      saveCfg();
    }

    if (cfg.theme) document.documentElement.dataset.theme = cfg.theme;

    /* =========================================================================
       2. KONFIGURACJA WYKRESU GŁÓWNEGO, PANELI DOLNYCH I STYLU
       ========================================================================= */
    const LW = LightweightCharts;
    const mainEl = $('#main');
    const subsEl = $('#subs');
    const subPop = $('#sub-pop');
    const ovPop = $('#ov-pop');
    const indCfgPop = $('#ind-cfg-pop');
    const cfgPop = $('#cfg-pop');
    const colorPop = $('#color-pop');
    const toolPop = $('#tool-pop');
    const propBar = $('#propbar');

    const baseOpts = {
      autoSize: true,
      crosshair: { mode: LW.CrosshairMode.Normal },
      rightPriceScale: { minimumWidth: MIN_PRICE_SCALE_W },
      timeScale: { rightOffset: 10, secondsVisible: false, minBarSpacing: 0.001 },
    };


    function syncCrosshairMode() {
      const mode = state.magnet ? LW.CrosshairMode.Magnet : LW.CrosshairMode.Normal;
      [chart, ...Object.values(subPanes).map((p) => p.chart)].forEach((c) => {
        c.applyOptions({ crosshair: { mode } });
      });
    }

    const chart = LW.createChart(mainEl, baseOpts);
    const subPanes = {};
    let syncLock = false;
    let crosshairLock = false;

    const ln = (color, lineWidth = 1) => ({
      color,
      lineWidth,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    /* Główne serie cenowe + szara linia i etykieta obecnej ceny */
    const candle = chart.addCandlestickSeries({
      upColor: cfg.chartStyle.bodyUp,
      downColor: cfg.chartStyle.bodyDown,
      borderVisible: true,
      borderUpColor: cfg.chartStyle.borderUp,
      borderDownColor: cfg.chartStyle.borderDown,
      wickUpColor: cfg.chartStyle.wickUp,
      wickDownColor: cfg.chartStyle.wickDown,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    const barS = chart.addBarSeries({
      upColor: cfg.chartStyle.borderUp,
      downColor: cfg.chartStyle.borderDown,
      thinBars: false,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
    });
    const lineS = chart.addLineSeries({
      color: '#2962ff',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
    });
    const areaS = chart.addAreaSeries({
      lineColor: '#2962ff',
      topColor: 'rgba(41, 98, 255, 0.35)',
      bottomColor: 'rgba(41, 98, 255, 0.0)',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
    });

    const hlcS = chart.addCandlestickSeries({
  upColor: 'rgba(0,0,0,0)',
  downColor: 'rgba(0,0,0,0)',
  borderVisible: false,
  wickVisible: false,
  priceLineVisible: false,
  lastValueVisible: false,
  visible: false,
});

const renkoS = chart.addCandlestickSeries({
  upColor: cfg.chartStyle.bodyUp,
  downColor: cfg.chartStyle.bodyDown,
  borderVisible: true,
  borderUpColor: cfg.chartStyle.borderUp,
  borderDownColor: cfg.chartStyle.borderDown,
  wickVisible: false,
  priceLineVisible: false,
  lastValueVisible: false,
  visible: false,
});


    const pfS = chart.addCandlestickSeries({
      upColor: 'rgba(0,0,0,0)',
      downColor: 'rgba(0,0,0,0)',
      borderVisible: false,
      wickVisible: false,
      priceLineVisible: false,
      lastValueVisible: false,
      visible: false,
    });

      const mainSyncS = chart.addLineSeries({
    ...ln('rgba(0,0,0,0)'),
    autoscaleInfoProvider: () => null,
  });


    [candle, barS, lineS, areaS, pfS, hlcS, renkoS].forEach((s) => s.priceScale().applyOptions({ scaleMargins: { top: 0.06, bottom: 0.2 } }));

    const lastPriceLines = [candle, barS, lineS, areaS, pfS, hlcS, renkoS].map((s) =>
      s.createPriceLine({
        price: 0,
        color: '#787b86',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        axisLabelColor: '#787b86',
        axisLabelTextColor: '#ffffff',
      })
    );

    function updateLastPriceLine(price) {
      if (price == null || isNaN(price)) return;
      lastPriceLines.forEach((pl) => pl.applyOptions({ price }));
    }

    const EXT_COL = '#9c27b0';
    const extPriceLines = [candle, barS, lineS, areaS, pfS, hlcS, renkoS].map((s) =>
      s.createPriceLine({
        price: 0,
        color: EXT_COL,
        lineWidth: 1,
        lineStyle: 2,
        lineVisible: false,
        axisLabelVisible: false,
        axisLabelColor: EXT_COL,
        axisLabelTextColor: '#ffffff',
        title: '',
      })
    );

    function updateExtPriceLine(ext) {
      state.extQuote = ext && ext.price != null ? ext : null;
      if (!state.extQuote) {
        extPriceLines.forEach((pl) => pl.applyOptions({ lineVisible: false, axisLabelVisible: false, title: '' }));
        return;
      }
      extPriceLines.forEach((pl) =>
        pl.applyOptions({
          price: state.extQuote.price,
          lineVisible: true,
          axisLabelVisible: true,
          title: state.extQuote.label || 'Ext',
        })
      );
    }


const mainS = () => {
  if (cfg.ctype === 'bar') return barS;
  if (cfg.ctype === 'line') return lineS;
  if (cfg.ctype === 'area') return areaS;
  if (cfg.ctype === 'hlc') return hlcS;
  if (cfg.ctype === 'renko') return renkoS;
  if (cfg.ctype === 'pf') return pfS;
  return candle;
};


    function getChartLayoutOptions() {
      const st = cfg.chartStyle;
      const light = isLightColor(st.bg);
      const textColor = light ? '#4b5563' : '#8a91a0';
      const gridColor = light ? '#eceff1' : '#242832';
      const borderColor = light ? '#d1d5db' : '#363a45';
      return {
        layout: { background: { type: 'solid', color: st.bg }, textColor },
        grid: {
          vertLines: { color: gridColor, visible: !!st.vGrid },
          horzLines: { color: gridColor, visible: cfg.ctype === 'pf' ? false : !!st.hGrid },

        },
        rightPriceScale: { borderColor },
        timeScale: { borderColor },
      };
    }

    function applyChartStyle() {
      const st = cfg.chartStyle;
      const light = isLightColor(st.bg);
      const txtCol = light ? '#131722' : '#d1d4dc';
      const opts = getChartLayoutOptions();
      chart.applyOptions(opts);
      Object.values(subPanes).forEach((p) => {
        p.chart.applyOptions(opts);
        p.el.querySelectorAll('.sub-lbl, .sub-lbl-btn, .sub-empty').forEach((n) => {
          n.style.color = txtCol;
        });
      });
      candle.applyOptions({
        upColor: st.bodyUp,
        downColor: st.bodyDown,
        borderVisible: true,
        borderUpColor: st.borderUp,
        borderDownColor: st.borderDown,
        wickUpColor: st.wickUp,
        wickDownColor: st.wickDown,
      });

renkoS.applyOptions({
  upColor: st.bodyUp,
  downColor: st.bodyDown,
  borderVisible: true,
  borderUpColor: st.borderUp,
  borderDownColor: st.borderDown,
});


      barS.applyOptions({
        upColor: st.bodyUp === '#ffffff' ? st.borderUp : st.bodyUp,
        downColor: st.bodyDown === '#ffffff' ? st.borderDown : st.bodyDown,
      });
      $('#lg').style.color = txtCol;
      $('#lg').style.textShadow = `0 0 4px ${st.bg}`;
      $('#ov-legend').style.color = txtCol;
    }

    const ivBtn = $('#iv-btn');
    const ivPop = $('#iv-pop');
    const IV_DEFS = {
      '1d|max': { short: 'D', name: '1 Day' },
      '1wk|max': { short: 'W', name: '1 Week' },
      '1mo|max': { short: 'M', name: '1 Month' },
    };

    function syncIvBtn() {
      const def = IV_DEFS[state.selectedIv] || IV_DEFS['1d|max'];
      ivBtn.textContent = def.short;
      ivBtn.title = `Interwał: ${def.name}`;
    }

    ivBtn.onclick = (e) => {
      e.stopPropagation();
      [ovPop, cfgPop, subPop, indCfgPop, toolPop, colorPop, ctypePop].forEach((p) => p.classList.remove('show'));
      if (ivPop.classList.contains('show')) {
        ivPop.classList.remove('show');
        return;
      }
      ivPop.innerHTML = '';
      Object.entries(IV_DEFS).forEach(([val, def]) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'tpop-item' + (state.selectedIv === val ? ' on' : '');
        item.innerHTML = `<span class="tpop-ico">${def.short}</span><span>${esc(def.name)}</span>`;
        item.onclick = (ev) => {
          ev.stopPropagation();
          ivPop.classList.remove('show');
          if (state.selectedIv === val) return;
          state.selectedIv = val;
          syncIvBtn();
          fetchYahoo();
        };
        ivPop.append(item);
      });
      positionPop(ivPop, e.currentTarget);
    };



    const ctypePop = $('#ctype-pop');
    const CTYPE_DEFS = {
      candle: {
        name: 'Świece',
        icon: '<img src="assets/Candle.svg" alt="Ext">',
      },
      bar: {
        name: 'Bar chart',
        icon: '<img src="assets/Bar.svg" alt="Ext">',
      },
      line: {
        name: 'Linia',
        icon: '<img src="assets/Line.svg" alt="Ext">',
      },
      area: {
        name: 'Obszar (Area)',
        icon: '<img src="assets/Mountain.svg" alt="Ext">',
      },
      hlc: {
        name: 'HLC Area',
        icon: '<img src="assets/HLC.svg" alt="Ext">',
      },
      pf: {
        name: 'Point & Figure',
        icon: '<img src="assets/P_F.svg" alt="Ext">',
      },
      renko: {
        name: 'Renko',
        icon: '<img src="assets/Renko.svg" alt="Ext">',
      },

    };


    function applyChartMode(reloadData = false) {
      const ctDef = CTYPE_DEFS[cfg.ctype] || CTYPE_DEFS.candle;
      $('#ctype-btn').innerHTML = ctDef.icon;
      $('#ctype-btn').title = `Typ wykresu: ${ctDef.name}`;

      candle.applyOptions({ visible: cfg.ctype === 'candle' });
      barS.applyOptions({ visible: cfg.ctype === 'bar' });
      lineS.applyOptions({ visible: cfg.ctype === 'line' });
      areaS.applyOptions({ visible: cfg.ctype === 'area' });
      hlcS.applyOptions({ visible: cfg.ctype === 'hlc' });
      renkoS.applyOptions({ visible: cfg.ctype === 'renko' });
      pfS.applyOptions({ visible: cfg.ctype === 'pf' });
      chart.priceScale('right').applyOptions({
        mode: cfg.log ? LW.PriceScaleMode.Logarithmic : LW.PriceScaleMode.Normal,
        autoScale: !!cfg.autoScale,
      });
      $('#logb').classList.toggle('on', !!cfg.log);
      applyChartStyle();
      if (reloadData && state.rawData.length) {
        applyActiveChartData(false);
      }
    }

    $('#ctype-btn').onclick = (e) => {
      e.stopPropagation();
      [ovPop, cfgPop, subPop, indCfgPop, toolPop, colorPop, ivPop].forEach((p) => p.classList.remove('show'));
      if (ctypePop.classList.contains('show')) {
        ctypePop.classList.remove('show');
        return;
      }
      ctypePop.innerHTML = '';
      Object.entries(CTYPE_DEFS).forEach(([key, def]) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'tpop-item' + (cfg.ctype === key ? ' on' : '');
        item.innerHTML = `<span class="tpop-ico">${def.icon}</span><span>${esc(def.name)}</span>`;
        item.onclick = (ev) => {
          ev.stopPropagation();
          ctypePop.classList.remove('show');
          if (cfg.ctype === key) return;
          const prevType = cfg.ctype;
          cfg.ctype = key;
          saveCfg();
          const changesData = ['pf', 'renko'].includes(prevType) || ['pf', 'renko'].includes(cfg.ctype);
          applyChartMode(changesData);
          if (!changesData) refreshLegend();
        };
        ctypePop.append(item);
      });
      positionPop(ctypePop, e.currentTarget);
    };


    $('#logb').onclick = () => {
      cfg.log = !cfg.log;
      saveCfg();
      applyChartMode(false);
    };


    applyChartMode(false);
    applyChartStyle();

    /* =========================================================================
       3. OBLICZENIA: POINT & FIGURE ORAZ WSKAŹNIKI TECHNICZNE
       ========================================================================= */

const evTip = document.createElement('div');
evTip.id = 'ev-tooltip';
evTip.style.cssText =
  'position:fixed;z-index:9999;pointer-events:none;display:none;min-width:170px;max-width:260px;'
  + 'padding:8px 10px;border-radius:6px;font:12px/1.45 system-ui,sans-serif;'
  + 'box-shadow:0 6px 18px rgba(0,0,0,0.28);border:1px solid rgba(128,128,128,0.25);';
document.body.append(evTip);

function hideEventTooltip() {
  evTip.style.display = 'none';
}

function showEventTooltip(cluster, clientX, clientY) {
  const light = isLightColor(cfg.chartStyle.bg);
  evTip.style.background = light ? '#ffffff' : '#1e222d';
  evTip.style.color = light ? '#131722' : '#d1d4dc';
  evTip.style.borderColor = light ? '#d1d5db' : '#363a45';

  const rows = cluster.items.map((ev) => {
    if (ev.type === 'E') {
      const col = ev.upcoming ? '#787b86' : ev.beat === true ? UP : ev.beat === false ? DN : '#2962ff';
      const title = ev.upcoming ? 'Earnings (planowane)' : 'Earnings';
      const meta = ev.period ? `<div style="opacity:.7;font-size:11px">${esc(ev.period)}</div>` : '';
      let det = '';
      if (ev.actual != null || ev.estimate != null) {
        const act = ev.actual != null ? `$${ev.actual.toFixed(2)}` : '—';
        const est = ev.estimate != null ? `$${ev.estimate.toFixed(2)}` : '—';
        const surp = ev.surprisePct != null
          ? ` <span style="color:${col};font-weight:600">(${ev.surprisePct >= 0 ? '+' : ''}${ev.surprisePct.toFixed(2)}%)</span>`
          : '';
        det = `<div style="margin-top:2px">EPS: <b>${act}</b> vs ${est}${surp}</div>`;
      }
      return `<div><b style="color:${col}">E</b> · <b>${title}</b> <span style="opacity:.7">${esc(ev.date)}</span>${meta}${det}</div>`;
    }
    if (ev.type === 'D') {
      return `<div><b style="color:#2962ff">D</b> · <b>Dywidenda</b> <span style="opacity:.7">${esc(ev.date)}</span>`
        + `<div style="margin-top:2px">Kwota: <b>$${Number(ev.amount).toFixed(4)}</b></div></div>`;
    }
    return `<div><b style="color:#f5a623">S</b> · <b>Split akcji</b> <span style="opacity:.7">${esc(ev.date)}</span>`
      + `<div style="margin-top:2px">Stosunek: <b>${esc(ev.ratio)}</b></div></div>`;
  });

  evTip.innerHTML = rows.join('<div style="height:1px;background:rgba(128,128,128,0.2);margin:6px 0"></div>');
  evTip.style.display = 'block';

  const w = evTip.offsetWidth || 200;
  const h = evTip.offsetHeight || 60;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, clientX - w / 2));
  const top = Math.max(8, clientY - h - 18);
  evTip.style.left = left + 'px';
  evTip.style.top = top + 'px';
}

function logicalFloatToX(ts, logical) {
  if (!Number.isFinite(logical)) return null;
  if (Number.isInteger(logical)) return ts.logicalToCoordinate(logical);

  const lo = Math.floor(logical);
  const hi = lo + 1;
  const frac = logical - lo;
  const x0 = ts.logicalToCoordinate(lo);
  const x1 = ts.logicalToCoordinate(hi);
  if (x0 == null || x1 == null) return x0 ?? x1 ?? null;
  return x0 + frac * (x1 - x0);
}

function eventDateToX(pane, dateStr) {
  const ts = pane.chart.timeScale();
  const direct = ts.timeToCoordinate(dateStr);
  if (direct != null) return direct;

  const n = state.dataMs.length;
  if (!n) return null;
  const targetMs = parseDayMs(dateStr);
  if (!targetMs) return null;

  const defaultStepMs =
    state.activeInterval === '1wk' ? 7 * 86400000 :
    state.activeInterval === '1mo' ? 30 * 86400000 :
    86400000;

  // Event po ostatniej świecy (np. nadchodzący Earnings w strefie rightOffset)
  if (targetMs >= state.dataMs[n - 1]) {
    if (n < 2) return null;
    const xA = ts.logicalToCoordinate(n - 2);
    const xB = ts.logicalToCoordinate(n - 1);
    if (xA == null || xB == null) return null;
    const stepMs = Math.max(86400000, state.dataMs[n - 1] - state.dataMs[n - 2]);
    const frac = (targetMs - state.dataMs[n - 1]) / stepMs;
    if (frac > 40) return null;
    return xB + frac * (xB - xA);
  }

  // Znajdź świecę, w której (lub przed którą) przypada event
  const idx = findFloorBarIdx(targetMs);
  if (idx < 0) {
    const stepMs = n >= 2 ? Math.max(86400000, state.dataMs[1] - state.dataMs[0]) : defaultStepMs;
    const frac = (targetMs - state.dataMs[0]) / stepMs;
    if (frac < -15) return null;
    return logicalFloatToX(ts, frac);
  }

  const startMs = state.dataMs[idx];
  const nextMs = idx + 1 < n
    ? state.dataMs[idx + 1]
    : startMs + (n >= 2 ? Math.max(86400000, state.dataMs[n - 1] - state.dataMs[n - 2]) : defaultStepMs);

  const frac = Math.max(0, Math.min(1, (targetMs - startMs) / Math.max(1, nextMs - startMs)));
  return logicalFloatToX(ts, idx + frac);
}


function drawTimelineEvents(pane, R, B) {
  state.eventHits = [];
  if (!state.eventsData || state.eventsTicker !== state.activeTicker || !state.dataMs.length) return;
  if (!cfg.events.earnings && !cfg.events.dividends && !cfg.events.splits) return;

  const rawList = [];
  if (cfg.events.splits && Array.isArray(state.eventsData.splits)) rawList.push(...state.eventsData.splits);
  if (cfg.events.earnings && Array.isArray(state.eventsData.earnings)) {
  let earnList = state.eventsData.earnings;
  if (cfg.events.earningsRecentOnly) {
    const past = earnList.filter((ev) => !ev.upcoming);
    const withEps = past.filter((ev) => ev.actual != null || ev.estimate != null);
    const recent4 = (withEps.length ? withEps : past).slice(-4);
    const next1 = earnList.filter((ev) => ev.upcoming).slice(0, 1);
    earnList = [...recent4, ...next1];
  }
  rawList.push(...earnList);
}
  if (cfg.events.dividends && Array.isArray(state.eventsData.dividends)) rawList.push(...state.eventsData.dividends);
  if (!rawList.length) return;

  const padMs =
    state.activeInterval === '1mo' ? 90 * 86400000 :
    state.activeInterval === '1wk' ? 60 * 86400000 :
    35 * 86400000;
  const minMs = state.dataMs[0] - padMs;




  const visible = [];
  for (const ev of rawList) {
    const ms = parseDayMs(ev.date);
    if (!ms || ms < minMs) continue;
    const x = eventDateToX(pane, ev.date);
    if (x == null || x < 10 || x > R - 10) continue;
    visible.push({ ev, x, ms });
  }
  if (!visible.length) return;

  visible.sort((a, b) => a.x - b.x);

  // Grupowanie nakładających się znaczników przy dużym oddaleniu (zoom out)
  const prio = { S: 3, E: 2, D: 1 };
  const clusters = [];
  const MIN_GAP = 20;

  for (const item of visible) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(item.x - last.x) < MIN_GAP) {
      last.items.push(item.ev);
      if ((prio[item.ev.type] || 0) > (prio[last.primary.type] || 0)) {
        last.primary = item.ev;
      }
    } else {
      clusters.push({ x: item.x, y: B - 14, primary: item.ev, items: [item.ev] });
    }
  }

  const c2d = pane.ctx;
  const light = isLightColor(cfg.chartStyle.bg);
  const bgFill = light ? '#ffffff' : '#131722';

  c2d.save();
  for (const cl of clusters) {
    const ev = cl.primary;
    let col = '#2962ff';
    if (ev.type === 'S') col = '#f5a623';
    else if (ev.type === 'E') {
      col = ev.upcoming ? '#787b86' : ev.beat === true ? UP : ev.beat === false ? DN : '#2962ff';
    }

    const isHover = !!(state.hoveredEvent && Math.abs(state.hoveredEvent.x - cl.x) < 1);
    const radius = isHover ? 10 : 9;

    // Pionowa linia pomocnicza po najechaniu na ikonę wydarzenia
    if (isHover) {
      c2d.save();
      c2d.strokeStyle = col;
      c2d.globalAlpha = 0.45;
      c2d.lineWidth = 1;
      c2d.setLineDash([4, 4]);
      c2d.beginPath();
      c2d.moveTo(cl.x, 0);
      c2d.lineTo(cl.x, cl.y - radius);
      c2d.stroke();
      c2d.restore();
    }

    // Jeśli w klastrze jest kilka wydarzeń, zaznacz to delikatną drugą obwódką
    if (cl.items.length > 1) {
      c2d.beginPath();
      c2d.arc(cl.x, cl.y, radius + 2.2, 0, Math.PI * 2);
      c2d.strokeStyle = col;
      c2d.globalAlpha = 0.35;
      c2d.lineWidth = 1.2;
      c2d.stroke();
      c2d.globalAlpha = 1;
    }

    c2d.beginPath();
    c2d.arc(cl.x, cl.y, radius, 0, Math.PI * 2);
    c2d.fillStyle = isHover ? col : bgFill;
    c2d.fill();
    c2d.lineWidth = 1.6;
    c2d.strokeStyle = col;
    c2d.stroke();

    c2d.fillStyle = isHover ? '#ffffff' : col;
    c2d.font = 'bold 10px system-ui, sans-serif';
    c2d.textAlign = 'center';
    c2d.textBaseline = 'middle';
    c2d.fillText(ev.type, cl.x, cl.y + 0.5);

    state.eventHits.push({ x: cl.x, y: cl.y, r: radius + 3, items: cl.items });
  }
  c2d.restore();
}

async function loadEventsData(ticker) {
  const tk = String(ticker || '').trim().toUpperCase();
  if (!tk || tk === 'DEMO') return;
  if (state.eventsTicker === tk && state.eventsData) return;

  try {
    const data = await ipcRequest('ta-events', tk);
    if (tk !== state.activeTicker) return;
    state.eventsData = data || { earnings: [], dividends: [], splits: [] };
    state.eventsTicker = tk;
    renderSinglePane('main');
  } catch (_) {
    if (tk === state.activeTicker) {
      state.eventsData = { earnings: [], dividends: [], splits: [] };
      state.eventsTicker = tk;
    }
  }
}


function fundLabel(k) {
  const found = FUND_INDICATORS.find(([key]) => key === k);
  return found ? found[1] : k;
}

function computeValuationSeries(indKey, bars) {
  const payload = state.valuationData;
  if (!payload || !bars.length) return [];
  const snapshots = payload[indKey];
  if (!Array.isArray(snapshots) || !snapshots.length) return [];

  const out = [];
  let idx = 0;
  let cur = null;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const barMs = parseDayMs(b.time);
    while (idx < snapshots.length && snapshots[idx].time <= barMs) {
      cur = snapshots[idx];
      idx++;
    }
    if (!cur || b.close == null || !isFinite(b.close)) continue;

    let val = null;
    if (indKey === 'pe' || indKey === 'norm_pe') {
      if (cur.pe != null && isFinite(cur.pe)) val = Number(cur.pe);
      else if (cur.eps > 0) val = b.close / cur.eps;
    } else if (indKey === 'ps') {
      if (cur.salesPerShare > 0) val = b.close / cur.salesPerShare;
    } else if (indKey === 'ev_ebitda') {
      if (cur.ebitda > 0 && cur.shares > 0) {
        const ev = b.close * cur.shares + (cur.netDebt || 0);
        val = ev / cur.ebitda;
      }
    }

    if (val != null && isFinite(val) && val > 0 && val < 500) {
      out.push({ time: b.time, value: val });
    }
  }
  return out;
}

async function loadValuationData(ticker) {
  const tk = String(ticker || '').trim().toUpperCase();
  if (!tk || tk === 'DEMO') return;
  if (state.valuationTicker === tk && state.valuationData) return;

  state.valuationLoading = true;
  state.valuationError = '';
  if (cfg.subs.fund && subPanes.fund) rebuildSubPanels();

  try {
    const data = await ipcRequest('ta-valuation', tk);
    if (tk !== state.activeTicker) return;
    state.valuationData = data || { pe: [], norm_pe: [], ps: [], ev_ebitda: [] };
    state.valuationTicker = tk;
  } catch (err) {
    if (tk !== state.activeTicker) return;
    state.valuationData = null;
    state.valuationTicker = '';
    state.valuationError = err?.message || 'Błąd pobierania danych fundamentalnych';
  } finally {
    if (tk === state.activeTicker) {
      state.valuationLoading = false;
      if (cfg.subs.fund) rebuildSubPanels();
    }
  }
}




    const sma = (d, n) => {
      const len = Math.max(1, Math.round(n));
      const out = [];
      let sum = 0;
      d.forEach((b, i) => {
        sum += b.close;
        if (i >= len) sum -= d[i - len].close;
        if (i >= len - 1) out.push({ time: b.time, value: sum / len });
      });
      return out;
    };

    const emaV = (vals, n) => {
      const len = Math.max(1, Math.round(n));
      const k = 2 / (len + 1);
      let e;
      return vals.map((x, i) => (e = i ? x * k + e * (1 - k) : x));
    };

    const ema = (d, n) => {
      const len = Math.max(1, Math.round(n));
      return emaV(d.map((b) => b.close), len)
        .map((v, i) => ({ time: d[i].time, value: v }))
        .slice(len - 1);
    };

    const wma = (d, n) => {
      const len = Math.max(1, Math.round(n));
      const out = [];
      const denom = (len * (len + 1)) / 2;
      for (let i = len - 1; i < d.length; i++) {
        let sum = 0;
        for (let j = 0; j < len; j++) sum += d[i - len + 1 + j].close * (j + 1);
        out.push({ time: d[i].time, value: sum / denom });
      }
      return out;
    };

    const bb = (d, n = 20, mult = 2) => {
      const len = Math.max(2, Math.round(n));
      const u = [], m = [], l = [];
      for (let i = len - 1; i < d.length; i++) {
        let s = 0, q = 0;
        for (let j = i - len + 1; j <= i; j++) s += d[j].close;
        const a = s / len;
        for (let j = i - len + 1; j <= i; j++) q += (d[j].close - a) ** 2;
        const sd = Math.sqrt(q / len);
        const t = d[i].time;
        u.push({ time: t, value: a + mult * sd });
        m.push({ time: t, value: a });
        l.push({ time: t, value: a - mult * sd });
      }
      return [u, m, l];
    };

    const vwap = (d, mode = 'year', period = 20) => {
      const out = [];
      if (!d.length) return out;
      if (mode === 'rolling') {
        const len = Math.max(2, Math.round(period));
        for (let i = 0; i < d.length; i++) {
          let pv = 0, vv = 0;
          const start = Math.max(0, i - len + 1);
          for (let j = start; j <= i; j++) {
            const tp = (d[j].high + d[j].low + d[j].close) / 3;
            const v = d[j].volume || 1;
            pv += tp * v;
            vv += v;
          }
          out.push({ time: d[i].time, value: vv ? pv / vv : d[i].close });
        }
        return out;
      }

      let pv = 0, vv = 0, lastKey = '';
      for (let i = 0; i < d.length; i++) {
        const tStr = typeof d[i].time === 'number'
        ? new Date(d[i].time * 1000).toISOString().slice(0, 10)
        : String(d[i].time);
        const key = mode === 'month' ? tStr.slice(0, 7) : mode === 'year' ? tStr.slice(0, 4) : 'all';
        if (key !== lastKey) {
          pv = 0;
          vv = 0;
          lastKey = key;
        }
        const tp = (d[i].high + d[i].low + d[i].close) / 3;
        const v = d[i].volume || 1;
        pv += tp * v;
        vv += v;
        out.push({ time: d[i].time, value: vv ? pv / vv : d[i].close });
      }
      return out;
    };

    const ichimoku = (d, conv = 9, base = 26, spanBLen = 52, disp = 26) => {
      const mid = (idx, len) => {
        if (idx < len - 1) return null;
        let hi = -Infinity, lo = Infinity;
        for (let j = idx - len + 1; j <= idx; j++) {
          if (d[j].high > hi) hi = d[j].high;
          if (d[j].low < lo) lo = d[j].low;
        }
        return (hi + lo) / 2;
      };
      const tenkan = [], kijun = [], chikou = [];
      const cloud = [];
      const mapA = new Map(), mapB = new Map();

      for (let i = 0; i < d.length; i++) {
        const tVal = mid(i, Math.max(2, conv));
        const kVal = mid(i, Math.max(2, base));
        const bVal = mid(i, Math.max(2, spanBLen));
        if (tVal != null) tenkan.push({ time: d[i].time, value: tVal });
        if (kVal != null) kijun.push({ time: d[i].time, value: kVal });
        if (i >= disp) chikou.push({ time: d[i - disp].time, value: d[i].close });
        if (tVal != null && kVal != null) mapA.set(i + disp, (tVal + kVal) / 2);
        if (bVal != null) mapB.set(i + disp, bVal);
      }
      const maxIdx = d.length - 1 + disp;
      for (let idx = 0; idx <= maxIdx; idx++) {
        if (mapA.has(idx) && mapB.has(idx)) {
          cloud.push({ idx, a: mapA.get(idx), b: mapB.get(idx) });
        }
      }
      return { tenkan, kijun, chikou, cloud };
    };


    const zigzag = (d, deviationPct = 5, depth = 1) => {
      if (!d || d.length < 2) return [];
      const dev = Math.max(0.1, Number(deviationPct) || 5) / 100;
      const minBars = Math.max(1, Math.round(depth || 1));
      const pivots = [];

      let dir = 0; // 1 = ruch w górę (szczyt), -1 = ruch w dół (dołek)
      let hiIdx = 0, hiVal = d[0].high;
      let loIdx = 0, loVal = d[0].low;
      let lastIdx = 0, lastVal = d[0].close;

      for (let i = 1; i < d.length; i++) {
        const h = d[i].high, l = d[i].low;
        if (dir === 0) {
          if (h > hiVal) { hiVal = h; hiIdx = i; }
          if (l < loVal) { loVal = l; loIdx = i; }
          if (hiIdx !== loIdx && Math.abs(hiIdx - loIdx) >= minBars) {
            if (loIdx < hiIdx && hiVal >= loVal * (1 + dev)) {
              pivots.push({ time: d[loIdx].time, value: loVal });
              dir = 1; lastIdx = hiIdx; lastVal = hiVal;
            } else if (hiIdx < loIdx && loVal <= hiVal * (1 - dev)) {
              pivots.push({ time: d[hiIdx].time, value: hiVal });
              dir = -1; lastIdx = loIdx; lastVal = loVal;
            }
          }
        } else if (dir === 1) {
          if (h >= lastVal) {
            lastVal = h;
            lastIdx = i;
          } else if (l <= lastVal * (1 - dev) && i - lastIdx >= minBars) {
            pivots.push({ time: d[lastIdx].time, value: lastVal });
            dir = -1;
            lastIdx = i;
            lastVal = l;
          }
        } else {
          if (l <= lastVal) {
            lastVal = l;
            lastIdx = i;
          } else if (h >= lastVal * (1 + dev) && i - lastIdx >= minBars) {
            pivots.push({ time: d[lastIdx].time, value: lastVal });
            dir = 1;
            lastIdx = i;
            lastVal = h;
          }
        }
      }

      if (dir !== 0 && (!pivots.length || pivots[pivots.length - 1].time !== d[lastIdx].time)) {
        pivots.push({ time: d[lastIdx].time, value: lastVal });
      }
      return pivots;
    };


    const rsi = (d, n = 14) => {
      const len = Math.max(2, Math.round(n));
      const out = [];
      let g = 0, l = 0;
      const pushPt = (i) => out.push({ time: d[i].time, value: l ? 100 - 100 / (1 + g / l) : 100 });
      for (let i = 1; i < d.length; i++) {
        const diff = d[i].close - d[i - 1].close;
        const u = Math.max(diff, 0), w = Math.max(-diff, 0);
        if (i <= len) {
          g += u; l += w;
          if (i === len) { g /= len; l /= len; pushPt(i); }
        } else {
          g = (g * (len - 1) + u) / len;
          l = (l * (len - 1) + w) / len;
          pushPt(i);
        }
      }
      return out;
    };

    const macd = (d, fast = 12, slow = 26, sig = 9) => {
      const fLen = Math.max(2, Math.round(fast));
      const sLen = Math.max(fLen + 1, Math.round(slow));
      const sigLen = Math.max(2, Math.round(sig));
      const c = d.map((b) => b.close);
      const a = emaV(c, fLen), b = emaV(c, sLen);
      const m = a.map((x, i) => x - b[i]);
      const s = emaV(m, sigLen);
      const L = [], S = [], H = [];
      for (let i = sLen - 1; i < d.length; i++) {
        const t = d[i].time, h = m[i] - s[i];
        L.push({ time: t, value: m[i] });
        S.push({ time: t, value: s[i] });
        H.push({ time: t, value: h, color: (h >= 0 ? UP : DN) + '99' });
      }
      return [L, S, H];
    };

    const atr = (d, n = 14) => {
      const len = Math.max(2, Math.round(n));
      const out = [];
      if (d.length <= len) return out;
      let trSum = 0, val = 0;
      for (let i = 1; i < d.length; i++) {
        const hi = d[i].high, lo = d[i].low, pc = d[i - 1].close;
        const tr = Math.max(hi - lo, Math.abs(hi - pc), Math.abs(lo - pc));
        if (i <= len) {
          trSum += tr;
          if (i === len) {
            val = trSum / len;
            out.push({ time: d[i].time, value: val });
          }
        } else {
          val = (val * (len - 1) + tr) / len;
          out.push({ time: d[i].time, value: val });
        }
      }
      return out;
    };

    const stoch = (d, mode = 'slow', kLen = 14, smoothK = 3, dLen = 3) => {
      const kL = Math.max(2, Math.round(kLen));
      const smK = mode === 'fast' ? 1 : Math.max(1, Math.round(smoothK));
      const dL = Math.max(1, Math.round(dLen));
      const raw = [];
      for (let i = kL - 1; i < d.length; i++) {
        let hi = -Infinity, lo = Infinity;
        for (let j = i - kL + 1; j <= i; j++) {
          if (d[j].high > hi) hi = d[j].high;
          if (d[j].low < lo) lo = d[j].low;
        }
        const val = hi === lo ? 50 : ((d[i].close - lo) / (hi - lo)) * 100;
        raw.push({ time: d[i].time, value: val });
      }
      const smaArr = (arr, n) => {
        if (n <= 1) return arr;
        const res = [];
        let sum = 0;
        for (let i = 0; i < arr.length; i++) {
          sum += arr[i].value;
          if (i >= n) sum -= arr[i - n].value;
          if (i >= n - 1) res.push({ time: arr[i].time, value: sum / n });
        }
        return res;
      };
      const K = smaArr(raw, smK);
      const D = smaArr(K, dL);
      return [K, D];
    };

    const volHist = (d, alpha = 'cc') => d.map((b) => ({
      time: b.time,
      value: b.volume || 0,
      color: (b.close >= b.open ? UP : DN) + alpha,
    }));

    const volSma = (d, n = 20) => {
      const len = Math.max(2, Math.round(n));
      const out = [];
      let sum = 0;
      d.forEach((b, i) => {
        sum += b.volume || 0;
        if (i >= len) sum -= d[i - len].volume || 0;
        if (i >= len - 1) out.push({ time: b.time, value: sum / len });
      });
      return out;
    };

    const weisWave = (d, trendLen = 2) => {
      const tLen = Math.max(1, Math.round(trendLen));
      const out = [];
      if (!d.length) return out;
      let dir = d[0].close >= d[0].open ? 1 : -1;
      let cum = 0;
      for (let i = 0; i < d.length; i++) {
        let nextDir = dir;
        if (i >= tLen) {
          let rising = true, falling = true;
          for (let m = 0; m < tLen; m++) {
            if (d[i - m].close <= d[i - m - 1].close) rising = false;
            if (d[i - m].close >= d[i - m - 1].close) falling = false;
          }
          if (rising) nextDir = 1;
          else if (falling) nextDir = -1;
        }
        if (i === 0 || nextDir !== dir) {
          dir = nextDir;
          cum = d[i].volume || 0;
        } else {
          cum += d[i].volume || 0;
        }
        out.push({ time: d[i].time, value: cum, color: (dir > 0 ? UP : DN) + 'cc' });
      }
      return out;
    };

    const obv = (d) => {
      const out = [];
      let val = 0;
      for (let i = 0; i < d.length; i++) {
        if (i > 0) {
          if (d[i].close > d[i - 1].close) val += d[i].volume || 0;
          else if (d[i].close < d[i - 1].close) val -= d[i].volume || 0;
        }
        out.push({ time: d[i].time, value: val });
      }
      return out;
    };

    const obvSma = (obvArr, n = 20) => {
      const len = Math.max(2, Math.round(n));
      const out = [];
      let sum = 0;
      obvArr.forEach((p, i) => {
        sum += p.value;
        if (i >= len) sum -= obvArr[i - len].value;
        if (i >= len - 1) out.push({ time: p.time, value: sum / len });
      });
      return out;
    };

    const candleSize = (d, lookback = 20, threshold = 11) => {
      const lb = Math.max(2, Math.round(lookback));
      const th = Math.max(1, Math.min(lb, Math.round(threshold)));
      const out = [];
      const ranges = d.map((b) => Math.max(0, b.high - b.low));
      for (let i = lb; i < d.length; i++) {
        const cur = ranges[i];
        let smaller = 0;
        for (let j = i - lb; j < i; j++) if (cur > ranges[j]) smaller++;
        out.push({ time: d[i].time, value: cur, color: smaller >= th ? UP : DN });
      }
      return out;
    };

    function computePointAndFigure(d) {
      if (!d || d.length < 2) return [];
      const rev = Number(cfg.pfCfg.reversal) === 2 ? 2 : 1;
      const lastClose = d[d.length - 1].close || 100;
      let boxSize = 1;

      if (cfg.pfCfg.boxMode === 'atr') {
        const atrArr = atr(d, cfg.pfCfg.atrLen || 14);
        const raw = atrArr.length ? atrArr[atrArr.length - 1].value : lastClose * 0.015;
        boxSize = Math.max(0.0001, raw >= 1 ? Math.round(raw * 10) / 10 : Number(raw.toPrecision(2)));
      } else {
        boxSize = Math.max(0.0001, Number(cfg.pfCfg.boxSize) || 2);
      }

      const toHiBox = (p) => Math.floor(p / boxSize);
      const toLoBox = (p) => Math.ceil(p / boxSize);

      const cols = [];
      let dir = d[1].close >= d[0].close ? 'X' : 'O';
      let hiBox = toHiBox(d[0].high);
      let loBox = toLoBox(d[0].low);
      if (loBox > hiBox) loBox = hiBox;
      let colTime = d[0].time;

      const pushCol = () => {
        const low = loBox * boxSize;
        const high = (hiBox + 1) * boxSize;
        cols.push({
          time: colTime,
          dir,
          loBox,
          hiBox,
          low,
          high,
          open: dir === 'X' ? low : high,
          close: dir === 'X' ? high : low,
          volume: 0,
          boxSize,
        });
      };

      for (let i = 1; i < d.length; i++) {
        const b = d[i];
        const candHi = toHiBox(b.high);
        const candLo = toLoBox(b.low);

        if (dir === 'X') {
          if (candHi > hiBox) {
            hiBox = candHi;
          } else if (candLo <= hiBox - rev) {
            pushCol();
            dir = 'O';
            hiBox = hiBox - 1;
            loBox = Math.min(hiBox, candLo);
            colTime = b.time;
          }
        } else {
          if (candLo < loBox) {
            loBox = candLo;
          } else if (candHi >= loBox + rev) {
            pushCol();
            dir = 'X';
            loBox = loBox + 1;
            hiBox = Math.max(loBox, candHi);
            colTime = b.time;
          }
        }
      }
      pushCol();
      return cols;
    }

function computeRenko(d) {
  if (!d || d.length < 2) return [];
  const lastClose0 = d[d.length - 1].close || 100;
  let boxSize = 1;

  if (cfg.renkoCfg.boxMode === 'atr') {
    const atrArr = atr(d, cfg.renkoCfg.atrLen || 14);
    const raw = atrArr.length ? atrArr[atrArr.length - 1].value : lastClose0 * 0.015;
    boxSize = Math.max(0.0001, raw >= 1 ? Math.round(raw * 10) / 10 : Number(raw.toPrecision(2)));
  } else {
    boxSize = Math.max(0.0001, Number(cfg.renkoCfg.boxSize) || 2);
  }

  // Zabezpieczenie przed zawieszeniem przy zbyt małym boxSize (np. 0.5 na BTC-USD)
  let minP = Infinity, maxP = -Infinity;
  for (let i = 0; i < d.length; i++) {
    if (d[i].close < minP) minP = d[i].close;
    if (d[i].close > maxP) maxP = d[i].close;
  }
  const minSafeBox = (maxP - minP) / 2500;
  if (minSafeBox > boxSize) boxSize = Number(minSafeBox.toPrecision(3));

  const bricks = [];
  let ref = Math.round(d[0].close / boxSize) * boxSize;
  let dir = 0; // 1 = wzrost, -1 = spadek
  let lastTs = 0;
  let accVol = d[0].volume || 0;

  const pushBricks = (count, nextDir, baseTs, volTotal) => {
    const n = Math.min(count, 200);
    const volPerBrick = n > 0 ? Math.round(volTotal / n) : 0;
    for (let k = 0; k < n; k++) {
      // Przy odwróceniu trendu cegła zaczyna się od przeciwnej krawędzi poprzedniej cegły
      const open = (k === 0 && dir !== 0 && nextDir !== dir)
        ? ref + nextDir * boxSize
        : ref;
      const close = open + nextDir * boxSize;
      const ts = Math.max(baseTs, lastTs + 1);
      lastTs = ts;
      bricks.push({
        time: ts,
        open,
        close,
        high: Math.max(open, close),
        low: Math.min(open, close),
        volume: volPerBrick,
        boxSize,
      });
      ref = close;
      dir = nextDir;
    }
  };

  for (let i = 1; i < d.length; i++) {
    const p = d[i].close;
    accVol += d[i].volume || 0;
    const baseTs = Math.floor(parseDayMs(d[i].time) / 1000);

    if (dir === 0) {
      const diff = p - ref;
      if (diff >= boxSize) {
        pushBricks(Math.floor(diff / boxSize), 1, baseTs, accVol);
        accVol = 0;
      } else if (diff <= -boxSize) {
        pushBricks(Math.floor(-diff / boxSize), -1, baseTs, accVol);
        accVol = 0;
      }
    } else if (dir === 1) {
      if (p >= ref + boxSize) {
        pushBricks(Math.floor((p - ref) / boxSize), 1, baseTs, accVol);
        accVol = 0;
      } else if (p <= ref - 2 * boxSize) {
        const cnt = Math.floor((ref - p) / boxSize) - 1;
        pushBricks(cnt, -1, baseTs, accVol);
        accVol = 0;
      }
    } else {
      if (p <= ref - boxSize) {
        pushBricks(Math.floor((ref - p) / boxSize), -1, baseTs, accVol);
        accVol = 0;
      } else if (p >= ref + 2 * boxSize) {
        const cnt = Math.floor((p - ref) / boxSize) - 1;
        pushBricks(cnt, 1, baseTs, accVol);
        accVol = 0;
      }
    }
  }
  return bricks;
}


    /* =========================================================================
       4. DYNAMICZNE WSKAŹNIKI NA WYKRESIE GŁÓWNYM (OVERLAY MANAGER)
       ========================================================================= */
    const activeOvSeries = new Map();

    function overlayLabel(ov) {
      const p = ov.params || {};
      switch (ov.type) {
        case 'sma': return `SMA ${p.length || 20}`;
        case 'ema': return `EMA ${p.length || 21}`;
        case 'wma': return `WMA ${p.length || 14}`;
        case 'bb': return `BB ${p.length || 20}, ${p.mult || 2}`;
        case 'vwap': return `VWAP (${p.mode === 'rolling' ? p.period : p.mode || 'year'})`;
        case 'ichimoku': return `Ichimoku ${p.conv || 9}/${p.base || 26}/${p.spanB || 52}`;
        case 'vpvr': return `Vol Profile (${p.rows || 24})`;
        case 'vol_main': return p.showSma ? `Wolumen + SMA ${p.smaLen || 20}` : 'Wolumen';
        case 'zigzag': return `ZigZag ${p.deviation || 5}%`;

        default: return ov.type;
      }
    }

    function overlayDotColor(ov) {
      const p = ov.params || {};
      if (ov.type === 'ichimoku') return '#2962ff';
      if (ov.type === 'vpvr') return p.pocColor || '#f5a623';
      if (ov.type === 'vol_main') return UP;
      return p.color || '#f5a623';
    }

    function rebuildOverlays(explicitRange = null) {
      const savedRange = explicitRange || chart.timeScale().getVisibleLogicalRange();
      const prevLock = syncLock;
      syncLock = true;

      activeOvSeries.forEach((entry) => {
        entry.series.forEach((s) => { try { chart.removeSeries(s); } catch (_) {} });
      });
      activeOvSeries.clear();
      state.ichiClouds = [];

      const d = state.data;
      let hasIchi = false;

      if (d.length) {
        cfg.overlays.forEach((ov) => {
          if (!isOverlayVisible(ov)) return;
          const p = ov.params || {};
          const created = [];

          if (ov.type === 'sma') {
            const s = chart.addLineSeries(ln(p.color || '#f5a623', p.lw || 1.5));
            s.setData(sma(d, p.length || 20));
            created.push(s);
          } else if (ov.type === 'ema') {
            const s = chart.addLineSeries(ln(p.color || '#00bcd4', p.lw || 1.5));
            s.setData(ema(d, p.length || 21));
            created.push(s);
          } else if (ov.type === 'wma') {
            const s = chart.addLineSeries(ln(p.color || '#ff6d00', p.lw || 1.5));
            s.setData(wma(d, p.length || 14));
            created.push(s);
          } else if (ov.type === 'bb') {
            const [u, m, l] = bb(d, p.length || 20, p.mult || 2);
            const col = p.color || '#8d6ee6';
            [u, m, l].forEach((arr, idx) => {
              const s = chart.addLineSeries({ ...ln(col, p.lw || 1), lineStyle: idx === 1 ? 2 : 0 });
              s.setData(arr);
              created.push(s);
            });
          } else if (ov.type === 'vwap') {
            const s = chart.addLineSeries(ln(p.color || '#e91e63', p.lw || 1.8));
            s.setData(vwap(d, p.mode || 'year', p.period || 20));
            created.push(s);
          } else if (ov.type === 'ichimoku') {
            hasIchi = true;
            const res = ichimoku(d, p.conv || 9, p.base || 26, p.spanB || 52, p.disp || 26);
            const sT = chart.addLineSeries(ln('#2962ff', 1.3));
            const sK = chart.addLineSeries(ln('#ef5350', 1.5));
            const sC = chart.addLineSeries(ln('#26a69a', 1.2));
            sT.setData(res.tenkan);
            sK.setData(res.kijun);
            sC.setData(res.chikou);
            created.push(sT, sK, sC);
            state.ichiClouds.push({ id: ov.id, cloud: res.cloud });
          } else if (ov.type === 'vol_main') {
            if (cfg.ctype !== 'pf' && d.some((b) => b.volume > 0)) {
              const vh = chart.addHistogramSeries({
                priceFormat: { type: 'volume' },
                priceScaleId: 'vol',
                lastValueVisible: false,
                priceLineVisible: false,
              });
              chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
              vh.setData(volHist(d, '66'));
              created.push(vh);
              if (p.showSma) {
                const vs = chart.addLineSeries({
                  ...ln(p.smaColor || '#f5a623', 1.5),
                  priceScaleId: 'vol',
                });
                vs.setData(volSma(d, p.smaLen || 20));
                created.push(vs);
              }
            }
          } else if (ov.type === 'zigzag') {
              const s = chart.addLineSeries(ln(p.color || '#2962ff', p.lw || 2));
              s.setData(zigzag(d, p.deviation || 5, p.depth || 1));
              created.push(s);
          }

          activeOvSeries.set(ov.id, { series: created });
        });
      }

      const rOff = hasIchi ? 28 : 10;
      chart.timeScale().applyOptions({ rightOffset: rOff });
      Object.values(subPanes).forEach((p) => p.chart.timeScale().applyOptions({ rightOffset: rOff }));

      if (savedRange) {
        chart.timeScale().setVisibleLogicalRange(savedRange);
        Object.values(subPanes).forEach((p) => p.chart.timeScale().setVisibleLogicalRange(savedRange));
      }
      syncLock = prevLock;
      renderOverlayLegend();
    }

    function renderOverlayLegend() {
      const box = $('#ov-legend');
      box.innerHTML = '';
      cfg.overlays.forEach((ov) => {
        const activeNow = isOverlayVisible(ov);
        const chip = document.createElement('div');
        chip.className = 'ov-chip' + (activeNow ? '' : ' muted');

        const dot = document.createElement('span');
        dot.className = 'ov-dot';
        dot.style.background = overlayDotColor(ov);

        const lbl = document.createElement('span');
        lbl.textContent = overlayLabel(ov);

        const bEye = document.createElement('button');
        bEye.type = 'button';
        bEye.textContent = ov.visible ? '👁' : '🚫';
        bEye.title = ov.visible ? 'Ukryj' : 'Pokaż';
        bEye.onclick = (e) => {
          e.stopPropagation();
          ov.visible = !ov.visible;
          saveCfg();
          rebuildOverlays();
        };

        const bCfg = document.createElement('button');
        bCfg.type = 'button';
        bCfg.textContent = '⚙';
        bCfg.title = 'Ustawienia wskaźnika';
        bCfg.onclick = (e) => {
          e.stopPropagation();
          openOverlaySettings(ov, bCfg);
        };

        const bDel = document.createElement('button');
        bDel.type = 'button';
        bDel.textContent = '×';
        bDel.title = 'Usuń z wykresu';
        bDel.onclick = (e) => {
          e.stopPropagation();
          cfg.overlays = cfg.overlays.filter((x) => x.id !== ov.id);
          saveCfg();
          rebuildOverlays();
          if (ovPop.classList.contains('show')) renderOvManagerPop();
        };

        chip.append(dot, lbl, bEye, bCfg, bDel);
        box.append(chip);
      });
    }

    function renderOvManagerPop() {
      ovPop.innerHTML = '';
      const head = document.createElement('div');
      head.className = 'pop-title';
      head.innerHTML = '<span>Overlay Indicators</span>';
      const cls = document.createElement('button');
      cls.type = 'button'; cls.className = 'b sm'; cls.textContent = '✕';
      cls.onclick = () => ovPop.classList.remove('show');
      head.append(cls);
      ovPop.append(head);

      const s1 = document.createElement('div');
      s1.className = 'pop-sec';
      s1.style.marginTop = '0';
      s1.textContent = 'Dodaj wskaźnik';
      ovPop.append(s1);

      const grid = document.createElement('div');
      grid.className = 'ov-add-grid';
      OVERLAY_CATALOG.forEach(([type, label]) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'b';
        b.textContent = `+ ${label}`;
        b.onclick = () => {
          if (['vpvr', 'ichimoku', 'vol_main'].includes(type)) {
            const exists = cfg.overlays.find((x) => x.type === type);
            if (exists) {
              exists.visible = true;
              saveCfg();
              rebuildOverlays();
              renderOvManagerPop();
              return;
            }
          }
          const item = createDefaultOverlay(type);
          if (['sma', 'ema', 'wma'].includes(type)) {
            const count = cfg.overlays.filter((x) => x.type === type).length;
            const cols = ['#f5a623', '#2962ff', '#e040fb', '#00bcd4', '#4caf50', '#ef5350'];
            item.params.color = cols[count % cols.length];
            if (type === 'sma' && count === 1) item.params.length = 50;
            if (type === 'sma' && count === 2) item.params.length = 200;
          }
          cfg.overlays.push(item);
          saveCfg();
          rebuildOverlays();
          renderOvManagerPop();
        };
        grid.append(b);
      });
      ovPop.append(grid);

      const s2 = document.createElement('div');
      s2.className = 'pop-sec';
      s2.textContent = `Aktywne na wykresie (${cfg.overlays.length})`;
      ovPop.append(s2);

      if (!cfg.overlays.length) {
        const empty = document.createElement('div');
        empty.style.cssText = 'font-size:12px;color:var(--mu);padding:4px 0';
        empty.textContent = 'Brak dodanych wskaźników.';
        ovPop.append(empty);
      } else {
        cfg.overlays.forEach((ov) => {
          const row = document.createElement('div');
          row.className = 'pop-row';
          const left = document.createElement('span');
          left.style.cssText = 'display:inline-flex;align-items:center;gap:6px';
          left.innerHTML = `<span class="ov-dot" style="background:${overlayDotColor(ov)}"></span><span>${esc(overlayLabel(ov))}</span>`;

          const acts = document.createElement('div');
          acts.className = 'iv-btns';

          const bEye = document.createElement('button');
          bEye.type = 'button'; bEye.className = 'b sm' + (ov.visible ? ' on' : '');
          bEye.textContent = ov.visible ? '👁' : '🚫';
          bEye.onclick = () => { ov.visible = !ov.visible; saveCfg(); rebuildOverlays(); renderOvManagerPop(); };

          const bCfg = document.createElement('button');
          bCfg.type = 'button'; bCfg.className = 'b sm'; bCfg.textContent = '⚙';
          bCfg.onclick = (e) => { e.stopPropagation(); openOverlaySettings(ov, bCfg); };

          const bDel = document.createElement('button');
          bDel.type = 'button'; bDel.className = 'b sm'; bDel.textContent = '×';
          bDel.onclick = () => {
            cfg.overlays = cfg.overlays.filter((x) => x.id !== ov.id);
            saveCfg();
            rebuildOverlays();
            renderOvManagerPop();
          };

          acts.append(bEye, bCfg, bDel);
          row.append(left, acts);
          ovPop.append(row);
        });
      }
    }

    $('#ovbtn').onclick = (e) => {
      e.stopPropagation();
      cfgPop.classList.remove('show');
      toolPop.classList.remove('show');
      subPop.classList.remove('show');
      indCfgPop.classList.remove('show');
      if (ovPop.classList.contains('show')) { ovPop.classList.remove('show'); return; }
      renderOvManagerPop();
      const r = e.currentTarget.getBoundingClientRect();
      ovPop.style.left = Math.min(r.left, window.innerWidth - 320) + 'px';
      ovPop.style.top = (r.bottom + 6) + 'px';
      ovPop.classList.add('show');
    };

    /* =========================================================================
       5. POPOVER USTAWIEŃ POJEDYNCZEGO WSKAŹNIKA (OVERLAY ORAZ PANEL TA)
       ========================================================================= */
    function positionPop(pop, anchorEl) {
      pop.classList.add('show');
      const r = anchorEl.getBoundingClientRect();
      const w = pop.offsetWidth || 280;
      const h = pop.offsetHeight || 220;
      let left = r.left;
      if (left + w > window.innerWidth - 10) left = window.innerWidth - w - 10;
      let top = r.bottom + 6;
      if (top + h > window.innerHeight - 10) top = Math.max(8, r.top - h - 6);
      pop.style.left = Math.max(8, left) + 'px';
      pop.style.top = Math.max(8, top) + 'px';
    }

    function mkNumRow(label, val, min, max, step, onChange) {
      const row = document.createElement('div');
      row.className = 'pop-row';
      const sp = document.createElement('span'); sp.textContent = label;
      const inp = document.createElement('input');
      inp.type = 'number'; inp.value = String(val); inp.min = min; inp.max = max; inp.step = step;
      inp.onchange = () => {
        const v = parseFloat(inp.value);
        if (!isNaN(v)) onChange(Math.max(min, Math.min(max, v)));
      };
      row.append(sp, inp);
      return row;
    }

    function mkCheckRow(label, checked, onChange) {
      const row = document.createElement('div');
      row.className = 'pop-row';
      const lb = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = !!checked;
      cb.onchange = () => onChange(cb.checked);
      lb.append(cb, document.createTextNode(label));
      row.append(lb);
      return row;
    }

    function mkSelectRow(label, value, options, onChange) {
      const row = document.createElement('div');
      row.className = 'pop-row';
      const sp = document.createElement('span'); sp.textContent = label;
      const sel = document.createElement('select');
      options.forEach(([v, l]) => {
        const o = document.createElement('option');
        o.value = v; o.textContent = l;
        if (String(value) === String(v)) o.selected = true;
        sel.append(o);
      });
      sel.onchange = () => onChange(sel.value);
      row.append(sp, sel);
      return row;
    }

    function mkColorRow(label, color, onChange) {
      const row = document.createElement('div');
      row.className = 'pop-row';
      const sp = document.createElement('span'); sp.textContent = label;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'csq'; b.style.background = color;
      b.onclick = (e) => {
        e.stopPropagation();
        openColorPop(b, color, (hex) => { b.style.background = hex; onChange(hex); });
      };
      row.append(sp, b);
      return row;
    }

    function openOverlaySettings(ov, anchorEl) {
      const p = ov.params;
      indCfgPop.innerHTML = '';

      const head = document.createElement('div');
      head.className = 'pop-title';
      head.innerHTML = `<span>Ustawienia: ${esc(overlayLabel(ov))}</span>`;
      const cls = document.createElement('button');
      cls.type = 'button'; cls.className = 'b sm'; cls.textContent = '✕';
      cls.onclick = () => indCfgPop.classList.remove('show');
      head.append(cls);
      indCfgPop.append(head);

      const apply = () => {
        saveCfg();
        rebuildOverlays();
        if (ovPop.classList.contains('show')) renderOvManagerPop();
      };

      if (['sma', 'ema', 'wma'].includes(ov.type)) {
        indCfgPop.append(
          mkNumRow('Okres', p.length || 20, 2, 500, 1, (v) => { p.length = v; apply(); }),
          mkColorRow('Kolor', p.color || '#f5a623', (hex) => { p.color = hex; apply(); }),
          mkNumRow('Grubość', p.lw || 1.5, 1, 4, 0.5, (v) => { p.lw = v; apply(); })
        );
      } else if (ov.type === 'bb') {
        indCfgPop.append(
          mkNumRow('Okres', p.length || 20, 2, 200, 1, (v) => { p.length = v; apply(); }),
          mkNumRow('Odchylenie (mult)', p.mult || 2, 0.5, 5, 0.1, (v) => { p.mult = v; apply(); }),
          mkColorRow('Kolor', p.color || '#8d6ee6', (hex) => { p.color = hex; apply(); })
        );
      } else if (ov.type === 'vwap') {
        indCfgPop.append(
          mkSelectRow('Zakotwiczenie', p.mode || 'year', [
            ['year', 'Roczny (YTD)'],
            ['month', 'Miesięczny'],
            ['rolling', 'Kroczący (N świec)'],
            ['session', 'Cała historia'],
          ], (v) => { p.mode = v; apply(); openOverlaySettings(ov, anchorEl); }),
          ...(p.mode === 'rolling' ? [mkNumRow('Okres (N)', p.period || 20, 2, 500, 1, (v) => { p.period = v; apply(); })] : []),
          mkColorRow('Kolor', p.color || '#e91e63', (hex) => { p.color = hex; apply(); })
        );
      } else if (ov.type === 'ichimoku') {
        indCfgPop.append(
          mkNumRow('Tenkan-sen (Conv)', p.conv || 9, 2, 100, 1, (v) => { p.conv = v; apply(); }),
          mkNumRow('Kijun-sen (Base)', p.base || 26, 2, 150, 1, (v) => { p.base = v; apply(); }),
          mkNumRow('Senkou Span B', p.spanB || 52, 2, 250, 1, (v) => { p.spanB = v; apply(); }),
          mkNumRow('Przesunięcie (Disp)', p.disp || 26, 1, 100, 1, (v) => { p.disp = v; apply(); })
        );
      } else if (ov.type === 'vpvr') {
        indCfgPop.append(
          mkNumRow('Liczba poziomów', p.rows || 24, 8, 80, 1, (v) => { p.rows = v; apply(); }),
          mkNumRow('Szerokość (% ekranu)', p.widthPct || 24, 10, 60, 2, (v) => { p.widthPct = v; apply(); }),
          mkSelectRow('Strona wykresu', p.side || 'right', [['right', 'Prawa'], ['left', 'Lewa']], (v) => { p.side = v; apply(); }),
          mkCheckRow('Pokaż linię POC', p.showPoc !== false, (v) => { p.showPoc = v; apply(); }),
          mkColorRow('Kolor linii POC', p.pocColor || '#f5a623', (hex) => { p.pocColor = hex; apply(); })
        );
      } else if (ov.type === 'vol_main') {
        indCfgPop.append(
          mkCheckRow('Volume SMA', !!p.showSma, (v) => { p.showSma = v; apply(); }),
          mkNumRow('Okres Volume SMA', p.smaLen || 20, 2, 200, 1, (v) => { p.smaLen = v; apply(); }),
          mkColorRow('Kolor Volume SMA', p.smaColor || '#f5a623', (hex) => { p.smaColor = hex; apply(); })
        );
      } else if (ov.type === 'zigzag') {
        indCfgPop.append(
          mkNumRow('Odchylenie (%)', p.deviation || 5, 0.2, 50, 0.5, (v) => { p.deviation = v; apply(); }),
          mkNumRow('Min. świec (depth)', p.depth || 1, 1, 50, 1, (v) => { p.depth = v; apply(); }),
          mkColorRow('Kolor', p.color || '#2962ff', (hex) => { p.color = hex; apply(); }),
          mkNumRow('Grubość', p.lw || 2, 1, 4, 0.5, (v) => { p.lw = v; apply(); })
        );
      }


      const sVis = document.createElement('div');
      sVis.className = 'pop-sec';
      sVis.textContent = 'Widoczność na interwałach';
      indCfgPop.append(sVis);

      const visRow = document.createElement('div');
      visRow.className = 'iv-btns';
      INTERVALS.forEach(([ivKey, ivLbl]) => {
        const b = document.createElement('button');
        b.type = 'button';
        const on = !ov.vis || ov.vis[ivKey] !== false;
        b.className = 'b sm' + (on ? ' on' : '');
        b.textContent = ivLbl;
        b.onclick = () => {
          if (!ov.vis) ov.vis = DEF_VIS();
          ov.vis[ivKey] = !on;
          apply();
          openOverlaySettings(ov, anchorEl);
        };
        visRow.append(b);
      });
      indCfgPop.append(visRow);

      positionPop(indCfgPop, anchorEl);
    }

    function openTechSettings(anchorEl) {
      const k = cfg.techInd;
      const tc = cfg.techCfg[k];
      indCfgPop.innerHTML = '';

      const head = document.createElement('div');
      head.className = 'pop-title';
      head.innerHTML = `<span>Ustawienia: ${esc(techLabel(k))}</span>`;
      const cls = document.createElement('button');
      cls.type = 'button'; cls.className = 'b sm'; cls.textContent = '✕';
      cls.onclick = () => indCfgPop.classList.remove('show');
      head.append(cls);
      indCfgPop.append(head);

      const apply = () => { saveCfg(); rebuildSubPanels(); };

      if (k === 'rsi') {
        indCfgPop.append(
          mkNumRow('Okres RSI', tc.length, 2, 100, 1, (v) => { tc.length = v; apply(); }),
          mkNumRow('Wykupienie (OB)', tc.ob, 50, 95, 1, (v) => { tc.ob = v; apply(); }),
          mkNumRow('Wyprzedanie (OS)', tc.os, 5, 50, 1, (v) => { tc.os = v; apply(); }),
          mkColorRow('Kolor linii', tc.color, (hex) => { tc.color = hex; apply(); })
        );
      } else if (k === 'macd') {
        indCfgPop.append(
          mkNumRow('Fast EMA', tc.fast, 2, 100, 1, (v) => { tc.fast = v; apply(); }),
          mkNumRow('Slow EMA', tc.slow, 3, 200, 1, (v) => { tc.slow = v; apply(); }),
          mkNumRow('Signal', tc.signal, 2, 50, 1, (v) => { tc.signal = v; apply(); })
        );
      } else if (k === 'atr') {
        indCfgPop.append(
          mkNumRow('Okres ATR', tc.length, 2, 100, 1, (v) => { tc.length = v; apply(); }),
          mkColorRow('Kolor linii', tc.color, (hex) => { tc.color = hex; apply(); })
        );
      } else if (k === 'stoch') {
        indCfgPop.append(
          mkSelectRow('Typ Stochastic', tc.mode, [['slow', 'Slow Stochastic'], ['fast', 'Fast Stochastic']], (v) => {
            tc.mode = v;
            apply();
            openTechSettings(anchorEl);
          }),
          mkNumRow('Okres %K', tc.kLen, 2, 100, 1, (v) => { tc.kLen = v; apply(); }),
          ...(tc.mode === 'slow' ? [mkNumRow('Wygładzanie %K', tc.smoothK, 1, 20, 1, (v) => { tc.smoothK = v; apply(); })] : []),
          mkNumRow('Okres %D', tc.dLen, 1, 20, 1, (v) => { tc.dLen = v; apply(); }),
          mkColorRow('Kolor %K', tc.kColor, (hex) => { tc.kColor = hex; apply(); }),
          mkColorRow('Kolor %D', tc.dColor, (hex) => { tc.dColor = hex; apply(); })
        );
      } else if (k === 'vol') {
        indCfgPop.append(
          mkCheckRow('Pokaż Volume SMA', tc.showSma, (v) => { tc.showSma = v; apply(); }),
          mkNumRow('Okres Volume SMA', tc.smaLen, 2, 200, 1, (v) => { tc.smaLen = v; apply(); }),
          mkColorRow('Kolor Volume SMA', tc.smaColor, (hex) => { tc.smaColor = hex; apply(); })
        );
      } else if (k === 'weis') {
        indCfgPop.append(
          mkNumRow('Długość zmiany trendu', tc.trendLen, 1, 10, 1, (v) => { tc.trendLen = v; apply(); })
        );
      } else if (k === 'obv') {
        indCfgPop.append(
          mkColorRow('Kolor OBV', tc.color, (hex) => { tc.color = hex; apply(); }),
          mkCheckRow('Pokaż OBV SMA', tc.showSma, (v) => { tc.showSma = v; apply(); }),
          mkNumRow('Okres OBV SMA', tc.smaLen, 2, 200, 1, (v) => { tc.smaLen = v; apply(); }),
          mkColorRow('Kolor OBV SMA', tc.smaColor, (hex) => { tc.smaColor = hex; apply(); })
        );
      } else if (k === 'csize') {
        indCfgPop.append(
          mkNumRow('Okno porównania (świec)', tc.lookback, 5, 100, 1, (v) => { tc.lookback = v; apply(); }),
          mkNumRow('Próg zielonego słupka', tc.threshold, 1, 99, 1, (v) => { tc.threshold = v; apply(); })
        );
      }

      const sVis = document.createElement('div');
      sVis.className = 'pop-sec';
      sVis.textContent = 'Widoczność Panelu TA';
      indCfgPop.append(sVis);

      const visRow = document.createElement('div');
      visRow.className = 'iv-btns';
      INTERVALS.forEach(([ivKey, ivLbl]) => {
        const b = document.createElement('button');
        b.type = 'button';
        const on = isIndVisible('tech', ivKey);
        b.className = 'b sm' + (on ? ' on' : '');
        b.textContent = ivLbl;
        b.onclick = () => {
          if (!cfg.indVis.tech) cfg.indVis.tech = DEF_VIS();
          cfg.indVis.tech[ivKey] = !on;
          saveCfg();
          rebuildSubPanels();
          updateSubButtons();
          openTechSettings(anchorEl);
        };
        visRow.append(b);
      });
      indCfgPop.append(visRow);

      positionPop(indCfgPop, anchorEl);
    }

    /* =========================================================================
       6. PANELE DOLNE (MAX 2: TA + FA), SYNCHRONIZACJA OSI, KRZYŻYKA I ZOOMU
       ========================================================================= */
    const subBtn = {};
    SUB_META.forEach(([k, label]) => {
      const b = document.createElement('button');
      b.className = 'b';
      b.textContent = label;
      b.title = k === 'tech'
        ? 'Pokaż/ukryj panel wskaźników technicznych'
        : 'Pokaż/ukryj panel wskaźników fundamentalnych';
    b.onclick = () => {
    cfg.subs[k] = !cfg.subs[k];
    saveCfg();
    rebuildSubPanels();
    updateSubButtons();
    if (k === 'fund' && cfg.subs.fund && state.activeTicker && state.isYahooSource && state.valuationTicker !== state.activeTicker) {
        loadValuationData(state.activeTicker);
    }
    };

      $('#subchips').append(b);
      subBtn[k] = b;
    });

    function updateSubButtons() {
      for (const k in subBtn) {
        subBtn[k].classList.toggle('on', !!cfg.subs[k]);
        subBtn[k].style.opacity = cfg.subs[k] && !isIndVisible(k) ? '0.45' : '';
      }
    }

    function techLabel(k) {
      const tc = cfg.techCfg[k] || {};
      switch (k) {
        case 'rsi': return `RSI ${tc.length}`;
        case 'macd': return `MACD ${tc.fast}/${tc.slow}/${tc.signal}`;
        case 'atr': return `ATR ${tc.length}`;
        case 'stoch': return `Stoch ${tc.mode === 'fast' ? 'Fast' : 'Slow'} (${tc.kLen},${tc.mode === 'fast' ? 1 : tc.smoothK},${tc.dLen})`;
        case 'vol': return tc.showSma ? `Wolumen + SMA ${tc.smaLen}` : 'Wolumen';
        case 'weis': return `Weis Wave (${tc.trendLen})`;
        case 'obv': return tc.showSma ? `OBV + SMA ${tc.smaLen}` : 'OBV';
        case 'csize': return `Candle Size (${tc.threshold}/${tc.lookback})`;
        default: return k;
      }
    }

    /* Tylko najniższy widoczny wykres pokazuje oś czasu */
    function syncTimeScalesVisibility() {
      const subList = Object.values(subPanes);
      const hasSubs = subList.length > 0;
      chart.timeScale().applyOptions({ visible: !hasSubs });
      subList.forEach((p, idx) => {
        p.chart.timeScale().applyOptions({ visible: idx === subList.length - 1 });
      });
    }

    /* Identyczna szerokość prawej osi ceny na wszystkich panelach */
    function syncPriceScaleWidths(rangeToRestore = null) {
      const allCharts = [chart, ...Object.values(subPanes).map((p) => p.chart)];
      allCharts.forEach((c) => c.priceScale('right').applyOptions({ minimumWidth: MIN_PRICE_SCALE_W }));
      requestAnimationFrame(() => {
        const maxW = Math.max(
          MIN_PRICE_SCALE_W,
          ...allCharts.map((c) => {
            try { return Math.ceil(c.priceScale('right').width()); } catch (_) { return MIN_PRICE_SCALE_W; }
          })
        );
        allCharts.forEach((c) => c.priceScale('right').applyOptions({ minimumWidth: maxW }));
        if (rangeToRestore) {
          const prevLock = syncLock;
          syncLock = true;
          allCharts.forEach((c) => c.timeScale().setVisibleLogicalRange(rangeToRestore));
          syncLock = prevLock;
        }
      });
    }

    /* Zsynchronizowany krzyżyk myszki na wykresie głównym i panelach dolnych */
    const horzState = new WeakMap();
    let activeHoverChart = null;

    function setHorzLine(c, show) {
      if (horzState.get(c) === show) return;
      horzState.set(c, show);
      c.applyOptions({
        crosshair: {
          horzLine: { visible: show, labelVisible: show },
        },
      });
    }

    function setActiveHoverChart(c) {
      activeHoverChart = c;
      const allCharts = [chart, ...Object.values(subPanes).map((p) => p.chart)];
      allCharts.forEach((ch) => {
        setHorzLine(ch, ch === c);
        if (!c) ch.clearCrosshairPosition();
      });
      if (!c) {
        state.hoverTime = undefined;
        refreshLegend();
      }
    }

    function syncCrosshair(src, p) {
      if (crosshairLock || src !== activeHoverChart) return;
      crosshairLock = true;
      try {
        const hasCursor = !!(p && p.time !== undefined && p.point);
        state.hoverTime = hasCursor ? p.time : undefined;
        refreshLegend();

        const targets = [
          {
            c: chart,
            s: mainS(),
            getVal: (t) => {
              const b = state.data.find((x) => x.time === t);
              return b ? b.close : null;
            },
          },
          ...Object.values(subPanes).map((sp) => ({
            c: sp.chart,
            s: sp.series[0] || sp.sb,
            getVal: (t) => (sp.valMap && sp.valMap.has(t) ? sp.valMap.get(t) : null),
          })),
        ];

        targets.forEach((tg) => {
          if (tg.c === src) return;
          if (!hasCursor) {
            tg.c.clearCrosshairPosition();
          } else {
            setHorzLine(tg.c, false);
            const val = tg.getVal(p.time);
            tg.c.setCrosshairPosition(val != null && isFinite(val) ? val : 0, p.time, tg.s);
          }
        });
      } finally {
        crosshairLock = false;
      }
    }


    let scrollLeader = null;

    function rangesDiffer(a, b) {
      if (!a || !b) return true;
      return Math.abs(a.from - b.from) > 1e-4 || Math.abs(a.to - b.to) > 1e-4;
    }

    function syncFromChart(sourceChart, explicitRange = null) {
      if (syncLock) return;
      const range = explicitRange || sourceChart.timeScale().getVisibleLogicalRange();
      if (!range) return;

      syncLock = true;
      try {
        if (sourceChart !== chart) {
          const cur = chart.timeScale().getVisibleLogicalRange();
          if (rangesDiffer(cur, range)) chart.timeScale().setVisibleLogicalRange(range);
        }
        Object.values(subPanes).forEach((p) => {
          if (p.chart !== sourceChart) {
            const cur = p.chart.timeScale().getVisibleLogicalRange();
            if (rangesDiffer(cur, range)) p.chart.timeScale().setVisibleLogicalRange(range);
          }
        });
      } finally {
        syncLock = false;
      }
      renderAllPanes();
    }

    function broadcastRange(sourceChart, range) {
      if (syncLock || !range) return;
      if (scrollLeader && sourceChart !== scrollLeader) return;
      syncFromChart(sourceChart, range);
    }

    function bindChartScrollSync(el, targetChart) {
      ['pointerdown', 'wheel', 'touchstart'].forEach((evName) => {
        el.addEventListener(evName, () => { scrollLeader = targetChart; }, { capture: true, passive: true });
      });
      el.addEventListener('wheel', () => {
        if (scrollLeader === targetChart) syncFromChart(targetChart);
      }, { passive: true });
    }

    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => broadcastRange(chart, r));
    bindChartScrollSync(mainEl, chart);







    function openTechPicker(anchorBtn) {
        if (subPop.classList.contains('show') && subPop.dataset.kind === 'tech') {
            subPop.classList.remove('show');
            return;
        }
        subPop.dataset.kind = 'tech';
      subPop.innerHTML = '';
      const hdr = document.createElement('div');
      hdr.className = 'tpop-hdr';
      hdr.textContent = 'Wskaźnik techniczny';
      subPop.append(hdr);

      TECH_INDICATORS.forEach(([key]) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'tpop-item' + (cfg.techInd === key ? ' on' : '');
        item.textContent = techLabel(key);
        item.onclick = (e) => {
          e.stopPropagation();
          cfg.techInd = key;
          saveCfg();
          subPop.classList.remove('show');
          state.selIdx = -1;
          renderPropBar();
          rebuildSubPanels();
        };
        subPop.append(item);
      });

      positionPop(subPop, anchorBtn);
    }

function openFundPicker(anchorBtn) {
  if (subPop.classList.contains('show') && subPop.dataset.kind === 'fund') {
    subPop.classList.remove('show');
    return;
  }
  subPop.dataset.kind = 'fund';
  subPop.innerHTML = '';
  const hdr = document.createElement('div');
  hdr.className = 'tpop-hdr';
  hdr.textContent = 'Wskaźnik wyceny';
  subPop.append(hdr);

  FUND_INDICATORS.forEach(([key, label]) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'tpop-item' + (cfg.fundInd === key ? ' on' : '');
    item.textContent = label;
    item.onclick = (e) => {
      e.stopPropagation();
      cfg.fundInd = key;
      saveCfg();
      subPop.classList.remove('show');
      state.selIdx = -1;
      renderPropBar();
      rebuildSubPanels();
    };
    subPop.append(item);
  });

  positionPop(subPop, anchorBtn);
}

function openFundSettings(anchorEl) {
  const k = cfg.fundInd;
  const fc = cfg.fundCfg[k];
  indCfgPop.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'pop-title';
  head.innerHTML = `<span>Ustawienia: ${esc(fundLabel(k))}</span>`;
  const cls = document.createElement('button');
  cls.type = 'button'; cls.className = 'b sm'; cls.textContent = '✕';
  cls.onclick = () => indCfgPop.classList.remove('show');
  head.append(cls);
  indCfgPop.append(head);

  const apply = () => { saveCfg(); rebuildSubPanels(); };

  indCfgPop.append(
    mkColorRow('Kolor linii', fc.color, (hex) => { fc.color = hex; apply(); }),
    mkCheckRow('Pokaż linię średniej', fc.showAvg, (v) => { fc.showAvg = v; apply(); }),
    mkColorRow('Kolor średniej', fc.avgColor, (hex) => { fc.avgColor = hex; apply(); })
  );

  const sVis = document.createElement('div');
  sVis.className = 'pop-sec';
  sVis.textContent = 'Widoczność Panelu Valuation';
  indCfgPop.append(sVis);

  const visRow = document.createElement('div');
  visRow.className = 'iv-btns';
  INTERVALS.forEach(([ivKey, ivLbl]) => {
    const b = document.createElement('button');
    b.type = 'button';
    const on = isIndVisible('fund', ivKey);
    b.className = 'b sm' + (on ? ' on' : '');
    b.textContent = ivLbl;
    b.onclick = () => {
      if (!cfg.indVis.fund) cfg.indVis.fund = DEF_VIS();
      cfg.indVis.fund[ivKey] = !on;
      saveCfg();
      rebuildSubPanels();
      updateSubButtons();
      openFundSettings(anchorEl);
    };
    visRow.append(b);
  });
  indCfgPop.append(visRow);

  positionPop(indCfgPop, anchorEl);
}



    /* Przeciąganie wysokości panelu dolnego */
    let resizeDrag = null;
    window.addEventListener('pointermove', (e) => {
      if (!resizeDrag) return;
      const dy = resizeDrag.startY - e.clientY;
      const maxH = Math.max(120, window.innerHeight - 240);
      const nextH = Math.max(75, Math.min(maxH, resizeDrag.startH + dy));
      resizeDrag.el.style.height = nextH + 'px';
      cfg.subHeights[resizeDrag.key] = Math.round(nextH);
    });
    window.addEventListener('pointerup', () => {
      if (!resizeDrag) return;
      resizeDrag.handle.classList.remove('active');
      document.body.style.cursor = '';
      resizeDrag = null;
      saveCfg();
    });

    function rebuildSubPanels(explicitRange = null) {
      const savedRange = explicitRange || chart.timeScale().getVisibleLogicalRange();
      syncLock = true;
      scrollLeader = null;

      subPop.classList.remove('show');

      Object.values(subPanes).forEach((p) => {
        try { p.ro.disconnect(); } catch (_) {}
        try { p.chart.remove(); } catch (_) {}
        p.el.remove();
      });
      for (const k in subPanes) delete subPanes[k];

      const activeKeys = state.data.length
        ? SUB_META.map(([k]) => k).filter((k) => cfg.subs[k] && isIndVisible(k))
        : [];

      if (!activeKeys.length) {
        syncTimeScalesVisibility();
        syncPriceScaleWidths(savedRange);
        requestAnimationFrame(() => {
          if (savedRange) chart.timeScale().setVisibleLogicalRange(savedRange);
          syncLock = false;
        });
        return;
      }

      const opts = getChartLayoutOptions();
      const light = isLightColor(cfg.chartStyle.bg);
      const txtCol = light ? '#131722' : '#d1d4dc';
      const refCol = light ? '#6b7280' : '#8a91a0';
      const timeVis = typeof state.data[0].time === 'number' && cfg.ctype !== 'renko';
      const zeroTimes = state.data.map((b) => ({ time: b.time, value: 0 }));

      activeKeys.forEach((k) => {
        const el = document.createElement('div');
        el.className = 'sub-pane';
        el.style.height = (cfg.subHeights[k] || 140) + 'px';
        subsEl.append(el);

        const resizer = document.createElement('div');
        resizer.className = 'pane-resizer';
        resizer.title = 'Przeciągnij w górę/dół, aby zmienić wysokość panelu';
        resizer.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          resizer.classList.add('active');
          document.body.style.cursor = 'ns-resize';
          resizeDrag = { key: k, el, handle: resizer, startY: e.clientY, startH: el.offsetHeight };
        });
        el.append(resizer);

        const canvas = document.createElement('canvas');
        canvas.className = 'pane-ov';
        el.append(canvas);
        const pCtx = canvas.getContext('2d');
        const resizeOv = () => {
          const dp = devicePixelRatio || 1;
          canvas.width = el.clientWidth * dp;
          canvas.height = el.clientHeight * dp;
          if (subPanes[k]) renderSinglePane(k);
        };
        const ro = new ResizeObserver(resizeOv);
        ro.observe(el);
        resizeOv();

        const c = LW.createChart(el, { ...baseOpts, ...opts });
        c.timeScale().applyOptions({ timeVisible: timeVis });

        const sb = c.addLineSeries({
        ...ln('rgba(0,0,0,0)'),
        autoscaleInfoProvider: () => null,
        });
        sb.setData(zeroTimes);


        let series = [];
        const valMap = new Map();
        let rsiData = [];

        if (k === 'tech') {
          const indKey = cfg.techInd;
          const tc = cfg.techCfg[indKey];

          const hdr = document.createElement('div');
          hdr.className = 'sub-hdr';

          const titleBtn = document.createElement('button');
          titleBtn.type = 'button';
          titleBtn.className = 'sub-lbl-btn';
          titleBtn.style.color = txtCol;
          titleBtn.title = 'Kliknij, aby przełączyć wskaźnik techniczny';
          titleBtn.innerHTML = `${esc(techLabel(indKey))} <span style="opacity:.65">▾</span>`;
          titleBtn.onclick = (e) => {
            e.stopPropagation();
            ovPop.classList.remove('show');
            cfgPop.classList.remove('show');
            toolPop.classList.remove('show');
            indCfgPop.classList.remove('show');
            openTechPicker(titleBtn);
          };

          const cfgBtn = document.createElement('button');
          cfgBtn.type = 'button';
          cfgBtn.className = 'sub-lbl-btn';
          cfgBtn.style.color = txtCol;
          cfgBtn.textContent = '⚙';
          cfgBtn.title = 'Ustawienia tego wskaźnika';
          cfgBtn.onclick = (e) => {
            e.stopPropagation();
            subPop.classList.remove('show');
            ovPop.classList.remove('show');
            cfgPop.classList.remove('show');
            openTechSettings(cfgBtn);
          };

          hdr.append(titleBtn, cfgBtn);
          el.append(hdr);

          if (indKey === 'rsi') {
            const s = c.addLineSeries({
              ...ln(tc.color || '#7e57c2', 2),
              priceLineVisible: true,
              lastValueVisible: true,
              autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
            });
            rsiData = rsi(state.data, tc.length);
            s.setData(rsiData);
            rsiData.forEach((pt) => valMap.set(pt.time, pt.value));
            [tc.ob, tc.os].forEach((p) => s.createPriceLine({
              price: p, color: refCol, lineWidth: 1, lineStyle: 2, axisLabelVisible: false,
            }));
            series = [s];
          } else if (indKey === 'macd') {
            const [L, S, H] = macd(state.data, tc.fast, tc.slow, tc.signal);
            const h = c.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
            const a = c.addLineSeries({ ...ln('#2962ff', 1.6), lastValueVisible: true });
            const b = c.addLineSeries({ ...ln('#f5a623', 1.4), lastValueVisible: true });
            h.setData(H); a.setData(L); b.setData(S);
            L.forEach((pt) => valMap.set(pt.time, pt.value));
            series = [h, a, b];
          } else if (indKey === 'atr') {
            const s = c.addLineSeries({
              ...ln(tc.color || '#ff7043', 2),
              priceLineVisible: true,
              lastValueVisible: true,
            });
            const atrData = atr(state.data, tc.length);
            s.setData(atrData);
            atrData.forEach((pt) => valMap.set(pt.time, pt.value));
            series = [s];
          } else if (indKey === 'stoch') {
            const [K, D] = stoch(state.data, tc.mode, tc.kLen, tc.smoothK, tc.dLen);
            const sk = c.addLineSeries({
              ...ln(tc.kColor || '#2962ff', 1.8),
              priceLineVisible: false,
              lastValueVisible: true,
              autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
            });
            const sd = c.addLineSeries({
              ...ln(tc.dColor || '#f5a623', 1.5),
              priceLineVisible: false,
              lastValueVisible: true,
            });
            sk.setData(K);
            sd.setData(D);
            K.forEach((pt) => valMap.set(pt.time, pt.value));
            [80, 20].forEach((p) => sk.createPriceLine({
              price: p, color: refCol, lineWidth: 1, lineStyle: 2, axisLabelVisible: false,
            }));
            series = [sk, sd];
          } else if (indKey === 'vol') {
            const h = c.addHistogramSeries({
              priceFormat: { type: 'volume' },
              priceLineVisible: false,
              lastValueVisible: true,
            });
            const vh = volHist(state.data, 'cc');
            h.setData(vh);
            vh.forEach((pt) => valMap.set(pt.time, pt.value));
            series = [h];
            if (tc.showSma) {
              const s = c.addLineSeries({
                ...ln(tc.smaColor || '#f5a623', 1.8),
                priceFormat: { type: 'volume' },
                lastValueVisible: true,
              });
              s.setData(volSma(state.data, tc.smaLen));
              series.push(s);
            }
          } else if (indKey === 'weis') {
            const h = c.addHistogramSeries({
              priceFormat: { type: 'volume' },
              priceLineVisible: false,
              lastValueVisible: true,
            });
            const ww = weisWave(state.data, tc.trendLen);
            h.setData(ww);
            ww.forEach((pt) => valMap.set(pt.time, pt.value));
            series = [h];
          } else if (indKey === 'obv') {
            const obvData = obv(state.data);
            const s = c.addLineSeries({
              ...ln(tc.color || '#00bcd4', 2),
              priceFormat: { type: 'volume' },
              priceLineVisible: true,
              lastValueVisible: true,
            });
            s.setData(obvData);
            obvData.forEach((pt) => valMap.set(pt.time, pt.value));
            series = [s];
            if (tc.showSma) {
              const sm = c.addLineSeries({
                ...ln(tc.smaColor || '#f5a623', 1.5),
                priceFormat: { type: 'volume' },
              });
              sm.setData(obvSma(obvData, tc.smaLen));
              series.push(sm);
            }
          } else if (indKey === 'csize') {
            const h = c.addHistogramSeries({
              priceLineVisible: false,
              lastValueVisible: true,
            });
            const cs = candleSize(state.data, tc.lookback, tc.threshold);
            h.setData(cs);
            cs.forEach((pt) => valMap.set(pt.time, pt.value));
            series = [h];
          }
} else if (k === 'fund') {
  const fKey = cfg.fundInd;
  const fc = cfg.fundCfg[fKey];

  const hdr = document.createElement('div');
  hdr.className = 'sub-hdr';

  const titleBtn = document.createElement('button');
  titleBtn.type = 'button';
  titleBtn.className = 'sub-lbl-btn';
  titleBtn.style.color = txtCol;
  titleBtn.title = 'Kliknij, aby przełączyć wskaźnik wyceny';
  titleBtn.innerHTML = `${esc(fundLabel(fKey))} <span style="opacity:.65">▾</span>`;
  titleBtn.onclick = (e) => {
    e.stopPropagation();
    ovPop.classList.remove('show');
    cfgPop.classList.remove('show');
    toolPop.classList.remove('show');
    indCfgPop.classList.remove('show');
    openFundPicker(titleBtn);
  };

  const cfgBtn = document.createElement('button');
  cfgBtn.type = 'button';
  cfgBtn.className = 'sub-lbl-btn';
  cfgBtn.style.color = txtCol;
  cfgBtn.textContent = '⚙';
  cfgBtn.title = 'Ustawienia tego wskaźnika';
  cfgBtn.onclick = (e) => {
    e.stopPropagation();
    subPop.classList.remove('show');
    ovPop.classList.remove('show');
    cfgPop.classList.remove('show');
    openFundSettings(cfgBtn);
  };

  hdr.append(titleBtn, cfgBtn);
  el.append(hdr);

  const pts = state.valuationTicker === state.activeTicker
    ? computeValuationSeries(fKey, state.data)
    : [];

  if (pts.length) {
    const s = c.addLineSeries({
      ...ln(fc.color || '#2962ff', 2),
      priceLineVisible: true,
      lastValueVisible: true,
    });
    s.setData(pts);
    pts.forEach((pt) => valMap.set(pt.time, pt.value));

    if (fc.showAvg) {
      const avg = pts.reduce((acc, pt) => acc + pt.value, 0) / pts.length;
      s.createPriceLine({
        price: avg,
        color: fc.avgColor || '#ef5350',
        lineWidth: 1,
        lineStyle: 2,
        axisLabelVisible: true,
        title: `Śr. ${avg.toFixed(2)}`,
      });
    }
    series = [s];
  } else {
    const empty = document.createElement('div');
    empty.className = 'sub-empty';
    empty.style.color = txtCol;
    empty.textContent = state.valuationLoading
      ? `Ładowanie danych fundamentalnych dla ${state.activeTicker}…`
      : state.valuationError
        ? state.valuationError
        : `Brak danych ${fundLabel(fKey)} dla ${state.activeTicker || 'DEMO'}`;
    el.append(empty);
  }
}


        if (savedRange) c.timeScale().setVisibleLogicalRange(savedRange);

        el.addEventListener('pointerdown', (e) => onPointerDown(e, k), true);
        c.timeScale().subscribeVisibleLogicalRangeChange((r) => broadcastRange(c, r));
        c.subscribeCrosshairMove((p) => syncCrosshair(c, p));

        el.addEventListener('pointerenter', () => setActiveHoverChart(c));
        el.addEventListener('pointermove', () => { if (activeHoverChart !== c) setActiveHoverChart(c); });
        el.addEventListener('pointerleave', () => { if (activeHoverChart === c) setActiveHoverChart(null); });

        bindChartScrollSync(el, c);



        subPanes[k] = { el, chart: c, series, sb, canvas, ctx: pCtx, ro, valMap, rsiData };
              attachSyncPrimitive(k, sb);

      });

      syncPanePointerEvents();
      syncCrosshairMode();
      syncTimeScalesVisibility();
      syncPriceScaleWidths(savedRange);

      requestAnimationFrame(() => {
        if (savedRange) {
          chart.timeScale().setVisibleLogicalRange(savedRange);
          Object.values(subPanes).forEach((p) => p.chart.timeScale().setVisibleLogicalRange(savedRange));
        }
        requestAnimationFrame(() => {
          syncLock = false;
        });
      });
    }

    function updateIndicatorsTail() {
      const d = state.data;
      if (!d.length) return;

      cfg.overlays.forEach((ov) => {
        if (!isOverlayVisible(ov)) return;
        const entry = activeOvSeries.get(ov.id);
        if (!entry || !entry.series.length) return;
        const p = ov.params || {};
        if (ov.type === 'sma') {
          const arr = sma(d, p.length || 20);
          if (arr.length) entry.series[0].update(arr[arr.length - 1]);
        } else if (ov.type === 'ema') {
          const arr = ema(d, p.length || 21);
          if (arr.length) entry.series[0].update(arr[arr.length - 1]);
        } else if (ov.type === 'wma') {
          const arr = wma(d, p.length || 14);
          if (arr.length) entry.series[0].update(arr[arr.length - 1]);
        } else if (ov.type === 'bb') {
          const [u, m, l] = bb(d, p.length || 20, p.mult || 2);
          if (u.length) {
            entry.series[0].update(u[u.length - 1]);
            entry.series[1].update(m[m.length - 1]);
            entry.series[2].update(l[l.length - 1]);
          }
        } else if (ov.type === 'vwap') {
          const arr = vwap(d, p.mode || 'year', p.period || 20);
          if (arr.length) entry.series[0].update(arr[arr.length - 1]);
        } else if (ov.type === 'ichimoku') {
          const res = ichimoku(d, p.conv || 9, p.base || 26, p.spanB || 52, p.disp || 26);
          if (res.tenkan.length) entry.series[0].update(res.tenkan[res.tenkan.length - 1]);
          if (res.kijun.length) entry.series[1].update(res.kijun[res.kijun.length - 1]);
          if (res.chikou.length) entry.series[2].update(res.chikou[res.chikou.length - 1]);
          const cl = state.ichiClouds.find((x) => x.id === ov.id);
          if (cl) cl.cloud = res.cloud;
        } else if (ov.type === 'vol_main') {
          const vh = volHist(d, '66');
          if (vh.length && entry.series[0]) entry.series[0].update(vh[vh.length - 1]);
          if (p.showSma && entry.series[1]) {
            const vs = volSma(d, p.smaLen || 20);
            if (vs.length) entry.series[1].update(vs[vs.length - 1]);
          }
        } else if (ov.type === 'zigzag') {
          entry.series[0].setData(zigzag(d, p.deviation || 5, p.depth || 1));
        }
      });

      const techPane = subPanes.tech;
      const fundPane = subPanes.fund;
        if (fundPane && fundPane.series.length && state.valuationTicker === state.activeTicker) {
        const fArr = computeValuationSeries(cfg.fundInd, d);
        if (fArr.length) {
            const lastPt = fArr[fArr.length - 1];
            fundPane.series[0].update(lastPt);
            fundPane.valMap.set(lastPt.time, lastPt.value);
        }
        }

        if (!techPane || !techPane.series.length) return;

      const k = cfg.techInd;
      const tc = cfg.techCfg[k];

      if (k === 'rsi') {
        const r = rsi(d, tc.length);
        techPane.rsiData = r;
        if (r.length) {
          const lastPt = r[r.length - 1];
          techPane.series[0].update(lastPt);
          techPane.valMap.set(lastPt.time, lastPt.value);
        }
      } else if (k === 'macd') {
        const [L, S, H] = macd(d, tc.fast, tc.slow, tc.signal);
        if (H.length) {
          techPane.series[0].update(H[H.length - 1]);
          techPane.series[1].update(L[L.length - 1]);
          techPane.series[2].update(S[S.length - 1]);
          techPane.valMap.set(L[L.length - 1].time, L[L.length - 1].value);
        }
      } else if (k === 'atr') {
        const a = atr(d, tc.length);
        if (a.length) {
          const lastPt = a[a.length - 1];
          techPane.series[0].update(lastPt);
          techPane.valMap.set(lastPt.time, lastPt.value);
        }
      } else if (k === 'stoch') {
        const [K, D] = stoch(d, tc.mode, tc.kLen, tc.smoothK, tc.dLen);
        if (K.length) {
          techPane.series[0].update(K[K.length - 1]);
          techPane.valMap.set(K[K.length - 1].time, K[K.length - 1].value);
        }
        if (D.length) techPane.series[1].update(D[D.length - 1]);
      } else if (k === 'vol') {
        const v = volHist(d, 'cc');
        if (v.length) {
          const lastPt = v[v.length - 1];
          techPane.series[0].update(lastPt);
          techPane.valMap.set(lastPt.time, lastPt.value);
        }
        if (tc.showSma && techPane.series[1]) {
          const vs = volSma(d, tc.smaLen);
          if (vs.length) techPane.series[1].update(vs[vs.length - 1]);
        }
      } else if (k === 'weis') {
        const w = weisWave(d, tc.trendLen);
        if (w.length) {
          const lastPt = w[w.length - 1];
          techPane.series[0].update(lastPt);
          techPane.valMap.set(lastPt.time, lastPt.value);
        }
      } else if (k === 'obv') {
        const o = obv(d);
        if (o.length) {
          const lastPt = o[o.length - 1];
          techPane.series[0].update(lastPt);
          techPane.valMap.set(lastPt.time, lastPt.value);
        }
        if (tc.showSma && techPane.series[1]) {
          const os = obvSma(o, tc.smaLen);
          if (os.length) techPane.series[1].update(os[os.length - 1]);
        }
      } else if (k === 'csize') {
        const cs = candleSize(d, tc.lookback, tc.threshold);
        if (cs.length) {
          const lastPt = cs[cs.length - 1];
          techPane.series[0].update(lastPt);
          techPane.valMap.set(lastPt.time, lastPt.value);
        }
      }
    }

    /* =========================================================================
       7. PANEL USTAWIEŃ WYKRESU (MOTYWY, TŁO, SIATKA, ŚWIECE, POINT & FIGURE)
       ========================================================================= */
    function renderCfgPop() {
      const st = cfg.chartStyle;
      cfgPop.innerHTML = '';

      const head = document.createElement('div');
      head.className = 'pop-title';
      head.innerHTML = '<span>Ustawienia wykresu</span>';
      const cls = document.createElement('button');
      cls.type = 'button'; cls.className = 'b sm'; cls.textContent = '✕';
      cls.onclick = () => { cfgPop.classList.remove('show'); colorPop.classList.remove('show'); };
      head.append(cls);
      cfgPop.append(head);

      const s0 = document.createElement('div');
      s0.className = 'pop-sec';
      s0.style.marginTop = '0';
      s0.textContent = 'Domyślne motywy';
      cfgPop.append(s0);

      const presets = document.createElement('div');
      presets.className = 'preset-col';
      const mkPreset = (label, key) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'b';
        b.textContent = label;
        b.onclick = () => {
          cfg.chartStyle = { ...CHART_PRESETS[key] };
          saveCfg();
          applyChartStyle();
          renderCfgPop();
        };
        return b;
      };
      presets.append(
        mkPreset('1. Czarno-białe świece (białe tło, bez siatki)', 'bw'),
        mkPreset('2. Czerwono-zielone świece (białe tło, z siatką)', 'rg'),
        mkPreset('3. Tryb ciemmy', 'dark'),
        mkPreset('3. Bloomberg', 'bb')
      );
      cfgPop.append(presets);

      cfgPop.append(
        mkCheckRow(
          'Synchronizuj styl wykresu z motywem aplikacji',
          cfg.applyChartTheme !== false,
          (v) => {
            cfg.applyChartTheme = v;
            saveCfg();
            if (v && typeof applyTaGlobalTheme === 'function') {
              applyTaGlobalTheme(localStorage.getItem('appTheme') || 'system', true);
            }
            renderCfgPop();
          }
        )
      );


      const s1 = document.createElement('div');
      s1.className = 'pop-sec';
      s1.textContent = 'Tło i siatka';
      cfgPop.append(s1);

      const mkColorBtn = (propKey, title) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'csq';
        b.style.background = st[propKey];
        b.title = title;
        b.onclick = (e) => {
          e.stopPropagation();
          openColorPop(b, st[propKey], (hex) => {
            cfg.chartStyle[propKey] = hex;
            saveCfg();
            applyChartStyle();
            renderCfgPop();
          });
        };
        return b;
      };

      const bgRow = document.createElement('div');
      bgRow.className = 'pop-row';
      bgRow.innerHTML = '<span>Kolor tła wykresu</span>';
      bgRow.append(mkColorBtn('bg', 'Kolor tła wykresu'));
      cfgPop.append(bgRow);

      cfgPop.append(
        mkCheckRow('Vertical grid lines', st.vGrid, (v) => { cfg.chartStyle.vGrid = v; saveCfg(); applyChartStyle(); }),
        mkCheckRow('Horizontal grid lines', st.hGrid, (v) => { cfg.chartStyle.hGrid = v; saveCfg(); applyChartStyle(); }),
        mkCheckRow('Auto-scale ceny przy przesuwaniu', cfg.autoScale !== false, (v) => {
          cfg.autoScale = v;
          saveCfg();
          chart.priceScale('right').applyOptions({ autoScale: v });
        })
      );


      const s2 = document.createElement('div');
      s2.className = 'pop-sec';
      s2.textContent = 'Candles (↑ w górę / ↓ w dół)';
      cfgPop.append(s2);

      [
        ['Body', 'bodyUp', 'bodyDown'],
        ['Borders', 'borderUp', 'borderDown'],
        ['Wick', 'wickUp', 'wickDown'],
      ].forEach(([label, upKey, dnKey]) => {
        const row = document.createElement('div');
        row.className = 'pop-row';
        const nm = document.createElement('span'); nm.textContent = label;
        const pair = document.createElement('div'); pair.className = 'color-pair';
        pair.append(
          mkColorBtn(upKey, `${label} – świeca w górę`),
          mkColorBtn(dnKey, `${label} – świeca w dół`)
        );
        row.append(nm, pair);
        cfgPop.append(row);
      });



    const s5 = document.createElement('div');
      s5.className = 'pop-sec';
      s5.textContent = 'Wydarzenia na osi czasu';
      cfgPop.append(s5);

      const toggleEv = (key, val) => {
        cfg.events[key] = val;
        saveCfg();
        if (val && key !== 'earningsRecentOnly' && state.isYahooSource && state.activeTicker && state.eventsTicker !== state.activeTicker) {
          loadEventsData(state.activeTicker);
        }
        renderSinglePane('main');
        if (key === 'earnings') renderCfgPop();
      };

      cfgPop.append(
        mkCheckRow('Earnings (E)', cfg.events.earnings, (v) => toggleEv('earnings', v)),
        ...(cfg.events.earnings
          ? [(() => {
              const row = mkCheckRow('Tylko ostatnie 4 + planowane', cfg.events.earningsRecentOnly, (v) => toggleEv('earningsRecentOnly', v));
              row.style.paddingLeft = '20px';
              return row;
            })()]
          : []),
        mkCheckRow('Dividends (D)', cfg.events.dividends, (v) => toggleEv('dividends', v)),
        mkCheckRow('Splits (S)', cfg.events.splits, (v) => toggleEv('splits', v))
      );






    const s3 = document.createElement('div');
      s3.className = 'pop-sec';
      s3.textContent = 'Point & Figure (P&F · źródło H/L)';
      cfgPop.append(s3);

      const applyPf = () => {
        saveCfg();
        if (cfg.ctype === 'pf' && state.rawData.length) applyActiveChartData(false);
      };
      cfgPop.append(
        mkSelectRow('Metoda', cfg.pfCfg.boxMode, [
          ['traditional', 'Tradycyjna'],
          ['atr', 'ATR'],
        ], (v) => { cfg.pfCfg.boxMode = v; applyPf(); renderCfgPop(); }),
        ...(cfg.pfCfg.boxMode === 'traditional'
          ? [mkNumRow('Wielkość kratki (1 box)', cfg.pfCfg.boxSize, 0.01, 10000, 0.5, (v) => { cfg.pfCfg.boxSize = v; applyPf(); })]
          : [mkNumRow('Okres ATR', cfg.pfCfg.atrLen, 2, 100, 1, (v) => { cfg.pfCfg.atrLen = v; applyPf(); })]),
        mkSelectRow('Odwrócenie', String(cfg.pfCfg.reversal), [
          ['1', '1 kratka'],
          ['2', '2 kratki'],
        ], (v) => { cfg.pfCfg.reversal = Number(v); applyPf(); })
      );


      const s4 = document.createElement('div');
        s4.className = 'pop-sec';
        s4.textContent = 'Renko (źródło Close)';
        cfgPop.append(s4);

        const applyRenko = () => {
        saveCfg();
        if (cfg.ctype === 'renko' && state.rawData.length) applyActiveChartData(false);
        };
        cfgPop.append(
        mkSelectRow('Metoda', cfg.renkoCfg.boxMode, [
            ['atr', 'ATR'],
            ['traditional', 'Tradycyjna'],
        ], (v) => { cfg.renkoCfg.boxMode = v; applyRenko(); renderCfgPop(); }),
        ...(cfg.renkoCfg.boxMode === 'traditional'
            ? [mkNumRow('Wielkość cegły (box)', cfg.renkoCfg.boxSize, 0.01, 10000, 0.5, (v) => { cfg.renkoCfg.boxSize = v; applyRenko(); })]
            : [mkNumRow('Okres ATR', cfg.renkoCfg.atrLen, 2, 100, 1, (v) => { cfg.renkoCfg.atrLen = v; applyRenko(); })])
        );

    }

    $('#cfgbtn').onclick = (e) => {
      e.stopPropagation();
      ovPop.classList.remove('show');
      toolPop.classList.remove('show');
      subPop.classList.remove('show');
      indCfgPop.classList.remove('show');
      if (cfgPop.classList.contains('show')) {
        cfgPop.classList.remove('show');
        colorPop.classList.remove('show');
        return;
      }
      renderCfgPop();
      const r = e.currentTarget.getBoundingClientRect();
      cfgPop.style.left = Math.min(r.left, window.innerWidth - 335) + 'px';
      cfgPop.style.top = (r.bottom + 6) + 'px';
      cfgPop.classList.add('show');
    };


    /* =========================================================================
       8. LEGENDA, DANE DEMO I ŁADOWANIE SERII
       ========================================================================= */
    const nf = new Intl.NumberFormat('pl-PL', { notation: 'compact', maximumFractionDigits: 2 });
    const fmt = (x) => (x == null ? '' : Math.abs(x) >= 10 ? x.toFixed(2) : x.toFixed(4));
    const hasVol = () => state.data.some((b) => b.volume > 0);

    function renderLegend(b) {
      if (!b) { $('#lg').innerHTML = ''; return; }
      const col = b.close >= b.open ? UP : DN;
      const pc = b.open ? (((b.close - b.open) / b.open) * 100).toFixed(2) : '0.00';
      const meta = state.metaInfo ? ` <span style="opacity:.7">${esc(state.metaInfo)}</span>` : '';
      const pfInfo = cfg.ctype === 'pf' && b.boxSize
        ? ` · P&F boks ${fmt(b.boxSize)} (${b.dir})`
        : cfg.ctype === 'renko' && b.boxSize
          ? ` · Renko cegła ${fmt(b.boxSize)}`
          : '';

      const volTxt = (cfg.ctype !== 'pf' && hasVol()) ? ` &nbsp;Wol. ${nf.format(b.volume || 0)}` : '';

      

      let extTxt = '';
      if (state.extQuote && state.extQuote.price != null) {
        const eq = state.extQuote;
        const epc = eq.pct != null ? ` (${eq.pct >= 0 ? '+' : ''}${Number(eq.pct).toFixed(2)}%)` : '';
        extTxt = ` &nbsp;<span style="color:${EXT_COL};font-weight:600">${esc(eq.label || 'Ext')} ${fmt(eq.price)}${epc}</span>`;
      }

      $('#lg').innerHTML =
        `<b>${esc(state.sym)}</b>${meta}${esc(pfInfo)} &nbsp;O ${fmt(b.open)} H ${fmt(b.high)} L ${fmt(b.low)} `
        + `C <span style="color:${col}">${fmt(b.close)} (${pc}%)</span>${extTxt}${volTxt}`;
    }


    function refreshLegend() {
      if (!state.data.length) return;
      const bar = state.hoverTime !== undefined
        ? (state.data.find((x) => x.time === state.hoverTime) || state.data[state.data.length - 1])
        : state.data[state.data.length - 1];
      renderLegend(bar);
    }

    mainEl.addEventListener('pointerenter', () => setActiveHoverChart(chart));
    mainEl.addEventListener('pointermove', () => { if (activeHoverChart !== chart) setActiveHoverChart(chart); });
    mainEl.addEventListener('pointerleave', () => {
      if (activeHoverChart === chart) setActiveHoverChart(null);
      if (state.hoveredEvent) {
        state.hoveredEvent = null;
        hideEventTooltip();
        renderSinglePane('main');
      }
    });

    chart.subscribeCrosshairMove((p) => syncCrosshair(chart, p));


    function makeDemo() {
      let s = 7;
      const R = () => {
        s = (s + 0x6D2B79F5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const G = () => Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(6.2832 * R());
      const d = [], day = new Date(Date.UTC(2023, 0, 2));
      let p = 100, v = 0.012;
      while (d.length < 700) {
        const w = day.getUTCDay();
        if (w && w < 6) {
          v = Math.max(0.006, 0.92 * v + 0.08 * 0.013 + 0.003 * Math.abs(G()));
          const r = v * G() + 0.0003, o = p, c = o * Math.exp(r);
          d.push({
            time: day.toISOString().slice(0, 10),
            open: o,
            close: c,
            high: Math.max(o, c) * (1 + v * R() * 0.6),
            low: Math.min(o, c) * (1 - v * R() * 0.6),
            volume: Math.round(1e6 * Math.exp(0.4 * G()) * (1 + 25 * Math.abs(r))),
          });
          p = c;
        }
        day.setUTCDate(day.getUTCDate() + 1);
      }
      return d;
    }

    function loadTickerDrawings(ticker) {
      const key = 'tv:d:' + (ticker || 'DEMO');
      const existing = LS.get(key, null);
      if (Array.isArray(existing)) return existing.map(normDrawing);
      const merged = [];
      if (ticker) {
        ['1d', '1wk', '1mo'].forEach((ivKey) => {
          const old = LS.get(`tv:d:${ticker} · ${ivKey}`, null);
          if (Array.isArray(old)) merged.push(...old.map(normDrawing));
        });
        if (merged.length) LS.set(key, merged);
      }
      return merged;
    }

    function setBusy(busy) {
      state.isLoading = busy;
      ivBtn.disabled = busy;
    }



function setStatus(msg) {
  const visCount = state.dr.filter((d) => isDrawingVisible(d)).length;
  const drLabel = visCount === state.dr.length ? `${state.dr.length}` : `${visCount}/${state.dr.length}`;
  const unitLbl = cfg.ctype === 'pf' ? 'kolumn P&F' : cfg.ctype === 'renko' ? 'cegieł Renko' : 'świec';
  $('#st').textContent = msg || (
    `${state.sym} · ${state.data.length} ${unitLbl} · rysunków: ${drLabel}`
    + (state.sym === 'DEMO' ? ' · dane demo' : '')
  );
}


    function applyActiveChartData(keepRange = false) {
      const prevRange = keepRange ? chart.timeScale().getVisibleLogicalRange() : null;
      if (cfg.ctype === 'pf') {
        state.pfCols = computePointAndFigure(state.rawData);
        state.data = state.pfCols.length >= 2 ? state.pfCols : state.rawData;
      } else if (cfg.ctype === 'renko') {
        state.renkoBricks = computeRenko(state.rawData);
        state.data = state.renkoBricks.length >= 2 ? state.renkoBricks : state.rawData;
      } else {
        state.data = state.rawData;
      }
      state.dataMs = state.data.map((b) => parseDayMs(b.time));

      const d = state.data;
      const targetRange = prevRange || { from: Math.max(0, d.length - 120), to: d.length + 10 };

      const lineData = d.map((b) => ({ time: b.time, value: b.close }));
      candle.setData(d);
      barS.setData(d);
      lineS.setData(lineData);
      areaS.setData(lineData);
      hlcS.setData(d);
      renkoS.setData(d);
      pfS.setData(d);


      mainSyncS.setData(lineData);


      if (d.length) updateLastPriceLine(d[d.length - 1].close);

      const ts = { timeVisible: typeof d[0].time === 'number' && cfg.ctype !== 'renko' };
      chart.timeScale().applyOptions(ts);

      if (!keepRange) {
        chart.priceScale('right').applyOptions({ autoScale: true });
        if (!cfg.autoScale) {
          requestAnimationFrame(() => {
            chart.priceScale('right').applyOptions({ autoScale: false });
          });
        }
      }


      rebuildOverlays(targetRange);
      rebuildSubPanels(targetRange);
      updateSubButtons();

      refreshLegend();
      setStatus();
    }


    function loadSeries(name, d, keepRange = false, meta = '', yahooSource = false) {
      state.sym = name;
      state.metaInfo = meta;
      state.rawData = d;
      state.dr = loadTickerDrawings(state.activeTicker || 'DEMO');
      state.redoStack = [];
      state.pend = null;
      state.selIdx = -1;
      state.dragState = null;
      state.isYahooSource = yahooSource;
      state.basePeriodVol = d.length ? d[d.length - 1].volume : 0;
      state.baseDayVol = null;
      updateExtPriceLine(null);

      renderPropBar();

      if (state.activeTicker !== state.valuationTicker) {
        state.valuationData = null;
        state.valuationTicker = '';
        state.valuationError = '';
        }
      if (state.activeTicker !== state.eventsTicker) {
        state.eventsData = null;
        state.eventsTicker = '';
        state.eventHits = [];
        state.hoveredEvent = null;
        hideEventTooltip();
      }



      applyActiveChartData(keepRange);
      syncHistoryBtns();
      if (cfg.subs.fund && yahooSource && state.activeTicker && state.valuationTicker !== state.activeTicker) {
        loadValuationData(state.activeTicker);
        }
      const wantsEvents = cfg.events.earnings || cfg.events.dividends || cfg.events.splits;
        if (wantsEvents && yahooSource && state.activeTicker && state.eventsTicker !== state.activeTicker) {
            loadEventsData(state.activeTicker);
      }


    }

    /* =========================================================================
       9. WATCHLIST I PALETA KOLORÓW
       ========================================================================= */


    $('#wlb').title = 'Pokaż/ukryj listę obserwowanych';
    $('#wlb').onclick = () => {
      window.parent.postMessage({ type: 'TA_TOGGLE_SIDEBAR' }, '*');
    };




    function buildSwatches(container, currentColor, onSelect) {
      container.innerHTML = '';
      PALETTE.forEach((hex) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch' + (hex.toLowerCase() === String(currentColor || '').toLowerCase() ? ' active' : '');
        btn.style.background = hex;
        btn.title = hex;
        btn.onclick = (e) => {
          e.stopPropagation();
          onSelect(hex);
        };
        container.append(btn);
      });
    }

    function openColorPop(anchorEl, currentColor, onSelect) {
      buildSwatches(colorPop, currentColor, (hex) => {
        onSelect(hex);
        colorPop.classList.remove('show');
      });
      const r = anchorEl.getBoundingClientRect();
      const left = Math.min(r.right + 6, window.innerWidth - 130);
      const top = Math.min(r.top, window.innerHeight - 130);
      colorPop.style.left = Math.max(6, left) + 'px';
      colorPop.style.top = Math.max(6, top) + 'px';
      colorPop.classList.add('show');
    }

    window.addEventListener('pointerdown', (e) => {
      if (colorPop.classList.contains('show') && !e.target.closest('#color-pop') && !e.target.closest('#clr-btn') && !e.target.closest('.csq')) {
        colorPop.classList.remove('show');
      }
      if (ovPop.classList.contains('show') && !e.target.closest('#ov-pop') && !e.target.closest('#ovbtn') && !e.target.closest('#ind-cfg-pop') && !e.target.closest('#color-pop')) {
        ovPop.classList.remove('show');
      }
      if (indCfgPop.classList.contains('show') && !e.target.closest('#ind-cfg-pop') && !e.target.closest('#color-pop') && !e.target.closest('.ov-chip button') && !e.target.closest('.sub-lbl-btn')) {
        indCfgPop.classList.remove('show');
      }
      if (cfgPop.classList.contains('show') && !e.target.closest('#cfg-pop') && !e.target.closest('#cfgbtn') && !e.target.closest('#color-pop')) {
        cfgPop.classList.remove('show');
      }
      if (toolPop.classList.contains('show') && !e.target.closest('#tool-pop') && !e.target.closest('#tools .b.grp')) {
        toolPop.classList.remove('show');
      }
      if (subPop.classList.contains('show') && !e.target.closest('#sub-pop') && !e.target.closest('.sub-lbl-btn')) {
        subPop.classList.remove('show');
      }
      if (ctypePop.classList.contains('show') && !e.target.closest('#ctype-pop') && !e.target.closest('#ctype-btn')) {
      ctypePop.classList.remove('show');
      }
      if (ivPop.classList.contains('show') && !e.target.closest('#iv-pop') && !e.target.closest('#iv-btn')) {
        ivPop.classList.remove('show');
      }


    });

    /* =========================================================================
       10. WIELOPANELOWY SILNIK RYSOWANIA, P&F, ICHIMOKU, VPVR ORAZ PASY RSI/STOCH
       ========================================================================= */
    const ov = $('#ov');
    const ctx = ov.getContext('2d');
    let clrBtn = null;

    const resizeMainCanvas = () => {
      const dp = devicePixelRatio || 1;
      ov.width = mainEl.clientWidth * dp;
      ov.height = mainEl.clientHeight * dp;
      if (typeof renderSinglePane === 'function') renderSinglePane('main');
    };
    new ResizeObserver(resizeMainCanvas).observe(mainEl);
    resizeMainCanvas();

    function getPaneContext(paneKey) {
      if (paneKey === 'main') {
        return {
          key: 'main',
          scope: 'main',
          el: mainEl,
          canvas: ov,
          ctx,
          chart,
          series: mainS(),
        };
      }
      const sp = subPanes[paneKey];
      if (!sp) return null;
      return {
        key: paneKey,
        scope: paneKey === 'tech' ? `tech:${cfg.techInd}` : `fund:${cfg.fundInd}`,
        el: sp.el,
        canvas: sp.canvas,
        ctx: sp.ctx,
        chart: sp.chart,
        series: sp.series[0] || sp.sb,
      };
    }

    function getAllActivePanes() {
      const list = [getPaneContext('main')];
      if (subPanes.tech) list.push(getPaneContext('tech'));
      if (subPanes.fund) list.push(getPaneContext('fund'));
      return list.filter(Boolean);
    }

    function syncPanePointerEvents() {
      const pe = state.tool === 'cursor' ? 'none' : 'auto';
      const cur = state.tool === 'cursor' ? '' : 'crosshair';
      getAllActivePanes().forEach((p) => {
        p.canvas.style.pointerEvents = pe;
        p.el.style.cursor = cur;
      });
    }

    const panePriceW = (p) => { try { return p.chart.priceScale('right').width(); } catch (_) { return MIN_PRICE_SCALE_W; } };
    const paneTimeH = (p) => { try { return p.chart.timeScale().height(); } catch (_) { return 0; } };

    function findFloorBarIdx(targetMs) {
      const arr = state.dataMs;
      let lo = 0, hi = arr.length - 1, ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (arr[mid] <= targetMs) { ans = mid; lo = mid + 1; }
        else hi = mid - 1;
      }
      return ans;
    }



    function addBusinessDays(ms, delta) {
      const d = new Date(ms);
      let rem = Math.round(delta);
      if (rem === 0) return d.toISOString().slice(0, 10);
      const startWd = d.getUTCDay();
      if (startWd === 6) d.setUTCDate(d.getUTCDate() + (rem > 0 ? 2 : -1));
      else if (startWd === 0) d.setUTCDate(d.getUTCDate() + (rem > 0 ? 1 : -2));

      const fullWeeks = Math.trunc(rem / 5);
      if (fullWeeks !== 0) {
        d.setUTCDate(d.getUTCDate() + fullWeeks * 7);
        rem -= fullWeeks * 5;
      }
      const step = rem > 0 ? 1 : -1;
      while (rem !== 0) {
        d.setUTCDate(d.getUTCDate() + step);
        const wd = d.getUTCDay();
        if (wd !== 0 && wd !== 6) rem -= step;
      }
      return d.toISOString().slice(0, 10);
    }

    function diffBusinessDays(fromMs, toMs) {
      const dayMs = 86400000;
      const d1 = Math.floor(fromMs / dayMs);
      const d2 = Math.floor(toMs / dayMs);
      if (d1 === d2) return 0;
      const sign = d2 > d1 ? 1 : -1;
      const start = Math.min(d1, d2);
      const end = Math.max(d1, d2);
      const totalDays = end - start;
      let bdays = Math.floor(totalDays / 7) * 5;
      const rem = totalDays % 7;
      let wd = new Date(start * dayMs).getUTCDay();
      for (let i = 0; i < rem; i++) {
        wd = (wd + 1) % 7;
        if (wd !== 0 && wd !== 6) bdays++;
      }
      return bdays * sign;
    }

    function logicalToTime(idx) {
      const n = state.data.length;
      if (!n) return '';
      const rIdx = Math.round(idx);
      if (rIdx >= 0 && rIdx < n) return state.data[rIdx].time;

      if (typeof state.data[0].time === 'number') {
        const stepSec = n >= 2
          ? Math.max(1, Math.round((state.data[n - 1].time - state.data[0].time) / (n - 1)))
          : 86400;
        return rIdx >= n
          ? state.data[n - 1].time + (rIdx - (n - 1)) * stepSec
          : state.data[0].time + rIdx * stepSec;
      }

      const baseIdx = rIdx >= n ? n - 1 : 0;
      const delta = rIdx - baseIdx;
      const baseMs = state.dataMs[baseIdx];

      if (state.activeInterval === '1wk') {
        const d = new Date(baseMs);
        d.setUTCDate(d.getUTCDate() + delta * 7);
        return d.toISOString().slice(0, 10);
      }
      if (state.activeInterval === '1mo') {
        const d = new Date(baseMs);
        d.setUTCMonth(d.getUTCMonth() + delta);
        return d.toISOString().slice(0, 10);
      }
      return addBusinessDays(baseMs, delta);
    }

    function timeToLogical(timeVal) {
      const n = state.dataMs.length;
      if (!n) return 0;

      if (typeof state.data[0].time === 'number') {
        const tNum = typeof timeVal === 'number' ? timeVal : Math.floor(parseDayMs(timeVal) / 1000);
        const stepSec = n >= 2
          ? Math.max(1, (state.data[n - 1].time - state.data[0].time) / (n - 1))
          : 86400;
        if (tNum < state.data[0].time) return (tNum - state.data[0].time) / stepSec;
        if (tNum > state.data[n - 1].time) return (n - 1) + (tNum - state.data[n - 1].time) / stepSec;
      }

      const targetMs = parseDayMs(timeVal);
      if (targetMs < state.dataMs[0]) {
        if (state.activeInterval === '1wk') return (targetMs - state.dataMs[0]) / (7 * 86400000);
        if (state.activeInterval === '1mo') {
          const d0 = new Date(state.dataMs[0]), dt = new Date(targetMs);
          return (dt.getUTCFullYear() - d0.getUTCFullYear()) * 12 + (dt.getUTCMonth() - d0.getUTCMonth());
        }
        return diffBusinessDays(state.dataMs[0], targetMs);
      }

      if (targetMs > state.dataMs[n - 1]) {
        if (state.activeInterval === '1wk') return (n - 1) + (targetMs - state.dataMs[n - 1]) / (7 * 86400000);
        if (state.activeInterval === '1mo') {
          const dL = new Date(state.dataMs[n - 1]), dt = new Date(targetMs);
          return (n - 1) + (dt.getUTCFullYear() - dL.getUTCFullYear()) * 12 + (dt.getUTCMonth() - dL.getUTCMonth());
        }
        return (n - 1) + diffBusinessDays(state.dataMs[n - 1], targetMs);
      }

      const lo = findFloorBarIdx(targetMs);
      if (lo < 0) return 0;
      if (lo >= n - 1) return n - 1;
      if (state.dataMs[lo] === targetMs) return lo;
      return lo + (targetMs - state.dataMs[lo]) / Math.max(1, state.dataMs[lo + 1] - state.dataMs[lo]);
    }

    function findNearestBarIdx(timeVal) {
      return Math.round(timeToLogical(timeVal));
    }

function timeToXOnPane(pCtx, t) {
      const ts = pCtx.chart.timeScale();
      const direct = ts.timeToCoordinate(t);
      if (direct != null) return direct;
      const n = state.dataMs.length;
      if (!n) return null;

      const logical = timeToLogical(t);
      const coord = logicalFloatToX(ts, logical);
      if (coord != null) return coord;

      if (n >= 2) {
        const xA = ts.logicalToCoordinate(n - 2);
        const xB = ts.logicalToCoordinate(n - 1);
        if (xA != null && xB != null) {
          return xB + (logical - (n - 1)) * (xB - xA);
        }
      }
      return null;
    }


    const toXY = (pane, pt) => {
      const x = timeToXOnPane(pane, pt.t);
      const y = pane.series.priceToCoordinate(pt.p);
      return x == null || y == null ? null : { x, y };
    };

    function normDrawing(d) {
        if (!d.pane) d.pane = 'main';
        if (!d.pts) d.pts = (d.k === 'h' || d.k === 'v') ? [d.a] : [d.a, d.b || d.a];
        if (d.k === 'au' || d.k === 'ad') d.lw = 2;
        else if (d.lw == null) d.lw = 1.5;
      if (!d.ls) d.ls = 'solid';
      if (!d.vis || typeof d.vis !== 'object') d.vis = DEF_VIS();
      if (d.k === 'f' && !Array.isArray(d.levels)) d.levels = [...DEF_FIB_RET];
      if (d.k === 'fe' && !Array.isArray(d.levels)) d.levels = [...DEF_FIB_EXT];
      if (d.k === 'f' || d.k === 'fe') {
        if (d.extL === undefined) d.extL = false;
        if (d.extR === undefined) d.extR = false;
      }
      if (d.k === 'txt') {
        if (!d.text) d.text = 'Tekst';
        if (!d.fs) d.fs = 13;
      }
      if (d.k === 'plbl' && !d.fs) d.fs = 12;
            if (d.k === 'pchan') {
        if (d.extL === undefined) d.extL = false;
        if (d.extR === undefined) d.extR = false;
      }
      if (d.k === 'ftz' && !Array.isArray(d.levels)) d.levels = [...DEF_FIB_TZ];
      if (d.k === 'ffan' && !Array.isArray(d.levels)) d.levels = [...DEF_FIB_FAN];
      if (d.k === 'gbox' && !Array.isArray(d.levels)) d.levels = [...DEF_GANN_BOX];
      if (d.k === 'gsq') {
        if (!Array.isArray(d.levels)) d.levels = [...DEF_GANN_SQ];
        if (d.arcs === undefined) d.arcs = true;
        if (d.fans === undefined) d.fans = true;
      }
      if (d.k === 'pfork') {
        if (!Array.isArray(d.levels)) d.levels = [...DEF_PITCHFORK];
        if (!d.pfMode) d.pfMode = 'andrews';
      }


      return d;
    }

    function distToSegment(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
      if (!l2) return Math.hypot(px - x1, py - y1);
      const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    /* Pasy tła dla RSI (fiolet 30-70 + czerwony/zielony tylko pod/nad krzywą) i Stochastic (niebieski 20-80) */
    function drawSubPaneBands(pane, R, B) {
      const sp = subPanes.tech;
      if (!sp || !sp.series.length) return;
      const c2d = pane.ctx;
      const ser = sp.series[0];

      if (cfg.techInd === 'rsi') {
        const tc = cfg.techCfg.rsi;
        const yOB = ser.priceToCoordinate(tc.ob);
        const yOS = ser.priceToCoordinate(tc.os);
        if (yOB == null || yOS == null) return;

        // Jasnofioletowe tło w pasie 30–70
        c2d.save();
        c2d.fillStyle = 'rgba(126, 87, 194, 0.13)';
        c2d.fillRect(0, Math.min(yOB, yOS), R, Math.abs(yOS - yOB));
        c2d.restore();

        const arr = sp.rsiData || [];
        const rng = pane.chart.timeScale().getVisibleLogicalRange();
        if (!rng || arr.length < 2) return;

        const offset = state.data.length - arr.length;
        const iFrom = Math.max(0, Math.floor(rng.from) - offset - 3);
        const iTo = Math.min(arr.length - 1, Math.ceil(rng.to) - offset + 3);
        const ts = pane.chart.timeScale();
        const pts = [];

        for (let i = iFrom; i <= iTo; i++) {
          const x = ts.logicalToCoordinate(i + offset);
          const y = ser.priceToCoordinate(arr[i].value);
          if (x != null && y != null) pts.push({ x, y });
        }
        if (pts.length < 2) return;

        const fillBetween = (clipY, clipH, baseY, color) => {
          if (clipH <= 0) return;
          c2d.save();
          c2d.beginPath();
          c2d.rect(0, clipY, R, clipH);
          c2d.clip();
          c2d.beginPath();
          c2d.moveTo(pts[0].x, baseY);
          pts.forEach((pt) => c2d.lineTo(pt.x, pt.y));
          c2d.lineTo(pts[pts.length - 1].x, baseY);
          c2d.closePath();
          c2d.fillStyle = color;
          c2d.fill();
          c2d.restore();
        };

        // Czerwony tylko między krzywą RSI a linią 70 (powyżej 70)
        fillBetween(0, yOB, yOB, 'rgba(239, 83, 80, 0.34)');
        // Zielony tylko między krzywą RSI a linią 30 (poniżej 30)
        fillBetween(yOS, Math.max(0, B - yOS), yOS, 'rgba(38, 166, 154, 0.34)');
      } else if (cfg.techInd === 'stoch') {
        const y80 = ser.priceToCoordinate(80);
        const y20 = ser.priceToCoordinate(20);
        if (y80 == null || y20 == null) return;
        c2d.save();
        c2d.fillStyle = 'rgba(41, 98, 255, 0.12)';
        c2d.fillRect(0, Math.min(y80, y20), R, Math.abs(y20 - y80));
        c2d.restore();
      }
    }

function drawHlcArea(c2d) {
  if (cfg.ctype !== 'hlc' || state.data.length < 2) return;
  const ts = chart.timeScale();
  const rng = ts.getVisibleLogicalRange();
  if (!rng) return;

  const from = Math.max(0, Math.floor(rng.from) - 1);
  const to = Math.min(state.data.length - 1, Math.ceil(rng.to) + 1);
  const pts = [];

  for (let i = from; i <= to; i++) {
    const b = state.data[i];
    const x = ts.logicalToCoordinate(i);
    const yh = hlcS.priceToCoordinate(b.high);
    const yc = hlcS.priceToCoordinate(b.close);
    const yl = hlcS.priceToCoordinate(b.low);
    if (x != null && yh != null && yc != null && yl != null) {
      pts.push({ x, yh, yc, yl });
    }
  }
  if (pts.length < 2) return;

  c2d.save();
  c2d.lineJoin = 'round';

  // Górny obszar: High <-> Close (zielony)
  c2d.beginPath();
  c2d.moveTo(pts[0].x, pts[0].yh);
  for (let i = 1; i < pts.length; i++) c2d.lineTo(pts[i].x, pts[i].yh);
  for (let i = pts.length - 1; i >= 0; i--) c2d.lineTo(pts[i].x, pts[i].yc);
  c2d.closePath();
  c2d.fillStyle = 'rgba(38, 166, 154, 0.22)';
  c2d.fill();

  // Dolny obszar: Close <-> Low (czerwony)
  c2d.beginPath();
  c2d.moveTo(pts[0].x, pts[0].yc);
  for (let i = 1; i < pts.length; i++) c2d.lineTo(pts[i].x, pts[i].yc);
  for (let i = pts.length - 1; i >= 0; i--) c2d.lineTo(pts[i].x, pts[i].yl);
  c2d.closePath();
  c2d.fillStyle = 'rgba(239, 83, 80, 0.22)';
  c2d.fill();

  // Linie High, Low i Close
  const strokeCurve = (key, color, width) => {
    c2d.beginPath();
    c2d.moveTo(pts[0].x, pts[0][key]);
    for (let i = 1; i < pts.length; i++) c2d.lineTo(pts[i].x, pts[i][key]);
    c2d.strokeStyle = color;
    c2d.lineWidth = width;
    c2d.stroke();
  };

  strokeCurve('yh', UP, 1.5);
  strokeCurve('yl', DN, 1.5);
  strokeCurve('yc', '#787b86', 1.4);

  c2d.restore();
}



    function drawPointAndFigure(c2d, R, B) {
      if (cfg.ctype !== 'pf' || !state.pfCols.length) return;
      const ts = chart.timeScale();
      const rng = ts.getVisibleLogicalRange();
      if (!rng) return;

      // 1. Poziome linie kratki w tle dokładnie co 1 box
      const bs0 = state.pfCols[0].boxSize;
      const pTop = pfS.coordinateToPrice(0);
      const pBot = pfS.coordinateToPrice(B);
      if (pTop != null && pBot != null && bs0 > 0) {
        const minK = Math.floor(Math.min(pTop, pBot) / bs0);
        const maxK = Math.ceil(Math.max(pTop, pBot) / bs0);
        if (maxK - minK > 0 && maxK - minK <= 350) {
          const light = isLightColor(cfg.chartStyle.bg);
          c2d.save();
          c2d.strokeStyle = light ? 'rgba(0, 0, 0, 0.09)' : 'rgba(255, 255, 255, 0.09)';
          c2d.lineWidth = 1;
          for (let k = minK; k <= maxK; k++) {
            const y = pfS.priceToCoordinate(k * bs0);
            if (y == null || y < 0 || y > B) continue;
            const yy = Math.round(y) + 0.5;
            c2d.beginPath();
            c2d.moveTo(0, yy);
            c2d.lineTo(R, yy);
            c2d.stroke();
          }
          c2d.restore();
        }
      }

      // 2. Kolumny X i O dopasowane dokładnie wewnątrz kratek [b * bs, (b + 1) * bs]
      const from = Math.max(0, Math.floor(rng.from) - 1);
      const to = Math.min(state.pfCols.length - 1, Math.ceil(rng.to) + 1);
      const x0 = ts.logicalToCoordinate(0), x1 = ts.logicalToCoordinate(1);
      const colStep = x0 != null && x1 != null ? Math.abs(x1 - x0) : 14;
      const upCol = cfg.chartStyle.bodyUp === '#ffffff' ? cfg.chartStyle.borderUp : cfg.chartStyle.bodyUp;
      const dnCol = cfg.chartStyle.bodyDown === '#ffffff' ? cfg.chartStyle.borderDown : cfg.chartStyle.bodyDown;

      c2d.save();
      c2d.lineWidth = 1.8;

      for (let i = from; i <= to; i++) {
        const col = state.pfCols[i];
        const cx = ts.logicalToCoordinate(i);
        if (cx == null || cx < -20 || cx > R + 20) continue;
        const bs = col.boxSize;
        const nBoxes = col.hiBox - col.loBox + 1;
        const yBot = pfS.priceToCoordinate(col.low);
        const yTop = pfS.priceToCoordinate(col.high);
        if (yBot == null || yTop == null) continue;
        const boxH = Math.abs(yBot - yTop) / Math.max(1, nBoxes);
        const r = Math.max(2, Math.min(colStep * 0.38, boxH * 0.42, 12));

        c2d.strokeStyle = col.dir === 'X' ? upCol : dnCol;
        for (let b = col.loBox; b <= col.hiBox; b++) {
          const pMid = (b + 0.5) * bs;
          const cy = pfS.priceToCoordinate(pMid);
          if (cy == null || cy < -20 || cy > B + 20) continue;
          if (col.dir === 'X') {
            c2d.beginPath();
            c2d.moveTo(cx - r, cy - r); c2d.lineTo(cx + r, cy + r);
            c2d.moveTo(cx + r, cy - r); c2d.lineTo(cx - r, cy + r);
            c2d.stroke();
          } else {
            c2d.beginPath();
            c2d.arc(cx, cy, r, 0, Math.PI * 2);
            c2d.stroke();
          }
        }
      }
      c2d.restore();
    }



    function drawIchimokuClouds(c2d) {
      if (!state.ichiClouds.length) return;
      const ts = chart.timeScale();
      const ser = mainS();

      state.ichiClouds.forEach(({ cloud }) => {
        if (cloud.length < 2) return;
        c2d.save();
        for (let i = 0; i < cloud.length - 1; i++) {
          const p1 = cloud[i], p2 = cloud[i + 1];
          const x1 = ts.logicalToCoordinate(p1.idx);
          const x2 = ts.logicalToCoordinate(p2.idx);
          const ya1 = ser.priceToCoordinate(p1.a), yb1 = ser.priceToCoordinate(p1.b);
          const ya2 = ser.priceToCoordinate(p2.a), yb2 = ser.priceToCoordinate(p2.b);
          if ([x1, x2, ya1, yb1, ya2, yb2].some((v) => v == null)) continue;

          const bullish = (p1.a + p2.a) >= (p1.b + p2.b);
          c2d.fillStyle = bullish ? 'rgba(38, 166, 154, 0.16)' : 'rgba(239, 83, 80, 0.16)';
          c2d.beginPath();
          c2d.moveTo(x1, ya1);
          c2d.lineTo(x2, ya2);
          c2d.lineTo(x2, yb2);
          c2d.lineTo(x1, yb1);
          c2d.closePath();
          c2d.fill();
        }

        const drawSpan = (key, color) => {
          c2d.strokeStyle = color;
          c2d.lineWidth = 1;
          c2d.beginPath();
          let started = false;
          cloud.forEach((pt) => {
            const x = ts.logicalToCoordinate(pt.idx);
            const y = ser.priceToCoordinate(pt[key]);
            if (x == null || y == null) { started = false; return; }
            if (!started) { c2d.moveTo(x, y); started = true; }
            else c2d.lineTo(x, y);
          });
          c2d.stroke();
        };
        drawSpan('a', 'rgba(38, 166, 154, 0.85)');
        drawSpan('b', 'rgba(239, 83, 80, 0.85)');
        c2d.restore();
      });
    }

    function drawVolumeProfiles(c2d, R) {
      const vpvrs = cfg.overlays.filter((x) => x.type === 'vpvr' && isOverlayVisible(x));
      if (!vpvrs.length || !state.data.length) return;
      const rng = chart.timeScale().getVisibleLogicalRange();
      if (!rng) return;

      const from = Math.max(0, Math.floor(rng.from));
      const to = Math.min(state.data.length - 1, Math.ceil(rng.to));
      if (to <= from) return;

      let minP = Infinity, maxP = -Infinity;
      for (let i = from; i <= to; i++) {
        if (state.data[i].low < minP) minP = state.data[i].low;
        if (state.data[i].high > maxP) maxP = state.data[i].high;
      }
      if (!isFinite(minP) || !isFinite(maxP) || maxP <= minP) return;

      const ser = mainS();

      vpvrs.forEach((ovItem) => {
        const p = ovItem.params || {};
        const rows = Math.max(8, Math.min(80, Math.round(p.rows || 24)));
        const maxW = R * ((p.widthPct || 24) / 100);
        const step = (maxP - minP) / rows;
        const bins = Array.from({ length: rows }, () => ({ up: 0, dn: 0, tot: 0 }));

        for (let i = from; i <= to; i++) {
          const bar = state.data[i];
          const v = bar.volume || 0;
          if (v <= 0) continue;
          const b0 = Math.max(0, Math.min(rows - 1, Math.floor((bar.low - minP) / step)));
          const b1 = Math.max(0, Math.min(rows - 1, Math.floor((bar.high - minP) / step)));
          const share = v / (b1 - b0 + 1);
          const isUp = bar.close >= bar.open;
          for (let b = b0; b <= b1; b++) {
            if (isUp) bins[b].up += share;
            else bins[b].dn += share;
            bins[b].tot += share;
          }
        }

        let maxVol = 0, pocIdx = 0;
        bins.forEach((b, idx) => {
          if (b.tot > maxVol) { maxVol = b.tot; pocIdx = idx; }
        });
        if (!maxVol) return;

        c2d.save();
        const isLeft = p.side === 'left';
        bins.forEach((b, idx) => {
          if (!b.tot) return;
          const pLo = minP + idx * step;
          const pHi = pLo + step;
          const y1 = ser.priceToCoordinate(pHi);
          const y2 = ser.priceToCoordinate(pLo);
          if (y1 == null || y2 == null) return;
          const h = Math.max(1, Math.abs(y2 - y1) - 1);
          const yTop = Math.min(y1, y2);
          const totalW = (b.tot / maxVol) * maxW;
          const upW = totalW * (b.up / b.tot);
          const dnW = totalW - upW;

          if (isLeft) {
            c2d.fillStyle = 'rgba(38, 166, 154, 0.28)';
            c2d.fillRect(0, yTop, upW, h);
            c2d.fillStyle = 'rgba(239, 83, 80, 0.28)';
            c2d.fillRect(upW, yTop, dnW, h);
          } else {
            c2d.fillStyle = 'rgba(38, 166, 154, 0.28)';
            c2d.fillRect(R - upW, yTop, upW, h);
            c2d.fillStyle = 'rgba(239, 83, 80, 0.28)';
            c2d.fillRect(R - totalW, yTop, dnW, h);
          }
        });

        if (p.showPoc !== false) {
          const pocPrice = minP + (pocIdx + 0.5) * step;
          const py = ser.priceToCoordinate(pocPrice);
          if (py != null) {
            c2d.strokeStyle = p.pocColor || '#f5a623';
            c2d.lineWidth = 1.4;
            c2d.setLineDash([5, 4]);
            c2d.beginPath();
            c2d.moveTo(0, py);
            c2d.lineTo(R, py);
            c2d.stroke();
          }
        }
        c2d.restore();
      });
    }

function drawCleanArrow(c2d, x1, y1, x2, y2, lw, isSelected) {
  const len = Math.hypot(x2 - x1, y2 - y1) * 0.7; // krótsza linia z poprzedniego kroku
  if (len < 2) return;
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const scale = Math.max(0.85, (lw || 1.5) / 1.5);
  const sw = (isSelected ? 2.1 : 1.6) * scale;

  // --- POWIĘKSZONY GROT ---
  const hl = Math.min(20 * scale, len * 0.65);     // było 13 (długość grotu)
  const hw = (isSelected ? 10.0 : 9.0) * scale;    // było 6.8 i 6.0 (szerokość grotu)
  const notch = 1 * scale;                       // było 2.2 (głębokość wcięcia z tyłu)

  c2d.save();
  c2d.translate(x1, y1);
  c2d.rotate(ang);
  c2d.beginPath();
  c2d.moveTo(0, -sw);
  c2d.lineTo(len - hl + notch, -sw);
  c2d.lineTo(len - hl, -hw);
  c2d.lineTo(len, 0);
  c2d.lineTo(len - hl, hw);
  c2d.lineTo(len - hl + notch, sw);
  c2d.lineTo(0, sw);
  c2d.closePath();
  c2d.fill();
  c2d.restore();
}


    function drawNode(c2d, q, color, isSelected, label, labelBelow = false) {
      c2d.save();
      c2d.setLineDash([]);
      c2d.beginPath();
      c2d.arc(q.x, q.y, isSelected ? 5.5 : 3, 0, Math.PI * 2);
      c2d.fillStyle = isSelected ? '#ffffff' : color;
      c2d.fill();
      if (isSelected) {
        c2d.lineWidth = 2;
        c2d.strokeStyle = color;
        c2d.stroke();
      }
      if (label) {
        c2d.fillStyle = color;
        c2d.font = 'bold 12px system-ui, sans-serif';
        c2d.textAlign = 'center';
        c2d.fillText(label, q.x, labelBelow ? q.y + 18 : q.y - 10);
      }
      c2d.restore();
    }

    function rayEnd(x1, y1, x2, y2, R, B) {
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 1e-4) return { x: x2, y: y2 };
      const k = (Math.hypot(R, B) * 2.5) / len;
      return { x: x1 + dx * k, y: y1 + dy * k };
    }


    function drawShape(pane, d, R, B, isSelected) {
      normDrawing(d);
      const c2d = pane.ctx;
      const pts = d.pts.map((pt) => toXY(pane, pt));
      if (pts.some((p) => !p)) return;
      const a = pts[0], b = pts[1] || a, c = pts[2] || b;
      const dash = LINE_DASH[d.ls] || [];

      c2d.save();
      c2d.strokeStyle = c2d.fillStyle = d.c;
      c2d.lineWidth = (d.lw || 1.5) + (isSelected ? 0.7 : 0);
      c2d.setLineDash(dash);
      c2d.font = '11px system-ui, sans-serif';

      if (d.k === 'h') {
        c2d.beginPath(); c2d.moveTo(0, a.y); c2d.lineTo(R, a.y); c2d.stroke();
        c2d.setLineDash([]);
        c2d.textAlign = 'right';
        c2d.fillText(fmt(d.pts[0].p), R - 4, a.y - 4);
        if (isSelected) drawNode(c2d, a, d.c, true);
        c2d.restore();
        return;
      }

      if (d.k === 'v') {
        c2d.beginPath(); c2d.moveTo(a.x, 0); c2d.lineTo(a.x, B); c2d.stroke();
        c2d.setLineDash([]);
        c2d.textAlign = 'left';
        const lbl = typeof d.pts[0].t === 'number'
          ? new Date(d.pts[0].t * 1000).toISOString().slice(0, 10)
          : String(d.pts[0].t);
        c2d.fillText(lbl, a.x + 4, B - 6);
        if (isSelected) drawNode(c2d, a, d.c, true);
        c2d.restore();
        return;
      }


      if (d.k === 'txt') {
        c2d.setLineDash([]);
        const fs = d.fs || 13;
        c2d.font = `600 ${fs}px system-ui, sans-serif`;
        const lines = String(d.text || 'Tekst').split('\n');
        const lh = fs * 1.25;
        const maxW = Math.max(...lines.map((l) => c2d.measureText(l).width), 24);
        if (isSelected) {
          c2d.save();
          c2d.strokeStyle = d.c;
          c2d.lineWidth = 1;
          c2d.setLineDash([3, 3]);
          c2d.strokeRect(a.x - 4, a.y - fs - 2, maxW + 8, lines.length * lh + 6);
          c2d.restore();
        }
        c2d.textAlign = 'left';
        lines.forEach((lnTxt, idx) => c2d.fillText(lnTxt, a.x, a.y + idx * lh));
        if (isSelected) drawNode(c2d, a, d.c, true);
        c2d.restore();
        return;
      }

      if (d.k === 'plbl') {
        c2d.setLineDash([]);
        const fs = d.fs || 12;
        c2d.font = `600 ${fs}px system-ui, sans-serif`;
        const txt = fmt(d.pts[0].p);
        const padX = 7, h = fs + 8;
        const w = c2d.measureText(txt).width + padX * 2;
        const tip = 8;
        const flipLeft = a.x + tip + w > R - 4;
        const dir = flipLeft ? -1 : 1;
        const bx = a.x + dir * tip;
        const by = a.y - h / 2;

        c2d.beginPath();
        c2d.moveTo(a.x, a.y);
        c2d.lineTo(bx, by);
        c2d.lineTo(bx + dir * w, by);
        c2d.lineTo(bx + dir * w, by + h);
        c2d.lineTo(bx, by + h);
        c2d.closePath();
        c2d.fillStyle = d.c;
        c2d.fill();

        if (isSelected) {
          c2d.lineWidth = 1.5;
          c2d.strokeStyle = '#ffffff';
          c2d.stroke();
        }

        c2d.fillStyle = isLightColor(d.c) ? '#131722' : '#ffffff';
        c2d.textAlign = 'center';
        c2d.textBaseline = 'middle';
        c2d.fillText(txt, bx + (dir * w) / 2, a.y + 0.5);
        c2d.textBaseline = 'alphabetic';
        if (isSelected) drawNode(c2d, a, d.c, true);
        c2d.restore();
        return;
      }

      if (d.k === 'au' || d.k === 'ad') {
        c2d.setLineDash([]);
        const isUp = d.k === 'au';
        const p2 = pts.length > 1 && Math.hypot(b.x - a.x, b.y - a.y) > 4
          ? b : { x: a.x, y: a.y + (isUp ? -36 : 36) };
        drawCleanArrow(c2d, a.x, a.y, p2.x, p2.y, d.lw, isSelected);
        if (isSelected) {
          drawNode(c2d, a, d.c, true);
          if (pts.length > 1) drawNode(c2d, b, d.c, true);
        }
        c2d.restore();
        return;
      }

      if (d.k === 't') {
        c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y); c2d.stroke();
      }

      if (d.k === 'r') {
        c2d.globalAlpha = 0.15;
        c2d.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        c2d.globalAlpha = 1;
        c2d.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
      }

      if (d.k === 'tri') {
        c2d.beginPath();
        c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y);
        if (pts[2]) c2d.lineTo(c.x, c.y);
        c2d.closePath();
        c2d.globalAlpha = 0.16; c2d.fill();
        c2d.globalAlpha = 1; c2d.stroke();
      }

      if (d.k === 'm') {
        const dp = d.pts[1].p - d.pts[0].p;
        const pct = d.pts[0].p ? (dp / d.pts[0].p) * 100 : 0;
        const up = dp >= 0;
        const col = up ? UP : DN;
        const bars = Math.abs(findNearestBarIdx(d.pts[1].t) - findNearestBarIdx(d.pts[0].t));

        c2d.strokeStyle = c2d.fillStyle = col;
        c2d.globalAlpha = 0.16;
        c2d.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        c2d.globalAlpha = 1;
        c2d.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);

        c2d.setLineDash([]);
        const txt = `${up ? '+' : ''}${fmt(dp)} (${up ? '+' : ''}${pct.toFixed(2)}%) · ${bars} św.`;
        const mx = (a.x + b.x) / 2, my = Math.max(16, Math.min(a.y, b.y) - 6);
        const tw = c2d.measureText(txt).width + 10;
        c2d.fillStyle = col;
        c2d.fillRect(mx - tw / 2, my - 13, tw, 17);
        c2d.fillStyle = '#ffffff';
        c2d.textAlign = 'center';
        c2d.fillText(txt, mx, my - 1);
        if (isSelected) { drawNode(c2d, a, col, true); drawNode(c2d, b, col, true); }
        c2d.restore();
        return;
      }

      if (d.k === 'f') {
        const baseX1 = Math.min(a.x, b.x), baseX2 = Math.max(a.x, b.x);
        const x1 = d.extL ? 0 : baseX1, x2 = d.extR ? R : baseX2;
        c2d.save();
        c2d.setLineDash([4, 4]);
        c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y); c2d.stroke();
        c2d.restore();
        (d.levels || DEF_FIB_RET).forEach((lv) => {
          const p = d.pts[1].p + (d.pts[0].p - d.pts[1].p) * lv;
          const y = pane.series.priceToCoordinate(p);
          if (y == null) return;
          c2d.beginPath(); c2d.moveTo(x1, y); c2d.lineTo(x2, y); c2d.stroke();
          c2d.textAlign = 'left';
          c2d.fillText(`${lv} (${fmt(p)})`, Math.max(4, x1 + 4), y - 3);
        });
      }

      if (d.k === 'fe') {
        const pA = d.pts[0].p, pB = d.pts[1].p, pC = (d.pts[2] || d.pts[1]).p;
        const move = pB - pA;
        c2d.save();
        c2d.setLineDash([4, 4]);
        c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y);
        if (pts[2]) c2d.lineTo(c.x, c.y);
        c2d.stroke();
        c2d.restore();

        const xs = pts.map((p) => p.x);
        const baseX1 = Math.min(...xs), baseX2 = Math.max(...xs, baseX1 + 70);
        const x1 = d.extL ? 0 : baseX1, x2 = d.extR ? R : baseX2;
        (d.levels || DEF_FIB_EXT).forEach((lv) => {
          const p = pC + move * lv;
          const y = pane.series.priceToCoordinate(p);
          if (y == null) return;
          c2d.beginPath(); c2d.moveTo(x1, y); c2d.lineTo(x2, y); c2d.stroke();
          c2d.textAlign = 'left';
          c2d.fillText(`${lv} (${fmt(p)})`, Math.max(4, x1 + 4), y - 3);
        });
      }

      if (ELLIOTT_LABELS[d.k]) {
        const labels = ELLIOTT_LABELS[d.k];
        c2d.beginPath();
        pts.forEach((p, idx) => (idx ? c2d.lineTo(p.x, p.y) : c2d.moveTo(p.x, p.y)));
        c2d.stroke();

        pts.forEach((p, idx) => {
          const prev = pts[idx - 1], next = pts[idx + 1];
          let below = false;
          if (prev && next) below = p.y > (prev.y + next.y) / 2;
          else if (prev) below = p.y > prev.y;
          else if (next) below = p.y > next.y;
          drawNode(c2d, p, d.c, isSelected, labels[idx], below);
        });
        c2d.restore();
        return;
      }

      if (d.k === 'xabcd' || d.k === 'abcd') {
        const labels = d.k === 'xabcd' ? ['X', 'A', 'B', 'C', 'D'] : ['A', 'B', 'C', 'D'];
        c2d.beginPath();
        pts.forEach((p, idx) => (idx ? c2d.lineTo(p.x, p.y) : c2d.moveTo(p.x, p.y)));
        c2d.stroke();

        if (pts.length >= 3) {
          c2d.globalAlpha = 0.1;
          c2d.beginPath();
          c2d.moveTo(pts[0].x, pts[0].y); c2d.lineTo(pts[1].x, pts[1].y); c2d.lineTo(pts[2].x, pts[2].y);
          c2d.closePath(); c2d.fill();
          if (d.k === 'xabcd' && pts.length >= 5) {
            c2d.beginPath();
            c2d.moveTo(pts[2].x, pts[2].y); c2d.lineTo(pts[3].x, pts[3].y); c2d.lineTo(pts[4].x, pts[4].y);
            c2d.closePath(); c2d.fill();
          } else if (d.k === 'abcd' && pts.length >= 4) {
            c2d.beginPath();
            c2d.moveTo(pts[1].x, pts[1].y); c2d.lineTo(pts[2].x, pts[2].y); c2d.lineTo(pts[3].x, pts[3].y);
            c2d.closePath(); c2d.fill();
          }
          c2d.globalAlpha = 1;
        }

        c2d.save();
        c2d.setLineDash([3, 3]);
        c2d.lineWidth = 1;
        c2d.font = '10px system-ui, sans-serif';
        c2d.textAlign = 'center';
        const ratioLine = (i1, i2, val) => {
          if (!pts[i1] || !pts[i2]) return;
          c2d.beginPath(); c2d.moveTo(pts[i1].x, pts[i1].y); c2d.lineTo(pts[i2].x, pts[i2].y); c2d.stroke();
          if (val != null && isFinite(val)) {
            c2d.fillText(val.toFixed(3), (pts[i1].x + pts[i2].x) / 2, (pts[i1].y + pts[i2].y) / 2 - 4);
          }
        };
        const P = d.pts;
        if (pts.length >= 3) { const leg1 = Math.abs(P[1].p - P[0].p); ratioLine(0, 2, leg1 ? Math.abs(P[2].p - P[1].p) / leg1 : null); }
        if (pts.length >= 4) { const leg2 = Math.abs(P[2].p - P[1].p); ratioLine(1, 3, leg2 ? Math.abs(P[3].p - P[2].p) / leg2 : null); }
        if (d.k === 'xabcd' && pts.length >= 5) { const leg3 = Math.abs(P[3].p - P[2].p); ratioLine(2, 4, leg3 ? Math.abs(P[4].p - P[3].p) / leg3 : null); }
        c2d.restore();

        pts.forEach((p, idx) => drawNode(c2d, p, d.c, isSelected, labels[idx]));
        c2d.restore();
        return;
      }
            if (d.k === 'pchan') {
        const dx = b.x - a.x, dy = b.y - a.y;
        const hasC = pts.length >= 3;
        let offX = 0, offY = 0;
        if (hasC) {
          if (Math.abs(dx) < 1) offX = c.x - a.x;
          else offY = c.y - (a.y + ((c.x - a.x) / dx) * dy);
        }

        const p1 = a.x <= b.x ? a : b;
        const p2 = a.x <= b.x ? b : a;
        let xL = p1.x, yL = p1.y, xR = p2.x, yR = p2.y;
        if (Math.abs(p2.x - p1.x) >= 0.5) {
          const slope = (p2.y - p1.y) / (p2.x - p1.x);
          if (d.extL) { xL = 0; yL = p1.y + (0 - p1.x) * slope; }
          if (d.extR) { xR = R; yR = p1.y + (R - p1.x) * slope; }
        }

        // Wypełnienie kanału
        if (hasC) {
          c2d.save();
          c2d.globalAlpha = 0.13;
          c2d.beginPath();
          c2d.moveTo(xL, yL);
          c2d.lineTo(xR, yR);
          c2d.lineTo(xR + offX, yR + offY);
          c2d.lineTo(xL + offX, yL + offY);
          c2d.closePath();
          c2d.fill();
          c2d.restore();
        }

        // Górna i dolna banda kanału
        c2d.beginPath();
        c2d.moveTo(xL, yL); c2d.lineTo(xR, yR);
        if (hasC) {
          c2d.moveTo(xL + offX, yL + offY);
          c2d.lineTo(xR + offX, yR + offY);
        }
        c2d.stroke();

        // Linia środkowa (przerywana)
        if (hasC) {
          c2d.save();
          c2d.setLineDash([4, 4]);
          c2d.globalAlpha = 0.7;
          c2d.beginPath();
          c2d.moveTo(xL + offX / 2, yL + offY / 2);
          c2d.lineTo(xR + offX / 2, yR + offY / 2);
          c2d.stroke();
          c2d.restore();
        }
      }

      if (d.k === 'ftz') {
        const dx = b.x - a.x;
        c2d.save();
        c2d.setLineDash([4, 4]);
        c2d.globalAlpha = 0.6;
        c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y); c2d.stroke();
        c2d.restore();

        if (Math.abs(dx) >= 0.5) {
          (d.levels || DEF_FIB_TZ).forEach((lv) => {
            const x = a.x + lv * dx;
            if (x < -2 || x > R + 2) return;
            c2d.beginPath(); c2d.moveTo(x, 0); c2d.lineTo(x, B); c2d.stroke();
            c2d.save();
            c2d.setLineDash([]);
            c2d.textAlign = 'left';
            c2d.fillText(String(lv), x + 3, B - 6);
            c2d.restore();
          });
        }
      }

      if (d.k === 'ffan') {
        c2d.save();
        c2d.setLineDash([4, 4]);
        c2d.globalAlpha = 0.65;
        c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y); c2d.stroke();
        c2d.restore();

        (d.levels || DEF_FIB_FAN).forEach((lv) => {
          const p = d.pts[0].p + (d.pts[1].p - d.pts[0].p) * lv;
          const y = pane.series.priceToCoordinate(p);
          if (y == null) return;
          const end = rayEnd(a.x, a.y, b.x, y, R, B);
          c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(end.x, end.y); c2d.stroke();
          c2d.save();
          c2d.setLineDash([]);
          c2d.textAlign = b.x >= a.x ? 'left' : 'right';
          c2d.fillText(String(lv), b.x + (b.x >= a.x ? 4 : -4), y - 3);
          c2d.restore();
        });
      }

      if (d.k === 'gfan') {
        const dx = b.x - a.x, dy = b.y - a.y;
        if (Math.hypot(dx, dy) >= 2) {
          const rays = DEF_GANN_FAN.map(([num, den, lbl]) => {
            const r = num / den;
            const tx = r >= 1 ? a.x + dx / r : b.x;
            const ty = r >= 1 ? b.y : a.y + dy * r;
            return { r, lbl, tx, ty, end: rayEnd(a.x, a.y, tx, ty, R, B) };
          });

          // Delikatne cieniowanie sektorów między promieniami
          c2d.save();
          c2d.globalAlpha = 0.05;
          for (let i = 0; i < rays.length - 1; i++) {
            if (i % 2 === 1) continue;
            c2d.beginPath();
            c2d.moveTo(a.x, a.y);
            c2d.lineTo(rays[i].end.x, rays[i].end.y);
            c2d.lineTo(rays[i + 1].end.x, rays[i + 1].end.y);
            c2d.closePath();
            c2d.fill();
          }
          c2d.restore();

          rays.forEach((ray) => {
            c2d.save();
            if (ray.r === 1) c2d.lineWidth = (d.lw || 1.5) + 0.8;
            c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(ray.end.x, ray.end.y); c2d.stroke();
            c2d.setLineDash([]);
            const lx = Math.max(6, Math.min(R - 26, ray.tx + (dx >= 0 ? 4 : -24)));
            const ly = Math.max(12, Math.min(B - 6, ray.ty - 3));
            c2d.textAlign = 'left';
            c2d.fillText(ray.lbl, lx, ly);
            c2d.restore();
          });
        }
      }

      if (d.k === 'gbox') {
        const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
        const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
        const lvs = d.levels || DEF_GANN_BOX;

        c2d.save();
        c2d.globalAlpha = 0.06;
        c2d.fillRect(x1, y1, x2 - x1, y2 - y1);
        c2d.restore();

        lvs.forEach((lv) => {
          const isEdge = lv === 0 || lv === 1;
          // Poziome linie ceny
          const p = d.pts[0].p + (d.pts[1].p - d.pts[0].p) * lv;
          const y = pane.series.priceToCoordinate(p);
          if (y != null) {
            c2d.save();
            if (!isEdge) c2d.globalAlpha = 0.72;
            c2d.beginPath(); c2d.moveTo(x1, y); c2d.lineTo(x2, y); c2d.stroke();
            c2d.setLineDash([]);
            c2d.textAlign = 'left';
            c2d.fillText(String(lv), x2 + 3, y + 3);
            c2d.restore();
          }

          // Pionowe linie czasu
          const x = a.x + (b.x - a.x) * lv;
          c2d.save();
          if (!isEdge) c2d.globalAlpha = 0.72;
          c2d.beginPath(); c2d.moveTo(x, y1); c2d.lineTo(x, y2); c2d.stroke();
          c2d.setLineDash([]);
          c2d.textAlign = 'center';
          c2d.fillText(String(lv), x, y2 + 12);
          c2d.restore();
        });
      }

      if (d.k === 'gsq') {
        const dx = b.x - a.x, dy = b.y - a.y;
        const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
        const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
        const w = Math.abs(dx), h = Math.abs(dy);
        const lvs = (d.levels || DEF_GANN_SQ).filter((v) => v > 0 && v <= 1).sort((u, v) => u - v);

        // Wybór ćwiartki łuków w zależności od kierunku przeciągnięcia A -> B
        let angStart = -Math.PI / 2, angEnd = 0;
        if (dx >= 0 && dy >= 0) { angStart = 0; angEnd = Math.PI / 2; }
        else if (dx < 0 && dy >= 0) { angStart = Math.PI / 2; angEnd = Math.PI; }
        else if (dx < 0 && dy < 0) { angStart = Math.PI; angEnd = Math.PI * 1.5; }

        c2d.save();
        c2d.beginPath();
        c2d.rect(x1, y1, w, h);
        c2d.clip();

        // Delikatne tło kwadratu
        c2d.save();
        c2d.globalAlpha = 0.04;
        c2d.fillRect(x1, y1, w, h);
        c2d.restore();

        // Koncentryczne ćwiartki elips z narożnika startowego A (z lekkim cieniowaniem)
        if (d.arcs !== false && w > 2 && h > 2) {
          lvs.forEach((lv, idx) => {
            const rx = w * lv, ry = h * lv;
            c2d.save();
            c2d.globalAlpha = idx % 2 === 0 ? 0.055 : 0.03;
            c2d.beginPath();
            c2d.moveTo(a.x, a.y);
            c2d.ellipse(a.x, a.y, rx, ry, 0, angStart, angEnd);
            c2d.closePath();
            c2d.fill();
            c2d.restore();

            c2d.save();
            c2d.globalAlpha = lv === 1 ? 0.9 : 0.72;
            c2d.lineWidth = lv === 1 ? (d.lw || 1.5) : 1;
            c2d.beginPath();
            c2d.ellipse(a.x, a.y, rx, ry, 0, angStart, angEnd);
            c2d.stroke();
            c2d.restore();
          });
        }

        // Siatka pionowa i pozioma od punktu A (domyślnie 5x5: 0.2, 0.4, 0.6, 0.8, 1)
        lvs.forEach((lv) => {
          if (lv >= 1) return;
          const vx = a.x + dx * lv;
          const hy = a.y + dy * lv;
          c2d.save();
          c2d.globalAlpha = 0.65;
          c2d.lineWidth = 1;
          c2d.beginPath();
          c2d.moveTo(vx, y1); c2d.lineTo(vx, y2);
          c2d.moveTo(x1, hy); c2d.lineTo(x2, hy);
          c2d.stroke();
          c2d.restore();
        });

        // 3 główne kąty Ganna wyłącznie z narożnika startowego A (2/1, 1/1, 1/2)
        if (d.fans !== false) {
          c2d.save();
          c2d.globalAlpha = 0.85;
          c2d.lineWidth = 1.1;
          c2d.beginPath();
          c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y);                  // 1/1
          c2d.moveTo(a.x, a.y); c2d.lineTo(a.x + dx * 0.5, b.y);       // 2/1
          c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, a.y + dy * 0.5);       // 1/2
          c2d.stroke();
          c2d.restore();
        }

        c2d.restore();

        // Ramka zewnętrzna
        c2d.strokeRect(x1, y1, w, h);

        // Etykiety: zmiana ceny (lewa góra), liczba świec (prawy dół), cena/świeca (prawa góra)
        const dp = Math.abs(d.pts[1].p - d.pts[0].p);
        const bars = Math.abs(findNearestBarIdx(d.pts[1].t) - findNearestBarIdx(d.pts[0].t));
        const ratio = bars > 0 ? dp / bars : 0;
        c2d.save();
        c2d.setLineDash([]);
        c2d.font = '11px system-ui, sans-serif';
        c2d.textAlign = 'left';
        c2d.fillText(fmt(dp), x1, y1 - 5);
        if (bars > 0) {
          c2d.fillText(ratio.toFixed(4), x2 + 4, y1 + 4);
          c2d.fillText(String(bars), x2 + 4, y2 + 12);
        }
        c2d.restore();
      }

      if (d.k === 'pfork') {
        if (pts.length < 3) {
          c2d.save();
          c2d.setLineDash([4, 4]);
          c2d.beginPath(); c2d.moveTo(a.x, a.y); c2d.lineTo(b.x, b.y); c2d.stroke();
          c2d.restore();
        } else {
          const mode = d.pfMode || 'andrews';
          const ox = mode === 'modschiff' ? (a.x + b.x) / 2 : a.x;
          const oy = mode === 'andrews' ? a.y : (a.y + b.y) / 2;
          const mx = (b.x + c.x) / 2, my = (b.y + c.y) / 2;
          const vx = mx - ox, vy = my - oy;
          const hx = (b.x - c.x) / 2, hy = (b.y - c.y) / 2;

          // Uchwyt B–C (oraz linia pomocnicza A–O dla Schiff)
          c2d.save();
          c2d.setLineDash([4, 4]);
          c2d.globalAlpha = 0.65;
          c2d.beginPath();
          c2d.moveTo(b.x, b.y); c2d.lineTo(c.x, c.y);
          if (mode !== 'andrews') { c2d.moveTo(a.x, a.y); c2d.lineTo(ox, oy); }
          c2d.stroke();
          c2d.restore();

          if (Math.hypot(vx, vy) >= 1) {
            // Wypełnienie głównego kanału między ramionami -1 i +1
            const u1End = rayEnd(b.x, b.y, b.x + vx, b.y + vy, R, B);
            const l1End = rayEnd(c.x, c.y, c.x + vx, c.y + vy, R, B);
            c2d.save();
            c2d.globalAlpha = 0.09;
            c2d.beginPath();
            c2d.moveTo(b.x, b.y);
            c2d.lineTo(u1End.x, u1End.y);
            c2d.lineTo(l1End.x, l1End.y);
            c2d.lineTo(c.x, c.y);
            c2d.closePath();
            c2d.fill();
            c2d.restore();

            // Linia środkowa (Median Line)
            const mEnd = rayEnd(ox, oy, mx, my, R, B);
            c2d.beginPath();
            c2d.moveTo(ox, oy); c2d.lineTo(mEnd.x, mEnd.y);
            c2d.stroke();

            // Ramiona równoległe (0.5, 1 itd.)
            (d.levels || DEF_PITCHFORK).filter((lv) => lv > 0).forEach((lv) => {
              const ux = mx + lv * hx, uy = my + lv * hy;
              const lx = mx - lv * hx, ly = my - lv * hy;
              const uEnd = rayEnd(ux, uy, ux + vx, uy + vy, R, B);
              const lEnd = rayEnd(lx, ly, lx + vx, ly + vy, R, B);
              c2d.save();
              if (lv !== 1) {
                c2d.setLineDash([5, 4]);
                c2d.globalAlpha = 0.72;
              }
              c2d.beginPath();
              c2d.moveTo(ux, uy); c2d.lineTo(uEnd.x, uEnd.y);
              c2d.moveTo(lx, ly); c2d.lineTo(lEnd.x, lEnd.y);
              c2d.stroke();
              c2d.restore();
            });
          }
        }
      }



      pts.forEach((p) => drawNode(c2d, p, d.c, isSelected));
      c2d.restore();
    }
    function hitTest(pane, mx, my, R, B) {
      if (state.hideDrawings) return null;
      const c2d = pane.ctx;
      for (let i = state.dr.length - 1; i >= 0; i--) {
        const d = normDrawing(state.dr[i]);
        if (d.pane !== pane.scope || !isDrawingVisible(d)) continue;
        const pts = d.pts.map((pt) => toXY(pane, pt));
        if (pts.some((p) => !p)) continue;

        for (let j = 0; j < pts.length; j++) {
          if (Math.hypot(mx - pts[j].x, my - pts[j].y) <= 9) return { idx: i, ptIdx: j };
        }

        const a = pts[0], b = pts[1] || a;
        if (d.k === 'h') {
          if (Math.abs(my - a.y) <= 7 && mx <= R) return { idx: i, ptIdx: -1 };
        } else if (d.k === 'v') {
          if (Math.abs(mx - a.x) <= 7 && my <= B) return { idx: i, ptIdx: -1 };
        } else if (d.k === 'txt') {
          const fs = d.fs || 13;
          c2d.font = `600 ${fs}px system-ui, sans-serif`;
          const lines = String(d.text || 'Tekst').split('\n');
          const maxW = Math.max(...lines.map((l) => c2d.measureText(l).width), 30);
          const h = lines.length * fs * 1.25;
          if (mx >= a.x - 6 && mx <= a.x + maxW + 6 && my >= a.y - fs - 4 && my <= a.y + h) return { idx: i, ptIdx: -1 };
        } else if (d.k === 'plbl') {
          const fs = d.fs || 12;
          c2d.font = `600 ${fs}px system-ui, sans-serif`;
          const w = c2d.measureText(fmt(d.pts[0].p)).width + 14;
          const h = fs + 8;
          const flipLeft = a.x + 8 + w > R - 4;
          const x1 = flipLeft ? a.x - 8 - w : a.x;
          const x2 = flipLeft ? a.x : a.x + 8 + w;
          if (mx >= x1 - 4 && mx <= x2 + 4 && my >= a.y - h / 2 - 4 && my <= a.y + h / 2 + 4) return { idx: i, ptIdx: -1 };
        } else if (d.k === 'au' || d.k === 'ad') {
          const isUp = d.k === 'au';
          const p2 = pts.length > 1 && Math.hypot(b.x - a.x, b.y - a.y) > 4 ? b : { x: a.x, y: a.y + (isUp ? -36 : 36) };
          if (distToSegment(mx, my, a.x, a.y, p2.x, p2.y) <= 9) return { idx: i, ptIdx: -1 };
        } else if (d.k === 't') {
          if (distToSegment(mx, my, a.x, a.y, b.x, b.y) <= 7) return { idx: i, ptIdx: -1 };
            } else if (d.k === 'r' || d.k === 'm' || d.k === 'gbox' || d.k === 'gsq') {
          const x1 = Math.min(a.x, b.x), x2 = Math.max(a.x, b.x);
          const y1 = Math.min(a.y, b.y), y2 = Math.max(a.y, b.y);
          if (mx >= x1 - 5 && mx <= x2 + 5 && my >= y1 - 5 && my <= y2 + 5) return { idx: i, ptIdx: -1 };
        } else if (d.k === 'f' || d.k === 'fe') {
          const xs = pts.map((p) => p.x);
          const baseX1 = Math.min(...xs), baseX2 = Math.max(...xs, baseX1 + 70);
          const x1 = d.extL ? 0 : baseX1, x2 = d.extR ? R : baseX2;
          if (mx >= x1 - 4 && mx <= x2 + 4) {
            const lvs = d.levels || (d.k === 'f' ? DEF_FIB_RET : DEF_FIB_EXT);
            for (const lv of lvs) {
              const p = d.k === 'f'
                ? d.pts[1].p + (d.pts[0].p - d.pts[1].p) * lv
                : (d.pts[2] || d.pts[1]).p + (d.pts[1].p - d.pts[0].p) * lv;
              const y = pane.series.priceToCoordinate(p);
              if (y != null && Math.abs(my - y) <= 6) return { idx: i, ptIdx: -1 };
            }
          }
          for (let j = 0; j < pts.length - 1; j++) {
            if (distToSegment(mx, my, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y) <= 7) return { idx: i, ptIdx: -1 };
          }
        } else if (d.k === 'tri' || d.k === 'xabcd' || d.k === 'abcd' || ELLIOTT_LABELS[d.k]) {
          for (let j = 0; j < pts.length - 1; j++) {
            if (distToSegment(mx, my, pts[j].x, pts[j].y, pts[j + 1].x, pts[j + 1].y) <= 7) return { idx: i, ptIdx: -1 };
          }
          if (d.k === 'tri' && pts.length === 3 && distToSegment(mx, my, pts[2].x, pts[2].y, pts[0].x, pts[0].y) <= 7) {
            return { idx: i, ptIdx: -1 };
          }
        
          } else if (d.k === 'pchan') {
          const dx = b.x - a.x, dy = b.y - a.y, c = pts[2] || b;
          const offX = Math.abs(dx) < 1 ? c.x - a.x : 0;
          const offY = Math.abs(dx) < 1 ? 0 : c.y - (a.y + ((c.x - a.x) / dx) * dy);
          const p1 = a.x <= b.x ? a : b, p2 = a.x <= b.x ? b : a;
          let xL = p1.x, yL = p1.y, xR = p2.x, yR = p2.y;
          if (Math.abs(p2.x - p1.x) >= 0.5) {
            const slope = (p2.y - p1.y) / (p2.x - p1.x);
            if (d.extL) { xL = 0; yL = p1.y + (0 - p1.x) * slope; }
            if (d.extR) { xR = R; yR = p1.y + (R - p1.x) * slope; }
          }
          if (
            distToSegment(mx, my, xL, yL, xR, yR) <= 7
            || distToSegment(mx, my, xL + offX, yL + offY, xR + offX, yR + offY) <= 7
            || distToSegment(mx, my, xL + offX / 2, yL + offY / 2, xR + offX / 2, yR + offY / 2) <= 7
          ) return { idx: i, ptIdx: -1 };
          if (mx >= Math.min(xL, xR) && mx <= Math.max(xL, xR) && Math.abs(xR - xL) >= 0.5) {
            const yBase = yL + ((mx - xL) / (xR - xL)) * (yR - yL);
            const yLo = Math.min(yBase, yBase + offY), yHi = Math.max(yBase, yBase + offY);
            if (my >= yLo && my <= yHi) return { idx: i, ptIdx: -1 };
          }
        } else if (d.k === 'ftz') {
          if (distToSegment(mx, my, a.x, a.y, b.x, b.y) <= 7) return { idx: i, ptIdx: -1 };
          const dx = b.x - a.x;
          if (Math.abs(dx) >= 0.5) {
            for (const lv of (d.levels || DEF_FIB_TZ)) {
              const x = a.x + lv * dx;
              if (x >= 0 && x <= R && Math.abs(mx - x) <= 6) return { idx: i, ptIdx: -1 };
            }
          }
        } else if (d.k === 'ffan') {
          if (distToSegment(mx, my, a.x, a.y, b.x, b.y) <= 7) return { idx: i, ptIdx: -1 };
          for (const lv of (d.levels || DEF_FIB_FAN)) {
            const p = d.pts[0].p + (d.pts[1].p - d.pts[0].p) * lv;
            const y = pane.series.priceToCoordinate(p);
            if (y == null) continue;
            const end = rayEnd(a.x, a.y, b.x, y, R, B);
            if (distToSegment(mx, my, a.x, a.y, end.x, end.y) <= 6) return { idx: i, ptIdx: -1 };
          }
        } else if (d.k === 'gfan') {
          const dx = b.x - a.x, dy = b.y - a.y;
          if (Math.hypot(dx, dy) >= 2) {
            for (const [num, den] of DEF_GANN_FAN) {
              const r = num / den;
              const tx = r >= 1 ? a.x + dx / r : b.x;
              const ty = r >= 1 ? b.y : a.y + dy * r;
              const end = rayEnd(a.x, a.y, tx, ty, R, B);
              if (distToSegment(mx, my, a.x, a.y, end.x, end.y) <= 6) return { idx: i, ptIdx: -1 };
            }
          }
        } else if (d.k === 'pfork' && pts.length >= 3) {
          const c = pts[2];
          if (distToSegment(mx, my, b.x, b.y, c.x, c.y) <= 7) return { idx: i, ptIdx: -1 };
          const mode = d.pfMode || 'andrews';
          const ox = mode === 'modschiff' ? (a.x + b.x) / 2 : a.x;
          const oy = mode === 'andrews' ? a.y : (a.y + b.y) / 2;
          const midX = (b.x + c.x) / 2, midY = (b.y + c.y) / 2;
          const vx = midX - ox, vy = midY - oy;
          if (Math.hypot(vx, vy) >= 1) {
            const mEnd = rayEnd(ox, oy, midX, midY, R, B);
            if (distToSegment(mx, my, ox, oy, mEnd.x, mEnd.y) <= 7) return { idx: i, ptIdx: -1 };
            const hx = (b.x - c.x) / 2, hy = (b.y - c.y) / 2;
            for (const lv of (d.levels || DEF_PITCHFORK)) {
              if (lv <= 0) continue;
              const ux = midX + lv * hx, uy = midY + lv * hy;
              const lx = midX - lv * hx, ly = midY - lv * hy;
              const uEnd = rayEnd(ux, uy, ux + vx, uy + vy, R, B);
              const lEnd = rayEnd(lx, ly, lx + vx, ly + vy, R, B);
              if (
                distToSegment(mx, my, ux, uy, uEnd.x, uEnd.y) <= 6
                || distToSegment(mx, my, lx, ly, lEnd.x, lEnd.y) <= 6
              ) return { idx: i, ptIdx: -1 };
            }
          }
        }

      }
      return null;
    }

    function copySelected() {
      if (state.selIdx < 0 || state.selIdx >= state.dr.length) return false;
      state.clipboard = JSON.parse(JSON.stringify(normDrawing(state.dr[state.selIdx])));
      setStatus('Skopiowano obiekt (Ctrl+V, aby wkleić)');
      return true;
    }

    function pasteDrawing() {
      if (!state.clipboard || !state.data.length) return false;
      const clone = JSON.parse(JSON.stringify(state.clipboard));
      clone.vis = Object.assign(DEF_VIS(), clone.vis || {});
      clone.vis[state.activeInterval] = true;

      const r = chart.timeScale().getVisibleLogicalRange();
      const barShift = r ? Math.max(1, Math.round((r.to - r.from) * 0.03)) : 3;

      const targetPaneKey = clone.pane === 'main' ? 'main' : clone.pane.startsWith('tech:') ? 'tech' : 'fund';
      const pane = getPaneContext(targetPaneKey) || getPaneContext('main');
      const B = pane.el.clientHeight - paneTimeH(pane);
      const pTop = pane.series.coordinateToPrice(10);
      const pBot = pane.series.coordinateToPrice(Math.max(20, B - 10));
      const priceShift = (pTop != null && pBot != null) ? Math.abs(pTop - pBot) * 0.04 : 0;

      clone.pts = clone.pts.map((pt) => {
        const idx = timeToLogical(pt.t);
        const nextIdx = Math.round(idx + barShift);
        return {
          t: logicalToTime(nextIdx),
          p: pt.p + (clone.k === 'v' ? 0 : priceShift),
        };
      });


      state.dr.push(clone);
      state.selIdx = state.dr.length - 1;
      state.clipboard = JSON.parse(JSON.stringify(clone));
      state.redoStack = [];
      saveDr();
      setStatus();
      renderPropBar();
      syncHistoryBtns();
      return true;
    }

    function renderPropBar() {
      if (state.selIdx < 0 || state.selIdx >= state.dr.length) {
        propBar.classList.remove('show');
        propBar.innerHTML = '';
        renderAllPanes();
        return;
      }

      const d = normDrawing(state.dr[state.selIdx]);
      if (!isDrawingVisible(d)) {
        state.selIdx = -1;
        propBar.classList.remove('show');
        propBar.innerHTML = '';
        renderAllPanes();
        return;
      }

      propBar.innerHTML = '';
      propBar.classList.add('show');
      const sep = () => { const s = document.createElement('span'); s.className = 'prop-sep'; return s; };

      if (d.k === 'm') {
        const delObj = document.createElement('button');
        delObj.type = 'button'; delObj.className = 'b sm'; delObj.textContent = '🗑 Usuń';
        delObj.title = 'Usuń pomiar (Delete)';
        delObj.onclick = () => {
          state.dr.splice(state.selIdx, 1);
          state.selIdx = -1;
          saveDr(); setStatus(); renderPropBar(); syncHistoryBtns();
        };
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button'; closeBtn.className = 'b sm'; closeBtn.textContent = '✕';
        closeBtn.onclick = () => { state.selIdx = -1; renderPropBar(); };
        propBar.append(delObj, closeBtn);
        renderAllPanes();
        return;
      }

      const swatches = document.createElement('div');
      swatches.className = 'swatch-grid';
      buildSwatches(swatches, d.c, (hex) => {
        d.c = hex;
        saveToolDefault(d.k, { c: hex });
        saveDr();
        renderPropBar();
      });
      propBar.append(swatches);

    if (d.k !== 'txt' && d.k !== 'plbl' && d.k !== 'au' && d.k !== 'ad') {
    propBar.append(sep());
    const lwSel = document.createElement('select');
    lwSel.title = 'Grubość linii';
    [[1, '1px'], [1.5, '1.5px'], [2, '2px'], [3, '3px'], [4, '4px']].forEach(([val, lbl]) => {
        const o = document.createElement('option');
        o.value = String(val); o.textContent = lbl;
        if (Number(d.lw) === val) o.selected = true;
        lwSel.append(o);
    });
    lwSel.onchange = () => { d.lw = parseFloat(lwSel.value) || 1.5; saveToolDefault(d.k, { lw: d.lw }); saveDr(); };
    propBar.append(lwSel);

    const lsSel = document.createElement('select');
    lsSel.title = 'Styl linii';
    [['solid', '─── Ciągła'], ['dashed', '- - - Przerywana'], ['dotted', '···· Kropkowana']].forEach(([val, lbl]) => {
        const o = document.createElement('option');
        o.value = val; o.textContent = lbl;
        if ((d.ls || 'solid') === val) o.selected = true;
        lsSel.append(o);
    });
    lsSel.onchange = () => { d.ls = lsSel.value; saveToolDefault(d.k, { ls: d.ls }); saveDr(); };
    propBar.append(lsSel);
    }

      if (d.k === 'txt' || d.k === 'plbl') {
        propBar.append(sep());
        if (d.k === 'txt') {
          const tInp = document.createElement('input');
          tInp.type = 'text'; tInp.value = d.text || ''; tInp.style.width = '150px';
          tInp.oninput = (e) => { d.text = e.target.value; saveDr(); };
          propBar.append(tInp);
        }
        const sInp = document.createElement('input');
        sInp.type = 'number'; sInp.min = 9; sInp.max = 48; sInp.value = d.fs || 12; sInp.style.width = '48px';
        sInp.oninput = (e) => {
          d.fs = Math.max(9, Math.min(48, parseInt(e.target.value, 10) || 12));
          saveToolDefault(d.k, { fs: d.fs }); saveDr();
        };
        propBar.append(sInp);
      }

      if (d.k === 'f' || d.k === 'fe' || d.k === 'pchan') {
        propBar.append(sep());
        const mkTog = (label, prop) => {
          const b = document.createElement('button');
          b.type = 'button'; b.className = 'b sm' + (d[prop] ? ' on' : ''); b.textContent = label;
          b.onclick = () => { d[prop] = !d[prop]; saveToolDefault(d.k, { extL: d.extL, extR: d.extR }); saveDr(); renderPropBar(); };
          return b;
        };
        const bNone = document.createElement('button');
        bNone.type = 'button'; bNone.className = 'b sm' + (!d.extL && !d.extR ? ' on' : ''); bNone.textContent = "Don't extend";
        bNone.onclick = () => { d.extL = false; d.extR = false; saveToolDefault(d.k, { extL: false, extR: false }); saveDr(); renderPropBar(); };
        propBar.append(mkTog('Extend left', 'extL'), mkTog('Extend right', 'extR'), bNone);
      }

      if (['f', 'fe', 'ftz', 'ffan', 'gbox', 'gsq', 'pfork'].includes(d.k)) {
        propBar.append(sep());
        const list = document.createElement('div'); list.className = 'lvl-list';
        (d.levels || []).slice().sort((a, b) => a - b).forEach((lv) => {
          const chip = document.createElement('span'); chip.className = 'lvl-chip'; chip.textContent = String(lv);
          const del = document.createElement('button'); del.type = 'button'; del.textContent = '×';
          del.onclick = () => { d.levels = d.levels.filter((x) => x !== lv); saveToolDefault(d.k, { levels: [...d.levels] }); saveDr(); renderPropBar(); };
          chip.append(del); list.append(chip);
        });

        const addInp = document.createElement('input');
        addInp.type = 'number'; addInp.step = d.k === 'ftz' ? '1' : '0.001';
        addInp.placeholder = d.k === 'ftz' ? 'np. 233' : 'np. 1.618';
        addInp.style.width = '72px';
        const addLvl = () => {
          const v = parseFloat(String(addInp.value).replace(',', '.'));
          if (!isNaN(v) && !d.levels.includes(v)) {
            d.levels.push(v); d.levels.sort((a, b) => a - b);
            saveToolDefault(d.k, { levels: [...d.levels] }); saveDr(); renderPropBar();
          }
        };
        addInp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addLvl(); } };
        const addBtn = document.createElement('button'); addBtn.type = 'button'; addBtn.className = 'b sm'; addBtn.textContent = '+ Poziom'; addBtn.onclick = addLvl;
        propBar.append(list, addInp, addBtn);
      }

        if (d.k === 'gsq') {
        propBar.append(sep());
        const mkSqTog = (label, prop) => {
            const b = document.createElement('button');
            b.type = 'button'; b.className = 'b sm' + (d[prop] !== false ? ' on' : ''); b.textContent = label;
            b.onclick = () => { d[prop] = !(d[prop] !== false); saveToolDefault('gsq', { [prop]: d[prop] }); saveDr(); renderPropBar(); };
            return b;
        };
        propBar.append(mkSqTog('Łuki', 'arcs'), mkSqTog('Kąty', 'fans'));
        }

        if (d.k === 'pfork') {
        propBar.append(sep());
        const pfSel = document.createElement('select');
        pfSel.title = 'Typ Pitchfork';
        [['andrews', 'Andrews'], ['schiff', 'Schiff'], ['modschiff', 'Mod. Schiff']].forEach(([val, lbl]) => {
            const o = document.createElement('option');
            o.value = val; o.textContent = lbl;
            if ((d.pfMode || 'andrews') === val) o.selected = true;
            pfSel.append(o);
        });
        pfSel.onchange = () => {
            d.pfMode = pfSel.value;
            saveToolDefault('pfork', { pfMode: d.pfMode });
            saveDr();
        };
        propBar.append(pfSel);
        }



      propBar.append(sep());
      const visGrp = document.createElement('div'); visGrp.className = 'prop-grp';
      INTERVALS.forEach(([ivKey, ivLbl]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'b sm' + (isDrawingVisible(d, ivKey) ? ' on' : ''); b.textContent = ivLbl;
        b.onclick = () => { d.vis[ivKey] = !isDrawingVisible(d, ivKey); saveToolDefault(d.k, { vis: { ...d.vis } }); saveDr(); setStatus(); renderPropBar(); };
        visGrp.append(b);
      });
      propBar.append(visGrp, sep());

      const copyObj = document.createElement('button');
      copyObj.type = 'button'; copyObj.className = 'b sm'; copyObj.textContent = '📋 Kopiuj';
      copyObj.onclick = () => { if (copySelected()) pasteDrawing(); };

      const delObj = document.createElement('button');
      delObj.type = 'button'; delObj.className = 'b sm'; delObj.textContent = '🗑 Usuń';
      delObj.onclick = () => { state.dr.splice(state.selIdx, 1); state.selIdx = -1; saveDr(); setStatus(); renderPropBar(); syncHistoryBtns(); };

      const closeBtn = document.createElement('button');
      closeBtn.type = 'button'; closeBtn.className = 'b sm'; closeBtn.textContent = '✕';
      closeBtn.onclick = () => { state.selIdx = -1; renderPropBar(); };

      propBar.append(copyObj, delObj, closeBtn);
      renderAllPanes();
    }



    function renderSinglePane(paneKey) {
      const pane = getPaneContext(paneKey);
      if (!pane) return;
      const dp = devicePixelRatio || 1;
      const W = pane.canvas.width / dp;
      const H = pane.canvas.height / dp;
      if (W <= 0 || H <= 0) return;

      const R = W - panePriceW(pane);
      const B = H - paneTimeH(pane);
      const c2d = pane.ctx;

      c2d.setTransform(dp, 0, 0, dp, 0, 0);
      c2d.clearRect(0, 0, W, H);
      c2d.save();
      c2d.beginPath();
      c2d.rect(0, 0, R, B);
      c2d.clip();

      if (pane.key === 'main') {
        drawVolumeProfiles(c2d, R);
        drawIchimokuClouds(c2d);
        drawHlcArea(c2d);
        drawPointAndFigure(c2d, R, B);
        drawTimelineEvents(pane, R, B);
      } else if (pane.key === 'tech') {
        drawSubPaneBands(pane, R, B);
      }

      if (!state.hideDrawings) {
        state.dr.forEach((d, i) => {
          normDrawing(d);
          if (d.pane === pane.scope && isDrawingVisible(d)) {
            drawShape(pane, d, R, B, i === state.selIdx);
          }
        });
      }
      if (state.pend && state.pend.pane === pane.scope) {
        drawShape(pane, state.pend, R, B, true);
      }
      c2d.restore();
    }

    function renderAllPanes() {
      renderSinglePane('main');
      if (subPanes.tech) renderSinglePane('tech');
      if (subPanes.fund) renderSinglePane('fund');
    }

    function attachSyncPrimitive(paneKey, targetSeries) {
      if (!targetSeries || typeof targetSeries.attachPrimitive !== 'function') return;
      const renderer = {
        draw() {
          renderSinglePane(paneKey);
        },
      };
      const view = { renderer: () => renderer };
      targetSeries.attachPrimitive({
        paneViews: () => [view],
      });
    }

    attachSyncPrimitive('main', mainSyncS);



    const getPanePos = (pane, e) => {
      const r = pane.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };

    function getChartPoint(pane, e, useMag = true) {
      const { x, y } = getPanePos(pane, e);
      const l = pane.chart.timeScale().coordinateToLogical(x);
      if (l == null || !state.data.length) return null;
      const idx = Math.round(l);
      let p = pane.series.priceToCoordinate ? pane.series.coordinateToPrice(y) : null;
      if (p == null) return null;
      if (useMag && state.magnet && pane.key === 'main' && idx >= 0 && idx < state.data.length) {
        const b = state.data[idx];
        p = [b.open, b.high, b.low, b.close].reduce((m, v) => (Math.abs(v - p) < Math.abs(m - p) ? v : m));
      }
      return { t: logicalToTime(idx), p, idx };
    }


    function commitDrawing(d) {
      const def = getToolDefaults(d.k);
      const vis = Object.assign(DEF_VIS(), def.vis || {});
      vis[state.activeInterval] = true;

      const obj = {
        k: d.k,
        pane: d.pane || 'main',
        pts: d.pts.map((p) => ({ t: p.t, p: p.p })),
        c: d.c || def.c,
        lw: d.lw || def.lw,
        ls: d.ls || def.ls,
        vis,
      };
      if (['f', 'fe', 'ftz', 'ffan', 'gbox', 'gsq', 'pfork'].includes(d.k)) obj.levels = [...def.levels];
      if (['f', 'fe', 'pchan'].includes(d.k)) { obj.extL = !!def.extL; obj.extR = !!def.extR; }
      if (d.k === 'gsq') { obj.arcs = def.arcs !== false; obj.fans = def.fans !== false; }
      if (d.k === 'pfork') obj.pfMode = def.pfMode || 'andrews';

        if (d.k === 'txt') {
        obj.text = 'Notatka';
        obj.fs = def.fs || 13;
        }

      if (d.k === 'plbl') obj.fs = def.fs || 12;

      state.dr.push(obj);
      state.pend = null;
      state.selIdx = state.dr.length - 1;
      state.redoStack = [];
      if (state.hideDrawings) {
        state.hideDrawings = false;
        syncHideBtn();
      }
      saveDr();
      setStatus();
      setTool('cursor');
      renderPropBar();
      syncHistoryBtns();
    }

    function onPointerDown(e, paneKey) {
      if (e.button !== 0 || resizeDrag) return;
      if (e.target.closest('#propbar, #color-pop, #ov-pop, #ind-cfg-pop, #cfg-pop, #tool-pop, #sub-pop, #ov-legend, .sub-hdr, .pane-resizer')) return;

      const pane = getPaneContext(paneKey);
      if (!pane) return;
      const R = pane.el.clientWidth - panePriceW(pane);
      const B = pane.el.clientHeight - paneTimeH(pane);
      const pPx = getPanePos(pane, e);
      if (pPx.x > R || pPx.y > B) return;

      if (e.shiftKey && state.tool !== 'm') setTool('m');

      if (state.tool === 'cursor') {
        const hit = hitTest(pane, pPx.x, pPx.y, R, B);
        if (hit) {
          state.selIdx = hit.idx;
          renderPropBar();
          const d = normDrawing(state.dr[state.selIdx]);
          const startPt = getChartPoint(pane, e, false);
          if (startPt) {
            state.dragState = {
              paneKey,
              idx: state.selIdx,
              ptIdx: hit.ptIdx,
              startIdx: startPt.idx,
              startPrice: startPt.p,
              origPts: d.pts.map((q) => ({ t: q.t, p: q.p, idx: findNearestBarIdx(q.t) })),
            };
            pane.canvas.style.pointerEvents = 'auto';
            try { pane.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            e.preventDefault();
            e.stopPropagation();
          }
        } else if (state.selIdx !== -1) {
          state.selIdx = -1;
          renderPropBar();
        }
        return;
      }

      const q = getChartPoint(pane, e, true);
      if (!q) return;
      const req = REQ_PTS[state.tool] || 2;
      const def = getToolDefaults(state.tool);

      if (req === 1) {
        return commitDrawing({ k: state.tool, pane: pane.scope, pts: [q], c: def.c, lw: def.lw, ls: def.ls });
      }

      if (!state.pend) {
        state.pend = {
          k: state.tool,
          pane: pane.scope,
          paneKey,
          pts: [q, q],
          c: def.c,
          lw: def.lw,
          ls: def.ls,
          s: pPx,
          ...(['f', 'fe', 'ftz', 'ffan', 'gbox', 'gsq', 'pfork'].includes(state.tool) ? { levels: [...def.levels] } : {}),
          ...(['f', 'fe', 'pchan'].includes(state.tool) ? { extL: def.extL, extR: def.extR } : {}),
          ...(state.tool === 'gsq' ? { arcs: def.arcs !== false, fans: def.fans !== false } : {}),
          ...(state.tool === 'pfork' ? { pfMode: def.pfMode || 'andrews' } : {}),
        };
        try { pane.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
        e.stopPropagation();
        renderSinglePane(paneKey);
      } else if (state.pend.pane === pane.scope) {
        state.pend.pts[state.pend.pts.length - 1] = q;
        if (state.pend.pts.length >= req) commitDrawing(state.pend);
        else {
        state.pend.pts.push(q);
        renderSinglePane(paneKey);
        }
      }
    }

    function onPointerMove(e) {
      if (resizeDrag) return;
      if (!state.dragState && e.target.closest('#propbar, #color-pop, #ov-pop, #ind-cfg-pop, #cfg-pop, #tool-pop, #sub-pop, #ov-legend, .sub-hdr, .pane-resizer')) {
        return;
      }

      if (state.dragState) {
        const pane = getPaneContext(state.dragState.paneKey);
        const d = state.dr[state.dragState.idx];
        if (!pane || !d) return;
        if (state.dragState.ptIdx >= 0) {
          const q = getChartPoint(pane, e, true);
          if (q) d.pts[state.dragState.ptIdx] = { t: q.t, p: q.p };
        } else {
          const cur = getChartPoint(pane, e, false);
          if (cur && state.data.length) {
            const dIdx = cur.idx - state.dragState.startIdx;
            const dPrice = cur.p - state.dragState.startPrice;
            d.pts = state.dragState.origPts.map((op) => {
              const ni = Math.round(op.idx + dIdx);
              return { t: logicalToTime(ni), p: op.p + dPrice };
            });
          }
        }
        renderSinglePane(state.dragState.paneKey);
        return;
      }

      if (state.pend) {
        const pane = getPaneContext(state.pend.paneKey);
        if (pane) {
          const q = getChartPoint(pane, e, true);
          if (q) state.pend.pts[state.pend.pts.length - 1] = q;
        }
        renderSinglePane(state.pend.paneKey);
        return;
      }

      if (state.tool === 'cursor') {
        let nextHoverEv = null;
        const mainRect = mainEl.getBoundingClientRect();
        const inMain = e.clientX >= mainRect.left && e.clientX <= mainRect.right && e.clientY >= mainRect.top && e.clientY <= mainRect.bottom;

        if (inMain && state.eventHits.length) {
          const mx = e.clientX - mainRect.left;
          const my = e.clientY - mainRect.top;
          for (const h of state.eventHits) {
            if (Math.hypot(mx - h.x, my - h.y) <= h.r) {
              nextHoverEv = h;
              break;
            }
          }
        }

        const hoverChanged =
          (!!nextHoverEv !== !!state.hoveredEvent)
          || (nextHoverEv && state.hoveredEvent && Math.abs(nextHoverEv.x - state.hoveredEvent.x) > 0.5);

        state.hoveredEvent = nextHoverEv;
        if (nextHoverEv) {
          mainEl.style.cursor = 'pointer';
          showEventTooltip(nextHoverEv, e.clientX, e.clientY);
          if (hoverChanged) renderSinglePane('main');
          return;
        }

        hideEventTooltip();
        if (hoverChanged) renderSinglePane('main');

        getAllActivePanes().forEach((pane) => {
          const rect = pane.el.getBoundingClientRect();
          if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
            const pPx = getPanePos(pane, e);
            const R = pane.el.clientWidth - panePriceW(pane);
            const B = pane.el.clientHeight - paneTimeH(pane);
            const hit = hitTest(pane, pPx.x, pPx.y, R, B);
            pane.el.style.cursor = hit ? (hit.ptIdx >= 0 ? 'crosshair' : 'move') : '';
          }
        });
      }

    }

    function onPointerUp(e) {
      if (state.dragState) {
        state.dragState = null;
        syncPanePointerEvents();
        saveDr();
        return;
      }
      if (state.pend) {
        const pane = getPaneContext(state.pend.paneKey);
        if (!pane) return;
        const p = getPanePos(pane, e);
        const req = REQ_PTS[state.pend.k] || 2;
        if (req === 2 && state.pend.pts.length === 2 && Math.hypot(p.x - state.pend.s.x, p.y - state.pend.s.y) > 8) {
          const q = getChartPoint(pane, e, true);
          if (q) state.pend.pts[1] = q;
          commitDrawing(state.pend);
        }
      }
    }

    mainEl.addEventListener('pointerdown', (e) => onPointerDown(e, 'main'), true);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);


    /* =========================================================================
       11. LEWY PASEK NARZĘDZI
       ========================================================================= */
    const toolsCol = $('#tools');

    const TOOL_DEFS = {
      cursor: { icon: '<img src="assets/Cross.svg" alt="Ext">', name: 'Kursor', title: 'Kursor – przesuwanie wykresu oraz klikanie i edycja obiektów' },
      t: { icon: '<img src="assets/Trend.svg" alt="Ext">', name: 'Linia trendu', title: 'Linia trendu (2 punkty)' },
      h: { icon: '<img src="assets/Horizontal.svg" alt="Ext">', name: 'Linia pozioma', title: 'Linia pozioma (1 punkt)' },
      v: { icon: '<img src="assets/Vertical.svg" alt="Ext">', name: 'Linia pionowa', title: 'Linia pionowa (1 punkt)' },
      r: { icon: '<img src="assets/Rectangle.svg" alt="Ext">', name: 'Prostokąt', title: 'Prostokąt (2 punkty)' },
      tri: { icon: '<img src="assets/Triangle.svg" alt="Ext">', name: 'Trójkąt', title: 'Trójkąt (3 punkty)' },
      au: { icon: '<img src="assets/Arrow_Top.svg" alt="Ext">', name: 'Strzałka w górę', title: 'Strzałka w górę' },
      ad: { icon: '<img src="assets/Arrow_Bottom.svg" alt="Ext">', name: 'Strzałka w dół', title: 'Strzałka w dół' },
      txt: { icon: '<img src="assets/Text.svg" alt="Ext">', name: 'Tekst', title: 'Tekst na wykresie' },
      plbl: { icon: '<img src="assets/Tag.svg" alt="Ext">', name: 'Etykieta cenowa', title: 'Etykieta cenowa (wskazuje kurs)' },
      f: { icon: '<img src="assets/Retracement.svg" alt="Ext">', name: 'Fib Retracement', title: 'Zniesienia Fibonacciego (2 punkty)' },
      fe: { icon: '<img src="assets/Extension.svg" alt="Ext">', name: 'Trend-Based Fib Ext', title: 'Ekspansja Fibonacciego (3 punkty: A → B → C)' },
      xabcd: { icon: '<img src="assets/XABCD.svg" alt="Ext">', name: 'XABCD Pattern', title: 'Formacja harmoniczna XABCD (5 punktów)' },
      abcd: { icon: '<img src="assets/ABCD.svg" alt="Ext">', name: 'ABCD Pattern', title: 'Formacja harmoniczna ABCD (4 punkty)' },
      ew5: { icon: '<img src="assets/12345.svg" alt="Ext">', name: 'Elliott Wave (12345)', title: 'Fala Elliotta impulsowa 12345 (6 punktów)' },
      ew3: { icon: '<img src="assets/ABC.svg" alt="Ext">', name: 'Elliott Correction (ABC)', title: 'Fala Elliotta korekcyjna ABC (4 punkty)' },
      ewabcde: { icon: '<img src="assets/ABCDE.svg" alt="Ext">', name: 'Elliott Triangle (ABCDE)', title: 'Fala Elliotta trójkąt ABCDE (6 punktów)' },
      ewwxy: { icon: '<img src="assets/WXY.svg" alt="Ext">', name: 'Elliott Combo (WXY)', title: 'Fala Elliotta złożona WXY (4 punkty)' },
      m: { icon: '<img src="assets/Measure.svg" alt="Ext">', name: 'Pomiar', title: 'Pomiar (Shift + kliknięcie na wykresie)' },
      pchan: { icon: '<img src="assets/P_Channel.svg" alt="Ext">', name: 'Parallel Channel', title: 'Kanał równoległy (3 punkty: A → B → szerokość)' },
      ftz: { icon: '<img src="assets/Timezone.svg" alt="Ext">', name: 'Fib Time Zones', title: 'Strefy czasowe Fibonacciego (2 punkty)' },
      ffan: { icon: '<img src="assets/F_Fan.svg" alt="Ext">', name: 'Fib Fan', title: 'Wachlarz Fibonacciego (2 punkty)' },
      gfan: { icon: '<img src="assets/G_Fan.svg" alt="Ext">', name: 'Gann Fan', title: 'Wachlarz Ganna (2 punkty: początek → linia 1/1)' },
      gbox: { icon: '<img src="assets/G_Box.svg" alt="Ext">', name: 'Gann Box', title: 'Gann Box – siatka proporcji ceny i czasu (2 punkty)' },
      gsq: { icon: '<img src="assets/G_Square.svg" alt="Ext">', name: 'Gann Square', title: 'Gann Square – kwadrat Ganna z kątami i łukami (2 punkty)' },
      pfork: { icon: '<img src="assets/Pfork.svg" alt="Ext">', name: 'Pitchfork', title: 'Widły Andrewsa – Pitchfork (3 punkty: A → B → C)' },


    };

    const TOOLBAR_ENTRIES = [
      { type: 'single', key: 'cursor' },
      { type: 'group', id: 'lines', title: 'Lines', sections: [{ header: 'Lines', items: ['t', 'h', 'v', 'pchan'] }, { header: 'Andrews', items: ['pfork'] },] },
      {
        type: 'group',
        id: 'fibgann',
        title: 'Fib & Gann',
        sections: [
          { header: 'Fibonacci', items: ['f', 'fe', 'ftz', 'ffan'] },
          { header: 'Gann', items: ['gfan', 'gbox', 'gsq'] },
        ],
      },
      { type: 'group', id: 'shapes', title: 'Shapes', sections: [{ header: 'Shapes', items: ['r', 'tri', 'au', 'ad'] }] },
      {
        type: 'group',
        id: 'patterns',
        title: 'Patterns',
        sections: [
          { header: 'Harmonic Patterns', items: ['xabcd', 'abcd'] },
          { header: 'Elliott Waves', items: ['ew5', 'ew3', 'ewabcde', 'ewwxy'] },
        ],
      },
      { type: 'group', id: 'annotations', title: 'Annotations', sections: [{ header: 'Annotations', items: ['txt', 'plbl'] }] },

      { type: 'single', key: 'm' },
    ];


    const singleBtns = {};
    const groupBtns = {};
    const toolToGroup = {};

    TOOLBAR_ENTRIES.forEach((entry) => {
      if (entry.type === 'single') {
        const def = TOOL_DEFS[entry.key];
        const b = document.createElement('button');
        b.className = 'b';
        b.innerHTML = def.icon;
        b.title = def.title;
        b.onclick = () => { toolPop.classList.remove('show'); setTool(entry.key); };
        toolsCol.append(b);
        singleBtns[entry.key] = b;
      } else {
        entry.sections.forEach((sec) => sec.items.forEach((k) => { toolToGroup[k] = entry; }));
        const b = document.createElement('button');
        b.className = 'b grp';
        const curKey = cfg.groupActive[entry.id] || entry.sections[0].items[0];
        b.innerHTML = TOOL_DEFS[curKey].icon;
        b.title = `${entry.title}: ${TOOL_DEFS[curKey].name}`;
        b.onclick = (e) => {
          e.stopPropagation();
          ovPop.classList.remove('show');
          cfgPop.classList.remove('show');
          subPop.classList.remove('show');
          indCfgPop.classList.remove('show');
          openToolGroupMenu(entry, b);
        };
        toolsCol.append(b);
        groupBtns[entry.id] = b;
      }
    });

    function openToolGroupMenu(groupEntry, anchorBtn) {
      if (toolPop.classList.contains('show') && toolPop.dataset.grp === groupEntry.id) {
        toolPop.classList.remove('show');
        return;
      }
      toolPop.dataset.grp = groupEntry.id;
      toolPop.innerHTML = '';

      groupEntry.sections.forEach((sec) => {
        if (sec.header) {
          const hdr = document.createElement('div');
          hdr.className = 'tpop-hdr';
          hdr.textContent = sec.header;
          toolPop.append(hdr);
        }
        sec.items.forEach((k) => {
          const def = TOOL_DEFS[k];
          const item = document.createElement('button');
          item.type = 'button';
          item.className = 'tpop-item' + (state.tool === k || cfg.groupActive[groupEntry.id] === k ? ' on' : '');
          item.innerHTML = `<span class="tpop-ico">${def.icon}</span><span>${esc(def.name)}</span>`;
          item.title = def.title;
          item.onclick = (e) => {
            e.stopPropagation();
            cfg.groupActive[groupEntry.id] = k;
            saveCfg();
            toolPop.classList.remove('show');
            setTool(k);
          };
          toolPop.append(item);
        });
      });

      const r = anchorBtn.getBoundingClientRect();
      toolPop.style.left = (r.right + 6) + 'px';
      toolPop.style.top = Math.min(r.top, window.innerHeight - 280) + 'px';
      toolPop.classList.add('show');
    }

    function setTool(t) {
      state.tool = t;
      state.pend = null;
      if (t !== 'cursor') { state.selIdx = -1; renderPropBar(); }

      const grp = toolToGroup[t];
      if (grp) {
        cfg.groupActive[grp.id] = t;
        saveCfg();
        const gb = groupBtns[grp.id];
        if (gb) {
          gb.innerHTML = TOOL_DEFS[t].icon;
          gb.title = `${grp.title}: ${TOOL_DEFS[t].name}`;
        }
      }

      for (const k in singleBtns) singleBtns[k].classList.toggle('on', k === t);
      for (const gid in groupBtns) groupBtns[gid].classList.toggle('on', !!(grp && grp.id === gid));

      syncPanePointerEvents();
      if (clrBtn) {
        const col = t !== 'cursor' ? getToolDefaults(t).c : state.drawColor;
        clrBtn.querySelector('span').style.background = col;
      }
      if (typeof renderAllPanes === 'function') renderAllPanes();
    }

    const addToolAction = (label, title, fn) => {
      const b = document.createElement('button');
      b.className = 'b';
      b.innerHTML = label;
      b.title = title;
      b.onclick = () => fn(b);
      toolsCol.append(b);
      return b;
    };

    addToolAction('<i class="fa-solid fa-magnet" style="color: rgb(0, 0, 0); font-size: 19px;"></i>', 'Magnes – przyciąganie do O/H/L/C świecy (wykres główny)', (b) => {
      state.magnet = !state.magnet;
      b.classList.toggle('on', state.magnet);
      syncCrosshairMode();
    });

const undoBtn = $('#undob');
const redoBtn = $('#redob');

function syncHistoryBtns() {
  if (undoBtn) {
    undoBtn.disabled = state.dr.length === 0;
    undoBtn.style.opacity = state.dr.length ? '1' : '0.35';
  }
  if (redoBtn) {
    redoBtn.disabled = state.redoStack.length === 0;
    redoBtn.style.opacity = state.redoStack.length ? '1' : '0.35';
  }
}

const undo = () => {
  if (!state.dr.length) return;
  const last = state.dr.pop();
  state.redoStack.push(last);
  if (state.selIdx >= state.dr.length) state.selIdx = -1;
  renderPropBar();
  saveDr();
  setStatus();
  syncHistoryBtns();
};

const redo = () => {
  if (!state.redoStack.length) return;
  const restored = state.redoStack.pop();
  state.dr.push(restored);
  state.selIdx = state.dr.length - 1;
  renderPropBar();
  saveDr();
  setStatus();
  syncHistoryBtns();
};

if (undoBtn) undoBtn.onclick = undo;
if (redoBtn) redoBtn.onclick = redo;
syncHistoryBtns();

let hideBtn = null;
function syncHideBtn() {
  if (!hideBtn) return;
  hideBtn.classList.toggle('on', state.hideDrawings);
  hideBtn.innerHTML = state.hideDrawings
    ? '<i class="fa-solid fa-eye-slash" style="color: var(--ac); font-size: 16px;"></i>'
    : '<i class="fa-solid fa-eye" style="font-size: 16px;"></i>';
  hideBtn.title = state.hideDrawings ? 'Show all drawings' : 'Hide all drawings';
  if (typeof renderAllPanes === 'function') renderAllPanes();
}

hideBtn = addToolAction('', 'Hide all drawings', () => {
  state.hideDrawings = !state.hideDrawings;
  if (state.hideDrawings && state.selIdx !== -1) {
    state.selIdx = -1;
    renderPropBar();
  }
  syncHideBtn();
});
syncHideBtn();



    let clearConfirm = 0;
    addToolAction('<i class="fa-solid fa-trash" style="color: rgb(0, 0, 0); font-size: 16px;"></i> ', 'Usuń wszystkie rysunki dla tego tickera (kliknij dwa razy)', (b) => {
      if (!clearConfirm) {
        clearConfirm = 1;
        b.innerHTML = '<i class="fa-solid fa-circle-question" style="color: #ff383c; font-size: 16px;"></i>';
        setTimeout(() => { clearConfirm = 0; b.innerHTML = '<i class="fa-solid fa-trash" style="color: rgb(0, 0, 0); font-size: 16px;"></i> '; }, 2500);
      } else {
        clearConfirm = 0;
        b.innerHTML = '<i class="fa-solid fa-trash" style="color: rgb(0, 0, 0); font-size: 16px;"></i> ';
        state.dr = [];
        state.selIdx = -1;
        renderPropBar();
        saveDr();
        setStatus();
        state.redoStack = []; 
        syncHistoryBtns();
      }
    });

    clrBtn = document.createElement('button');
    clrBtn.id = 'clr-btn';
    clrBtn.type = 'button';
    clrBtn.className = 'swatch-btn';
    clrBtn.title = 'Wybierz kolor nowych rysunków z palety';
    clrBtn.innerHTML = `<span style="background:${state.drawColor}"></span>`;
    clrBtn.onclick = (e) => {
      e.stopPropagation();
      if (colorPop.classList.contains('show')) { colorPop.classList.remove('show'); return; }
      const activeCol = state.tool !== 'cursor' ? getToolDefaults(state.tool).c : state.drawColor;
      openColorPop(clrBtn, activeCol, (hex) => {
        state.drawColor = hex;
        cfg.drawColor = hex;
        if (state.tool !== 'cursor') saveToolDefault(state.tool, { c: hex });
        else saveCfg();
        clrBtn.querySelector('span').style.background = hex;
      });
    };
    toolsCol.append(clrBtn);

    addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        window.parent.postMessage({ type: 'TA_TOGGLE_BBG_MENU' }, '*');
        return;
      }
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'Escape') {
        [colorPop, ovPop, indCfgPop, cfgPop, toolPop, subPop, ctypePop, ivPop].forEach((p) => p.classList.remove('show'));
        if (state.pend) { state.pend = null; setTool('cursor'); }
        else if (state.selIdx !== -1) { state.selIdx = -1; renderPropBar(); }
        else setTool('cursor');
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && state.selIdx >= 0) {
        e.preventDefault();
        state.dr.splice(state.selIdx, 1);
        state.selIdx = -1;
        renderPropBar();
        saveDr();
        setStatus();
        syncHistoryBtns();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && state.selIdx >= 0) {
        if (!window.getSelection().toString()) {
          e.preventDefault();
          copySelected();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && state.clipboard) {
        e.preventDefault();
        pasteDrawing();
      }
    });

    /* Eksport PNG (wykres główny + panele dolne + rysunki) */
    $('#shot').onclick = () => {
      const prevSel = state.selIdx;
      state.selIdx = -1;
      renderAllPanes();
      requestAnimationFrame(() => {
        const panes = getAllActivePanes();
        const shots = panes.map((p) => ({ c1: p.chart.takeScreenshot(), ov: p.canvas }));
        const totalW = shots[0].c1.width;
        const totalH = shots.reduce((acc, s) => acc + s.c1.height, 0);
        const out = document.createElement('canvas');
        out.width = totalW;
        out.height = totalH;
        const g = out.getContext('2d');
        let y = 0;
        shots.forEach((s) => {
          g.drawImage(s.c1, 0, y);
          g.drawImage(s.ov, 0, y, s.c1.width, s.c1.height);
          y += s.c1.height;
        });
        const a = document.createElement('a');
        a.href = out.toDataURL('image/png');
        a.download = (state.sym.replace(/[^a-z0-9_-]/gi, '_') || 'wykres') + '.png';
        a.click();
        state.selIdx = prevSel;
        renderAllPanes();
      });
    };

    /* =========================================================================
       12. PRZYCISKI ZAKRESU, YAHOO FINANCE, AUTOCOMPLETE I LIVE TICK
       ========================================================================= */
    const RANGE_BTNS = [
      ['1M', 1, 'm'],
      ['3M', 3, 'm'],
      ['6M', 6, 'm'],
      ['1Y', 1, 'y'],
      ['5Y', 5, 'y'],
      ['10Y', 10, 'y'],
      ['MAX', 0, 'max'],
    ];

    function setVisiblePeriod(amount, unit) {
      if (!state.data.length) return;
      const padRight = state.ichiClouds.length ? 28 : 8;
      let from = 0;
      if (unit !== 'max') {
        const lastMs = state.dataMs[state.dataMs.length - 1];
        const dt = new Date(lastMs);
        if (unit === 'm') dt.setUTCMonth(dt.getUTCMonth() - amount);
        else if (unit === 'y') dt.setUTCFullYear(dt.getUTCFullYear() - amount);
        const idx = findFloorBarIdx(dt.getTime());
        from = idx < 0 ? 0 : Math.min(idx, Math.max(0, state.data.length - 5));
      }
      const range = { from, to: state.data.length - 1 + padRight };
      const prevLock = syncLock;
      syncLock = true;
      chart.priceScale('right').applyOptions({ autoScale: !!cfg.autoScale });
      chart.timeScale().setVisibleLogicalRange(range);
      Object.values(subPanes).forEach((p) => {
        p.chart.priceScale('right').applyOptions({ autoScale: true });
        p.chart.timeScale().setVisibleLogicalRange(range);
      });
      scrollLeader = null;
      syncLock = prevLock;
    }



    RANGE_BTNS.forEach(([label, amount, unit]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'b sm';
      b.textContent = label;
      b.onclick = () => setVisiblePeriod(amount, unit);
      $('#ranges').append(b);
    });

    const last = LS.get('tv:y', { tk: 'AAPL', iv: '1d|max' });
    state.targetTicker = last.tk || 'AAPL';
    if (IV_DEFS[last.iv]) state.selectedIv = last.iv;
    syncIvBtn();

    async function fetchYahoo(keepRange = false, symbolOverride = null) {
      if (state.isLoading) return false;
      const t = (symbolOverride || state.targetTicker || state.activeTicker || '').trim().toUpperCase();
      if (!t) return false;
      state.targetTicker = t;
      const [i, r] = state.selectedIv.split('|');


      setBusy(true);
      if (!keepRange) setStatus(`Ładuję ${t} (${i})…`);
      try {
        const j = await ipcRequest('ta-chart', { symbol: t, interval: i, range: r });
        const c = j.chart && j.chart.result && j.chart.result[0];
        if (!c) throw new Error((j.chart && j.chart.error && j.chart.error.description) || 'Brak danych dla ' + t);

        const q = c.indicators.quote[0];
        const off = c.meta.gmtoffset || 0;
        let d = [];
        (c.timestamp || []).forEach((ts, k) => {
          const o = q.open[k], h = q.high[k], l = q.low[k], cl = q.close[k];
          if ([o, h, l, cl].some((x) => x == null)) return;
          d.push({
            time: new Date((ts + off) * 1000).toISOString().slice(0, 10),
            open: o,
            high: h,
            low: l,
            close: cl,
            volume: q.volume[k] || 0,
          });
        });

        d.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
        d = d.filter((b, k) => k === d.length - 1 || b.time !== d[k + 1].time);
        if (d.length < 2) throw new Error('Za mało danych dla ' + t);

        const meta = [c.meta.exchangeName, c.meta.currency].filter(Boolean).join(' · ');
        state.activeTicker = t;
        state.activeInterval = i;
        loadSeries(`${t} · ${i}`, d, keepRange, meta, true);
        LS.set('tv:y', { tk: t, iv: state.selectedIv });
        setTimeout(() => liveTick(), 0);
        return true;
      } catch (e) {
        setStatus(e?.message || 'Błąd pobierania danych');
        return false;
      } finally {
        setBusy(false);
      }
    }



    async function liveTick() {
      if (!taTabVisible || !state.liveEnabled || state.isLoading || state.liveInFlight || !state.isYahooSource || !state.activeTicker || !state.rawData.length) return;
      state.liveInFlight = true;
      const reqTicker = state.activeTicker, reqInterval = state.activeInterval;
      try {
        const q = await ipcRequest('ta-quote', reqTicker);
        if (!q || q.error) return;
        if (state.isLoading || reqTicker !== state.activeTicker || reqInterval !== state.activeInterval) return;
        if (q.price == null || isNaN(q.price)) return;

        const bar = state.rawData[state.rawData.length - 1];
        bar.close = q.price;
        if (q.price > bar.high) bar.high = q.price;
        if (q.price < bar.low) bar.low = q.price;

        if (q.volume != null && !isNaN(q.volume) && q.volume >= 0) {
          if (reqInterval === '1d') {
            bar.volume = q.volume;
          } else {
            if (state.baseDayVol === null) state.baseDayVol = q.volume;
            const delta = Math.max(0, q.volume - state.baseDayVol);
            bar.volume = Math.max(q.volume, state.basePeriodVol + delta);
          }
        }

        if (q.extPrice != null && !isNaN(q.extPrice)) {
          const pct = q.extChangePct != null
            ? q.extChangePct
            : (q.price ? ((q.extPrice - q.price) / q.price) * 100 : null);
          updateExtPriceLine({ price: q.extPrice, pct, label: q.extLabel || 'Ext' });
        } else {
          updateExtPriceLine(null);
        }

        if (cfg.ctype === 'pf' || cfg.ctype === 'renko') {
          applyActiveChartData(true);
        } else {
          candle.update(bar);
          barS.update(bar);
          lineS.update({ time: bar.time, value: bar.close });
          areaS.update({ time: bar.time, value: bar.close });
          hlcS.update(bar);
                  mainSyncS.update({ time: bar.time, value: bar.close });

          updateLastPriceLine(bar.close);
          updateIndicatorsTail();
          refreshLegend();
        }
      } catch (_) {
      } finally {
        state.liveInFlight = false;
      }
    }


    $('#live').onclick = (e) => {
      state.liveEnabled = !state.liveEnabled;
      e.target.classList.toggle('on', state.liveEnabled);
      if (state.liveEnabled) liveTick();
    };
    setInterval(liveTick, 3000);

    window.addEventListener('resize', () => syncPriceScaleWidths());

    setTool('cursor');


    function applyTaGlobalTheme(themeMode, redraw = true) {
      const mode = themeMode || localStorage.getItem('appTheme') || 'system';
      const resolved =
        mode === 'dark' || mode === 'light'
          ? mode
          : (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

      document.documentElement.dataset.theme = resolved;
      cfg.theme = resolved;

      if (cfg.applyChartTheme !== false) {
        const preset = resolved === 'dark' ? CHART_PRESETS.dark : CHART_PRESETS.bw;
        cfg.chartStyle = { ...preset };
        saveCfg();
      }

      if (redraw && typeof applyChartStyle === 'function') {
        applyChartStyle();
        if (typeof renderAllPanes === 'function') renderAllPanes();
      }
    }

    applyTaGlobalTheme(localStorage.getItem('appTheme') || 'system', true);

    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if ((localStorage.getItem('appTheme') || 'system') === 'system') {
        applyTaGlobalTheme('system', true);
      }
    });