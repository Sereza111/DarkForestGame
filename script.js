// script.js — Memento Mori: Gothic Match-3 (Canvas + GSAP + Howler)
// Атмосфера: монохром (серебро/золото как акцент), мягкие свечения, частицы «пепла», мистические круги

class GothicMatch3 {
  constructor() {
    // Canvas
    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');

    // Размеры полотна и сетки
    this.canvas.width = 640;
    this.canvas.height = 640;
    this.gridSize = 8;
    this.cellSize = 70;
    this.cellGap = 6;

    // Центрируем игровое поле
    const boardPixelSize = this.gridSize * (this.cellSize + this.cellGap) + this.cellGap;
    this.boardOriginX = Math.floor((this.canvas.width - boardPixelSize) / 2);
    this.boardOriginY = Math.floor((this.canvas.height - boardPixelSize) / 2);

    // Состояние
    this.board = [];            // 2D-массив ячеек
    this.selected = null;       // {x,y}
    this.animating = false;
    this.cascadeLock = false;
    this.lastSwap = null;
    this.pendingSpecialSwap = null; // e.g., { type: 'rainbow', clearChar: '☠' }
    this.hint = null;               // {a:{x,y}, b:{x,y}}
    this.idleSeconds = 0;

    // Статистика/прогресс
    this.score = 0;             // Anima
    this.level = 1;             // Mysterium
    this.combo = 0;             // Virtus
    this.timer = 300;           // Tempus (сек)

    // Эффекты
    this.particles = [];
    this.ripples = [];
    this.overlays = []; // накладки клетки: { type:'ice', hp:number }
    this.boosters = { extraMoves: 0, randomBombs: 0 };
    this.waitingStart = false;
    // Эффекты/анимации
    this.beams = [];
    this.floaters = [];
    this.shake = { power: 0, life: 0, maxLife: 0 };
    this.ritualReadyAt = { skull: 0, cross: 0, eye: 0 };
    this._lockSince = 0; // таймстемп начала блокировки для авто‑разблокировки
    this._unlockTimer = null; // таймер раннего авто‑разблокирования

    // I18n + drag state
    this.lang = 'ru';
    this.i18n = {
      en: {
        moves: 'moves',
        already_claimed: 'You already claimed today.',
        booster_5_moves: '➕5 moves',
        booster_2_bombs: '💣 2 bombs',
        booster_striped: '≡ striped',
        booster_rainbow: '✶ rainbow'
      },
      ru: {
        moves: 'ходов',
        already_claimed: 'Сегодня уже получено.',
        booster_5_moves: '➕5 ходов',
        booster_2_bombs: '💣 2 бомбы',
        booster_striped: '≡ полосатая',
        booster_rainbow: '✶ радуга'
      }
    };
    this.t = (key) => {
      try {
        return (this.i18n?.[this.lang]?.[key]) || (this.i18n?.ru?.[key]) || key;
      } catch {
        return key;
      }
    };
    this.drag = { active: false, startPos: null, startPx: 0, startPy: 0 };

    // Палитра символов — нейтральные иконки (без темных смыслов)
    this.symbols = [
      { char: '⭐', name: 'star',  color: '#e8e8e8' },
      { char: '🔷', name: 'gem',   color: '#63b3ff' },
      { char: '⚡', name: 'bolt',  color: '#d4af37' },
      { char: '🧩', name: 'puzzle', color: '#c9b07e' },
      { char: '🔍', name: 'search', color: '#bdbdbd' },
      { char: '💎', name: 'crystal', color: '#b0b0b0' },
      { char: '🔑', name: 'key',    color: '#d4af37' }
    ];

    // Звук
    this.initAudio();

    // Fallback анимаций, если GSAP не доступен (например, CSP в Яндекс Играх)
    this.initAnimFallbacks();

    // Игра
    this.initGame();
    this.initEvents();
    this.startLoop();
    // Таймер запустим только после GameReady/старта уровня
    this.startIdleWatcher();

    // Яндекс Игры SDK
    this.yg = null;
    this.player = null;
    this.cloud = { bestAnima: 0, dailyDate: null, sfxVolume: 0.8 };
    this.isGameReady = false;
    this.initYandexGamesSDK();

    // Реклама/частота
    this._lastInterstitialAt = 0;
    this._interstitialCooldownMs = 120000; // 2 минуты

    // Уровни/цели
    this.levelIndex = 1; // начинается с 1
    this.moves = 30;
    this.goals = null; // { type:'collect', targets: { '☠': n, '✞': m, ... } }
    this.starsThresholds = { three: 0.9, two: 0.7 }; // доля выполненных целей/остаток ходов
    this.progress = {}; // фактически собранные
    this.initLevels();
    this.applyLevelConfig();
    this.renderGoals();
    // PixiJS VFX
    this.initVFX();
  }

  onGameReady() {
    if (this.isGameReady) return;
    this.isGameReady = true;
    try {
      const blocker = document.getElementById('start-blocker');
      if (blocker) blocker.style.display = 'none';
    } catch {}
    // Показать предпросмотр уровня и дождаться нажатия «Начать»
    try { this.openPrelevel(); } catch {}
  }

  initAnimFallbacks() {
    try {
      if (typeof window.gsap === 'undefined') {
        const immediateTo = (target, vars) => {
          const tween = {
            eventCallback: (event, cb) => {
              if (event === 'onComplete' && typeof cb === 'function') {
                setTimeout(cb, 0);
              }
            }
          };
          // Клонируем без служебных полей
          const { duration, ease, onComplete, ...rest } = vars || {};
          setTimeout(() => {
            try {
              if (target && rest) {
                for (const key in rest) {
                  if (Object.prototype.hasOwnProperty.call(rest, key)) {
                    target[key] = rest[key];
                  }
                }
              }
              if (typeof onComplete === 'function') onComplete();
            } catch {}
          }, 0);
          return tween;
        };
        window.gsap = { to: immediateTo };
      }
    } catch {}
  }
  initVFX() {
    try {
      const host = document.getElementById('vfx-overlay');
      if (!host || !window.PIXI) return;
      this.pixiApp = new PIXI.Application({
        width: this.canvas.width,
        height: this.canvas.height,
        backgroundAlpha: 0,
        antialias: true
      });
      host.appendChild(this.pixiApp.view);
      this.vfxContainer = new PIXI.Container();
      this.pixiApp.stage.addChild(this.vfxContainer);
      // Поддержка ресайза: подгоняем реальное разрешение под текущий размер CSS
      const resizePixi = () => {
        const r = this.canvas.getBoundingClientRect();
        const cs = getComputedStyle(this.canvas);
        const bl = parseFloat(cs.borderLeftWidth) || 0;
        const bt = parseFloat(cs.borderTopWidth) || 0;
        const br = parseFloat(cs.borderRightWidth) || 0;
        const bb = parseFloat(cs.borderBottomWidth) || 0;
        const w = Math.max(1, r.width - bl - br);
        const h = Math.max(1, r.height - bt - bb);
        this.pixiApp.renderer.resize(this.canvas.width, this.canvas.height);
        // Визуальное растяжение синхронизируется через CSS (см. style.css)
      };
      window.addEventListener('resize', resizePixi);
      resizePixi();
    } catch {}
  }


  // ---------- ИНИЦИАЛИЗАЦИЯ ----------

  initAudio() {
    // Фолбэки, если Howler не загрузился
    try {
      if (typeof Howl === 'undefined') {
        window.Howl = function() { return { play: () => {} }; };
      }
      if (typeof Howler === 'undefined') {
        window.Howler = { volume: () => {} };
      }
    } catch {}

    // Лёгкие короткие звуки (data URI-заглушки)
    this.sounds = {
      select: new Howl({
        src: ['data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvWkeAS2W1/LNczMKHm/A7+OZEBE='],
        volume: 0.15
      }),
      swap: new Howl({
        src: ['data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvWkeAS2W1/LNczMKHm/A7+OZEBE='],
        volume: 0.18
      }),
      match: new Howl({
        src: ['data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvWkeAS2W1/LNczMKHm/A7+OZEBE='],
        volume: 0.22
      }),
      ritual: new Howl({
        src: ['data:audio/wav;base64,UklGRnoGAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQoGAACBhYqFbF1fdJivrJBhNjVgodDbq2EcBj+a2/LDciUFLIHO8tiJNwgZaLvt559NEAxQp+PwtmMcBjiR1/LMeSwFJHfH8N2QQAoUXrTp66hVFApGn+DyvWkeAS2W1/LNczMKHm/A7+OZEBE='],
        volume: 0.25
      })
    };
    // Фоновая музыка (короткий луп заглушка)
    try {
      this.music = new Howl({
        src: ['data:audio/wav;base64,UklGRl4AAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='],
        loop: true,
        volume: 0.2
      });
    } catch {}
    // Применяем сохранённую громкость
    try {
      const v = Number(localStorage.getItem('sfxVolume') || 0.8);
      Howler.volume(isNaN(v) ? 0.8 : v);
    } catch {
      Howler.volume(0.8);
    }
  }

  async initYandexGamesSDK() {
    try {
      if (!window.YaGames) {
        // Фолбэк без SDK: короткая задержка и готово
        setTimeout(() => this.onGameReady(), 200);
        return;
      }
      this.yg = await YaGames.init();
      // SDK language auto-detection
      try {
        const sdkLang = (this.yg.environment?.i18n?.lang || this.yg.environment?.browser?.lang || this.yg.environment?.user?.lang || '').toLowerCase();
        const lng = sdkLang.startsWith('en') ? 'en' : 'ru';
        this.lang = lng;
        try { localStorage.setItem('mm_lang', lng); } catch {}
        const sel = document.getElementById('lang-select');
        if (sel) { sel.value = lng; sel.dispatchEvent(new Event('change')); }
      } catch {}
      // Авторизация игрока (без всплывающих модалок — тихая попытка)
      try {
        this.player = await this.yg.getPlayer({ scopes: false });
      } catch {
        this.player = null;
      }
      // Загрузка сохранений
      if (this.player) {
        const data = await this.player.getData(['bestAnima', 'dailyDate', 'sfxVolume', 'mm_levelIndex', 'mm_stars']);
        if (data) {
          this.cloud.bestAnima = Number(data.bestAnima || 0) || 0;
          this.cloud.dailyDate = data.dailyDate || null;
          this.cloud.sfxVolume = Number(data.sfxVolume || 0.8) || 0.8;
          const cloudLevel = Number(data.mm_levelIndex || 1) || 1;
          // Применим громкость и локальные зеркала
          Howler.volume(this.cloud.sfxVolume);
          try {
            localStorage.setItem('bestAnima', String(this.cloud.bestAnima));
            if (this.cloud.dailyDate) localStorage.setItem('dailyDate', this.cloud.dailyDate);
            localStorage.setItem('sfxVolume', String(this.cloud.sfxVolume));
            localStorage.setItem('mm_levelIndex', String(cloudLevel));
            if (data.mm_stars) localStorage.setItem('mm_stars', JSON.stringify(data.mm_stars));
          } catch {}
          this.levelIndex = cloudLevel;
        }
      }
      // Game Ready API: сообщаем о готовности до того, как игра станет играбельной
      try {
        const loading = this.yg.features?.LoadingAPI;
        if (loading?.setLoadingProgress) loading.setLoadingProgress(100);
        if (loading?.ready) loading.ready();
      } catch {}
      // После вызова GRA открываем стартовый экран
      this.onGameReady();
    } catch (e) {
      // тихий фолбэк
      console.warn('YaGames init failed', e);
      // Не блокируем пользователя, если SDK не инициализировался
      this.onGameReady();
    }
  }

  saveCloudDebounced() {
    clearTimeout(this._saveCloudTimer);
    this._saveCloudTimer = setTimeout(() => this.saveCloud(), 400);
  }

  async saveCloud() {
    try {
      if (this.player && this.player.setData) {
        await this.player.setData({
          bestAnima: this.cloud.bestAnima,
          dailyDate: this.cloud.dailyDate,
          sfxVolume: this.cloud.sfxVolume,
          mm_levelIndex: this.levelIndex,
          mm_stars: this.getStarsStore()
        });
      }
    } catch (e) {
      // тихо игнорируем
    }
  }

  initGame() {
    this.generateBoard();
    this.updateUI();
    // Убеждаемся, что есть ходы. Иначе перемешиваем.
    if (!this.hasAvailableMoves()) {
      this.shuffleBoard();
    }
    if (this.levels) {
      this.applyLevelConfig();
      this.renderGoals();
    }
  }

  initEvents() {
    // --- Универсальный биндер нажатия для UI (защита от дублей pointer/touch/click) ---
    const bindPress = (id, handler) => {
      const el = document.getElementById(id);
      if (!el) return;
      let last = 0;
      const pressed = (ev) => {
        const now = performance.now();
        if (now - last < 250) { ev.preventDefault?.(); return; }
        last = now;
        ev.preventDefault?.(); ev.stopPropagation?.();
        handler();
      };
      if (window.PointerEvent) el.addEventListener('pointerdown', pressed, { passive: false });
      el.addEventListener('touchstart', pressed, { passive: false });
      el.addEventListener('click', pressed);
    };

    // Поле: обработчики для клика и перетаскивания (drag-to-swap)
    let lastBoard = 0;
    const boardPress = (e) => {
      const now = performance.now();
      if (now - lastBoard < 120) { e.preventDefault?.(); return; }
      lastBoard = now;
      this.onClick(e);
      const p = this._canvasPointFromEvent(e);
      this.drag.active = true;
      this.drag.startPx = p.px; this.drag.startPy = p.py;
    };
    const boardMove = (e) => {
      if (!this.drag.active || !this.selected) return;
      e.preventDefault?.();
      const { px, py } = this._canvasPointFromEvent(e);
      const dx = px - this.drag.startPx;
      const dy = py - this.drag.startPy;
      const threshold = this.cellSize * 0.35;
      if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > threshold) {
        const dir = dx > 0 ? { x: this.selected.x + 1, y: this.selected.y } : { x: this.selected.x - 1, y: this.selected.y };
        if (dir.x >= 0 && dir.x < this.gridSize) { this.swap(this.selected, dir, true); this.drag.active = false; }
      } else if (Math.abs(dy) > threshold) {
        const dir = dy > 0 ? { x: this.selected.x, y: this.selected.y + 1 } : { x: this.selected.x, y: this.selected.y - 1 };
        if (dir.y >= 0 && dir.y < this.gridSize) { this.swap(this.selected, dir, true); this.drag.active = false; }
      }
    };
    const boardRelease = () => { this.drag.active = false; };
    if (window.PointerEvent) {
      this.canvas.addEventListener('pointerdown', boardPress, { passive: false });
      this.canvas.addEventListener('pointermove', boardMove, { passive: false });
      this.canvas.addEventListener('pointerup', boardRelease, { passive: true });
      this.canvas.addEventListener('pointercancel', boardRelease, { passive: true });
    } else {
      this.canvas.addEventListener('mousedown', boardPress);
      this.canvas.addEventListener('mousemove', boardMove, { passive: false });
      this.canvas.addEventListener('mouseup', boardRelease);
      this.canvas.addEventListener('touchstart', boardPress, { passive: false });
      this.canvas.addEventListener('touchmove', boardMove, { passive: false });
      this.canvas.addEventListener('touchend', boardRelease);
    }
    this.canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
    // Кнопка «воскресить»
    document.getElementById('resurrect-btn').addEventListener('click', () => this.restart());
    // Ритуалы
    document.getElementById('skull-ritual').addEventListener('click', () => this.ritualSkull());
    document.getElementById('cross-ritual').addEventListener('click', () => this.ritualCross());
    document.getElementById('eye-ritual').addEventListener('click', () => this.ritualEye());
    // Сброс подсказки по активности
    window.addEventListener('mousemove', () => this.resetIdle());
    window.addEventListener('touchstart', () => this.resetIdle(), { passive: true });
    // Топ-экшены
    const dailyBtn = document.getElementById('daily-btn');
    const pauseBtnTop = document.getElementById('pause-btn');
    const settingsBtn = document.getElementById('settings-btn');
    if (dailyBtn) bindPress('daily-btn', () => this.openDaily());
    if (pauseBtnTop) bindPress('pause-btn', () => this.togglePause());
    if (settingsBtn) bindPress('settings-btn', () => this.openSettings());

    const dClaim = document.getElementById('daily-claim');
    const dClose = document.getElementById('daily-close');
    if (dClaim) bindPress('daily-claim', () => this.claimDaily());
    if (dClose) bindPress('daily-close', () => this.closeDaily());

    const setClose = document.getElementById('settings-close');
    if (setClose) bindPress('settings-close', () => this.closeSettings());

    const rewardBtn = document.getElementById('reward-btn');
    if (rewardBtn) bindPress('reward-btn', () => this.rewardedTime());

    const nextLevelBtn = document.getElementById('next-level-btn');
    if (nextLevelBtn) bindPress('next-level-btn', () => this.nextLevel());

    // Пауза
    const pauseBtn = document.getElementById('pause-btn');
    const resumeBtn = document.getElementById('resume-btn');
    if (pauseBtn) bindPress('pause-btn', () => this.openPause());
    if (resumeBtn) bindPress('resume-btn', () => this.closePause());

    // Карта
    const mapBtn = document.getElementById('map-btn');
    const mapClose = document.getElementById('map-close');
    if (mapBtn) bindPress('map-btn', () => this.openMap());
    if (mapClose) bindPress('map-close', () => this.closeMap());

    const preStart = document.getElementById('prelevel-start');
    if (preStart) bindPress('prelevel-start', () => this.startLevelRun());
  }

  startLoop() {
    const loop = () => {
      // Страховка: если блокировки висят слишком долго — снимаем их
      this._watchdogUnlock();
      try {
        this.render();
      } catch (e) {
        try { console.warn('render error', e); } catch {}
      }
      requestAnimationFrame(loop);
    };
    loop();
  }

  startTimer() {
    this.stopTimer();
    this.updateTimerUI();
    this.timerInterval = setInterval(() => {
      this.timer--;
      this.updateTimerUI();
      if (this.timer <= 0) {
        this.gameOver();
      }
    }, 1000);
  }

  stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  togglePause() {
    if (this.timerInterval) {
      this.stopTimer();
    } else {
      this.startTimer();
    }
  }

  openPause() {
    this.stopTimer();
    const modal = document.getElementById('pause-modal');
    if (!modal) return;
    document.getElementById('pause-moves').textContent = this.moves;
    const box = document.getElementById('pause-goals');
    if (box) {
      box.innerHTML = '';
      if (this.goals) {
        for (const [ch, need] of Object.entries(this.goals.targets)) {
          const have = this.progress[ch] || 0;
          const p = document.createElement('p');
          p.textContent = `${ch}: ${have}/${need}`;
          box.appendChild(p);
        }
      }
    }
    modal.classList.remove('hidden');
  }

  closePause() {
    const modal = document.getElementById('pause-modal');
    if (modal) modal.classList.add('hidden');
    this.startTimer();
  }

  openMap() {
    this.stopTimer();
    const modal = document.getElementById('map-modal');
    if (!modal) return;
    const grid = document.getElementById('map-grid');
    if (grid) {
      grid.innerHTML = '';
      const total = this.levels.length - 1;
      const starsByLevel = this.getStarsStore();
      for (let i = 1; i <= total; i++) {
        const node = document.createElement('div');
        node.className = 'map-node';
        node.innerHTML = `<div class="level">${this.toRoman(i)}</div><div class="stars">${this.renderStarsIcons(starsByLevel[i] || 0)}</div>`;
        node.addEventListener('click', () => {
          this.levelIndex = i;
          try { localStorage.setItem('mm_levelIndex', String(i)); } catch {}
          this.saveCloudDebounced();
          this.closeMap();
          this.nextLevel();
        });
        grid.appendChild(node);
      }
    }
    modal.classList.remove('hidden');
  }

  closeMap() {
    const modal = document.getElementById('map-modal');
    if (modal) modal.classList.add('hidden');
    this.startTimer();
  }

  renderStarsIcons(stars) {
    return Array.from({ length: 3 }, (_, i) => i < stars ? '★' : '☆').join(' ');
  }

  getStarsStore() {
    try {
      const raw = localStorage.getItem('mm_stars');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  setStarsStore(obj) {
    try { localStorage.setItem('mm_stars', JSON.stringify(obj)); } catch {}
    this.saveCloudDebounced();
  }

  // ---------- УТИЛИТЫ ПОЛЯ ----------

  cellToX(x) {
    return this.boardOriginX + this.cellGap + x * (this.cellSize + this.cellGap);
  }

  cellToY(y) {
    return this.boardOriginY + this.cellGap + y * (this.cellSize + this.cellGap);
  }

  pointToCell(px, py) {
    const xLocal = px - this.boardOriginX - this.cellGap;
    const yLocal = py - this.boardOriginY - this.cellGap;
    const step = this.cellSize + this.cellGap;
    const x = Math.floor(xLocal / step);
    const y = Math.floor(yLocal / step);
    if (x < 0 || x >= this.gridSize || y < 0 || y >= this.gridSize) return null;
    // Проверяем, попал ли в прямоугольник ячейки (а не в зазор)
    const inCellX = (xLocal % step) <= this.cellSize;
    const inCellY = (yLocal % step) <= this.cellSize;
    return (inCellX && inCellY) ? { x, y } : null;
  }

  isAdjacent(a, b) {
    return (Math.abs(a.x - b.x) === 1 && a.y === b.y) ||
           (Math.abs(a.y - b.y) === 1 && a.x === b.x);
  }

  getCell(x, y) {
    const row = this.board[y];
    return row ? row[x] : null;
  }

  isBlocked(x, y) {
    const ov = this.overlays?.[y]?.[x];
    return !!(ov && ov.type === 'box');
  }

  isWebbed(pos) {
    const ov = this.overlays?.[pos.y]?.[pos.x];
    return !!(ov && ov.type === 'web');
  }

  // Проверка наличия возможных ходов
  hasAvailableMoves() {
    return !!this.findFirstCreatingSwap();
  }

  findFirstCreatingSwap() {
    // Проверяем только правого и нижнего соседа
    for (let y = 0; y < this.gridSize; y++) {
      for (let x = 0; x < this.gridSize; x++) {
        if (x + 1 < this.gridSize && this.wouldCreateMatch(x, y, x + 1, y)) {
          return { a: { x, y }, b: { x: x + 1, y } };
        }
        if (y + 1 < this.gridSize && this.wouldCreateMatch(x, y, x, y + 1)) {
          return { a: { x, y }, b: { x, y: y + 1 } };
        }
      }
    }
    return null;
  }

  wouldCreateMatch(ax, ay, bx, by) {
    const A = this.board[ay][ax];
    const B = this.board[by][bx];
    if (!A || !B) return false;
    // Спец. фишки при обмене — всегда ок (радуга, полосатые, бомбы)
    if (A.type !== 'normal' || B.type !== 'normal') return true;
    // Временный своп
    [this.board[ay][ax], this.board[by][bx]] = [B, A];
    const groups = this.findMatchGroups();
    // Откат
    [this.board[ay][ax], this.board[by][bx]] = [A, B];
    return groups.length > 0;
  }

  // ---------- ГЕНЕРАЦИЯ ДОСКИ ----------

  generateBoard() {
    this.board = [];
    this.overlays = [];
    for (let y = 0; y < this.gridSize; y++) {
      this.board[y] = [];
      this.overlays[y] = [];
      for (let x = 0; x < this.gridSize; x++) {
        let sym, tries = 0;
        do {
          sym = this.randomSymbol();
          tries++;
        } while (this.createsMatch(x, y, sym) && tries < 50);
        this.board[y][x] = this.makeCell(sym, x, y);
        this.overlays[y][x] = null;
      }
    }
  }

  randomSymbol() {
    return this.symbols[Math.floor(Math.random() * this.symbols.length)];
  }

  createsMatch(x, y, sym) {
    // горизонталь
    if (x >= 2) {
      const a = this.board[y][x - 1], b = this.board[y][x - 2];
      if (a && b && a.char === sym.char && b.char === sym.char) return true;
    }
    // вертикаль
    if (y >= 2) {
      const a = this.board[y - 1][x], b = this.board[y - 2][x];
      if (a && b && a.char === sym.char && b.char === sym.char) return true;
    }
    return false;
  }

  makeCell(sym, x, y) {
    return {
      char: sym.char,
      color: sym.color,
      type: 'normal', // 'normal' | 'stripedH' | 'stripedV' | 'bomb' | 'rainbow'
      x: this.cellToX(x),
      y: this.cellToY(y),
      scale: 1,
      rotation: 0,
      alpha: 1
    };
  }

  // ---------- ВЗАИМОДЕЙСТВИЕ ----------

  onClick(e) {
    if (this.animating || this.cascadeLock) return;
    const { px, py } = this._canvasPointFromEvent(e);
    const pos = this.pointToCell(px, py);
    if (!pos) return;

    this.sounds.select.play();
    this.resetIdle();

    if (!this.selected) {
      this.selected = pos;
      const cell = this.board[pos.y][pos.x];
      gsap.to(cell, { duration: 0.2, scale: 1.15 });
      return;
    }

    if (this.selected.x === pos.x && this.selected.y === pos.y) {
      // Снятие выделения
      const cell = this.board[pos.y][pos.x];
      gsap.to(cell, { duration: 0.2, scale: 1 });
      this.selected = null;
      return;
    }

    if (this.isAdjacent(this.selected, pos)) {
      // Запрет свопа, если хотя бы одна клетка в паутине
      if (this.isWebbed(this.selected) || this.isWebbed(pos)) {
        return;
      }
      this.swap(this.selected, pos, true);
    } else {
      // Переназначаем выбор
      const prev = this.board[this.selected.y][this.selected.x];
      gsap.to(prev, { duration: 0.2, scale: 1 });
      this.selected = pos;
      const cur = this.board[pos.y][pos.x];
      gsap.to(cur, { duration: 0.2, scale: 1.15 });
    }
  }

  _canvasPointFromEvent(e) {
    const rect = this.canvas.getBoundingClientRect();
    const cs = getComputedStyle(this.canvas);
    const bl = parseFloat(cs.borderLeftWidth) || 0;
    const bt = parseFloat(cs.borderTopWidth) || 0;
    const br = parseFloat(cs.borderRightWidth) || 0;
    const bb = parseFloat(cs.borderBottomWidth) || 0;
    const contentW = Math.max(1, rect.width - bl - br);
    const contentH = Math.max(1, rect.height - bt - bb);

    let clientX = e.clientX, clientY = e.clientY;
    if ((e && e.touches && e.touches.length) || (e && e.changedTouches && e.changedTouches.length)) {
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      clientX = t.clientX; clientY = t.clientY;
    }

    const scaleX = this.canvas.width / contentW;
    const scaleY = this.canvas.height / contentH;
    return {
      px: (clientX - (rect.left + bl)) * scaleX,
      py: (clientY - (rect.top + bt)) * scaleY
    };
  }

  swap(a, b, checkAfter = false) {
    this.animating = true;
    this._lockSince = Date.now();
    this._ensureUnlockIn(2000);
    this.sounds.swap.play();

    const A = this.board[a.y][a.x];
    const B = this.board[b.y][b.x];

    if (checkAfter) this.lastSwap = { a: { ...a }, b: { ...b } };

    // Спец. свопы
    let pendingRainbowClearChar = null;
    if (checkAfter && (A?.type !== 'normal' || B?.type !== 'normal')) {
      // Радуга + что угодно → очистить цвет второй
      if (A?.type === 'rainbow' || B?.type === 'rainbow') {
        pendingRainbowClearChar = (A?.type === 'rainbow') ? (B?.char) : (A?.char);
        this.pendingSpecialSwap = { type: 'rainbow', clearChar: pendingRainbowClearChar };
      } else if ((A?.type?.startsWith('striped') && B?.type?.startsWith('striped'))) {
        // Полосатая + полосатая → крест очистки на обеих координатах
        this.pendingSpecialSwap = { type: 'cross', a: { ...a }, b: { ...b } };
      } else if ((A?.type?.startsWith('striped') && B?.type === 'bomb') || (B?.type?.startsWith('striped') && A?.type === 'bomb')) {
        // Бомба + полосатая → 3 случайных линий очистки
        this.pendingSpecialSwap = { type: 'bomb+striped' };
      } else if (A?.type === 'bomb' && B?.type === 'bomb') {
        // Бомба + бомба → большой взрыв 5x5 вокруг центра свопа
        this.pendingSpecialSwap = { type: 'double-bomb', center: { x: Math.floor((a.x + b.x) / 2), y: Math.floor((a.y + b.y) / 2) } };
      }
    }

    // Мгновенно меняем в модели
    [this.board[a.y][a.x], this.board[b.y][b.x]] = [B, A];

    // Целевые координаты
    const Ax = this.cellToX(a.x), Ay = this.cellToY(a.y);
    const Bx = this.cellToX(b.x), By = this.cellToY(b.y);

    // Анимации перестановки
    const t1 = gsap.to(A, { duration: 0.25, x: Bx, y: By, scale: 1, ease: 'power2.out' });
    const t2 = gsap.to(B, { duration: 0.25, x: Ax, y: Ay, scale: 1, ease: 'power2.out' });

    Promise.all([this._gsapPromise(t1), this._gsapPromise(t2)]).then(() => {
      this.animating = false;
      this._lockSince = 0;
      this._ensureUnlockIn(1600);
      // Снятие выделения
      if (this.selected) {
        const selCell = this.board[this.selected.y][this.selected.x];
        if (selCell) gsap.to(selCell, { duration: 0.2, scale: 1 });
        this.selected = null;
      }
      if (checkAfter) {
        // Если была радуга — активируем очистку цвета и выходим
        if (this.pendingSpecialSwap) {
          const spec = this.pendingSpecialSwap;
          this.pendingSpecialSwap = null;
          if (spec.type === 'rainbow') {
            this.activateRainbowClear(spec.clearChar);
            this.consumeMove();
            return;
          }
          if (spec.type === 'cross') {
            const targets = [];
            const addLine = (x, y) => {
              for (let cx = 0; cx < this.gridSize; cx++) targets.push({ x: cx, y });
              for (let cy = 0; cy < this.gridSize; cy++) targets.push({ x, y: cy });
            };
            addLine(a.x, a.y);
            addLine(b.x, b.y);
            this.resolvePositions(targets);
            this.consumeMove();
            return;
          }
          if (spec.type === 'bomb+striped') {
            const targets = [];
            for (let i = 0; i < 3; i++) {
              if (Math.random() < 0.5) {
                const row = Math.floor(Math.random() * this.gridSize);
                for (let x = 0; x < this.gridSize; x++) targets.push({ x, y: row });
              } else {
                const col = Math.floor(Math.random() * this.gridSize);
                for (let y = 0; y < this.gridSize; y++) targets.push({ x: col, y });
              }
            }
            this.resolvePositions(targets);
            this.consumeMove();
            return;
          }
          if (spec.type === 'double-bomb') {
            const c = spec.center;
            const targets = [];
            for (let y = Math.max(0, c.y - 2); y <= Math.min(this.gridSize - 1, c.y + 2); y++) {
              for (let x = Math.max(0, c.x - 2); x <= Math.min(this.gridSize - 1, c.x + 2); x++) targets.push({ x, y });
            }
            this.resolvePositions(targets);
            this.consumeMove();
            return;
          }
        }

        const groups = this.findMatchGroups();
        if (groups.length === 0) {
          // Откат, если ничего не собрали
          this.swap(b, a, false);
        } else {
          this.resolveGroups(groups);
          this.consumeMove();
        }
      }
    });
  }

  _gsapPromise(tween) {
    // Универсальный промис, даже если gsap отсутствует или onComplete не сработал
    return new Promise((res) => {
      let resolved = false;
      try {
        if (tween && typeof tween.eventCallback === 'function') {
          tween.eventCallback('onComplete', () => { if (!resolved) { resolved = true; res(); } });
        }
      } catch {}
      // Таймаут-фолбэк на случай, если анимация не вызвала onComplete
      setTimeout(() => { if (!resolved) { resolved = true; res(); } }, 500);
    });
  }

  _watchdogUnlock() {
    const now = Date.now();
    const locked = this.animating || this.cascadeLock;
    if (locked && !this._lockSince) this._lockSince = now;
    if (!locked) this._lockSince = 0;
    // Если более 2.5 секунды игра в блоке — снимаем блокировки мягко
    if (locked && this._lockSince && (now - this._lockSince > 2500)) {
      this.animating = false;
      this.cascadeLock = false;
      this.pendingSpecialSwap = null;
      this.lastSwap = null;
      this._lockSince = 0;
      // Перестраховка: пересобираем группы и продолжаем флоу
      const more = this.findMatchGroups();
      if (more.length > 0) {
        try { this.resolveGroups(more); } catch {}
      } else {
        this.combo = 0;
        this.updateUI();
        if (!this.hasAvailableMoves()) this.shuffleBoard();
        this.checkLevelEnd();
      }
    }
  }

  _ensureUnlockIn(ms = 1800) {
    try { clearTimeout(this._unlockTimer); } catch {}
    this._unlockTimer = setTimeout(() => {
      if (this.animating || this.cascadeLock) {
        // мягкая разблокировка хода
        this.animating = false;
        this.cascadeLock = false;
        this.pendingSpecialSwap = null;
        this._lockSince = 0;
        // финализируем флоу
        const more = this.findMatchGroups();
        if (more.length > 0) {
          try { this.resolveGroups(more); } catch {}
        } else {
          this.combo = 0;
          this.updateUI();
          if (!this.hasAvailableMoves()) this.shuffleBoard();
          this.checkLevelEnd();
        }
      }
    }, ms);
  }

  // ---------- ПОИСК И ОБРАБОТКА СОВПАДЕНИЙ ----------

  findMatchGroups() {
    const groups = [];
    const key = (x, y) => `${x},${y}`;
    const cellGroups = new Map(); // key -> array of group idx

    // Горизонтали
    for (let y = 0; y < this.gridSize; y++) {
      let runStart = 0;
      for (let x = 1; x <= this.gridSize; x++) {
        const prev = this.board[y][x - 1];
        const curr = (x < this.gridSize) ? this.board[y][x] : null;
        const same = curr && prev && curr.char === prev.char && curr.char !== '✶'; // ✶ — радуга, не матчит по цвету
        if (!same) {
          const runLen = x - runStart;
          if (prev && runLen >= 3) {
            const cells = [];
            for (let k = runStart; k < x; k++) {
              cells.push({ x: k, y });
              const gk = key(k, y);
              if (!cellGroups.has(gk)) cellGroups.set(gk, []);
            }
            groups.push({ orientation: 'h', cells, char: prev.char });
            const gi = groups.length - 1;
            cells.forEach((c) => cellGroups.get(key(c.x, c.y)).push(gi));
          }
          runStart = x;
        }
      }
    }

    // Вертикали
    for (let x = 0; x < this.gridSize; x++) {
      let runStart = 0;
      for (let y = 1; y <= this.gridSize; y++) {
        const prev = this.board[y - 1]?.[x];
        const curr = (y < this.gridSize) ? this.board[y]?.[x] : null;
        const same = curr && prev && curr.char === prev.char && curr.char !== '✶';
        if (!same) {
          const runLen = y - runStart;
          if (prev && runLen >= 3) {
            const cells = [];
            for (let k = runStart; k < y; k++) {
              cells.push({ x, y: k });
              const gk = key(x, k);
              if (!cellGroups.has(gk)) cellGroups.set(gk, []);
            }
            groups.push({ orientation: 'v', cells, char: prev.char });
            const gi = groups.length - 1;
            cells.forEach((c) => cellGroups.get(key(c.x, c.y)).push(gi));
          }
          runStart = y;
        }
      }
    }

    // T/L — пересечения горизонтальной и вертикальной групп
    const TLGroups = [];
    for (const [ckey, giList] of cellGroups.entries()) {
      const uniq = [...new Set(giList)];
      if (uniq.length >= 2) {
        const gh = uniq.map(i => groups[i]).filter(g => g.orientation === 'h');
        const gv = uniq.map(i => groups[i]).filter(g => g.orientation === 'v');
        if (gh.length > 0 && gv.length > 0) {
          const [sx, sy] = ckey.split(',').map(Number);
          // Берём первое пересечение как точку создания бомбы
          const union = new Map();
          for (const g of [...gh, ...gv]) {
            for (const c of g.cells) union.set(key(c.x, c.y), { x: c.x, y: c.y });
          }
          TLGroups.push({ orientation: 't', cells: [...union.values()], char: this.board[sy][sx]?.char || null, intersection: { x: sx, y: sy } });
        }
      }
    }

    return [...groups, ...TLGroups];
  }

  // Обработка массивов позиций (для ритуалов/радуги)
  resolvePositions(matches) {
    this.cascadeLock = true;
    this._lockSince = Date.now();
    this._ensureUnlockIn(2000);
    this.combo++;
    this.sounds.match.play();

    // Эффекты и очки
    const base = 10;
    const gained = matches.length * base * this.combo;
    this.score += gained;

    // Расширение от специальных фишек
    const expanded = new Map();
    const k = (x, y) => `${x},${y}`;
    const add = (x, y) => expanded.set(k(x, y), { x, y });
    matches.forEach(({ x, y }) => add(x, y));

    // Триггеры от специальных в наборе
    for (const { x, y } of matches) {
      const cell = this.board[y]?.[x];
      if (!cell) continue;
      if (cell.type === 'stripedH') {
        for (let cx = 0; cx < this.gridSize; cx++) add(cx, y);
      } else if (cell.type === 'stripedV') {
        for (let cy = 0; cy < this.gridSize; cy++) add(x, cy);
      } else if (cell.type === 'bomb') {
        for (let cy = Math.max(0, y - 1); cy <= Math.min(this.gridSize - 1, y + 1); cy++) {
          for (let cx = Math.max(0, x - 1); cx <= Math.min(this.gridSize - 1, x + 1); cx++) add(cx, cy);
        }
      }
    }

    const toRemove = [...expanded.values()];

    // Прогресс целей
    this.updateGoalsProgress(toRemove);

    toRemove.forEach(({ x, y }) => {
      const cx = this.cellToX(x) + this.cellSize / 2;
      const cy = this.cellToY(y) + this.cellSize / 2;
      this.createRipple(cx, cy, '#d4af37');
      // Добавляем лучи к центру поля
      this.beams.push({ x1: cx, y1: cy, x2: this.canvas.width / 2, y2: this.canvas.height / 2, color: '#d4af37', life: 16, maxLife: 16 });
      // VFX вспышка
      this.spawnVFXBurst(cx, cy);
      this.createExplosion(cx, cy);
      const cell = this.board[y][x];
      if (cell) {
        gsap.to(cell, { duration: 0.18, scale: 0, rotation: 180, alpha: 0.0, ease: 'back.in(1.5)' });
      }
    });

    // Помечаем пустоты
    toRemove.forEach(({ x, y }) => this.board[y][x] = null);

    // Падение/заполнение -> затем проверяем последующие матчи
    this.dropAndFill().then(() => {
      const more = this.findMatchGroups();
      if (more.length > 0) {
        this.resolveGroups(more);
      } else {
        // Завершили каскад
        this.combo = 0;
        this.cascadeLock = false;
        this._lockSince = 0;
        this._ensureUnlockIn(1200);
        this.updateUI();
        if (!this.hasAvailableMoves()) this.shuffleBoard();
        this.checkLevelEnd();
      }
    });

    this.updateUI();
  }

  // Обработка групп совпадений (создание спец-фишек)
  resolveGroups(groups) {
    this.cascadeLock = true;
    this._lockSince = Date.now();
    this._ensureUnlockIn(2000);
    this.combo++;
    this.sounds.match.play();

    // Вычисляем удаление и будущие спец-фишки
    const removeMap = new Map();
    const key = (x, y) => `${x},${y}`;
    const add = (x, y) => removeMap.set(key(x, y), { x, y });
    const specials = []; // { x,y,type, baseChar, baseColor, orientation? }

    // Подготовка: карта цвета по чару
    const getColorForChar = (char) => {
      const found = this.symbols.find(s => s.char === char);
      return found ? found.color : '#c0c0c0';
    };

    // Помощник: выбор клетки для спец-фишки
    const chooseSpot = (cells) => {
      if (this.lastSwap) {
        const pref = [this.lastSwap.a, this.lastSwap.b];
        for (const p of pref) {
          if (cells.some(c => c.x === p.x && c.y === p.y)) return { x: p.x, y: p.y };
        }
      }
      // Центр или первая
      return cells[Math.floor(cells.length / 2)];
    };

    // 1) Добавляем базовые клетки к удалению
    for (const g of groups) {
      for (const c of g.cells) add(c.x, c.y);
    }

    // 2) Определяем, где создавать спец-фишки
    for (const g of groups) {
      const len = g.cells.length;
      const baseChar = g.char || (g.cells[0] ? this.board[g.cells[0].y][g.cells[0].x]?.char : null);
      const baseColor = getColorForChar(baseChar);
      if (g.orientation === 't') {
        // T/L фигура → бомба
        const spot = g.intersection || chooseSpot(g.cells);
        specials.push({ x: spot.x, y: spot.y, type: 'bomb', baseChar, baseColor });
      } else if (len >= 5) {
        // 5+ в линию → радуга
        const spot = chooseSpot(g.cells);
        specials.push({ x: spot.x, y: spot.y, type: 'rainbow', baseChar, baseColor });
      } else if (len === 4) {
        // 4 в линию → полосатая (по ориентации)
        const spot = chooseSpot(g.cells);
        specials.push({ x: spot.x, y: spot.y, type: g.orientation === 'h' ? 'stripedH' : 'stripedV', baseChar, baseColor });
      }
    }

    // 3) Триггеры от специальных фишек, попавших в матч
    for (const g of groups) {
      for (const { x, y } of g.cells) {
        const cell = this.board[y]?.[x];
        if (!cell) continue;
        if (cell.type === 'stripedH') {
          for (let cx = 0; cx < this.gridSize; cx++) add(cx, y);
        } else if (cell.type === 'stripedV') {
          for (let cy = 0; cy < this.gridSize; cy++) add(x, cy);
        } else if (cell.type === 'bomb') {
          for (let cy = Math.max(0, y - 1); cy <= Math.min(this.gridSize - 1, y + 1); cy++) {
            for (let cx = Math.max(0, x - 1); cx <= Math.min(this.gridSize - 1, x + 1); cx++) add(cx, cy);
          }
        } else if (cell.type === 'rainbow') {
          // Выбираем цвет второй фишки в группе (если есть)
          const other = g.cells.find(c => !(c.x === x && c.y === y));
          if (other) {
            const ch = this.board[other.y]?.[other.x]?.char;
            if (ch) {
              for (let yy = 0; yy < this.gridSize; yy++) {
                for (let xx = 0; xx < this.gridSize; xx++) {
                  if (this.board[yy][xx]?.char === ch) add(xx, yy);
                }
              }
            }
          }
        }
      }
    }

    const toRemove = [...removeMap.values()];

    // Прогресс целей
    this.updateGoalsProgress(toRemove);

    // Эффекты и очки
    const base = 10;
    const gained = toRemove.length * base * this.combo;
    this.score += gained;
    // Флоатер очков
    const midX = this.canvas.width / 2; const midY = this.canvas.height / 2;
    this.floaters.push({ text: `+${gained}`, x: midX, y: midY, vy: -1.2, life: 40, color: '#d4af37' });

    toRemove.forEach(({ x, y }) => {
      const cx = this.cellToX(x) + this.cellSize / 2;
      const cy = this.cellToY(y) + this.cellSize / 2;
      this.createRipple(cx, cy, '#d4af37');
      this.beams.push({ x1: cx, y1: cy, x2: this.canvas.width / 2, y2: this.canvas.height / 2, color: '#d4af37', life: 16, maxLife: 16 });
      this.spawnVFXBurst(cx, cy);
      this.createExplosion(cx, cy);
      const cell = this.board[y][x];
      if (cell) gsap.to(cell, { duration: 0.18, scale: 0, rotation: 180, alpha: 0.0, ease: 'back.in(1.5)' });
    });

    // 4) Удаляем и ставим спец-фишки на места (сначала очистим всё)
    toRemove.forEach(({ x, y }) => this.board[y][x] = null);
    for (const sp of specials) {
      const specialCell = this.makeSpecialFrom(sp.type, sp.x, sp.y, sp.baseChar, sp.baseColor);
      // Появление
      specialCell.scale = 0;
      this.board[sp.y][sp.x] = specialCell;
      gsap.to(specialCell, { duration: 0.25, scale: 1, ease: 'back.out(1.8)' });
    }

    // Падение/заполнение -> затем проверка продолжения каскада
    this.dropAndFill().then(() => {
      const more = this.findMatchGroups();
      if (more.length > 0) {
        this.resolveGroups(more);
      } else {
        // Завершили каскад
        this.combo = 0;
        this.cascadeLock = false;
        this._lockSince = 0;
        this._ensureUnlockIn(1200);
        this.updateUI();
        if (!this.hasAvailableMoves()) this.shuffleBoard();
        this.checkLevelEnd();
      }
    });

    this.updateUI();
  }

  // Создание спец-фишек
  makeSpecialFrom(type, x, y, baseChar, baseColor) {
    const cell = {
      char: baseChar,
      color: baseColor,
      type,
      x: this.cellToX(x),
      y: this.cellToY(y),
      scale: 1,
      rotation: 0,
      alpha: 1
    };
    if (type === 'rainbow') {
      cell.char = '✶';
      cell.color = '#d4af37';
    }
    return cell;
  }

  // Активация радуги (очистить все фишки выбранного символа)
  activateRainbowClear(charToClear) {
    const targets = [];
    for (let y = 0; y < this.gridSize; y++) {
      for (let x = 0; x < this.gridSize; x++) {
        const c = this.board[y][x];
        if (!c) continue;
        if (c.char === charToClear || c.type === 'rainbow') {
          targets.push({ x, y });
        }
      }
    }
    if (targets.length > 0) this.resolvePositions(targets);
  }

  // Перемешивание доски, гарантируя наличие ходов
  shuffleBoard() {
    const flat = [];
    for (let y = 0; y < this.gridSize; y++) {
      for (let x = 0; x < this.gridSize; x++) {
        flat.push(this.board[y][x]);
      }
    }
    // Случайный фишер-йетс по (char,color) обычных фишек, не трогаем типы
    for (let attempt = 0; attempt < 20; attempt++) {
      for (let i = flat.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [flat[i].char, flat[j].char] = [flat[j].char, flat[i].char];
        [flat[i].color, flat[j].color] = [flat[j].color, flat[i].color];
      }
      if (this.hasAvailableMoves()) break;
    }
    // Визуальный намёк на перемешивание
    const cx = this.canvas.width / 2, cy = this.canvas.height / 2;
    for (let i = 0; i < 6; i++) this.createRipple(cx, cy, '#c0c0c0');
  }

  // Подсказки: отслеживание бездействия
  startIdleWatcher() {
    if (this.idleInterval) clearInterval(this.idleInterval);
    this.idleSeconds = 0;
    this.hint = null;
    this.idleInterval = setInterval(() => {
      this.idleSeconds++;
      if (this.idleSeconds >= 4 && !this.animating && !this.cascadeLock && !this.hint) {
        const move = this.findFirstCreatingSwap();
        if (move) this.hint = move;
      }
    }, 1000);
  }

  resetIdle() {
    this.idleSeconds = 0;
    this.hint = null;
  }

  dropAndFill() {
    const fallAnims = [];

    for (let x = 0; x < this.gridSize; x++) {
      // Сдвигаем вниз существующие
      let writeY = this.gridSize - 1;
      for (let y = this.gridSize - 1; y >= 0; y--) {
        const cell = this.board[y][x];
        if (cell !== null) {
          // Стенка-ящик блокирует падение ниже своей позиции
          const belowBlocked = (yy) => {
            const ov = this.overlays?.[yy]?.[x];
            return ov && ov.type === 'box';
          };
          // Ищем ближайшее доступное writeY, не ниже блоков
          while (writeY > y && belowBlocked(writeY)) {
            writeY--;
          }
          if (y !== writeY) {
            this.board[writeY][x] = cell;
            this.board[y][x] = null;
          }
          writeY--;
        }
      }
      // Заполняем верх
      for (let y = writeY; y >= 0; y--) {
        const ov = this.overlays?.[y]?.[x];
        if (ov && ov.type === 'box') continue; // ящик занимает клетку
        const sym = this.randomSymbol();
        const cell = this.makeCell(sym, x, y);
        // Спавн выше экрана
        cell.y = this.cellToY(y) - 120 - (writeY - y) * 10;
        cell.alpha = 0;
        this.board[y][x] = cell;
      }
    }

    // Анимируем к целевым координатам
    for (let y = 0; y < this.gridSize; y++) {
      for (let x = 0; x < this.gridSize; x++) {
        const cell = this.board[y][x];
        if (!cell) continue;
        const tx = this.cellToX(x);
        const ty = this.cellToY(y);
        const t = gsap.to(cell, {
          duration: 0.35 + (Math.random() * 0.2),
          x: tx,
          y: ty,
          alpha: 1,
          ease: 'bounce.out'
        });
        fallAnims.push(this._gsapPromise(t));
      }
    }
    // Страховочный таймаут, чтобы промис не завис вечно
    const guard = new Promise((res) => setTimeout(res, 700));
    return Promise.race([Promise.all(fallAnims), guard]);
  }

  // ---------- РИТУАЛЫ (POWER-UPS) ----------

  ritualSkull() {
    if (this.score < 80 || this.animating || this.cascadeLock || Date.now() < (this.ritualReadyAt.skull||0)) return;
    this.score -= 80;
    this.ritualReadyAt.skull = Date.now() + 8000; // 8s КД
    this.sounds.ritual.play();

    // Взрыв 3x3 вокруг случайного центра
    const cx = 1 + Math.floor(Math.random() * (this.gridSize - 2));
    const cy = 1 + Math.floor(Math.random() * (this.gridSize - 2));
    const targets = [];
    for (let y = cy - 1; y <= cy + 1; y++) {
      for (let x = cx - 1; x <= cx + 1; x++) {
        targets.push({ x, y });
      }
    }
    this.resolvePositions(targets);
    this.consumeMove();
    this.updateUI();
  }

  ritualCross() {
    if (this.score < 120 || this.animating || this.cascadeLock || Date.now() < (this.ritualReadyAt.cross||0)) return;
    this.score -= 120;
    this.ritualReadyAt.cross = Date.now() + 10000;
    this.sounds.ritual.play();

    // Очищаем случайно выбранную строку или столбец
    if (Math.random() < 0.5) {
      const row = Math.floor(Math.random() * this.gridSize);
      const targets = Array.from({ length: this.gridSize }, (_, x) => ({ x, y: row }));
      this.resolvePositions(targets);
    } else {
      const col = Math.floor(Math.random() * this.gridSize);
      const targets = Array.from({ length: this.gridSize }, (_, y) => ({ x: col, y }));
      this.resolvePositions(targets);
    }
    this.consumeMove();
    this.updateUI();
  }

  ritualEye() {
    if (this.score < 180 || this.animating || this.cascadeLock || Date.now() < (this.ritualReadyAt.eye||0)) return;
    this.score -= 180;
    this.ritualReadyAt.eye = Date.now() + 12000;
    this.sounds.ritual.play();

    // Перемешивание символов на месте (меняем char/color)
    const flat = [];
    for (let y = 0; y < this.gridSize; y++) {
      for (let x = 0; x < this.gridSize; x++) {
        flat.push(this.board[y][x]);
      }
    }
    // Фишер-Йетс
    for (let i = flat.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [flat[i].char, flat[j].char] = [flat[j].char, flat[i].char];
      [flat[i].color, flat[j].color] = [flat[j].color, flat[i].color];
      // Лёгкий «мистический» эффект
      this.createRipple(flat[i].x + this.cellSize / 2, flat[i].y + this.cellSize / 2, '#c0c0c0');
    }
    this.updateUI();
  }

  // ---------- РЕНДЕР ----------

  render() {
    const ctx = this.ctx;
    // Сбрасываем любые трансформации на каждом кадре,
    // чтобы тряска камеры не накапливалась и не уезжала холст
    try { ctx.setTransform(1, 0, 0, 1, 0, 0); } catch {}
    // Применяем тряску ДО рисования, чтобы она влияла на текущий кадр
    this.applyShake();

    // Фон
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Слабая виньетка
    const g = ctx.createRadialGradient(
      this.canvas.width / 2, this.canvas.height / 2, Math.min(this.canvas.width, this.canvas.height) / 3,
      this.canvas.width / 2, this.canvas.height / 2, Math.max(this.canvas.width, this.canvas.height) / 1.2
    );
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.6)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    // Подложка доски
    ctx.fillStyle = 'rgba(26,26,26,0.92)';
    const w = this.gridSize * (this.cellSize + this.cellGap) + this.cellGap;
    const h = w;
    ctx.fillRect(this.boardOriginX, this.boardOriginY, w, h);

    // Лёгкая сетка
    ctx.strokeStyle = 'rgba(102,102,102,0.15)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= this.gridSize; i++) {
      const x = this.boardOriginX + this.cellGap + i * (this.cellSize + this.cellGap) - this.cellGap / 2;
      const y = this.boardOriginY + this.cellGap + i * (this.cellSize + this.cellGap) - this.cellGap / 2;
      // вертикаль
      ctx.beginPath();
      ctx.moveTo(x, this.boardOriginY);
      ctx.lineTo(x, this.boardOriginY + h);
      ctx.stroke();
      // горизонталь
      ctx.beginPath();
      ctx.moveTo(this.boardOriginX, y);
      ctx.lineTo(this.boardOriginX + w, y);
      ctx.stroke();
    }

    // Фишки
    for (let y = 0; y < this.gridSize; y++) {
      const row = this.board[y];
      if (!row) continue;
      for (let x = 0; x < this.gridSize; x++) {
        const c = row[x];
        if (!c) continue;

        ctx.save();
        ctx.globalAlpha = (c.alpha === undefined || c.alpha === null) ? 1 : c.alpha;
        ctx.translate(c.x + this.cellSize / 2, c.y + this.cellSize / 2);
        ctx.rotate((c.rotation || 0) * Math.PI / 180);
        ctx.scale(c.scale || 1, c.scale || 1);

        // Плитка
        const tileGrad = ctx.createRadialGradient(0, 0, 10, 0, 0, this.cellSize / 1.2);
        tileGrad.addColorStop(0, 'rgba(40,40,40,0.95)');
        tileGrad.addColorStop(1, 'rgba(15,15,15,0.95)');
        ctx.fillStyle = tileGrad;
        ctx.fillRect(-this.cellSize / 2 + 2, -this.cellSize / 2 + 2, this.cellSize - 4, this.cellSize - 4);

        // Рамка
        ctx.strokeStyle = this.selected && this.selected.x === x && this.selected.y === y ? '#d4af37' : 'rgba(120,120,120,0.6)';
        ctx.lineWidth = this.selected && this.selected.x === x && this.selected.y === y ? 2 : 1;
        ctx.strokeRect(-this.cellSize / 2 + 2, -this.cellSize / 2 + 2, this.cellSize - 4, this.cellSize - 4);

        // Символ и оформление для спец-фишек
        ctx.font = 'bold 36px "Segoe UI Emoji", "Apple Color Emoji", serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        // Полоски для striped
        if (c.type === 'stripedH' || c.type === 'stripedV') {
          ctx.save();
          ctx.globalAlpha = 0.15;
          ctx.fillStyle = '#d4af37';
          if (c.type === 'stripedH') {
            for (let i = -this.cellSize / 2; i < this.cellSize / 2; i += 6) {
              ctx.fillRect(-this.cellSize / 2 + 2, i, this.cellSize - 4, 2);
            }
          } else {
            for (let i = -this.cellSize / 2; i < this.cellSize / 2; i += 6) {
              ctx.fillRect(i, -this.cellSize / 2 + 2, 2, this.cellSize - 4);
            }
          }
          ctx.restore();
        }

        // Обводка для бомбы
        if (c.type === 'bomb') {
          ctx.save();
          ctx.strokeStyle = '#d4af37';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(0, 0, 14, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        // Пульсация радуги
        if (c.type === 'rainbow') {
          const t = (Date.now() % 1000) / 1000;
          const pulse = 0.6 + 0.4 * Math.sin(t * Math.PI * 2);
          ctx.save();
          ctx.globalAlpha = 0.2 * pulse;
          ctx.strokeStyle = '#d4af37';
          ctx.lineWidth = 3;
          ctx.strokeRect(-this.cellSize / 2 + 4, -this.cellSize / 2 + 4, this.cellSize - 8, this.cellSize - 8);
          ctx.restore();
        }

        // Символ (с лёгкой тенью)
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillText(c.char, 1, 1);
        ctx.fillStyle = c.color;
        ctx.fillText(c.char, 0, 0);

        ctx.restore();
      }
    }

    // Оверлеи (лёд)
    for (let y = 0; y < this.gridSize; y++) {
      for (let x = 0; x < this.gridSize; x++) {
        const ov = this.overlays?.[y]?.[x];
        if (!ov) continue;
        const ox = this.cellToX(x);
        const oy = this.cellToY(y);
        ctx.save();
        ctx.globalAlpha = 0.7;
        if (ov.type === 'ice') {
          ctx.strokeStyle = '#a8d8ff';
          ctx.fillStyle = 'rgba(168,216,255,0.25)';
          ctx.lineWidth = 2;
          ctx.fillRect(ox + 2, oy + 2, this.cellSize - 4, this.cellSize - 4);
          ctx.strokeRect(ox + 2, oy + 2, this.cellSize - 4, this.cellSize - 4);
          // Трещины по HP
          ctx.strokeStyle = '#cfeaff';
          if (ov.hp <= 1) {
            ctx.beginPath(); ctx.moveTo(ox + 8, oy + 8); ctx.lineTo(ox + this.cellSize - 8, oy + this.cellSize - 8); ctx.stroke();
          } else {
            ctx.beginPath(); ctx.moveTo(ox + 8, oy + this.cellSize - 8); ctx.lineTo(ox + this.cellSize - 8, oy + 8); ctx.stroke();
          }
        } else if (ov.type === 'box') {
          ctx.strokeStyle = '#8b6f47';
          ctx.fillStyle = 'rgba(139, 111, 71, 0.35)';
          ctx.lineWidth = 2;
          ctx.fillRect(ox + 2, oy + 2, this.cellSize - 4, this.cellSize - 4);
          ctx.strokeRect(ox + 2, oy + 2, this.cellSize - 4, this.cellSize - 4);
          // Прорези досок
          ctx.strokeStyle = 'rgba(80,60,40,0.7)';
          ctx.beginPath();
          ctx.moveTo(ox + 6, oy + 18); ctx.lineTo(ox + this.cellSize - 6, oy + 18);
          ctx.moveTo(ox + 6, oy + 36); ctx.lineTo(ox + this.cellSize - 6, oy + 36);
          ctx.stroke();
        } else if (ov.type === 'chain') {
          ctx.strokeStyle = '#a0a0a0';
          ctx.lineWidth = 2;
          ctx.beginPath();
          const cx = ox + this.cellSize / 2;
          const cy = oy + this.cellSize / 2;
          ctx.arc(cx, cy, this.cellSize / 2 - 6, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(ox + 8, oy + 8); ctx.lineTo(ox + this.cellSize - 8, oy + this.cellSize - 8);
          ctx.moveTo(ox + this.cellSize - 8, oy + 8); ctx.lineTo(ox + 8, oy + this.cellSize - 8);
          ctx.stroke();
        } else if (ov.type === 'web') {
          ctx.strokeStyle = 'rgba(255,255,255,0.8)';
          ctx.lineWidth = 1.5;
          // простая паутинка
          for (let i = 0; i < 4; i++) {
            ctx.beginPath();
            ctx.moveTo(ox + this.cellSize / 2, oy + this.cellSize / 2);
            const ang = (Math.PI / 2) * i;
            ctx.lineTo(ox + this.cellSize / 2 + Math.cos(ang) * (this.cellSize / 2 - 6), oy + this.cellSize / 2 + Math.sin(ang) * (this.cellSize / 2 - 6));
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(ox + this.cellSize / 2, oy + this.cellSize / 2, this.cellSize / 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Мистические круги
    this.drawRipples();

    // Лучи
    this.drawBeams();

    // Частицы
    this.drawParticles();

    // Флоатеры
    this.drawFloaters();

    // Тряска камеры уже применена в начале кадра

    // Подсветка подсказки
    if (this.hint) {
      const drawHintAt = (p) => {
        const hx = this.cellToX(p.x) + this.cellSize / 2;
        const hy = this.cellToY(p.y) + this.cellSize / 2;
        ctx.save();
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = '#d4af37';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hx, hy, 10 + (Date.now() % 800) / 50, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      };
      drawHintAt(this.hint.a);
      drawHintAt(this.hint.b);
    }
  }

  // ---------- ЧАСТИЦЫ И ЭФФЕКТЫ ----------

  createExplosion(x, y) {
    for (let i = 0; i < 24; i++) {
      this.particles.push({
        x, y,
        vx: (Math.random() - 0.5) * 6,
        vy: (Math.random() - 0.5) * 6 - 1,
        life: 40 + Math.random() * 20,
        maxLife: 60,
        color: Math.random() < 0.5 ? '#d4af37' : '#c0c0c0',
        alpha: 1,
        size: 2 + Math.random() * 2
      });
    }
    // Камера шейк
    this.shake = { power: 4, life: 16, maxLife: 16 };
    // Конфетти-флоатер
    this.floaters.push({ text: '+', x, y, vy: -0.8, life: 30, color: '#d4af37' });
  }

  drawParticles() {
    this.particles = this.particles.filter(p => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.life--;
      p.alpha = p.life / p.maxLife;

      this.ctx.save();
      this.ctx.globalAlpha = Math.max(0, p.alpha);
      this.ctx.fillStyle = p.color;
      const s = p.size || 2;
      this.ctx.fillRect(p.x, p.y, s, s);
      this.ctx.restore();

      return p.life > 0;
    });
  }

  // Лучи от мощных эффектов
  drawBeams() {
    const ctx = this.ctx;
    this.beams = this.beams.filter(b => {
      b.life--;
      const t = b.life / b.maxLife;
      ctx.save();
      ctx.globalAlpha = 0.25 * t;
      ctx.strokeStyle = b.color || '#d4af37';
      ctx.lineWidth = 6 * t;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
      return b.life > 0;
    });
  }

  spawnVFXBurst(x, y) {
    if (!this.pixiApp || !this.vfxContainer) return;
    const g = new PIXI.Graphics();
    g.beginFill(0xd4af37, 0.5).drawCircle(0, 0, 0).endFill();
    g.x = x; g.y = y;
    this.vfxContainer.addChild(g);
    const target = { r: 36, a: 0.0 };
    const tick = () => {
      if (!g.parent) return;
      g.clear();
      g.beginFill(0xd4af37, Math.max(0, target.a)).drawCircle(0, 0, target.r).endFill();
    };
    this.pixiApp.ticker.add(tick);
    gsap.to(target, { r: 64, a: 0.4, duration: 0.15, onUpdate: tick, onComplete: () => {
      gsap.to(target, { r: 90, a: 0, duration: 0.25, onUpdate: tick, onComplete: () => {
        this.pixiApp.ticker.remove(tick);
        g.destroy(true);
      }});
    }});
  }

  // Флоатеры текста/очков
  drawFloaters() {
    const ctx = this.ctx;
    this.floaters = this.floaters.filter(f => {
      f.y += f.vy;
      f.life--;
      const t = f.life / 30;
      ctx.save();
      ctx.globalAlpha = Math.max(0, t);
      ctx.fillStyle = f.color || '#d4af37';
      ctx.font = 'bold 18px Cinzel, serif';
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
      return f.life > 0;
    });
  }

  applyShake() {
    if (this.shake.life > 0) {
      this.shake.life--;
      const t = this.shake.life / this.shake.maxLife;
      const amp = this.shake.power * t;
      this.ctx.translate((Math.random() - 0.5) * amp, (Math.random() - 0.5) * amp);
    }
  }

  createRipple(x, y, color = '#c0c0c0') {
    this.ripples.push({
      x, y,
      radius: 8,
      life: 28,
      maxLife: 28,
      color
    });
  }

  drawRipples() {
    this.ripples = this.ripples.filter(r => {
      r.life--;
      const alpha = r.life / r.maxLife;
      this.ctx.save();
      this.ctx.globalAlpha = alpha * 0.35;
      this.ctx.strokeStyle = r.color;
      this.ctx.lineWidth = 2;
      this.ctx.beginPath();
      this.ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
      this.ctx.stroke();
      this.ctx.restore();
      r.radius += 2.2;
      return r.life > 0;
    });
  }

  // ---------- ТАЙМЕР/ИНТЕРФЕЙС ----------

  updateUI() {
    try {
      const scoreEl = document.getElementById('score'); if (scoreEl) scoreEl.textContent = this.score;
      const levelEl = document.getElementById('level'); if (levelEl) levelEl.textContent = this.toRoman(this.levelIndex);
      const comboEl = document.getElementById('combo'); if (comboEl) comboEl.textContent = this.combo;
    } catch {}

    // Уровни — контролируются целями/ходами

    // Доступность «ритуалов»
    try {
      const s = document.getElementById('skull-ritual'); if (s) s.disabled = this.score < 80 || this.animating || this.cascadeLock || Date.now() < (this.ritualReadyAt.skull||0);
      const c = document.getElementById('cross-ritual'); if (c) c.disabled = this.score < 120 || this.animating || this.cascadeLock || Date.now() < (this.ritualReadyAt.cross||0);
      const e = document.getElementById('eye-ritual'); if (e) e.disabled = this.score < 180 || this.animating || this.cascadeLock || Date.now() < (this.ritualReadyAt.eye||0);
    } catch {}

    // Лучшая статистика
    try {
      const best = Number(localStorage.getItem('bestAnima') || 0);
      if (this.score > best) {
        localStorage.setItem('bestAnima', String(this.score));
        this.cloud.bestAnima = this.score;
        this.saveCloudDebounced();
      }
    } catch {}
  }

  updateTimerUI() {
    const m = Math.floor(this.timer / 60).toString().padStart(2, '0');
    const s = (this.timer % 60).toString().padStart(2, '0');
    document.getElementById('timer').textContent = `${m}:${s}`;
  }

  toRoman(num) {
    const map = [
      [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
      [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
      [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
    ];
    let res = '';
    for (const [v, sym] of map) {
      while (num >= v) { res += sym; num -= v; }
    }
    return res || 'I';
  }

  // ---------- ФЛОУ ИГРЫ ----------

  gameOver() {
    this.stopTimer();
    // Итоги
    document.getElementById('final-score').textContent = this.score;
    document.getElementById('final-level').textContent = this.toRoman(this.levelIndex);
    try {
      const best = Number(localStorage.getItem('bestAnima') || 0);
      document.getElementById('best-score').textContent = Math.max(best, this.score);
    } catch {
      document.getElementById('best-score').textContent = this.score;
    }
    document.getElementById('game-over-modal').classList.remove('hidden');

    // Лидерборд: отправка очков
    this.submitLeaderboard(this.score).catch(() => {});

    // Межстраничная реклама с кэпом по частоте
    const now = Date.now();
    if (now - this._lastInterstitialAt > this._interstitialCooldownMs) {
      this._lastInterstitialAt = now;
      this.showInterstitial();
    }
  }

  restart() {
    document.getElementById('game-over-modal').classList.add('hidden');
    this.score = 0;
    this.levelIndex = 1;
    this.combo = 0;
    this.timer = 300;
    this.selected = null;
    this.animating = false;
    this.cascadeLock = false;
    this.pendingSpecialSwap = null;
    this.lastSwap = null;
    this.hint = null;
    this.resetIdle();
    this.particles = [];
    this.ripples = [];
    this.generateBoard();
    this.updateUI();
    // Ждём выбора бустеров
    this.openPrelevel();
    if (!this.hasAvailableMoves()) this.shuffleBoard();
    this.applyLevelConfig();
    this.renderGoals();
  }

  // ---------- DAILY / SETTINGS / REWARDED ----------

  openDaily() {
    const last = localStorage.getItem('dailyDate');
    const today = new Date().toDateString();
    const modal = document.getElementById('daily-modal');
    if (!modal) return;
    if (last === today) {
      // уже получал
      const p = modal.querySelector('p');
      if (p) p.innerHTML = this.t('already_claimed');
    }
    modal.classList.remove('hidden');
  }

  // ---------- УРОВНИ И ЦЕЛИ ----------

  initLevels() {
    // Простая конфигурация уровней: собирай символы за ограниченное число ходов
    this.levels = [null,
      { moves: 25, goals: { '⭐': 12, '⚡': 8 }, ice: [ {x:3,y:3,hp:2}, {x:4,y:3,hp:1}, {x:3,y:4,hp:1} ], boxes: [ {x:1,y:1,hp:1} ], chains: [ {x:6,y:6,hp:1} ], web: [ {x:0,y:3,hp:2} ] },
      { moves: 25, goals: { '🔷': 14, '🧩': 10 }, ice: [ {x:2,y:2,hp:1}, {x:5,y:5,hp:2} ], boxes: [ {x:2,y:5,hp:2} ], chains: [ {x:0,y:7,hp:1}, {x:7,y:0,hp:1} ], web: [ {x:7,y:3,hp:2} ] },
      { moves: 28, goals: { '🔍': 12, '💎': 12 }, ice: [ {x:1,y:6,hp:2}, {x:6,y:1,hp:2} ], boxes: [ {x:4,y:4,hp:2}, {x:4,y:5,hp:1} ], chains: [ {x:3,y:3,hp:2} ], web: [ {x:3,y:1,hp:2}, {x:1,y:3,hp:2} ] },
      { moves: 30, goals: { '🔑': 10, '⭐': 10, '⚡': 10 }, ice: [ {x:2,y:3,hp:2}, {x:5,y:3,hp:2}, {x:2,y:5,hp:1}, {x:5,y:5,hp:1} ], boxes: [ {x:3,y:2,hp:2}, {x:4,y:2,hp:2} ], chains: [ {x:0,y:0,hp:2}, {x:7,y:7,hp:2} ], web: [ {x:2,y:2,hp:2}, {x:5,y:5,hp:2} ] }
    ];
    // Прогресс локальный/облако
    try {
      const savedLevel = Number(localStorage.getItem('mm_levelIndex') || 1);
      if (savedLevel > 0) this.levelIndex = savedLevel;
    } catch {}
  }

  applyLevelConfig() {
    const cfg = this.levels[this.levelIndex] || this.levels[1];
    // Баланс ходов
    this.moves = Math.round(cfg.moves * 0.9 + 1);
    this.goals = { type: 'collect', targets: { ...cfg.goals } };
    this.progress = {};
    for (const k of Object.keys(this.goals.targets)) this.progress[k] = 0;
    // Расставляем лёд, если указан в уровне
    if (cfg.ice) {
      for (const { x, y, hp } of cfg.ice) {
        if (!this.overlays[y]) this.overlays[y] = [];
        this.overlays[y][x] = { type: 'ice', hp: hp ?? 1 };
      }
      // Добавим цель разбить лёд
      const iceTarget = cfg.ice.length;
      this.goals.targets['🧊'] = iceTarget;
      this.progress['🧊'] = 0;
    }
    // Ящики (блокируют падение)
    if (cfg.boxes) {
      for (const { x, y, hp } of cfg.boxes) {
        if (!this.overlays[y]) this.overlays[y] = [];
        this.overlays[y][x] = { type: 'box', hp: hp ?? 1 };
      }
      const boxTarget = cfg.boxes.length;
      this.goals.targets['📦'] = boxTarget;
      this.progress['📦'] = 0;
    }
    // Цепи (привязаны к клетке; снимаются, если клетка участвует в сборе)
    if (cfg.chains) {
      for (const { x, y, hp } of cfg.chains) {
        if (!this.overlays[y]) this.overlays[y] = [];
        this.overlays[y][x] = { type: 'chain', hp: hp ?? 1 };
      }
      const chainTarget = cfg.chains.length;
      this.goals.targets['⛓'] = chainTarget;
      this.progress['⛓'] = 0;
    }
    // Паутина (блокирует своп, снимается при сборах/спецах)
    if (cfg.web) {
      for (const { x, y, hp } of cfg.web) {
        if (!this.overlays[y]) this.overlays[y] = [];
        this.overlays[y][x] = { type: 'web', hp: hp ?? 2 };
      }
      const webTarget = cfg.web.length;
      this.goals.targets['🕸'] = webTarget;
      this.progress['🕸'] = 0;
    }
  }

  renderGoals() {
    const el = document.getElementById('goals-panel');
    if (!el || !this.goals) return;
    el.innerHTML = '';
    for (const [char, need] of Object.entries(this.goals.targets)) {
      const have = this.progress[char] || 0;
      const chip = document.createElement('div');
      chip.className = 'goal-chip';
      chip.innerHTML = `<span class="goal-icon">${char}</span><span class="goal-count">${have}/${need}</span>`;
      el.appendChild(chip);
    }
    // Псевдо-цель: ходы
    const movesChip = document.createElement('div');
    movesChip.className = 'goal-chip';
    movesChip.innerHTML = `<span class="goal-icon">➤</span><span class="goal-count">${this.moves} ${this.t('moves')}</span>`;
    el.appendChild(movesChip);
  }

  updateGoalsProgress(removedCells) {
    if (!this.goals) return;
    const needChars = new Set(Object.keys(this.goals.targets));
    // removedCells приходят ДО фактического null (мы считаем до удаления)
    for (const { x, y } of removedCells) {
      const cell = this.board[y]?.[x];
      if (!cell) continue;
      const ch = cell.char;
      if (needChars.has(ch)) {
        this.progress[ch] = Math.min((this.progress[ch] || 0) + 1, this.goals.targets[ch]);
      }
      // Урон по льду
      const ov = this.overlays?.[y]?.[x];
      if (ov && (ov.type === 'ice' || ov.type === 'box' || ov.type === 'chain' || ov.type === 'web')) {
        ov.hp -= 1;
        if (ov.hp <= 0) {
          this.overlays[y][x] = null;
          if (ov.type === 'ice' && this.goals.targets['🧊'] !== undefined) {
            this.progress['🧊'] = Math.min((this.progress['🧊'] || 0) + 1, this.goals.targets['🧊']);
            this.createRipple(this.cellToX(x) + this.cellSize / 2, this.cellToY(y) + this.cellSize / 2, '#a8d8ff');
          }
          if (ov.type === 'box' && this.goals.targets['📦'] !== undefined) {
            this.progress['📦'] = Math.min((this.progress['📦'] || 0) + 1, this.goals.targets['📦']);
            this.createRipple(this.cellToX(x) + this.cellSize / 2, this.cellToY(y) + this.cellSize / 2, '#8b6f47');
          }
          if (ov.type === 'chain' && this.goals.targets['⛓'] !== undefined) {
            this.progress['⛓'] = Math.min((this.progress['⛓'] || 0) + 1, this.goals.targets['⛓']);
            this.createRipple(this.cellToX(x) + this.cellSize / 2, this.cellToY(y) + this.cellSize / 2, '#b0b0b0');
          }
          if (ov.type === 'web' && this.goals.targets['🕸'] !== undefined) {
            this.progress['🕸'] = Math.min((this.progress['🕸'] || 0) + 1, this.goals.targets['🕸']);
            this.createRipple(this.cellToX(x) + this.cellSize / 2, this.cellToY(y) + this.cellSize / 2, '#ffffff');
          }
        }
      }
    }
    this.renderGoals();
  }

  consumeMove() {
    this.moves = Math.max(0, this.moves - 1);
    this.renderGoals();
    this.checkLevelEnd();
  }

  allGoalsDone() {
    if (!this.goals) return false;
    for (const [ch, need] of Object.entries(this.goals.targets)) {
      if ((this.progress[ch] || 0) < need) return false;
    }
    return true;
  }

  checkLevelEnd() {
    if (this.allGoalsDone()) {
      this.onLevelComplete();
    } else if (this.moves === 0 && !this.cascadeLock && !this.animating) {
      // поражение по ходам
      this.gameOver();
    }
  }

  onLevelComplete() {
    // Рассчёт звёзд: по остаточным ходам vs. стартовым
    const cfg = this.levels[this.levelIndex] || this.levels[1];
    const ratio = this.moves / cfg.moves;
    let stars = 1;
    if (ratio >= this.starsThresholds.two) stars = 2;
    if (ratio >= this.starsThresholds.three) stars = 3;

    const modal = document.getElementById('level-complete-modal');
    if (modal) {
      document.getElementById('complete-level').textContent = this.toRoman(this.levelIndex);
      const starsEl = document.getElementById('stars');
      if (starsEl) {
        starsEl.textContent = Array.from({ length: 3 }, (_, i) => i < stars ? '★' : '☆').join(' ');
      }
      modal.classList.remove('hidden');
    }

    // Сохраняем прогресс уровня
    const starsByLevel = this.getStarsStore();
    starsByLevel[this.levelIndex] = Math.max(starsByLevel[this.levelIndex] || 0, stars);
    this.setStarsStore(starsByLevel);
    this.levelIndex = Math.min(this.levelIndex + 1, this.levels.length - 1);
    try { localStorage.setItem('mm_levelIndex', String(this.levelIndex)); } catch {}
    this.saveCloudDebounced();
  }

  nextLevel() {
    const modal = document.getElementById('level-complete-modal');
    if (modal) modal.classList.add('hidden');
    // Сброс уровня
    this.score = 0;
    this.combo = 0;
    this.selected = null;
    this.animating = false;
    this.cascadeLock = false;
    this.particles = [];
    this.ripples = [];
    this.generateBoard();
    this.applyLevelConfig();
    this.renderGoals();
    this.updateUI();
    this.openPrelevel();
    if (!this.hasAvailableMoves()) this.shuffleBoard();
  }

  // ---------- PRELEVEL BOOSTERS ----------

  openPrelevel() {
    this.waitingStart = true;
    const modal = document.getElementById('prelevel-modal');
    if (!modal) { this.startLevelRun(); return; }
    const box = document.getElementById('prelevel-boosters');
    if (box) {
      box.innerHTML = '';
      const b1 = this.makeBoosterChip(this.t('booster_5_moves') || '➕5', () => this.boosters.extraMoves += 5);
      const b2 = this.makeBoosterChip(this.t('booster_2_bombs') || '💣 2', () => this.boosters.randomBombs += 2);
      const b3 = this.makeBoosterChip(this.t('booster_striped') || '≡', () => this.boosters.preStriped = (this.boosters.preStriped || 0) + 1);
      const b4 = this.makeBoosterChip(this.t('booster_rainbow') || '✶', () => this.boosters.preRainbow = (this.boosters.preRainbow || 0) + 1);
      box.appendChild(b1);
      box.appendChild(b2);
      box.appendChild(b3);
      box.appendChild(b4);
    }
    modal.classList.remove('hidden');
  }

  makeBoosterChip(text, onPick) {
    const el = document.createElement('div');
    el.className = 'booster-chip';
    el.textContent = text;
    el.addEventListener('click', () => {
      onPick();
      el.style.borderColor = '#d4af37';
    });
    return el;
  }

  startLevelRun() {
    const modal = document.getElementById('prelevel-modal');
    if (modal) modal.classList.add('hidden');
    // Применяем бустеры
    if (this.boosters.extraMoves) {
      this.moves += this.boosters.extraMoves;
      this.boosters.extraMoves = 0;
    }
    if (this.boosters.randomBombs) {
      let left = this.boosters.randomBombs;
      while (left > 0) {
        const rx = Math.floor(Math.random() * this.gridSize);
        const ry = Math.floor(Math.random() * this.gridSize);
        if (this.board[ry] && this.board[ry][rx]) {
          const base = this.board[ry][rx];
          this.board[ry][rx] = this.makeSpecialFrom('bomb', rx, ry, base.char, base.color);
          left--;
        }
      }
      this.boosters.randomBombs = 0;
    }
    if (this.boosters.preStriped) {
      let left = this.boosters.preStriped;
      while (left > 0) {
        const rx = Math.floor(Math.random() * this.gridSize);
        const ry = Math.floor(Math.random() * this.gridSize);
        if (this.board[ry] && this.board[ry][rx]) {
          const base = this.board[ry][rx];
          const type = Math.random() < 0.5 ? 'stripedH' : 'stripedV';
          this.board[ry][rx] = this.makeSpecialFrom(type, rx, ry, base.char, base.color);
          left--;
        }
      }
      this.boosters.preStriped = 0;
    }
    if (this.boosters.preRainbow) {
      let left = this.boosters.preRainbow;
      while (left > 0) {
        const rx = Math.floor(Math.random() * this.gridSize);
        const ry = Math.floor(Math.random() * this.gridSize);
        if (this.board[ry] && this.board[ry][rx]) {
          const base = this.board[ry][rx];
          this.board[ry][rx] = this.makeSpecialFrom('rainbow', rx, ry, base.char, base.color);
          left--;
        }
      }
      this.boosters.preRainbow = 0;
    }
    this.updateUI();
    if (!this.timerInterval) this.startTimer();
    this.waitingStart = false;
    // Вступительный эффект уровня
    const cx = this.canvas.width / 2, cy = this.canvas.height / 2;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const x2 = cx + Math.cos(a) * 220;
      const y2 = cy + Math.sin(a) * 220;
      this.beams.push({ x1: cx, y1: cy, x2, y2, color: '#d4af37', life: 20, maxLife: 20 });
    }
  }


  closeDaily() {
    const modal = document.getElementById('daily-modal');
    if (modal) modal.classList.add('hidden');
  }

  claimDaily() {
    const today = new Date().toDateString();
    const last = localStorage.getItem('dailyDate');
    if (last !== today) {
      this.score += 100;
      localStorage.setItem('dailyDate', today);
      this.cloud.dailyDate = today;
      this.saveCloudDebounced();
      this.updateUI();
    }
    this.closeDaily();
  }

  openSettings() {
    const modal = document.getElementById('settings-modal');
    if (!modal) return;
    // sync volumes
    const sfxRange = document.getElementById('sfx-range');
    if (sfxRange) {
      try {
        const val = Number(localStorage.getItem('sfxVolume') || this.cloud.sfxVolume || 0.8);
        sfxRange.value = String(val);
      } catch {}
      sfxRange.addEventListener('input', (e) => {
        const v = Number(e.target.value);
        Howler.volume(v);
        try { localStorage.setItem('sfxVolume', String(v)); } catch {}
        this.cloud.sfxVolume = v;
        this.saveCloudDebounced();
      }, { once: true });
    }
    // запуск/стоп музыки по открытию настроек (как быстрый тест)
    try { if (this.music && !this.music.playing()) this.music.play(); } catch {}
    modal.classList.remove('hidden');
  }

  closeSettings() {
    const modal = document.getElementById('settings-modal');
    if (modal) modal.classList.add('hidden');
  }

  rewardedTime() {
    // Яндекс SDK: показ вознаграждаемого видео
    if (this.yg && this.yg.adv && this.yg.adv.showRewardedVideo) {
      this.yg.adv.showRewardedVideo({
        callbacks: {
          onOpen: () => {},
          onRewarded: () => {
            this.timer += 30;
            this.updateTimerUI();
            const over = document.getElementById('game-over-modal');
            if (over) over.classList.add('hidden');
            if (!this.timerInterval) this.startTimer();
          },
          onClose: () => {},
          onError: () => {
            // Фолбэк
            this.timer += 30;
            this.updateTimerUI();
            const over = document.getElementById('game-over-modal');
            if (over) over.classList.add('hidden');
            if (!this.timerInterval) this.startTimer();
          }
        }
      });
      return;
    }
    // Фолбэк без SDK
    this.timer += 30;
    this.updateTimerUI();
    const over = document.getElementById('game-over-modal');
    if (over) over.classList.add('hidden');
    if (!this.timerInterval) this.startTimer();
  }

  async submitLeaderboard(score) {
    try {
      if (!this.yg || !this.yg.leaderboards) return;
      // Убедимся в авторизации игрока (повторная тихая попытка)
      if (!this.player) {
        try { this.player = await this.yg.getPlayer({ scopes: false }); } catch {}
      }
      await this.yg.leaderboards.getLeaderboardPlayerEntry('anima_score').catch(() => {});
      await this.yg.leaderboards.setLeaderboardScore('anima_score', score);
    } catch (e) {
      // тихо игнорируем
    }
  }

  showInterstitial() {
    try {
      if (this.yg && this.yg.adv && this.yg.adv.showFullscreenAdv) {
        this.yg.adv.showFullscreenAdv({
          callbacks: {
            onOpen: () => {},
            onClose: () => {},
            onError: () => {}
          }
        });
      }
    } catch {}
  }
}

// --- Запуск после загрузки страницы ---
window.addEventListener('load', () => {
  new GothicMatch3();
});
