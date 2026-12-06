/* 功能流程图：层级布局、依赖箭头、重做目标虚线、右键菜单；下方规则库面板。 */

import {
  refs, el, clear, kindMeta, kindBadge, stop
} from './dom.js';
import { store, getGraphTarget, isLocked, save } from './state.js';
import { runtime } from './runtime.js';
import {
  buildLevels, orderIndexById, expandIds, detachFunction
} from './steps.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FLOW_NODE_MIN_W = 58;
const FLOW_NODE_MAX_W = 168;
const FLOW_GAP = 8;

let contextTarget = null;
let contextKind = 'task';
let contextOwner = null;

/* ── 布局辅助 ── */

function computeNodeWidth(levelMaxCount) {
  const available = Math.max(0, (refs.functionGraph.clientWidth || 360) - 24);
  const count = Math.max(1, levelMaxCount);
  const width = Math.floor((available - (count - 1) * FLOW_GAP) / count);
  return Math.max(FLOW_NODE_MIN_W, Math.min(FLOW_NODE_MAX_W, width));
}

function drawEdges(board, functions, nodeEls) {
  const boardRect = board.getBoundingClientRect();
  if (!boardRect.width || !boardRect.height) return;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'flow-edges');
  svg.setAttribute('width', String(Math.ceil(boardRect.width)));
  svg.setAttribute('height', String(Math.ceil(boardRect.height)));
  svg.style.width = Math.ceil(boardRect.width) + 'px';
  svg.style.height = Math.ceil(boardRect.height) + 'px';

  const defs = document.createElementNS(SVG_NS, 'defs');
  const makeMarker = (id, color) => {
    const marker = document.createElementNS(SVG_NS, 'marker');
    marker.setAttribute('id', id);
    marker.setAttribute('markerWidth', '9');
    marker.setAttribute('markerHeight', '9');
    marker.setAttribute('refX', '7.5');
    marker.setAttribute('refY', '4.5');
    marker.setAttribute('orient', 'auto');
    marker.setAttribute('markerUnits', 'strokeWidth');
    const arrow = document.createElementNS(SVG_NS, 'path');
    arrow.setAttribute('d', 'M0,0 L9,4.5 L0,9 z');
    arrow.setAttribute('fill', color);
    marker.appendChild(arrow);
    defs.appendChild(marker);
  };
  makeMarker('wbArrowNormal', '#9aa0a6');
  makeMarker('wbArrowWarn', '#d08b00');
  svg.appendChild(defs);
  board.insertBefore(svg, board.firstChild);

  const positions = new Map();
  nodeEls.forEach((node, id) => {
    const rect = node.getBoundingClientRect();
    positions.set(id, {
      x: rect.left - boardRect.left + rect.width / 2,
      top: rect.top - boardRect.top,
      bottom: rect.top - boardRect.top + rect.height
    });
  });

  functions.forEach(fn => {
    const target = positions.get(fn.id);
    if (!target) return;
    (Array.isArray(fn.inputs) ? fn.inputs : []).forEach(inputId => {
      const source = positions.get(inputId);
      if (!source) return;
      const bend = Math.max(12, (target.top - source.bottom) / 2);
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d',
        'M ' + source.x + ' ' + (source.bottom + 1)
        + ' C ' + source.x + ' ' + (source.bottom + bend) + ', '
        + target.x + ' ' + (target.top - bend) + ', '
        + target.x + ' ' + (target.top - 3));
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', '#9aa0a6');
      path.setAttribute('stroke-width', '1.5');
      path.setAttribute('marker-end', 'url(#wbArrowNormal)');
      svg.appendChild(path);
    });
  });

  functions.forEach(fn => {
    if (!fn.reworkTargetId) return;
    const source = positions.get(fn.id);
    const target = positions.get(fn.reworkTargetId);
    if (!source || !target) return;
    const y1 = source.top - 2;
    const y2 = target.bottom + 2;
    const bend = Math.max(20, Math.abs(y1 - y2) / 2);
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d',
      'M ' + source.x + ' ' + y1
      + ' C ' + (source.x + 26) + ' ' + (y1 - bend) + ', '
      + (target.x + 26) + ' ' + (y2 + bend) + ', '
      + target.x + ' ' + y2);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', '#d08b00');
    path.setAttribute('stroke-width', '1.6');
    path.setAttribute('stroke-dasharray', '5 4');
    path.setAttribute('marker-end', 'url(#wbArrowWarn)');
    svg.appendChild(path);
  });
}

/* ── 右键菜单 ── */

function placeMenu(menu, x, y) {
  menu.style.visibility = 'hidden';
  menu.classList.remove('hidden');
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

function closeFunctionMenu() {
  refs.contextMenu.classList.add('hidden');
  contextTarget = null;
}

function openFunctionMenu(event, fn) {
  event.preventDefault();
  event.stopPropagation();
  const target = getGraphTarget();
  if (!target) return;
  contextTarget = fn;
  contextKind = target.kind;
  contextOwner = target.owner;
  const copyBtn = refs.contextMenu.querySelector('[data-act="copy"]');
  copyBtn.classList.toggle('hidden', target.kind !== 'task');
  copyBtn.disabled = store.state.tasks.length < 2;
  refs.contextMenu.querySelector('[data-act="edit"]').disabled = target.readonly || isLocked();
  refs.contextMenu.querySelector('[data-act="copy"]').disabled = target.readonly || isLocked()
    || store.state.tasks.length < 2;
  refs.contextMenu.querySelector('[data-act="delete"]').disabled = target.readonly || isLocked();
  placeMenu(refs.contextMenu, event.clientX, event.clientY);
}

function deleteFunction() {
  const fn = contextTarget;
  const owner = contextOwner;
  const kind = contextKind;
  if (!fn || !owner) return;
  if (isLocked()) { alert('运行进行中，暂时不能删除技能。'); return; }
  if (!confirm('删除技能「' + fn.name + '」？引用它的输入、回跳与向上目标会被一并清理。')) return;
  detachFunction(owner, fn.id);
  save();
  runtime.renderAll();
}

/* ── 功能图 ── */

export function renderFunctions() {
  const graphEl = refs.functionGraph;
  const previousScrollTop = graphEl.scrollTop;
  clear(graphEl);

  const target = getGraphTarget();
  const functions = target && target.owner && Array.isArray(target.owner.functions) ? target.owner.functions : [];
  refs.addFunctionBtn.disabled = !target || target.readonly || isLocked();

  if (!target) {
    graphEl.appendChild(el('div', 'flow-empty', '选择左侧任务后显示技能图。'));
    return;
  }
  graphEl.appendChild(el('div', 'flow-target',
    (target.caption || '') + ' · ' + target.label + (target.readonly ? ' · 只读' : '')));

  if (!functions.length) {
    graphEl.appendChild(el('div', 'flow-empty', '还没有技能。点右上「+ 添加技能」建立第一个节点。'));
    return;
  }

  let levels;
  try {
    levels = buildLevels(functions);
  } catch (err) {
    graphEl.appendChild(el('div', 'flow-empty', err.message));
    return;
  }
  const maxCount = Math.max(...levels.map(level => level.length), 1);
  const nodeWidth = computeNodeWidth(maxCount);
  graphEl.style.setProperty('--flow-node-w', nodeWidth + 'px');

  const orderMap = orderIndexById(functions);
  const project = store.state && store.state.activeProjectId
    ? store.state.projects.find(item => item.id === store.state.activeProjectId)
    : null;
  const stepSelection = target.kind === 'task'
    ? (project ? store.projectStepSelection : store.newStepSelection)
    : null;
  const selectedIds = stepSelection ? new Set(expandIds(functions, stepSelection)) : null;

  const board = el('div', 'flow-board');
  const nodeEls = new Map();
  levels.forEach(level => {
    const row = el('div', 'flow-row');
    level.forEach(fn => {
      const meta = kindMeta(fn.kind);
      const node = el('div', 'flow-node kind-' + (fn.kind || 'ask') + (target.readonly ? ' readonly' : ''));
      if (selectedIds && !selectedIds.has(fn.id)) node.classList.add('dimmed');
      node.title = '〔' + meta.label + '〕' + fn.name
        + '\n依赖：' + ((fn.inputs || []).map(id => {
          const source = functions.find(item => item.id === id);
          return source ? source.name : '?';
        }).join('、') || '无')
        + (fn.writes ? '\n写出产物：' + fn.writes : '')
        + (fn.reads && fn.reads.length ? '\n读取产物：' + fn.reads.join('、') : '')
        + (fn.reworkTargetId ? '\n向上重做目标：' + ((functions.find(item => item.id === fn.reworkTargetId) || {}).name || '?') : '')
        + '\n点击编辑 · 右键更多' + (project && project.activeRun ? ' · 逐步等待时中键重做' : '');
      const no = el('div', 'fn-no', String(orderMap.get(fn.id) || ''));
      no.style.color = meta.color;
      node.appendChild(no);
      node.appendChild(el('div', 'fn-name', '〔' + meta.label + '〕' + fn.name));
      nodeEls.set(fn.id, node);
      node.addEventListener('click', () => {
        if (target.readonly) {
          alert('内置模板只读；请「用此模板创建任务」后再编辑，或先复制成自己的模板。');
          return;
        }
        if (isLocked()) { alert('运行进行中，完成后再编辑技能。'); return; }
        runtime.openFunctionEditor(fn, { kind: target.kind, owner: target.owner });
      });
      node.addEventListener('mousedown', event => {
        if (event.button !== 1) return;
        event.preventDefault();
        event.stopPropagation();
        if (isLocked()) return;
        runtime.requestRerunFunction(fn.id);
      });
      node.addEventListener('contextmenu', event => openFunctionMenu(event, fn));
      row.appendChild(node);
    });
    board.appendChild(row);
  });
  graphEl.appendChild(board);
  drawEdges(board, functions, nodeEls);
  graphEl.scrollTop = previousScrollTop;
}

/* ── 规则库 ── */

export function renderRules() {
  const target = getGraphTarget();
  const rules = target && target.owner && Array.isArray(target.owner.rules) ? target.owner.rules : [];
  const functions = target && target.owner ? target.owner.functions || [] : [];
  refs.ruleToggleBtn.textContent = (store.rulesOpen ? '▾ ' : '▸ ') + '规则库（' + rules.length + '）';
  refs.rulesPanel.classList.toggle('collapsed', !store.rulesOpen);
  refs.addRuleBtn.disabled = !target || target.readonly || isLocked();
  clear(refs.rulesList);

  if (!target) {
    refs.rulesList.appendChild(el('div', 'rules-empty', '选择任务后显示规则库。'));
    return;
  }
  if (!rules.length) {
    refs.rulesList.appendChild(el('div', 'rules-empty',
      '规则库为空。规则挂在' + (target.kind === 'template' ? '模板' : '任务') + '上，技能只有挂载后才看得到。'));
    return;
  }
  rules.forEach(rule => {
    const mounted = functions.filter(fn => Array.isArray(fn.rules) && fn.rules.includes(rule.id));
    const item = el('div', 'rule-item');
    const head = el('div', 'r-head');
    head.appendChild(el('span', 'r-id', rule.id));
    head.appendChild(el('span', 'r-mount', '挂载 ' + mounted.length));
    item.appendChild(head);
    item.appendChild(el('div', 'r-text', rule.text));
    const actions = el('div', 'r-actions');
    const edit = el('button', 'small', '编辑');
    edit.type = 'button';
    edit.disabled = target.readonly || isLocked();
    edit.onclick = event => {
      stop(event);
      runtime.openRuleEditor(rule, { kind: target.kind, owner: target.owner });
    };
    const remove = el('button', 'small danger', '删除');
    remove.type = 'button';
    remove.disabled = target.readonly || isLocked();
    remove.onclick = event => {
      stop(event);
      if (isLocked()) return;
      if (!confirm('删除规则 ' + rule.id + '？' + (mounted.length ? '它已挂载在 ' + mounted.length + ' 个技能上，会一并移除。' : ''))) return;
      target.owner.rules = target.owner.rules.filter(item => item.id !== rule.id);
      functions.forEach(fn => {
        fn.rules = (fn.rules || []).filter(id => id !== rule.id);
      });
      save();
      runtime.renderAll();
    };
    actions.appendChild(edit);
    actions.appendChild(remove);
    item.appendChild(actions);
    item.title = rule.text;
    refs.rulesList.appendChild(item);
  });
}

export function getGraphContext() {
  const target = getGraphTarget();
  if (!target) return null;
  return { kind: target.kind, owner: target.owner, readonly: target.readonly };
}

/* ── 一次性绑定 ── */

let bound = false;

export function initGraph() {
  if (bound) return;
  bound = true;

  refs.contextMenu.querySelector('[data-act="edit"]').onclick = event => {
    stop(event);
    const fn = contextTarget;
    const kind = contextKind;
    const owner = contextOwner;
    closeFunctionMenu();
    if (!fn || !owner) return;
    runtime.openFunctionEditor(fn, { kind, owner });
  };
  refs.contextMenu.querySelector('[data-act="copy"]').onclick = event => {
    stop(event);
    const fn = contextTarget;
    const kind = contextKind;
    const owner = contextOwner;
    closeFunctionMenu();
    if (!fn || !owner) return;
    runtime.openCopyFunction(fn, { kind, owner });
  };
  refs.contextMenu.querySelector('[data-act="delete"]').onclick = event => {
    stop(event);
    deleteFunction();
    closeFunctionMenu();
  };

  document.addEventListener('pointerdown', event => {
    if (!refs.contextMenu.classList.contains('hidden') && !refs.contextMenu.contains(event.target)) {
      closeFunctionMenu();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeFunctionMenu();
  });
  window.addEventListener('resize', () => {
    closeFunctionMenu();
    renderFunctions();
  });
  refs.functionGraph.addEventListener('scroll', closeFunctionMenu);

  refs.ruleToggleBtn.onclick = () => {
    store.rulesOpen = !store.rulesOpen;
    renderRules();
  };
}
