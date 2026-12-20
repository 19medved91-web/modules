// Device extension for Medved.Modules.V1. Only the module can choose or open an endpoint.
(() => {
  'use strict';
  const moduleId = 'hs6-pro';
  const bridge = window.chrome?.webview;
  const en = () => (window.medvedLanguage?.code || window.__languageState?.language || 'ru').startsWith('en');
  const t = (ru, english) => en() ? english : ru;
  const navLabel = (ru, english) => window.medvedLanguage?.t ? ru : t(ru, english);
  const hz = [32,64,125,250,500,1000,2000,4000,8000,16000];
  const voiceHz = [100,300,1000,3000,8000];
  const presets = {
    medved:['Медведь','Medved'], flat:['Ровный','Flat'], bass:['Бас','Bass'], vocal:['Вокал','Vocals'],
    rock:['Рок','Rock'], pop:['Поп','Pop'], classical:['Классика','Classical'], cinema:['Кино','Cinema'],
    custom:['Свой I','Custom I'], custom2:['Свой II','Custom II'], custom3:['Свой III','Custom III']
  };
  const directions = [
    ['Спереди по центру','Front center'], ['Спереди справа','Front right'],
    ['Справа','Right'], ['Сзади справа','Rear right'],
    ['Сзади по центру','Rear center'], ['Сзади слева','Rear left'],
    ['Слева','Left'], ['Спереди слева','Front left']
  ];
  const errors = {
    busy:['Выход MCC занят. Завершите другую обработку звука.','MCC is busy. Stop other audio processing.'],
    missing:['Не найден виртуальный выход «Наушники MCC».','The virtual MCC Headphones output is unavailable.'],
    route:['Не удалось направить звук на HS6 Pro. Проверьте выход в Windows.','Could not route sound to HS6 Pro. Check the Windows output.'],
    save:['Не удалось сохранить настройки HS6 Pro.','Could not save HS6 Pro settings.'],
    stale:['Подключение изменилось. Проверьте устройство и повторите действие.','Connection changed. Check the device and try again.'],
    detect:['Не удалось определить аудиоустройства HS6 Pro.','Could not detect HS6 Pro audio devices.'],
    playback:['Не удалось получить состояние выхода HS6 Pro.','Could not read the HS6 Pro output status.'],
    microphone:['Не удалось получить состояние микрофона HS6 Pro.','Could not read the HS6 Pro microphone status.'],
    voiceMissing:['Не найден виртуальный вход «Микрофон MCC».','The virtual MCC Microphone input is unavailable.'],
    voiceBusy:['«Микрофон MCC» занят. Отключите обработку голоса в другой программе.','MCC Microphone is busy. Turn off voice processing in the other app.'],
    voiceStart:['Не удалось передать голос с HS6 Pro на «Микрофон MCC». Проверьте доступ к микрофону в Windows.','Could not route voice from HS6 Pro to MCC Microphone. Check microphone access in Windows.'],
    voiceRestore:['Не удалось вернуть прежний микрофон. Выберите его в настройках звука Windows.','Could not restore the previous microphone. Select it in Windows sound settings.'],
    voiceSource:['Не удалось выбрать микрофон для приложений.','Could not select the microphone for apps.'],
    soundSettings:['Не удалось открыть параметры звука Windows.','Could not open Windows sound settings.'],
    voiceSave:['Не удалось сохранить настройки обработки голоса.','Could not save voice processing settings.'],
    voiceUnavailable:['Обработка голоса для HS6 Pro недоступна.','Voice processing is unavailable for HS6 Pro.'],
    volume:['Не удалось изменить громкость или отключить звук.','Could not change the volume or mute state.'],
    audition:['Не удалось воспроизвести тест направлений HS6 Pro.','Could not play the HS6 Pro direction test.'],
    configure:['Не удалось применить настройки звука HS6 Pro.','Could not apply HS6 Pro sound settings.'],
    restore:['Не удалось вернуть предыдущий выход. Выберите его в Windows.','Could not restore the previous output. Select it in Windows.'],
    multiple:['Обнаружено несколько приёмников HS6 Pro. Оставьте один.','Multiple HS6 Pro receivers detected. Keep only one connected.'],
    muted:['Снимите отключение звука перед прослушиванием.','Unmute the headset before listening.'],
    timeout:['Нет ответа от модуля HS6 Pro.','HS6 Pro module did not respond.'],
    failed:['Команда HS6 Pro не выполнена.','HS6 Pro command failed.']
  };
  const driverMessages = {
    setup:['Устанавливаем недостающие драйверы FxSound и VB-CABLE. Подтвердите запрос Windows.',
           'Installing missing FxSound and VB-CABLE drivers. Approve the Windows prompt.'],
    declined:['Установка драйверов FxSound и VB-CABLE отменена.',
              'FxSound and VB-CABLE driver setup was cancelled.'],
    restart:['Перезагрузите Windows, чтобы завершить настройку FxSound и VB-CABLE.',
             'Restart Windows to finish setting up FxSound and VB-CABLE.'],
    failed:['Не удалось настроить драйверы FxSound и VB-CABLE.',
            'Could not set up the FxSound and VB-CABLE drivers.'],
    unavailable:['Установка драйверов FxSound и VB-CABLE недоступна.',
                 'FxSound and VB-CABLE driver setup is unavailable.']
  };
  const canRetryDrivers = s => s?.connected && !!s.token && s.driverRetry === true &&
    (s.driverStatus==='declined' || s.driverStatus==='failed');

  let root = null, page = '', state = null, issue = '', approved = false;
  let active = null, serial = 0, bootAttempts = 0, bootTimer, playbackTimer, editTimer;
  const next = [], pending = key => active?.key === key || next.some(item => item.key === key);
  const find = selector => root.querySelector(selector);
  const each = (selector, action) => root.querySelectorAll(selector).forEach(action);
  const validGains = (a,count=hz.length) => Array.isArray(a) && a.length === count && a.every(v => Number.isFinite(v) && Math.abs(v)<=12);
  const isEditing = () => active?.name === 'eq' || next.some(item => item.name === 'eq');
  let deferredRefresh = false;
  const refresh = () => {
    if (!pending('status')) send('status');
  };
  // The host v1 bridge has replies only. A matching revision reads no audio
  // endpoints. Stop the check when the HS6 page is not being viewed.
  let visibleTimer;
  function watchVisiblePage() {
    clearInterval(visibleTimer);
    if (window.hs6Preview || !root || document.hidden) return;
    visibleTimer=setInterval(()=>{
      if (!root?.isConnected || document.hidden) { clearInterval(visibleTimer); return; }
      if (active || next.length || state?.playing || !Number.isInteger(state?.revision)) return;
      send('status',{revision:state.revision});
    },1000);
  }

  // At most one outstanding command. Coalesce only slider samples, never retry a write.
  function send(name, data = {}, key = name, edit = false) {
    const item = {name, data, key};
    if (edit && next[next.length-1]?.key === key) next[next.length-1] = item;
    else next.push(item);
    clearTimeout(editTimer);
    if (edit) editTimer = setTimeout(pump, 35);
    else pump();
  }
  function pump() {
    if (active || !next.length) return;
    active = next.shift();
    const {name,data} = active;
    const request = active.id = 'hs6-' + (++serial);
    active.timeout = setTimeout(() => complete(request,null,'timeout'), name==='status' ? 1600 : 12000);
    try { bridge.postMessage({command:'moduleCommand', module:moduleId, name, request, data}); }
    catch { complete(request,null,'failed'); }
  }
  function complete(id, answer, error) {
    if (!active || active.id !== id) return;
    const finished = active;
    clearTimeout(active.timeout);
    active = null;
    if (finished.name==='status' && answer?.unchanged===true) {
      if (deferredRefresh) { deferredRefresh=false; refresh(); }
      pump();
      return;
    }
    issue = error || answer?.error || '';
    if (answer) {
      // Do not replay a queued edit or retry against endpoints under replacement.
      for (let i=next.length-1;i>=0;i--) {
        const {name,data}=next[i];
        if (name==='drivers' && (!canRetryDrivers(answer) || data.token!==answer.token) ||
            answer.driverStatus==='setup' && name!=='status' && name!=='stop') next.splice(i,1);
      }
      // Retain pending edits while earlier replies are in flight.
      if (state?.eq && isEditing()) answer.eq = state.eq;
      if (state?.voice && answer.voice && pending('voiceEq')) {
        // The module alone reports whether the microphone is enabled and in use.
        const {boost,noise,gains}=state.voice;
        Object.assign(answer.voice,{boost,noise,gains});
      }
      if (answer.token !== state?.token || (answer.playbackWaiting && !state?.playbackWaiting)) {
        approved = false;
        if (root) hideConsent();
      }
      if (root && answer.processing) hideConsent();
      state = answer;
      showConnection(!!state.connected);
      clearTimeout(bootTimer);
    } else if (finished.name === 'status' && !state && ++bootAttempts < 4) {
      issue = '';
      bootTimer = setTimeout(refresh, 300 * bootAttempts);
    }
    if (!answer && (finished.name !== 'status' || state)) {
      next.length = 0;
      state = null;
      showConnection(null);
    }
    paint();
    clearTimeout(playbackTimer);
    if (page === 'spatial' && state?.playing && !document.hidden)
      playbackTimer = setTimeout(() => {
        if (!pending('status')) send('status',{progress:true});
      }, Math.max(16,Math.min(1510,Number(state.nextEdgeMs)||25)));
    if (finished.name==='status' && deferredRefresh) {
      deferredRefresh=false;
      refresh();
    }
    pump();
  }
  bridge?.addEventListener('message', ({data}) => {
    if (data?.command === 'interfaceLanguage' && data.ok) {
      if (root) render(root.parentNode, page);
      return;
    }
    if (data?.command !== 'moduleResult' || data.module !== moduleId || data.request !== active?.id) return;
    let answer;
    if (data.ok) {
      try { answer = typeof data.result === 'string' ? JSON.parse(data.result) : data.result; }
      catch { /* Treat invalid payloads like a failed command. */ }
    }
    if (answer?.unchanged===true && active.name==='status' && Number.isInteger(active.data.revision)) complete(data.request,answer,'');
    else if (typeof answer?.connected !== 'boolean') complete(data.request,null,'failed');
    else complete(data.request,answer,'');
  });
  window.addEventListener('hs6-refresh', () => {
    if (active?.name==='status') deferredRefresh=true;
    else refresh();
  });
  window.addEventListener('focus', () => { if (root && !document.hidden) refresh(); });
  document.addEventListener('visibilitychange', () => {
    watchVisiblePage();
    if (document.hidden) stopAudition();
    else refresh();
  });

  function overview() {
    const controls = [
      [68,t('Колесо громкости','Volume wheel'),t('Регулировка громкости','Adjust the volume')],
      [158,t('Кнопка MODE','MODE button'),t('Нажатие меняет пресет, удержание — подключение','Press to switch presets, hold to pair')],
      [232,t('Кнопка C','C button'),t('Включение и отключение микрофона','Mute or unmute the microphone')],
      [300,t('Питание','Power'),t('Включение гарнитуры и управление вызовами','Power and call controls')],
      [370,'USB‑C',t('Зарядка гарнитуры','Charge the headset')],
      [442,t('Разъём микрофона','Microphone jack'),t('Подключение съёмного микрофона','Connect the removable microphone')]
    ];
    return `<section id="hs6DevicePage" class="card medved-device-showcase" aria-labelledby="hs6-guide-title">
      <div class="medved-device-portrait"></div>
      <div class="medved-device-details">
        <h3 id="hs6-guide-title">Dark Project HS6 Pro</h3>
        <svg class="hs6-guide-map" viewBox="0 0 482 85" role="img" aria-label="${t('Управление на левой чашке','Left earcup controls')}">
          <path class="hs6-map-shell" d="M9 33Q17 14 39 13H424Q451 13 472 30L476 41Q446 52 411 51H54Q29 51 9 44Z"/>
          <path class="hs6-map-seam" d="M17 49Q32 57 53 57H413Q446 56 471 47"/>
          <g class="hs6-map-control">
            <rect x="26" y="20" width="84" height="24" rx="11"/>
            <rect x="133" y="22" width="50" height="20" rx="10"/>
            <rect x="207" y="22" width="50" height="20" rx="10"/>
            <circle cx="300" cy="32" r="10"/>
            <rect x="356" y="27" width="28" height="10" rx="4"/>
            <circle cx="442" cy="32" r="10"/><circle cx="442" cy="32" r="6"/>
          </g>
          <path class="hs6-map-symbol" d="M41 25V39M50 25V39M59 25V39M68 25V39M77 25V39M86 25V39M95 25V39M300 26V32M297 28A5 5 0 1 0 303 28M361 32H379"/>
          <text class="hs6-map-mode" x="158" y="32">MODE</text>
          <text class="hs6-map-mode" x="232" y="32">C</text>
          ${controls.map(([x],i) => `
            <path class="hs6-map-leader" d="M${x} 39V62"/>
            <circle class="hs6-map-marker" cx="${x}" cy="70" r="9"/>
            <text class="hs6-map-number" x="${x}" y="70">${i + 1}</text>`).join('')}
        </svg>
        <dl class="hs6-guide-legend">
          ${controls.map(([,label,description],i) => `
            <div class="hs6-guide-item">
              <dt><span class="hs6-guide-index">${i + 1}</span>${label}</dt>
              <dd>${description}</dd>
            </div>`).join('')}
        </dl>
      </div>
    </section>`;
  }
  function bindOverview() {
    const portrait=find('.medved-device-portrait');
    portrait.append(document.getElementById('hs6-artwork').content.cloneNode(true));
    if (en()) portrait.querySelector('desc').textContent='Headset with a removable boom microphone on the left earcup.';
  }

  function volume(mic) {
    const target=mic?'input':'output';
    const title=mic?t('Микрофон (HS6 Pro)','Microphone (HS6 Pro)'):t('Воспроизведение','Playback');
    const level=mic?t('Уровень микрофона','Microphone level'):t('Громкость наушников','Headphone volume');
    const symbol = target === 'output'
      ? '<path d="M3 9h4l5-4v14l-5-4H3z"/><path class="hs6-sound-waves" d="M15.5 8.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"/>'
      : '<rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 11a6 6 0 0 0 12 0m-6 6v4m-3 0h6"/>';
    return `<section class="card hs6-endpoint" data-target="${target}" aria-labelledby="hs6-${target}-title">
      <div class="hs6-identity"><div class="hs6-title-line"><h3 id="hs6-${target}-title">${title}</h3>
        <span class="hs6-connected" data-status role="status"><span></span></span></div>
        ${target === 'output' ? '<p class="hs6-name" data-name></p>' : ''}</div>
      <input id="hs6-level" data-level type="range" min="0" max="100" step="1" aria-label="${level}" title="${level}" disabled>
      <output for="hs6-level" data-level-value></output>
      <button type="button" class="btn" data-mute aria-pressed="false"
        aria-label="${title}" disabled>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">${symbol}<path class="hs6-mute-slash" d="m3 3 18 18"/></svg></button>
    </section>`;
  }
  function toggle(key,label) {
    return `<button type="button" class="hs6-system-toggle" role="switch" aria-checked="false" disabled data-toggle="${key}">
      <span>${label}</span><span class="switch" aria-hidden="true"></span></button>`;
  }
  function processing(spatial=false) {
    const label=spatial ? t('3D-звук для игр, фильмов и музыки','3D audio for games, movies, and music') :
      t('Включить обработку звука на HS6 Pro','Enable audio processing on HS6 Pro');
    return `<div class="hs6-system">${toggle(spatial?'spatial':'processing',label)}
      <p class="hs6-status" data-system-status role="status" hidden></p>
      <div class="hs6-consent" role="group" hidden>
        <p>${t('Windows переключит звук на «Наушники MCC». После отключения обработки вернётся прежний выход, если он ещё доступен и вы не выбрали другой.',
               'Windows will route audio through MCC Headphones. Turning processing off restores the previous output if it is available and you have not selected another one.')}</p>
        ${window.hs6Preview ? `<p>${t('Перед проверкой закройте основной Центр управления через меню в трее.',
                                'Before testing, exit the main Control Center from the system tray.')}</p>` : ''}
        <div class="hs6-actions"><button class="hs6-btn hs6-primary" data-accept>${t('Включить','Enable')}</button>
        <button class="hs6-btn" data-cancel>${t('Отмена','Cancel')}</button></div>
      </div></div>`;
  }
  function bands(frequencies) {
    return frequencies.map((v,i) => {
      const label=v>=1000 ? (v/1000)+t(' кГц',' kHz') : v+t(' Гц',' Hz');
      return `<div class="hs6-band"><output for="hs6-f${i}">—</output>
        <div class="hs6-track"><input id="hs6-f${i}" type="range" min="-12" max="12" step="0.1" data-band="${i}"
          aria-orientation="vertical" aria-label="${label}" disabled></div><label for="hs6-f${i}">${label}</label></div>`;
    }).join('');
  }
  function microphone() {
    return `<div id="hs6Page" class="hs6-microphone">${volume(true)}
      <section class="card hs6-wide">
        <div class="hs6-voice-controls">
          ${toggle('voice',t('Обработка голоса','Voice processing'))}
          <p role="status" class="hs6-status" data-voice-status></p>
          <div class="hs6-mic-source">
            <label for="hs6-mic-source">${t('Микрофон для приложений','Microphone for apps')}</label>
            <select class="field" id="hs6-mic-source" data-mic-source disabled>
              <option value="" disabled selected>${t('Источник HS6 Pro не подтверждён','HS6 Pro source unconfirmed')}</option>
              <option value="direct">${t('HS6 Pro — без обработки','HS6 Pro — direct')}</option>
              <option value="processed">${t('HS6 Pro — с обработкой','HS6 Pro — processed')}</option>
            </select>
          </div>
          <div class="hs6-mic-controls">
            <label for="hs6-boost">${t('Усиление голоса','Voice boost')}</label>
            <input id="hs6-boost" data-mic-boost type="range" min="0" max="24" step="1" disabled>
            <output for="hs6-boost">—</output>
          </div>
          <div class="hs6-mic-actions">
            <label class="hs6-mic-noise"><input type="checkbox" data-mic-noise disabled> ${t('Автоматическое шумоподавление','Automatic noise reduction')}</label>
            <button type="button" class="btn" data-voice-reset disabled aria-label="${t('Сбросить эквалайзер микрофона','Reset microphone EQ')}">${t('Сбросить','Reset')}</button>
          </div>
        </div>
        <h3>${t('Эквалайзер микрофона','Microphone EQ')}</h3>
        <div class="hs6-bands">${bands(voiceHz)}</div>
      </section></div>`;
  }
  function sound() {
    return `<div id="hs6Page">${volume(false)}
      <section class="card hs6-equalizer hs6-wide" aria-labelledby="hs6-eq-title">
        <div class="hs6-card-head"><h3 id="hs6-eq-title">${t('Эквалайзер','Equalizer')}</h3></div>
        ${processing()}
        <div class="choice hs6-presets" role="group" aria-label="${t('Пресет эквалайзера','Equalizer preset')}">
          ${Object.entries(presets).map(([id,name]) => `<button type="button" class="btn" data-preset="${id}" aria-pressed="false" disabled>${t(...name)}</button>`).join('')}
        </div>
        <div class="hs6-bands">${bands(hz)}</div>
        <div class="hs6-save-row"><button type="button" class="btn" data-reset disabled>${t('Сбросить пресет','Reset preset')}</button></div>
      </section>
      <div class="hs6-windows hs6-wide"><button type="button" class="btn" data-sound-settings>${t('Параметры звука Windows','Windows sound settings')}</button></div>
    </div>`;
  }
  function surround() {
    return `<section class="card" id="hs6Spatial">${processing(true)}
      <section class="hs6-directions" aria-labelledby="hs6-dir-title"><h3 id="hs6-dir-title">${t('Проверка направлений','Direction test')}</h3>
        <svg width="0" height="0" class="hs6-map-speaker-def" aria-hidden="true" focusable="false"><defs>
          <symbol id="hs6-map-speaker" viewBox="0 0 32 40">
            <rect x="4" y="2" width="24" height="34" rx="4" fill="var(--app-surface-inset)" stroke="currentColor" stroke-width="1.7"/>
            <circle cx="16" cy="10" r="3" fill="none" stroke="currentColor" stroke-width="1.5"/>
            <circle cx="16" cy="24" r="8" fill="none" stroke="currentColor" stroke-width="1.7"/>
            <circle cx="16" cy="24" r="4" fill="currentColor"/>
            <path d="M8 38h4m8 0h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
          </symbol></defs></svg>
        <div class="hs6-position-map" role="group" aria-labelledby="hs6-dir-title">
          ${[7,0,1,2,3,4,5,6].map((id,i)=>`<button type="button" class="btn" data-dir="${id}" data-position="${i}" disabled><svg aria-hidden="true" focusable="false" viewBox="0 0 32 40"><use href="#hs6-map-speaker"/></svg><span>${t(...directions[id])}</span></button>`).join('')}
          <div class="hs6-listener" aria-label="${t('Слушатель, лицом вперёд','Listener facing forward')}" role="img"><svg viewBox="0 0 48 48" aria-hidden="true" focusable="false"><path d="m20 9 4-5 4 5" fill="currentColor"/><g fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M11 28v-4a13 13 0 0 1 26 0v4M14 42c1-5 6-7 10-7s9 2 10 7"/><path d="M17 25c0 5 3 8 7 8s7-3 7-8v-2a7 7 0 0 0-14 0z"/><rect x="9" y="24" width="5" height="9" rx="2"/><rect x="34" y="24" width="5" height="9" rx="2"/></g></svg></div>
        </div><div class="hs6-check-actions">
        <button type="button" class="btn" data-cycle title="${t('Три круга по восьми направлениям, 48 секунд','Three cycles through eight directions, 48 seconds')}" disabled><svg aria-hidden="true" focusable="false" viewBox="0 0 16 16"><path d="M3 2.5a.7.7 0 0 1 1.1-.6l9 5.5a.7.7 0 0 1 0 1.2l-9 5.5a.7.7 0 0 1-1.1-.6z"/></svg>${t('Автопроигрывание','Autoplay')}</button>
        <button type="button" class="btn" data-stop-listen hidden><svg aria-hidden="true" focusable="false" viewBox="0 0 16 16"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/></svg>${t('Остановить','Stop')}</button>
        <span data-listen-status role="status"></span></div></section></section>`;
  }

  function paintDb(el,output,db) {
    el.disabled=db==null;
    el.value=db??0;
    const value=el.disabled ? '—' : (db>0?'+':'')+db.toFixed(1).replace('.',en()?'.':',').replace('-','−')+t(' дБ',' dB');
    output.textContent=value;
    el.setAttribute('aria-valuetext',value);
  }
  function paintBands(gains) {
    each('[data-band]',el => {
      paintDb(el,el.closest('.hs6-band').querySelector('output'),gains?.[+el.dataset.band]);
      el.title=el.getAttribute('aria-label')+' · '+el.getAttribute('aria-valuetext');
    });
  }
  function paintVoice(ready) {
    const voice=state?.voice, enabled=!!(voice?.enabled || voice?.waiting), busy=pending('voice') || pending('voiceSource');
    const loaded=validGains(voice?.gains,voiceHz.length) && Number.isFinite(voice.boost) && typeof voice.noise==='boolean';
    const route=find('[data-toggle="voice"]');
    route.disabled=busy || (!enabled && (!ready || !loaded));
    showToggle(route,enabled,busy);
    const source=find('[data-mic-source]');
    source.disabled=busy || !ready || !loaded;
    source.value=voice?.source==='direct'||voice?.source==='processed' ? voice.source : '';
    const status=find('[data-voice-status]');
    status.textContent=busy ? t('Переключение микрофона…','Switching microphone…') :
      !state ? t('Чтение настроек…','Reading settings…') :
      !loaded ? t(...errors.voiceUnavailable) :
      voice.waiting ? t('Ожидание доступности микрофона MCC','Waiting for MCC Microphone') :
      !enabled ? t('Выключена','Off') :
      voice.active ? t('Включена · микрофон используется','On · microphone in use') :
      t('Включена · ожидание приложения','On · waiting for an app');
    const noise=find('[data-mic-noise]'), boost=find('#hs6-boost');
    noise.disabled=!loaded;
    noise.checked=!!voice?.noise;
    paintDb(boost,boost.nextElementSibling,loaded?voice.boost:null);
    find('[data-voice-reset]').disabled=!loaded || voice.gains.every(v=>v===0);
    paintBands(loaded?voice.gains:null);
  }
  function paint() {
    if (!root) return;
    paintTab();
    const setup=pending('drivers') || state?.driverStatus==='setup';
    const key=setup?'setup':state?.driverStatus;
    const message=Array.isArray(driverMessages[key]) ? t(...driverMessages[key]) : '';
    const banner=find('.hs6-drivers'), retry=find('[data-driver-retry]');
    banner.hidden=!message;
    banner.dataset.driverStatus=message?key:'';
    banner.querySelector('span').textContent=message;
    retry.hidden=retry.disabled=setup || !canRetryDrivers(state);
    each('[data-accept],[data-sound-settings]',el=>el.disabled=setup);
    if (setup) {
      approved=false;
      hideConsent();
      each('[data-toggle],[data-mic-source],[data-mic-boost],[data-mic-noise],[data-voice-reset],'+
           '[data-band],[data-preset],[data-reset],[data-level],[data-mute],[data-dir],[data-cycle]',
           el=>el.disabled=true);
    }
  }
  function paintTab() {
    const mic=page==='mic', endpoint=mic?'mic':'playback', channel=state?.[endpoint];
    const side=page==='device'?null:(mic?state?.micIssue:state?.playbackIssue);
    const code=issue || side?.code, detail=issue?(state?.detail || ''):(side?.info || '');
    const problem=code ? t(...(errors[code] || errors.failed))+(detail?' '+detail:'') :
      !state ? t('Определение устройства…','Detecting device…') :
      !state.connected ? t('Подключите USB-приёмник HS6 Pro.','Connect the HS6 Pro USB receiver.') :
      page!=='device' && !channel ? (mic ? t('Микрофон HS6 Pro недоступен.','HS6 Pro microphone is unavailable.') :
        t('Выход HS6 Pro недоступен.','HS6 Pro playback is unavailable.')) : '';
    find('.hs6-alert').hidden=!problem;
    find('.hs6-alert span').textContent=problem;
    find('[data-refresh]').disabled=pending('status');
    if (page==='device') return;

    const ready=!!state?.connected && !!channel && !!(mic?state.micToken:state.token);
    if (page!=='spatial') paintVolume(mic,ready,channel,endpoint);
    if (mic) return paintVoice(ready);

    const eq=state?.eq, loaded=validGains(eq?.gains), spatial=page==='spatial';
    const route=find('[data-toggle]'), busy=pending('processing');
    route.disabled=busy || (spatial ? !loaded || !ready : !ready && !state?.processing);
    showToggle(route,!!state?.processing && (!spatial || !!eq?.spatial),busy);
    const status=find('[data-system-status]');
    status.textContent=!state ? t('Чтение состояния…','Reading status…') :
      busy && spatial ? t('Переключение 3D-звука…','Switching 3D audio…') :
      ready && !problem && !busy && !state.processing && state.playbackWaiting ?
        t('Обработка приостановлена. В Windows выбран другой выход или «Наушники MCC» заняты.',
          'Processing is paused. Windows is using another output or MCC Headphones is busy.') : '';
    status.hidden=!status.textContent;
    if (spatial) return paintAudition(ready,channel?.muted);

    const factory=eq?.factory?.[eq.preset];
    find('[data-reset]').disabled=!loaded || !validGains(factory) || eq.gains.every((v,i)=>v===factory[i]);
    each('[data-preset]',el => {
      el.disabled=!loaded || !validGains(eq.profiles?.[el.dataset.preset]);
      const selected=loaded && el.dataset.preset===eq.preset;
      el.classList.toggle('active',selected);
      el.setAttribute('aria-pressed',String(selected));
    });
    paintBands(loaded?eq.gains:null);
  }
  function showToggle(route,enabled,busy) {
    route.setAttribute('aria-checked',String(enabled));
    route.setAttribute('aria-busy',String(busy));
    route.querySelector('.switch').classList.toggle('on',enabled);
  }
  function paintVolume(mic,ready,channel,endpoint) {
    const status=find('[data-status]');
    status.title=ready ? t('Подключено','Connected') : state ? t('Недоступно','Unavailable') : t('Поиск…','Searching…');
    status.firstElementChild.textContent=status.title;
    status.classList.toggle('on',ready);
    if (!mic) {
      const name=find('[data-name]');
      name.textContent=ready ? channel.name || 'Dark Project HS6 Pro' : state ? t('Выход HS6 Pro недоступен в Windows.','HS6 Pro output is unavailable in Windows.') : '';
      name.title=name.textContent;
    }
    const level=find('#hs6-level'), mute=find('[data-mute]');
    level.disabled=!ready;
    if (!ready || !pending('level-'+endpoint) && !level.matches(':active')) {
      level.value=ready ? channel.level : 0;
      find('[data-level-value]').textContent=ready ? channel.level+' %' : '—';
    }
    const off=ready && !!channel.muted;
    mute.disabled=!ready || pending('mute');
    mute.title=mic ? (off ? t('Включить микрофон','Unmute microphone') : t('Выключить микрофон','Mute microphone')) :
      (off ? t('Включить звук','Unmute') : t('Без звука','Mute'));
    mute.setAttribute('aria-label',mute.title);
    mute.setAttribute('aria-pressed',String(off));
    mute.classList.toggle('active',off);
  }
  let auditionOrigin=null;
  function paintAudition(ready,muted) {
    const playing=!!state?.playing || pending('audition');
    const index=playing?state?.direction:-1;
    const stop=find('[data-stop-listen]'),cycle=find('[data-cycle]');
    const unavailable=!ready || muted || pending('stop');
    each('[data-dir]',el => {
      el.disabled=playing || unavailable;
      const current=Number(el.dataset.dir)===index;
      el.classList.toggle('sounding',current);
      if (current) el.setAttribute('aria-current','true');
      else el.removeAttribute('aria-current');
    });
    cycle.disabled=unavailable;
    cycle.hidden=playing;
    if (!playing && document.activeElement===stop && auditionOrigin?.isConnected && !auditionOrigin.disabled)
      auditionOrigin.focus({preventScroll:true});
    stop.hidden=!playing;
    stop.disabled=pending('stop');
    const mode=state?.processing && state.eq?.spatial ? '3D' : t('Стерео','Stereo');
    find('[data-listen-status]').textContent=playing ? (directions[index] ? mode+' · '+t(...directions[index]) : mode) :
      muted ? t('Звук выключен','Muted') : '';
  }

  function hideConsent() {
    const element=find('.hs6-consent');
    if (element) element.hidden=true;
  }
  function changeEq(fields, slider=false) {
    const eq=state.eq;
    Object.assign(eq,fields);
    eq.profiles[eq.preset]=eq.gains.slice();
    const {preset,spatial,depth}=eq;
    send('eq',{preset,gains:eq.gains.slice(),spatial,depth},'eq-'+preset,slider);
    paint();
  }
  function changeVoice(fields, slider=false) {
    const {boost,noise,gains}=Object.assign(state.voice,fields);
    send('voiceEq',{boost,noise,gains:gains.slice()},'voiceEq',slider);
    paint();
  }
  function bindBands(field,change) {
    each('[data-band]', el => {
      el.oninput=() => {
        const gains=state[field].gains.slice();
        gains[+el.dataset.band]=+el.value;
        change({gains},true);
      };
      el.onchange=pump;
    });
  }
  function bindVoice() {
    const route=find('[data-toggle="voice"]'), boost=find('#hs6-boost');
    const source=find('[data-mic-source]');
    source.onchange=() => {
      if (!source.disabled && (source.value==='direct'||source.value==='processed'))
        send('voiceSource',{token:state.micToken,source:source.value});
      paint();
    };
    route.onclick=() => {
      send('voice',{token:state.micToken,enabled:!(state.voice.enabled || state.voice.waiting)});
      paint();
    };
    boost.oninput=() => changeVoice({boost:+boost.value},true);
    boost.onchange=pump;
    find('[data-mic-noise]').onchange=event => changeVoice({noise:event.target.checked});
    find('[data-voice-reset]').onclick=() => changeVoice({gains:voiceHz.map(()=>0)});
    bindBands('voice',changeVoice);
  }
  function requestProcessing(enabled) {
    hideConsent();
    send('processing',{token:state.token,enabled,spatial:page==='spatial'?true:undefined});
    paint();
  }
  function stopAudition() {
    clearTimeout(playbackTimer);
    if ((state?.playing || pending('audition')) && !pending('stop')) send('stop');
  }
  function bindVolume() {
    const endpoint=page==='mic'?'mic':'playback';
    const controlToken=()=>endpoint==='mic'?state.micToken:state.token;
    const level=find('#hs6-level'), mute=find('[data-mute]');
    level.oninput=() => {
      level.nextElementSibling.textContent=level.value+' %';
      send('level',{token:controlToken(),endpoint,level:+level.value},'level-'+endpoint,true);
    };
    level.onchange=() => { pump(); paint(); };
    mute.onclick=() => {
      send('mute',{token:controlToken(),endpoint,muted:!state[endpoint].muted});
      paint();
    };
  }
  function bindControls() {
    if (page!=='spatial') bindVolume();
    if (page==='mic') return bindVoice();
    const spatial=page==='spatial';
    const route=find(spatial?'[data-toggle="spatial"]':'[data-toggle="processing"]');
    route.onclick=() => {
      if (spatial && state.processing) return changeEq({spatial:!state.eq.spatial});
      if (state.processing || approved) requestProcessing(!state.processing);
      else {
        find('.hs6-consent').hidden=false;
        find('[data-cancel]').focus();
      }
    };
    find('[data-cancel]').onclick=() => { hideConsent(); route.focus(); };
    find('[data-accept]').onclick=() => { approved=true; requestProcessing(true); };
    if (page==='sound') {
      each('[data-preset]', el => el.onclick=() => {
        const preset=el.dataset.preset;
        changeEq({preset,gains:state.eq.profiles[preset].slice()});
      });
      find('[data-reset]').onclick=() => changeEq({gains:state.eq.factory[state.eq.preset].slice()});
      bindBands('eq',changeEq);
      find('[data-sound-settings]').onclick=() => send('soundSettings');
    } else {
      const stop=find('[data-stop-listen]');
      function play(button,direction) {
        auditionOrigin=button;
        const focused=document.activeElement===button;
        send('audition',{token:state.token,direction});
        paint();
        if (focused && !stop.hidden) stop.focus({preventScroll:true});
      }
      each('[data-dir]',el => el.onclick=() => play(el,+el.dataset.dir));
      const cycle=find('[data-cycle]');
      cycle.onclick=() => play(cycle,8);
      stop.onclick=() => { stopAudition(); paint(); };
    }
  }
  function leave() {
    clearInterval(visibleTimer);
    if (page==='spatial') stopAudition();
    auditionOrigin=null;
    root=null;
    page='';
  }
  function render(body,key) {
    page=key;
    root=document.createElement('div');
    root.className=window.hs6Preview?'hs6-root hs6-preview':'hs6-root';
    root.setAttribute('translate','no');
    root.innerHTML=`<div class="hs6-drivers hs6-row" hidden><span role="status"></span>
      <button type="button" class="hs6-btn" data-driver-retry hidden disabled>${t('Повторить настройку','Retry setup')}</button></div>
      <div class="hs6-alert hs6-row" hidden><span role="status"></span>
      <button class="hs6-btn" data-refresh>${t('Обновить','Refresh')}</button></div>` +
      ({device:overview,sound,mic:microphone,spatial:surround})[key]();
    body.replaceChildren(root);
    const container=body.closest('.view-page');
    if (container) container.scrollTop=0;
    find('[data-refresh]').onclick=refresh;
    find('[data-driver-retry]').onclick=()=>{
      if (!canRetryDrivers(state) || pending('drivers')) return;
      send('drivers',{token:state.token});
      paint();
    };
    if (key==='device') bindOverview(); else bindControls();
    watchVisiblePage();
    paint();
    refresh();
  }
  const reportConnection=window.medvedDeviceNavigation.registerModule({
    label:navLabel('Наушники','Headphones'),
    views:[['device','Устройство','Device'],['sound','Звук','Sound'],['mic','Микрофон','Microphone'],
           ['spatial','3D-звук','3D audio']].map(([key,ru,english]) => ({
      title:navLabel(ru,english),render:body=>render(body,key),leave
    }))
  });
  const selector=document.querySelector('[data-device-target="module:hs6-pro"]');
  if(selector && !selector.querySelector('.device-selector-icon')){
    selector.insertAdjacentHTML('afterbegin','<span class="device-selector-icon"><svg aria-hidden="true" focusable="false" viewBox="0 0 32 24"><path d="M6.5 15v-2.7a9.5 9.5 0 0 1 19 0V15"/><rect x="5.75" y="12" width="5.75" height="9.25" rx="2.25"/><rect x="20.5" y="12" width="5.75" height="9.25" rx="2.25"/><path d="M23 21q-1 2-7 1.5h-2"/></svg></span>');
  }
  function showConnection(connected){
    reportConnection(connected);
    if (!selector || connected==null) return;
    const status=connected?t('Подключены','Connected'):t('Не подключены','Not connected');
    const label=selector.querySelector('[data-device-status]');
    if (label && label.textContent!==status) label.textContent=status;
    selector.title=[t('Наушники','Headphones'),'HS6 Pro',status].join(' · ');
    selector.setAttribute('aria-label',selector.title);
  }
  setTimeout(refresh,100);
})();

