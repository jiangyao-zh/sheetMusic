<template>
  <view class="page" :class="{ 'is-uhd': screenHeight >= 1400 }" :style="pageBoxStyle">
    <view class="bg-layer"></view>
    <view class="spot-layer"></view>

    <view class="left-section">
      <view class="score-wrap">
        <view v-if="!currentImage" class="empty">未找到图片。</view>
        <view v-else class="canvas">
          <image class="score-image" :src="currentImage" mode="aspectFit" :show-menu-by-longpress="true" :fade-show="false" @load="onImageLoad" @error="onImageError" />
          <view v-if="imageLoadError" class="img-error">
            <text>图片加载失败：{{ currentImage }}</text>
          </view>
        </view>
      </view>
    </view>

    <view class="right-section">
      <view class="sidebar-fest-mini">
        <text class="mini-lunar">农历 {{ lunarText }}</text>
        <text v-if="holidayText" class="mini-holiday" :class="{ intl: holidaySource === 'international' }">{{ holidayText }}</text>
        <text v-else class="mini-holiday muted">今日无节</text>
      </view>

      <view class="sidebar-panel time-info-block">
        <text class="section-label">TIME</text>
        <text class="current-time">{{ currentTimeShort }}</text>
        <text class="current-date-cn">{{ chineseDateText }}</text>
      </view>

      <view class="sidebar-panel info-block">
        <text class="section-label">SHEET</text>
        <text class="sheet-title">{{ displayTitle }}</text>
        <text class="page-info">{{ displaySubtitle }} · {{ pageMetaLine }}</text>
      </view>

      <view class="sidebar-panel metro-block">
        <view class="metro-header">
          <text class="section-label">METRONOME</text>
          <text class="metro-status" :class="{ running: enabled }">{{ enabled ? '运行中' : '已停止' }}</text>
        </view>

        <view class="metro-bpm-row">
          <view class="metro-icon">♩</view>
          <text class="bpm-value">{{ bpm }}</text>
          <text class="bpm-unit">BPM</text>
        </view>

        <view class="metro-sig-row">
          <text class="sig-value">{{ beatsPerBar }}/{{ beatDenominator }}</text>
          <text class="sig-label">TIME SIGNATURE</text>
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

        <view class="metro-actions">
          <button
            class="start-btn"
            :class="{ running: enabled }"
            size="mini"
            @click="toggleMetronome"
          >
            {{ enabled ? '停止' : '开始' }}
          </button>
          <button
            class="open-panel-btn"
            size="mini"
            @click="togglePanelByMouse"
          >
            {{ panelVisible ? '关闭' : '设置' }}
          </button>
        </view>
      </view>
    </view>

    <MetronomePanel
      :visible="panelVisible"
      :active-index="panelIndex"
      :bpm="bpm"
      :beats-per-bar="beatsPerBar"
      :beat-denominator="beatDenominator"
      :enabled="enabled"
      @toggle="toggleMetronome"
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
import { getCalendarExtra } from '@/src/utils/calendarCn';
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
      lastToggleAt: 0,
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
    holidaySource() {
      return this.calendarExtra.holidaySource || '';
    },
    currentBeatLabel() {
      return this.currentBeat > 0 ? this.currentBeat : 1;
    },
    currentTimeShort() {
      const date = new Date(this.now);
      let h = date.getHours();
      const m = String(date.getMinutes()).padStart(2, '0');
      const ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12;
      if (h === 0) h = 12;
      return `${h}:${m} ${ampm}`;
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
    currentImage() {
      const item = this.images[this.pageIndex];
      let src = item ? item.src : '';
      // 去除URL中的 thumb_ 前缀以访问原图
      src = src.replace(/\/thumb_/g, '/');
      console.log('[详情页] 图片HTTP地址:', src);
      return src;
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
      this.now = Date.now();
      this.timeClockTimer = setInterval(() => {
        this.now = Date.now();
      }, 1000);
    },
    stopTimeClock() {
      if (this.timeClockTimer) {
        clearInterval(this.timeClockTimer);
        this.timeClockTimer = null;
      }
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
      if (now - this.lastToggleAt < 220) return;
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
      if (this.metronomePersistTimer) {
        clearTimeout(this.metronomePersistTimer);
        this.metronomePersistTimer = null;
      }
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
      if (!this.totalPages) return;
      this.flushMetronomePersist();
      this.pageIndex = Math.min(this.totalPages - 1, this.pageIndex + 1);
      this.imageLoadError = false;
      this.loadCurrentBpm();
    },
    prevPage() {
      if (!this.totalPages) return;
      this.flushMetronomePersist();
      this.pageIndex = Math.max(0, this.pageIndex - 1);
      this.imageLoadError = false;
      this.loadCurrentBpm();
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
    onImageLoad() { this.imageLoadError = false; },
    onImageError() { this.imageLoadError = true; },
    togglePanelByMouse() {
      if (this.panelVisible) {
        this.closePanelSafely();
      } else {
        this.openPanelSafely();
      }
    },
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
    updatePanelByKey(key) {
      if (key === 'up') { this.panelIndex = Math.max(0, this.panelIndex - 1); return; }
      if (key === 'down') { this.panelIndex = Math.min(3, this.panelIndex + 1); return; }
      if (key === 'enter') {
        if (this.panelIndex === 3) {
          this.toggleMetronome();
          this.closePanelSafely();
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
    },
    onKeyDown(evt) {
      if (evt && evt.repeat) return;
      const key = resolveKey(evt);
      if (!key) return;
      
      if (this.panelVisible) {
        evt && evt.preventDefault && evt.preventDefault();
        evt && evt.stopPropagation && evt.stopPropagation();
      }
      const now = Date.now();
      if (!this.panelVisible && now < this.panelCloseLockUntil) {
        evt.preventDefault && evt.preventDefault();
        return;
      }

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
        this.openPanelSafely();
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
  --sidebar-w: min(440px, 34vw);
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
  padding: 0 4px 0 28px;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  overflow: hidden;
  box-sizing: border-box;
  border-left: 1px solid var(--sn-line);
  outline: none !important;
  box-shadow: none !important;
  -webkit-tap-highlight-color: transparent;
}
.sidebar-fest-mini {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  margin-bottom: 8px;
  text-align: right;
  flex-shrink: 0;
}
.mini-lunar {
  font-size: 15px;
  color: var(--sn-ink);
  font-weight: 600;
  letter-spacing: 0.4px;
}
.mini-holiday {
  margin-top: 8px;
  font-size: 14px;
  color: var(--sn-gold);
  font-weight: 700;
  letter-spacing: 0.5px;
}
.mini-holiday.intl {
  color: rgba(47, 111, 106, 0.95);
}
.mini-holiday.muted {
  color: var(--sn-muted);
  font-weight: 500;
}
.sidebar-panel {
  flex: 0 0 auto;
  min-width: 0;
  box-sizing: border-box;
  padding: 16px 0 18px;
  margin-bottom: 6px;
  border-bottom: 1px solid var(--sn-line);
  background: transparent;
}
.metro-block {
  flex: 1 1 auto;
  min-height: 0;
  overflow: visible;
  border-bottom: none;
  display: flex;
  flex-direction: column;
}
.section-label {
  display: block;
  font-size: 13px;
  letter-spacing: 2.5px;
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
}
.score-image {
  width: 100%;
  height: 100%;
  display: block;
  background: #fff;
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
  padding-top: 10px;
}
.current-time {
  display: block;
  font-size: clamp(32px, 4.6vh, 48px);
  font-weight: 700;
  color: #fff;
  letter-spacing: 0.5px;
  text-align: left;
  line-height: 1.05;
  font-variant-numeric: tabular-nums;
}
.current-date-cn {
  display: block;
  margin-top: 10px;
  font-size: 18px;
  color: var(--sn-muted);
  text-align: left;
  line-height: 1.2;
}
.sheet-title {
  display: block;
  max-height: 2.7em;
  overflow: hidden;
  color: #fff;
  font-size: 24px;
  font-weight: 700;
  line-height: 1.35;
  word-break: break-word;
}
.page-info {
  display: block;
  margin-top: 10px;
  color: var(--sn-muted);
  font-size: 16px;
}
.metro-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.metro-header .section-label {
  margin-bottom: 0;
}
.metro-status {
  color: var(--sn-muted);
  font-size: 14px;
  font-weight: 600;
}
.metro-status.running {
  color: var(--sn-gold);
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
  border-radius: 50%;
  border: 1.5px solid rgba(242, 244, 242, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 20px;
  color: #fff;
  flex-shrink: 0;
}
.bpm-value {
  margin-right: 12px;
  font-size: clamp(36px, 5vh, 52px);
  font-weight: 700;
  color: #fff;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}
.bpm-unit {
  font-size: 16px;
  color: var(--sn-muted);
  letter-spacing: 1.5px;
  font-weight: 700;
  align-self: flex-end;
  margin-bottom: 8px;
}
.metro-sig-row {
  margin-bottom: 14px;
}
.sig-value {
  display: block;
  font-size: 30px;
  font-weight: 700;
  color: #fff;
  line-height: 1.1;
}
.sig-label {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  letter-spacing: 2px;
  color: var(--sn-muted);
  font-weight: 700;
}
.beat-display {
  margin-bottom: 20px;
  flex-shrink: 0;
}
.beat-dots {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-start;
  align-items: center;
}
.beat-dot {
  margin: 0 14px 10px 0;
  width: 26px;
  height: 26px;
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
  margin-top: 10px;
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
  margin: 0 14px 0 0;
  background: var(--sn-teal) !important;
  color: #fff !important;
  border: none;
  font-size: 18px;
  font-weight: 700;
  letter-spacing: 1.5px;
  line-height: 1.3;
  padding: 16px 12px;
  height: auto;
  border-radius: 10px;
}
.start-btn.running {
  background: rgba(201, 162, 39, 0.9) !important;
  color: #12151a !important;
}
.start-btn::after,
.open-panel-btn::after {
  border: none;
}
.open-panel-btn {
  flex: 0 0 112px;
  width: 112px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  background: transparent !important;
  color: var(--sn-ink) !important;
  border: 1.5px solid rgba(47, 111, 106, 0.65) !important;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  padding: 16px 10px;
  height: auto;
  border-radius: 10px;
}
.page.is-uhd {
  --sidebar-w: min(760px, 32vw);
}
.page.is-uhd .section-label { font-size: 22px; margin-bottom: 18px; }
.page.is-uhd .mini-lunar { font-size: 26px; }
.page.is-uhd .mini-holiday { font-size: 24px; margin-top: 12px; }
.page.is-uhd .sidebar-panel { padding: 28px 0 32px; }
.page.is-uhd .current-time { font-size: 76px; }
.page.is-uhd .current-date-cn,
.page.is-uhd .page-info { font-size: 28px; }
.page.is-uhd .sheet-title { font-size: 40px; }
.page.is-uhd .bpm-value { font-size: 84px; }
.page.is-uhd .sig-value { font-size: 48px; }
.page.is-uhd .metro-icon { width: 76px; height: 76px; margin-right: 24px; font-size: 32px; }
.page.is-uhd .beat-dot { width: 40px; height: 40px; margin: 0 22px 16px 0; }
.page.is-uhd .beat-caption,
.page.is-uhd .metro-status,
.page.is-uhd .sig-label { font-size: 20px; }
.page.is-uhd .start-btn,
.page.is-uhd .open-panel-btn { font-size: 28px; padding: 22px 18px; }
.page.is-uhd .open-panel-btn { flex-basis: 180px; width: 180px; }
.page.is-uhd .left-section { padding-right: 48px; }
.page.is-uhd .right-section { padding-left: 40px; }
.page.is-uhd .metro-bpm-row { margin: 28px 0 24px; }
.page.is-uhd .metro-actions { margin-top: 28px; }
@media screen and (max-width: 1100px) {
  .page { --sidebar-w: min(340px, 36vw); }
  .left-section { padding-right: 20px; }
  .right-section { padding-left: 18px; }
  .open-panel-btn { flex-basis: 96px; width: 96px; }
}
@media screen and (max-height: 760px) {
  .sidebar-panel { padding: 10px 0 12px; margin-bottom: 2px; }
  .sidebar-fest-mini { margin-bottom: 4px; }
  .metro-bpm-row { margin: 10px 0 8px; }
  .metro-sig-row { margin-bottom: 8px; }
  .beat-display { margin-bottom: 8px; }
  .start-btn,
  .open-panel-btn { padding: 12px 10px; }
  .score-wrap { padding: 10px; }
}
</style>
