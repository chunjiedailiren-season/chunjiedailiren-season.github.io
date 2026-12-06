/* 项目日志渲染：user / round / notice / step（发散候选、校核判定、产物）/ 最终结果 / 产物 / 警告。 */

import { refs, el, clear, kindBadge, artifactShelfText, copyText } from './dom.js';
import { store, getActiveProject } from './state.js';
import { runtime } from './runtime.js';

let lastProjectId = null;
let lastLogLength = 0;

function stepFlag(entry) {
  if (entry.autoRework) return { text: 'AI 重做', cls: 'info' };
  if (entry.retried) return { text: '重跑', cls: 'info' };
  if (entry.rerunMode === 'revise') return { text: '带旧内容修改', cls: 'info' };
  if (entry.rerunMode === 'redo') return { text: '完全重做', cls: 'info' };
  return null;
}

function appendLongText(container, text, extraClass) {
  const body = el('div', 'msg-body' + (extraClass ? ' ' + extraClass : ''));
  body.textContent = text;
  container.appendChild(body);
  if (String(text || '').length > 1400) {
    body.classList.add('clamped');
    const wrap = el('div', 'msg-more');
    const button = el('button', 'small', '展开全文');
    button.type = 'button';
    button.onclick = () => {
      const clamped = body.classList.toggle('clamped');
      button.textContent = clamped ? '展开全文' : '收起';
    };
    wrap.appendChild(button);
    container.appendChild(wrap);
  }
  return body;
}

function renderStep(entry, project) {
  const card = el('div', 'msg-step kind-' + (entry.kind || 'ask')
    + (entry.status === 'error' ? ' error' : '')
    + (entry.status === 'running' ? ' running' : ''));
  card.dataset.functionId = entry.functionId || '';

  const head = el('div', 'msg-head');
  head.appendChild(el('span', 'msg-index', String(entry.index || '·')));
  head.appendChild(kindBadge(entry.kind));
  head.appendChild(el('span', 'msg-name', entry.name || '未命名技能'));
  const flag = stepFlag(entry);
  if (flag) head.appendChild(el('span', 'msg-flag ' + flag.cls, flag.text));
  if (entry.verdict === 'pass') head.appendChild(el('span', 'msg-flag pass', '判定：过'));
  if (entry.verdict === 'fail') head.appendChild(el('span', 'msg-flag fail', '判定：不过'));
  const stateText = entry.status === 'running' ? '运行中…' : (entry.status === 'error' ? '失败' : '完成');
  head.appendChild(el('span', 'msg-state', stateText));
  card.appendChild(head);

  if (entry.question) {
    const details = el('details', 'msg-question');
    const summary = el('summary', null, '提示词 / 问题');
    details.appendChild(summary);
    const pre = el('pre');
    pre.textContent = entry.question;
    details.appendChild(pre);
    card.appendChild(details);
  }

  if (entry.status === 'running') {
    card.appendChild(el('div', 'msg-body running-text', '运行中，答案返回后自动显示…'));
    return card;
  }

  if (entry.status === 'error') {
    card.appendChild(el('div', 'msg-error', entry.error || '该步骤失败'));
    return card;
  }

  if (Array.isArray(entry.candidates) && entry.candidates.length) {
    const box = el('div', 'msg-candidates');
    entry.candidates.forEach(candidate => {
      const item = el('div', 'msg-candidate');
      const label = el('div', 'c-head', '候选 ' + (candidate.index || '') + (candidate.lens ? '' : ''));
      if (candidate.lens) {
        label.appendChild(el('span', 'c-lens', '入口：' + candidate.lens));
      }
      item.appendChild(label);
      const pre = el('pre');
      pre.textContent = candidate.text || '';
      item.appendChild(pre);
      box.appendChild(item);
    });
    card.appendChild(box);
  } else if (entry.answer) {
    appendLongText(card, entry.answer);
  } else {
    card.appendChild(el('div', 'msg-tip', '（无输出）'));
  }

  if (entry.verdict) {
    const pill = el('span', 'msg-verdict ' + entry.verdict);
    pill.textContent = entry.verdict === 'pass'
      ? '判定：过'
      : (entry.verdict === 'fail' ? '判定：不过（可回跳重跑）' : '判定：未识别（按通过处理）');
    card.appendChild(pill);
  }

  if (entry.artifact && entry.artifact.name) {
    const block = el('div', 'msg-artifact');
    block.appendChild(el('span', 'msg-artifact-label', '产物·' + entry.artifact.name));
    const pre = el('pre');
    pre.textContent = entry.artifact.text || '';
    block.appendChild(pre);
    card.appendChild(block);
  }

  card.addEventListener('mousedown', event => {
    if (event.button !== 1) return;
    event.preventDefault();
    event.stopPropagation();
    runtime.requestRerunFunction(entry.functionId);
  });
  card.title = '逐步等待确认时，可用鼠标中键点击此卡片重做该步骤';
  return card;
}

function renderLog(project) {
  const messages = refs.messages;
  const nearBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 160;
  const previousScrollTop = messages.scrollTop;
  const scrollTop = messages.parentElement ? messages.parentElement.scrollTop : 0;
  const scrollHost = messages.parentElement;
  const hostNearBottom = scrollHost
    ? scrollHost.scrollHeight - scrollHost.scrollTop - scrollHost.clientHeight < 160
    : true;
  clear(messages);

  if (!project) {
    messages.appendChild(el('div', 'empty', ''));
    return;
  }
  const log = Array.isArray(project.log) ? project.log : [];
  if (!log.length) {
    messages.appendChild(el('div', 'empty', '还没有运行记录。在下方输入内容后点「运行」。'));
  }
  log.forEach(entry => {
    if (!entry || !entry.type) return;
    if (entry.type === 'user') {
      const box = el('div', 'msg-user');
      box.appendChild(document.createTextNode(entry.text || ''));
      if (Array.isArray(entry.presetNames) && entry.presetNames.length) {
        const tags = el('div', 'preset-tags');
        entry.presetNames.forEach(name => tags.appendChild(el('span', null, name)));
        box.appendChild(tags);
      }
      messages.appendChild(box);
      return;
    }
    if (entry.type === 'round') {
      messages.appendChild(el('div', 'msg-round', entry.text || '新一轮'));
      return;
    }
    if (entry.type === 'notice') {
      messages.appendChild(el('div', 'msg-notice' + (entry.level === 'warn' ? ' warn' : ''), entry.text || ''));
      return;
    }
    if (entry.type === 'step') {
      messages.appendChild(renderStep(entry, project));
      return;
    }
    // 未知类型：按提示文本渲染，保证不丢内容
    messages.appendChild(el('div', 'msg-notice', entry.text || ''));
  });

  const changed = lastProjectId !== project.id || lastLogLength !== log.length;
  lastProjectId = project.id;
  lastLogLength = log.length;
  if (changed && (nearBottom || hostNearBottom || project.status === 'running')) {
    messages.scrollTop = messages.scrollHeight;
    if (scrollHost) scrollHost.scrollTop = scrollHost.scrollHeight;
  } else {
    messages.scrollTop = previousScrollTop;
    if (scrollHost) scrollHost.scrollTop = scrollTop;
  }
}

function projectArtifacts(project) {
  const merged = {};
  if (project && project.artifacts && typeof project.artifacts === 'object') {
    Object.assign(merged, project.artifacts);
  }
  const run = project && project.activeRun;
  if (run && run.artifacts && typeof run.artifacts === 'object') {
    Object.assign(merged, run.artifacts);
  }
  return merged;
}

export function currentShelf(project) {
  return artifactShelfText(projectArtifacts(project));
}

function renderFinal(project) {
  const finalText = project && project.final ? String(project.final) : '';
  const visible = !!finalText;
  refs.finalBox.classList.toggle('hidden', !visible);
  refs.finalText.textContent = finalText;
  // 自动模式：最终结果展示后补一行来源提示
  const head = refs.finalBox.querySelector('.final-head .muted');
  if (head) {
    head.textContent = project && project.status === 'waiting'
      ? '逐步运行中：全部步骤完成后点「完成」收尾'
      : '产物架可整段复制进下一次输入';
  }
}

function renderArtifacts(project) {
  const artifacts = projectArtifacts(project);
  const entries = Object.entries(artifacts).filter(([name]) => name);
  refs.artifactPanel.classList.toggle('hidden', !entries.length);
  clear(refs.artifactList);
  entries.forEach(([name, text]) => {
    const card = el('div', 'artifact-card');
    const head = el('div', 'a-head');
    head.appendChild(el('span', 'a-name', name));
    const copy = el('button', 'small', '复制');
    copy.type = 'button';
    copy.onclick = async () => {
      const ok = await copyText(String(text == null ? '' : text));
      copy.textContent = ok ? '已复制' : '复制失败';
      setTimeout(() => { copy.textContent = '复制'; }, 1200);
    };
    head.appendChild(copy);
    card.appendChild(head);
    const pre = el('pre');
    pre.textContent = String(text == null ? '' : text);
    card.appendChild(pre);
    refs.artifactList.appendChild(card);
  });
}

function renderWarnings(project) {
  const warnings = project && Array.isArray(project.warnings) ? project.warnings : [];
  refs.warningBox.classList.toggle('hidden', !warnings.length);
  clear(refs.warningBox);
  if (!warnings.length) return;
  refs.warningBox.appendChild(el('strong', null, '提醒'));
  const list = el('ul');
  warnings.forEach(text => list.appendChild(el('li', null, String(text))));
  refs.warningBox.appendChild(list);
}

export function renderProjectDetail(project) {
  renderLog(project);
  renderFinal(project);
  renderArtifacts(project);
  renderWarnings(project);
}

export function resetDetailRenderState() {
  lastProjectId = null;
  lastLogLength = 0;
}

export function initMessages() {
  refs.copyShelfBtn.onclick = async () => {
    const project = getActiveProject();
    if (!project) return;
    const shelf = currentShelf(project) || store.projectShelf;
    if (!shelf) {
      alert('当前项目还没有产物。');
      return;
    }
    const ok = await copyText(shelf);
    const original = refs.copyShelfBtn.textContent;
    refs.copyShelfBtn.textContent = ok ? '已复制产物架' : '复制失败';
    setTimeout(() => { refs.copyShelfBtn.textContent = original; }, 1500);
  };
}
