import {EXTRA_SEARCH_ILLUSTRATIONS} from './search-shape-illustrations.js';

// These sticker silhouettes are exclusive to the search game. The outer fill
// is the selectable color, while the linework stays the same across variants.
const snowflake = 'M32 8v48M11 20l42 24M11 44l42-24M24 13l8 7 8-7m-16 38 8-7 8 7M11 29l11-3-3-10m34 19-11 3 3 10m-26 0 3-10-11-3m34-19-3 10 11 3';
const groups = [
  {
    'search-strawberry': ['توت‌فرنگی', '<path d="M32 17C13 6 5 18 11 34c4 11 15 23 21 24 6-1 17-13 21-24C59 18 51 6 32 17Z"/><path d="m20 16 6-3 5-7 5 7 8 3-8 5-5-3-6 3Z" fill="#b9e8a4"/><path d="m20 29 1 2m12-5v2m11 1-1 2M26 40l1 2m10-2-1 2m-4 6v2" fill="none"/>'],
    'search-banana': ['موز', '<path d="M11 16c7 21 22 28 40 14l4-7 5 2-1 9C42 58 16 56 7 30L5 18Z"/><path d="M10 24c8 21 27 26 44 8M7 17l-2-6 5-2 2 7" fill="none"/>'],
    'search-pineapple': ['آناناس', '<path d="M22 22 16 9l12 6 4-11 5 11 12-6-7 13" fill="#b9e8a4"/><rect x="14" y="20" width="36" height="38" rx="17"/><path d="m18 30 25 21M16 40l16 16M28 22l20 17M46 30 21 51M48 40 32 56M36 22 16 39" fill="none" stroke-opacity=".48"/>'],
    'search-watermelon': ['برش هندوانه', '<path d="M6 22q3 35 26 35t26-35Z" fill="#b9e8a4"/><path d="M6 22h52q-4 27-26 27T6 22Z"/><path d="m18 29 2 3m12-4v4m14-3-2 3m-12 8v3" fill="none"/>'],
    'search-ice-cream': ['بستنی قیفی', '<path d="m17 30 12 27q3 6 6 0l12-27" fill="#f3c88a"/><path d="m21 38 17 10m-13-2 9 6m8-15-13 10" fill="none" stroke-opacity=".58"/><path d="M15 31q-6-4-1-10c0-9 7-14 18-14s18 5 18 14q5 6-1 10-5 5-11 0-5 5-11 0-6 5-12 0Z"/>'],
    'search-pizza': ['تکه پیتزا', '<path d="M8 20Q31 3 55 18L34 57Z"/><path d="M8 20Q30 3 55 18l-4 7Q31 12 12 27Z" fill="#f3c88a"/><g fill="#fff1d2"><circle cx="23" cy="27" r="3.5"/><circle cx="40" cy="30" r="3.5"/><circle cx="33" cy="42" r="3.5"/></g>'],
  },
  {
    'search-tulip': ['لاله', '<path d="M32 27v31m0-7Q13 53 13 39q13 1 19 12m0 1q8-11 18-12 0 15-18 17" fill="#b9e8a4"/><path d="M15 9l10 8 7-11 8 11 9-8c4 16-3 25-17 25S11 25 15 9Z"/><path d="M25 17q-1 8 7 17 8-9 8-17" fill="none" stroke-opacity=".5"/>'],
    'search-maple': ['برگ افرا', '<path d="m32 5 6 13 8-5-1 13 12-3-4 9 6 4-16 9 2 5-13-3-13 3 2-5-16-9 6-4-4-9 12 3-1-13 8 5Z"/><path d="M32 57V22m0 21 12-9m-12 9-12-9" fill="none" stroke-opacity=".66"/>'],
    'search-mushroom': ['قارچ', '<path d="M25 32h14l4 19c1 10-23 10-22 0Z" fill="#fff1d2"/><path d="M7 32C7 17 17 8 32 8s25 9 25 24c0 6-50 6-50 0Z"/><path d="M18 22h.1m14-5h.1m13 7h.1" stroke="#fff1d2" stroke-width="5"/>'],
    'search-cactus': ['کاکتوس', '<path d="M26 52V36H17a8 8 0 0 1-8-8V17a5 5 0 0 1 10 0v9h7V12a7 7 0 0 1 14 0v22h6V22a5 5 0 0 1 10 0v14a8 8 0 0 1-8 8h-8v8Z"/><path d="M22 51h22l-3 9H25Z" fill="#f3c88a"/><path d="M33 14v31M14 19v8m37-3v11" fill="none" stroke="#fff1d2" stroke-opacity=".65"/>'],
    'search-pinecone': ['میوهٔ کاج', '<path d="M30 14V6h6l-1 8" fill="#f3c88a"/><path d="M32 11c7 0 12 8 16 15 11 21 1 32-16 32S5 47 16 26c4-7 9-15 16-15Z"/><path d="m25 21 7 5 7-5m-20 8 7 5 6-5 6 5 7-5M17 39l7 6 8-6 8 6 7-6M23 51l9 5 9-5" fill="none" stroke="#fff1d2" stroke-opacity=".8"/>'],
    'search-snowflake': ['بلور برف', `<path d="${snowflake}" stroke-width="7" fill="none"/><path d="${snowflake}" stroke="currentColor" stroke-width="4.5" fill="none"/>`],
  },
  {
    'search-snail': ['حلزون', '<path d="M10 45c12 3 20-5 31-4l4-13q2-6 7-4l3 5v8q6 4 5 11-2 7-12 7H11q-9-1-7-6Z" fill="#b9e8a4"/><circle cx="27" cy="33" r="17"/><path d="M31 38c10-3 5-16-5-13-7 2-7 12 0 13M47 25l-2-9m8 10 3-9m-2 17h.1" fill="none"/>'],
    'search-turtle': ['لاک‌پشت', '<path d="m16 44-5 8 8 2 8-7m8 3 7 5 6-3-3-9M9 35l-5 6 9 1m33-13 5-5q10-2 10 7 0 7-10 7l-6-3" fill="#b9e8a4"/><path d="M9 40q1-21 22-21 16 1 20 21-8 10-33 7Z"/><path d="m19 39 5-11h13l6 12m-19-12-1-6m14 6 2-6m17 8h.1" fill="none"/>'],
    'search-octopus': ['اختاپوس', '<path d="M15 36q-4-11 2-20 6-8 15-8 15 0 18 14 2 7-1 14 2 8 8 6 7 2-1 9-6 4-13-3 2 11-5 11-5 0-6-9-1 9-6 9-7 0-5-11-7 7-13 3-8-7-1-9 6 2 8-6Z"/><path d="M24 28h.1m16 0h.1" stroke-width="3"/><path d="M29 34q3 3 6 0" fill="none"/>'],
    'search-crab': ['خرچنگ', '<path d="m15 34-7-6q-8-5-2-15l6 6 4-7q8 6 3 15l4 4m26 3 7-6q8-5 2-15l-6 6-4-7q-8 6-3 15l-4 4M19 43l-9 7m13-3-6 8m28-12 9 7m-13-3 6 8"/><ellipse cx="32" cy="38" rx="17" ry="12"/><path d="M24 28v-5m16 5v-5m-11 16q3 3 6 0" fill="none"/><circle cx="24" cy="22" r="3" fill="#fff1d2"/><circle cx="40" cy="22" r="3" fill="#fff1d2"/>'],
    'search-elephant': ['فیل', '<path d="M11 43Q3 35 9 24t20-7q8-9 19-2 8 5 6 14l-2 15q0 7 5 3l3 5q-5 9-13 3-4-3-4-12l-3-2-2 13h-8l-1-10h-8l-1 10h-8Z"/><path d="M36 18q-12-5-14 7-2 9 8 12 8 1 9-9" fill="#fff1d2" fill-opacity=".4"/><path d="M47 25h.1M9 34l-5 6" fill="none" stroke-width="2.5"/>'],
    'search-giraffe': ['زرافه', '<path d="M9 37q7-7 24-5l4-18-1-8 4-1 3 7 4-1 1-6 4 1 1 8 8 5-2 7H47l-4 15-1 16h-7l-1-13H22l-1 13h-7l-2-15-4 3-4-2Z"/><path d="M19 36l4 4m7-3 4 4m7-18 4 2m-7 5 4 2m10-14h.1" fill="none" stroke-width="2.8"/>'],
  },
  {
    'search-teapot': ['قوری', '<path d="M45 25q17-12 15 6-1 9-14 12l-3-6q8-2 9-7 0-4-8 2M15 26 5 21l2 11 10 7" fill="none" stroke-width="4"/><path d="M14 31q2-10 18-11 16 1 18 11 5 21-18 22-23-1-18-22Z"/><path d="M19 22q2-10 13-10t13 10Zm9-12a4 4 0 0 1 8 0" fill="#fff1d2"/><path d="M20 33q-1 6 4 9" fill="none" stroke="#fff1d2" stroke-width="3"/>'],
    'search-whistle': ['سوت', '<path d="M10 25h21l7-9h13l8 9v8h-9q-1 17-18 17-19 0-22-15H5V25Z"/><circle cx="31" cy="34" r="7" fill="#fff1d2"/><path d="M43 22h10M11 30h8" fill="none"/>'],
    'search-key': ['کلید', '<path d="M23 8a13 13 0 0 1 12 18l21 21-6 6-4-4-4 4-5-5 3-3-13-12A13 13 0 1 1 23 8Z"/><circle cx="21" cy="19" r="4.5" fill="#fff1d2"/>'],
    'search-sock': ['جوراب', '<path d="M13 8h24l-2 27 16 5q13 6 5 15-6 7-26 0l-14-5q-10-4-8-13Z"/><path d="M13 8h24l-1 10H11Zm33 30 5 2q13 6 5 15-4 4-12 3 3-8 2-20ZM9 34q14 0 15 19l-8-3q-10-4-7-16Z" fill="#fff1d2" fill-opacity=".7"/>'],
    'search-toothbrush': ['مسواک', '<path d="M13 12h16v16H13Z" fill="#fff1d2"/><path d="M9 10h5v17h5v-17h5v17h6l9 8 15 9q6 3 3 10t-10 2L22 38q-5-5-13-4Z"/><path d="m40 42 11 7" fill="none" stroke="#fff1d2" stroke-width="3"/>'],
    'search-drum': ['طبل', '<path d="m21 20-8-11m30 11 8-11" fill="none" stroke-width="3"/><path d="M10 27h44v18q0 11-22 11T10 45Z"/><path d="m12 37 8 13 12-14 12 14 8-13" fill="none" stroke="#fff1d2" stroke-width="2.5"/><ellipse cx="32" cy="26" rx="22" ry="10" fill="#fff1d2"/>'],
  },
];

const allGroups = [...groups, ...EXTRA_SEARCH_ILLUSTRATIONS];
const stickers = Object.assign(Object.create(null), ...allGroups);
export const FIRST_SEARCH_SHAPE_VERSION = 10;
export const SEARCH_SHAPE_VERSION = 11;
export const SEARCH_STICKER_COLORS = ['blue','green','purple','pink','red','yellow'];
export const ORIGINAL_SEARCH_SHAPE_GROUPS = groups.map(Object.keys);
export const SEARCH_SHAPE_GROUPS = allGroups.map(Object.keys);
export const SEARCH_SHAPES = Object.keys(stickers);
export const searchShapeName = shape => stickers[shape]?.[0];

const tags = {
  4: '<path d="M27 4V0h10v9H27Z"/>',
  5: '<path d="M55 27h9v10h-9Z"/>',
  8: '<path d="M27 55h10v9H27Z"/>',
  9: '<path d="M0 27h9v10H0Z"/>',
};
const dot = '<circle cx="32" cy="34" r="4"/>';
const line = '<path d="m27 37 10-7" stroke-width="4"/>';
const marks = [null, dot, line, '<circle cx="27" cy="34" r="2.6"/><circle cx="37" cy="34" r="2.6"/>', null, null, dot, line, null, null, dot, line];
const tagFor = {4:4, 5:5, 6:4, 7:5, 8:8, 9:9, 10:8, 11:9};

export function searchShapeBody(shape, fill, detail = 0) {
  const sticker = typeof shape==='string' && stickers[shape];
  if (!sticker) return '';
  const tag = Number.isInteger(detail) ? tags[tagFor[detail]] : null;
  const mark = Number.isInteger(detail) ? marks[detail] : null;
  return `<g data-search-shape="${shape}" color="${fill}" fill="${fill}" stroke="#29394b" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(5 5) scale(.84)">${sticker[1]}</g>${tag ? `<g class="shape-attachment">${tag}</g>` : ''}</g>${mark ? `<g class="search-shape-mark"><circle cx="32" cy="34" r="10" fill="#fff9ea" stroke="#29394b" stroke-width="1.4"/><g fill="#29394b" stroke="#29394b" stroke-linecap="round">${mark}</g></g>` : ''}`;
}

