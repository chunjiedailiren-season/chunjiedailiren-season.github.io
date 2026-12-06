/* 布局：右栏宽度、底部输入区高度、两条分隔条与 /api/layout 持久化。 */

import { store } from './state.js';
import { refs } from './dom.js';
import { fetchLayout, pushLayout } from './api.js';
import { runtime } from './runtime.js';

const MIN_FLOW_WIDTH = 280;
const MAX_FLOW_WIDTH = 900;
const MIN_COMPOSER_HEIGHT = 76;
const MAX_COMPOSER_HEIGHT = 620;
const MIN_CENTER_WIDTH = 320;
const SPLITTER_WIDTH = 6;

let bound = false;
let saveTimer = null;
let saveChain = Promise.resolve();

function clamp(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, Math.round(number)));
}

function leftWidth() {
  const panel = document.querySelector('.panel-left');
  return panel && panel.clientWidth ? panel.clientWidth : 246;
}

function maxFlowWidth() {
  const available = window.innerWidth - leftWidth() - SPLITTER_WIDTH - MIN_CENTER_WIDTH;
  return Math.max(MIN_FLOW_WIDTH, Math.min(MAX_FLOW_WIDTH, available));
}

function maxComposerHeight() {
  return Math.max(MIN_COMPOSER_HEIGHT, Math.min(MAX_COMPOSER_HEIGHT, window.innerHeight - 220));
}

export function applyLayout() {
  const width = clamp(store.layout.flowPanelWidth, MIN_FLOW_WIDTH, maxFlowWidth(), 420);
  const height = clamp(store.layout.composerHeight, MIN_COMPOSER_HEIGHT, maxComposerHeight(), 84);
  store.layout.flowPanelWidth = width;
  store.layout.composerHeight = height;
  document.documentElement.style.setProperty('--flow-panel-width', width + 'px');
  document.documentElement.style.setProperty('--composer-height', height + 'px');
}

function scheduleSave(immediate) {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const commit = () => {
    saveTimer = null;
    saveChain = saveChain.then(async () => {
      try {
        await pushLayout({
          flowPanelWidth: store.layout.flowPanelWidth,
          composerHeight: store.layout.composerHeight
        });
      } catch (err) {
        console.warn('布局保存失败', err);
      }
    });
  };
  if (immediate) commit();
  else saveTimer = setTimeout(commit, 260);
}

export async function initLayout() {
  try {
    const loaded = await fetchLayout();
    store.layout.flowPanelWidth = loaded && loaded.flowPanelWidth ? loaded.flowPanelWidth : store.layout.flowPanelWidth;
    store.layout.composerHeight = loaded && loaded.composerHeight ? loaded.composerHeight : store.layout.composerHeight;
  } catch (err) {
    console.warn('布局加载失败，使用默认布局', err);
  }
  applyLayout();
  bindLayoutControls();
}

function startDrag(event, direction) {
  if (event.button !== 0) return;
  event.preventDefault();
  const startX = event.clientX;
  const startY = event.clientY;
  const startFlow = store.layout.flowPanelWidth;
  const startHeight = store.layout.composerHeight;
  const isVertical = direction === 'v';
  document.body.classList.add(isVertical ? 'layout-resizing-v' : 'layout-resizing-h');
  let frame = null;

  const move = moveEvent => {
    if (isVertical) {
      store.layout.flowPanelWidth = clamp(
        startFlow - (moveEvent.clientX - startX),
        MIN_FLOW_WIDTH, maxFlowWidth(), startFlow
      );
    } else {
      store.layout.composerHeight = clamp(
        startHeight + (startY - moveEvent.clientY),
        MIN_COMPOSER_HEIGHT, maxComposerHeight(), startHeight
      );
    }
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      applyLayout();
      runtime.renderFunctions();
    });
  };
  const finish = () => {
    document.body.classList.remove('layout-resizing-v', 'layout-resizing-h');
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    applyLayout();
    runtime.renderFunctions();
    scheduleSave(true);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}

export function bindLayoutControls() {
  if (bound) return;
  bound = true;

  if (refs.flowSplitter) {
    refs.flowSplitter.addEventListener('pointerdown', event => startDrag(event, 'v'));
  }
  [refs.composerSplitter, refs.projectComposerSplitter].forEach(splitter => {
    if (!splitter) return;
    splitter.addEventListener('pointerdown', event => startDrag(event, 'h'));
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    applyLayout();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      runtime.renderFunctions();
      if (saveTimer) return;
      scheduleSave();
    }, 150);
  });
}
