<template>
  <view class="page" :class="{ 'is-uhd': screenHeight >= 1400 }" :style="pageBoxStyle">
    <view class="bg-layer"></view>
    <view class="spot-layer"></view>

    <view class="left-section">
      <view class="score-wrap">
        <view v-if="!currentImage" class="empty">未找到图片。</view>
        <view v-else class="canvas">
          <image class="score-image" :src="currentImage" mode="aspectFit" :show-menu-by-longpress="true" :fade-show="false" @load="onImageLoad" @error="onImageError" />
          <image v-if="preloadSrc" class="score-preload" :src="preloadSrc" mode="aspectFit" />
          <view v-if="imageLoadError" class="img-error">
            <text>图片加载失败：{{ currentImage }}</text>
          </view>
        </view>
      </view>
    </view>

    <view class="right-section">
      <view class="sidebar-fest-mini">
        <text class="mini-lunar">农历 {{ lunarText }}</text>
        <text v-if="holidayText" class="mini-holiday">{{ holidayText }}</text>
        <text v-else class="mini-holiday muted">今日无节</text>
      </view>

      <view class="sidebar-panel time-info-block">
        <view class="time-main">
          <text class="section-label">TIME</text>
          <text class="current-time">{{ currentTimeShort }}</text>
          <text class="current-date-cn">{{ chineseDateText }}</text>
        </view>
        <image class="season-mark" :src="seasonImage" mode="aspectFit" />
      </view>

      <view class="sidebar-panel info-block">
        <text class="section-label">SHEET</text>
        <text class="sheet-title">{{ displayTitle }}</text>
        <text class="page-info">{{ displaySubtitle }} · {{ pageMetaLine }}</text>
      </view>

      <view class="sidebar-panel metro-block">
        <view class="metro-header">
          <text class="section-label">METRONOME</text>
          <text class="metro-status" :class="{ running: enabled }">{{ enabled ? '已启动' : '已停止' }}</text>
        </view>

        <view class="metro-bpm-row">
          <view class="metro-icon">
            <image class="metro-icon-img" src="/static/violin.png" mode="aspectFit" />
          </view>
          <text class="bpm-value">{{ bpm }}</text>
          <text class="bpm-unit">BPM</text>
          <view class="sig-side">
            <text class="sig-value">{{ beatsPerBar }}/{{ beatDenominator }}</text>
            <text class="sig-label">TIME SIGNATURE</text>
          </view>
        </view>

        <view class="beat-display">
          <view class="beat-dots">
            <view
              v-for="n in beatsPerBar"
              :key="'beat-' + n"
              class="beat-dot"
              :class="{ active: enabled && currentBeat === n }"
            />
          </view>
          <text class="beat-caption">第 {{ currentBeatLabel }} 拍</text>
        </view>
      </view>

      <view class="sidebar-panel info-block">
        <text class="section-label">ACCOMPANIMENT</text>
        <text class="sheet-title">{{ accompanimentLabel }}</text>
        <text class="acc-status" :class="{ playing: audioStatus === 'playing' }">{{ accompanimentStatusText }}</text>
      </view>
    </view>

    <MetronomePanel
      :visible="panelVisible"
      :active-index="panelIndex"
      :bpm="bpm"
      :beats-per-bar="beatsPerBar"
      :beat-denominator="beatDenominator"
      :enabled="enabled"
      :accompaniment-label="accompanimentLabel"
      @toggle="toggleMetronome"
      @acc-prev="switchAccompaniment(-1)"
      @acc-next="switchAccompaniment(1)"
      @acc-toggle="toggleAccompaniment"
      @bpmDown="adjustBpm(-1)"
      @bpmUp="adjustBpm(1)"
      @beatDown="setBeatsPerBar(beatsPerBar - 1)"
      @beatUp="setBeatsPerBar(beatsPerBar + 1)"
      @beatDenDown="setBeatDenominator(beatDenominator - 1)"
      @beatDenUp="setBeatDenominator(beatDenominator + 1)"
      @close="panelVisible = false"
    />

  </view>
</template>

<script>
import { getFlatImagesFromStatic } from '@/src/data/flatImages';
import { getMergedSheetList, refreshMetronomeSettings, updateSheetMetronome } from '@/src/api/sheetApi';
import { getLocalSyncedImages, updateLocalSyncedMetronome } from '@/src/utils/syncImages';
import { applyMetronomeFields, clampBeatPart, clampBpm } from '@/src/utils/metronome';
import { getCalendarExtra, solarTermImageIndex } from '@/src/utils/calendarCn';
import { disableAndroidTvFocusHighlight } from '@/src/utils/tvFocus';
import { readTvViewport } from '@/src/utils/tvViewport';
import MetronomePanel from '@/components/MetronomePanel.vue';

const KEY_MAP = {
  4: 'back', 13: 'enter', 19: 'up', 20: 'down', 21: 'left', 22: 'right',
  23: 'enter', 27: 'back', 37: 'left', 38: 'up', 39: 'right', 40: 'down',
  66: 'enter', 82: 'menu', 96: 'enter', 160: 'enter', 176: 'menu'
};

function resolveKey(evt) {
  if (typeof evt === 'number') return KEY_MAP[evt] || '';
  const byKey = (evt && evt.key) || '';
  if (byKey === 'Enter') return 'enter';
  if (byKey === 'NumpadEnter') return 'enter';
  if (byKey === 'Up') return 'up';
  if (byKey === 'Down') return 'down';
  if (byKey === 'Left') return 'left';
  if (byKey === 'Right') return 'right';
  if (byKey === 'ArrowUp') return 'up';
  if (byKey === 'ArrowDown') return 'down';
  if (byKey === 'ArrowLeft') return 'left';
  if (byKey === 'ArrowRight') return 'right';
  if (byKey === 'Escape') return 'back';
  if (byKey === 'ContextMenu') return 'menu';
  const byCode = (evt && evt.code) || '';
  if (byCode === 'NumpadEnter' || byCode === 'Enter') return 'enter';
  if (byCode === 'ArrowUp') return 'up';
  if (byCode === 'ArrowDown') return 'down';
  if (byCode === 'ArrowLeft') return 'left';
  if (byCode === 'ArrowRight') return 'right';
  const rawCode = evt && (evt.keyCode || evt.which || evt.keycode || (evt.detail && evt.detail.keyCode) || (evt.nativeEvent && evt.nativeEvent.keyCode));
  const code = Number(rawCode) || 0;
  return KEY_MAP[code] || '';
}

export default {
  components: { MetronomePanel },
  data() {
    return {
      images: [],
      pageIndex: 0,
      panelVisible: false,
      panelIndex: 0,
      bpm: 80,
      beatsPerBar: 4,
      beatDenominator: 4,
      enabled: false,
      currentBeat: 0,
      nativeSoundPool: null,
      nativeSoundId: 0,
      nativeSoundReady: false,
      nativeToneGen: null,
      webAudioContext: null,
      audioMode: '',
      isStartingMetronome: false,
      timer: null,
      beatIndex: 0,
      imageLoadError: false,
      preloadSrc: '',
      lastToggleAt: 0,
      lastRemoteKey: '',
      lastRemoteAt: 0,
      listenersBound: false,
      appKeyHandler: null,
      panelCloseLockUntil: 0,
      lastNavAt: 0,
      navBlockUntil: 0,
      now: Date.now(),
      timeClockTimer: null,
      metronomePersistTimer: null,
      metronomePersistSeq: 0,
      screenWidth: 1920,
      screenHeight: 1080,
      safeX: 106,
      safeY: 54,
      accompaniments: [],
      accompanimentIndex: 0,
      audioStatus: 'idle',
      audioCtx: null,
      audioByWork: null,
      loadedWorkId: '',
    };
  },
  computed: {
    pageBoxStyle() {
      return {
        width: `${this.screenWidth}px`,
        height: `${this.screenHeight}px`,
        padding: `${this.safeY}px ${this.safeX}px`,
        boxSizing: 'border-box'
      };
    },
    totalPages() { return this.images.length; },
    currentTitle() {
      const item = this.images[this.pageIndex];
      if (!item) return '乐谱预览';
      return item.title || '乐谱预览';
    },
    displayTitle() {
      const raw = this.currentTitle || '乐谱详情';
      const name = String(raw).split('/').pop() || raw;
      return name;
    },
    displaySubtitle() {
      const item = this.images[this.pageIndex];
      if (item && item.workPageCount) {
        return `第 ${Number(item.workPageIndex) + 1} / ${item.workPageCount} 页`;
      }
      return `第 ${this.pageIndex + 1} / ${this.totalPages || 1} 页`;
    },
    pageMetaLine() {
      return `${this.bpm} BPM · ${this.beatsPerBar}/${this.beatDenominator}`;
    },
    calendarExtra() {
      return getCalendarExtra(this.now);
    },
    lunarText() {
      return this.calendarExtra.lunarText || '';
    },
    holidayText() {
      return this.calendarExtra.holidayText || '';
    },
    currentBeatLabel() {
      return this.currentBeat > 0 ? this.currentBeat : 1;
    },
    currentTimeShort() {
      const date = new Date(this.now);
      const h = String(date.getHours()).padStart(2, '0');
      const m = String(date.getMinutes()).padStart(2, '0');
      const s = String(date.getSeconds()).padStart(2, '0');
      return `${h}:${m}:${s}`;
    },
    chineseDateText() {
      const date = new Date(this.now);
      const months = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
      const days = ['日', '一', '二', '三', '四', '五', '六'];
      const month = months[date.getMonth()];
      const day = date.getDate();
      const weekday = days[date.getDay()];
      return `${month}月${day}日 星期${weekday}`;
    },
    currentAccompaniment() {
      return this.accompaniments[this.accompanimentIndex] || null;
    },
    accompanimentLabel() {
      return this.currentAccompaniment ? this.currentAccompaniment.title : '无';
    },
    accompanimentStatusText() {
      if (!this.currentAccompaniment) return '未播放';
      if (this.audioStatus === 'playing') return '播放中';
      if (this.audioStatus === 'paused') return '已暂停';
      if (this.audioStatus === 'ended') return '已播完';
      return '未播放';
    },
    currentImage() {
      const item = this.images[this.pageIndex];
      const src = item ? item.src : '';
      return src ? src.replace(/\/thumb_/g, '/') : '';
    },
    seasonImage() {
      const index = solarTermImageIndex(this.now);
      return `/static/seasons/${index < 10 ? '0' : ''}${index}.png`;
    }
  },
  async onLoad(query) {
    const raw = uni.getStorageSync('sheet_flat_list');
    if (raw) {
      try { this.images = JSON.parse(raw); } catch (e) { this.images = []; }
    }
    if (!this.images.length) {
      // 优先读取本地同步数据
      const syncedImages = getLocalSyncedImages();
      if (syncedImages && syncedImages.length) {
        this.images = syncedImages;
      } else {
        const localSheets = getFlatImagesFromStatic();
        this.images = await getMergedSheetList(localSheets);
      }
    }
    this.images = await refreshMetronomeSettings(this.images);
    try {
      uni.setStorageSync('sheet_flat_list', JSON.stringify(this.images));
    } catch (e) {
      // ignore
    }
    this.pageIndex = Math.max(0, Math.min(this.images.length - 1, Number((query && query.index) || 0)));
    this.loadCurrentBpm();
    this.initAudio();
    this.loadAccompaniment();
  },
  onBackPress() {
    const now = Date.now();
    if (this.panelVisible) {
      this.closePanelSafely();
      return true;
    }
    // 面板刚关闭后的保护期内，阻止返回
    if (now < this.panelCloseLockUntil) {
      return true;
    }
    if (this.enabled) {
      this.stopMetronome();
      return true;
    }
    return false;
  },
  onShow() {
    this.initViewport();
    this.navBlockUntil = Date.now() + 900;
    this.bindKeys();
    if (!this.audioMode) this.initAudio();
    this.startTimeClock();
    this.setScreenAlwaysOn();
    disableAndroidTvFocusHighlight();
    setTimeout(() => disableAndroidTvFocusHighlight(), 120);
  },
  onHide() {
    this.unbindKeys();
    this.stopTimeClock();
    this.releaseScreenAlwaysOn();
  },
  mounted() {
    this.initViewport();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.initViewport);
    }
    this.bindKeys();
  },
  onUnload() {
    this.cleanup();
  },
  beforeDestroy() {
    this.cleanup();
  },
  methods: {
    setScreenAlwaysOn() {
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.device) {
        try {
          plus.device.setWakelock(true);
          console.log('[ScreenAlwaysOn] 已启用屏幕常亮');
        } catch (e) {
          console.warn('[ScreenAlwaysOn] 启用失败:', e);
        }
      }
      // #endif
    },
    releaseScreenAlwaysOn() {
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.device) {
        try {
          plus.device.setWakelock(false);
          console.log('[ScreenAlwaysOn] 已释放屏幕常亮');
        } catch (e) {
          console.warn('[ScreenAlwaysOn] 释放失败:', e);
        }
      }
      // #endif
    },
    bindKeys() {
      this.unbindKeys();
      if (typeof window !== 'undefined') window.addEventListener('keydown', this.onKeyDown);
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.key) {
        this.appKeyHandler = (evt) => this.onKeyDown(evt);
        plus.key.addEventListener('keydown', this.appKeyHandler);
      }
      // #endif
      this.listenersBound = true;
    },
    unbindKeys() {
      if (!this.listenersBound) return;
      if (typeof window !== 'undefined') window.removeEventListener('keydown', this.onKeyDown);
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.key && this.appKeyHandler) {
        plus.key.removeEventListener('keydown', this.appKeyHandler);
      }
      // #endif
      this.listenersBound = false;
    },
    startTimeClock() {
      this.stopTimeClock();
      const tick = () => {
        this.now = Date.now();
      };
      tick();
      const delay = 1000 - (Date.now() % 1000);
      this.timeClockTimer = setTimeout(() => {
        tick();
        this.timeClockTimer = setInterval(tick, 1000);
      }, delay);
    },
    stopTimeClock() {
      if (!this.timeClockTimer) return;
      clearTimeout(this.timeClockTimer);
      clearInterval(this.timeClockTimer);
      this.timeClockTimer = null;
    },
    initViewport() {
      const box = readTvViewport({ width: this.screenWidth, height: this.screenHeight });
      this.screenWidth = box.width;
      this.screenHeight = box.height;
      this.safeX = box.safeX;
      this.safeY = box.safeY;
    },
    cleanup() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', this.initViewport);
      }
      this.unbindKeys();
      this.stopMetronome();
      this.destroyAccompanimentAudio();
      this.stopTimeClock();
      this.flushMetronomePersist();
      // #ifdef APP-PLUS
      if (this.nativeSoundPool) {
        try { this.nativeSoundPool.release(); } catch (e) { /* 忽略 */ }
        this.nativeSoundPool = null;
      }
      if (this.nativeToneGen) {
        try { this.nativeToneGen.release(); } catch (e) { /* 忽略 */ }
        this.nativeToneGen = null;
      }
      // #endif
      if (this.webAudioContext) {
        try { this.webAudioContext.close(); } catch (e) { /* 忽略 */ }
        this.webAudioContext = null;
      }
    },
    initAudio() {
      if (this.audioMode) return;
      // #ifdef APP-PLUS
      this.initNativeAudio();
      return;
      // #endif
      // H5 使用 Web Audio API
      this.initWebAudio();
    },
    initNativeAudio() {
      // #ifdef APP-PLUS
      if (typeof plus === 'undefined' || !plus.android) {
        this.initWebAudio();
        return;
      }
      // 初始化 ToneGenerator（即时可用，确认有效的方案）
      try {
        const ToneGenerator = plus.android.importClass('android.media.ToneGenerator');
        // AudioManager.STREAM_MUSIC = 3, volume = 100
        this.nativeToneGen = new ToneGenerator(3, 100);
        // ToneGenerator 已确认可以发声，立即设为主模式
        this.audioMode = 'tonegen';
      } catch (e) {
        console.log('[节拍器] ToneGenerator 初始化失败:', e.message || e);
      }

      // 后台尝试 SoundPool（加载 mp3 音效，音质更好）
      // 即使失败也不影响 ToneGenerator 正常工作
      try {
        const SoundPool = plus.android.importClass('android.media.SoundPool');
        this.nativeSoundPool = new SoundPool(4, 3, 0);

        let filePath = plus.io.convertLocalFileSystemURL('_www/static/freesound.mp3');
        if (filePath && filePath.indexOf('file://') === 0) {
          filePath = filePath.replace('file://', '');
        }

        if (filePath) {
          this.nativeSoundId = this.nativeSoundPool.load(filePath, 1);
          // SoundPool 加载是异步的，延迟后尝试试播
          // 如果 soundId > 0 才升级模式
          setTimeout(() => {
            if (this.nativeSoundId > 0) {
              this.nativeSoundReady = true;
              this.audioMode = 'soundpool';
            }
          }, 800);
        }
      } catch (e) {
        // SoundPool 失败不影响 ToneGenerator
      }

      if (this.audioMode) return;

      // 原生都失败了，降级到 Web Audio API
      this.initWebAudio();
      // #endif
    },
    initWebAudio() {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          this.webAudioContext = new AC();
          this.audioMode = 'webaudio';
        }
      } catch (e) {
        console.log('[节拍器] Web Audio API 初始化失败:', e.message || e);
      }
    },
    playNativeTone() {
      // TONE_DTMF_STAR = 10，最高频的 DTMF 音（* 键），极其清脆像敲击硬物
      if (!this.nativeToneGen) return false;
      try { this.nativeToneGen.startTone(10, 25); } catch (e) { /* 忽略 */ }
      return true;
    },
    playClick() {
      const mode = this.audioMode;
      // #ifdef APP-PLUS
      if (mode === 'soundpool' && this.nativeSoundPool && this.nativeSoundReady) {
        // SoundPool.play 返回非0表示成功
        let streamId = 0;
        try { streamId = this.nativeSoundPool.play(this.nativeSoundId, 1.0, 1.0, 1, 0, 1.0); } catch (e) { /* 忽略 */ }
        // 如果 SoundPool 播放失败，降级回 ToneGenerator
        if (!streamId && this.nativeToneGen) {
          this.audioMode = 'tonegen';
          return this.playNativeTone();
        }
        return true;
      }
      if (this.nativeToneGen) {
        return this.playNativeTone();
      }
      // #endif

      // H5: Web Audio API 模拟节拍器"哒"声
      if (this.webAudioContext) {
        try {
          const ctx = this.webAudioContext;
          if (ctx.state === 'suspended') ctx.resume();
          const t = ctx.currentTime;

          // 用两个振荡器叠加模拟木质节拍器的"哒"声
          // 高频短脉冲（攻击感）
          const osc1 = ctx.createOscillator();
          const gain1 = ctx.createGain();
          osc1.connect(gain1);
          gain1.connect(ctx.destination);
          osc1.frequency.value = 1500;
          osc1.type = 'sine';
          gain1.gain.setValueAtTime(0.6, t);
          gain1.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
          osc1.start(t);
          osc1.stop(t + 0.03);

          // 中频共鸣（木质感）
          const osc2 = ctx.createOscillator();
          const gain2 = ctx.createGain();
          osc2.connect(gain2);
          gain2.connect(ctx.destination);
          osc2.frequency.value = 800;
          osc2.type = 'triangle';
          gain2.gain.setValueAtTime(0.3, t);
          gain2.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
          osc2.start(t);
          osc2.stop(t + 0.06);

          return true;
        } catch (e) { /* 忽略 */ }
      }
      return false;
    },
    startMetronome() {
      if (this.enabled || this.timer || this.isStartingMetronome) return;
      if (!this.audioMode) this.initAudio();
      this.isStartingMetronome = true;
      this.playClick();
      setTimeout(() => {
        if (!this.isStartingMetronome) return;
        this.playClick();
      }, 170);
      setTimeout(() => {
        if (!this.isStartingMetronome) return;
        this.enabled = true;
        this.currentBeat = 1;
        this.beatIndex = 1;
        const step = Math.max(120, Math.floor(60000 / this.bpm));
        this.timer = setInterval(() => {
          if (!this.enabled) return;
          this.currentBeat = (this.currentBeat % this.beatsPerBar) + 1;
          this.beatIndex += 1;
          this.playClick();
        }, step);
        this.isStartingMetronome = false;
      }, 360);
    },
    stopMetronome() {
      this.isStartingMetronome = false;
      this.enabled = false;
      this.currentBeat = 0;
      if (this.timer) { clearInterval(this.timer); this.timer = null; }
    },
    toggleMetronome() {
      const now = Date.now();
      if (now - this.lastToggleAt < 400) return;
      this.lastToggleAt = now;
      if (this.enabled) this.stopMetronome(); else this.startMetronome();
    },
    adjustBpm(delta) {
      this.bpm = clampBpm(Number(this.bpm) + delta, this.bpm);
      if (this.enabled) {
        this.stopMetronome();
        this.startMetronome();
      }
      this.persistCurrentMetronome();
    },
    setBeatsPerBar(next) {
      this.beatsPerBar = clampBeatPart(next, this.beatsPerBar || 4);
      if (this.currentBeat > this.beatsPerBar) this.currentBeat = 1;
      this.persistCurrentMetronome();
    },
    setBeatDenominator(next) {
      this.beatDenominator = clampBeatPart(next, this.beatDenominator || 4);
      this.persistCurrentMetronome();
    },
    persistCurrentMetronome() {
      const item = this.images[this.pageIndex];
      if (!item) return;
      applyMetronomeFields(item, {
        bpm: this.bpm,
        beatsPerBar: this.beatsPerBar,
        beatDenominator: this.beatDenominator,
      });
      item.localMetronomeUpdatedAt = Date.now();
      this.bpm = item.bpm;
      this.beatsPerBar = item.beatsPerBar;
      this.beatDenominator = item.beatDenominator;
      try {
        uni.setStorageSync('sheet_flat_list', JSON.stringify(this.images));
      } catch (e) {
        // ignore
      }
      updateLocalSyncedMetronome(item.id, {
        bpm: item.bpm,
        beatsPerBar: item.beatsPerBar,
        beatDenominator: item.beatDenominator,
        localMetronomeUpdatedAt: item.localMetronomeUpdatedAt,
      });
      this.scheduleMetronomePersist(item);
    },
    scheduleMetronomePersist(item) {
      if (this.metronomePersistTimer) {
        clearTimeout(this.metronomePersistTimer);
        this.metronomePersistTimer = null;
      }
      const payload = {
        id: item.id,
        bpm: item.bpm,
        beatsPerBar: item.beatsPerBar,
        beatDenominator: item.beatDenominator,
      };
      this.metronomePersistTimer = setTimeout(() => {
        this.metronomePersistTimer = null;
        this.writeMetronomeToServer(payload);
      }, 450);
    },
    flushMetronomePersist() {
      if (!this.metronomePersistTimer) return;
      clearTimeout(this.metronomePersistTimer);
      this.metronomePersistTimer = null;
      const item = this.images[this.pageIndex];
      if (!item) return;
      this.writeMetronomeToServer({
        id: item.id,
        bpm: item.bpm,
        beatsPerBar: item.beatsPerBar,
        beatDenominator: item.beatDenominator,
      });
    },
    async writeMetronomeToServer(payload) {
      if (!payload || !payload.id) return;
      const seq = ++this.metronomePersistSeq;
      const ok = await updateSheetMetronome(payload.id, {
        bpm: payload.bpm,
        beatsPerBar: payload.beatsPerBar,
        beatDenominator: payload.beatDenominator,
      });
      if (!ok || seq !== this.metronomePersistSeq) return;
      const item = this.images.find((x) => x.id === payload.id);
      if (item) {
        item.localMetronomeUpdatedAt = Date.now();
        updateLocalSyncedMetronome(item.id, {
          bpm: item.bpm,
          beatsPerBar: item.beatsPerBar,
          beatDenominator: item.beatDenominator,
          localMetronomeUpdatedAt: item.localMetronomeUpdatedAt,
        });
      }
    },
    nextPage() {
      this.turnPage(1);
    },
    prevPage() {
      this.turnPage(-1);
    },
    turnPage(delta) {
      if (!this.totalPages) return;
      const next = this.pageIndex + delta;
      if (next < 0 || next >= this.totalPages) return;
      const prevWork = (this.images[this.pageIndex] || {}).workId || '';
      this.flushMetronomePersist();
      this.pageIndex = next;
      this.imageLoadError = false;
      this.loadCurrentBpm();
      const nextWork = (this.images[this.pageIndex] || {}).workId || '';
      if (nextWork !== prevWork) this.loadAccompaniment();
    },
    loadCurrentBpm() {
      const item = this.images[this.pageIndex];
      if (!item) return;
      const nextBpm = clampBpm(item.bpm, this.bpm || 80);
      const nextBeatNumerator = clampBeatPart(
        item.beatsPerBar ?? item.beatNumerator ?? item.beat_numerator,
        this.beatsPerBar || 4
      );
      const nextBeatDenominator = clampBeatPart(
        item.beatDenominator ?? item.beat_denominator,
        this.beatDenominator || 4
      );
      const shouldRestart = this.enabled && this.bpm !== nextBpm;
      if (shouldRestart) this.stopMetronome();
      this.bpm = nextBpm;
      this.beatsPerBar = nextBeatNumerator;
      this.beatDenominator = nextBeatDenominator;
      if (this.currentBeat > this.beatsPerBar) this.currentBeat = 1;
      if (shouldRestart) {
        this.$nextTick(() => {
          this.startMetronome();
        });
      }
    },
    onImageLoad() {
      this.imageLoadError = false;
      const item = this.images[this.pageIndex + 1];
      const src = item && item.src ? String(item.src).replace(/\/thumb_/g, '/') : '';
      this.preloadSrc = src && src !== this.currentImage ? src : '';
    },
    onImageError() { this.imageLoadError = true; },
    openPanelSafely() {
      this.panelVisible = true;
      this.panelIndex = 0;
      this.panelCloseLockUntil = 0;
      this.navBlockUntil = Date.now() + 900;
    },
    closePanelSafely() {
      this.panelVisible = false;
      this.panelCloseLockUntil = Date.now() + 800;
      this.navBlockUntil = Date.now() + 900;
      this.flushMetronomePersist();
    },
    stopRemoteEvent(evt) {
      if (!evt) return;
      evt.preventDefault && evt.preventDefault();
      evt.stopPropagation && evt.stopPropagation();
    },
    updatePanelByKey(key) {
      if (key === 'up') { this.panelIndex = Math.max(0, this.panelIndex - 1); return; }
      if (key === 'down') { this.panelIndex = Math.min(4, this.panelIndex + 1); return; }
      if (key === 'enter') {
        if (this.panelIndex === 3) {
          this.toggleMetronome();
          this.closePanelSafely();
        } else if (this.panelIndex === 4) {
          this.toggleAccompaniment();
        }
        return;
      }
      if (this.panelIndex === 0) { if (key === 'left') this.adjustBpm(-1); if (key === 'right') this.adjustBpm(1); return; }
      if (this.panelIndex === 1) {
        if (key === 'left') this.setBeatsPerBar(this.beatsPerBar - 1);
        if (key === 'right') this.setBeatsPerBar(this.beatsPerBar + 1);
        return;
      }
      if (this.panelIndex === 2) {
        if (key === 'left') this.setBeatDenominator(this.beatDenominator - 1);
        if (key === 'right') this.setBeatDenominator(this.beatDenominator + 1);
        return;
      }
      if (this.panelIndex === 4) {
        if (key === 'left') this.switchAccompaniment(-1);
        if (key === 'right') this.switchAccompaniment(1);
      }
    },
    ensureAudioMap() {
      if (this.audioByWork) return;
      let payload = null;
      try {
        const raw = uni.getStorageSync('sheet_work_audio');
        payload = raw ? JSON.parse(raw) : null;
      } catch (e) {
        payload = null;
      }
      const byWork = payload && payload.byWork && typeof payload.byWork === 'object' ? payload.byWork : {};
      if (payload && payload.workId && !byWork[payload.workId]) {
        byWork[payload.workId] = payload.accompaniments || [];
      }
      this.audioByWork = byWork;
      this.legacyAccompaniments = payload && Array.isArray(payload.accompaniments) ? payload.accompaniments : [];
    },
    loadAccompaniment() {
      this.ensureAudioMap();
      const page = this.images[this.pageIndex] || {};
      const workId = page.workId || '';
      if (workId && workId === this.loadedWorkId) return;
      this.loadedWorkId = workId;
      const listed = workId && this.audioByWork[workId];
      const source = Array.isArray(listed) ? listed : (!workId ? this.legacyAccompaniments : []);
      this.accompaniments = (source || []).filter((item) => item && item.src);
      const preferred = this.accompaniments.findIndex((item) => item.isDefault);
      this.accompanimentIndex = preferred >= 0 ? preferred : 0;
      this.audioStatus = 'idle';
      this.mountAccompanimentAudio();
    },
    mountAccompanimentAudio() {
      this.destroyAccompanimentAudio();
      const current = this.currentAccompaniment;
      if (!current || typeof uni === 'undefined' || typeof uni.createInnerAudioContext !== 'function') return;
      const ctx = uni.createInnerAudioContext();
      ctx.autoplay = false;
      ctx.src = current.src;
      ctx.onPlay(() => { this.audioStatus = 'playing'; });
      ctx.onPause(() => { this.audioStatus = 'paused'; });
      ctx.onStop(() => {
        if (this.audioStatus !== 'ended') this.audioStatus = 'idle';
      });
      ctx.onEnded(() => { this.audioStatus = 'ended'; });
      ctx.onError(() => { this.audioStatus = 'idle'; });
      this.audioCtx = ctx;
    },
    destroyAccompanimentAudio() {
      if (!this.audioCtx) return;
      try { this.audioCtx.stop(); } catch (e) { /* 忽略 */ }
      try { this.audioCtx.destroy(); } catch (e) { /* 忽略 */ }
      this.audioCtx = null;
      this.audioStatus = 'idle';
    },
    toggleAccompaniment() {
      if (!this.audioCtx) return;
      if (this.audioStatus === 'playing') {
        this.audioCtx.pause();
        return;
      }
      if (this.audioStatus === 'ended') {
        try { this.audioCtx.seek(0); } catch (e) { /* 忽略 */ }
      }
      this.audioCtx.play();
    },
    switchAccompaniment(delta) {
      if (this.accompaniments.length < 2) return;
      const count = this.accompaniments.length;
      this.accompanimentIndex = (this.accompanimentIndex + delta + count) % count;
      this.audioStatus = 'idle';
      this.mountAccompanimentAudio();
    },
    onKeyDown(evt) {
      if (evt && evt.type === 'keyup') return;
      const key = resolveKey(evt);
      if (!key) return;
      const now = Date.now();
      const isRepeat = !!(evt && evt.repeat);
      const panelStep = this.panelVisible && (key === 'up' || key === 'down');
      // 同一次按键会从页面和系统各来一次。方向键只合并这一对，避免跳行；
      // 设置面板里按住上下键时按重复节奏逐行移动。
      const gap = panelStep ? (isRepeat ? 80 : 36) : (key === 'enter' || key === 'menu' || key === 'back' ? 400 : 36);
      if (key === this.lastRemoteKey && now - this.lastRemoteAt < gap) {
        this.stopRemoteEvent(evt);
        return;
      }
      if (isRepeat && !panelStep) return;
      this.lastRemoteKey = key;
      this.lastRemoteAt = now;
      this.stopRemoteEvent(evt);
      if (!this.panelVisible && now < this.panelCloseLockUntil) return;

      if (this.panelVisible) {
        this.updatePanelByKey(key);
        if (key === 'menu' || key === 'back') this.closePanelSafely();
        return;
      }

      if (key === 'left' || key === 'right') {
        evt.preventDefault && evt.preventDefault();
        if (now < this.navBlockUntil) return;
        if (now - this.lastNavAt < 220) return;
        this.lastNavAt = now;
        if (key === 'left') this.prevPage();
        else this.nextPage();
      }
      else if (key === 'up') { evt.preventDefault && evt.preventDefault(); this.adjustBpm(1); }
      else if (key === 'down') { evt.preventDefault && evt.preventDefault(); this.adjustBpm(-1); }
      else if (key === 'enter') {
        evt.preventDefault && evt.preventDefault();
        this.toggleMetronome();
      }
      else if (key === 'menu') { evt.preventDefault && evt.preventDefault(); this.openPanelSafely(); }
      else if (key === 'back') {
        evt.preventDefault && evt.preventDefault();
        // 如果节拍器正在运行，先停止节拍器
        if (this.enabled) {
          this.stopMetronome();
        } else {
          // 节拍器已停止，退出页面
          uni.navigateBack();
        }
      }
    }
  }
};
</script>

<style scoped>
.page {
  --sn-bg: #12151a;
  --sn-bg-elevated: #1a1f27;
  --sn-teal: #2f6f6a;
  --sn-gold: #c9a227;
  --sn-ink: #f2f4f2;
  --sn-muted: #8b949e;
  --sn-line: rgba(232, 235, 232, 0.12);
  --sidebar-w: 22%;
  overflow: hidden;
  display: flex;
  flex-direction: row;
  box-sizing: border-box;
  background: var(--sn-bg);
  position: relative;
  color: var(--sn-ink);
  font-family: "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
}
.bg-layer {
  position: absolute;
  inset: 0;
  z-index: 0;
  background:
    radial-gradient(ellipse 60% 45% at 28% -8%, rgba(47, 111, 106, 0.24), transparent 55%),
    linear-gradient(165deg, #161a21 0%, var(--sn-bg) 45%, #0e1115 100%);
}
.spot-layer {
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: repeating-linear-gradient(
    0deg,
    transparent,
    transparent 3px,
    rgba(255, 255, 255, 0.01) 3px,
    rgba(255, 255, 255, 0.01) 4px
  );
  animation: spot-breathe 8s ease-in-out infinite;
}
@keyframes spot-breathe {
  0%, 100% { opacity: 0.5; }
  50% { opacity: 0.85; }
}
.left-section,
.right-section {
  position: relative;
  z-index: 1;
}
.left-section {
  flex: 1;
  min-width: 0;
  min-height: 0;
  height: auto;
  align-self: stretch;
  padding: 0 32px 0 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}
.right-section {
  flex: 0 0 var(--sidebar-w);
  width: var(--sidebar-w);
  max-width: var(--sidebar-w);
  height: auto;
  align-self: stretch;
  min-height: 0;
  padding: 0 2px 0 16px;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  overflow: hidden;
  box-sizing: border-box;
  outline: none !important;
  box-shadow: none !important;
  -webkit-tap-highlight-color: transparent;
}
.sidebar-fest-mini {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: nowrap;
  margin-bottom: 22px;
  text-align: right;
  flex-shrink: 0;
}
.mini-lunar,
.mini-holiday {
  font-size: 13px;
  color: var(--sn-ink);
  font-weight: 600;
  letter-spacing: 0.4px;
  white-space: nowrap;
}
.mini-holiday {
  margin-left: 10px;
}
.mini-holiday.muted {
  color: var(--sn-muted);
  font-weight: 500;
}
.sidebar-panel {
  flex: 0 0 auto;
  min-width: 0;
  box-sizing: border-box;
  padding: 28px 0 26px;
  margin-bottom: 10px;
  border-bottom: 1px solid var(--sn-line);
  background: transparent;
}
.metro-block {
  flex: 1 1 auto;
  min-height: 0;
  overflow: visible;
  display: flex;
  flex-direction: column;
}
.sidebar-panel:last-child {
  border-bottom: none;
  margin-bottom: 0;
}
.section-label {
  display: block;
  font-size: 11px;
  letter-spacing: 1.6px;
  color: var(--sn-muted);
  font-weight: 700;
  margin-bottom: 12px;
}
.score-wrap {
  flex: 1;
  min-width: 0;
  min-height: 0;
  border-radius: 14px;
  background: var(--sn-bg-elevated);
  padding: 14px;
  display: flex;
  border: 1px solid var(--sn-line);
}
.canvas {
  flex: 1;
  border-radius: 8px;
  background: #f4f1ea;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  position: relative;
}
.score-image {
  width: 100%;
  height: 100%;
  display: block;
  background: #fff;
}
.score-preload {
  position: absolute;
  left: 0;
  top: 0;
  width: 2px;
  height: 2px;
  opacity: 0;
}
.empty {
  color: var(--sn-muted);
  margin-top: 50px;
  text-align: center;
  width: 100%;
  font-size: 20px;
}
.img-error {
  margin: 11px;
  padding: 8px;
  border-radius: 6px;
  background: #3b1212;
}
.img-error text {
  color: #ffc8c8;
  font-size: 12px;
}
.time-info-block {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding-top: 10px;
}
.time-main {
  flex: 1;
  min-width: 0;
}
.season-mark {
  width: 83px;
  height: 83px;
  flex: none;
  margin-left: 8px;
}
.current-time {
  display: block;
  font-size: clamp(22px, 2.8vh, 30px);
  font-weight: 700;
  color: var(--sn-gold);
  letter-spacing: 0.5px;
  text-align: left;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}
.current-date-cn {
  display: block;
  margin-top: 10px;
  font-size: 14px;
  color: var(--sn-muted);
  text-align: left;
  line-height: 1.2;
}
.sheet-title {
  display: block;
  max-height: none;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--sn-gold);
  font-size: 16px;
  font-weight: 700;
  line-height: 1.35;
  word-break: keep-all;
}
.page-info {
  display: block;
  margin-top: 10px;
  color: var(--sn-muted);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.acc-status {
  display: block;
  margin-top: 8px;
  color: var(--sn-ink);
  font-size: 13px;
  font-weight: 700;
}
.acc-status.playing {
  color: #3dbe6e;
}
.metro-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}
.metro-header .section-label {
  margin-bottom: 0;
}
.metro-status {
  color: var(--sn-ink);
  font-size: 12px;
  font-weight: 700;
}
.metro-status.running {
  color: #3dbe6e;
}
.metro-bpm-row {
  display: flex;
  align-items: center;
  margin: 18px 0 16px;
}
.metro-icon {
  margin-right: 16px;
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  background: transparent;
}
.metro-icon-img {
  width: 48px;
  height: 48px;
}
.bpm-value {
  margin-right: 12px;
  font-size: clamp(26px, 3.4vh, 34px);
  font-weight: 700;
  color: var(--sn-gold);
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.bpm-unit {
  font-size: 13px;
  color: var(--sn-muted);
  letter-spacing: 1.5px;
  font-weight: 700;
  align-self: flex-end;
  margin-bottom: 8px;
}
.sig-side {
  margin-left: 18px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  align-self: center;
  min-width: 0;
}
.sig-value {
  display: block;
  font-size: 18px;
  font-weight: 700;
  color: var(--sn-ink);
  line-height: 1.1;
}
.sig-label {
  display: block;
  margin-top: 4px;
  font-size: 10px;
  letter-spacing: 0.6px;
  color: var(--sn-muted);
  font-weight: 700;
  white-space: nowrap;
}
.beat-display {
  margin-top: 8px;
  margin-bottom: 28px;
  flex-shrink: 0;
}
.beat-dots {
  display: flex;
  flex-wrap: nowrap;
  justify-content: space-evenly;
  align-items: center;
  width: 100%;
  padding: 22px 0 24px;
  box-sizing: border-box;
}
.beat-dot {
  margin: 0;
  flex: 0 0 29px;
  width: 29px;
  height: 29px;
  border-radius: 50%;
  border: 2px solid rgba(232, 235, 232, 0.55);
  background: transparent;
  box-sizing: border-box;
  transition: background 0.12s ease, border-color 0.12s ease, transform 0.12s ease;
}
.beat-dot.active {
  background: var(--sn-gold);
  border-color: var(--sn-gold);
  transform: scale(1.08);
  box-shadow: 0 0 0 3px rgba(201, 162, 39, 0.28);
}
.beat-caption {
  display: block;
  margin-top: 4px;
  text-align: center;
  font-size: 13px;
  color: var(--sn-muted);
  letter-spacing: 0.4px;
}
.metro-actions {
  margin-top: 16px;
  display: flex;
  flex-wrap: nowrap;
  align-items: stretch;
  flex-shrink: 0;
}
.start-btn {
  flex: 1 1 auto;
  min-width: 0;
  width: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  background: var(--sn-teal) !important;
  color: #fff !important;
  border: none;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 1.5px;
  line-height: 1.3;
  padding: 16px 12px;
  height: auto;
  border-radius: 0 !important;
}
.start-btn.running {
  background: rgba(201, 162, 39, 0.9) !important;
  color: #12151a !important;
}
.start-btn::after {
  border: none;
  border-radius: 0 !important;
}
.page.is-uhd {
  --sidebar-w: 22%;
}
.page.is-uhd .section-label { font-size: 16px; margin-bottom: 14px; }
.page.is-uhd .mini-lunar { font-size: 18px; }
.page.is-uhd .mini-lunar,
.page.is-uhd .mini-holiday { font-size: 16px; }
.page.is-uhd .sidebar-panel { padding: 40px 0 36px; }
.page.is-uhd .current-time { font-size: 40px; }
.page.is-uhd .season-mark { width: 125px; height: 125px; }
.page.is-uhd .current-date-cn,
.page.is-uhd .page-info { font-size: 18px; }
.page.is-uhd .sheet-title { font-size: 22px; }
.page.is-uhd .bpm-value { font-size: 48px; }
.page.is-uhd .sig-value { font-size: 26px; }
.page.is-uhd .metro-icon { width: 76px; height: 76px; margin-right: 24px; }
.page.is-uhd .metro-icon-img { width: 76px; height: 76px; }
.page.is-uhd .beat-dot { flex-basis: 44px; width: 44px; height: 44px; margin: 0; }
.page.is-uhd .beat-caption,
.page.is-uhd .metro-status,
.page.is-uhd .sig-label { font-size: 16px; }
.page.is-uhd .start-btn { font-size: 22px; padding: 16px 14px; }
.page.is-uhd .left-section { padding-right: 28px; }
.page.is-uhd .right-section { padding-left: 18px; }
.page.is-uhd .metro-bpm-row { margin: 28px 0 24px; }
.page.is-uhd .metro-actions { margin-top: 28px; }
@media screen and (max-width: 1100px) {
  .left-section { padding-right: 20px; }
  .right-section { padding-left: 18px; }
}
@media screen and (max-height: 760px) {
  .season-mark { width: 62px; height: 62px; }
  .sidebar-panel { padding: 18px 0 16px; margin-bottom: 8px; }
  .sidebar-fest-mini { margin-bottom: 14px; }
  .metro-bpm-row { margin: 12px 0 10px; }
  .beat-display { margin-top: 6px; margin-bottom: 16px; }
  .beat-dots { padding: 14px 0 16px; }
  .start-btn { padding: 12px 10px; }
  .score-wrap { padding: 10px; }
}
</style>
