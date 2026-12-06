/* 开始 / 继续 / 重跑 / 停止 + 600ms 轮询，完成后同步 state 再解除编辑锁。 */

import {
  store, getTask, getActiveTask, getActiveProject, getProject,
  isLocked, setLocked, setStatus, syncFromServer, replaceProject, save, flushSave,
  isStepWaiting, isStepFinished
} from './state.js';
import { refs } from './dom.js';
import {
  postRun, postContinue, postRerun, postStop, fetchProject
} from './api.js';
import {
  getComposerValue, clearComposer, flushDrafts,
  selectedFunctionIds
} from './composer.js';
import { selectedPresetIds } from './state.js';
import { runtime } from './runtime.js';

const POLL_INTERVAL = 600;
const POLL_MAX_MS = 30 * 60 * 1000;

let pollToken = 0;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function setRunLock(label, projectId) {
  store.runningProjectId = projectId || null;
  setLocked(true, label);
  runtime.renderAll();
}

function releaseRun() {
  store.runningProjectId = null;
  setLocked(false);
}

function errorMessage(err) {
  return err && err.message ? err.message : String(err);
}

async function quietSync() {
  try {
    await syncFromServer();
    return true;
  } catch (err) {
    console.warn('同步工作区状态失败', err);
    return false;
  }
}

/* ── 轮询 ── */

async function pollProject(projectId) {
  const myToken = ++pollToken;
  let failures = 0;
  const startedAt = Date.now();
  while (myToken === pollToken) {
    await sleep(POLL_INTERVAL);
    if (myToken !== pollToken) return;
    let data;
    try {
      data = await fetchProject(projectId);
      failures = 0;
    } catch (err) {
      failures += 1;
      if (failures > 2) {
        alert('轮询运行进度失败：' + errorMessage(err));
        break;
      }
      continue;
    }
    if (myToken !== pollToken) return;
    const project = data && data.project;
    if (project) {
      replaceProject(project);
      if (store.state && store.state.activeProjectId === projectId) {
        store.projectShelf = data.shelf || '';
        runtime.renderProjectLive();
      }
      if (project.status !== 'running') break;
    }
    if (Date.now() - startedAt > POLL_MAX_MS) {
      alert('运行时间超过 30 分钟，已停止轮询；可到项目详情查看服务端结果。');
      break;
    }
  }
  if (myToken !== pollToken) return;
  await finishRun(projectId);
}

async function finishRun(projectId) {
  const project = getProject(projectId);
  store.runningProjectId = null;
  let statusText = '完成';
  let errorText = '';
  if (project) {
    if (project.status === 'waiting') {
      statusText = isStepFinished(project) ? '全部步骤完成' : '等待确认';
    } else if (project.status === 'error') {
      statusText = '已中断';
      const warn = [...(project.log || [])].reverse()
        .find(entry => entry && entry.type === 'notice' && entry.level === 'warn');
      errorText = warn ? warn.text : '';
    } else if (project.status === 'stopped') {
      statusText = '已停止';
    }
  }
  // 先同步一次服务端 state（运行期间不允许保存），再解除编辑锁。
  try {
    await quietSync();
  } finally {
    setLocked(false);
  }
  setStatus(statusText);
  runtime.renderAll();
  save();
  if (project && project.status === 'error') {
    alert('运行出错：' + (errorText || '请查看项目日志与提醒。'));
  }
}

/* ── 开始运行 ── */

export async function startRun(kind) {
  if (!store.state || isLocked()) return;
  const isNew = kind !== 'project';
  const task = getActiveTask();
  const project = isNew ? null : getActiveProject();

  if (isNew) {
    if (!task) { alert('请先选择任务'); return; }
    if (!task.functions.length) { alert('任务还没有技能，请先在右侧技能图添加技能节点。'); return; }
  } else {
    if (!project) { alert('请先打开一个项目'); return; }
    if (isStepWaiting(project)) { await continueRun(); return; }
  }

  const input = getComposerValue(isNew ? 'new' : 'project').trim();
  if (!input) {
    alert('请输入内容');
    (isNew ? refs.newProjectInput : refs.projectInput).focus();
    return;
  }

  const mode = isNew
    ? (store.newMode === 'step' ? 'step' : 'auto')
    : (project.activeRun ? 'step' : (store.projectMode === 'step' ? 'step' : 'auto'));
  const functionIds = selectedFunctionIds(isNew ? 'new' : 'project');
  const presetIds = selectedPresetIds(isNew ? 'new' : 'project', project ? project.id : null);
  const payload = {
    input,
    presetIds,
    functionIds,
    mode,
    wait: false
  };
  if (isNew) payload.taskId = task.id;
  else payload.projectId = project.id;

  const targetTaskId = isNew ? task.id : project.taskId;
  // 先把待保存的任务 / 功能 / 规则落到服务端，避免刚编辑完立刻运行时服务端找不到任务。
  await flushSave();
  if (!store.state) return;
  setRunLock(mode === 'step' ? '逐步运行中…' : '运行中…', null);
  try {
    const data = await postRun(payload);
    const projectId = data && data.projectId;
    if (!projectId) throw new Error('服务端没有返回项目 id');
    clearComposer(isNew ? 'new' : 'project');
    void flushDrafts();
    store.state.activeProjectId = projectId;
    store.state.activeTaskId = targetTaskId;
    store.state.activeSideTab = 'tasks';
    store.runningProjectId = projectId;
    // 先取一次项目，避免详情区短暂空白
    try {
      const first = await fetchProject(projectId);
      if (first && first.project) {
        replaceProject(first.project);
        store.projectShelf = first.shelf || '';
      }
    } catch (err) {
      console.warn('首次读取项目失败', err);
    }
    setStatus(mode === 'step' ? '逐步执行第一层…' : '运行中…');
    runtime.renderAll();
    void pollProject(projectId);
  } catch (err) {
    releaseRun();
    setStatus('就绪');
    runtime.renderAll();
    alert((err && err.status === 409 ? '已有运行正在进行：' : '启动运行失败：') + errorMessage(err));
    if (err && err.status !== 400) {
      await quietSync();
      runtime.renderAll();
    }
  }
}

/* ── 继续 / 完成（逐步模式） ── */

export async function continueRun() {
  if (!store.state || isLocked()) return;
  const project = getActiveProject();
  const run = project && project.activeRun;
  if (!project || !run || !run.waiting) return;
  const supplement = refs.projectInput.value.trim();
  await flushSave();
  setRunLock(run.finished ? '收尾中…' : '继续执行中…', project.id);
  try {
    const data = await postContinue(project.id, supplement);
    if (supplement) {
      clearComposer('project');
      void flushDrafts();
    }
    if (data && data.project) {
      replaceProject(data.project);
      store.projectShelf = data.shelf || '';
    }
    await quietSync();
    const refreshed = getProject(project.id);
    if (refreshed && refreshed.status === 'running') {
      runtime.renderAll();
      void pollProject(project.id);
      return;
    }
    releaseRun();
    setStatus(refreshed && refreshed.status === 'done'
      ? '完成'
      : (isStepFinished(refreshed) ? '全部步骤完成' : '等待确认'));
    runtime.renderAll();
    save();
  } catch (err) {
    releaseRun();
    setStatus('等待确认');
    runtime.renderAll();
    alert('继续失败：' + errorMessage(err));
    await quietSync();
    runtime.renderAll();
  }
}

/* ── 中键重做（逐步模式） ── */

export async function rerunStep(payload) {
  if (!store.state || isLocked()) return;
  const projectId = payload && payload.projectId ? payload.projectId : (store.state.activeProjectId || '');
  const project = projectId ? getProject(projectId) : null;
  if (!project || !payload || !payload.functionId) return;
  await flushSave();
  setRunLock('重跑中…', project.id);
  try {
    const data = await postRerun(project.id, {
      functionId: payload.functionId,
      mode: payload.mode === 'revise' ? 'revise' : 'redo',
      feedback: payload.feedback || '',
      opinionStepId: payload.opinionStepId || null
    });
    if (data && data.project) {
      replaceProject(data.project);
      store.projectShelf = data.shelf || '';
    }
    await quietSync();
    const refreshed = getProject(project.id);
    releaseRun();
    setStatus(refreshed && refreshed.activeRun && refreshed.activeRun.waiting ? '等待确认' : '完成');
    runtime.renderAll();
    save();
  } catch (err) {
    releaseRun();
    setStatus('等待确认');
    runtime.renderAll();
    alert('重做失败：' + errorMessage(err));
    await quietSync();
    runtime.renderAll();
  }
}

/* ── 停止 ── */

export async function stopRun() {
  if (!store.running || !store.runningProjectId) return;
  const projectId = store.runningProjectId;
  setStatus('正在停止…');
  try {
    await postStop(projectId);
    runtime.renderAll();
  } catch (err) {
    alert('停止失败：' + errorMessage(err));
  }
}

/* ── 启动时接管仍在运行的项目 ── */

export async function adoptRunningProject(projectId) {
  if (!projectId || !store.state) return;
  store.runningProjectId = projectId;
  setLocked(true, '接管运行中…');
  setStatus('接管运行中…');
  runtime.renderAll();
  try {
    const data = await fetchProject(projectId);
    if (data && data.project) {
      replaceProject(data.project);
      store.projectShelf = data.shelf || '';
      runtime.renderAll();
      if (data.project.status === 'running') {
        void pollProject(projectId);
        return;
      }
    }
  } catch (err) {
    console.warn('接管运行失败', err);
  }
  releaseRun();
  setStatus('就绪');
  runtime.renderAll();
}

export function isPolling() {
  return store.running === true && !!store.runningProjectId;
}
