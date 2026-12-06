/* 静态演示版：拦截 /api/* 请求，用内置示例数据把界面撑起来。
   真正的运行（调模型）需要本地 node server.mjs，这里一律返回 503 并提示。 */
(function () {
  var DEMO = window.__DEMO_STATE__ || null;
  var draftStore = { version: 1, tasks: {}, projects: {} };
  var layoutStore = { flowPanelWidth: 420, composerHeight: 84 };

  function reply(obj, status) {
    return Promise.resolve(new Response(JSON.stringify(obj), {
      status: status || 200,
      headers: { 'Content-Type': 'application/json' }
    }));
  }

  function pathOf(input) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    return url.replace(/^https?:\/\/[^/]+/i, '').split('?')[0];
  }

  function methodOf(input, init) {
    var m = (init && init.method) || (input && input.method) || 'GET';
    return String(m).toUpperCase();
  }

  var realFetch = window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function (input, init) {
    var path = pathOf(input);
    if (path.indexOf('/api/') !== 0) {
      if (realFetch) return realFetch(input, init);
      return Promise.reject(new Error('fetch 不可用'));
    }
    var method = methodOf(input, init);

    if (path === '/api/state') {
      if (method === 'GET') {
        if (!DEMO) return reply({ error: '演示数据未加载' }, 500);
        return reply({ state: DEMO });
      }
      if (method === 'PUT') {
        try {
          var body = JSON.parse(init && init.body ? init.body : '{}');
          DEMO = body;
          return reply({ state: body });
        } catch (e) {
          return reply({ error: '请求体解析失败' }, 400);
        }
      }
    }

    if (path === '/api/drafts') {
      if (method === 'GET') return reply({ drafts: draftStore });
      return reply({ ok: true });
    }

    if (path === '/api/layout') {
      if (method === 'GET') return reply({ layout: layoutStore });
      if (method === 'PUT') {
        try { layoutStore = JSON.parse(init && init.body ? init.body : '{}'); } catch (e) { }
        return reply({ ok: true });
      }
    }

    return reply({
      error: '静态演示版：运行项目、调用模型需要在本机执行 node server.mjs（默认 http://127.0.0.1:8091）'
    }, 503);
  };

  // 页面内的“离线提示条”
  function mountBanner() {
    if (!document.body || document.getElementById('demoBanner')) return;
    var bar = document.createElement('div');
    bar.id = 'demoBanner';
    bar.textContent = '静态演示版 · 内置示例数据，刷新即还原 · 真正的运行与调用模型需本地 node server.mjs';
    bar.style.cssText = [
      'position:fixed', 'left:0', 'right:0', 'bottom:0', 'z-index:99999',
      'padding:7px 14px', 'font:12px/1.6 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif',
      'background:rgba(16,18,24,.94)', 'color:#c7d2e4', 'text-align:center',
      'border-top:1px solid rgba(255,255,255,.08)', 'letter-spacing:.02em'
    ].join(';');
    document.body.appendChild(bar);
    // 给页面底部留出空间，避免遮挡内容
    document.body.style.paddingBottom = '34px';
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountBanner);
  } else {
    mountBanner();
  }

  if (navigator.sendBeacon) {
    var realBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url) {
      if (pathOf(String(url)).indexOf('/api/') === 0) return true;
      return realBeacon.apply(null, arguments);
    };
  }
})();
