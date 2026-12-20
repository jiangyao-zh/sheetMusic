<template>
  <view class="page" :class="{ 'is-uhd': screenHeight >= 1400 }" :style="pageBoxStyle"
    :remote="remoteBinding" :change:remote="tvRemote.listen">
    <view class="bg-layer"></view>
    <view class="spot-layer"></view>
    <view class="baseboard"></view>

    <view class="top-bar">
      <text class="top-label">LIST</text>
      <view class="brand-center">
        <text class="brand">练习谱</text>
        <view class="brand-rule"></view>
        <text class="brand-sub">乐谱 · {{ displayImages.length }} 份</text>
      </view>
      <view class="top-actions">
        <text class="top-time">{{ statusTime }}</text>
        <view class="sync-btn">
          <text class="sync-text">{{ syncStatusText }}</text>
        </view>
      </view>
    </view>
    <text v-if="syncProgress" class="sync-progress">{{ syncProgress }}</text>

    <view v-if="displayImages.length === 0" class="empty">
      <text class="empty-title">舞台还空着</text>
      <text class="empty-desc">请把乐谱放到 static/scores，或按菜单键同步后台曲库。</text>
    </view>

    <view v-else class="gallery" :style="galleryStyle">
      <view
        class="gallery-grid"
        :style="gridStyle"
      >
        <view
          v-for="(item, index) in displayImages"
          :key="item.id"
          :id="`score-card-${index}`"
          class="frame-card"
          :class="{ 'is-selected': index === focusedIndex }"
          :style="cardBoxStyle(index)"
        >
          <view class="frame" :style="{ height: cardHeight + 'px' }">
            <view class="mat">
              <image class="sheet" :src="item.src" mode="aspectFill" />
            </view>
          </view>
          <text class="frame-title">{{ shortTitle(item) }}</text>
          <text class="frame-bpm">BPM {{ item.bpm || 80 }}</text>
        </view>
      </view>
    </view>

    <view class="foot">
      <text class="hint">方向键选择 · 确认打开 · 菜单键同步</text>
      <view class="foot-meta">
        <text class="page-indicator">{{ focusedIndex + 1 }} / {{ displayImages.length || 0 }}</text>
        <view class="qr-dock">
          <image class="qr" :src="qrCodeUrl" mode="aspectFit" />
          <text class="qr-hint">扫码管理</text>
        </view>
      </view>
    </view>
  </view>
</template>

<script>
import { getFlatImagesFromStatic } from '@/src/data/flatImages';
import { flattenCatalog, getMergedSheetList, refreshMetronomeSettings } from '@/src/api/sheetApi';
import { getApiHost } from '@/src/config/api';
import { syncAllImages, getLocalSyncedImages, replaceLocalSyncedImages } from '@/src/utils/syncImages';
import { ensureControlSession, isFourDigitSession } from '@/src/utils/controlSession';
import { readTvViewport } from '@/src/utils/tvViewport';
import { blockAndroidTvDescendantFocus, disableAndroidTvFocusHighlight } from '@/src/utils/tvFocus';

const KEY_MAP = {
  13: 'enter',
  19: 'up',
  20: 'down',
  21: 'left',
  22: 'right',
  23: 'enter',
  37: 'left',
  38: 'up',
  39: 'right',
  40: 'down',
  66: 'enter',
  82: 'menu',
  176: 'menu',
  96: 'enter',
  160: 'enter'
};

function remoteTime() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

function resolveKey(evt) {
  if (typeof evt === 'number') {
    return KEY_MAP[evt] || '';
  }
  const byKey = (evt && evt.key) || '';
  if (byKey === 'Enter') return 'enter';
  if (byKey === 'ContextMenu' || byKey === 'Menu') return 'menu';
  if (byKey === 'NumpadEnter') return 'enter';
  if (byKey === 'ArrowUp') return 'up';
  if (byKey === 'ArrowDown') return 'down';
  if (byKey === 'ArrowLeft') return 'left';
  if (byKey === 'ArrowRight') return 'right';
  if (byKey === 'Up') return 'up';
  if (byKey === 'Down') return 'down';
  if (byKey === 'Left') return 'left';
  if (byKey === 'Right') return 'right';
  const byCode = (evt && evt.code) || '';
  if (byCode === 'NumpadEnter' || byCode === 'Enter') return 'enter';
  if (byCode === 'ContextMenu') return 'menu';
  if (byCode === 'ArrowUp') return 'up';
  if (byCode === 'ArrowDown') return 'down';
  if (byCode === 'ArrowLeft') return 'left';
  if (byCode === 'ArrowRight') return 'right';
  const rawCode = evt && (evt.keyCode || evt.which || evt.keycode || (evt.detail && evt.detail.keyCode) || (evt.nativeEvent && evt.nativeEvent.keyCode));
  const code = Number(rawCode) || 0;
  return KEY_MAP[code] || '';
}

export default {
  data() {
    return {
      focusedIndex: 0,
      baseImages: [],
      uploadImages: [],
      orderIds: [],
      sessionId: 'default',
      eventSource: null,
      now: Date.now(),
      clockTimer: null,
      screenWidth: 1920,
      screenHeight: 1080,
      safeX: 106,
      safeY: 54,
      appKeyHandler: null,
      listenersBound: false,
      listVisible: false,
      remoteGeneration: 0,
      opening: false,
      lastRemoteKey: '',
      lastRemoteAt: 0,
      lastRemoteType: '',
      syncBtnFocused: false,
      isSyncing: false,
      syncProgress: '',
      modalVisible: false
    };
  },
  computed: {
    remoteBinding() {
      return this.listenersBound ? this.remoteGeneration : 0;
    },
    qrCodeUrl() {
      const apiHost = getApiHost();
      return `${apiHost}/public/uploads/qr_music.png`;
    },
    displayImages() {
      const merged = this.baseImages.concat(this.uploadImages);
      const byId = {};
      merged.forEach((x) => {
        byId[x.id] = x;
      });

      const sorted = [];
      this.orderIds.forEach((id) => {
        if (byId[id]) {
          sorted.push(byId[id]);
          delete byId[id];
        }
      });

      const remain = Object.values(byId).sort((a, b) =>
        String(a.title).localeCompare(String(b.title), 'en', { numeric: true, sensitivity: 'base' })
      );
      return sorted.concat(remain);
    },
    // 一行最多 5 个，格子按 5 列撑满宽度
    cols() {
      const n = this.displayImages.length;
      if (n <= 0) return 5;
      return Math.min(5, n);
    },
    rows() {
      const n = this.displayImages.length;
      if (!n) return 1;
      return Math.ceil(n / this.cols);
    },
    chromeScale() {
      return Math.max(1, Math.min(this.screenWidth / 1920, this.screenHeight / 1080));
    },
    pageBoxStyle() {
      return {
        width: `${this.screenWidth}px`,
        height: `${this.screenHeight}px`,
        padding: `${this.safeY}px ${this.sidePad}px`,
        boxSizing: 'border-box'
      };
    },
    sidePad() {
      return 16;
    },
    gapX() {
      return Math.round(36 * this.chromeScale);
    },
    gapY() {
      return Math.round(40 * this.chromeScale);
    },
    captionH() {
      return Math.round(46 * this.chromeScale);
    },
    topReserve() {
      return Math.round(92 * this.chromeScale);
    },
    footReserve() {
      return Math.round(124 * this.chromeScale);
    },
    layoutBox() {
      const perRow = 5;
      const rows = this.rows;
      const gapX = this.gapX;
      const gapY = this.gapY;
      const captionH = this.captionH;
      const availW = Math.max(480, this.screenWidth - this.sidePad * 2);
      const availH = Math.max(280, this.screenHeight - this.safeY * 2 - this.topReserve - this.footReserve - gapY);
      const tightGap = Math.round(10 * this.chromeScale);
      const fullW = Math.floor((availW - tightGap * (perRow - 1)) / perRow);
      const frameW = Math.max(72, Math.round(fullW * 0.8));
      const maxSlotH = Math.floor((availH - gapY * Math.max(0, rows - 1)) / rows);
      let frameH = Math.max(72, maxSlotH - captionH);
      frameH = Math.max(72, Math.round(frameH * 0.8));
      const heightCap = Math.round(frameW * 1.35);
      if (frameH > heightCap) frameH = heightCap;
      frameH = Math.max(72, Math.round(frameH * 1.3));
      if (rows === 1) frameH = Math.max(72, Math.round(frameH * 0.5));
      return {
        cardWidth: frameW,
        cardHeight: frameH,
        cardSlotHeight: frameH + captionH,
        gridWidth: perRow * frameW + gapX * (perRow - 1),
        gridHeight: rows * (frameH + captionH) + gapY * Math.max(0, rows - 1)
      };
    },
    gridStyle() {
      return {
        width: `${this.gridWidth}px`
      };
    },
    galleryStyle() {
      return {
        paddingTop: `${this.gapY}px`
      };
    },
    cardWidth() {
      return this.layoutBox.cardWidth;
    },
    cardHeight() {
      return this.layoutBox.cardHeight;
    },
    cardSlotHeight() {
      return this.layoutBox.cardSlotHeight;
    },
    gridWidth() {
      return this.layoutBox.gridWidth;
    },
    gridHeight() {
      return this.layoutBox.gridHeight;
    },
    focusAnchorId() {
      return `score-card-${this.focusedIndex}`;
    },
    statusTime() {
      const date = new Date(this.now);
      const h = String(date.getHours()).padStart(2, '0');
      const m = String(date.getMinutes()).padStart(2, '0');
      const s = String(date.getSeconds()).padStart(2, '0');
      const day = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][date.getDay()];
      return `${h}:${m}:${s} ${day}`;
    },
    syncStatusText() {
      if (this.isSyncing) return '同步中...';
      return '同步';
    }
  },
  onShow() {
    this.listVisible = true;
    this.opening = false;
    this.initLayout();
    this.recoverRemoteKeys();
    this.setScreenAlwaysOn();
    this.refreshMetronomeFromServer();
    disableAndroidTvFocusHighlight();
    blockAndroidTvDescendantFocus();
  },
  onHide() {
    this.listVisible = false;
    this.unbindKeys();
    this.releaseScreenAlwaysOn();
  },
  mounted() {
    this.initLayout();
    this.loadData();
    this.initSession();
    this.connectControlChannel();
    this.startClock();
    if (typeof window !== 'undefined') {
      window.addEventListener('resize', this.initLayout);
    }
    uni.$on('tv:foreground', this.recoverRemoteKeys);
  },
  onUnload() {
    this.listVisible = false;
    uni.$off('tv:foreground', this.recoverRemoteKeys);
    this.unbindKeys();
  },
  beforeDestroy() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.stopClock();
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.initLayout);
    }
    this.unbindKeys();
  },
  methods: {
    cardBoxStyle(index) {
      const col = index % 5;
      const row = Math.floor(index / 5);
      return {
        width: `${this.cardWidth}px`,
        marginRight: col === 4 ? '0px' : `${this.gapX}px`,
        marginBottom: row >= this.rows - 1 ? '0px' : `${this.gapY}px`
      };
    },
    shortTitle(item) {
      const raw = (item && (item.title || item.id)) || '乐谱';
      const name = String(raw).split('/').pop() || raw;
      return name;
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
    recoverRemoteKeys() {
      if (!this.listVisible || this.modalVisible || this.opening) return;
      this.lastRemoteKey = '';
      this.lastRemoteAt = -Infinity;
      this.unbindKeys();
      this.bindKeys();
    },
    bindKeys() {
      if (this.listenersBound || !this.listVisible || this.modalVisible || this.opening) return;
      this.appKeyHandler = (evt) => this.onKeyDown(evt);
      this.remoteClickHandler = (evt) => this.onRemoteClick(evt);
      if (typeof window !== 'undefined') {
        window.addEventListener('keydown', this.appKeyHandler, true);
        window.addEventListener('click', this.remoteClickHandler, true);
      }
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.key) {
        plus.key.addEventListener('keydown', this.appKeyHandler);
      }
      // #endif
      this.remoteGeneration++;
      this.listenersBound = true;
    },
    unbindKeys() {
      if (!this.listenersBound) return;
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', this.appKeyHandler, true);
        window.removeEventListener('click', this.remoteClickHandler, true);
      }
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.key && this.appKeyHandler) {
        plus.key.removeEventListener('keydown', this.appKeyHandler);
      }
      // #endif
      this.listenersBound = false;
    },
    initLayout() {
      const box = readTvViewport({ width: this.screenWidth, height: this.screenHeight });
      this.screenWidth = box.width;
      this.screenHeight = box.height;
      this.safeX = box.safeX;
      this.safeY = box.safeY;
    },
    stopClock() {
      if (!this.clockTimer) return;
      clearTimeout(this.clockTimer);
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    },
    startClock() {
      this.stopClock();
      const tick = () => {
        this.now = Date.now();
      };
      tick();
      const delay = 1000 - (Date.now() % 1000);
      this.clockTimer = setTimeout(() => {
        tick();
        this.clockTimer = setInterval(tick, 1000);
      }, delay);
    },
    async loadData() {
      const syncedImages = getLocalSyncedImages();
      if (syncedImages && syncedImages.length) {
        const refreshed = await refreshMetronomeSettings(syncedImages);
        this.baseImages = refreshed;
        this.orderIds = refreshed.map((x) => x.id);
        replaceLocalSyncedImages(refreshed);
      } else {
        // 无本地数据时，从远程API加载
        const localSheets = getFlatImagesFromStatic();
        this.baseImages = await getMergedSheetList(localSheets);
        if (!this.orderIds.length) {
          this.orderIds = this.baseImages.map((x) => x.id);
        }
      }
    },
    async refreshMetronomeFromServer() {
      if (!this.baseImages.length) return;
      try {
        const refreshed = await refreshMetronomeSettings(this.baseImages);
        this.baseImages = refreshed;
        this.orderIds = refreshed.map((x) => x.id);
        if (getLocalSyncedImages()) {
          replaceLocalSyncedImages(refreshed);
        }
      } catch (e) {
        console.warn('[List] 刷新节拍失败:', e);
      }
    },
    resetFocusState() {
      console.log('[resetFocusState] 重置焦点状态前:', {
        syncBtnFocused: this.syncBtnFocused,
        focusedIndex: this.focusedIndex,
        modalVisible: this.modalVisible
      });
      this.syncBtnFocused = false;
      this.focusedIndex = 0;
      this.modalVisible = false;
      console.log('[resetFocusState] 重置焦点状态后:', {
        syncBtnFocused: this.syncBtnFocused,
        focusedIndex: this.focusedIndex,
        modalVisible: this.modalVisible
      });
    },
    showSyncConfirm() {
      console.log('[showSyncConfirm] 点击同步按钮，当前状态:', {
        syncBtnFocused: this.syncBtnFocused,
        focusedIndex: this.focusedIndex,
        currentItem: this.displayImages[this.focusedIndex]
      });
      this.syncBtnFocused = false;
      this.modalVisible = true;
      this.unbindKeys();
      uni.showModal({
        title: '同步确认',
        content: '是否同步原版图片、电子谱和伴奏到本地？',
        confirmText: '同步',
        cancelText: '取消',
        success: (res) => {
          this.resetFocusState();
          this.bindKeys();
          if (res.confirm) {
            this.doSync();
          }
        },
        fail: () => {
          this.resetFocusState();
          this.bindKeys();
        }
      });
    },
    async doSync() {
      if (this.isSyncing) return;
      this.isSyncing = true;
      this.syncProgress = '正在同步...';
      try {
        const images = await syncAllImages((progress) => {
          this.syncProgress = `同步中 ${progress.current}/${progress.total}: ${progress.title}`;
        });
        if (images.length) {
          this.baseImages = images;
          this.orderIds = images.map((x) => x.id);
          this.focusedIndex = 0;
          this.syncBtnFocused = false;
        }
        this.syncProgress = '';
        uni.showToast({ title: `同步完成，共${images.length}首`, icon: 'success', duration: 1500 });
      } catch (e) {
        console.error('[Sync] 同步失败:', e);
        this.syncProgress = '';
        uni.showToast({ title: '同步失败', icon: 'none', duration: 1500 });
      } finally {
        this.isSyncing = false;
      }
    },
    initSession() {
      let preferred = '';
      if (typeof location !== 'undefined') {
        const hash = location.hash || '';
        const queryIndex = hash.indexOf('?');
        if (queryIndex >= 0) {
          const query = new URLSearchParams(hash.slice(queryIndex + 1));
          const session = query.get('session');
          if (isFourDigitSession(session)) preferred = String(session).trim();
        }
      }
      this.sessionId = ensureControlSession({ preferred });
    },
    connectControlChannel() {
      if (typeof EventSource === 'undefined' || typeof location === 'undefined') return;
      const host = location.hostname || '127.0.0.1';
      const sseUrl = `http://${host}:9091/events?session=${encodeURIComponent(this.sessionId)}`;
      this.eventSource = new EventSource(sseUrl);
      this.eventSource.addEventListener('action', (evt) => {
        try {
          const payload = JSON.parse(evt.data || '{}');
          this.applyControlAction(payload);
        } catch (e) {
          // ignore bad payload
        }
      });
    },
    applyControlAction(payload) {
      if (!payload || !payload.type) return;
      if (payload.type === 'reorder' && Array.isArray(payload.ids)) {
        this.orderIds = payload.ids.slice();
      } else if (payload.type === 'append_uploads' && Array.isArray(payload.items)) {
        const exists = new Set(this.uploadImages.map((x) => x.id));
        const appended = payload.items.filter((x) => x && x.id && !exists.has(x.id));
        this.uploadImages = this.uploadImages.concat(appended);
      }
      const max = Math.max(0, this.displayImages.length - 1);
      this.focusedIndex = Math.min(this.focusedIndex, max);
    },
    moveFocus(key) {
      const total = this.displayImages.length;
      if (!total) return;
      const cols = Math.max(1, this.cols);
      const index = this.focusedIndex;
      const row = Math.floor(index / cols);
      const col = index % cols;
      const rowCount = Math.max(1, Math.ceil(total / cols));

      if (key === 'left') {
        this.focusedIndex = index <= 0 ? total - 1 : index - 1;
        return;
      }
      if (key === 'right') {
        this.focusedIndex = index >= total - 1 ? 0 : index + 1;
        return;
      }
      if (key !== 'up' && key !== 'down') return;

      const delta = key === 'up' ? -1 : 1;
      let nextRow = row + delta;
      if (nextRow < 0) nextRow = rowCount - 1;
      if (nextRow >= rowCount) nextRow = 0;
      let next = nextRow * cols + col;
      if (next >= total) next = total - 1;
      this.focusedIndex = next;
    },
    openFocused() {
      if (this.opening || !this.listVisible || this.modalVisible) return;
      const item = this.displayImages[this.focusedIndex];
      console.log('[openFocused] 打开详情页:', {
        syncBtnFocused: this.syncBtnFocused,
        focusedIndex: this.focusedIndex,
        item: item ? { id: item.id, title: item.title, src: item.src } : null,
        totalImages: this.displayImages.length
      });
      if (!item) {
        console.error('[openFocused] 错误：未找到对应的乐谱项');
        return;
      }
      const flat = flattenCatalog(this.displayImages);
      const start = flat.pages.findIndex((page) => page.workId === item.id);
      uni.setStorageSync('sheet_flat_list', JSON.stringify(flat.pages));
      uni.setStorageSync('sheet_work_audio', JSON.stringify({ byWork: flat.audioByWork }));
      this.opening = true;
      this.unbindKeys();
      uni.navigateTo({
        url: `/pages/score-preview/index?index=${start >= 0 ? start : 0}`,
        fail: () => {
          this.opening = false;
          this.recoverRemoteKeys();
        },
      });
    },
    stopRemoteEvent(evt) {
      if (!evt) return;
      evt.preventDefault && evt.preventDefault();
      evt.stopPropagation && evt.stopPropagation();
    },
    onRemoteClick(evt) {
      if (this.modalVisible) return;
      // 遥控器确认键会在按键之后再点中当前原生焦点。同步按钮不再接收这次点击。
      this.stopRemoteEvent(evt);
      const now = remoteTime();
      if (now - this.lastRemoteAt < 400) return;
      this.lastRemoteKey = 'enter';
      this.lastRemoteAt = now;
      this.openFocused();
    },
    onKeyDown(evt) {
      if (!this.listenersBound || !this.listVisible || this.opening) return;
      if (evt && (evt.type === 'keyup' || evt.repeat)) return;
      const key = resolveKey(evt);
      if (!key) return;
      if (this.modalVisible) {
        this.stopRemoteEvent(evt);
        return;
      }
      const now = remoteTime();
      const gap = key === 'enter' || key === 'menu' ? 400 : 36;
      if (key === this.lastRemoteKey && now - this.lastRemoteAt < gap) {
        this.stopRemoteEvent(evt);
        return;
      }
      this.lastRemoteKey = key;
      this.lastRemoteAt = now;
      this.lastRemoteType = (evt && evt.type) || 'native';
      this.stopRemoteEvent(evt);
      if (key === 'menu') {
        this.showSyncConfirm();
        return;
      }
      if (key === 'enter') {
        this.openFocused();
        return;
      }
      if (key === 'left' || key === 'right' || key === 'up' || key === 'down') {
        this.moveFocus(key);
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
  --sn-teal: #2f6f6a;
  --sn-gold: #c9a227;
  --sn-gold-soft: rgba(201, 162, 39, 0.35);
  --sn-ink: #f2f4f2;
  --sn-muted: #8b949e;
  --sn-line: rgba(232, 235, 232, 0.1);
  position: relative;
  overflow: hidden;
  color: var(--sn-ink);
  font-family: "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}
.bg-layer {
  position: absolute;
  inset: 0;
  z-index: 0;
  background:
    radial-gradient(ellipse 70% 50% at 50% -8%, rgba(47, 111, 106, 0.22), transparent 55%),
    linear-gradient(180deg, #171b22 0%, var(--sn-bg) 45%, #0c0e12 100%);
}
.spot-layer {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  opacity: 0.55;
  background:
    repeating-linear-gradient(
      0deg,
      transparent,
      transparent 3px,
      rgba(255, 255, 255, 0.012) 3px,
      rgba(255, 255, 255, 0.012) 4px
    );
}
.baseboard {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 18px;
  z-index: 1;
  background: linear-gradient(180deg, transparent, rgba(0, 0, 0, 0.45));
  border-top: 1px solid rgba(255, 255, 255, 0.04);
}
.top-bar,
.gallery,
.foot,
.empty,
.sync-progress {
  position: relative;
  z-index: 2;
}
.top-bar {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: start;
  padding: 4px 8px 0;
  box-sizing: border-box;
}
.top-label {
  font-size: 16px;
  letter-spacing: 3px;
  color: var(--sn-muted);
  font-weight: 700;
  padding-top: 10px;
}
.brand-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}
.brand {
  font-size: 40px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--sn-gold);
  line-height: 1.05;
  font-family: "Georgia", "Songti SC", "Noto Serif SC", serif;
}
.brand-rule {
  width: 100px;
  height: 2px;
  margin-top: 6px;
  background: linear-gradient(90deg, transparent, var(--sn-gold), transparent);
}
.brand-sub {
  margin-top: 6px;
  font-size: 14px;
  color: var(--sn-muted);
  letter-spacing: 1.5px;
}
.top-actions {
  justify-self: end;
  display: flex;
  align-items: center;
  padding-top: 4px;
}
.top-time {
  margin-right: 18px;
  font-size: 15px;
  color: var(--sn-muted);
  letter-spacing: 0.5px;
}
.sync-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 20px;
  background: var(--sn-teal);
  border: 2px solid transparent;
  border-radius: 8px;
  box-sizing: border-box;
  pointer-events: none;
}
.sync-btn-focused {
  border-color: var(--sn-gold) !important;
  box-shadow: 0 0 0 3px var(--sn-gold-soft);
}
.sync-text {
  font-size: 16px;
  color: #fff;
  font-weight: 700;
  letter-spacing: 1px;
}
.sync-progress {
  display: block;
  text-align: center;
  font-size: 14px;
  color: var(--sn-teal);
  margin-top: 4px;
}
.empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
}
.empty-title {
  font-size: 34px;
  color: #fff;
  font-family: "Georgia", "Songti SC", serif;
}
.empty-desc {
  font-size: 18px;
  color: var(--sn-muted);
}
.gallery {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 0;
  box-sizing: border-box;
}
.gallery-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-start;
  align-content: flex-start;
  margin: 0;
}
.frame-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  box-sizing: border-box;
}
.frame {
  width: 100%;
  border-radius: 4px;
  padding: 7px;
  box-sizing: border-box;
  background: #1a1f27;
  border: 3px solid rgba(232, 235, 232, 0.16);
}
.frame-card.is-selected .frame {
  border-color: var(--sn-gold);
}
.mat {
  width: 100%;
  height: 100%;
  border-radius: 2px;
  overflow: hidden;
  background: #efe8dc;
}
.sheet {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
  background: #f4f1ea;
}
.frame-title {
  display: block;
  margin-top: 8px;
  max-width: 100%;
  font-size: 13px;
  font-weight: 700;
  color: #fff;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: "Georgia", "Songti SC", "Noto Serif SC", serif;
  line-height: 1.2;
}
.frame-bpm {
  display: block;
  margin-top: 4px;
  font-size: 12px;
  letter-spacing: 0.8px;
  color: var(--sn-gold);
  text-align: center;
  font-weight: 600;
  line-height: 1.2;
}
.frame-card:not(.is-selected) .frame-bpm {
  color: rgba(201, 162, 39, 0.55);
}
.foot {
  flex-shrink: 0;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 12px 8px 0;
}
.foot-meta {
  display: flex;
  align-items: flex-end;
  flex-shrink: 0;
  margin-left: 24px;
}
.hint,
.page-indicator {
  font-size: 15px;
  color: var(--sn-muted);
  letter-spacing: 0.4px;
}
.hint {
  padding-bottom: 10px;
}
.page-indicator {
  margin-right: 28px;
  margin-bottom: 10px;
}
.qr-dock {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
}
.qr {
  width: 88px;
  height: 88px;
  background: #fff;
  border-radius: 6px;
}
.qr-hint {
  margin-top: 6px;
  font-size: 14px;
  color: var(--sn-muted);
}
.page.is-uhd .brand { font-size: 64px; }
.page.is-uhd .brand-sub,
.page.is-uhd .hint,
.page.is-uhd .page-indicator,
.page.is-uhd .top-time,
.page.is-uhd .qr-hint { font-size: 24px; }
.page.is-uhd .top-label,
.page.is-uhd .sync-text { font-size: 26px; }
.page.is-uhd .frame-title { font-size: 20px; margin-top: 10px; }
.page.is-uhd .frame-bpm { font-size: 16px; margin-top: 6px; }
.page.is-uhd .qr { width: 140px; height: 140px; }
.page.is-uhd .sync-btn { padding: 18px 28px; }
</style>
