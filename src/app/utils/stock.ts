// Imported stock quantities were stored as unit strings, not verified balances.
export const isImportedStockAmount = (value?: string | null): boolean =>
  /^\s*(?:\d|[一二三四五六七八九十百千万两兩零〇]+\s*(?:个|個|包|盒|支|件|瓶|套|袋|罐|盘|盤|片|条|條|对|對|只|双|雙))/.test(value || '');
