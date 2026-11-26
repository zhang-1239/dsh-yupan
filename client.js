/**
 * Browser half of the 预判 (forecast journal) bundle.
 *
 * Registers the global panel and the light due-reminder under the composer.
 * All records and bars come from this bundle's Host routes, which keep a local
 * SQLite database; nothing here asks a market-data service for anything.
 */
window.__ModuleLoader__.load({
  id: '@zhangxij/dsh-yupan',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback, useContext, createContext } = React

    const NS = 'yupan'
    const PANEL_ID = 'yupan'
    const API = '/yupan'
    const DICTIONARIES = {
      en: { panel: 'Forecast journal' },
      zh: { panel: '预判' },
    }

    const STATUS = {
      drawing: { label: '待画', tone: 'warn' },
      awaiting: { label: '待揭晓', tone: 'brand' },
      due: { label: '待填实际值', tone: 'error' },
      done: { label: '已完成', tone: 'success' },
    }
    const STATUS_FILTERS = [
      ['all', '全部'],
      ['drawing', '待画'],
      ['awaiting', '待揭晓'],
      ['due', '待填实际值'],
      ['done', '已完成'],
    ]
    const MODES = { blind: '回放挑战', future: '未来预测' }
    const FIELD_LABELS = { open: '开盘', high: '最高', low: '最低', close: '收盘' }
    const FIELDS = ['open', 'high', 'low', 'close']

    const CSS = `
.yp {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
}
.yp *, .yp *::before, .yp *::after { box-sizing: border-box; }
.yp__scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
.yp__inner { width: min(1040px, 100%); margin: 0 auto; padding: 0 24px 48px; }
.yp__header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding: 28px 24px 14px;
  flex: 0 0 auto;
}
html[data-platform='darwin'] .yp__header { padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px)); }
.yp__title { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: -0.01em; }
.yp__subtitle { margin: 5px 0 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.yp__header-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
.yp__compliance {
  flex: 0 0 auto;
  padding: 10px 24px 16px;
  text-align: center;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.yp__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 2px 0 14px;
}
.yp__chips { display: flex; flex-wrap: wrap; gap: 6px; }
.yp__chip {
  height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}
.yp__chip:hover { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.yp__chip--active {
  border-color: var(--dsw-alias-brand-primary);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent);
  color: var(--dsw-alias-brand-primary);
}
.yp__chip-count { margin-left: 5px; font-variant-numeric: tabular-nums; opacity: .75; }
.yp__spacer { flex: 1 1 auto; }
.yp__btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
.yp__btn:hover { background: var(--dsw-alias-bg-layer-1); }
.yp__btn:focus-visible, .yp__input:focus-visible, .yp__select:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.yp__btn:disabled { opacity: .45; cursor: not-allowed; }
.yp__btn--primary {
  background: var(--dsw-alias-brand-primary);
  border-color: var(--dsw-alias-brand-primary);
  color: #fff;
}
.yp__btn--primary:hover { filter: brightness(1.05); background: var(--dsw-alias-brand-primary); }
.yp__btn--ghost { border-color: transparent; background: transparent; color: var(--dsw-alias-label-secondary); }
.yp__btn--ghost:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-1); }
.yp__btn--danger { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 40%, transparent); }
.yp__btn--small { height: 26px; padding: 0 9px; font-size: 12px; }
.yp__input, .yp__select, .yp__textarea {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-secondary) 38%, var(--dsw-alias-border-l1));
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
}
.yp__textarea { height: auto; min-height: 64px; padding: 8px 9px; resize: vertical; line-height: 1.55; }
.yp__select { appearance: auto; }
.yp__field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.yp__label { font-size: 11px; color: var(--dsw-alias-label-secondary); font-weight: 500; }
.yp__hint { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.yp__error {
  padding: 8px 11px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent);
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 1.55;
}
.yp__error--inline { padding: 6px 9px; }
.yp__badge {
  display: inline-flex;
  align-items: center;
  height: 21px;
  padding: 0 8px;
  border-radius: 11px;
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}
.yp__badge--warn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
.yp__badge--brand { color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); }
.yp__badge--error { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
.yp__badge--success { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }
.yp__badge--muted { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
.yp__list { display: flex; flex-direction: column; gap: 8px; }
.yp__quick { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 2px 0 16px; }
.yp__quick-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 15px 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 13px;
  background: var(--dsw-alias-bg-layer-1);
  min-width: 0;
}
.yp__quick-card--future {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 38%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-1));
  cursor: pointer;
}
.yp__quick-card--future:hover { border-color: var(--dsw-alias-brand-primary); }
.yp__quick-card--future:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.yp__quick-kicker { font-size: 10px; letter-spacing: .04em; color: var(--dsw-alias-label-secondary); text-transform: uppercase; }
.yp__quick-title { font-size: 16px; font-weight: 600; }
.yp__quick-desc { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); min-height: 38px; }
.yp__quick-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 2px; }
.yp__card {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 13px 16px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 12px;
  background: var(--dsw-alias-bg-base);
  cursor: pointer;
  text-align: left;
  color: inherit;
  font: inherit;
  transition: border-color .12s ease, background .12s ease;
}
.yp__card:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); }
.yp__card:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.yp__card-main { flex: 1 1 auto; min-width: 0; }
.yp__card-title { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.yp__symbol { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }
.yp__card-meta { margin-top: 4px; font-size: 11px; color: var(--dsw-alias-label-secondary); display: flex; flex-wrap: wrap; gap: 4px 10px; }
.yp__reason { margin-top: 5px; font-size: 12px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.yp__card-preview { flex: 0 0 132px; font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.yp__ohlc { display: flex; gap: 6px; justify-content: flex-end; }
.yp__ohlc span { white-space: nowrap; }
.yp__card-side { flex: 0 0 130px; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.yp__card-actions { display: flex; gap: 4px; }
.yp__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 56px 20px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 14px;
  text-align: center;
  color: var(--dsw-alias-label-secondary);
}
.yp__empty-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.yp__empty-text { font-size: 12px; line-height: 1.6; max-width: 420px; }
.yp__overlay {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, .42);
}
.yp__modal {
  display: flex;
  flex-direction: column;
  width: min(1120px, 100%);
  max-height: calc(100vh - 48px);
  border-radius: 14px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  box-shadow: 0 24px 80px rgba(0, 0, 0, .28);
  overflow: hidden;
}
.yp__modal--narrow { width: min(620px, 100%); }
.yp__modal--wide { width: min(1180px, 100%); }
.yp__modal-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 18px 20px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  flex: 0 0 auto;
}
.yp__modal-title { margin: 0; font-size: 16px; font-weight: 600; }
.yp__modal-sub { margin: 3px 0 0; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.yp__modal-body { padding: 16px 20px 20px; overflow-y: auto; min-height: 0; }
.yp__modal-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 20px;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  flex: 0 0 auto;
}
.yp__section { display: flex; flex-direction: column; gap: 10px; }
.yp__section + .yp__section { margin-top: 18px; padding-top: 16px; border-top: 1px solid var(--dsw-alias-border-l1); }
.yp__section-title { margin: 0; font-size: 13px; font-weight: 600; }
.yp__grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.yp__grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.yp__setup { display: grid; grid-template-columns: minmax(0, 1fr) 300px; gap: 18px; }
.yp__radio-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.yp__radio-card {
  padding: 10px 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  cursor: pointer;
  background: transparent;
  text-align: left;
  color: inherit;
  font: inherit;
}
.yp__radio-card--active { border-color: var(--dsw-alias-brand-primary); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent); }
.yp__radio-title { font-size: 13px; font-weight: 600; }
.yp__radio-desc { margin-top: 3px; font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary); }
.yp__chart-wrap { position: relative; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.yp__chart { display: block; width: 100%; height: 420px; touch-action: none; cursor: crosshair; }
.yp__chart-legend { display: flex; flex-wrap: wrap; gap: 12px; padding: 7px 12px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 11px; color: var(--dsw-alias-label-secondary); }
.yp__legend-dot { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 5px; vertical-align: -1px; }
.yp__studio { display: grid; grid-template-columns: minmax(0, 1fr) 430px; gap: 14px; }
.yp__side { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.yp__template-row { display: flex; flex-wrap: wrap; gap: 6px; }
.yp__table-wrap { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; overflow: auto; max-height: 268px; }
.yp__table { width: 100%; border-collapse: collapse; font-size: 12px; }
.yp__table th, .yp__table td { padding: 5px 5px; text-align: right; border-bottom: 1px solid var(--dsw-alias-border-l1); white-space: nowrap; }
.yp__table th { font-size: 10px; font-weight: 500; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); position: sticky; top: 0; z-index: 1; }
.yp__table th:first-child, .yp__table td:first-child { text-align: left; }
.yp__table tr:last-child td { border-bottom: none; }
.yp__table tr.yp__row-selected td { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 7%, transparent); }
.yp__num {
  width: 64px;
  height: 30px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-label-secondary) 42%, var(--dsw-alias-border-l1));
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: right;
  transition: border-color .12s ease, background .12s ease, box-shadow .12s ease;
}
.yp__num::placeholder { color: var(--dsw-alias-label-secondary); opacity: 1; }
.yp__num:hover { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-base); }
.yp__num:focus {
  outline: none;
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-base);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 22%, transparent);
}
.yp__num--bad { border-color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 6%, var(--dsw-alias-bg-layer-1)); }
.yp__tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); margin-bottom: 14px; }
.yp__tab {
  height: 32px;
  padding: 0 10px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.yp__tab--active { color: var(--dsw-alias-label-primary); border-bottom-color: var(--dsw-alias-brand-primary); }
.yp__drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 116px;
  padding: 16px;
  border: 1px dashed var(--dsw-alias-border-l2);
  border-radius: 10px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  text-align: center;
  cursor: pointer;
}
.yp__drop:hover { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); }
.yp__preview-table { max-height: 220px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; }
.yp__preview-table table { border-collapse: collapse; font-size: 11px; width: 100%; }
.yp__preview-table th, .yp__preview-table td { padding: 4px 7px; border-bottom: 1px solid var(--dsw-alias-border-l1); text-align: right; white-space: nowrap; }
.yp__preview-table th { position: sticky; top: 0; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-weight: 500; }
.yp__preview-table th:first-child, .yp__preview-table td:first-child { text-align: left; }
.yp__mapping { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.yp__check { display: flex; align-items: flex-start; gap: 8px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.yp__check input { margin-top: 2px; }
.yp__tag { display: inline-flex; align-items: center; height: 21px; padding: 0 8px; border-radius: 11px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 11px; }
.yp__summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.yp__stat { padding: 10px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-base); }
.yp__stat-label { font-size: 10px; color: var(--dsw-alias-label-secondary); }
.yp__stat-value { margin-top: 3px; font-size: 16px; font-weight: 600; font-variant-numeric: tabular-nums; }
.yp__stat-value--up { color: var(--dsw-alias-state-error-primary); }
.yp__stat-value--down { color: var(--dsw-alias-state-success-primary); }
.yp__bias-row { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.yp__bias-label { flex: 0 0 40px; color: var(--dsw-alias-label-secondary); }
.yp__bias-track { position: relative; flex: 1 1 auto; height: 18px; border-radius: 4px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.yp__bias-fill { position: absolute; top: 0; bottom: 0; }
.yp__bias-fill--up { left: 50%; background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, transparent); }
.yp__bias-fill--down { right: 50%; background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent); }
.yp__bias-mid { position: absolute; left: 50%; top: 0; bottom: 0; width: 1px; background: var(--dsw-alias-border-l2); }
.yp__bias-value { flex: 0 0 78px; text-align: right; font-variant-numeric: tabular-nums; }
.yp__tagbar { display: flex; align-items: center; gap: 8px; font-size: 12px; }
.yp__tagbar-track { flex: 1 1 auto; height: 6px; border-radius: 3px; background: var(--dsw-alias-bg-layer-2); overflow: hidden; }
.yp__tagbar-fill { height: 100%; border-radius: 3px; background: var(--dsw-alias-brand-primary); }
.yp__list-plain { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 0; }
.yp__list-plain li { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--dsw-alias-border-l1); font-size: 12px; }
.yp__list-plain li:last-child { border-bottom: none; }
.yp__muted { color: var(--dsw-alias-label-secondary); }
.yp__mono { font-variant-numeric: tabular-nums; }
.yp__row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.yp__row--end { justify-content: flex-end; }
.yp__grow { flex: 1 1 auto; min-width: 0; }
.yp__toast {
  position: fixed;
  left: 50%;
  bottom: 32px;
  transform: translateX(-50%);
  z-index: 1200;
  max-width: min(520px, calc(100vw - 40px));
  padding: 9px 14px;
  border-radius: 9px;
  background: var(--dsw-alias-bg-overlay);
  border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: 0 8px 28px rgba(0, 0, 0, .2);
  font-size: 12px;
  color: var(--dsw-alias-label-primary);
}
.yp__switch { position: relative; width: 34px; height: 20px; flex: 0 0 auto; }
.yp__switch input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
.yp__switch-track { display: block; width: 34px; height: 20px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); transition: background .12s; }
.yp__switch-track::after {
  content: '';
  position: absolute; top: 3px; left: 3px; width: 14px; height: 14px; border-radius: 50%;
  background: var(--dsw-alias-label-secondary); transition: transform .12s, background .12s;
}
.yp__switch input:checked + .yp__switch-track { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 30%, transparent); border-color: var(--dsw-alias-brand-primary); }
.yp__switch input:checked + .yp__switch-track::after { transform: translateX(14px); background: var(--dsw-alias-brand-primary); }
.yp__switch-row { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 4px 0; }
.yp__switch-copy { min-width: 0; }
.yp__switch-title { font-size: 13px; }
.yp__switch-desc { margin-top: 2px; font-size: 11px; color: var(--dsw-alias-label-secondary); line-height: 1.5; }
.yp__dock {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 2px 12px 4px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
}
.yp__dock-link {
  border: none;
  background: transparent;
  padding: 0;
  font: inherit;
  color: var(--dsw-alias-brand-primary);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.yp__dock-close { border: none; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 13px; padding: 0 2px; line-height: 1; }
.yp__dock-close:hover { color: var(--dsw-alias-label-primary); }
.yp__spark { display: block; width: 132px; height: 30px; }
.yp__spark path { fill: none; stroke: var(--dsw-alias-brand-primary); stroke-width: 1.4; }
.yp__spark circle { fill: var(--dsw-alias-brand-primary); }
@media (max-width: 900px) {
  .yp__studio, .yp__setup { grid-template-columns: 1fr; }
  .yp__quick { grid-template-columns: 1fr; }
  .yp__chart { height: 340px; }
  .yp__mapping { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .yp__summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .yp__card { flex-wrap: wrap; }
  .yp__card-preview, .yp__card-side { flex-basis: auto; }
}
@media (max-width: 620px) {
  .yp__header { padding: 20px 16px 10px; }
  .yp__inner { padding: 0 16px 40px; }
  .yp__overlay { padding: 10px; }
  .yp__modal { max-height: calc(100vh - 20px); }
  .yp__grid2, .yp__grid3 { grid-template-columns: 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .yp__card, .yp__btn, .yp__chip { transition: none; }
}
`

    const DOCK_CSS = `
.yp__dock {
  display: flex; align-items: center; justify-content: center; gap: 8px;
  padding: 2px 12px 4px; font-size: 11px; line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
}
.yp__dock-link { border: none; background: transparent; padding: 0; font: inherit; color: var(--dsw-alias-brand-primary); cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.yp__dock-close { border: none; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 13px; padding: 0 2px; line-height: 1; }
.yp__dock-close:hover { color: var(--dsw-alias-label-primary); }
.yp__muted { color: var(--dsw-alias-label-secondary); }
`

    /* --------------------------------------------------------------- utils */

    /**
     * 所有 /yupan 请求都走 DSH 的浏览器连接：DSH 用启动时打印的 URL 换取
     * `dsh-auth-*` 会话 Cookie，同源请求自动携带；桌面壳若暴露
     * `__DSH_TRANSPORT__.fetch`，优先用它。宿主在每个路由逻辑之前调用
     * `ctx.connection.requestRejection(req)` 校验这份凭据，不再依赖裸 fetch。
     */
    function dshFetch(path, init) {
      const target = String(path).startsWith(API) ? String(path) : `${API}${path}`
      const transport = globalThis.__DSH_TRANSPORT__
      if (transport !== undefined && typeof transport.fetch === 'function') {
        return transport.fetch(target, init)
      }
      return fetch(target, { credentials: 'same-origin', ...init })
    }

    async function api(method, path, body) {
      let response
      try {
        response = await dshFetch(path, {
          method,
          headers: body === undefined ? undefined : { 'content-type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      } catch {
        throw Object.assign(new Error('无法连接本机 Harness'), { code: 'network' })
      }
      const text = await response.text()
      let payload = null
      if (text !== '') {
        try {
          payload = JSON.parse(text)
        } catch {
          payload = null
        }
      }
      if (!response.ok) {
        throw Object.assign(new Error(payload?.detail || payload?.error || `HTTP ${response.status}`), {
          code: payload?.error || `http-${response.status}`,
          details: payload?.details,
          status: response.status,
        })
      }
      return payload
    }

    function cx(...values) {
      return values.filter(Boolean).join(' ')
    }

    function money(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      return number.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    }

    function price(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      return number.toFixed(2)
    }

    function signedPct(value) {
      const number = Number(value)
      if (!Number.isFinite(number)) return '—'
      return `${number > 0 ? '+' : ''}${number.toFixed(2)}%`
    }

    function shortDate(value) {
      if (typeof value === 'string') return value.slice(0, 10)
      if (!value) return '—'
      const date = new Date(value)
      const year = date.getFullYear()
      const month = String(date.getMonth() + 1).padStart(2, '0')
      const day = String(date.getDate()).padStart(2, '0')
      return `${year}-${month}-${day}`
    }

    function dateTime(value) {
      if (!value) return '—'
      const date = new Date(value)
      return `${shortDate(date)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    }

    function daysAgo(value) {
      const then = new Date(value).getTime()
      if (!Number.isFinite(then)) return 0
      return Math.max(0, Math.floor((Date.now() - then) / 86400000))
    }

    function todayString() {
      const now = new Date()
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    }

    function normalizeDatePreview(value) {
      if (value === null || value === undefined || String(value).trim() === '') return null
      const text = String(value).trim()
      let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(text)
      if (match !== null) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`
      match = /^(\d{8})$/.exec(text)
      if (match !== null) return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`
      match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(text)
      if (match !== null) {
        const first = Number(match[1])
        const second = Number(match[2])
        return first > 12
          ? `${match[3]}-${String(second).padStart(2, '0')}-${String(first).padStart(2, '0')}`
          : `${match[3]}-${String(first).padStart(2, '0')}-${String(second).padStart(2, '0')}`
      }
      if (typeof value === 'number' && value > 1 && value < 100000) {
        const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000)
        return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`
      }
      return null
    }

    function numberPreview(value) {
      if (value === null || value === undefined) return null
      const text = String(value).trim().replace(/[,\s¥$€£]/g, '')
      if (text === '' || text === '-' || text === '--') return null
      const number = Number(text)
      return Number.isFinite(number) ? number : null
    }

    function isOhlcValid(bar) {
      return FIELDS.every((field) => Number.isFinite(Number(bar[field])))
        && Number(bar.high) >= Math.max(Number(bar.open), Number(bar.close))
        && Number(bar.low) <= Math.min(Number(bar.open), Number(bar.close))
        && Number(bar.low) <= Number(bar.high)
    }

    function cloneBars(bars) {
      return bars.map((bar) => ({ ...bar }))
    }

    function blankFutureBars(count, base = 100) {
      return Array.from({ length: count }, () => ({
        date: '',
        open: base,
        high: base,
        low: base,
        close: base,
      }))
    }

    function futureDatesFor(startDate, count) {
      if (!startDate) return Array.from({ length: count }, () => '')
      const parts = String(startDate).split('-').map(Number)
      if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) {
        return Array.from({ length: count }, () => '')
      }
      const cursor = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
      const dates = []
      while (dates.length < count) {
        const day = cursor.getUTCDay()
        if (day !== 0 && day !== 6) {
          dates.push(`${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}-${String(cursor.getUTCDate()).padStart(2, '0')}`)
        }
        cursor.setUTCDate(cursor.getUTCDate() + 1)
      }
      return dates
    }

    function fileToBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(new Error('文件读取失败'))
        reader.readAsDataURL(file)
      })
    }

    async function downloadFile(path, fallbackName) {
      const response = await dshFetch(path, {})
      if (!response.ok) throw new Error('导出失败')
      const blob = await response.blob()
      const disposition = response.headers.get('content-disposition') ?? ''
      const match = /filename="([^"]+)"/.exec(disposition)
      const name = match ? decodeURIComponent(match[1]) : fallbackName
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    function useThemeTick() {
      const [tick, setTick] = useState(0)
      useEffect(() => {
        if (typeof MutationObserver === 'undefined') return undefined
        const bump = () => setTick((value) => value + 1)
        const observer = new MutationObserver(bump)
        observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] })
        const media = window.matchMedia?.('(prefers-color-scheme: dark)')
        media?.addEventListener?.('change', bump)
        return () => {
          observer.disconnect()
          media?.removeEventListener?.('change', bump)
        }
      }, [])
      return tick
    }

    /* ------------------------------------------------------------- widgets */

    function Badge({ tone, children }) {
      return h('span', { className: cx('yp__badge', `yp__badge--${tone}`) }, children)
    }

    function Field({ label, hint, children }) {
      return h('label', { className: 'yp__field' },
        h('span', { className: 'yp__label' }, label),
        children,
        hint ? h('span', { className: 'yp__hint' }, hint) : null,
      )
    }

    function Switch({ checked, onChange, title, description }) {
      return h('div', { className: 'yp__switch-row' },
        h('div', { className: 'yp__switch-copy' },
          h('div', { className: 'yp__switch-title' }, title),
          description ? h('div', { className: 'yp__switch-desc' }, description) : null,
        ),
        h('label', { className: 'yp__switch' },
          h('input', { type: 'checkbox', checked, onChange: (event) => onChange(event.target.checked), 'aria-label': title }),
          h('span', { className: 'yp__switch-track' }),
        ),
      )
    }

    function Modal({ title, subtitle, onClose, children, footer, width }) {
      useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape') onClose()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [onClose])
      return h('div', { className: 'yp__overlay', onMouseDown: (event) => { if (event.target === event.currentTarget) onClose() } },
        h('div', { className: cx('yp__modal', width === 'wide' && 'yp__modal--wide', width === 'narrow' && 'yp__modal--narrow'), onMouseDown: (event) => event.stopPropagation() },
          h('div', { className: 'yp__modal-head' },
            h('div', null,
              h('h2', { className: 'yp__modal-title' }, title),
              subtitle ? h('p', { className: 'yp__modal-sub' }, subtitle) : null,
            ),
            h('button', { type: 'button', className: 'yp__btn yp__btn--ghost yp__btn--small', onClick: onClose, 'aria-label': '关闭' }, '✕'),
          ),
          h('div', { className: 'yp__modal-body' }, children),
          footer ? h('div', { className: 'yp__modal-foot' }, footer) : null,
        ),
      )
    }

    function NumInput({ value, onCommit, onEnter, invalid, dataCell }) {
      const [text, setText] = useState(Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '')
      useEffect(() => {
        setText(Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '')
      }, [value])
      const commit = (next) => {
        const number = Number(String(next).replace(/,/g, ''))
        if (!Number.isFinite(number)) {
          setText(Number.isFinite(Number(value)) ? Number(value).toFixed(2) : '')
          return
        }
        onCommit(Math.round(number * 100) / 100)
      }
      return h('input', {
        className: cx('yp__num', invalid && 'yp__num--bad'),
        type: 'text',
        inputMode: 'decimal',
        value: text,
        'data-cell': dataCell,
        onChange: (event) => setText(event.target.value),
        onFocus: (event) => event.target.select(),
        onBlur: () => commit(text),
        onKeyDown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            commit(text)
            if (onEnter) onEnter()
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            const number = Number(text)
            if (Number.isFinite(number)) commit((number + 0.01).toFixed(2))
          } else if (event.key === 'ArrowDown') {
            event.preventDefault()
            const number = Number(text)
            if (Number.isFinite(number)) commit((number - 0.01).toFixed(2))
          }
        },
      })
    }

    /* ------------------------------------------------------------- icons */

    function PanelIcon({ size = 18, active }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        'aria-hidden': true, style: { display: 'block', opacity: active ? 1 : .82 },
      },
        h('path', { d: 'M3 20h18', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', opacity: .55 }),
        h('line', { x1: 7.5, y1: 11, x2: 7.5, y2: 18, stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('rect', { x: 5.6, y: 12.7, width: 3.8, height: 4.1, rx: .8, fill: 'currentColor' }),
        h('line', { x1: 12, y1: 8, x2: 12, y2: 16, stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
        h('rect', { x: 10.1, y: 9.6, width: 3.8, height: 4.6, rx: .8, fill: 'currentColor' }),
        h('path', { d: 'M16 11.5c1.6-2.6 2.7-1.4 3.7-3.2.5-.9 1.3-1.6 2.1-1.9', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeDasharray: '2 2.2', opacity: .85 }),
      )
    }

    /* --------------------------------------------------------- sparkline */

    function Sparkline({ values }) {
      const series = (values ?? []).filter((value) => Number.isFinite(Number(value))).map(Number)
      if (series.length < 2) return h('div', { className: 'yp__spark' })
      const min = Math.min(...series)
      const max = Math.max(...series)
      const span = max - min || 1
      const width = 132
      const height = 30
      const points = series.map((value, index) => {
        const x = 2 + (index / (series.length - 1)) * (width - 4)
        const y = height - 3 - ((value - min) / span) * (height - 6)
        return `${x.toFixed(1)},${y.toFixed(1)}`
      })
      const last = points[points.length - 1].split(',')
      return h('svg', { className: 'yp__spark', viewBox: `0 0 ${width} ${height}`, 'aria-hidden': true },
        h('path', { d: `M${points.join(' L')}` }),
        h('circle', { cx: last[0], cy: last[1], r: 1.7 }),
      )
    }

    /* ------------------------------------------------------------ canvas */

    function CandleCanvas({ context, bars, onChange, onEditStart, selected, onSelect, readOnly }) {
      const canvasRef = useRef(null)
      const [size, setSize] = useState({ width: 760, height: 420 })
      const themeTick = useThemeTick()
      const dragRef = useRef(null)
      const barsRef = useRef(bars)
      const contextRef = useRef(context)
      barsRef.current = bars
      contextRef.current = context

      useEffect(() => {
        const element = canvasRef.current
        if (!element) return undefined
        const observer = new ResizeObserver(() => {
          setSize({ width: Math.max(240, element.clientWidth), height: Math.max(260, element.clientHeight) })
        })
        observer.observe(element)
        setSize({ width: Math.max(240, element.clientWidth), height: Math.max(260, element.clientHeight) })
        return () => observer.disconnect()
      }, [])

      const geom = useMemo(() => {
        const history = context ?? []
        const all = [...history, ...(bars ?? [])]
        const values = all.flatMap((bar) => [Number(bar.high), Number(bar.low)]).filter(Number.isFinite)
        let min = values.length > 0 ? Math.min(...values) : 0
        let max = values.length > 0 ? Math.max(...values) : 1
        if (max <= min) max = min + 1
        const pad = (max - min) * 0.08
        min -= pad
        max += pad
        const padding = { left: 8, right: 58, top: 16, bottom: 26 }
        const width = size.width
        const height = size.height
        const plotW = Math.max(40, width - padding.left - padding.right)
        const plotH = Math.max(40, height - padding.top - padding.bottom)
        const slot = plotW / Math.max(1, all.length)
        return {
          history, all, min, max, padding, width, height, plotW, plotH, slot,
          x(index) { return padding.left + (index + 0.5) * slot },
          y(value) { return padding.top + ((max - value) / (max - min)) * plotH },
          invY(pixel) { return max - ((pixel - padding.top) / plotH) * (max - min) },
        }
      }, [context, bars, size])

      const styles = useMemo(() => {
        if (typeof window === 'undefined') return {}
        const computed = getComputedStyle(canvasRef.current ?? document.body)
        const read = (name, fallback) => computed.getPropertyValue(name).trim() || fallback
        return {
          up: read('--dsw-alias-state-error-primary', '#d9534f'),
          down: read('--dsw-alias-state-success-primary', '#2e9e6b'),
          brand: read('--dsw-alias-brand-primary', '#4f8ef7'),
          text: read('--dsw-alias-label-secondary', '#7a8494'),
          grid: read('--dsw-alias-border-l1', 'rgba(127,127,127,.22)'),
        }
      }, [size.width, size.height, themeTick])

      useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const dpr = window.devicePixelRatio || 1
        canvas.width = Math.round(geom.width * dpr)
        canvas.height = Math.round(geom.height * dpr)
        const ctx = canvas.getContext('2d')
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, geom.width, geom.height)

        ctx.font = '10px sans-serif'
        ctx.lineWidth = 1
        for (let step = 0; step <= 4; step += 1) {
          const value = geom.min + ((geom.max - geom.min) * step) / 4
          const y = geom.y(value)
          ctx.strokeStyle = styles.grid
          ctx.beginPath()
          ctx.moveTo(geom.padding.left, y)
          ctx.lineTo(geom.width - geom.padding.right, y)
          ctx.stroke()
          ctx.fillStyle = styles.text
          ctx.textAlign = 'left'
          ctx.fillText(price(value), geom.width - geom.padding.right + 6, y + 3)
        }

        const historyCount = geom.history.length
        if (historyCount > 0) {
          ctx.fillStyle = styles.text
          ctx.textAlign = 'left'
          ctx.fillText('历史', geom.padding.left + 3, 12)
        }
        if (geom.all.length > historyCount) {
          const boundary = geom.padding.left + historyCount * geom.slot
          ctx.strokeStyle = styles.brand
          ctx.globalAlpha = .45
          ctx.setLineDash([4, 3])
          ctx.beginPath()
          ctx.moveTo(boundary, geom.padding.top)
          ctx.lineTo(boundary, geom.height - geom.padding.bottom)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.globalAlpha = 1
          ctx.fillStyle = styles.brand
          ctx.textAlign = 'left'
          ctx.fillText('预测', boundary + 4, 12)
        }

        const drawBar = (bar, index, predicted) => {
          const x = geom.x(index)
          const open = Number(bar.open)
          const close = Number(bar.close)
          const high = Number(bar.high)
          const low = Number(bar.low)
          if (![open, close, high, low].every(Number.isFinite)) return
          const color = close >= open ? styles.up : styles.down
          ctx.strokeStyle = color
          ctx.fillStyle = color
          ctx.globalAlpha = predicted ? .95 : .38
          ctx.lineWidth = 1
          const bodyW = Math.max(2.5, Math.min(11, geom.slot * 0.56))
          ctx.beginPath()
          ctx.moveTo(x, geom.y(high))
          ctx.lineTo(x, geom.y(low))
          ctx.stroke()
          const top = geom.y(Math.max(open, close))
          const bottom = geom.y(Math.min(open, close))
          ctx.fillRect(x - bodyW / 2, top, bodyW, Math.max(1.2, bottom - top))
          ctx.globalAlpha = 1
        }

        geom.history.forEach((bar, index) => drawBar(bar, index, false))
        geom.all.slice(historyCount).forEach((bar, offset) => drawBar(bar, historyCount + offset, true))

        if (!readOnly) {
          geom.all.slice(historyCount).forEach((bar, offset) => {
            const index = historyCount + offset
            const x = geom.x(index)
            const active = offset === selected
            const handle = (px, py, color) => {
              ctx.beginPath()
              ctx.arc(px, py, active ? 4 : 2.1, 0, Math.PI * 2)
              ctx.fillStyle = active ? color : '#ffffff'
              ctx.strokeStyle = color
              ctx.lineWidth = active ? 2 : 1
              ctx.fill()
              ctx.stroke()
            }
            handle(x - 4, geom.y(Number(bar.open)), styles.brand)
            handle(x + 4, geom.y(Number(bar.close)), styles.brand)
            handle(x, geom.y(Number(bar.high)), styles.up)
            handle(x, geom.y(Number(bar.low)), styles.down)
          })
        }
      }, [geom, styles, selected, readOnly])

      const findHandle = (px, py) => {
        const historyCount = contextRef.current.length
        const current = barsRef.current
        for (let offset = current.length - 1; offset >= 0; offset -= 1) {
          const index = historyCount + offset
          const x = geom.x(index)
          const bar = current[offset]
          const candidates = [
            ['open', x - 4, geom.y(Number(bar.open))],
            ['close', x + 4, geom.y(Number(bar.close))],
            ['high', x, geom.y(Number(bar.high))],
            ['low', x, geom.y(Number(bar.low))],
          ]
          for (const [field, hx, hy] of candidates) {
            if (Math.abs(px - hx) <= 7 && Math.abs(py - hy) <= 7) return { offset, field }
          }
        }
        return null
      }

      const pointOf = (event) => {
        const rect = canvasRef.current.getBoundingClientRect()
        return { x: event.clientX - rect.left, y: event.clientY - rect.top }
      }

      const onPointerDown = (event) => {
        if (readOnly) return
        const point = pointOf(event)
        const found = findHandle(point.x, point.y)
        const historyCount = contextRef.current.length
        const offset = Math.floor((point.x - geom.padding.left) / geom.slot) - historyCount
        if (found !== null) {
          event.preventDefault()
          canvasRef.current.setPointerCapture?.(event.pointerId)
          dragRef.current = { offset: found.offset, field: found.field, pointerId: event.pointerId }
          onSelect(found.offset)
          onEditStart?.()
        } else if (offset >= 0 && offset < barsRef.current.length) {
          onSelect(offset)
        }
      }

      const onPointerMove = (event) => {
        if (readOnly) return
        if (dragRef.current === null) return
        const point = pointOf(event)
        const { offset, field } = dragRef.current
        const current = barsRef.current
        const source = current[offset]
        if (!source) return
        let value = Math.round(geom.invY(point.y) * 100) / 100
        const next = current.map((bar) => ({ ...bar }))
        const bar = next[offset]
        if (field === 'high') {
          bar.high = Math.max(value, bar.open, bar.close)
        } else if (field === 'low') {
          bar.low = Math.min(value, bar.open, bar.close)
        } else {
          value = Math.min(Math.max(value, bar.low), bar.high)
          bar[field] = value
        }
        onChange(next)
      }

      const endDrag = () => {
        dragRef.current = null
      }

      return h('canvas', {
        ref: canvasRef,
        className: 'yp__chart',
        onPointerDown,
        onPointerMove,
        onPointerUp: endDrag,
        onPointerCancel: endDrag,
        'aria-label': '预测K线画布',
        role: 'img',
      })
    }

    function CompareCanvas({ context, predicted, actual }) {
      const canvasRef = useRef(null)
      const [size, setSize] = useState({ width: 760, height: 340 })
      const themeTick = useThemeTick()
      useEffect(() => {
        const element = canvasRef.current
        if (!element) return undefined
        const observer = new ResizeObserver(() => setSize({ width: element.clientWidth, height: element.clientHeight }))
        observer.observe(element)
        setSize({ width: element.clientWidth, height: element.clientHeight })
        return () => observer.disconnect()
      }, [])

      useEffect(() => {
        const canvas = canvasRef.current
        if (!canvas) return
        const dpr = window.devicePixelRatio || 1
        const width = Math.max(300, size.width)
        const height = Math.max(220, size.height)
        canvas.width = Math.round(width * dpr)
        canvas.height = Math.round(height * dpr)
        const ctx = canvas.getContext('2d')
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, width, height)
        const computed = getComputedStyle(canvas)
        const read = (name, fallback) => computed.getPropertyValue(name).trim() || fallback
        const up = read('--dsw-alias-state-error-primary', '#d9534f')
        const down = read('--dsw-alias-state-success-primary', '#2e9e6b')
        const brand = read('--dsw-alias-brand-primary', '#4f8ef7')
        const text = read('--dsw-alias-label-secondary', '#7a8494')
        const grid = read('--dsw-alias-border-l1', 'rgba(127,127,127,.22)')
        const history = context ?? []
        const pred = predicted ?? []
        const act = actual ?? []
        const all = [...history, ...pred, ...act]
        const values = all.flatMap((bar) => [Number(bar.high), Number(bar.low)]).filter(Number.isFinite)
        let min = values.length > 0 ? Math.min(...values) : 0
        let max = values.length > 0 ? Math.max(...values) : 1
        if (max <= min) max = min + 1
        const pad = (max - min) * 0.08
        min -= pad
        max += pad
        const left = 8, right = 58, top = 16, bottom = 24
        const plotW = width - left - right
        const plotH = height - top - bottom
        const count = Math.max(1, history.length + pred.length)
        const slot = plotW / count
        const x = (index) => left + (index + .5) * slot
        const y = (value) => top + ((max - value) / (max - min)) * plotH

        ctx.font = '10px sans-serif'
        for (let step = 0; step <= 4; step += 1) {
          const value = min + ((max - min) * step) / 4
          ctx.strokeStyle = grid
          ctx.beginPath()
          ctx.moveTo(left, y(value))
          ctx.lineTo(width - right, y(value))
          ctx.stroke()
          ctx.fillStyle = text
          ctx.textAlign = 'left'
          ctx.fillText(price(value), width - right + 6, y(value) + 3)
        }
        const drawCandle = (bar, index, color, offset, dashed) => {
          const px = x(index) + offset
          const open = Number(bar.open), close = Number(bar.close), high = Number(bar.high), low = Number(bar.low)
          if (![open, close, high, low].every(Number.isFinite)) return
          ctx.strokeStyle = color
          ctx.fillStyle = color
          ctx.lineWidth = dashed ? 1 : 1.2
          ctx.setLineDash(dashed ? [2, 2] : [])
          ctx.globalAlpha = dashed ? .75 : .9
          ctx.beginPath()
          ctx.moveTo(px, y(high))
          ctx.lineTo(px, y(low))
          ctx.stroke()
          const bodyW = Math.max(2, Math.min(8, slot * .24))
          const topY = y(Math.max(open, close))
          const bottomY = y(Math.min(open, close))
          if (dashed) ctx.strokeRect(px - bodyW / 2, topY, bodyW, Math.max(1, bottomY - topY))
          else ctx.fillRect(px - bodyW / 2, topY, bodyW, Math.max(1, bottomY - topY))
          ctx.setLineDash([])
          ctx.globalAlpha = 1
        }
        history.forEach((bar, index) => drawCandle(bar, index, Number(bar.close) >= Number(bar.open) ? up : down, 0, false))
        pred.forEach((bar, index) => drawCandle(bar, history.length + index, brand, -slot * .16, false))
        act.forEach((bar, index) => drawCandle(bar, history.length + index, Number(bar.close) >= Number(bar.open) ? up : down, slot * .16, true))
      }, [context, predicted, actual, size, themeTick])

      return h('div', { className: 'yp__chart-wrap' },
        h('canvas', { ref: canvasRef, className: 'yp__chart', style: { height: '340px' }, role: 'img', 'aria-label': '预测与实际对比图' }),
        h('div', { className: 'yp__chart-legend' },
          h('span', null, h('i', { className: 'yp__legend-dot', style: { background: 'var(--dsw-alias-brand-primary)' } }), '你的预测'),
          h('span', null, h('i', { className: 'yp__legend-dot', style: { background: 'var(--dsw-alias-label-secondary)' } }), '实际（虚线）'),
          h('span', { className: 'yp__muted' }, '仅展示你确认过的数据'),
        ),
      )
    }

    /* ------------------------------------------------------------- editor */

    function BarTable({ bars, onChange, selected, onSelect, readOnly }) {
      const wrapRef = useRef(null)
      const focusNext = (index, field) => {
        const next = wrapRef.current?.querySelector(`[data-cell="${index + 1}-${field}"]`)
        if (next) {
          next.focus()
          next.select?.()
        }
      }
      const setField = (index, field, value) => {
        const next = bars.map((bar) => ({ ...bar }))
        const bar = next[index]
        if (field === 'high') bar.high = Math.max(value, bar.open, bar.close)
        else if (field === 'low') bar.low = Math.min(value, bar.open, bar.close)
        else {
          const clamped = Math.min(Math.max(value, bar.low), bar.high)
          bar[field] = clamped
        }
        onChange(next)
        onSelect?.(index)
      }
      return h('div', { className: 'yp__table-wrap', ref: wrapRef },
        h('table', { className: 'yp__table' },
          h('thead', null,
            h('tr', null,
              h('th', null, '日期 / 序号'),
              ...FIELDS.map((field) => h('th', { key: field }, FIELD_LABELS[field])),
            ),
          ),
          h('tbody', null,
            bars.map((bar, index) => h('tr', {
              key: `${bar.date}-${index}`,
              className: cx(index === selected && 'yp__row-selected'),
              onClick: () => onSelect?.(index),
            },
              h('td', null, bar.date ? shortDate(bar.date) : `第${index + 1}根`),
              ...FIELDS.map((field) => h('td', { key: field },
                readOnly
                  ? h('span', { className: 'yp__mono' }, price(bar[field]))
                  : h(NumInput, {
                      value: bar[field],
                      invalid: !isOhlcValid(bar),
                      dataCell: `${index}-${field}`,
                      onCommit: (value) => setField(index, field, value),
                      onEnter: () => focusNext(index, field),
                    }),
              )),
            )),
          ),
        ),
      )
    }

    function barsError(bars) {
      if (bars.length === 0) return '还没有预测数据'
      for (let index = 0; index < bars.length; index += 1) {
        if (!isOhlcValid(bars[index])) return `第 ${index + 1} 根的 high/low 与 open/close 矛盾`
      }
      return ''
    }

    /* ------------------------------------------------------------- studio */

    function Studio({ detail, initialMode, onClose, onSaved, onRefresh, onError, onImport }) {
      const fastFuture = detail === undefined && initialMode === 'future'
      const fastFutureBars = fastFuture ? blankFutureBars(5, 100) : []
      const [phase, setPhase] = useState(detail !== undefined || fastFuture ? 'draw' : 'setup')
      const [datasets, setDatasets] = useState([])
      const [datasetId, setDatasetId] = useState(detail?.prediction?.datasetId ?? '')
      const [horizon, setHorizon] = useState(detail?.prediction?.horizon ?? 5)
      const [startDate, setStartDate] = useState(detail?.prediction?.targetStart ?? '')
      const [reason, setReason] = useState(detail?.prediction?.reason ?? '')
      const [setup, setSetup] = useState(detail ? {
        mode: detail.prediction.mode,
        symbol: detail.prediction.symbol,
        dataset: detail.dataset,
        context: detail.context,
        targetDates: detail.prediction.predicted.map((bar) => bar.date),
        defaultBars: detail.prediction.predicted,
        cutoff: detail.prediction.contextEnd,
        contextStart: detail.prediction.contextStart,
        contextEnd: detail.prediction.contextEnd,
        horizon: detail.prediction.horizon,
      } : fastFuture ? {
        mode: 'future',
        symbol: '',
        dataset: null,
        context: [],
        targetDates: Array.from({ length: 5 }, () => ''),
        defaultBars: fastFutureBars,
        cutoff: null,
        contextStart: null,
        contextEnd: null,
        horizon: 5,
      } : null)
      const [bars, setBars] = useState(detail ? cloneBars(detail.prediction.predicted) : fastFuture ? fastFutureBars : [])
      const [selected, setSelected] = useState(0)
      const [savedId, setSavedId] = useState(detail?.prediction?.id ?? null)
      const [saving, setSaving] = useState(false)
      const [error, setError] = useState('')
      const [dirty, setDirty] = useState(false)
      const undoRef = useRef([])
      const barsRef = useRef(bars)
      barsRef.current = bars

      useEffect(() => {
        if (detail !== undefined || initialMode === 'future') return
        api('GET', '/state').then((state) => {
          setDatasets(state.datasets ?? [])
          if (state.datasets?.length > 0 && datasetId === '') setDatasetId(state.datasets[0].id)
        }).catch((err) => setError(err.message))
      }, [])

      useEffect(() => {
        const onKey = (event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && phase === 'draw') {
            event.preventDefault()
            const previous = undoRef.current.pop()
            if (previous) {
              setBars(previous)
              setDirty(true)
            }
          }
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [phase])

      const setupDataset = datasets.find((dataset) => dataset.id === datasetId)

      const rebuildFutureWindow = (nextStartDate, nextHorizon) => {
        const count = Math.max(1, Math.min(60, Number(nextHorizon) || 1))
        const dates = futureDatesFor(nextStartDate, count)
        const current = barsRef.current
        const base = Number(current[current.length - 1]?.close) || 100
        const next = Array.from({ length: count }, (_, index) => {
          const source = current[index]
          if (source) return { ...source, date: dates[index] ?? '' }
          return { date: dates[index] ?? '', open: base, high: base, low: base, close: base }
        })
        undoRef.current.push(cloneBars(current))
        if (undoRef.current.length > 60) undoRef.current.shift()
        setBars(next)
        setHorizon(count)
        setSetup((value) => value === null ? value : { ...value, horizon: count, targetDates: dates })
        setDirty(true)
        setError('')
      }

      const startDrawing = async () => {
        setError('')
        setSaving(true)
        try {
          const result = await api('POST', '/setup', {
            mode: 'blind',
            datasetId,
            horizon,
            startDate: startDate || undefined,
          })
          setSetup(result)
          setBars(cloneBars(result.defaultBars))
          setHorizon(result.horizon)
          setPhase('draw')
          setDirty(true)
          setSelected(0)
        } catch (err) {
          setError(err.message)
        } finally {
          setSaving(false)
        }
      }

      const editBars = (next, pushUndo) => {
        if (pushUndo) {
          undoRef.current.push(cloneBars(barsRef.current))
          if (undoRef.current.length > 60) undoRef.current.shift()
        }
        setBars(next)
        setDirty(true)
        setError('')
      }

      const applyTemplate = (kind) => {
        const history = setup?.context ?? []
        const previous = history[history.length - 1]?.close
          ?? barsRef.current[0]?.close
          ?? 100
        if (!Number.isFinite(Number(previous))) {
          setError('没有可参考的上一根收盘价，请手动填写')
          return
        }
        undoRef.current.push(cloneBars(barsRef.current))
        let last = Number(previous)
        const next = bars.map((bar) => {
          if (kind === 'copy') {
            const previousBar = bars[bars.indexOf(bar) - 1]
            const base = previousBar ?? history[history.length - 1] ?? { open: previous, high: previous, low: previous, close: previous }
            const copy = {
              date: bar.date,
              open: base.open,
              high: base.high,
              low: base.low,
              close: base.close,
            }
            last = copy.close
            return copy
          }
          const flat = { date: bar.date, open: last, high: last, low: last, close: last }
          return flat
        })
        setBars(next)
        setDirty(true)
        setError('')
      }

      const undo = () => {
        const previous = undoRef.current.pop()
        if (previous) {
          setBars(previous)
          setDirty(true)
        }
      }

      const save = async (complete) => {
        if (setup === null) return
        const invalid = barsError(bars)
        if (invalid !== '') {
          setError(invalid)
          return
        }
        setSaving(true)
        setError('')
        try {
          const payload = {
            mode: setup.mode,
            symbol: setup.symbol,
            datasetId: setup.dataset?.id,
            horizon: setup.horizon,
            reason,
            contextStart: setup.contextStart,
            contextEnd: setup.contextEnd,
            targetDates: setup.targetDates,
            predicted: bars,
            draft: !complete,
            complete,
          }
          let result
          if (savedId) {
            const patch = { reason, predicted: bars, complete }
            if (setup.mode === 'future') {
              patch.horizon = setup.horizon
              patch.targetDates = setup.targetDates
              patch.symbol = setup.symbol
            }
            result = await api('PATCH', `/predictions/${savedId}`, patch)
          } else {
            result = await api('POST', '/predictions', payload)
          }
          setSavedId(result.prediction.id)
          setDirty(false)
          if (complete) {
            onSaved(result)
          } else {
            onRefresh?.()
            onError?.('草稿已保存，可在「待画」里继续')
          }
        } catch (err) {
          setError(err.details?.missing ? `${err.message}（缺少：${err.details.missing.slice(0, 8).join('、')}）` : err.message)
        } finally {
          setSaving(false)
        }
      }

      const requestClose = () => {
        if (dirty && !saving && !window.confirm('还没保存，关闭会丢失这次绘制。继续关闭？')) return
        onClose()
      }

      if (phase === 'setup') {
        return h(Modal, {
          title: '回放挑战',
          subtitle: '用已导入的历史 K 线，遮住末尾几根，画完立即揭晓',
          onClose,
          footer: [
            h('button', { key: 'cancel', type: 'button', className: 'yp__btn', onClick: onClose }, '取消'),
            h('button', {
              key: 'go', type: 'button', className: 'yp__btn yp__btn--primary',
              disabled: saving || datasetId === '', onClick: startDrawing,
            }, saving ? '准备中…' : '开始绘制'),
          ],
        },
          h('div', { className: 'yp__setup' },
            h('div', { className: 'yp__section' },
              datasets.length === 0
                ? h('div', { className: 'yp__empty' },
                    h('div', { className: 'yp__empty-title' }, '还没有可用的历史数据'),
                    h('div', { className: 'yp__empty-text' }, '回放挑战要先导入一份 CSV 或 XLSX 的 K 线数据；未来预测不需要导入。'),
                    onImport ? h('button', { type: 'button', className: 'yp__btn yp__btn--primary', onClick: onImport }, '去导入历史数据') : null,
                  )
                : h(Field, { label: '数据集', hint: setupDataset ? `${setupDataset.symbol} · ${setupDataset.startDate} ~ ${setupDataset.endDate} · ${setupDataset.barCount} 根` : '' },
                    h('select', {
                      className: 'yp__select', value: datasetId,
                      onChange: (event) => setDatasetId(event.target.value),
                    }, datasets.map((dataset) => h('option', { key: dataset.id, value: dataset.id },
                      `${dataset.symbol} · ${dataset.startDate} ~ ${dataset.endDate} · ${dataset.barCount} 根`,
                    ))),
                  ),
              h('div', { className: 'yp__grid2' },
                h(Field, { label: '预测周期', hint: '1–60 根，按交易日计' },
                  h('input', {
                    className: 'yp__input', type: 'number', min: 1, max: 60, value: horizon,
                    onChange: (event) => setHorizon(Math.max(1, Math.min(60, Number(event.target.value) || 1))),
                  }),
                ),
                h(Field, { label: '遮挡起点（可选）', hint: '留空则默认遮住数据末尾的 N 根' },
                  h('input', { className: 'yp__input', type: 'date', value: startDate, onChange: (event) => setStartDate(event.target.value) }),
                ),
              ),
              h(Field, { label: '理由（可选）' },
                h('textarea', {
                  className: 'yp__textarea', value: reason, maxLength: 2000,
                  placeholder: '为什么这样判断？写下来，回看时更有用。',
                  onChange: (event) => setReason(event.target.value),
                }),
              ),
              error ? h('div', { className: 'yp__error' }, error) : null,
            ),
            h('div', { className: 'yp__section' },
              h('h3', { className: 'yp__section-title' }, '怎么画'),
              h('p', { className: 'yp__hint' }, '三种方式可以混用：在图上拖四根手柄、在右侧表格里输入四个数字、或者先用模板铺平再微调。'),
              h('ul', { className: 'yp__hint', style: { paddingLeft: '18px', margin: 0, lineHeight: '1.9' } },
                h('li', null, '高点不能低于开盘/收盘，低点不能高于开盘/收盘'),
                h('li', null, '最小步进 0.01，拖动和输入都会遵守'),
                h('li', null, 'Ctrl/⌘ + Z 可以撤销'),
              ),
              h('p', { className: 'yp__hint' }, '画完立即从本机数据库取实际值揭晓，不需要回访。'),
            ),
          ),
        )
      }

      const label = setup.symbol || '未命名预测'
      return h(Modal, {
        title: setup.mode === 'future'
          ? (detail ? `修改未来预测 · ${label}` : '未来预测')
          : (detail ? `继续画 · ${label}` : `回放挑战 · ${label}`),
        subtitle: setup.mode === 'future'
          ? `自由记录 · ${setup.horizon} 根 · 名称和时间都可以不填`
          : `${setup.dataset?.name ?? '数据集'} · ${setup.horizon} 根 · 画完立即揭晓`,
        width: 'wide',
        onClose: requestClose,
        footer: [
          h('button', { key: 'undo', type: 'button', className: 'yp__btn yp__btn--ghost', onClick: undo, disabled: undoRef.current.length === 0 }, '撤销'),
          h('button', { key: 'draft', type: 'button', className: 'yp__btn', onClick: () => save(false), disabled: saving }, saving ? '保存中…' : '保存草稿'),
          h('button', { key: 'done', type: 'button', className: 'yp__btn yp__btn--primary', onClick: () => save(true), disabled: saving },
            setup.mode === 'blind'
              ? (saving ? '揭晓中…' : '画完了，立即揭晓')
              : (saving ? '保存中…' : '保存预测')),
          h('button', { key: 'close', type: 'button', className: 'yp__btn yp__btn--ghost', onClick: requestClose }, '关闭'),
        ],
      },
        h('div', { className: 'yp__section', style: { gap: '8px' } },
          setup.mode === 'future'
            ? h('div', { className: 'yp__grid3' },
                h(Field, { label: '名称（可选）' },
                  h('input', {
                    className: 'yp__input', value: setup.symbol, maxLength: 40,
                    placeholder: '不填就叫「未命名预测」',
                    onChange: (event) => {
                      const value = event.target.value.slice(0, 40)
                      setSetup((current) => current === null ? current : { ...current, symbol: value })
                      setDirty(true)
                    },
                  }),
                ),
                h(Field, { label: '起始日期（可选）', hint: '留空则按第 1 根、第 2 根记录' },
                  h('input', {
                    className: 'yp__input', type: 'date', value: startDate,
                    onChange: (event) => {
                      const value = event.target.value
                      setStartDate(value)
                      rebuildFutureWindow(value, horizon)
                    },
                  }),
                ),
                h(Field, { label: '周期（根）', hint: '1–60 根' },
                  h('input', {
                    className: 'yp__input', type: 'number', min: 1, max: 60, value: horizon,
                    onChange: (event) => rebuildFutureWindow(startDate, event.target.value),
                  }),
                ),
              )
            : h('div', { className: 'yp__row' },
                h(Badge, { tone: 'brand' }, '回放挑战'),
                h('span', { className: 'yp__hint' }, `已遮住 ${setup.targetDates[0]} 起的 ${setup.horizon} 根，画完立即揭晓`),
                h('span', { className: 'yp__grow' }),
                h('span', { className: 'yp__hint' }, `历史 ${setup.context?.length ?? 0} 根`),
              ),
          setup.mode === 'future'
            ? h('div', { className: 'yp__row' },
                h(Badge, { tone: 'warn' }, '未来预测'),
                h('span', { className: 'yp__hint' }, startDate ? `按工作日从 ${startDate} 起排 ${setup.horizon} 根` : '没有设置时间：不提醒到期，随时可以手动填实际值'),
                h('span', { className: 'yp__grow' }),
                h('span', { className: 'yp__hint' }, '不用导入数据'),
              )
            : null,
          h('div', { className: 'yp__studio' },
            h('div', { className: 'yp__section' },
              h('div', { className: 'yp__chart-wrap' },
                h(CandleCanvas, {
                  context: setup.context,
                  bars,
                  selected,
                  onSelect: setSelected,
                  onChange: (next) => editBars(next, false),
                  onEditStart: () => { undoRef.current.push(cloneBars(barsRef.current)); if (undoRef.current.length > 60) undoRef.current.shift() },
                }),
              ),
              h('div', { className: 'yp__chart-legend' },
                h('span', null, h('i', { className: 'yp__legend-dot', style: { background: 'var(--dsw-alias-brand-primary)' } }), '拖动四色手柄调整'),
                h('span', { className: 'yp__muted' }, setup.mode === 'future' ? '不用历史数据，直接画；名称和时间都可以不填' : '开盘/收盘在左右，高/低点在中间'),
                error ? h('span', { className: 'yp__error yp__error--inline' }, error) : null,
              ),
            ),
            h('div', { className: 'yp__side' },
              h('div', { className: 'yp__template-row' },
                h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: () => applyTemplate('flat') }, setup.mode === 'future' ? '首根收盘铺平' : '沿用昨收画平'),
                h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: () => applyTemplate('copy') }, '复制上一根'),
                h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: undo, disabled: undoRef.current.length === 0 }, '撤销'),
              ),
              h(BarTable, { bars, onChange: (next) => editBars(next, true), selected, onSelect: setSelected }),
              h('p', { className: 'yp__hint' }, '回车跳到下一根的同一列；↑↓ 每次 0.01。'),
              h(Field, { label: '理由（可选）' },
                h('textarea', {
                  className: 'yp__textarea', value: reason, maxLength: 2000,
                  onChange: (event) => { setReason(event.target.value); setDirty(true) },
                }),
              ),
            ),
          ),
        ),
      )
    }

    /* ------------------------------------------------------------ compare */

    function DirectionGrid({ direction }) {
      if (!direction || Object.keys(direction).length === 0) return null
      return h('div', { className: 'yp__summary' },
        FIELDS.map((field) => {
          const item = direction[field] ?? {}
          const up = Number(item.pct) > 0
          return h('div', { className: 'yp__stat', key: field },
            h('div', { className: 'yp__stat-label' }, FIELD_LABELS[field]),
            h('div', { className: cx('yp__stat-value', item.label === '基本持平' ? '' : up ? 'yp__stat-value--up' : 'yp__stat-value--down') },
              item.label === '基本持平' ? '基本持平' : `${up ? '↑' : '↓'} ${item.label}`),
            h('div', { className: 'yp__hint' }, `${signedPct(item.pct)} · 平均差 ${money(item.mean)}`),
          )
        }),
      )
    }

    function ComparisonView({ prediction, comparison }) {
      if (!comparison) return null
      const magnitude = comparison.magnitude ?? {}
      return h('div', { className: 'yp__section' },
        h('h3', { className: 'yp__section-title' }, '对比结果'),
        h('p', { className: 'yp__hint' }, comparison.summary?.headline ?? ''),
        h(DirectionGrid, { direction: comparison.direction }),
        h('div', { className: 'yp__summary', style: { marginTop: '10px' } },
          h('div', { className: 'yp__stat' },
            h('div', { className: 'yp__stat-label' }, '平均绝对偏差'),
            h('div', { className: 'yp__stat-value' }, money(magnitude.meanAbs)),
            h('div', { className: 'yp__hint' }, `占实际收盘 ${magnitude.mape?.toFixed?.(2) ?? '—'}%`),
          ),
          h('div', { className: 'yp__stat' },
            h('div', { className: 'yp__stat-label' }, '振幅比'),
            h('div', { className: 'yp__stat-value' }, Number.isFinite(magnitude.rangeRatio) ? `${Math.round(magnitude.rangeRatio * 100)}%` : '—'),
            h('div', { className: 'yp__hint' }, `预测均值 ${money(magnitude.predictedRange)} / 实际 ${money(magnitude.actualRange)}`),
          ),
          h('div', { className: 'yp__stat' },
            h('div', { className: 'yp__stat-label' }, '收盘方向命中'),
            h('div', { className: 'yp__stat-value' }, Number.isFinite(comparison.summary?.closeDirectionAccuracy) ? `${comparison.summary.closeDirectionAccuracy}%` : '—'),
            h('div', { className: 'yp__hint' }, `${comparison.summary?.barCount ?? 0} 根`),
          ),
          h('div', { className: 'yp__stat' },
            h('div', { className: 'yp__stat-label' }, '模式标签'),
            h('div', { className: 'yp__row', style: { marginTop: '4px' } },
              (comparison.tags ?? []).map((tag) => h('span', { key: tag.key, className: 'yp__tag', title: tag.detail }, tag.label)),
            ),
          ),
        ),
        h('p', { className: 'yp__hint' }, '只看方向与幅度，不打分、不排名、不与其他用户比较。'),
      )
    }

    /* ------------------------------------------------------------- actual */

    function ActualDialog({ detail, settings, onClose, onSaved, onError }) {
      const prediction = detail.prediction
      const [bars, setBars] = useState(() => prediction.predicted.map((bar) => ({ date: bar.date, open: '', high: '', low: '', close: '' })))
      const [error, setError] = useState('')
      const [saving, setSaving] = useState(false)
      const [prefilling, setPrefilling] = useState(false)
      const [image, setImage] = useState(null)
      const [networkEnabled, setNetworkEnabled] = useState(Boolean(settings?.networkAssist))
      const [switchingNetwork, setSwitchingNetwork] = useState(false)
      const [ocrLoading, setOcrLoading] = useState(false)
      const [ocrWarnings, setOcrWarnings] = useState([])
      const [ocrUsed, setOcrUsed] = useState(false)
      const [ocrConfirmed, setOcrConfirmed] = useState(false)
      const networkConfigured = Boolean(settings?.ocrConfigured)
      const canPrefill = Boolean(prediction.targetStart && prediction.targetEnd && prediction.symbol)

      const prefilled = () => {
        if (!canPrefill) return
        setPrefilling(true)
        api('GET', `/bars?symbol=${encodeURIComponent(prediction.symbol)}&from=${prediction.targetStart}&to=${prediction.targetEnd}&limit=120`).then((result) => {
          const map = new Map((result.bars ?? []).map((bar) => [bar.date, bar]))
          const missing = []
          const next = prediction.predicted.map((bar) => {
            const found = map.get(bar.date)
            if (!found) {
              missing.push(bar.date)
              return { date: bar.date, open: '', high: '', low: '', close: '' }
            }
            return { date: bar.date, open: found.open, high: found.high, low: found.low, close: found.close }
          })
          setBars(next)
          if (missing.length > 0) setError(`有 ${missing.length} 个日期在已导入数据里找不到，需要手动填写：${missing.slice(0, 6).join('、')}`)
          else setError('')
        }).catch((err) => setError(err.message)).finally(() => setPrefilling(false))
      }

      const filled = bars.every((bar) => FIELDS.every((field) => bar[field] !== '' && Number.isFinite(Number(bar[field]))))

      const toggleNetwork = async (next) => {
        setSwitchingNetwork(true)
        setError('')
        try {
          const result = await api('POST', '/settings', { networkAssist: next })
          setNetworkEnabled(Boolean(result.networkAssist))
        } catch (err) {
          setError(err.message)
        } finally {
          setSwitchingNetwork(false)
        }
      }

      const chooseImage = async (file) => {
        try {
          const dataUrl = await fileToBase64(file)
          setImage({ dataUrl, filename: file.name, mime: file.type })
          setOcrWarnings([])
          setOcrUsed(false)
          setOcrConfirmed(false)
          setError('')
        } catch (err) {
          setError(err.message)
        }
      }

      const recognize = async () => {
        if (!image) return
        if (!networkEnabled) {
          setError('联网识别已关闭；打开上面的开关，或直接手动填写')
          return
        }
        if (!networkConfigured) {
          setError('还没配置识别服务：数据 → 联网与隐私 → OpenAI 兼容服务地址')
          return
        }
        setOcrLoading(true)
        setError('')
        try {
          const result = await api('POST', '/ocr', { image: image.dataUrl })
          const candidates = Array.isArray(result.bars) ? result.bars : []
          const dated = prediction.predicted.some((bar) => bar.date !== '')
          const byDate = new Map()
          for (const candidate of candidates) {
            const date = normalizeDatePreview(candidate.date)
            if (date) byDate.set(date, candidate)
          }
          let filledCount = 0
          const next = bars.map((bar, index) => {
            const candidate = (dated && bar.date ? byDate.get(bar.date) : null) ?? candidates[index]
            if (!candidate) return bar
            filledCount += 1
            return {
              date: bar.date,
              open: String(candidate.open ?? ''),
              high: String(candidate.high ?? ''),
              low: String(candidate.low ?? ''),
              close: String(candidate.close ?? ''),
            }
          })
          if (filledCount === 0) {
            setError('没有识别到可用的 K 线数值，请换一张清晰的截图或手动填写')
            return
          }
          setBars(next)
          setOcrUsed(true)
          setOcrConfirmed(false)
          setOcrWarnings(result.warnings ?? [])
          if (filledCount < bars.length) setError(`只识别到 ${filledCount}/${bars.length} 根，其余请手动补齐`)
        } catch (err) {
          setError(err.message)
        } finally {
          setOcrLoading(false)
        }
      }
      const submit = async () => {
        setError('')
        if (!filled) {
          setError('请把每根的四项实际值都填上')
          return
        }
        if (ocrUsed && !ocrConfirmed) {
          setError('截图识别结果已填入，请逐项核对后勾选确认')
          return
        }
        if (bars.some((bar) => !isOhlcValid(bar))) {
          setError('至少一根的 high/low 与 open/close 矛盾，请检查')
          return
        }
        setSaving(true)
        try {
          const actual = bars.map((bar) => ({
            date: bar.date,
            open: Number(bar.open),
            high: Number(bar.high),
            low: Number(bar.low),
            close: Number(bar.close),
          }))
          const result = await api('POST', `/predictions/${prediction.id}/actual`, { actual })
          onSaved(result)
        } catch (err) {
          setError(err.message)
        } finally {
          setSaving(false)
        }
      }

      const setField = (index, field, value) => {
        setBars((current) => current.map((bar, offset) => offset === index ? { ...bar, [field]: value } : bar))
        if (ocrUsed) setOcrConfirmed(false)
      }

      return h(Modal, {
        title: `填写实际值 · ${prediction.symbol || '未命名预测'}`,
        subtitle: prediction.targetStart
          ? `${prediction.targetStart} ~ ${prediction.targetEnd}，${prediction.horizon} 根`
          : `${prediction.horizon} 根 · 未设时间，按第 1 根起填写`,
        width: 'wide',
        onClose,
        footer: [
          canPrefill
            ? h('button', { key: 'prefill', type: 'button', className: 'yp__btn', onClick: prefilled, disabled: prefilling }, prefilling ? '读取中…' : '从已导入数据填入')
            : null,
          h('button', { key: 'close', type: 'button', className: 'yp__btn yp__btn--ghost', onClick: onClose }, '取消'),
          h('button', { key: 'save', type: 'button', className: 'yp__btn yp__btn--primary', onClick: submit, disabled: saving }, saving ? '保存中…' : '保存并对比'),
        ],
      },
        h('div', { className: 'yp__section' },
          h('p', { className: 'yp__hint' }, '实际值由你填写。保存后会立即生成对比结果，之后不能改预测值。'),
          h('div', { className: 'yp__section', style: { gap: '8px', padding: '10px 12px', border: '1px solid var(--dsw-alias-border-l1)', borderRadius: '10px' } },
            h(Switch, {
              checked: networkEnabled,
              onChange: toggleNetwork,
              title: '允许联网识别截图',
              description: switchingNetwork ? '正在保存设置…' : '会保存到设置；关闭后只能手动填写',
            }),
            !networkConfigured
              ? h('p', { className: 'yp__hint' }, '还没配置识别服务：数据 → 联网与隐私 → OpenAI 兼容服务地址。')
              : null,
            h('div', { className: 'yp__grid2' },
              h('label', { className: 'yp__drop', style: { minHeight: '84px' } },
                h('span', null, image ? '已选择截图，点击可更换' : '点击选择或拖入 K 线截图（可选）'),
                h('span', { className: 'yp__hint' }, '识别结果先填入下表，保存前可逐项修改'),
                h('input', {
                  type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', style: { display: 'none' },
                  onChange: (event) => { const file = event.target.files?.[0]; if (file) chooseImage(file); event.target.value = '' },
                }),
              ),
              image
                ? h('div', null,
                    h('img', { src: image.dataUrl, alt: '实际值截图预览', style: { width: '100%', maxHeight: '150px', objectFit: 'contain', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l1)' } }),
                    h('div', { className: 'yp__row', style: { marginTop: '6px' } },
                      h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: recognize, disabled: ocrLoading || !networkEnabled || !networkConfigured }, ocrLoading ? '识别中…' : '识别截图'),
                      h('span', { className: 'yp__hint' }, '失败不会猜值，也不会自动保存'),
                    ),
                  )
                : h('p', { className: 'yp__hint' }, '截图识别只用于辅助录入；不想联网就直接在下面手动填。'),
            ),
            ocrWarnings.length > 0 ? h('div', { className: 'yp__error' }, ocrWarnings.join('；')) : null,
            ocrUsed
              ? h('label', { className: 'yp__check' },
                  h('input', { type: 'checkbox', checked: ocrConfirmed, onChange: (event) => setOcrConfirmed(event.target.checked) }),
                  h('span', null, '我已逐项核对截图识别结果，确认以上数值'),
                )
              : null,
          ),
          error ? h('div', { className: 'yp__error' }, error) : null,
          h('div', { className: 'yp__table-wrap', style: { maxHeight: '430px' } },
            h('table', { className: 'yp__table' },
              h('thead', null, h('tr', null, h('th', null, '日期 / 序号'), ...FIELDS.map((field) => h('th', { key: field }, FIELD_LABELS[field])))),
              h('tbody', null, bars.map((bar, index) => h('tr', { key: bar.date || index },
                h('td', null, bar.date ? shortDate(bar.date) : `第${index + 1}根`),
                ...FIELDS.map((field) => h('td', { key: field },
                  h('input', {
                    className: 'yp__num', type: 'text', inputMode: 'decimal',
                    style: { width: '100%' },
                    placeholder: '填写',
                    value: bar[field],
                    onChange: (event) => setField(index, field, event.target.value),
                  }),
                )),
              ))),
            ),
          ),
          h('p', { className: 'yp__hint' }, canPrefill
            ? '如果记不清，可以先用上面的「从已导入数据填入」逐项核对。'
            : '这条预测没有关联历史数据，也没有日期；按顺序填四价即可。'),
        ),
      )
    }

    /* ------------------------------------------------------------- detail */

    function DetailDialog({ detail, onClose, onEdit, onActual, onDelete, onRefresh }) {
      const prediction = detail.prediction
      const comparison = prediction.comparison
      const [showBars, setShowBars] = useState(false)
      const editReason = async () => {
        const next = window.prompt('修改这条预测的理由（留空表示清空）', prediction.reason ?? '')
        if (next === null) return
        try {
          await api('PATCH', `/predictions/${prediction.id}`, { reason: next })
          onRefresh?.()
          onClose()
        } catch (err) {
          window.alert(err.message)
        }
      }
      const label = prediction.symbol || '未命名预测'
      return h(Modal, {
        title: `${label} · ${MODES[prediction.mode]}`,
        subtitle: `${prediction.datasetName ?? detail.dataset?.name ?? (prediction.mode === 'future' ? '自由预测 · 未关联数据' : '数据集已删除')} · 创建于 ${dateTime(prediction.createdAt)}`,
        width: 'wide',
        onClose,
        footer: [
          prediction.status === 'drawing' ? h('button', { key: 'edit', type: 'button', className: 'yp__btn yp__btn--primary', onClick: () => onEdit(detail) }, '继续画') : null,
          prediction.status === 'awaiting'
            ? h('button', { key: 'edit', type: 'button', className: 'yp__btn', onClick: () => onEdit(detail) }, prediction.mode === 'future' ? '修改预测' : '继续画')
            : null,
          prediction.status === 'due' || prediction.status === 'awaiting'
            ? h('button', { key: 'actual', type: 'button', className: 'yp__btn yp__btn--primary', onClick: () => onActual(detail) }, '填写实际值')
            : null,
          h('button', { key: 'reason', type: 'button', className: 'yp__btn yp__btn--ghost', onClick: editReason }, '改理由'),
          h('button', { key: 'del', type: 'button', className: 'yp__btn yp__btn--danger', onClick: () => onDelete(prediction.id) }, '删除'),
          h('button', { key: 'close', type: 'button', className: 'yp__btn', onClick: onClose }, '关闭'),
        ],
      },
        h('div', { className: 'yp__section' },
          h('div', { className: 'yp__row' },
            h(Badge, { tone: STATUS[prediction.status]?.tone ?? 'muted' }, STATUS[prediction.status]?.label ?? prediction.status),
            h('span', { className: 'yp__hint' }, prediction.targetStart
              ? `${prediction.horizon} 根 · ${prediction.targetStart} ~ ${prediction.targetEnd}`
              : `${prediction.horizon} 根 · 未设时间`),
            h('span', { className: 'yp__grow' }),
            h('span', { className: 'yp__hint' }, prediction.dueAt ? `到期 ${prediction.dueAt}` : ''),
          ),
          prediction.reason ? h('p', { className: 'yp__hint' }, `理由：${prediction.reason}`) : null,
          prediction.status === 'done'
            ? h(CompareCanvas, { context: detail.context, predicted: prediction.predicted, actual: prediction.actual })
            : h('div', { className: 'yp__chart-wrap' },
                h(CandleCanvas, { context: detail.context, bars: prediction.predicted, selected: -1, onSelect: () => {}, readOnly: true }),
                h('div', { className: 'yp__chart-legend' }, h('span', { className: 'yp__muted' }, prediction.status === 'drawing' ? '预测还没画完' : '填写实际值后生成对比')),
              ),
          comparison ? h(ComparisonView, { prediction, comparison }) : null,
          prediction.status === 'done' && prediction.actual
            ? h('div', { className: 'yp__section' },
                h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: () => setShowBars((value) => !value) }, showBars ? '收起逐根对比' : '展开逐根对比'),
                showBars ? h('div', { className: 'yp__table-wrap' },
                  h('table', { className: 'yp__table' },
                    h('thead', null, h('tr', null,
                      h('th', null, '日期'),
                      h('th', null, '预测 O/H/L/C'),
                      h('th', null, '实际 O/H/L/C'),
                      h('th', null, '收盘差'),
                    )),
                    h('tbody', null, prediction.predicted.map((bar, index) => {
                      const actual = prediction.actual[index]
                      if (!actual) return null
                      return h('tr', { key: bar.date || index },
                        h('td', null, bar.date || `第${index + 1}根`),
                        h('td', { className: 'yp__mono' }, `${price(bar.open)} / ${price(bar.high)} / ${price(bar.low)} / ${price(bar.close)}`),
                        h('td', { className: 'yp__mono' }, `${price(actual.open)} / ${price(actual.high)} / ${price(actual.low)} / ${price(actual.close)}`),
                        h('td', { className: 'yp__mono' }, signedPct(((Number(bar.close) - Number(actual.close)) / Number(actual.close || 1)) * 100)),
                      )
                    })),
                  ),
                ) : null,
              )
            : null,
        ),
      )
    }

    /* ------------------------------------------------------------ profile */

    function ProfileDialog({ onClose }) {
      const [profile, setProfile] = useState(null)
      const [error, setError] = useState('')
      useEffect(() => {
        api('GET', '/profile').then(setProfile).catch((err) => setError(err.message))
      }, [])
      const maxCount = Math.max(1, ...(profile?.tags ?? []).map((tag) => tag.count))
      return h(Modal, {
        title: '你的偏差画像',
        subtitle: '只累计你自己的记录，不排名、不与他人比较',
        onClose,
        width: 'wide',
        footer: h('button', { type: 'button', className: 'yp__btn', onClick: onClose }, '关闭'),
      },
        error ? h('div', { className: 'yp__error' }, error) : null,
        !profile ? h('p', { className: 'yp__hint' }, '正在计算…') : profile.total === 0
          ? h('div', { className: 'yp__empty' },
              h('div', { className: 'yp__empty-title' }, '还没有已完成对比'),
              h('div', { className: 'yp__empty-text' }, '至少完成一条带实际值的预测后，这里会按你自己的历史累计偏差。'),
            )
          : h('div', { className: 'yp__section' },
              h('div', { className: 'yp__summary' },
                h('div', { className: 'yp__stat' }, h('div', { className: 'yp__stat-label' }, '已完成对比'), h('div', { className: 'yp__stat-value' }, profile.total)),
                h('div', { className: 'yp__stat' }, h('div', { className: 'yp__stat-label' }, '回放挑战'), h('div', { className: 'yp__stat-value' }, profile.byMode?.blind ?? 0)),
                h('div', { className: 'yp__stat' }, h('div', { className: 'yp__stat-label' }, '未来预测'), h('div', { className: 'yp__stat-value' }, profile.byMode?.future ?? 0)),
                h('div', { className: 'yp__stat' },
                  h('div', { className: 'yp__stat-label' }, '振幅比'),
                  h('div', { className: 'yp__stat-value' }, Number.isFinite(profile.rangeRatio) ? `${Math.round(profile.rangeRatio * 100)}%` : '—'),
                  h('div', { className: 'yp__hint' }, `方向命中 ${Number.isFinite(profile.closeDirectionAccuracy) ? `${profile.closeDirectionAccuracy}%` : '—'}`),
                ),
              ),
              h('h3', { className: 'yp__section-title' }, '四项平均偏差'),
              h('div', { className: 'yp__section', style: { gap: '7px' } },
                FIELDS.map((field) => {
                  const item = profile.direction?.[field] ?? {}
                  const pct = Number(item.pct ?? 0)
                  const width = Math.min(50, Math.abs(pct) / 2 * 50)
                  return h('div', { className: 'yp__bias-row', key: field },
                    h('span', { className: 'yp__bias-label' }, FIELD_LABELS[field]),
                    h('div', { className: 'yp__bias-track' },
                      h('span', { className: 'yp__bias-mid' }),
                      pct !== 0 ? h('span', { className: cx('yp__bias-fill', pct > 0 ? 'yp__bias-fill--up' : 'yp__bias-fill--down'), style: { width: `${width}%` } }) : null,
                    ),
                    h('span', { className: 'yp__bias-value' }, `${item.label ?? '—'} ${signedPct(pct)}`),
                  )
                }),
              ),
              h('h3', { className: 'yp__section-title' }, '常见模式'),
              h('div', { className: 'yp__section', style: { gap: '7px' } },
                (profile.tags ?? []).map((tag) => h('div', { className: 'yp__tagbar', key: tag.label },
                  h('span', { style: { flex: '0 0 148px' } }, tag.label),
                  h('div', { className: 'yp__tagbar-track' }, h('div', { className: 'yp__tagbar-fill', style: { width: `${(tag.count / maxCount) * 100}%` } })),
                  h('span', { className: 'yp__muted', style: { flex: '0 0 54px', textAlign: 'right' } }, `${tag.count} · ${tag.share}%`),
                )),
              ),
              h('h3', { className: 'yp__section-title' }, '最近几次'),
              h('ul', { className: 'yp__list-plain' },
                (profile.recent ?? []).map((item) => h('li', { key: item.predictionId },
                  h('span', null, `${item.symbol || '未命名预测'} · ${(item.tags ?? []).join(' / ') || '—'}`),
                  h('span', { className: 'yp__muted' }, shortDate(item.createdAt)),
                )),
              ),
              h('p', { className: 'yp__hint' }, '这些标签按固定阈值从你确认过的实际值里算出来，不是打分，也不是投资建议。'),
            ),
      )
    }

    /* --------------------------------------------------------------- data */

    function DataDialog({ state, onClose, onRefresh, onError }) {
      const [tab, setTab] = useState('data')
      const [settings, setSettings] = useState(state.settings)
      const [savingSettings, setSavingSettings] = useState(false)
      const [symbol, setSymbol] = useState('')
      const [from, setFrom] = useState('')
      const [to, setTo] = useState('')
      const [resetText, setResetText] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [ocrKey, setOcrKey] = useState('')

      const saveSettings = async () => {
        setSavingSettings(true)
        setError('')
        try {
          const result = await api('POST', '/settings', {
            networkAssist: settings.networkAssist,
            keepOriginals: settings.keepOriginals,
            ocrEndpoint: settings.ocrEndpoint,
            ocrModel: settings.ocrModel,
            ocrKey: ocrKey || undefined,
          })
          setSettings(result)
          setOcrKey('')
          onError?.('设置已保存')
        } catch (err) {
          setError(err.message)
        } finally {
          setSavingSettings(false)
        }
      }

      const clearRange = async () => {
        if (!window.confirm('清除选定范围内的原始 K 线数据？预测记录会保留。')) return
        setBusy(true)
        setError('')
        try {
          await api('POST', '/data/clear', { symbol: symbol || undefined, from: from || undefined, to: to || undefined })
          onRefresh?.()
          onError?.('导入数据已清除')
          onClose?.()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }

      const removeDataset = async (id) => {
        if (!window.confirm('删除这个数据集及其原始 K 线？引用它的预测记录仍会保留，但无法再还原当时的画布。')) return
        setBusy(true)
        try {
          await api('DELETE', `/datasets/${id}`)
          onRefresh?.()
          onError?.('数据集已删除')
          onClose?.()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }

      const resetAll = async () => {
        if (resetText !== 'DELETE') {
          setError('请输入 DELETE 确认清空')
          return
        }
        setBusy(true)
        setError('')
        try {
          await api('POST', '/reset', { confirm: 'DELETE' })
          setResetText('')
          onRefresh?.()
          onError?.('本机数据已全部清空')
          onClose?.()
        } catch (err) {
          setError(err.message)
        } finally {
          setBusy(false)
        }
      }

      return h(Modal, {
        title: '数据与设置',
        subtitle: '原始数据、预测、对比都只存在本机数据库',
        onClose,
        width: 'wide',
        footer: h('button', { type: 'button', className: 'yp__btn', onClick: onClose }, '关闭'),
      },
        h('div', { className: 'yp__tabs' },
          h('button', { type: 'button', className: cx('yp__tab', tab === 'data' && 'yp__tab--active'), onClick: () => setTab('data') }, '数据管理'),
          h('button', { type: 'button', className: cx('yp__tab', tab === 'settings' && 'yp__tab--active'), onClick: () => setTab('settings') }, '联网与隐私'),
        ),
        error ? h('div', { className: 'yp__error', style: { marginBottom: '12px' } }, error) : null,
        tab === 'data'
          ? h('div', { className: 'yp__section' },
              h('p', { className: 'yp__hint' }, `数据库：${state.dataFile ?? '本机 SQLite'}`),
              h('div', { className: 'yp__row' },
                h('h3', { className: 'yp__section-title yp__grow' }, `已导入数据集 · ${state.datasets?.length ?? 0}`),
                h('button', {
                  type: 'button', className: 'yp__btn yp__btn--small',
                  onClick: () => downloadFile(`${API}/export`, 'yupan-export.json').catch((err) => setError(err.message)),
                }, '导出全部数据'),
              ),
              (state.datasets?.length ?? 0) === 0
                ? h('p', { className: 'yp__hint' }, '还没有导入数据。')
                : h('div', { className: 'yp__table-wrap', style: { maxHeight: '260px' } },
                    h('table', { className: 'yp__table' },
                      h('thead', null, h('tr', null,
                        h('th', null, '标的'),
                        h('th', null, '区间'),
                        h('th', null, '根数'),
                        h('th', null, '来源'),
                        h('th', null, '操作'),
                      )),
                      h('tbody', null, state.datasets.map((dataset) => h('tr', { key: dataset.id },
                        h('td', null, dataset.symbol),
                        h('td', null, `${dataset.startDate} ~ ${dataset.endDate}`),
                        h('td', null, dataset.barCount),
                        h('td', null, dataset.source),
                        h('td', null,
                          h('div', { className: 'yp__row yp__row--end' },
                            dataset.keepOriginal ? h('button', {
                              type: 'button', className: 'yp__btn yp__btn--small',
                              onClick: () => downloadFile(`${API}/originals/${dataset.id}`, dataset.originalName || 'original').catch((err) => setError(err.message)),
                            }, '原文件') : null,
                            h('button', { type: 'button', className: 'yp__btn yp__btn--small yp__btn--danger', onClick: () => removeDataset(dataset.id), disabled: busy }, '删除'),
                          ),
                        ),
                      ))),
                    ),
                  ),
              h('h3', { className: 'yp__section-title', style: { marginTop: '16px' } }, '按标的 / 时间清除导入数据'),
              h('div', { className: 'yp__grid3' },
                h(Field, { label: '标的（可留空）' }, h('input', { className: 'yp__input', value: symbol, onChange: (event) => setSymbol(event.target.value), placeholder: '全部标的' })),
                h(Field, { label: '开始日期' }, h('input', { className: 'yp__input', type: 'date', value: from, onChange: (event) => setFrom(event.target.value) })),
                h(Field, { label: '结束日期' }, h('input', { className: 'yp__input', type: 'date', value: to, onChange: (event) => setTo(event.target.value) })),
              ),
              h('div', { className: 'yp__row' },
                h('span', { className: 'yp__hint' }, '日期留空则清除该标的的全部数据；标的也留空则清除所有原始 K 线。'),
                h('span', { className: 'yp__grow' }),
                h('button', { type: 'button', className: 'yp__btn yp__btn--danger', onClick: clearRange, disabled: busy }, '清除这段数据'),
              ),
              h('h3', { className: 'yp__section-title', style: { marginTop: '16px' } }, '清空全部'),
              h('p', { className: 'yp__hint' }, '会删除所有原始数据、预测记录、对比结果、原文件和设置，无法恢复。'),
              h('div', { className: 'yp__row' },
                h('input', { className: 'yp__input', style: { maxWidth: '180px' }, value: resetText, onChange: (event) => setResetText(event.target.value), placeholder: '输入 DELETE' }),
                h('button', { type: 'button', className: 'yp__btn yp__btn--danger', onClick: resetAll, disabled: busy }, '清空本机数据'),
              ),
            )
          : h('div', { className: 'yp__section' },
              h('h3', { className: 'yp__section-title' }, '联网辅助'),
              h(Switch, {
                checked: settings.networkAssist,
                onChange: (value) => setSettings((current) => ({ ...current, networkAssist: value })),
                title: '允许联网识别截图、辅助识别列名',
                description: '只把你要导入的截图或表格样例发给你自己配置的服务；关闭后只能手动输入或本地解析文件。',
              }),
              h('div', { className: 'yp__grid2' },
                h(Field, { label: 'OpenAI 兼容服务地址', hint: '例如 https://api.openai.com/v1' },
                  h('input', { className: 'yp__input', value: settings.ocrEndpoint ?? '', placeholder: 'https://…/v1', onChange: (event) => setSettings((current) => ({ ...current, ocrEndpoint: event.target.value })) }),
                ),
                h(Field, { label: '模型名', hint: '需要支持图片输入' },
                  h('input', { className: 'yp__input', value: settings.ocrModel ?? '', placeholder: 'gpt-4o-mini', onChange: (event) => setSettings((current) => ({ ...current, ocrModel: event.target.value })) }),
                ),
              ),
              h(Field, { label: 'API Key（留空表示不修改）', hint: settings.ocrConfigured ? '服务地址已配置；Key 只存在本机数据库' : '尚未配置识别服务' },
                h('input', { className: 'yp__input', type: 'password', value: ocrKey, placeholder: 'sk-…', onChange: (event) => setOcrKey(event.target.value) }),
              ),
              h('p', { className: 'yp__hint' }, '识别和列名建议都只是候选：逐项确认后才会写入数据库。识别失败不会自动填充。'),
              h('h3', { className: 'yp__section-title', style: { marginTop: '16px' } }, '本地保存'),
              h(Switch, {
                checked: settings.keepOriginals,
                onChange: (value) => setSettings((current) => ({ ...current, keepOriginals: value })),
                title: '保留导入的原文件 / 原图',
                description: '默认不保留。开启后原文件会存进本机数据库，可在数据管理里下载或删除。',
              }),
              h('div', { className: 'yp__row yp__row--end' },
                h('button', { type: 'button', className: 'yp__btn yp__btn--primary', onClick: saveSettings, disabled: savingSettings }, savingSettings ? '保存中…' : '保存设置'),
              ),
              h('p', { className: 'yp__hint' }, '本插件不连接任何行情接口，不自动获取价格，不预测涨跌，也不输出买卖建议。'),
            ),
      )
    }

    /* ------------------------------------------------------------- import */

    function ImportDialog({ state, onClose, onSaved, onError }) {
      const [tab, setTab] = useState('file')
      const [fileInfo, setFileInfo] = useState(null)
      const [parsing, setParsing] = useState(false)
      const [mapping, setMapping] = useState({})
      const [symbol, setSymbol] = useState('')
      const [conflictMode, setConflictMode] = useState('skip')
      const [keepOriginal, setKeepOriginal] = useState(Boolean(state.settings?.keepOriginals))
      const [confirmed, setConfirmed] = useState(false)
      const [result, setResult] = useState(null)
      const [error, setError] = useState('')
      const [submitting, setSubmitting] = useState(false)
      const [image, setImage] = useState(null)
      const [ocrLoading, setOcrLoading] = useState(false)
      const [ocrBars, setOcrBars] = useState([])
      const [ocrWarnings, setOcrWarnings] = useState([])
      const [ocrRowsConfirmed, setOcrRowsConfirmed] = useState({})
      const [aiLoading, setAiLoading] = useState(false)
      const [aiNotes, setAiNotes] = useState([])

      const parseFile = async (file) => {
        setParsing(true)
        setError('')
        setResult(null)
        try {
          const data = await fileToBase64(file)
          const parsed = await api('POST', '/import/parse', { filename: file.name, data })
          setFileInfo({ ...parsed, filename: file.name, file })
          setMapping(parsed.guess?.mapping ?? {})
          setSymbol(parsed.suggestedSymbol || '')
          setAiNotes([])
          setConfirmed(false)
        } catch (err) {
          setError(err.message)
        } finally {
          setParsing(false)
        }
      }

      const mappingComplete = ['date', 'open', 'high', 'low', 'close'].every((field) => Number.isInteger(mapping[field]) && mapping[field] >= 0)
      const mappedColumns = ['date', 'open', 'high', 'low', 'close'].map((field) => mapping[field]).filter((index) => Number.isInteger(index) && index >= 0)
      const mappingUnique = new Set(mappedColumns).size === mappedColumns.length
      const normalizedPreview = useMemo(() => {
        if (!fileInfo || !mappingComplete) return []
        return fileInfo.rows.slice(0, 8).map((row, index) => ({
          row: index + (fileInfo.headerRow >= 0 ? 2 : 1),
          date: normalizeDatePreview(row[mapping.date]),
          open: numberPreview(row[mapping.open]),
          high: numberPreview(row[mapping.high]),
          low: numberPreview(row[mapping.low]),
          close: numberPreview(row[mapping.close]),
        }))
      }, [fileInfo, mappingComplete, mapping.date, mapping.open, mapping.high, mapping.low, mapping.close])

      const aiMap = async () => {
        if (!fileInfo) return
        setAiLoading(true)
        setError('')
        try {
          const response = await api('POST', '/import/ai-map', { importId: fileInfo.importId })
          setMapping(response.mapping ?? {})
          setAiNotes(response.notes ?? [])
          setConfirmed(false)
        } catch (err) {
          setError(err.message)
        } finally {
          setAiLoading(false)
        }
      }

      const confirmFile = async () => {
        setError('')
        if (!fileInfo) return
        if (!mappingComplete || !mappingUnique) {
          setError('请把日期和四个价格映射到不同的列')
          return
        }
        if (!confirmed) {
          setError('请先勾选“我已核对字段映射与预览数据”')
          return
        }
        setSubmitting(true)
        try {
          const response = await api('POST', '/import/confirm', {
            importId: fileInfo.importId,
            mapping,
            symbol,
            conflictMode,
            keepOriginal,
          })
          setResult(response)
          onSaved?.()
        } catch (err) {
          setError(err.message)
        } finally {
          setSubmitting(false)
        }
      }

      const recognize = async (dataUrl) => {
        setOcrLoading(true)
        setError('')
        setOcrBars([])
        setOcrWarnings([])
        try {
          const response = await api('POST', '/ocr', { image: dataUrl })
          setOcrBars((response.bars ?? []).map((bar) => ({
            date: bar.date ?? '',
            open: String(bar.open ?? ''),
            high: String(bar.high ?? ''),
            low: String(bar.low ?? ''),
            close: String(bar.close ?? ''),
          })))
          setOcrWarnings(response.warnings ?? [])
          setOcrRowsConfirmed({})
        } catch (err) {
          setError(err.message)
        } finally {
          setOcrLoading(false)
        }
      }

      const chooseImage = async (file) => {
        const dataUrl = await fileToBase64(file)
        setImage({ dataUrl, filename: file.name, mime: file.type })
        setOcrBars([])
        setOcrWarnings([])
        setError('')
        if (state.settings?.networkAssist && state.settings?.ocrConfigured) recognize(dataUrl)
      }

      const updateOcrBar = (index, field, value) => {
        setOcrBars((current) => current.map((bar, offset) => offset === index ? { ...bar, [field]: value } : bar))
        setOcrRowsConfirmed((current) => ({ ...current, [index]: false }))
      }

      const removeOcrBar = (index) => {
        setOcrBars((current) => current.filter((_, offset) => offset !== index))
        setOcrRowsConfirmed({})
      }

      const confirmOcr = async () => {
        setError('')
        if (symbol.trim() === '') {
          setError('请填写标的代码')
          return
        }
        const unchecked = ocrBars.map((_, index) => index).filter((index) => ocrRowsConfirmed[index] !== true)
        if (unchecked.length > 0) {
          setError(`还有 ${unchecked.length} 根没有逐项核对，请逐根勾选“已核对”`)
          return
        }
        const bars = ocrBars.map((bar) => ({
          date: normalizeDatePreview(bar.date) ?? '',
          open: Number(bar.open),
          high: Number(bar.high),
          low: Number(bar.low),
          close: Number(bar.close),
        }))
        if (bars.length === 0) {
          setError('没有可确认的 K 线')
          return
        }
        if (bars.some((bar) => !bar.date || !isOhlcValid(bar))) {
          setError('有日期无法识别或 high/low 与 open/close 矛盾的行，请修正后再确认')
          return
        }
        setSubmitting(true)
        try {
          const response = await api('POST', '/import/confirm', {
            symbol: symbol.trim(),
            bars,
            source: 'ocr',
            name: image ? `${symbol.trim()} · ${image.filename}` : undefined,
            conflictMode,
            keepOriginal,
            original: keepOriginal && image ? { data: image.dataUrl, filename: image.filename, mime: image.mime } : undefined,
          })
          setResult(response)
          onSaved?.()
        } catch (err) {
          setError(err.message)
        } finally {
          setSubmitting(false)
        }
      }

      const close = () => {
        if (result) onClose()
        else onClose()
      }

      return h(Modal, {
        title: '导入历史数据',
        subtitle: '只用于回放挑战；未来预测不用导入，画完直接保存',
        width: 'wide',
        onClose: close,
        footer: result
          ? h('button', { type: 'button', className: 'yp__btn yp__btn--primary', onClick: onClose }, '完成')
          : h('button', { type: 'button', className: 'yp__btn', onClick: onClose }, '取消'),
      },
        h('div', { className: 'yp__tabs' },
          h('button', { type: 'button', className: cx('yp__tab', tab === 'file' && 'yp__tab--active'), onClick: () => setTab('file') }, 'CSV / XLSX'),
          h('button', { type: 'button', className: cx('yp__tab', tab === 'ocr' && 'yp__tab--active'), onClick: () => setTab('ocr') }, '截图识别'),
        ),
        error ? h('div', { className: 'yp__error', style: { marginBottom: '12px' } }, error) : null,

        tab === 'file'
          ? result
            ? h('div', { className: 'yp__section' },
                h('h3', { className: 'yp__section-title' }, '导入完成'),
                h('p', { className: 'yp__hint' }, `写入 ${result.imported ?? 0} 根；跳过重复 ${result.skipped ?? 0} 根；覆盖 ${result.overwritten ?? 0} 根；无效行 ${result.invalid ?? 0} 行。`),
                result.conflictDates?.length ? h('p', { className: 'yp__hint' }, `重复日期：${result.conflictDates.join('、')}`) : null,
                result.errors?.length ? h('div', { className: 'yp__error' }, result.errors.join('；')) : null,
              )
            : h('div', { className: 'yp__section' },
                h('label', { className: 'yp__drop' },
                  h('span', null, parsing ? '正在本地解析…' : '点击选择或拖入 CSV / XLSX 文件'),
                  h('span', { className: 'yp__hint' }, '日期、开盘、最高、最低、收盘；解析后逐项确认列映射'),
                  h('input', {
                    type: 'file', accept: '.csv,.tsv,.txt,.xlsx,.xlsm', style: { display: 'none' },
                    onChange: (event) => { const file = event.target.files?.[0]; if (file) parseFile(file); event.target.value = '' },
                  }),
                ),
                fileInfo ? h('div', { className: 'yp__section' },
                  h('div', { className: 'yp__row' },
                    h('strong', null, fileInfo.filename),
                    h('span', { className: 'yp__hint' }, `${fileInfo.kind.toUpperCase()} · ${fileInfo.totalRows} 行 · ${fileInfo.columns.length} 列`),
                    fileInfo.guess?.confidence !== undefined ? h('span', { className: 'yp__tag' }, `本地识别 ${fileInfo.guess.confidence}%`) : null,
                  ),
                  fileInfo.warnings?.length ? h('p', { className: 'yp__hint' }, fileInfo.warnings.join('；')) : null,
                  h('div', { className: 'yp__preview-table' },
                    h('table', null,
                      h('thead', null, h('tr', null, fileInfo.columns.map((column) => h('th', { key: column.index }, column.label)))),
                      h('tbody', null, fileInfo.rows.slice(0, 8).map((row, index) => h('tr', { key: index }, fileInfo.columns.map((column) => h('td', { key: column.index }, String(row[column.index] ?? '')))))),
                    ),
                  ),
                  normalizedPreview.length > 0
                    ? h('div', { className: 'yp__preview-table' },
                        h('table', null,
                          h('thead', null, h('tr', null,
                            h('th', null, '行'),
                            h('th', null, '日期（解析后）'),
                            h('th', null, '开盘'),
                            h('th', null, '最高'),
                            h('th', null, '最低'),
                            h('th', null, '收盘'),
                          )),
                          h('tbody', null, normalizedPreview.map((row) => h('tr', { key: row.row },
                            h('td', null, row.row),
                            h('td', null, row.date ?? '无法识别'),
                            h('td', null, row.open ?? '—'),
                            h('td', null, row.high ?? '—'),
                            h('td', null, row.low ?? '—'),
                            h('td', null, row.close ?? '—'),
                          ))),
                        ),
                      )
                    : null,
                  h('div', { className: 'yp__row' },
                    h('h3', { className: 'yp__section-title yp__grow' }, '字段映射'),
                    state.settings?.networkAssist && state.settings?.ocrConfigured
                      ? h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: aiMap, disabled: aiLoading }, aiLoading ? '识别中…' : '联网辅助识别列名')
                      : h('span', { className: 'yp__hint' }, '本地已尽量识别；联网辅助可在设置里开启'),
                  ),
                  aiNotes.length > 0 ? h('p', { className: 'yp__hint' }, `联网建议：${aiNotes.join('；')}`) : null,
                  h('div', { className: 'yp__mapping' },
                    [['date', '日期 *'], ['open', '开盘 *'], ['high', '最高 *'], ['low', '最低 *'], ['close', '收盘 *'], ['volume', '成交量'], ['symbol', '标的列']].map(([field, label]) =>
                      h(Field, { key: field, label },
                        h('select', {
                          className: 'yp__select',
                          value: Number.isInteger(mapping[field]) && mapping[field] >= 0 ? String(mapping[field]) : '',
                          onChange: (event) => {
                            const value = event.target.value === '' ? -1 : Number(event.target.value)
                            setMapping((current) => ({ ...current, [field]: value }))
                            setConfirmed(false)
                          },
                        },
                          h('option', { value: '' }, '不映射'),
                          fileInfo.columns.map((column) => h('option', { key: column.index, value: String(column.index) }, column.label)),
                        ),
                      ),
                    ),
                  ),
                  h('div', { className: 'yp__grid3' },
                    h(Field, { label: '标的代码' },
                      h('input', { className: 'yp__input', value: symbol, onChange: (event) => { setSymbol(event.target.value); setConfirmed(false) }, placeholder: '如 600519' }),
                    ),
                    h(Field, { label: '重复日期' },
                      h('select', { className: 'yp__select', value: conflictMode, onChange: (event) => setConflictMode(event.target.value) },
                        h('option', { value: 'skip' }, '跳过已有数据'),
                        h('option', { value: 'overwrite' }, '覆盖已有数据'),
                      ),
                    ),
                    h('div', { className: 'yp__field' },
                      h('span', { className: 'yp__label' }, '原文件'),
                      h('label', { className: 'yp__check' },
                        h('input', { type: 'checkbox', checked: keepOriginal, onChange: (event) => setKeepOriginal(event.target.checked) }),
                        h('span', null, '保留原文件'),
                      ),
                    ),
                  ),
                  h('label', { className: 'yp__check' },
                    h('input', { type: 'checkbox', checked: confirmed, onChange: (event) => setConfirmed(event.target.checked) }),
                    h('span', null, '我已核对字段映射与预览数据，确认写入本机数据库'),
                  ),
                  h('div', { className: 'yp__row yp__row--end' },
                    h('button', { type: 'button', className: 'yp__btn yp__btn--primary', onClick: confirmFile, disabled: submitting || !mappingComplete || !mappingUnique },
                      submitting ? '写入中…' : '确认写入'),
                  ),
                ) : null,
              )
          : result
            ? h('div', { className: 'yp__section' },
                h('h3', { className: 'yp__section-title' }, '写入完成'),
                h('p', { className: 'yp__hint' }, `写入 ${result.imported ?? 0} 根，跳过 ${result.skipped ?? 0} 根，覆盖 ${result.overwritten ?? 0} 根。`),
              )
            : h('div', { className: 'yp__section' },
                h('label', { className: 'yp__drop' },
                  h('span', null, image ? '已选择截图，点击可更换' : '点击选择或拖入 K 线截图'),
                  h('span', { className: 'yp__hint' }, 'PNG / JPEG / WebP；识别只是候选，逐项确认后才入库'),
                  h('input', {
                    type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', style: { display: 'none' },
                    onChange: (event) => { const file = event.target.files?.[0]; if (file) chooseImage(file); event.target.value = '' },
                  }),
                ),
                image ? h('div', { className: 'yp__grid2' },
                  h('div', null,
                    h('img', { src: image.dataUrl, alt: '截图预览', style: { width: '100%', maxHeight: '260px', objectFit: 'contain', borderRadius: '10px', border: '1px solid var(--dsw-alias-border-l1)' } }),
                    h('div', { className: 'yp__row', style: { marginTop: '8px' } },
                      h('button', { type: 'button', className: 'yp__btn', onClick: () => recognize(image.dataUrl), disabled: ocrLoading || !state.settings?.networkAssist || !state.settings?.ocrConfigured },
                        ocrLoading ? '识别中…' : '联网识别'),
                      !state.settings?.networkAssist ? h('span', { className: 'yp__hint' }, '联网识别已关闭，可参考截图在右侧手动录入') : null,
                      state.settings?.networkAssist && !state.settings?.ocrConfigured ? h('span', { className: 'yp__hint' }, '尚未配置识别服务') : null,
                    ),
                  ),
                  h('div', null,
                    ocrWarnings.length > 0 ? h('div', { className: 'yp__error', style: { marginBottom: '8px' } }, ocrWarnings.join('；')) : null,
                    h('div', { className: 'yp__table-wrap', style: { maxHeight: '260px' } },
                      h('table', { className: 'yp__table' },
                        h('thead', null, h('tr', null,
                          h('th', null, '日期'),
                          ...FIELDS.map((field) => h('th', { key: field }, FIELD_LABELS[field])),
                          h('th', null, '已核对'),
                          h('th', null, ''),
                        )),
                        h('tbody', null, ocrBars.map((bar, index) => h('tr', { key: index },
                          h('td', null, h('input', { className: 'yp__num', style: { width: '92px', textAlign: 'left' }, value: bar.date, placeholder: 'YYYY-MM-DD', onChange: (event) => updateOcrBar(index, 'date', event.target.value) })),
                          ...FIELDS.map((field) => h('td', { key: field }, h('input', { className: 'yp__num', value: bar[field], onChange: (event) => updateOcrBar(index, field, event.target.value) }))),
                          h('td', null, h('input', {
                            type: 'checkbox', checked: ocrRowsConfirmed[index] === true,
                            'aria-label': `确认第 ${index + 1} 根`,
                            onChange: (event) => setOcrRowsConfirmed((current) => ({ ...current, [index]: event.target.checked })),
                          })),
                          h('td', null, h('button', { type: 'button', className: 'yp__btn yp__btn--small yp__btn--ghost', onClick: () => removeOcrBar(index) }, '移除')),
                        ))),
                      ),
                    ),
                    h('div', { className: 'yp__row', style: { marginTop: '8px' } },
                      h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: () => setOcrBars((current) => [...current, { date: '', open: '', high: '', low: '', close: '' }]) }, '加一行'),
                      h('span', { className: 'yp__hint' }, '识别失败不会猜值，可手动补行'),
                    ),
                  ),
                ) : h('p', { className: 'yp__hint' }, '选择截图后，可以联网识别或直接对照截图手动录入。'),
                ocrBars.length > 0 ? h('div', { className: 'yp__section' },
                  h('div', { className: 'yp__grid3' },
                    h(Field, { label: '标的代码' }, h('input', { className: 'yp__input', value: symbol, onChange: (event) => setSymbol(event.target.value), placeholder: '如 600519' })),
                    h(Field, { label: '重复日期' }, h('select', { className: 'yp__select', value: conflictMode, onChange: (event) => setConflictMode(event.target.value) },
                      h('option', { value: 'skip' }, '跳过已有数据'),
                      h('option', { value: 'overwrite' }, '覆盖已有数据'),
                    )),
                    h('div', { className: 'yp__field' },
                      h('span', { className: 'yp__label' }, '原图'),
                      h('label', { className: 'yp__check' },
                        h('input', { type: 'checkbox', checked: keepOriginal, onChange: (event) => setKeepOriginal(event.target.checked) }),
                        h('span', null, '保留原图'),
                      ),
                    ),
                  ),
                  h('div', { className: 'yp__row' },
                    h('button', {
                      type: 'button', className: 'yp__btn yp__btn--small',
                      onClick: () => setOcrRowsConfirmed(Object.fromEntries(ocrBars.map((_, index) => [index, true]))),
                    }, '全部标记为已核对'),
                    h('span', { className: 'yp__hint' }, '逐根核对日期与四个价格；改动任意一格会保留原勾选，请重新确认该行'),
                  ),
                  h('div', { className: 'yp__row yp__row--end' },
                    h('button', { type: 'button', className: 'yp__btn yp__btn--primary', onClick: confirmOcr, disabled: submitting }, submitting ? '写入中…' : '确认写入'),
                  ),
                ) : null,
              ),
      )
    }

    /* --------------------------------------------------------------- panel */

    const PluginContext = createContext(null)

    function YupanPanel() {
      const ctx = useContext(PluginContext)
      const [state, setState] = useState(null)
      const [error, setError] = useState('')
      const [filter, setFilter] = useState(() => {
        try { return sessionStorage.getItem('yp-filter') || 'all' } catch { return 'all' }
      })
      const [query, setQuery] = useState('')
      const [sort, setSort] = useState('created')
      const [modal, setModal] = useState(null)
      const [toast, setToast] = useState('')

      const load = useCallback(async () => {
        try {
          const data = await api('GET', '/state')
          setState(data)
          setError('')
        } catch (err) {
          setError(err.message)
        }
      }, [])

      useEffect(() => { load() }, [load])
      useEffect(() => {
        const focusDue = () => setFilter('due')
        window.addEventListener('yupan-focus-due', focusDue)
        return () => window.removeEventListener('yupan-focus-due', focusDue)
      }, [])
      useEffect(() => {
        try { sessionStorage.setItem('yp-filter', filter) } catch { /* ignore */ }
      }, [filter])
      useEffect(() => {
        if (toast === '') return undefined
        const timer = setTimeout(() => setToast(''), 3200)
        return () => clearTimeout(timer)
      }, [toast])

      const notify = (message) => setToast(message)

      const openRecord = async (prediction) => {
        try {
          const detail = await api('GET', `/predictions/${prediction.id}`)
          if (detail.prediction.status === 'drawing') setModal({ kind: 'studio', detail })
          else setModal({ kind: 'detail', detail })
        } catch (err) {
          notify(err.message)
        }
      }

      const openFuture = () => setModal({ kind: 'studio', initialMode: 'future' })
      const openBlind = () => {
        if ((state?.datasets?.length ?? 0) === 0) {
          notify('回放挑战需要先导入历史数据；未来预测不需要')
          setModal({ kind: 'import' })
          return
        }
        setModal({ kind: 'studio', initialMode: 'blind' })
      }

      const openActual = async (prediction) => {
        try {
          const detail = await api('GET', `/predictions/${prediction.id}`)
          setModal({ kind: 'actual', detail })
        } catch (err) {
          notify(err.message)
        }
      }

      useEffect(() => {
        if (state === null) return
        let id = ''
        try { id = sessionStorage.getItem('yp-open-due') ?? '' } catch { /* ignore */ }
        if (id === '') return
        try { sessionStorage.removeItem('yp-open-due') } catch { /* ignore */ }
        const prediction = (state.predictions ?? []).find((item) => item.id === id)
        if (prediction) openActual(prediction)
      }, [state])

      useEffect(() => {
        const openDue = (event) => {
          const id = event?.detail?.id
          if (!id) return
          const prediction = (state?.predictions ?? []).find((item) => item.id === id)
          if (prediction) openActual(prediction)
        }
        window.addEventListener('yupan-open-due', openDue)
        return () => window.removeEventListener('yupan-open-due', openDue)
      }, [state])

      const deletePrediction = async (id) => {
        if (!window.confirm('删除这条预测记录？')) return
        try {
          await api('DELETE', `/predictions/${id}`)
          setModal(null)
          await load()
          notify('已删除')
        } catch (err) {
          notify(err.message)
        }
      }

      const predictions = state?.predictions ?? []
      const counts = useMemo(() => {
        const map = { all: predictions.length }
        for (const prediction of predictions) map[prediction.status] = (map[prediction.status] ?? 0) + 1
        return map
      }, [predictions])

      const visible = useMemo(() => {
        const text = query.trim().toLowerCase()
        const list = predictions.filter((prediction) => {
          if (filter !== 'all' && prediction.status !== filter) return false
          if (text === '') return true
          return String(prediction.symbol || '未命名预测').toLowerCase().includes(text) || String(prediction.reason ?? '').toLowerCase().includes(text)
        })
        return list.sort((left, right) => {
          if (sort === 'due') return String(left.dueAt ?? '9999').localeCompare(String(right.dueAt ?? '9999'))
          if (sort === 'symbol') return String(left.symbol).localeCompare(String(right.symbol))
          return right.createdAt - left.createdAt
        })
      }, [predictions, filter, query, sort])

      return h('div', { className: 'yp' },
        h('style', null, CSS),
        h('div', { className: 'yp__header' },
          h('div', null,
            h('h1', { className: 'yp__title' }, '预判'),
            h('p', { className: 'yp__subtitle' }, '记下你自己的价格判断，到期用实际值对照。不取行情，不做建议。'),
          ),
          h('div', { className: 'yp__header-actions' },
            h('button', { type: 'button', className: 'yp__btn', onClick: () => setModal({ kind: 'profile' }) }, '我的画像'),
            h('button', { type: 'button', className: 'yp__btn', onClick: () => setModal({ kind: 'data' }) }, '数据'),
          ),
        ),
        h('div', { className: 'yp__scroll' },
          h('div', { className: 'yp__inner' },
            error ? h('div', { className: 'yp__error', style: { marginBottom: '12px' } }, `${error}　`, h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: load }, '重试')) : null,
            h('div', { className: 'yp__quick' },
              h('div', { className: 'yp__quick-card' },
                h('div', { className: 'yp__quick-kicker' }, '有历史数据'),
                h('div', { className: 'yp__quick-title' }, '回放挑战'),
                h('div', { className: 'yp__quick-desc' }, '用你导入的 K 线，遮住末尾几根，画完立即揭晓。'),
                h('div', { className: 'yp__quick-actions' },
                  h('button', { type: 'button', className: 'yp__btn yp__btn--small', onClick: openBlind }, '开始挑战'),
                  h('button', { type: 'button', className: 'yp__btn yp__btn--small yp__btn--ghost', onClick: () => setModal({ kind: 'import' }) }, '导入历史数据'),
                ),
              ),
              h('div', {
                className: 'yp__quick-card yp__quick-card--future',
                role: 'button', tabIndex: 0,
                onClick: openFuture,
                onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openFuture() } },
              },
                h('div', { className: 'yp__quick-kicker' }, '不用导入数据'),
                h('div', { className: 'yp__quick-title' }, '未来预测'),
                h('div', { className: 'yp__quick-desc' }, '直接画出你的判断。名称、时间都可以不填，随时手动填实际值。'),
                h('div', { className: 'yp__quick-actions' },
                  h('button', { type: 'button', className: 'yp__btn yp__btn--small yp__btn--primary', onClick: (event) => { event.stopPropagation(); openFuture() } }, '直接开始'),
                ),
              ),
            ),
            h('div', { className: 'yp__toolbar' },
              h('div', { className: 'yp__chips' },
                STATUS_FILTERS.map(([value, label]) => h('button', {
                  key: value, type: 'button',
                  className: cx('yp__chip', filter === value && 'yp__chip--active'),
                  onClick: () => setFilter(value),
                }, label, h('span', { className: 'yp__chip-count' }, counts[value] ?? 0))),
              ),
              h('span', { className: 'yp__spacer' }),
              h('input', {
                className: 'yp__input', style: { width: '150px' }, value: query,
                placeholder: '搜索标的 / 理由', onChange: (event) => setQuery(event.target.value),
              }),
              h('select', { className: 'yp__select', style: { width: '130px' }, value: sort, onChange: (event) => setSort(event.target.value) },
                h('option', { value: 'created' }, '最新创建'),
                h('option', { value: 'due' }, '到期最近'),
                h('option', { value: 'symbol' }, '按标的'),
              ),
            ),
            visible.length === 0
              ? predictions.length === 0
                ? h('div', { className: 'yp__empty' },
                    h('div', { className: 'yp__empty-title' }, '还没有预测记录'),
                    h('div', { className: 'yp__empty-text' }, '用上面的两个入口开始：未来预测直接画；回放挑战先导入 CSV 或 XLSX。'),
                  )
                : h('div', { className: 'yp__empty' }, h('div', { className: 'yp__empty-title' }, '这个筛选下没有记录'), h('div', { className: 'yp__empty-text' }, '换一个状态看看。'))
              : h('div', { className: 'yp__list' },
                  visible.map((prediction) => {
                    const status = STATUS[prediction.status] ?? STATUS.drawing
                    return h('div', {
                      key: prediction.id, className: 'yp__card', role: 'button', tabIndex: 0,
                      onClick: () => openRecord(prediction),
                      onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openRecord(prediction) } },
                    },
                      h('div', { className: 'yp__card-main' },
                        h('div', { className: 'yp__card-title' },
                          h('span', { className: 'yp__symbol' }, prediction.symbol || '未命名预测'),
                          h(Badge, { tone: prediction.mode === 'blind' ? 'muted' : 'brand' }, MODES[prediction.mode]),
                          h(Badge, { tone: status.tone }, status.label),
                        ),
                        h('div', { className: 'yp__card-meta' },
                          h('span', null, `${prediction.horizon} 根`),
                          h('span', null, prediction.targetStart ? `${prediction.targetStart} ~ ${prediction.targetEnd}` : '未设时间'),
                          h('span', null, prediction.datasetName ?? (prediction.mode === 'future' ? '不用数据' : '数据集已删除')),
                          h('span', null, `创建 ${shortDate(prediction.createdAt)}`),
                        ),
                        prediction.reason ? h('div', { className: 'yp__reason' }, prediction.reason) : null,
                      ),
                      h('div', { className: 'yp__card-preview' },
                        prediction.preview
                          ? h('div', { className: 'yp__ohlc' },
                              h('span', null, `开 ${price(prediction.preview.open)}`),
                              h('span', null, `高 ${price(prediction.preview.high)}`),
                              h('span', null, `低 ${price(prediction.preview.low)}`),
                              h('span', null, `收 ${price(prediction.preview.close)}`),
                            )
                          : h('span', { className: 'yp__muted' }, '还没画'),
                        h(Sparkline, { values: prediction.closes }),
                      ),
                      h('div', { className: 'yp__card-side' },
                        (prediction.tags ?? []).length > 0
                          ? h('div', { className: 'yp__row' }, prediction.tags.slice(0, 2).map((tag) => h('span', { key: tag.key, className: 'yp__tag' }, tag.label)))
                          : h('span', { className: 'yp__hint' }, prediction.status === 'done' ? '已对比' : status.label),
                        h('div', { className: 'yp__card-actions' },
                          prediction.status === 'drawing'
                            ? h('button', { type: 'button', className: 'yp__btn yp__btn--small yp__btn--primary', onClick: (event) => { event.stopPropagation(); openRecord(prediction) } }, '继续画')
                            : null,
                          prediction.status === 'due' || (prediction.mode === 'future' && prediction.status === 'awaiting')
                            ? h('button', { type: 'button', className: 'yp__btn yp__btn--small yp__btn--primary', onClick: (event) => { event.stopPropagation(); openActual(prediction) } }, '填实际值')
                            : null,
                          h('button', {
                            type: 'button', className: 'yp__btn yp__btn--small yp__btn--ghost',
                            onClick: (event) => { event.stopPropagation(); deletePrediction(prediction.id) },
                            'aria-label': '删除',
                          }, '删除'),
                        ),
                      ),
                    )
                  }),
                ),
            h('p', { className: 'yp__compliance' }, '不接行情接口 · 不自动获取价格 · 不预测涨跌 · 不输出买卖建议'),
          ),
        ),
        modal?.kind === 'studio' && modal.detail
          ? h(Studio, {
              detail: modal.detail,
              onClose: () => { setModal(null); load() },
              onSaved: (detail) => { setModal({ kind: 'detail', detail }); load() },
              onRefresh: load,
              onError: notify,
              onImport: () => setModal({ kind: 'import' }),
            })
          : null,
        modal?.kind === 'studio' && !modal.detail
          ? h(Studio, {
              initialMode: modal.initialMode,
              onClose: () => { setModal(null); load() },
              onSaved: (detail) => { setModal({ kind: 'detail', detail }); load() },
              onRefresh: load,
              onError: notify,
              onImport: () => setModal({ kind: 'import' }),
            })
          : null,
        modal?.kind === 'detail'
          ? h(DetailDialog, {
              detail: modal.detail,
              onClose: () => { setModal(null); load() },
              onEdit: (detail) => setModal({ kind: 'studio', detail }),
              onActual: (detail) => setModal({ kind: 'actual', detail }),
              onDelete: deletePrediction,
              onRefresh: load,
            })
          : null,
        modal?.kind === 'actual'
          ? h(ActualDialog, {
              detail: modal.detail,
              settings: state?.settings,
              onClose: () => { setModal(null); load() },
              onSaved: (detail) => { setModal({ kind: 'detail', detail }); load(); notify('实际值已保存，对比已生成') },
              onError: notify,
            })
          : null,
        modal?.kind === 'profile' ? h(ProfileDialog, { onClose: () => setModal(null) }) : null,
        modal?.kind === 'data'
          ? h(DataDialog, {
              state: state ?? { settings: {}, datasets: [] },
              onClose: () => { setModal(null); load() },
              onRefresh: load,
              onError: notify,
            })
          : null,
        modal?.kind === 'import'
          ? h(ImportDialog, {
              state: state ?? { settings: {}, datasets: [] },
              onClose: () => { setModal(null); load() },
              onSaved: load,
              onError: notify,
            })
          : null,
        toast ? h('div', { className: 'yp__toast' }, toast) : null,
      )
    }

    function DueReminder() {
      const ctx = useContext(PluginContext)
      const [state, setState] = useState(null)
      const [dismissed, setDismissed] = useState(false)
      useEffect(() => {
        let alive = true
        const load = () => api('GET', '/state').then((data) => { if (alive) setState(data) }).catch(() => {})
        load()
        const timer = setInterval(load, 300000)
        const onFocus = () => load()
        window.addEventListener('focus', onFocus)
        return () => {
          alive = false
          clearInterval(timer)
          window.removeEventListener('focus', onFocus)
        }
      }, [])
      const due = state?.dueList ?? (state?.predictions ?? []).filter((prediction) => prediction.status === 'due')
      if (due.length === 0 || dismissed) return null
      const first = due[0]
      const go = () => {
        try {
          sessionStorage.setItem('yp-filter', 'due')
          sessionStorage.setItem('yp-open-due', first.id)
        } catch { /* ignore */ }
        window.dispatchEvent(new Event('yupan-focus-due'))
        window.dispatchEvent(new CustomEvent('yupan-open-due', { detail: { id: first.id } }))
        const layout = ctx.get('layout')
        if (layout && typeof layout.selectPanel === 'function') layout.selectPanel(PANEL_ID)
      }
      return h(React.Fragment, null,
        h('style', null, DOCK_CSS),
        h('div', { className: 'yp__dock', role: 'status' },
          h('span', null, daysAgo(first.createdAt) === 0
            ? `你今天预测过 ${first.symbol || '一条记录'}，要填实际值对比吗？`
            : `你 ${daysAgo(first.createdAt)} 天前预测过 ${first.symbol || '一条记录'}，要填实际值对比吗？`),
          due.length > 1 ? h('span', { className: 'yp__muted' }, `还有 ${due.length - 1} 条` ) : null,
          h('button', { type: 'button', className: 'yp__dock-link', onClick: go }, '去填写'),
          h('button', { type: 'button', className: 'yp__dock-close', onClick: () => setDismissed(true), 'aria-label': '稍后再说' }, '×'),
        ),
      )
    }

    /* ---------------------------------------------------------------- apply */

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, DICTIONARIES))
      const translate = ctx.locale.bind(NS)
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 12, label: () => translate('panel') }, PanelIcon),
      )
      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID }, () =>
          h(PluginContext.Provider, { value: ctx }, h(YupanPanel)),
        ),
      )
      ctx.slots.inject('conversation.composer.dock', () =>
        ctx.slots.register({ name: 'conversation.composer.dock', id: 'yupan-reminder', order: 60 }, () =>
          h(PluginContext.Provider, { value: ctx }, h(DueReminder)),
        ),
      )
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
