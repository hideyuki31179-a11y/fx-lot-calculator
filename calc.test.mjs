import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePosition } from './calc.mjs';

test('USDJPY 買い: 500万・リスク1% (5万円)・SL幅50pips -> 1.00 Lot, TP 1:1.5 & 1:2', () => {
  const res = calculatePosition({
    symbolId: 'USDJPY',
    equityJPY: 5_000_000,
    riskPercent: 1.0,
    entryPrice: 150.0,
    stopLossPrice: 149.5,
    riskReward: 1.5,
    usdJpyRate: 150.0,
  });

  assert.equal(res.valid, true);
  assert.equal(res.direction, 'BUY');
  assert.equal(res.allowedRiskJPY, 50_000);
  assert.equal(res.slPips, 50);
  assert.equal(res.lots, 1.0);
  assert.equal(res.actualRiskJPY, 50_000);
  assert.equal(res.selectedTP.tpPrice, 150.75);
  assert.equal(res.selectedTP.expectedProfitJPY, 75_000);
  assert.equal(res.tpTargets['2'].tpPrice, 151.0);
  assert.equal(res.tpTargets['2'].expectedProfitJPY, 100_000);
});

test('USDJPY 売り: 500万・リスク0.5% (2.5万円)・SL幅25pips -> 1.00 Lot, RR 1:2', () => {
  const res = calculatePosition({
    symbolId: 'USDJPY',
    equityJPY: 5_000_000,
    riskPercent: 0.5,
    entryPrice: 154.0,
    stopLossPrice: 154.25,
    riskReward: 2.0,
    usdJpyRate: 154.0,
  });

  assert.equal(res.valid, true);
  assert.equal(res.direction, 'SELL');
  assert.equal(res.allowedRiskJPY, 25_000);
  assert.equal(res.lots, 1.0);
  assert.equal(res.selectedTP.tpPrice, 153.5);
  assert.equal(res.selectedTP.expectedProfitJPY, 50_000);
});

test('XAUUSD (ゴールド) 買い: 200万・リスク1% (2万円)・SL幅$5.00・USDJPY=155 -> 0.25 Lot', () => {
  // 1ロット(100oz)で$5逆行 = $500 = 77,500円。20,000 / 77,500 = 0.25806... -> 切り捨て 0.25 Lot
  const res = calculatePosition({
    symbolId: 'XAUUSD',
    equityJPY: 2_000_000,
    riskPercent: 1.0,
    entryPrice: 2650.0,
    stopLossPrice: 2645.0,
    riskReward: 1.5,
    usdJpyRate: 155.0,
  });

  assert.equal(res.valid, true);
  assert.equal(res.direction, 'BUY');
  assert.equal(res.allowedRiskJPY, 20_000);
  assert.equal(res.slPips, 50.0);
  assert.equal(res.lots, 0.25);
  assert.equal(res.actualRiskJPY, 19_375); // 0.25 * 77,500 = 19,375 <= 20,000
  assert.equal(res.selectedTP.tpPrice, 2657.5);
  assert.equal(res.tpTargets['2'].tpPrice, 2660.0);
});

test('JP225 (日経225) 売り: 2000万・リスク0.5% (10万円)・SL幅200円・1枚仕様 -> 500.00 Lot', () => {
  const res = calculatePosition({
    symbolId: 'JP225',
    equityJPY: 20_000_000,
    riskPercent: 0.5,
    entryPrice: 38500,
    stopLossPrice: 38700,
    riskReward: 2.0,
    usdJpyRate: 155.0,
    customContractSize: 1,
  });

  assert.equal(res.valid, true);
  assert.equal(res.direction, 'SELL');
  assert.equal(res.allowedRiskJPY, 100_000);
  assert.equal(res.lots, 500.0);
  assert.equal(res.selectedTP.tpPrice, 38100);
  assert.equal(res.selectedTP.expectedProfitJPY, 200_000);
});

test('EURUSD & GBPUSD: USD建て通貨ペアの円換算ロット・TP小数第5位検証', () => {
  const eur = calculatePosition({
    symbolId: 'EURUSD',
    equityJPY: 5_000_000,
    riskPercent: 1.0,
    entryPrice: 1.05500,
    stopLossPrice: 1.05300, // 20 pips = $200/lot = 31,000円/lot (@155)
    riskReward: 1.5,
    usdJpyRate: 155.0,
  });
  assert.equal(eur.valid, true);
  assert.equal(eur.slPips, 20.0);
  assert.equal(eur.lots, 1.61); // 50,000 / 31,000 = 1.6129 -> 1.61
  assert.equal(eur.selectedTP.tpPrice, 1.058);

  const gbp = calculatePosition({
    symbolId: 'GBPUSD',
    equityJPY: 5_000_000,
    riskPercent: 0.5, // 25,000円
    entryPrice: 1.26500,
    stopLossPrice: 1.26750, // SELL 25 pips = $250/lot = 38,750円/lot (@155)
    riskReward: 2.0,
    usdJpyRate: 155.0,
  });
  assert.equal(gbp.valid, true);
  assert.equal(gbp.direction, 'SELL');
  assert.equal(gbp.lots, 0.64); // 25,000 / 38,750 = 0.6451 -> 0.64
  assert.equal(gbp.selectedTP.tpPrice, 1.26);
});
