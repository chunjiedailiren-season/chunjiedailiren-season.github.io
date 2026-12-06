/* 风格库（预设页）：分组轨 + 分组色带 / 风格瓦片 + 批量操作；composer 风格选择器。 */

import { refs, el, clear, stop } from './dom.js';
import {
  store, save, isLocked, getPresetGroup, getPreset,
  ensureNewPresetSelection, ensureProjectPresetSelection, pinnedPresetIds, allowedPresetTypes
} from './state.js';
import { presetTypeOf, presetTypeLabel, PRESET_TYPE_DEFS } from './preset-types.js';
import {
  effectiveTaxonomy, taxonomyBadges, matchesTaxonomy,
  buildRoleFilter, buildSeriesFilter
} from './taxonomy.js';
import {
  presetUsage, presetCoveredProjects, bulkPinPresets, bulkDeletePresets,
  openBulkGroupDialog
} from './library-actions.js';
import { openPresetEditor, openPresetGroupDialog } from './dialogs.js';
import { runtime } from './runtime.js';

const ui = {
  search: '',
  filter: 'all', // all | ungrouped | group:<分组名>
  roleFilter: 'all',
  seriesFilter: 'all',
  sort: 'default',
  multi: false,
  selected: new Set(),
  picker: {
    open: false,
    kind: 'new',
    projectId: null,
    anchor: null,
    search: ''
  }
};

function presets() {
  return store.state ? store.state.presets || [] : [];
}

function groups() {
  return store.state ? store.state.presetGroups || [] : [];
}

function groupColor(preset) {
  if (!preset || !preset.group) return '#b0b7be';
  const group = getPresetGroup(preset.group);
  return group ? group.color : '#b0b7be';
}

function groupOrderMap() {
  const map = new Map();
  groups().forEach((group, index) => map.set(group.name, index));
  return map;
}

function sortPresets(list) {
  const order = groupOrderMap();
  const usage = new Map(list.map(preset => [preset.id, presetUsage(preset.id)]));
  const sorted = list.slice();
  sorted.sort((a, b) => {
    if (ui.sort === 'name') return String(a.name).localeCompare(String(b.name), 'zh-CN');
    if (ui.sort === 'recent') return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    if (ui.sort === 'usage') return (usage.get(b.id) || 0) - (usage.get(a.id) || 0);
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    const ga = order.has(a.group) ? order.get(a.group) : (a.group ? 999 : 998);
    const gb = order.has(b.group) ? order.get(b.group) : (b.group ? 999 : 998);
    if (ga !== gb) return ga - gb;
    return String(a.name).localeCompare(String(b.name), 'zh-CN');
  });
  return sorted;
}

function matchesSearch(preset) {
  const keyword = ui.search.trim().toLowerCase();
  if (!keyword) return true;
  return (preset.name + ' ' + (preset.content || '') + ' ' + (preset.group || ''))
    .toLowerCase().includes(keyword);
}

function matchesFilter(preset) {
  if (ui.filter === 'ungrouped') return !preset.group;
  if (ui.filter.startsWith('group:')) return preset.group === ui.filter.slice(6);
  return true;
}

function matchesTaxonomyFilter(preset) {
  return matchesTaxonomy(preset, 'preset', { role: ui.roleFilter, series: ui.seriesFilter });
}

function bucketsFor(list) {
  const order = groupOrderMap();
  const result = [];
  const byGroup = new Map();
  list.forEach(preset => {
    const name = preset.group || '';
    if (!byGroup.has(name)) byGroup.set(name, []);
    byGroup.get(name).push(preset);
  });
  groups().forEach(group => {
    const items = byGroup.get(group.name);
    if (items && items.length) result.push({ name: group.name, color: group.color, items });
    else if (ui.filter === 'group:' + group.name) result.push({ name: group.name, color: group.color, items: [] });
  });
  const ungrouped = byGroup.get('');
  if (ungrouped && ungrouped.length) result.push({ name: '未分组', color: '#b0b7be', items: ungrouped });
  else if (ui.filter === 'ungrouped') result.push({ name: '未分组', color: '#b0b7be', items: [] });
  // 未在分组表里的历史分组
  const known = new Set(groups().map(group => group.name).concat(['']));
  byGroup.forEach((items, name) => {
    if (known.has(name)) return;
    result.push({ name, color: '#b0b7be', items });
  });
  result.forEach(bucket => { bucket.items = sortPresets(bucket.items); });
  return result;
}

/* ── 左轨 ── */

function railItem(label, count, filterValue, color) {
  const item = el('div', 'rail-item' + (ui.filter === filterValue ? ' active' : ''));
  if (color) {
    const line = el('span', 'rail-dot-line');
    line.style.background = color;
    item.appendChild(line);
  }
  item.appendChild(el('span', 'rail-name', label));
  item.appendChild(el('span', 'rail-badge', String(count)));
  item.onclick = () => {
    ui.filter = filterValue;
    renderPresetList();
    renderPresetView();
  };
  return item;
}

export function renderPresetList() {
  const all = presets();
  const rail = refs.presetGroupList;
  clear(rail);
  if (document.activeElement !== refs.presetSearch) {
    refs.presetSearch.value = ui.search;
  }
  rail.appendChild(el('div', 'rail-section', '分组'));
  rail.appendChild(railItem('全部预设', all.length, 'all'));
  rail.appendChild(railItem('未分组', all.filter(preset => !preset.group).length, 'ungrouped'));
  groups().forEach(group => {
    rail.appendChild(railItem(group.name, all.filter(preset => preset.group === group.name).length,
      'group:' + group.name, group.color));
  });
  rail.appendChild(el('div', 'rail-section', '全局说明'));
  rail.appendChild(el('div', 'rail-note',
    '预设改动只影响之后运行，历史项目保留当时快照。固定项 = 每次新建运行自动带上。'));
  if (refs.presetCountHint) {
    refs.presetCountHint.textContent = all.length + ' 预设 · 固定 ' + all.filter(preset => preset.pinned).length
      + ' · 覆盖 ' + presetCoveredProjects() + ' 项目';
  }
}

/* ── 风格瓦片 ── */

function toggleTileSelection(preset) {
  if (ui.selected.has(preset.id)) ui.selected.delete(preset.id);
  else ui.selected.add(preset.id);
  renderPresetView();
}

function pinPreset(preset) {
  if (isLocked()) return;
  preset.pinned = !preset.pinned;
  preset.updatedAt = Date.now();
  save();
  runtime.renderAll();
  runtime.setStatus(preset.pinned ? '已固定「' + preset.name + '」：之后新建运行默认带上' : '已取消固定「' + preset.name + '」');
}

function deletePreset(preset) {
  if (!preset || isLocked()) return;
  if (!confirm('删除预设「' + preset.name + '」？历史项目里的快照不受影响。')) return;
  store.state.presets = store.state.presets.filter(item => item.id !== preset.id);
  store.newPresetSel.delete(preset.id);
  store.projectPresetSel.forEach(selection => selection.delete(preset.id));
  ui.selected.delete(preset.id);
  if (store.selectedPresetId === preset.id) store.selectedPresetId = null;
  save();
  runtime.renderAll();
}

function groupPreset(preset) {
  if (isLocked()) return;
  openPresetGroupDialog(preset);
}

function styleTile(preset) {
  const usage = presetUsage(preset.id);
  const tile = el('div', 'style-tile' + (ui.selected.has(preset.id) ? ' selected' : ''));
  tile.dataset.presetId = preset.id;
  tile.style.setProperty('--tile-color', groupColor(preset));

  const head = el('div', 'tile-head');
  const check = el('input', 'tile-check');
  check.type = 'checkbox';
  check.checked = ui.selected.has(preset.id);
  check.onclick = event => {
    event.stopPropagation();
    toggleTileSelection(preset);
  };
  head.appendChild(check);
  head.appendChild(el('span', 'tile-name', preset.name));
  if (preset.pinned) head.appendChild(el('span', 'tile-pin', '★'));
  tile.appendChild(head);
  const taxonomyRow = el('div', 'tile-taxonomy');
  taxonomyBadges(taxonomyRow, preset, 'preset');
  taxonomyRow.appendChild(el('span', 'template-scope-tag', presetTypeLabel(preset)));
  tile.appendChild(taxonomyRow);

  tile.appendChild(el('div', 'tile-content', preset.content || '（空内容）'));

  const foot = el('div', 'tile-foot');
  foot.appendChild(el('span', 'tile-usage', usage + ' 个项目使用'));
  const actions = el('span', 'tile-actions');
  const edit = el('button', 'small', '编辑');
  edit.type = 'button';
  edit.disabled = isLocked();
  edit.onclick = event => { stop(event); openPresetEditor(preset); };
  const pin = el('button', 'small', preset.pinned ? '取消固定' : '固定');
  pin.type = 'button';
  pin.disabled = isLocked();
  pin.onclick = event => { stop(event); pinPreset(preset); };
  const group = el('button', 'small', '分组');
  group.type = 'button';
  group.disabled = isLocked();
  group.onclick = event => { stop(event); groupPreset(preset); };
  actions.appendChild(edit);
  actions.appendChild(pin);
  actions.appendChild(group);
  foot.appendChild(actions);
  tile.appendChild(foot);

  tile.onclick = () => {
    if (ui.multi) toggleTileSelection(preset);
    else openPresetEditor(preset);
  };
  tile.oncontextmenu = event => openPresetMenu(event, preset);
  return tile;
}

/* ── 批量操作条 ── */

function renderSelectionBar() {
  const bar = refs.presetSelectionBar;
  const selectedCount = ui.selected.size;
  bar.classList.toggle('hidden', !ui.multi);
  refs.presetSelectionCount.textContent = '已选 ' + selectedCount + ' 项';
  const locked = isLocked();
  refs.presetBulkPin.disabled = locked || !selectedCount;
  refs.presetBulkUnpin.disabled = locked || !selectedCount;
  refs.presetBulkGroup.disabled = locked || !selectedCount;
  refs.presetBulkDelete.disabled = locked || !selectedCount;
  refs.presetBulkClear.disabled = locked || !selectedCount;
}

/* ── 主区渲染 ── */

export function renderPresetView() {
  const all = presets();
  refs.presetHeroTitle.textContent = '预设库';
  refs.presetHeroSub.textContent = '预设管风格与流程载体：只修饰「怎么说」或「按什么版式」，不改任务结构。'
    + '预设改动只影响之后运行，历史项目保留当时快照；固定项 = 每次新建运行自动带上。';

  // 清理已经不存在的选中项
  const ids = new Set(all.map(preset => preset.id));
  Array.from(ui.selected).forEach(id => { if (!ids.has(id)) ui.selected.delete(id); });
  refs.presetMultiToggle.textContent = ui.multi ? '退出多选' : '多选';
  refs.presetMultiToggle.classList.toggle('primary', ui.multi);
  refs.presetSortSelect.value = ui.sort;
  if (refs.presetRoleFilter) refs.presetRoleFilter.value = ui.roleFilter;
  if (refs.presetSeriesFilter) refs.presetSeriesFilter.value = ui.seriesFilter;
  refs.presetView.classList.toggle('multi', ui.multi);

  const stats = el('div');
  clear(stats);
  [
    ['预设', all.length],
    ['分组', groups().length],
    ['固定', all.filter(preset => preset.pinned).length],
    ['覆盖项目', presetCoveredProjects()]
  ].forEach(([label, value]) => {
    const item = el('div', 'stat-item');
    item.appendChild(el('b', null, String(value)));
    item.appendChild(el('span', null, label));
    stats.appendChild(item);
  });
  clear(refs.presetStats);
  while (stats.firstChild) refs.presetStats.appendChild(stats.firstChild);

  const visible = all.filter(preset => matchesFilter(preset) && matchesSearch(preset) && matchesTaxonomyFilter(preset));
  const bands = bucketsFor(visible);
  const bandsEl = refs.styleBands;
  clear(bandsEl);
  if (!visible.length) {
    refs.presetEmpty.classList.remove('hidden');
    refs.presetEmpty.textContent = all.length
      ? '没有匹配的预设。试试切换分组/清空搜索。'
      : '预设库还是空的：点「+ 新增预设」添加风格、时代、镜头或流程载体。';
  } else {
    refs.presetEmpty.classList.add('hidden');
    bands.forEach(bucket => {
      const band = el('div', 'style-band');
      const head = el('div', 'style-band-head');
      const line = el('span', 'band-line');
      line.style.background = bucket.color;
      head.appendChild(line);
      head.appendChild(el('span', 'band-name', bucket.name));
      head.appendChild(el('span', 'band-count', bucket.items.length + ' 个'));
      const pinned = bucket.items.filter(preset => preset.pinned).length;
      if (pinned) head.appendChild(el('span', 'band-pinned', '固定 ' + pinned));
      head.appendChild(el('span', 'band-spacer'));
      if (bucket.name !== '未分组') {
        const group = getPresetGroup(bucket.name);
        if (group) head.appendChild(el('span', 'insp-node-sub', group.color));
      }
      band.appendChild(head);
      const tiles = el('div', 'style-tiles');
      bucket.items.forEach(preset => tiles.appendChild(styleTile(preset)));
      band.appendChild(tiles);
      bandsEl.appendChild(band);
    });
  }
  renderSelectionBar();
}

/* ── composer 预设 chip ── */

function toggleSelection(kind, projectId, presetId) {
  if (isLocked()) return;
  const selection = kind === 'project'
    ? ensureProjectPresetSelection(projectId)
    : ensureNewPresetSelection();
  if (selection.has(presetId)) selection.delete(presetId);
  else selection.add(presetId);
  if (ui.picker.open) renderStylePicker();
  runtime.renderAll();
}

function selectionFor(kind, projectId) {
  return kind === 'project'
    ? ensureProjectPresetSelection(projectId)
    : ensureNewPresetSelection();
}

export function renderPresetChips(container, kind, projectId) {
  if (!container) return;
  clear(container);
  if (!store.state) { container.classList.add('hidden'); return; }
  const allowed = allowedPresetTypes(kind, projectId);
  const selected = new Set(selectionFor(kind, projectId));
  const list = sortPresets(presets().filter(preset =>
    selected.has(preset.id) && allowed.includes(presetTypeOf(preset))
  ));
  if (!list.length) {
    container.classList.add('hidden');
    return;
  }
  container.classList.remove('hidden');
  list.forEach(preset => {
    const chip = el('button', 'chip selected');
    chip.type = 'button';
    const dot = el('span', 'dot');
    dot.style.background = groupColor(preset);
    chip.appendChild(dot);
    chip.appendChild(el('span', 'chip-name', preset.name));
    chip.appendChild(el('span', 'chip-remove', '×'));
    chip.title = (preset.content || '')
      + '\n类型：' + presetTypeLabel(preset)
      + (preset.group ? '\n分组：' + preset.group : '')
      + '\n点击移除；更多预设点左侧「预设」按钮';
    chip.onclick = () => toggleSelection(kind, projectId, preset.id);
    chip.oncontextmenu = event => openPresetMenu(event, preset);
    container.appendChild(chip);
  });
}

/* ── 右键菜单 ── */

let menuTarget = null;

function placeMenu(menu, x, y) {
  menu.classList.remove('hidden');
  menu.style.visibility = 'hidden';
  menu.style.left = '0px';
  menu.style.top = '0px';
  const rect = menu.getBoundingClientRect();
  let left = x;
  let top = y;
  if (left + rect.width > window.innerWidth - 8) left = window.innerWidth - rect.width - 8;
  if (top + rect.height > window.innerHeight - 8) top = window.innerHeight - rect.height - 8;
  menu.style.left = Math.max(8, left) + 'px';
  menu.style.top = Math.max(8, top) + 'px';
  menu.style.visibility = '';
}

function closeMenu() {
  refs.presetContextMenu.classList.add('hidden');
  menuTarget = null;
}

export function openPresetMenu(event, preset) {
  event.preventDefault();
  event.stopPropagation();
  menuTarget = preset;
  const locked = isLocked();
  const pinBtn = refs.presetContextMenu.querySelector('[data-act="pin"]');
  pinBtn.textContent = preset && preset.pinned ? '取消固定' : '固定（默认开启）';
  Array.from(refs.presetContextMenu.querySelectorAll('button')).forEach(button => {
    button.disabled = locked;
  });
  placeMenu(refs.presetContextMenu, event.clientX, event.clientY);
}

/* ── 风格快速选择器 ── */

export function openStylePicker(kind, projectId, anchor) {
  if (isLocked()) return;
  ui.picker.open = true;
  ui.picker.kind = kind === 'project' ? 'project' : 'new';
  ui.picker.projectId = projectId || null;
  ui.picker.anchor = anchor || null;
  ui.picker.search = '';
  renderStylePicker();
}

export function closeStylePicker() {
  if (!ui.picker.open) return;
  ui.picker.open = false;
  refs.stylePickerPopover.classList.add('hidden');
  ui.picker.anchor = null;
}

function pickerSelection() {
  if (ui.picker.kind === 'project' && ui.picker.projectId) {
    return ensureProjectPresetSelection(ui.picker.projectId);
  }
  return ensureNewPresetSelection();
}

function positionStylePicker() {
  const pop = refs.stylePickerPopover;
  const anchor = ui.picker.anchor;
  if (!anchor || !anchor.isConnected) return;
  const rect = anchor.getBoundingClientRect();
  pop.style.left = '0px';
  pop.style.top = '0px';
  const popRect = pop.getBoundingClientRect();
  const gap = 8;
  let left = rect.left;
  if (left + popRect.width > window.innerWidth - 10) left = window.innerWidth - popRect.width - 10;
  let top = rect.bottom + gap;
  if (top + popRect.height > window.innerHeight - 10) {
    top = rect.top - popRect.height - gap;
  }
  if (top < 10) top = 10;
  pop.style.left = Math.max(10, left) + 'px';
  pop.style.top = Math.max(10, top) + 'px';
}

function renderStylePicker() {
  const pop = refs.stylePickerPopover;
  if (!ui.picker.open) {
    pop.classList.add('hidden');
    return;
  }
  pop.classList.remove('hidden');
  refs.stylePickerTitle.textContent = ui.picker.kind === 'project' ? '调整这一轮的预设' : '为这次运行选择预设';
  if (document.activeElement !== refs.stylePickerSearch) {
    refs.stylePickerSearch.value = ui.picker.search;
  }
  const body = refs.stylePickerBody;
  clear(body);
  const allowed = allowedPresetTypes(ui.picker.kind, ui.picker.projectId);
  const allowedLabels = PRESET_TYPE_DEFS
    .filter(def => allowed.includes(def.key))
    .map(def => def.label);
  if (refs.stylePickerHint) {
    refs.stylePickerHint.textContent = allowed.length
      ? '本任务只用：' + allowedLabels.join(' / ')
      : '本任务没有启用预设类型；可在「编辑任务」里勾选。';
  }
  const selected = pickerSelection();
  const keyword = ui.picker.search.trim().toLowerCase();
  const rows = presets().filter(preset => {
    if (!allowed.includes(presetTypeOf(preset))) return false;
    if (!keyword) return true;
    return (preset.name + ' ' + (preset.content || '') + ' ' + (preset.group || ''))
      .toLowerCase().includes(keyword);
  });
  const buckets = bucketsFor(rows);
  if (!buckets.length) {
    body.appendChild(el('div', 'sp-empty',
      !allowed.length
        ? '本任务没有启用预设类型。'
        : (presets().length ? '没有匹配的预设。' : '预设库为空，先到「预设」页新增。')));
  }
  buckets.forEach(bucket => {
    const group = el('div', 'sp-group');
    const head = el('div', 'sp-group-head');
    const line = el('span', 'rail-dot-line');
    line.style.background = bucket.color;
    head.appendChild(line);
    head.appendChild(document.createTextNode(bucket.name + ' · ' + bucket.items.length));
    group.appendChild(head);
    bucket.items.forEach(preset => {
      const checked = selected.has(preset.id);
      const row = el('div', 'sp-row' + (checked ? ' checked' : ''));
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.checked = checked;
      checkbox.disabled = isLocked();
      const dot = el('span', 'sp-dot');
      dot.style.background = groupColor(preset);
      const main = el('div', 'sp-main');
      const name = el('span', 'sp-name', preset.name);
      if (preset.pinned) name.appendChild(el('span', 'sp-pin', '★'));
      main.appendChild(name);
      main.appendChild(el('div', 'sp-content', preset.content || '（空内容）'));
      row.appendChild(checkbox);
      row.appendChild(dot);
      row.appendChild(main);
      row.onclick = event => {
        if (event.target === checkbox) return;
        togglePickerPreset(preset);
      };
      checkbox.onchange = () => togglePickerPreset(preset);
      group.appendChild(row);
    });
    body.appendChild(group);
  });
  requestAnimationFrame(positionStylePicker);
}

function togglePickerPreset(preset) {
  if (isLocked()) return;
  const selected = pickerSelection();
  if (selected.has(preset.id)) selected.delete(preset.id);
  else selected.add(preset.id);
  renderStylePicker();
}

/** 一次性绑定（main 启动时调用）。 */
let bound = false;

export function initPresetsView() {
  if (bound) return;
  bound = true;

  refs.addPresetBtn.onclick = () => {
    if (isLocked()) return;
    openPresetEditor(null);
  };
  refs.presetNewBtn.onclick = () => {
    if (isLocked()) return;
    openPresetEditor(null);
  };
  refs.addPresetGroupBtn.onclick = () => {
    if (isLocked()) return;
    openPresetGroupDialog(null);
  };
  refs.presetSearch.addEventListener('input', () => {
    ui.search = refs.presetSearch.value;
    renderPresetView();
  });
  refs.presetSortSelect.addEventListener('change', () => {
    ui.sort = refs.presetSortSelect.value;
    renderPresetView();
  });
  if (refs.presetRoleFilter) {
    buildRoleFilter(refs.presetRoleFilter, ui.roleFilter);
    refs.presetRoleFilter.addEventListener('change', () => {
      ui.roleFilter = refs.presetRoleFilter.value;
      renderPresetView();
    });
  }
  if (refs.presetSeriesFilter) {
    buildSeriesFilter(refs.presetSeriesFilter, ui.seriesFilter);
    refs.presetSeriesFilter.addEventListener('change', () => {
      ui.seriesFilter = refs.presetSeriesFilter.value;
      renderPresetView();
    });
  }
  refs.presetMultiToggle.onclick = () => {
    ui.multi = !ui.multi;
    ui.selected.clear();
    renderPresetView();
  };
  refs.presetBulkPin.onclick = () => {
    if (!ui.selected.size) return;
    bulkPinPresets(Array.from(ui.selected), true);
    ui.selected.clear();
    renderPresetView();
  };
  refs.presetBulkUnpin.onclick = () => {
    if (!ui.selected.size) return;
    bulkPinPresets(Array.from(ui.selected), false);
    ui.selected.clear();
    renderPresetView();
  };
  refs.presetBulkGroup.onclick = () => {
    if (!ui.selected.size) return;
    openBulkGroupDialog(Array.from(ui.selected));
  };
  refs.presetBulkDelete.onclick = () => {
    if (!ui.selected.size) return;
    const removed = bulkDeletePresets(Array.from(ui.selected));
    ui.selected.clear();
    if (removed) renderPresetView();
  };
  refs.presetBulkClear.onclick = () => {
    ui.selected.clear();
    renderPresetView();
  };

  /* 右键菜单 */
  refs.presetContextMenu.querySelector('[data-act="edit"]').onclick = event => {
    stop(event);
    const preset = menuTarget;
    closeMenu();
    if (preset) openPresetEditor(preset);
  };
  refs.presetContextMenu.querySelector('[data-act="pin"]').onclick = event => {
    stop(event);
    const preset = menuTarget;
    closeMenu();
    if (preset) pinPreset(preset);
  };
  refs.presetContextMenu.querySelector('[data-act="group"]').onclick = event => {
    stop(event);
    const preset = menuTarget;
    closeMenu();
    if (preset) groupPreset(preset);
  };
  refs.presetContextMenu.querySelector('[data-act="delete"]').onclick = event => {
    stop(event);
    const preset = menuTarget;
    closeMenu();
    if (preset) deletePreset(preset);
  };
  document.addEventListener('pointerdown', event => {
    if (!refs.presetContextMenu.classList.contains('hidden') && !refs.presetContextMenu.contains(event.target)) {
      closeMenu();
    }
    if (ui.picker.open) {
      const pop = refs.stylePickerPopover;
      const anchor = ui.picker.anchor;
      if (!pop.contains(event.target) && !(anchor && anchor.contains(event.target))) {
        closeStylePicker();
      }
    }
  });

  /* 风格选择器 */
  refs.stylePickerSearch.addEventListener('input', () => {
    ui.picker.search = refs.stylePickerSearch.value;
    renderStylePicker();
  });
  refs.stylePickerClearBtn.onclick = () => {
    pickerSelection().clear();
    renderStylePicker();
  };
  refs.stylePickerPinBtn.onclick = () => {
    const selected = pickerSelection();
    const allowed = allowedPresetTypes(ui.picker.kind, ui.picker.projectId);
    pinnedPresetIds().forEach(id => {
      const preset = getPreset(id);
      if (preset && allowed.includes(presetTypeOf(preset))) selected.add(id);
    });
    renderStylePicker();
  };
  refs.stylePickerDoneBtn.onclick = () => {
    closeStylePicker();
    runtime.renderAll();
  };
  refs.stylePickerCloseBtn.onclick = () => closeStylePicker();
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    closeMenu();
    closeStylePicker();
  });
  window.addEventListener('resize', () => {
    closeMenu();
    closeStylePicker();
  });
}
