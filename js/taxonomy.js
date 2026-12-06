/* 角色 role / 分系 series：常量、默认映射、徽章与筛选工具（client 与 §13.1 同步）。 */

import { el } from './dom.js';

export const ROLES = [
  { key: 'writer', label: '编剧' },
  { key: 'art', label: '美术' },
  { key: 'director', label: '导演' },
  { key: 'other', label: '其他' }
];

export const SERIES = [
  { key: 'art', label: '艺术系' },
  { key: 'film', label: '电影系' },
  { key: 'anime', label: '动漫系' },
  { key: 'short', label: '短剧系' },
  { key: 'other', label: '其他系' }
];

export const ROLE_KEYS = ROLES.map(item => item.key);
export const SERIES_KEYS = SERIES.map(item => item.key);

const ROLE_MAP = new Map(ROLES.map(item => [item.key, item]));
const SERIES_MAP = new Map(SERIES.map(item => [item.key, item]));

export function roleMeta(value) {
  return ROLE_MAP.get(value) || ROLE_MAP.get('other');
}

export function seriesMeta(value) {
  return SERIES_MAP.get(value) || SERIES_MAP.get('other');
}

export function roleLabel(value) {
  return roleMeta(value).label;
}

export function seriesLabel(value) {
  return seriesMeta(value).label;
}

export function normalizeRole(value, fallback = 'other') {
  const key = String(value || '').trim();
  return ROLE_KEYS.includes(key) ? key : (ROLE_KEYS.includes(fallback) ? fallback : 'other');
}

export function normalizeSeries(value, fallback = 'other') {
  const key = String(value || '').trim();
  return SERIES_KEYS.includes(key) ? key : (SERIES_KEYS.includes(fallback) ? fallback : 'other');
}

/* ── 默认映射（§13.1） ── */

const TASK_TAXONOMY = {
  '五步出图推导': { role: 'art', series: 'film' },
  '影视分镜 A→B': { role: 'director', series: 'film' },
  '美术风格': { role: 'art', series: 'art' },
  '美术问答': { role: 'art', series: 'art' },
  '直调': { role: 'other', series: 'other' },
  '视觉化剧本创作': { role: 'writer', series: 'short' },
  '声音电影剧本流水线': { role: 'writer', series: 'film' },
  '流程载体模板': { role: 'director', series: 'anime' }
};

const PRESET_GROUP_TAXONOMY = {
  '问题链': { role: 'other', series: 'other' },
  '画风预设': { role: 'art', series: 'film' },
  '影视风格·传统影视': { role: 'art', series: 'film' },
  '影视风格·动画CG': { role: 'art', series: 'anime' },
  '影视风格·拟人CG': { role: 'art', series: 'anime' },
  '流程预设': { role: 'director', series: 'film' }
};

function inferTaskTaxonomy(name) {
  const text = String(name || '');
  if (TASK_TAXONOMY[text]) return TASK_TAXONOMY[text];
  if (/^漫剧来源模板\s*A/i.test(text)) return { role: 'writer', series: 'anime' };
  if (/^漫剧来源模板\s*B/i.test(text)) return { role: 'art', series: 'anime' };
  if (/^漫剧来源模板\s*C/i.test(text)) return { role: 'director', series: 'anime' };
  if (/视觉化剧本/.test(text)) return { role: 'writer', series: 'short' };
  if (/声音/.test(text)) return { role: 'writer', series: 'film' };
  if (/流程载体/.test(text)) return { role: 'director', series: 'anime' };
  return { role: 'other', series: 'other' };
}

function inferTemplateTaxonomy(template) {
  const name = String(template && template.name || '');
  const category = String(template && template.category || '');
  const text = name + ' ' + category;
  if (/^漫剧来源模板\s*A/i.test(name)) return { role: 'writer', series: 'anime' };
  if (/^漫剧来源模板\s*B/i.test(name)) return { role: 'art', series: 'anime' };
  if (/^漫剧来源模板\s*C/i.test(name)) return { role: 'director', series: 'anime' };
  if (/流程载体/.test(name)) return { role: 'director', series: 'anime' };
  if (/视觉化剧本/.test(name)) return { role: 'writer', series: 'short' };
  if (/声音/.test(text)) return { role: 'writer', series: 'film' };
  if (/分镜|审查/.test(text)) return { role: 'director', series: 'film' };
  if (/画面|镜头/.test(text)) return { role: 'art', series: 'film' };
  return { role: 'other', series: 'other' };
}

function inferPresetTaxonomy(preset) {
  const group = String(preset && preset.group || '');
  const category = String(preset && preset.category || '');
  if (PRESET_GROUP_TAXONOMY[group]) return PRESET_GROUP_TAXONOMY[group];
  if (group.startsWith('影视风格')) {
    return /动画|拟人/.test(group)
      ? { role: 'art', series: 'anime' }
      : { role: 'art', series: 'film' };
  }
  if (/画风|风格/.test(category)) return { role: 'art', series: 'film' };
  return { role: 'other', series: 'other' };
}

/** 取对象的有效 role/series（显式字段优先，缺失时按 §13.1 默认映射补）。 */
export function effectiveTaxonomy(obj, kind = 'other') {
  if (!obj) return { role: 'other', series: 'other' };
  const role = ROLE_KEYS.includes(obj.role) ? obj.role : null;
  const series = SERIES_KEYS.includes(obj.series) ? obj.series : null;
  let fallback;
  switch (kind) {
    case 'task':
      fallback = inferTaskTaxonomy(obj.name);
      break;
    case 'template':
      fallback = inferTemplateTaxonomy(obj);
      break;
    case 'preset':
      fallback = inferPresetTaxonomy(obj);
      break;
    case 'skill': {
      const source = obj.sourceTaskName ? inferTaskTaxonomy(obj.sourceTaskName) : null;
      fallback = source || { role: 'other', series: 'other' };
      break;
    }
    case 'group':
      fallback = inferTaskTaxonomy(obj.name);
      break;
    default:
      fallback = { role: 'other', series: 'other' };
  }
  return {
    role: role || fallback.role,
    series: series || fallback.series
  };
}

/** 命中 role/series 筛选（空串/undefined 表示不筛）。 */
export function matchesTaxonomy(obj, kind, filters = {}) {
  const { role, series } = effectiveTaxonomy(obj, kind);
  if (filters.role && filters.role !== 'all' && filters.role !== role) return false;
  if (filters.series && filters.series !== 'all' && filters.series !== series) return false;
  return true;
}

/* ── 徽章 / 下拉 ── */

export function taxonomyBadges(container, obj, kind = 'other', options = {}) {
  const { role, series } = effectiveTaxonomy(obj, kind);
  if (!container) return { role, series };
  if (options.showRole !== false) {
    container.appendChild(el('span', 'tax-badge role-' + role, roleLabel(role)));
  }
  container.appendChild(el('span', 'tax-badge series-' + series, seriesLabel(series)));
  return { role, series };
}

export function fillRoleSelect(select, value) {
  if (!select) return;
  select.innerHTML = '';
  ROLES.forEach(item => {
    const option = el('option', null, item.label + ' · ' + item.key);
    option.value = item.key;
    select.appendChild(option);
  });
  select.value = normalizeRole(value);
}

export function fillSeriesSelect(select, value) {
  if (!select) return;
  select.innerHTML = '';
  SERIES.forEach(item => {
    const option = el('option', null, item.label + ' · ' + item.key);
    option.value = item.key;
    select.appendChild(option);
  });
  select.value = normalizeSeries(value);
}

export function buildRoleFilter(select, value = 'all') {
  if (!select) return;
  select.innerHTML = '';
  const all = el('option', null, '全部角色');
  all.value = 'all';
  select.appendChild(all);
  ROLES.forEach(item => {
    const option = el('option', null, item.label);
    option.value = item.key;
    select.appendChild(option);
  });
  select.value = value;
}

export function buildSeriesFilter(select, value = 'all') {
  if (!select) return;
  select.innerHTML = '';
  const all = el('option', null, '全部分系');
  all.value = 'all';
  select.appendChild(all);
  SERIES.forEach(item => {
    const option = el('option', null, item.label);
    option.value = item.key;
    select.appendChild(option);
  });
  select.value = value;
}

export function taxonomyCounts(list, kind) {
  const counts = {
    total: list.length,
    sourced: list.filter(item => item && (item.sourceTaskId || item.sourceFunctionId)).length,
    role: {},
    series: {}
  };
  ROLES.forEach(item => { counts.role[item.key] = 0; });
  SERIES.forEach(item => { counts.series[item.key] = 0; });
  list.forEach(item => {
    const { role, series } = effectiveTaxonomy(item, kind);
    counts.role[role] = (counts.role[role] || 0) + 1;
    counts.series[series] = (counts.series[series] || 0) + 1;
  });
  return counts;
}
