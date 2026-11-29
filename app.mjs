import { SYMBOLS, calculatePosition } from './calc.mjs';

const STORAGE_KEY = 'fx_lot_calc_state_v1';

const defaultState = {
  equityJPY: 5_000_000,
  riskPercent: 1.0,
  symbolId: 'XAUUSD',
  riskReward: 1.5,
  usdJpyRate: 154.5,
  rateMode: 'auto', // 'auto' | 'manual'
  rateUpdatedAt: null,
  jp225ContractSize: 1, // 1 | 10 | 100
  lotRounding: 'floor', // 'floor' | 'round'
  symbolInputs: {
    XAUUSD: { entry: '', sl: '' },
    JP225: { entry: '', sl: '' },
    USDJPY: { entry: '', sl: '' },
    EURUSD: { entry: '', sl: '' },
    GBPUSD: { entry: '', sl: '' },
  },
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(defaultState),
      ...parsed,
      symbolInputs: {
        ...structuredClone(defaultState.symbolInputs),
        ...(parsed.symbolInputs || {}),
      },
    };
  } catch {
    return structuredClone(defaultState);
  }
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // プライベートブラウズ等で保存不可の場合は無視
  }
}

const state = loadState();
let lastCalcResult = null;
let toastTimer = null;

// DOM要素の参照
const els = {
  headerUsdJpy: document.getElementById('headerUsdJpy'),
  rateStatusDot: document.getElementById('rateStatusDot'),
  ratePillBtn: document.getElementById('ratePillBtn'),
  settingsBtn: document.getElementById('settingsBtn'),

  equityControl: document.getElementById('equityControl'),
  riskControl: document.getElementById('riskControl'),
  allowedRiskDisplay: document.getElementById('allowedRiskDisplay'),

  symbolControl: document.getElementById('symbolControl'),
  symbolSpecHint: document.getElementById('symbolSpecHint'),
  jp225UnitBar: document.getElementById('jp225UnitBar'),
  jp225QuickControl: document.getElementById('jp225QuickControl'),

  directionBadge: document.getElementById('directionBadge'),
  slWidthText: document.getElementById('slWidthText'),
  clearPricesBtn: document.getElementById('clearPricesBtn'),
  entryInput: document.getElementById('entryInput'),
  slInput: document.getElementById('slInput'),
  rrControl: document.getElementById('rrControl'),

  emptyState: document.getElementById('emptyState'),
  emptyStateMsg: document.getElementById('emptyStateMsg'),
  calculatedState: document.getElementById('calculatedState'),
  minLotWarning: document.getElementById('minLotWarning'),
  minLotLossSpan: document.getElementById('minLotLossSpan'),

  lotResult: document.getElementById('lotResult'),
  actualRiskSub: document.getElementById('actualRiskSub'),
  tpRrBadge: document.getElementById('tpRrBadge'),
  tpPriceResult: document.getElementById('tpPriceResult'),
  expectedProfitSub: document.getElementById('expectedProfitSub'),
  altRrLabel: document.getElementById('altRrLabel'),
  altTpValue: document.getElementById('altTpValue'),
  altTpProfit: document.getElementById('altTpProfit'),

  settingsModal: document.getElementById('settingsModal'),
  closeModalBtn: document.getElementById('closeModalBtn'),
  manualUsdJpyInput: document.getElementById('manualUsdJpyInput'),
  refreshRateBtn: document.getElementById('refreshRateBtn'),
  applyRateBtn: document.getElementById('applyRateBtn'),
  rateSourceText: document.getElementById('rateSourceText'),
  modalJp225Control: document.getElementById('modalJp225Control'),
  roundingControl: document.getElementById('roundingControl'),
  toast: document.getElementById('toast'),
};

function formatJPY(amount) {
  return '¥' + Math.round(amount).toLocaleString('ja-JP');
}

function formatPrice(price, symbol) {
  if (!Number.isFinite(price)) return '----';
  if (symbol.id === 'JP225') {
    // 整数の場合は小数なし、端数がある場合のみ小数第1位まで表示
    return Number.isInteger(price) ? String(price) : price.toFixed(1);
  }
  return price.toFixed(symbol.decimals);
}

function normalizeNumericInput(str) {
  if (!str) return '';
  // 全角数字・ピリオド・カンマを半角に正規化
  return str
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/．/g, '.')
    .replace(/,/g, '')
    .replace(/[^0-9.]/g, '');
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 1800);
}

async function copyText(value, label) {
  if (!value) return;
  try {
    await navigator.clipboard.writeText(String(value));
    showToast(`${label}をコピーしました: ${value}`);
  } catch {
    // フォールバック
    const ta = document.createElement('textarea');
    ta.value = String(value);
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    showToast(`${label}をコピーしました: ${value}`);
  }
}

// 最新のドル円レートを自動取得
async function fetchLiveUsdJpy(force = false) {
  if (state.rateMode === 'manual' && !force) {
    renderHeaderRate();
    return;
  }

  const endpoints = [
    {
      url: 'https://open.er-api.com/v6/latest/USD',
      extract: (data) => data?.rates?.JPY,
    },
    {
      url: 'https://api.frankfurter.app/latest?from=USD&to=JPY',
      extract: (data) => data?.rates?.JPY,
    },
  ];

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep.url, { cache: 'no-store' });
      if (!res.ok) continue;
      const data = await res.json();
      const jpy = Number(ep.extract(data));
      if (Number.isFinite(jpy) && jpy > 50 && jpy < 400) {
        state.usdJpyRate = Math.round(jpy * 100) / 100;
        state.rateMode = 'auto';
        state.rateUpdatedAt = new Date().toLocaleTimeString('ja-JP', {
          hour: '2-digit',
          minute: '2-digit',
        });
        saveState();
        renderAll();
        if (force) {
          showToast(`最新USD/JPYを取得しました: ${state.usdJpyRate.toFixed(2)}`);
        }
        return;
      }
    } catch {
      // 次のエンドポイントまたはキャッシュへフォールバック
    }
  }

  if (force) {
    showToast('オフラインのため保存済みレートを使用します');
  }
  renderHeaderRate();
}

function renderHeaderRate() {
  els.headerUsdJpy.textContent = state.usdJpyRate.toFixed(2);
  els.manualUsdJpyInput.value = state.usdJpyRate.toFixed(2);

  els.rateStatusDot.classList.remove('live', 'manual');
  if (state.rateMode === 'manual') {
    els.rateStatusDot.classList.add('manual');
    els.rateSourceText.textContent = `手動設定レート (${state.usdJpyRate.toFixed(2)}円) を使用中`;
  } else if (state.rateUpdatedAt) {
    els.rateStatusDot.classList.add('live');
    els.rateSourceText.textContent = `自動取得レート (${state.rateUpdatedAt} 更新)`;
  } else {
    els.rateSourceText.textContent = `初期レート (${state.usdJpyRate.toFixed(2)}円)`;
  }
}

function syncActiveButtons(container, attrName, currentValue) {
  container.querySelectorAll('button').forEach((btn) => {
    const isMatch = String(btn.dataset[attrName]) === String(currentValue);
    btn.classList.toggle('active', isMatch);
  });
}

function renderSymbolHint() {
  const sym = SYMBOLS[state.symbolId];
  if (state.symbolId === 'XAUUSD') {
    els.symbolSpecHint.textContent = `1Lot = 100oz (換算 ${state.usdJpyRate.toFixed(2)}円)`;
  } else if (state.symbolId === 'JP225') {
    els.symbolSpecHint.textContent = `1Lot = ${state.jp225ContractSize}枚 (1円変動=${state.jp225ContractSize}円)`;
  } else if (state.symbolId === 'USDJPY') {
    els.symbolSpecHint.textContent = '1Lot = 100,000通貨';
  } else {
    els.symbolSpecHint.textContent = `1Lot = 10万通貨 (換算 ${state.usdJpyRate.toFixed(2)}円)`;
  }

  els.jp225UnitBar.classList.toggle('hidden', state.symbolId !== 'JP225');
}

function renderCalculation() {
  const sym = SYMBOLS[state.symbolId];
  const allowedRiskJPY = Math.round(state.equityJPY * (state.riskPercent / 100));
  els.allowedRiskDisplay.textContent = `${formatJPY(allowedRiskJPY)} (${state.riskPercent}%)`;

  const entryStr = state.symbolInputs[state.symbolId]?.entry ?? '';
  const slStr = state.symbolInputs[state.symbolId]?.sl ?? '';

  const entryPrice = entryStr === '' ? NaN : Number(entryStr);
  const stopLossPrice = slStr === '' ? NaN : Number(slStr);

  const customContractSize =
    state.symbolId === 'JP225' ? state.jp225ContractSize : undefined;

  const result = calculatePosition({
    symbolId: state.symbolId,
    equityJPY: state.equityJPY,
    riskPercent: state.riskPercent,
    entryPrice,
    stopLossPrice,
    riskReward: state.riskReward,
    usdJpyRate: state.usdJpyRate,
    customContractSize,
    lotRounding: state.lotRounding,
  });

  lastCalcResult = result;

  if (!result.valid) {
    els.calculatedState.classList.add('hidden');
    els.emptyState.classList.remove('hidden');
    els.directionBadge.className = 'dir-badge neutral';
    els.directionBadge.textContent = '価格を入力';
    els.slWidthText.textContent = 'SL幅: --';

    if (result.reason === 'SAME_PRICE') {
      els.emptyStateMsg.textContent =
        'エントリー値と異なる損切り値（SL）を入力してください';
    } else {
      els.emptyStateMsg.textContent =
        'エントリー値と損切り値を入力すると、適正ロットと利確値（TP）が自動計算されます';
    }
    return;
  }

  // 売買方向バッジ＆SL幅
  if (result.direction === 'BUY') {
    els.directionBadge.className = 'dir-badge buy';
    els.directionBadge.textContent = '買い (BUY)';
  } else {
    els.directionBadge.className = 'dir-badge sell';
    els.directionBadge.textContent = '売り (SELL)';
  }

  if (state.symbolId === 'XAUUSD') {
    els.slWidthText.textContent = `SL幅: $${result.slDistance.toFixed(2)} (${result.slPips} pips)`;
  } else if (state.symbolId === 'JP225') {
    els.slWidthText.textContent = `SL幅: ${result.slPips} 円`;
  } else {
    els.slWidthText.textContent = `SL幅: ${result.slPips} pips`;
  }

  // 結果表示の切り替え
  els.emptyState.classList.add('hidden');
  els.calculatedState.classList.remove('hidden');

  if (result.isBelowMinLot) {
    els.minLotWarning.classList.remove('hidden');
    els.minLotLossSpan.textContent = formatJPY(result.minLotLossJPY);
  } else {
    els.minLotWarning.classList.add('hidden');
  }

  els.lotResult.textContent = result.lots.toFixed(2);
  els.actualRiskSub.textContent = `実効損失: -${formatJPY(result.actualRiskJPY)} (${result.actualRiskPercent}%)`;

  const tp = result.selectedTP;
  els.tpRrBadge.textContent = `1:${state.riskReward}`;
  els.tpPriceResult.textContent = formatPrice(tp.tpPrice, sym);

  const tpWidthLabel =
    state.symbolId === 'JP225' ? `+${tp.tpPips}円幅` : `+${tp.tpPips} pips`;
  els.expectedProfitSub.textContent = `想定利益: +${formatJPY(tp.expectedProfitJPY)} (${tpWidthLabel})`;

  // もう一方のRRの参考値を下段に表示
  const altKey = state.riskReward === 1.5 ? '2' : '1.5';
  const altTp = result.tpTargets[altKey];
  els.altRrLabel.textContent = `参考 1:${altKey} TP`;
  els.altTpValue.textContent = formatPrice(altTp.tpPrice, sym);
  els.altTpProfit.textContent = `(+${formatJPY(altTp.expectedProfitJPY)})`;
}

function renderAll(syncInputs = false) {
  syncActiveButtons(els.equityControl, 'equity', state.equityJPY);
  syncActiveButtons(els.riskControl, 'risk', state.riskPercent);
  syncActiveButtons(els.symbolControl, 'symbol', state.symbolId);
  syncActiveButtons(els.rrControl, 'rr', state.riskReward);
  syncActiveButtons(els.jp225QuickControl, 'jp225', state.jp225ContractSize);
  syncActiveButtons(els.modalJp225Control, 'jp225', state.jp225ContractSize);
  syncActiveButtons(els.roundingControl, 'rounding', state.lotRounding);

  const sym = SYMBOLS[state.symbolId];
  els.entryInput.placeholder = sym.placeholderEntry;
  els.slInput.placeholder = sym.placeholderSL;

  if (syncInputs) {
    els.entryInput.value = state.symbolInputs[state.symbolId]?.entry ?? '';
    els.slInput.value = state.symbolInputs[state.symbolId]?.sl ?? '';
  }

  renderHeaderRate();
  renderSymbolHint();
  renderCalculation();
}

// イベントリスナー登録
els.equityControl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-equity]');
  if (!btn) return;
  state.equityJPY = Number(btn.dataset.equity);
  saveState();
  renderAll();
});

els.riskControl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-risk]');
  if (!btn) return;
  state.riskPercent = Number(btn.dataset.risk);
  saveState();
  renderAll();
});

els.symbolControl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-symbol]');
  if (!btn) return;
  state.symbolId = btn.dataset.symbol;
  saveState();
  renderAll(true);
});

els.rrControl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-rr]');
  if (!btn) return;
  state.riskReward = Number(btn.dataset.rr);
  saveState();
  renderAll();
});

function handleJp225UnitChange(e) {
  const btn = e.target.closest('button[data-jp225]');
  if (!btn) return;
  state.jp225ContractSize = Number(btn.dataset.jp225);
  saveState();
  renderAll();
}

els.jp225QuickControl.addEventListener('click', handleJp225UnitChange);
els.modalJp225Control.addEventListener('click', handleJp225UnitChange);

els.roundingControl.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-rounding]');
  if (!btn) return;
  state.lotRounding = btn.dataset.rounding;
  saveState();
  renderAll();
});

els.entryInput.addEventListener('input', () => {
  const cleaned = normalizeNumericInput(els.entryInput.value);
  if (els.entryInput.value !== cleaned) {
    els.entryInput.value = cleaned;
  }
  state.symbolInputs[state.symbolId].entry = cleaned;
  saveState();
  renderCalculation();
});

els.slInput.addEventListener('input', () => {
  const cleaned = normalizeNumericInput(els.slInput.value);
  if (els.slInput.value !== cleaned) {
    els.slInput.value = cleaned;
  }
  state.symbolInputs[state.symbolId].sl = cleaned;
  saveState();
  renderCalculation();
});

els.clearPricesBtn.addEventListener('click', () => {
  state.symbolInputs[state.symbolId] = { entry: '', sl: '' };
  els.entryInput.value = '';
  els.slInput.value = '';
  saveState();
  renderCalculation();
  els.entryInput.focus();
});

// コピーボタン（Lot / TP / SL）
document.addEventListener('click', (e) => {
  const copyBtn = e.target.closest('[data-copy-target]');
  if (!copyBtn || !lastCalcResult?.valid) return;

  const target = copyBtn.dataset.copyTarget;
  const sym = SYMBOLS[state.symbolId];
  if (target === 'lot') {
    copyText(lastCalcResult.lots.toFixed(2), 'ロット数');
  } else if (target === 'tp') {
    copyText(formatPrice(lastCalcResult.selectedTP.tpPrice, sym), '利確値(TP)');
  } else if (target === 'sl') {
    copyText(formatPrice(lastCalcResult.stopLossPrice, sym), '損切り値(SL)');
  }
});

// 設定モーダル開閉
function openModal() {
  renderHeaderRate();
  els.settingsModal.classList.remove('hidden');
}

function closeModal() {
  els.settingsModal.classList.add('hidden');
}

els.ratePillBtn.addEventListener('click', openModal);
els.settingsBtn.addEventListener('click', openModal);
els.closeModalBtn.addEventListener('click', closeModal);
els.settingsModal.addEventListener('click', (e) => {
  if (e.target === els.settingsModal) closeModal();
});

els.refreshRateBtn.addEventListener('click', () => {
  fetchLiveUsdJpy(true);
});

els.applyRateBtn.addEventListener('click', () => {
  const val = Number(normalizeNumericInput(els.manualUsdJpyInput.value));
  if (!Number.isFinite(val) || val <= 0) {
    showToast('有効なドル円レートを入力してください');
    return;
  }
  state.usdJpyRate = Math.round(val * 100) / 100;
  state.rateMode = 'manual';
  saveState();
  renderAll();
  showToast(`ドル円レートを ${state.usdJpyRate.toFixed(2)}円 に設定しました`);
});

// Service Worker登録（オフライン対応PWA）
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// 初期描画＆為替取得
renderAll(true);
fetchLiveUsdJpy(false);
