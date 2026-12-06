(() => {
  'use strict';
  if (window.top !== window || document.querySelector('rei-slot-runner')) return;
  const STORAGE_KEY = 'pilotSlotPlayerName';
  const TARGET_KEY = 'pilotSlotStopRate';
  let activeName = '', targetRate = 100;
  const DUPLICATE_MS = 30, FALLBACK_MS = 30;
  const RATE = /^(\d+(?:\.\d+)?)\s*[%％]$/;
  const LABEL = /^シンクロ率(?:\s*[（(].*)?$/;
  const FINAL_REJECTED = '最終選考落選';
  const tidy = s => (s ?? '').trim().replace(/\s+/g, ' ');
  const parseRate = s => {
    const m = tidy(s).match(RATE);
    return m && Number(m[1]) <= 400 ? Number(m[1]) : null;
  };
  const host = document.createElement('rei-slot-runner');
  document.documentElement.append(host);
  Object.assign(host.style, {position:'fixed', zIndex:'2147483647', right:'12px', top:'12px'});
  const ui = host.attachShadow({mode:'open'});
  ui.innerHTML = `<style>
  section{background:#14192a;color:#fff;border:1px solid #596486;border-radius:12px;
  padding:12px;max-width:250px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 3px 14px #0007}
  label{display:grid;gap:4px;margin-top:8px}
  input{font:inherit;padding:4px 6px;max-width:100%;box-sizing:border-box}
  button{cursor:pointer;font:inherit;margin:6px 4px 4px 0;padding:5px 10px}
  small{display:block;color:#d3ddf7} [role=status]{display:block;margin-top:4px}
  </style><section aria-label="自動周回"><strong>自動周回</strong><small>むずかしい・設定した最終シンクロ率以上で停止｜v1.2.1</small>
  <label>プレイヤー名<input id="player" type="text" autocomplete="off" placeholder="例：パイロット" disabled></label>
  <label>停止する最終シンクロ率（％）<input id="target" type="number" min="0" max="100" step="0.1" value="100" disabled required></label>
  <button id="start" disabled>自動周回を開始</button><button id="stop" disabled>停止</button>
  <output role="status">待機中</output></section>`;
  const start = ui.getElementById('start'), stop = ui.getElementById('stop');
  const info = ui.querySelector('output');
  const nameInput = ui.getElementById('player');
  const targetInput = ui.getElementById('target');
  let ready = false;
  const validTarget = n => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100 && Number.isInteger(n * 10);
  const cleanName = value => typeof value === 'string' ? value.trim() : '';
  const safeName = value => value.length > 0 && !/[<>&"'\x00-\x1f\x7f]/.test(value);
  chrome.storage.local.get([STORAGE_KEY,TARGET_KEY]).then(values => {
    const saved = cleanName(values[STORAGE_KEY]);
    if (safeName(saved)) nameInput.value = saved;
    if (validTarget(values[TARGET_KEY])) targetInput.value = String(values[TARGET_KEY]);
  }).catch(() => {}).finally(() => {
    ready = true; nameInput.disabled = false; targetInput.disabled = false; start.disabled = false;
  });
  let running = false, queued = false, timer = 0;
  let lastAction = 0, lastElement = null, lastLabel = '', count = 0, best = null;
  let ownedRun = false, latestFinal = null;
  const counted = new Set();
  const visible = e => !!e && e.isConnected && !!e.getClientRects().length &&
    getComputedStyle(e).visibility === 'visible' && !e.closest('[hidden],[inert],[aria-hidden="true"]');
  const playable = e => visible(e) && !e.disabled && e.getAttribute('aria-disabled') !== 'true';
  const setStatus = s => {
    const line = s + (count ? '｜' + count + '周 / 最高 ' + (best === null ? '未記録' : best + '％') : '');
    const display = latestFinal === null ? line : line + ' / 直近の最終シンクロ率 ' + latestFinal;
    if (info.textContent !== display) info.textContent = display;
  };
  function halt(reason) {
    running = false;
    clearTimeout(timer);
    start.disabled = !ready;
    nameInput.disabled = !ready;
    targetInput.disabled = !ready;
    stop.disabled = true;
    setStatus(reason);
  }
  function schedule() {
    if (!running || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      if (!running) return;
      try { step(); } catch { halt('操作エラーで停止。画面を確認してください。'); }
    });
  }
  function later(ms) {
    clearTimeout(timer);
    timer = setTimeout(schedule,ms);
  }
  function press(button, label) {
    if (!playable(button)) { later(FALLBACK_MS); return; }
    const now = performance.now();
    // 次のボタンには即応。同一要素・同一表示に変化がなければ多重送信しない。
    if (lastElement === button && lastLabel === label && now - lastAction < DUPLICATE_MS) {
      later(Math.ceil(DUPLICATE_MS - (now - lastAction)));
      return;
    }
    lastAction = now;
    lastElement = button;
    lastLabel = label;
    button.click();
    if (running) later(FALLBACK_MS);
  }
  function readResult(retry) {
    const body = document.body.innerText;
    const resultScreen = retry.closest('#s5') ?? document.body;
    const lines = resultScreen.innerText.split('\n').map(tidy).filter(Boolean);
    const runPattern = /^\d+回目の人生$/;
    const header = lines.findIndex(x => runPattern.test(x));
    const run = (header < 0 ? body.split('\n').map(tidy).find(x => runPattern.test(x)) : lines[header]) ?? '';
    if (!run) return null;
    const idx = lines.findIndex((x,i) => i > header && LABEL.test(x));
    const rateText = idx < 0 ? '' : lines[idx + 1];
    let value = parseRate(rateText), rejected = rateText === FINAL_REJECTED;
    if (value === null && !rejected) {
      const walker = document.createTreeWalker(resultScreen,NodeFilter.SHOW_TEXT);
      for (let n; (n=walker.nextNode()); ) {
        if (!LABEL.test(tidy(n.nodeValue)) || !visible(n.parentElement)) continue;
        for (let e=n.parentElement,d=0;e&&d<3;e=e.parentElement,d++) {
          if (e.nextElementSibling && visible(e.nextElementSibling)) {
            const displayed=tidy(e.nextElementSibling.innerText);
            const v=parseRate(displayed);
            if (v!==null) {value=v;break;}
            if (displayed === FINAL_REJECTED) {rejected=true;break;}
          }
        }
        if (value!==null || rejected) break;
      }
    }
    if (value === null && !rejected) return null;
    const hard = /パイロット人生スロット\s*[・･]\s*むずかしい/.test(body);
    return {value,rejected,hard,run};
  }
  function step() {
    const buttons = [...document.querySelectorAll('button')].filter(playable)
      .map(e=>[e,tidy(e.innerText)]);
    const pick = re => buttons.find(([,name])=>re.test(name));
    const launch = pick(/^はじめる(?:\s|$)/);
    const repeat = pick(/^もう\s*[1１]\s*回(?:\s|$)/);
    if (repeat) {
      if (!ownedRun) {
        setStatus('前の結果を集計せず次の周へ');
        press(...repeat); return;
      }
      const result = readResult(repeat[0]);
      if (!result) { halt('最終シンクロ率を読み取れず停止。'); return; }
      const target = result.hard;
      if (target && result.run && !counted.has(result.run)) {
        counted.add(result.run); count++;
        latestFinal = result.rejected ? FINAL_REJECTED : result.value + '％';
        if (result.value !== null) best=Math.max(best ?? 0,result.value);
      }
      if (target && result.value !== null && result.value >= targetRate) {
        ownedRun = false;
        halt('達成：最終シンクロ率 ' + result.value + '％（目標 ' + targetRate + '％以上）'); return;
      }
      ownedRun = false;
      setStatus(result.rejected ? '最終選考落選 → もう1回' : '結果確認 → もう1回');
      press(...repeat);
      return;
    }
    if (launch) {
      const field=document.querySelector('input#nm') ??
        [...document.querySelectorAll('input')].find(e=>e.placeholder.includes('ランダムで名前'));
      const hard=pick(/^むずかしい\s+0\.0005\s*[%％]/);
      if (!visible(field) || !hard) {halt('名前または難易度を確認できず停止。');return;}
      if (!/100万人に5人/.test(document.body.innerText)) {
        setStatus('むずかしいに切替中');
        press(...hard);return;
      }
      if (field.maxLength > 0 && activeName.length > field.maxLength) {
        halt('名前はゲームの上限（' + field.maxLength + '文字）以内で入力してください。'); return;
      }
      if (field.value !== activeName) {
        field.value=activeName;
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.dispatchEvent(new Event('change',{bubbles:true}));
        if (field.value!==activeName) {halt('名前が入力できず停止。');return;}
      }
      ownedRun=true;
      setStatus(activeName + '・むずかしいで開始');
      press(...launch);return;
    }
    if (!ownedRun) {
      halt('途中のプレイは引き継ぎません。結果画面か最初の画面で開始してください。');return;
    }
    // Only the observed controls on the known overtime screens may be clicked.
    const overtime = buttons.find(([e,name]) =>
      (e.id === 'tgo' && name === '\u5ef6\u9577\u6226\u3078' && e.closest('#s4')) ||
      (e.id === 'bgo2' && name === '\u51fa\u6483' && e.closest('#s7')));
    if (overtime) { setStatus('\u30d7\u30ec\u30a4\u4e2d\uff1a'+overtime[1]); press(...overtime); return; }
    const next = pick(/^スキップ$/) ?? pick(/^(生まれる|育てる|回す|結果を見る|第3新東京市に進む|訓練校に進む|地元の中学に進む|次の年へ|次へ|進む)$/);
    if (next) { setStatus('プレイ中：'+next[1]); press(...next); return; }
    if (performance.now() - lastAction > 6000) {
      halt('自動で押せるボタンが見つからず停止：'+(buttons.map(x=>x[1]).join(' / ')||'なし'));return;
    }
    later(FALLBACK_MS);
  }
  new MutationObserver(schedule).observe(document.body,{subtree:true,childList:true,attributes:true,characterData:true});
  start.addEventListener('click',()=>{
    if (!ready || running) return;
    const name = cleanName(nameInput.value);
    if (!safeName(name)) {
      setStatus('名前を入力してください（< > & 引用符・制御文字は使用できません）。');
      nameInput.focus(); return;
    }
    const rate = targetInput.valueAsNumber;
    if (!validTarget(rate)) {
      setStatus('停止ラインは0〜100の範囲で、小数第1位まで入力してください。');
      targetInput.focus(); return;
    }
    targetRate = rate;
    if (activeName !== name) {
      ownedRun = false; count = 0; best = null; latestFinal = null; counted.clear();
    }
    activeName = name; nameInput.value = name;
    void chrome.storage.local.set({[STORAGE_KEY]:name,[TARGET_KEY]:rate}).catch(() => {});
    lastElement=null;lastLabel='';lastAction=performance.now();
    running=true;start.disabled=true;nameInput.disabled=true;targetInput.disabled=true;stop.disabled=false;setStatus('操作中：目標 ' + targetRate + '％以上');schedule();
  });
  stop.addEventListener('click',()=>halt('手動で停止'));
  window.addEventListener('pagehide',()=>halt('ページを閉じたため停止'));
})();
