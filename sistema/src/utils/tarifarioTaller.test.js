import test from 'node:test'
import assert from 'node:assert/strict'
import {SHEET_M2,rate,sanitizePrices,acrylicRate,calcAcrylic} from './tarifarioTaller.js'
const v=sanitizePrices({acrilico3Costo:10000,acrilico3Venta:30000,acrilico5Costo:20000,acrilico5Venta:50000,corte:100,grabado:200,unknown:99})
test('sheet area and markup',()=>{assert.ok(Math.abs(SHEET_M2-2.986568)<1e-9);assert.equal(acrylicRate(v,3).gain,20000);assert.equal(acrylicRate(v,5).saleM2,50000/SHEET_M2)})
test('proportional pricing with independent minute rates and tax',()=>{const r=calcAcrylic({width:30,height:30,quantity:2,cut:2,engrave:3,thickness:3},v);assert.equal(r.area,.18);assert.equal(r.material,Math.round(.18*30000/SHEET_M2));assert.equal(r.cutTotal,200);assert.equal(r.engravingTotal,600);assert.equal(r.iva,Math.round(r.net*.19));assert.equal(r.total,r.net+r.iva)})
test('missing rates and oversized pieces are not priced',()=>{assert.equal(rate(''),null);assert.equal(rate(-1),null);assert.equal(v.unknown,undefined);assert.ok(calcAcrylic({width:300,height:10,quantity:1,cut:0,engrave:0,thickness:3},v).error);assert.ok(calcAcrylic({width:30,height:30,quantity:1,cut:1,engrave:0,thickness:3},{acrilico3Venta:30000}).error)})
