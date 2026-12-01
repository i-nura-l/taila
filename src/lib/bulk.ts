// Bulk upload: turn a table pasted from Excel / Google Sheets, or a .csv file,
// into products. Pure functions only (no page, no database), so they are easy to test.
//
// One row = one product. Sizes go in one cell: "S:2, M:3, L" (no number = 1 piece),
// "42 44 46", or "Один размер:5". Rows with the same name are joined into one product.
import { CATEGORIES } from './ui';

export type BulkRow = {
  line: number;          // row number in the seller's table, for error messages
  title: string;
  category: string;
  price: number;
  old_price: number | null;
  collection: string;
  color: string;
  description: string;
  sizes: { size: string; quantity: number }[];
  errors: string[];      // i18n keys
};

// Header names we recognise (Russian, Kyrgyz, English), lower case.
const HEADERS: Record<string, keyof BulkRow | 'sizes'> = {
  'название': 'title', 'наименование': 'title', 'товар': 'title', 'аталышы': 'title', 'title': 'title', 'name': 'title',
  'категория': 'category', 'категориясы': 'category', 'category': 'category',
  'цена': 'price', 'баасы': 'price', 'баа': 'price', 'price': 'price',
  'старая цена': 'old_price', 'цена до скидки': 'old_price', 'эски баа': 'old_price', 'old price': 'old_price',
  'размеры': 'sizes', 'размер': 'sizes', 'өлчөмдөр': 'sizes', 'өлчөм': 'sizes', 'sizes': 'sizes', 'size': 'sizes',
  'цвет': 'color', 'түсү': 'color', 'түс': 'color', 'color': 'color', 'colour': 'color',
  'коллекция': 'collection', 'топтом': 'collection', 'collection': 'collection',
  'описание': 'description', 'сүрөттөмө': 'description', 'description': 'description',
};
const DEFAULT_ORDER: (keyof BulkRow | 'sizes')[] = ['title', 'category', 'price', 'sizes', 'color', 'collection', 'description', 'old_price'];

// Words sellers use for categories -> our category keys. Matched as the start of a word.
const CATEGORY_WORDS: [string, string][] = [
  ['плать', 'dress'], ['сарафан', 'dress'], ['көйнөк', 'dress'], ['dress', 'dress'],
  ['верхн', 'outerwear'], ['куртк', 'outerwear'], ['пальт', 'outerwear'], ['пуховик', 'outerwear'], ['шуб', 'outerwear'], ['тренч', 'outerwear'], ['жилет', 'outerwear'], ['outer', 'outerwear'], ['coat', 'outerwear'], ['jacket', 'outerwear'],
  ['рубаш', 'top'], ['блуз', 'top'], ['футбол', 'top'], ['свитер', 'top'], ['кофт', 'top'], ['топ', 'top'], ['худи', 'top'], ['водолаз', 'top'], ['пиджак', 'top'], ['жакет', 'top'], ['top', 'top'], ['shirt', 'top'],
  ['брюк', 'bottom'], ['юбк', 'bottom'], ['джинс', 'bottom'], ['шорт', 'bottom'], ['штан', 'bottom'], ['шым', 'bottom'], ['bottom', 'bottom'], ['pants', 'bottom'], ['skirt', 'bottom'],
  ['обув', 'shoes'], ['туфл', 'shoes'], ['ботин', 'shoes'], ['сапог', 'shoes'], ['кроссов', 'shoes'], ['кед', 'shoes'], ['бут', 'shoes'], ['shoe', 'shoes'],
  ['дет', 'kids'], ['балдар', 'kids'], ['kid', 'kids'],
  ['национ', 'national'], ['улуттук', 'national'], ['чапан', 'national'], ['чепкен', 'national'], ['калпак', 'national'], ['элечек', 'national'], ['national', 'national'],
  ['аксесс', 'accessory'], ['сумк', 'accessory'], ['шарф', 'accessory'], ['ремен', 'accessory'], ['шапк', 'accessory'], ['access', 'accessory'], ['bag', 'accessory'],
];

/** Category key from what the seller typed; 'other' when nothing matches. */
export function guessCategory(text: string, labels: Record<string, string> = {}): string {
  const s = text.trim().toLowerCase();
  if (!s) return 'other';
  if (CATEGORIES.includes(s)) return s;
  for (const [key, label] of Object.entries(labels)) if (label.toLowerCase() === s) return key;
  const words = s.split(/[^a-zа-яёөүң]+/i);
  for (const [stem, key] of CATEGORY_WORDS) if (words.some((w) => w.startsWith(stem))) return key;
  return 'other';
}

/** "S:2, M:3, L" / "42 44 46" / "M(2)" -> sizes with quantities. */
export function parseSizes(text: string, oneSize = 'ONE'): { size: string; quantity: number }[] | null {
  const out = new Map<string, number>();
  // "Один размер" has a space inside; make it one word before splitting on spaces.
  const norm = text.replace(/один\s+размер|one\s+size|бир\s+өлчөм/gi, '\u0001');
  // Split on commas etc., and on spaces that do not sit inside "M : 2", "XL x2", "M 2 шт", "M (2)".
  const tokens = norm.split(/[,;\n/|]+|(?<![:=×(])\s+(?![:=(x×]|шт|pcs|\d+\s*(?:\)|шт|pcs))/i).map((x) => x.trim()).filter(Boolean);
  for (const tok of tokens) {
    // "M:2", "M=2", "Mx2", "M(2)", "M:2 шт". A dash is NOT a quantity: "46-48" is a size range.
    const m = /^(.+?)\s*(?:[:=x×]\s*|\(|\s)(\d{1,4})\s*\)?\s*(шт\.?|pcs)?$/i.exec(tok);
    const size = (m ? m[1] : tok).trim().toUpperCase().replace('\u0001', oneSize);
    const qty = m ? Number(m[2]) : 1;
    if (!size || size.length > 12) return null;
    out.set(size, Math.min(9999, (out.get(size) ?? 0) + qty));
  }
  return [...out].map(([size, quantity]) => ({ size, quantity }));
}

/** Read a number like "4 500", "4500 сом", "4,500". Null when it is not a whole number. */
export function parseMoney(text: string): number | null {
  const s = text.replace(/[\s ]|сом|som|kgs|с\.?$/gi, '').replace(/[.,](?=\d{3}$)/, '');
  if (!/^\d{1,8}$/.test(s)) return null;
  return Number(s);
}

/** Split text into rows and cells. Handles tabs (copied from Excel/Sheets), ";" (Russian Excel CSV) and ",", with quotes. */
export function splitTable(text: string): string[][] {
  const clean = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const first = clean.split('\n', 1)[0];
  const sep = first.includes('\t') ? '\t' : (first.split(';').length >= first.split(',').length ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { row.push(cell.trim()); cell = ''; }
    else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  row.push(cell.trim());
  rows.push(row);
  return rows.filter((r) => r.some((x) => x !== ''));
}

/** File bytes -> text. Excel in Russian often saves CSV in Windows-1251, so try that when UTF-8 fails. */
export function decodeFile(buf: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); }
  catch { return new TextDecoder('windows-1251').decode(buf); }
}

/** Table text -> product rows with errors marked. Same-name rows are joined. */
export function parseTable(text: string, opts: { categoryLabels?: Record<string, string>; oneSize?: string } = {}): BulkRow[] {
  const table = splitTable(text);
  if (!table.length) return [];
  const head = table[0].map((h) => HEADERS[h.toLowerCase().replace(/\s+/g, ' ').replace(/[*:]$/, '').trim()]);
  const hasHeader = head.filter(Boolean).length >= 2;
  const cols = hasHeader ? head : DEFAULT_ORDER;
  const body = hasHeader ? table.slice(1) : table;
  const byTitle = new Map<string, BulkRow>();
  const rows: BulkRow[] = [];

  body.forEach((cells, i) => {
    const get = (k: string) => { const j = cols.indexOf(k as never); return j >= 0 ? (cells[j] ?? '').trim() : ''; };
    const line = i + (hasHeader ? 2 : 1);
    const errors: string[] = [];
    const title = get('title').slice(0, 80);
    if (title.length < 2) errors.push('bk.err.title');
    const price = parseMoney(get('price'));
    if (price === null) errors.push('bk.err.price');
    const oldText = get('old_price');
    const old = oldText ? parseMoney(oldText) : null;
    if (oldText && old === null) errors.push('bk.err.old');
    const sizes = parseSizes(get('sizes'), opts.oneSize);
    if (!sizes || sizes.length === 0) errors.push('bk.err.sizes');
    const row: BulkRow = {
      line, title, price: price ?? 0, old_price: old,
      // No category given: guess it from the name ("Платье …" -> dresses).
      category: get('category') ? guessCategory(get('category'), opts.categoryLabels) : guessCategory(title),
      collection: get('collection').slice(0, 30), color: get('color').slice(0, 30),
      description: get('description').slice(0, 1000), sizes: sizes ?? [], errors,
    };
    // A second row with the same name adds its sizes to the first one (e.g. one row per colour or per size).
    const key = title.toLowerCase();
    const prev = byTitle.get(key);
    if (prev && !errors.length && !prev.errors.length) {
      for (const s of row.sizes) {
        const same = prev.sizes.find((x) => x.size === s.size);
        if (same) same.quantity = Math.min(9999, same.quantity + s.quantity); else prev.sizes.push(s);
      }
      if (row.color && !prev.color.split(', ').includes(row.color)) prev.color = prev.color ? `${prev.color}, ${row.color}` : row.color;
      return;
    }
    if (!errors.length) byTitle.set(key, row);
    rows.push(row);
  });
  for (const r of rows) if (r.sizes.length > 30) r.errors.push('bk.err.many');
  return rows;
}

/** A ready-made template the seller can download and open in Excel. */
export function templateCsv(): string {
  return '﻿' + [
    'Название;Категория;Цена;Размеры;Цвет;Коллекция;Описание;Старая цена',
    'Платье миди льняное;Платья;4500;S:2, M:3, L:1;бежевый;Лето;Лён, длина миди;',
    'Джинсы прямые;Брюки и юбки;3200;28 29 30 31;синий;;;3900',
    'Калпак;Национальная;1500;Один размер:10;белый;;Ручная работа;',
  ].join('\r\n');
}
