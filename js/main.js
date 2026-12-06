/* 入口：装配依赖、绑定事件、启动。 */

import { refs } from './dom.js';
import {
  store, setState, getState, getActiveTask, getActiveProject, isLocked,
  save, flushSave, setStatus, syncFromServer
} from './state.js';
import { fetchState, fetchDrafts } from './api.js';
import { renderAll, renderProjectLive, initViews, openProject, deleteProject, switchSideTab } from './views.js';
import { initGraph, renderFunctions, renderRules, getGraphContext } from './graph.js';
import { initMessages } from './messages.js';
import { initTemplatesView } from './templates-view.js';
import { initPresetsView, openStylePicker, closeStylePicker } from './presets-view.js';
import {
  flashStatus, openTemplatePicker, openSaveTextAsTemplateDialog, initLibraryActions
} from './library-actions.js';
import {
  initComposer, loadDraftsFromServer, updateComposerControls, flushDrafts
} from './composer.js';
import {
  initDialogs, openTaskEditor, openPresetEditor, openPresetGroupDialog,
  openFunctionEditor, openCopyFunction, openRuleEditor, openProjectNameEditor,
  openStepPicker, requestRerunFunction
} from './dialogs.js';
import {
  startRun, continueRun, rerunStep, stopRun, adoptRunningProject
} from './run.js';
import { initLayout } from './layout.js';
import { runtime } from './runtime.js';

function bindGlobalEvents() {
  refs.modelSelect.onchange = () => {
    if (!store.state || isLocked()) return;
    store.state.model = refs.modelSelect.value;
    save();
  };

  refs.addTaskBtn.onclick = () => {
    if (isLocked()) return;
    openTaskEditor(null);
  };
  refs.addPresetBtn.onclick = () => {
    if (isLocked()) return;
    openPresetEditor(null);
  };

  refs.addFunctionBtn.onclick = () => {
    if (isLocked()) { alert('运行进行中，完成后再编辑技能。'); return; }
    const context = getGraphContext();
    if (!context) { alert('请先选择任务。'); return; }
    openFunctionEditor(null, context);
  };
  refs.addRuleBtn.onclick = () => {
    if (isLocked()) { alert('运行进行中，完成后再编辑规则。'); return; }
    const context = getGraphContext();
    if (!context) { alert('请先选择任务。'); return; }
    openRuleEditor(null, context);
  };

  window.addEventListener('unhandledrejection', event => {
    console.error('未处理的异步错误', event.reason);
  });
  window.addEventListener('pagehide', () => {
    void flushSave();
    flushDrafts({ beacon: true });
  });
}

function assignRuntime() {
  Object.assign(runtime, {
    renderAll,
    renderProjectLive,
    renderFunctions,
    renderRules,
    openTaskEditor,
    openPresetEditor,
    openPresetGroupDialog,
    openFunctionEditor,
    openCopyFunction,
    openRuleEditor,
    openProjectNameEditor,
    openStepPicker,
    requestRerunFunction,
    runStart: startRun,
    runContinue: continueRun,
    runRerun: rerunStep,
    runStop: stopRun,
    openProject: project => { void openProject(project); },
    deleteProject: project => { void deleteProject(project); },
    switchSideTab,
    setStatus,
    save: () => save(),
    refreshState: async () => {
      await syncFromServer();
      renderAll();
    },
    flashStatus,
    openTemplatePicker,
    saveTextAsTemplate: openSaveTextAsTemplateDialog,
    openStylePicker,
    closeStylePicker
  });
}

async function boot() {
  try {
    const [stateData, drafts] = await Promise.all([
      fetchState(),
      fetchDrafts().catch(err => {
        console.warn('草稿加载失败', err);
        return { version: 1, tasks: {}, projects: {} };
      })
    ]);
    setState(stateData);
    loadDraftsFromServer(drafts);
    store.statusText = '就绪';

    assignRuntime();
    initLibraryActions();
    initDialogs();
    initGraph();
    initViews();
    initMessages();
    initTemplatesView();
    initPresetsView();
    initComposer();
    await initLayout();
    bindGlobalEvents();

    const runningProject = store.state.projects.find(project => project.status === 'running');
    renderAll();
    document.body.classList.remove('booting');
    store.booted = true;

    if (runningProject) {
      setStatus('接管运行中…');
      void adoptRunningProject(runningProject.id);
    }
  } catch (err) {
    console.error(err);
    document.body.classList.remove('booting');
    refs.fatal.textContent = '加载失败：' + (err && err.message ? err.message : err)
      + '\n\n请确认已用 start.bat 或 node server.mjs 启动服务（默认 http://127.0.0.1:8091），然后刷新本页。';
    refs.fatal.classList.remove('hidden');
  }
}

void boot();
