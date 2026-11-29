/**
 * FX / CFD ロット＆リスクリワード計算エンジン
 * 対応銘柄: XAUUSD (ゴールド), JP225 (日経225), USDJPY (ドル円), EURUSD (ユーロドル), GBPUSD (ポンドドル)
 */

export const EQUITIES = [
  { value: 2_000_000, label: '200万', fullLabel: '2,000,000円' },
  { value: 5_000_000, label: '500万', fullLabel: '5,000,000円' },
  { value: 20_000_000, label: '2,000万', fullLabel: '20,000,000円' },
];

export const RISKS = [
  { value: 0.5, label: '0.5%' },
  { value: 1.0, label: '1%' },
];

export const RISK_REWARDS = [
  { value: 1.5, label: '1 : 1.5' },
  { value: 2.0, label: '1 : 2' },
];

export const SYMBOLS = {
  XAUUSD: {
    id: 'XAUUSD',
    name: 'ゴールド',
    code: 'XAUUSD',
    quoteCurrency: 'USD',
    defaultContractSize: 100, // 1ロット = 100トロイオンス
    decimals: 2,
    pipSize: 0.1, // 0.10ドル = 1pip表記
    unitName: 'pips',
    placeholderEntry: '2650.00',
    placeholderSL: '2642.00',
    step: '0.01',
  },
  JP225: {
    id: 'JP225',
    name: '日経225',
    code: 'JP225',
    quoteCurrency: 'JPY',
    defaultContractSize: 1, // Fintokei標準: 1ロット = 1枚（設定で1/10/100切替可）
    decimals: 1,
    pipSize: 1, // 1円 = 1pt
    unitName: '円幅',
    placeholderEntry: '38500',
    placeholderSL: '38350',
    step: '1',
  },
  USDJPY: {
    id: 'USDJPY',
    name: 'ドル円',
    code: 'USDJPY',
    quoteCurrency: 'JPY',
    defaultContractSize: 100_000, // 1ロット = 10万通貨
    decimals: 3,
    pipSize: 0.01, // 0.01円 = 1pip
    unitName: 'pips',
    placeholderEntry: '154.500',
    placeholderSL: '154.100',
    step: '0.001',
  },
  EURUSD: {
    id: 'EURUSD',
    name: 'ユーロドル',
    code: 'EURUSD',
    quoteCurrency: 'USD',
    defaultContractSize: 100_000, // 1ロット = 10万通貨
    decimals: 5,
    pipSize: 0.0001, // 0.0001ドル = 1pip
    unitName: 'pips',
    placeholderEntry: '1.05500',
    placeholderSL: '1.05250',
    step: '0.00001',
  },
  GBPUSD: {
    id: 'GBPUSD',
    name: 'ポンドドル',
    code: 'GBPUSD',
    quoteCurrency: 'USD',
    defaultContractSize: 100_000, // 1ロット = 10万通貨
    decimals: 5,
    pipSize: 0.0001, // 0.0001ドル = 1pip
    unitName: 'pips',
    placeholderEntry: '1.26500',
    placeholderSL: '1.26200',
    step: '0.00001',
  },
};

/**
 * 浮動小数点誤差を吸収して指定小数桁で丸める
 */
export function roundToDecimals(num, decimals) {
  const factor = Math.pow(10, decimals);
  return Math.round((num + Number.EPSILON) * factor) / factor;
}

/**
 * ロットおよび利確・損益を計算する純粋関数
 * @param {Object} params
 * @param {string} params.symbolId - 'XAUUSD' | 'JP225' | 'USDJPY' | 'EURUSD' | 'GBPUSD'
 * @param {number} params.equityJPY - 証拠金（円）
 * @param {number} params.riskPercent - リスク率（% 例: 0.5 または 1.0）
 * @param {number} params.entryPrice - エントリー価格
 * @param {number} params.stopLossPrice - 損切り価格
 * @param {number} params.riskReward - リスクリワード比率（例: 1.5 または 2.0）
 * @param {number} params.usdJpyRate - ドル円換算レート（USD決済銘柄で使用）
 * @param {number} [params.customContractSize] - カスタム契約サイズ（JP225の1/10/100枚切替用など）
 * @param {'floor'|'round'} [params.lotRounding='floor'] - 0.01ロット単位の丸め方法（floor=リスク上限厳守の切り捨て）
 * @returns {Object} 計算結果
 */
export function calculatePosition({
  symbolId,
  equityJPY,
  riskPercent,
  entryPrice,
  stopLossPrice,
  riskReward,
  usdJpyRate,
  customContractSize,
  lotRounding = 'floor',
}) {
  const symbol = SYMBOLS[symbolId];
  if (!symbol) {
    return { valid: false, reason: 'INVALID_SYMBOL' };
  }

  const allowedRiskJPY = Math.round(equityJPY * (riskPercent / 100));

  if (
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(stopLossPrice) ||
    entryPrice <= 0 ||
    stopLossPrice <= 0
  ) {
    return {
      valid: false,
      reason: 'EMPTY_OR_INVALID_PRICE',
      allowedRiskJPY,
    };
  }

  if (entryPrice === stopLossPrice) {
    return {
      valid: false,
      reason: 'SAME_PRICE',
      allowedRiskJPY,
    };
  }

  const isQuoteUSD = symbol.quoteCurrency === 'USD';
  const effectiveUsdJpy =
    symbolId === 'USDJPY' ? entryPrice : usdJpyRate;

  if (isQuoteUSD && (!Number.isFinite(effectiveUsdJpy) || effectiveUsdJpy <= 0)) {
    return {
      valid: false,
      reason: 'INVALID_USDJPY_RATE',
      allowedRiskJPY,
    };
  }

  const direction = entryPrice > stopLossPrice ? 'BUY' : 'SELL';
  const slDistance = Math.abs(entryPrice - stopLossPrice);
  const slPips = roundToDecimals(slDistance / symbol.pipSize, 1);

  const contractSize =
    Number.isFinite(customContractSize) && customContractSize > 0
      ? customContractSize
      : symbol.defaultContractSize;

  // 1.00ロットあたりの損切り損失額（円）
  const lossPerOneLotInQuote = slDistance * contractSize;
  const lossPerOneLotJPY = isQuoteUSD
    ? lossPerOneLotInQuote * effectiveUsdJpy
    : lossPerOneLotInQuote;

  // 理想ロット数
  const rawLots = allowedRiskJPY / lossPerOneLotJPY;

  // 0.01ロット単位に丸める（浮動小数点の微小誤差 1e-9 を補正）
  const lots =
    lotRounding === 'round'
      ? Math.round(rawLots * 100) / 100
      : Math.floor((rawLots + 1e-9) * 100) / 100;

  const minLotLossJPY = Math.round(lossPerOneLotJPY * 0.01);
  const isBelowMinLot = lots < 0.01;

  // 実効リスク額（0.01ロット未満の場合は0.01ロット発注時の参考値も保持）
  const actualRiskJPY = Math.round(lots * lossPerOneLotJPY);
  const actualRiskPercent = roundToDecimals((actualRiskJPY / equityJPY) * 100, 2);

  // 利確価格（TP）の算出（1:1.5 と 1:2 の両方＋選択中RR）
  const calcTP = (rr) => {
    const tpDistance = slDistance * rr;
    const tpPriceRaw =
      direction === 'BUY'
        ? entryPrice + tpDistance
        : entryPrice - tpDistance;
    const tpPrice = roundToDecimals(tpPriceRaw, symbol.decimals);
    const tpPips = roundToDecimals(tpDistance / symbol.pipSize, 1);
    const expectedProfitJPY = Math.round(lots * lossPerOneLotJPY * rr);
    const expectedProfitPercent = roundToDecimals(
      (expectedProfitJPY / equityJPY) * 100,
      2
    );
    return {
      rr,
      tpPrice,
      tpDistance: roundToDecimals(tpDistance, symbol.decimals),
      tpPips,
      expectedProfitJPY,
      expectedProfitPercent,
    };
  };

  const selectedTP = calcTP(riskReward);
  const tpTargets = {
    '1.5': calcTP(1.5),
    '2': calcTP(2.0),
  };

  return {
    valid: true,
    symbol,
    contractSize,
    direction,
    entryPrice,
    stopLossPrice,
    slDistance: roundToDecimals(slDistance, symbol.decimals),
    slPips,
    allowedRiskJPY,
    lossPerOneLotJPY,
    rawLots: roundToDecimals(rawLots, 4),
    lots,
    isBelowMinLot,
    minLotLossJPY,
    actualRiskJPY,
    actualRiskPercent,
    selectedTP,
    tpTargets,
    usedUsdJpyRate: isQuoteUSD ? effectiveUsdJpy : null,
  };
}
