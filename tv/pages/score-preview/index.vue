<template>
  <view class="page" :class="{ 'is-uhd': screenHeight >= 1400, 'is-digital': digital, 'has-follow': !!digitalScore }" :style="pageBoxStyle"
    :remote="remoteBinding" :change:remote="tvRemote.listen">
    <view class="bg-layer"></view>
    <view class="spot-layer"></view>

    <view class="left-section">
      <view class="score-wrap">
        <DigitalScore
          v-if="digitalScore"
          :class="{ 'preparing-score': !digital }"
          :aria-hidden="!digital"
          :key="digitalScore.id + digitalScore.version"
          :score="digitalScore"
          :position="position"
          :count-in-beat="countInBeat"
          :follow-state="followVisual"
          @ready="onScoreReady"
          @select="selectNote"
          @failed="onScoreFailure"
        />
        <view v-if="digital && !entry" class="engraving-loading"><text>正在排版五线谱…</text></view>
        <view v-if="!digital && !currentImage" class="empty">未找到图片。</view>
        <view v-else-if="!digital" class="canvas" :class="{ 'over-score': digitalScore }">
          <image class="score-image" :src="currentImage" mode="aspectFit" :show-menu-by-longpress="true" :fade-show="false" @load="onImageLoad" @error="onImageError" />
          <image v-if="preloadSrc" class="score-preload" :src="preloadSrc" mode="aspectFit" />
          <view v-if="imageLoadError" class="img-error">
            <text>图片加载失败：{{ currentImage }}</text>
          </view>
        </view>
      </view>
    </view>

    <view class="right-section">
      <view class="sidebar-calendar">
        <view class="calendar-header">
          <text class="current-time">{{ currentTimeShort }}</text>
          <text class="current-date-cn">{{ chineseDateText }}</text>
        </view>
        <view class="calendar-header calendar-secondary">
          <text class="mini-lunar">农历 {{ calendarExtra.lunarText }} · {{ calendarExtra.shichenText }}</text>
          <text v-if="weather && weather.city" class="weather-city">{{ weather.city }}</text>
        </view>
        <view class="calendar-days">
          <view class="calendar-day">
            <view class="day-illustration">
              <text class="day-heading">{{ todayWeekday }}</text>
              <image class="day-art" :src="calendarExtra.illustration || todayWeather.image" mode="aspectFit" />
            </view>
            <view class="day-meta">
              <text class="day-label" :class="{ 'mini-holiday': calendarExtra.holidayText }">{{ calendarExtra.holidayText || todayWeather.text }}</text>
              <text class="day-temperature">{{ todayWeather.degrees }}</text>
            </view>
          </view>
          <view class="day-divider"></view>
          <view class="calendar-day">
            <view class="day-illustration">
              <text class="day-heading">{{ tomorrowWeekday }}</text>
              <image class="day-art" :src="tomorrowWeather.image" mode="aspectFit" />
            </view>
            <view class="day-meta">
              <text class="day-label">{{ tomorrowWeather.text }}</text>
              <text class="day-temperature">{{ tomorrowWeather.degrees }}</text>
            </view>
          </view>
        </view>
      </view>

      <view class="sidebar-panel info-block edition-block">
        <view v-if="digitalScore" class="edition-tabs">
          <view class="edition-tab" :class="{ chosen: !digital }" @click="setDigital(false)"><text>原版</text></view>
          <view class="edition-tab" :class="{ chosen: digital }" @click="setDigital(true)"><text>电子谱</text></view>
        </view>
        <text v-else-if="scoreError" class="retry-score" @click="prepareScore">电子谱加载失败 · 重试</text>
        <text v-else class="section-label">{{ scoreLoading ? '正在读取电子谱' : 'SHEET' }}</text>
        <text class="sheet-title">{{ displayTitle }}</text>
        <text class="page-info">{{ digital ? digitalMetaLine : displaySubtitle + ' · ' + pageMetaLine }}</text>
      </view>

      <view v-if="digitalScore" class="sidebar-panel sound-choice">
        <text class="section-label">FOLLOW MODE</text>
        <view class="sound-option" :class="{ selected: !usingTrack }" @click="setFollowMode('click')">
          <view class="radio"></view><text>节拍</text>
        </view>
        <view v-if="currentAccompaniment" class="sound-option" :class="{ selected: usingTrack }" @click="setFollowMode('audio')">
          <view class="radio"></view><text>伴奏</text>
        </view>
      </view>

      <view v-if="!digitalScore || !usingTrack" class="sidebar-panel metro-block">
        <view class="metro-header">
          <text class="section-label">METRONOME</text>
          <text class="metro-status" :class="{ running: enabled || countInBeat }">{{ countInBeat ? '预备中' : enabled ? '已启动' : '已停止' }}</text>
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

        <view v-show="!countInBeat" class="beat-display">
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

      <view v-if="digitalScore ? usingTrack : true" class="sidebar-panel info-block track-block">
        <text class="section-label">ACCOMPANIMENT</text>
        <text class="sheet-title" @click="switchAccompaniment(1)">{{ accompanimentLabel }}</text>
        <text class="acc-status" :class="{ playing: audioStatus === 'playing' }">{{ accompanimentStatusText }}{{ digitalScore ? trackTimeLabel : '' }}</text>
        <text v-if="digitalScore && estimatedTrack" class="page-info">按伴奏时长估算进度</text>
      </view>
      <view v-if="digitalScore" class="transport">
        <view class="play-follow" :class="{ busy: !entry }" @click="startScoreFollow">
          <text>{{ selecting ? '从这里播放' : playLabel }}</text>
        </view>
      </view>
      <view class="help" @click="openPanelSafely">
        <text v-if="selecting">左右选音 · 上下换行</text>
        <text v-else>{{ digital ? '左右翻谱 · 菜单设置' : digitalScore ? '左右翻页 · 菜单设置' : '菜单键 · 播放设置' }}</text>
      </view>
    </view>

    <MetronomePanel
      :visible="panelVisible"
      :rows="settingsRows"
      @action="panelAction"
      @close="closePanelSafely"
    />

  </view>
</template>

<script>
import { getFlatImagesFromStatic } from '@/src/data/flatImages';
import { flattenCatalog, getMergedSheetList, mergeAccompaniments, refreshMetronomeSettings, updateSheetMetronome } from '@/src/api/sheetApi';
import { getLocalSyncedImages, updateLocalSyncedMetronome } from '@/src/utils/syncImages';
import { applyMetronomeFields, clampBeatPart, clampBpm } from '@/src/utils/metronome';
import { formatChineseDate, getCalendarExtra } from '@/src/utils/calendarCn';
import { blockAndroidTvDescendantFocus, disableAndroidTvFocusHighlight } from '@/src/utils/tvFocus';
import { loadWeather, weatherDate, weatherDisplay } from '@/src/utils/weather';
import { readTvViewport } from '@/src/utils/tvViewport';
import MetronomePanel from '@/components/MetronomePanel.vue';
import DigitalScore from '@/components/DigitalScore.vue';
import { screenAt } from '@/src/utils/scoreTiming';
import follow, { now as monotonicNow } from './follow';

const WEEKDAY_EN = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function weekdayLabel(input, offset) {
  const date = new Date(input);
  date.setDate(date.getDate() + offset);
  return WEEKDAY_EN[date.getDay()];
}

const KEY_MAP = {
  4: 'back', 13: 'enter', 19: 'up', 20: 'down', 21: 'left', 22: 'right',
  23: 'enter', 27: 'back', 37: 'left', 38: 'up', 39: 'right', 40: 'down',
  66: 'enter', 82: 'menu', 85: 'enter', 96: 'enter', 160: 'enter', 176: 'menu'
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
  if (['ContextMenu', 'Menu', 'm', 'M'].includes(byKey)) return 'menu';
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
  components: { MetronomePanel, DigitalScore },
  mixins: [follow],
  data() {
    return {
      images: [],
      pageIndex: 0,
      panelVisible: false,
      panelSelection: '',
      startChoice: 'custom',
      bpm: 80,
      beatsPerBar: 4,
      beatDenominator: 4,
      enabled: false,
      currentBeat: 0,
      nativeSoundPool: null,
      nativeSoundId: 0,
      nativeCueId: 0,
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
      remoteGeneration: 0,
      appKeyHandler: null,
      panelCloseLockUntil: 0,
      lastNavAt: 0,
      navBlockUntil: 0,
      now: Date.now(),
      weather: null,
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
    remoteBinding() {
      return this.listenersBound ? this.remoteGeneration : 0;
    },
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
      if (this.digital && this.images[this.pageIndex]) {
        return this.images[this.pageIndex].workTitle || this.currentTitle;
      }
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
    todayWeekday() {
      return weekdayLabel(this.now, 0);
    },
    tomorrowWeekday() {
      return weekdayLabel(this.now, 1);
    },
    digitalMetaLine() {
      const page = this.digitalPageLabel;
      const position = this.positionLabel;
      return page ? `${page} · ${position}` : position;
    },
    digitalPageLabel() {
      const pages = this.digitalScore?.pages || [];
      if (!this.entry || !pages.length) return '';
      const screensOf = item => Math.max(1, Math.ceil(((item.cuts?.length || 1) - 1) / 5));
      let current = 0;
      let total = 0;
      pages.forEach((item, index) => {
        const count = screensOf(item);
        if (index < this.entry.page) current += count;
        total += count;
      });
      const lines = Math.max(1, (pages[this.entry.page]?.cuts?.length || 1) - 1);
      current += screenAt(this.entry.line, lines) + 1;
      return `第 ${current} / ${total} 页`;
    },
    todayWeather() {
      return weatherDisplay(this.weather, this.now, 0);
    },
    tomorrowWeather() {
      return weatherDisplay(this.weather, this.now, 1);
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
      return formatChineseDate(this.now);
    },
    currentAccompaniment() {
      return this.accompaniments[this.accompanimentIndex] || null;
    },
    settingsRows() {
      const rows = [];
      if (this.digitalScore) {
        rows.push({ id: 'edition', label: '谱面', value: this.digital ? '电子谱' : '原版', adjust: true });
      } else if (this.scoreError) {
        rows.push({ id: 'retry', label: '电子谱', value: '重新加载' });
      }
      if (this.digitalScore) {
        if (this.currentAccompaniment) {
          rows.push({ id: 'sound', label: 'FOLLOW MODE', value: this.followSource, adjust: true });
        }
        rows.push({ id: 'play', label: '跟谱', value: this.playLabel });
        rows.push({ id: 'select', label: '选择起点', value: this.startChoice === 'initial' ? '回到初始' : '自定义', adjust: true });
      }
      if (!this.digitalScore || !this.usingTrack) {
        rows.push({ id: 'bpm', label: '速度', value: this.bpm + ' BPM', adjust: true });
        rows.push({ id: 'beats', label: '拍号分子', value: this.beatsPerBar, adjust: true });
        rows.push({ id: 'unit', label: '拍号分母', value: this.beatDenominator, adjust: true });
      }
      if (!this.digitalScore) {
        rows.push({ id: 'metro', label: '节拍器', value: this.enabled ? '停止' : '启动' });
        if (this.currentAccompaniment) {
          rows.push({ id: 'track', label: '伴奏', value: this.accompanimentLabel, adjust: this.accompaniments.length > 1 });
        }
      }
      const selected = rows.some(row => row.id === this.panelSelection) ? this.panelSelection : rows[0]?.id;
      return rows.map(row => ({ ...row, selected: row.id === selected }));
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
  },
  async onLoad(query) {
    this.preferDigital = (query && query.edition === 'digital') || uni.getStorageSync('tv_prefer_digital') === '1';
    const raw = uni.getStorageSync('sheet_flat_list');
    if (raw) {
      try {
        const list = JSON.parse(raw);
        if (Array.isArray(list)) this.images = list.filter(Boolean);
      } catch (e) { this.images = []; }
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
    if (this.images.some(item => Array.isArray(item.pages))) {
      const flat = flattenCatalog(this.images);
      this.images = flat.pages;
      this.audioByWork = flat.audioByWork;
      try { uni.setStorageSync('sheet_work_audio', JSON.stringify({ byWork: flat.audioByWork })); } catch (e) { /* 仅本次生效 */ }
    }
    if (this.disposed) return;
    this.pageIndex = Math.max(0, Math.min(this.images.length - 1, Number((query && query.index) || 0)));
    this.loadCurrentBpm();
    this.initAudio();
    this.loadAccompaniment();
    this.prepareScore();
    this.refreshPreviewCatalog(this.images);
  },
  onBackPress() {
    const now = monotonicNow();
    if (this.panelVisible) {
      this.closePanelSafely();
      return true;
    }
    // 面板刚关闭后的保护期内，阻止返回
    if (now < this.panelCloseLockUntil) {
      return true;
    }
    return this.consumeBack();
  },
  onShow() {
    this.initViewport();
    this.previewVisible = true;
    this.recoverRemoteKeys('page-show');
    this.navBlockUntil = monotonicNow() + 900;
    if (!this.audioMode) this.initAudio();
    this.startTimeClock();
    this.setScreenAlwaysOn();
    blockAndroidTvDescendantFocus();
    disableAndroidTvFocusHighlight();
    setTimeout(() => disableAndroidTvFocusHighlight(), 120);
  },
  onHide() {
    this.previewVisible = false;
    this.recordRemote('page-hide');
    if (this.digital) this.pauseFollow();
    this.unbindKeys();
    this.stopTimeClock();
    this.releaseScreenAlwaysOn();
  },
  mounted() {
    this.initViewport();
    // #ifdef APP-PLUS
    uni.$on('tv:foreground', this.onAppForeground);
    // #endif
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.initViewport);
      // #ifdef H5
      window.addEventListener('focus', this.onPreviewFocus);
      document.addEventListener('visibilitychange', this.onPreviewFocus);
      // #endif
    }
  },
  onUnload() {
    this.cleanup();
  },
  beforeDestroy() {
    this.cleanup();
  },
  methods: {
    async refreshPreviewCatalog(initial) {
      const editedAt = initial.map(item => item.localMetronomeUpdatedAt);
      let catalog;
      const refreshed = await refreshMetronomeSettings(initial, works => { catalog = works; });
      if (this.disposed || this.images !== initial || refreshed === initial) return;
      const before = this.currentWork;
      this.images = refreshed.map((page, index) => {
        const live = initial[index];
        if (live?.id !== page?.id || live.localMetronomeUpdatedAt === editedAt[index]) return page;
        const { bpm, beatsPerBar, beatDenominator, localMetronomeUpdatedAt } = live;
        return { ...page, bpm, beatsPerBar, beatDenominator, localMetronomeUpdatedAt };
      });
      try { uni.setStorageSync('sheet_flat_list', JSON.stringify(this.images)); } catch (e) { /* optional cache */ }
      const after = this.currentWork;
      if (!after) return;
      if (catalog) {
        this.ensureAudioMap();
        for (const work of catalog) {
          this.audioByWork[work.id] = mergeAccompaniments(this.audioByWork[work.id], work.accompaniments);
        }
        try { uni.setStorageSync('sheet_work_audio', JSON.stringify({ byWork: this.audioByWork })); } catch (e) { /* optional cache */ }
        this.loadAccompaniment(true);
      }
      const edition = work => JSON.stringify(work?.pages.map(({ id, sourcePath, workPageIndex }) => [id, sourcePath, workPageIndex]));
      const versionChanged = after.pages.some((page, i) => page.scoreVersion !== before?.pages[i]?.scoreVersion
        && page.scoreVersion !== this.digitalScore?.version);
      this.loadCurrentBpm();
      if (before?.id !== after.id || edition(before) !== edition(after) || versionChanged) {
        this.stopFollow();
        this.stopAccompaniment();
        this.prepareScore();
      } else {
        this.retimeFollow();
      }
    },
    recordRemote(action, key = '') {
      if (!this.remoteTrace) this.remoteTrace = [];
      this.remoteTrace.push({ at: monotonicNow(), action, key, page: this.pageIndex, event: this.position });
      if (this.remoteTrace.length > 32) this.remoteTrace.shift();
    },
    onPreviewFocus() {
      if (document.visibilityState !== 'hidden') this.recoverRemoteKeys('view-focus');
    },
    onAppForeground() {
      this.recoverRemoteKeys('app-foreground');
    },
    recoverRemoteKeys(reason) {
      if (!this.previewVisible || this.disposed) return;
      this.lastRemoteAt = this.lastNavAt = -Infinity;
      this.panelCloseLockUntil = this.navBlockUntil = 0;
      this.lastRemoteKey = '';
      this.bindKeys();
      this.recordRemote(reason);
    },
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
      this.remoteGeneration++;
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
        const date = weatherDate(this.now);
        if (this.weatherDay === date) return;
        this.weatherDay = date;
        this.weather = null;
        loadWeather(this.now).then(weather => {
          if (!this.disposed && this.weatherDay === date) this.weather = weather;
        });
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
      this.disposed = true;
      this.previewVisible = false;
      // #ifdef APP-PLUS
      uni.$off('tv:foreground', this.onAppForeground);
      // #endif
      this.scoreRequest = (this.scoreRequest || 0) + 1;
      this.stopFollow();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', this.initViewport);
        // #ifdef H5
        window.removeEventListener('focus', this.onPreviewFocus);
        document.removeEventListener('visibilitychange', this.onPreviewFocus);
        // #endif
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
        const cuePath = plus.io.convertLocalFileSystemURL('_www/static/count-in.wav');
        if (cuePath) this.nativeCueId = this.nativeSoundPool.load(cuePath.replace(/^file:\/\//, ''), 1);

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
          const ctx = this.webAudioContext;
          fetch('./static/count-in.wav')
            .then(response => response.arrayBuffer())
            .then(bytes => ctx.decodeAudioData(bytes))
            .then(buffer => { if (this.webAudioContext === ctx) this.cueBuffer = buffer; })
            .catch(() => { /* Use the synthesized cue while the sample is unavailable. */ });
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
    playCountInTone() {
      // #ifdef APP-PLUS
      if (this.nativeSoundPool && this.nativeCueId > 0) {
        try {
          if (this.nativeSoundPool.play(this.nativeCueId, 1, 1, 1, 0, 1)) return;
        } catch (e) { /* Use the built-in prompt tone while SoundPool loads. */ }
      }
      if (this.nativeToneGen) {
        try { this.nativeToneGen.startTone(27, 150); } catch (e) { /* TONE_PROP_PROMPT */ }
        return;
      }
      // #endif
      const ctx = this.webAudioContext;
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      if (this.cueBuffer) {
        const source = ctx.createBufferSource();
        source.buffer = this.cueBuffer;
        source.connect(ctx.destination);
        source.start();
        return;
      }
      const tone = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime;
      tone.frequency.value = 660;
      tone.connect(gain);
      gain.connect(ctx.destination);
      gain.gain.setValueAtTime(0.45, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      tone.start(t);
      tone.stop(t + 0.18);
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
      if (this.disposed || this.digital || this.enabled || this.timer || this.isStartingMetronome) return;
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
      if (this.digital && this.usingTrack) return;
      this.bpm = clampBpm(Number(this.bpm) + delta, this.bpm);
      if (!this.digital && this.enabled) {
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
      if (this.digital) this.retimeFollow();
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
      if (this.digital && this.turnScreen(delta)) return;
      const next = this.pageIndex + delta;
      if (next < 0 || next >= this.totalPages) return;
      const prevWork = this.currentWork.id;
      const sameWork = (this.images[next].workId || this.images[next].id) === prevWork;
      if (this.digital && sameWork && this.entry) {
        const page = next - this.currentWork.first;
        const lines = this.digitalScore.pages[page].cuts.length - 1;
        const screen = delta > 0 ? 0 : Math.ceil(lines / 5) - 1;
        const index = this.events.findIndex(event => event.page === page && screenAt(event.line, lines) === screen);
        if (index >= 0) this.selectEvent(index, this.following);
        return;
      }
      if (!sameWork && this.digital) this.stopFollow();
      this.flushMetronomePersist();
      this.pageIndex = next;
      this.imageLoadError = false;
      this.loadCurrentBpm();
      if (!sameWork) {
        this.loadAccompaniment();
        this.prepareScore();
      } else if (this.entry) {
        this.resetPosition();
      }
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
      const shouldRestart = !this.digital && this.enabled && this.bpm !== nextBpm;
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
      this.selecting = false;
      this.adjustedOption = '';
      this.panelVisible = true;
      this.panelSelection = this.settingsRows[0]?.id || '';
      this.panelCloseLockUntil = 0;
      this.navBlockUntil = monotonicNow() + 900;
    },
    closePanelSafely() {
      this.panelVisible = false;
      this.panelCloseLockUntil = monotonicNow() + 800;
      this.navBlockUntil = monotonicNow() + 900;
      this.flushMetronomePersist();
    },
    stopRemoteEvent(evt) {
      if (!evt) return;
      evt.preventDefault && evt.preventDefault();
      evt.stopPropagation && evt.stopPropagation();
    },
    updatePanelByKey(key) {
      const rows = this.settingsRows;
      const index = rows.findIndex(row => row.selected);
      if (index < 0) return;
      if (key === 'up' || key === 'down') {
        this.adjustedOption = '';
        const next = rows[index + (key === 'up' ? -1 : 1)];
        if (next) this.panelSelection = next.id;
        return;
      }
      if (['enter', 'left', 'right'].includes(key)) {
        this.panelAction(rows[index].id, key === 'left' ? -1 : key === 'right' ? 1 : 0);
      }
    },
    panelAction(id, delta) {
      const row = this.settingsRows.find(item => item.id === id);
      if (!row || (delta && !row.adjust)) return;
      this.panelSelection = row.id;
      // After choosing an edition or a recording with the arrows, OK confirms
      // that choice rather than immediately cycling to the next one.
      if (!delta && this.adjustedOption === row.id) {
        this.closePanelSafely();
        return;
      }
      this.adjustedOption = delta && ['edition', 'sound'].includes(row.id) ? row.id : '';
      switch (row.id) {
        case 'edition':
          this.setDigital(delta ? delta > 0 : !this.digital);
          if (!delta) this.closePanelSafely();
          return;
        case 'retry': this.prepareScore(); break;
        case 'sound':
          if (this.currentAccompaniment) this.cycleSound(delta || 1);
          return;
        case 'bpm': if (delta) this.adjustBpm(delta); return;
        case 'beats': if (delta) this.setBeatsPerBar(this.beatsPerBar + delta); return;
        case 'unit': if (delta) this.setBeatDenominator(this.beatDenominator + delta); return;
        case 'metro': this.toggleMetronome(); break;
        case 'track':
          if (delta) return this.switchAccompaniment(delta);
          this.toggleAccompaniment();
          return;
        case 'play': this.startScoreFollow(); break;
        case 'select':
          if (delta) {
            this.startChoice = this.startChoice === 'initial' ? 'custom' : 'initial';
            return;
          }
          this.ensureDigitalScore();
          if (this.startChoice === 'initial') this.restartFollow();
          else this.beginSelection();
          break;
      }
      this.closePanelSafely();
    },
    cycleSound(delta) {
      const count = this.accompaniments.length + 1;
      const current = this.usingTrack ? this.accompanimentIndex + 1 : 0;
      const next = (current + delta + count) % count;
      if (!next) return this.setFollowMode('click');
      this.setFollowMode('audio');
      if (this.accompanimentIndex !== next - 1) this.switchAccompaniment(next - 1 - this.accompanimentIndex);
    },
    ensureDigitalScore() {
      if (!this.digital && this.digitalScore) this.setDigital(true);
    },
    startScoreFollow() {
      if (this.following) return this.toggleFollow();
      this.ensureDigitalScore();
      this.toggleFollow();
    },
    beginSelection() {
      if (!this.entry) return;
      this.ensureDigitalScore();
      this.pauseFollow();
      this.selecting = true;
    },
    consumeBack() {
      if (this.selecting) { this.selecting = false; return true; }
      if (this.following) {
        this.pauseFollow();
        return true;
      }
      if (this.enabled || this.isStartingMetronome) {
        this.stopMetronome();
        return true;
      }
      if (this.audioStatus === 'playing') {
        this.audioCtx.pause();
        return true;
      }
      return false;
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
    loadAccompaniment(refresh = false) {
      this.ensureAudioMap();
      const page = this.images[this.pageIndex] || {};
      const workId = page.workId || page.id;
      if (!refresh && workId === this.loadedWorkId) return;
      const old = workId === this.loadedWorkId ? this.currentAccompaniment : null;
      this.loadedWorkId = workId;
      const listed = workId && this.audioByWork[workId];
      const source = Array.isArray(listed) ? listed : (!page.workId ? this.legacyAccompaniments : []);
      const next = (source || []).filter((item) => item && item.src)
        .sort((a, b) => Number(!!b.isDefault) - Number(!!a.isDefault));
      const sameTrack = old ? next.findIndex(item => item.id === old.id && item.src === old.src) : -1;
      if (refresh && old && sameTrack < 0 && (this.following || this.audioStatus === 'playing')) return;
      this.accompaniments = next;
      this.accompanimentIndex = Math.max(sameTrack, 0);
      if (sameTrack >= 0 || (!old && !next.length && !this.audioCtx)) return;
      if (refresh && !this.following) {
        if (!next.length) this.followMode = 'click';
        else if (!old && this.followStatus === 'idle') this.followMode = 'audio';
      }
      this.audioStatus = 'idle';
      this.mountAccompanimentAudio();
    },
    mountAccompanimentAudio() {
      this.destroyAccompanimentAudio();
      const current = this.currentAccompaniment;
      if (!current || typeof uni === 'undefined' || typeof uni.createInnerAudioContext !== 'function') return;
      const ctx = uni.createInnerAudioContext();
      ctx.autoplay = false;
      this.audioCtx = ctx;
      ctx.onPlay(() => {
        if (ctx !== this.audioCtx) return;
        if (this.digital && (!this.usingTrack || !this.following || this.countInBeat)) {
          ctx.pause();
          return;
        }
        this.audioStatus = 'playing';
        if (this.digital) this.tickTrack();
      });
      ctx.onPause(() => {
        if (ctx !== this.audioCtx || this.seekingTrack || this.audioStatus === 'ended') return;
        this.audioStatus = 'paused';
      });
      ctx.onStop(() => {
        if (ctx !== this.audioCtx) return;
        if (this.audioStatus !== 'ended') this.audioStatus = 'idle';
      });
      ctx.onEnded(() => {
        if (ctx !== this.audioCtx) return;
        this.audioStatus = 'ended';
        if (this.digital && this.usingTrack && this.following && !this.countInBeat) {
          this.trackSeconds = this.trackDuration;
          this.showEvent(this.events.length - 1);
          this.finishFollow();
        }
      });
      ctx.onError(() => {
        if (ctx !== this.audioCtx) return;
        this.audioStatus = 'idle';
        if (this.digital && this.usingTrack) {
          this.stopFollow();
          uni.showToast({ title: '伴奏加载失败，可切换为节拍器', icon: 'none' });
        }
      });
      ctx.src = current.src;
    },
    stopAccompaniment() {
      if (!this.audioCtx || this.audioStatus === 'idle') return;
      try { this.audioCtx.stop(); } catch (e) { /* 忽略 */ }
      this.audioStatus = 'idle';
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
      if (this.digital) this.stopFollow();
      const count = this.accompaniments.length;
      this.accompanimentIndex = (this.accompanimentIndex + delta + count) % count;
      this.audioStatus = 'idle';
      this.trackSeconds = 0;
      this.trackDuration = 0;
      this.mountAccompanimentAudio();
    },
    onKeyDown(evt) {
      if (evt && evt.type === 'keyup') return;
      const key = resolveKey(evt);
      if (!key) return;
      // #ifdef APP-PLUS
      // 系统返回键由 onBackPress 统一处理，避免同一按键先暂停又立即退回曲库。
      if (key === 'back') return;
      // #endif
      if (!this.previewVisible || this.disposed) return;
      const now = monotonicNow();
      const isRepeat = !!(evt && evt.repeat);
      const panelStep = (this.panelVisible && (key === 'up' || key === 'down'))
        || (this.selecting && ['left', 'right', 'up', 'down'].includes(key));
      // 同一次按键会从页面和系统各来一次。方向键只合并这一对，避免跳行；
      // 设置面板里按住上下键时按重复节奏逐行移动。
      const gap = panelStep ? (isRepeat ? 80 : 36) : (key === 'enter' || key === 'menu' || key === 'back' ? 400 : 36);
      if (key === this.lastRemoteKey && now - this.lastRemoteAt < gap) {
        this.stopRemoteEvent(evt);
        return;
      }
      if (isRepeat && !panelStep) return;
      this.recordRemote('received', key);
      this.lastRemoteKey = key;
      this.lastRemoteAt = now;
      this.stopRemoteEvent(evt);
      if (!this.panelVisible && now < this.panelCloseLockUntil) return this.recordRemote('panel-lock', key);

      if (this.panelVisible) {
        this.updatePanelByKey(key);
        if (key === 'menu' || key === 'back') this.closePanelSafely();
        return;
      }

      if (this.selecting && ['left', 'right', 'up', 'down'].includes(key)) {
        this.shiftSelection(key);
        return;
      }
      if (key === 'left' || key === 'right') {
        evt.preventDefault && evt.preventDefault();
        if (now < this.navBlockUntil) return this.recordRemote('navigation-lock', key);
        if (now - this.lastNavAt < 220) return;
        this.lastNavAt = now;
        if (key === 'left') this.prevPage();
        else this.nextPage();
        this.recordRemote('navigation-result', key);
      }
      else if (key === 'up') { evt.preventDefault && evt.preventDefault(); this.adjustBpm(1); }
      else if (key === 'down') { evt.preventDefault && evt.preventDefault(); this.adjustBpm(-1); }
      else if (key === 'enter') {
        evt.preventDefault && evt.preventDefault();
        if (this.digitalScore) this.startScoreFollow();
        else this.toggleMetronome();
      }
      else if (key === 'menu') { evt.preventDefault && evt.preventDefault(); this.openPanelSafely(); }
      else if (key === 'back') {
        evt.preventDefault && evt.preventDefault();
        if (!this.consumeBack()) {
          if (getCurrentPages().length > 1) uni.navigateBack();
          else uni.reLaunch({ url: '/pages/score-list/index' });
        }
      }
    }
  }
};
</script>

<script module="tvRemote" lang="renderjs">
import tvRemote from '@/src/utils/tvRemote';
export default tvRemote;
</script>

<style scoped>
.page {
  --sn-bg: #12151a;
  --sn-bg-elevated: #1a1f27;
  --sn-teal: #2f6f6a;
  --sn-gold: #c9a227;
  --score-paper: #f7f0d2;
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
.sidebar-calendar {
  flex: none;
  border-bottom: 1px solid var(--sn-line);
  padding-bottom: 1.7vh;
  font-variant-numeric: tabular-nums;
}
.calendar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  line-height: 1.45;
  white-space: nowrap;
}
.current-time {
  color: #f4c46a;
  font-size: 3.05vh;
  font-weight: 700;
}
.current-date-cn { font-size: 1.78vh; }
.calendar-secondary {
  margin-top: 1.35vh;
  font-size: 1.66vh;
  color: #bdc8ce;
}
.weather-city {
  margin-left: 1vh;
  overflow: hidden;
  text-overflow: ellipsis;
}
.calendar-days {
  margin-top: 2.2vh;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}
.calendar-day {
  width: 47%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  font-size: min(1.65vh, 1vw);
  line-height: 1.5;
  white-space: nowrap;
}
.day-illustration {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-bottom: .9vh;
}
.day-heading {
  display: block;
  line-height: 1.1;
  font-size: .82em;
  letter-spacing: .04em;
  margin-right: .55em;
  color: #cfdae0;
}
.day-art {
  width: 5.07vh;
  height: 5.07vh;
  image-rendering: auto;
}
.day-divider {
  align-self: center;
  width: 1px;
  height: 7.33vh;
  background: linear-gradient(transparent, rgba(202, 217, 227, .32), transparent);
}
.day-meta {
  display: flex;
  align-items: baseline;
  justify-content: center;
  max-width: 100%;
  min-width: 0;
}
.day-label, .day-temperature {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.day-label { min-width: 0; font-weight: 600; }
.mini-holiday { color: #ffd482; }
.day-temperature { flex: none; margin-left: .45em; font-size: .96em; color: #c3cfd6; }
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
  --paper-gap: 14px;
  position: relative;
  flex: 1;
  min-width: 0;
  min-height: 0;
  border-radius: 14px;
  background: var(--sn-bg-elevated);
  padding: var(--paper-gap);
  display: flex;
  border: 1px solid var(--sn-line);
}
.preparing-score {
  opacity: 0;
  pointer-events: none;
}
.canvas.over-score {
  position: absolute;
  top: var(--paper-gap);
  bottom: var(--paper-gap);
  left: var(--paper-gap);
  right: var(--paper-gap);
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
.edition-block .sheet-title { margin-top: .45vh; }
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
.page.is-uhd .sidebar-panel { padding: 40px 0 36px; }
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
.edition-tabs, .sound-option, .play-follow {
  display: flex;
  align-items: center;
  cursor: pointer;
}
.edition-tabs {
  margin-bottom: 2.3vh;
  border-radius: .7vh;
  padding: .22vh;
  background: #252c35;
}
.edition-tab {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1 1 0;
  min-width: 0;
  min-height: 3.05vh;
  text-align: center;
  white-space: nowrap;
  line-height: 1.2;
  font-size: clamp(14px, 1.78vh, 24px);
  font-weight: 500;
  font-family: "Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", sans-serif;
  border-radius: .48vh;
  color: #c5ced6;
}
.edition-tab text {
  font-size: inherit;
  font-weight: 500;
  color: inherit;
}
.edition-tabs .chosen {
  color: #000;
  background: #f4c46a;
  font-weight: 500;
}
.edition-tabs .chosen text {
  color: #000;
  font-weight: 500;
}
.page .right-section .help, .retry-score, .track-change {
  cursor: pointer;
  color: #c2cbd4;
  font-size: clamp(12px, 1.68vh, 40px);
  line-height: 1.5;
}
.right-section .help { text-align: center; padding-top: 1.35vh; flex: none; }
.retry-score, .track-change { display: block; color: #8bd3c3; margin-block: 1vh; }
.page.has-follow .sound-choice {
  display: flex;
  align-items: center;
  flex-wrap: nowrap;
  padding-block: .7vh;
}
.page.has-follow .sound-choice .section-label {
  flex: none;
  margin: 0 1.2vh 0 0;
  white-space: nowrap;
  letter-spacing: .06em;
}
.has-follow .sound-option + .sound-option { margin-left: 1.2vh; }
.position-label {
  display: block;
  margin-top: .45vh;
  color: var(--sn-muted);
  font-size: 12px;
  font-weight: 700;
}
.sound-option {
  flex: none;
  min-height: 3.2vh;
  font-size: 1.78vh;
  color: #b6c2ca;
  white-space: nowrap;
}
.sound-option text { white-space: nowrap; }
.sound-option.selected { color: #f7f9f8; font-weight: 650; }
.radio { width: 1.5vh; height: 1.5vh; border: 2px solid #7a8992; border-radius: 50%; margin-right: 1.35vh; }
.sound-option.selected .radio { background: #f6ba44; border-color: #f6ba44; box-shadow: inset 0 0 0 .31vh #141a21; }
.has-follow .metro-block, .has-follow .track-block { flex: 1; min-height: 0; border-bottom: none; }
.transport { flex: none; }
.play-follow {
  justify-content: center;
  padding: 1.05vh 1.6vh;
  border-radius: .85vh;
  background: #efba57;
  color: #141919;
}
.play-follow text {
  font-size: 2.2vh;
  line-height: 1.2;
  font-weight: 700;
  color: #141919;
}
.play-follow.busy { opacity: .55; }
.engraving-loading {
  position: absolute;
  inset: 1.6vh;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--score-paper);
  color: #373f47;
  border-radius: 1vh;
  font-size: 2.2vh;
}
.page.has-follow .right-section .help { padding-top: .55vh; }
.page .sidebar-panel { padding-block: 1.75vh; margin-bottom: 0; }
.page .beat-display { margin-bottom: 0; }
.page .metro-bpm-row { margin: 1.45vh 0; }
.page .beat-dots { padding-block: 1.5vh; }
@media screen and (max-width: 1100px) {
  .left-section { padding-right: 20px; }
  .right-section { padding-left: 18px; }
}
@media screen and (max-height: 760px) {
  .sig-label { display: none; }
  .sig-side { margin-left: auto; }
  .sidebar-panel { padding: 18px 0 16px; margin-bottom: 8px; }
  .metro-bpm-row { margin: 12px 0 10px; }
  .beat-display { margin-top: 6px; margin-bottom: 16px; }
  .beat-dots { padding: 14px 0 16px; }
  .start-btn { padding: 12px 10px; }
  .score-wrap { --paper-gap: 10px; }
}
@media screen and (max-height: 650px), screen and (max-width: 1020px) {
  .left-section { padding-right: 12px; }
  .right-section { padding-left: 8px; }
  .page .sidebar-panel { padding-block: 1.35vh; }
  .current-date-cn { font-size: 1.62vh; }
  .section-label, .page-info, .position-label, .acc-status, .metro-status, .beat-caption {
    font-size: 1.85vh;
    line-height: 1.3;
    letter-spacing: 0;
  }
  .section-label { margin-bottom: 1vh; }
  .sheet-title { font-size: 2.35vh; }
  .page-info, .acc-status { margin-top: .6vh; }
  .edition-block .page-info { margin-top: 1.4vh; }
  .metro-icon, .sig-label { display: none; }
  .metro-header { margin-bottom: 0; }
  .bpm-value { font-size: 4.2vh; margin-right: .8vh; }
  .bpm-unit { font-size: 1.75vh; margin-bottom: .4vh; }
  .sig-side { margin-left: auto; }
  .sig-value { font-size: 2.75vh; }
  .beat-display, .beat-caption { margin-top: 0; }
  .beat-dot { flex: 0 1 3.2vh; width: 3.2vh; height: 3.2vh; }
  .page .right-section .help { font-size: 1.85vh; }
}
/* #ifdef H5 */
/* A narrow browser preview can sit beside the editor instead of on a landscape TV. */
@media screen and (max-aspect-ratio: 4/3) {
  .page { padding: 2vh 2vw !important; flex-direction: column; }
  .left-section { padding: 0; }
  .score-wrap { --paper-gap: 6px; }
  .right-section {
    flex: none;
    width: 100%;
    max-width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 6px 2vw;
    padding: 10px 4px 0;
  }
  .page .right-section .sidebar-panel { padding: 0; margin: 0; border: 0; }
  .section-label, .sig-label, .metro-icon { display: none; }
  .sidebar-calendar {
    grid-column: 1 / -1;
    grid-row: 1;
    display: grid;
    align-items: center;
    grid-template-columns: 43% 57%;
  }
  .calendar-header { flex-direction: column; align-items: flex-start; }
  .current-time { font-size: 20px; }
  .current-date-cn, .calendar-secondary { font-size: clamp(11px, 2vw, 15px); }
  .calendar-day { font-size: clamp(10px, 2.8vw, 14px); }
  .calendar-days { grid-column: 2; grid-row: 1 / 3; margin: 0; }
  .weather-city { margin-left: 0; }
  .day-art { width: min(4.67vh, 10.67vw); height: min(4.67vh, 10.67vw); }
  .edition-block { grid-column: 1; grid-row: 2 / 4; }
  .edition-tabs { margin-bottom: 8px; }
  .edition-tab { font-size: clamp(12px, 1.9vw, 15px); min-height: 24px; font-weight: 500; }
  .page .sheet-title { font-size: clamp(14px, 2.5vw, 20px); }
  .page .page-info, .position-label, .page .acc-status, .page .track-change, .page .right-section .help {
    font-size: clamp(11px, 2.1vw, 16px);
    margin: 4px 0 0;
  }
  .sound-choice { display: flex; flex-wrap: wrap; }
  .sound-option { font-size: clamp(13px, 2vw, 18px); min-height: 32px; }
  .radio { width: 10px; height: 10px; margin-right: 5px; }
  .metro-header, .beat-caption { display: none; }
  .page .metro-block .metro-bpm-row, .page .beat-display { margin: 0; }
  .page .metro-block .bpm-value { font-size: 26px; }
  .page .metro-block .sig-side { margin-left: auto; }
  .page .metro-block .sig-value { font-size: 16px; }
  .page .metro-block .beat-dots { padding: 8px 0; }
  .page .beat-dots .beat-dot { flex-basis: 14px; width: 14px; height: 14px; }
  .transport { grid-column: 1 / -1; margin-top: 6px; }
  .play-follow { justify-content: center; width: 32%; padding: 11px 0; }
  .play-follow text { font-size: 16px; }
  .right-section .help { grid-column: 1 / -1; padding-top: 0; }
}
/* #endif */
</style>
