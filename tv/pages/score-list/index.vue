<template>
  <view class="page">
    <view class="bg-layer"></view>
    <view class="spot-layer"></view>
    <view class="baseboard"></view>

    <view class="top-bar">
      <text class="top-label">LIST</text>
      <view class="brand-center">
        <text class="brand">TempoScore</text>
        <view class="brand-rule"></view>
        <text class="brand-sub">舞台夜练 · {{ displayImages.length }} 份</text>
      </view>
      <view class="top-actions">
        <text class="top-time">{{ statusTime }}</text>
        <view class="sync-btn" :class="{ 'sync-btn-focused': syncBtnFocused }">
          <text class="sync-text">{{ syncStatusText }}</text>
        </view>
      </view>
    </view>
    <text v-if="syncProgress" class="sync-progress">{{ syncProgress }}</text>

    <view v-if="displayImages.length === 0" class="empty">
      <text class="empty-title">舞台还空着</text>
      <text class="empty-desc">请把乐谱放到 static/scores，或按同步拉取后台曲库。</text>
    </view>

    <view v-else class="gallery">
      <view
        class="gallery-grid"
        :style="{
          gridTemplateColumns: `repeat(${cols}, ${cardWidth}px)`,
          gridTemplateRows: `repeat(${rows}, ${cardSlotHeight}px)`,
          columnGap: gapX + 'px',
          rowGap: gapY + 'px',
          width: gridWidth + 'px',
          height: gridHeight + 'px'
        }"
      >
        <view
          v-for="(item, index) in displayImages"
          :key="item.id"
          :id="`score-card-${index}`"
          class="frame-card"
          :class="{ 'is-selected': index === focusedIndex && !syncBtnFocused }"
          :style="{ width: cardWidth + 'px' }"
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
      <text class="hint">方向键选择 · 确认打开 · 首行上键同步</text>
      <text class="page-indicator">{{ focusedIndex + 1 }} / {{ displayImages.length || 0 }}</text>
    </view>

    <view class="qr-dock">
      <image class="qr" :src="qrCodeUrl" mode="aspectFit" />
      <text class="qr-hint">扫码管理</text>
    </view>
  </view>
</template>

<script>
import { getFlatImagesFromStatic } from '@/src/data/flatImages';
import { getMergedSheetList, refreshMetronomeSettings } from '@/src/api/sheetApi';
import { getApiHost } from '@/src/config/api';
import { syncAllImages, getLocalSyncedImages, replaceLocalSyncedImages } from '@/src/utils/syncImages';
import { ensureControlSession, isFourDigitSession } from '@/src/utils/controlSession';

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
  176: 'menu',
  96: 'enter',
  160: 'enter'
};

function resolveKey(evt) {
  if (typeof evt === 'number') {
    return KEY_MAP[evt] || '';
  }
  const byKey = (evt && evt.key) || '';
  if (byKey === 'Enter') return 'enter';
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
      appKeyHandler: null,
      listenersBound: false,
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
    // 面向日常 8–12 份：一页网格看全，不滚动
    cols() {
      const n = this.displayImages.length;
      if (n <= 0) return 4;
      if (n <= 3) return n;
      if (n <= 6) return 3;
      if (n <= 8) return 4;
      return 4; // 9–12 → 4×3
    },
    rows() {
      const n = this.displayImages.length;
      if (!n) return 1;
      return Math.ceil(n / this.cols);
    },
    gapX() {
      return this.displayImages.length >= 9 ? 16 : 20;
    },
    gapY() {
      return this.displayImages.length >= 9 ? 12 : 16;
    },
    captionH() {
      return this.displayImages.length >= 9 ? 44 : 50;
    },
    layoutBox() {
      const padX = 56;
      const topH = 96;
      const footH = 52;
      const availW = Math.max(480, this.screenWidth - padX * 2);
      const availH = Math.max(280, this.screenHeight - topH - footH);
      const cols = this.cols;
      const rows = this.rows;
      const gapX = this.gapX;
      const gapY = this.gapY;
      const captionH = this.captionH;
      const maxSlotW = Math.floor((availW - gapX * (cols - 1)) / cols);
      const maxSlotH = Math.floor((availH - gapY * (rows - 1)) / rows);
      // 画框略竖，但优先塞进一页
      let frameW = maxSlotW;
      let frameH = Math.max(72, maxSlotH - captionH);
      const idealH = Math.round(frameW * 1.18);
      if (idealH < frameH) frameH = idealH;
      const idealW = Math.round(frameH / 1.18);
      if (idealW < frameW) frameW = idealW;
      return {
        cardWidth: Math.max(110, frameW),
        cardHeight: Math.max(72, frameH),
        cardSlotHeight: Math.max(72, frameH) + captionH,
        gridWidth: cols * Math.max(110, frameW) + gapX * (cols - 1),
        gridHeight: rows * (Math.max(72, frameH) + captionH) + gapY * (rows - 1)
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
      const day = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][date.getDay()];
      return `${h}:${m} ${day}`;
    },
    chineseDate() {
      const date = new Date(this.now);
      const months = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];
      const days = ['日', '一', '二', '三', '四', '五', '六'];
      const month = months[date.getMonth()];
      const day = date.getDate();
      const weekday = days[date.getDay()];
      return `${month}月${day}日 星期${weekday}`;
    },
    syncStatusText() {
      if (this.isSyncing) return '同步中...';
      return '同步';
    }
  },
  onShow() {
    this.initLayout();
    this.bindKeys();
    this.setScreenAlwaysOn();
    this.refreshMetronomeFromServer();
  },
  onHide() {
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
    this.bindKeys();
  },
  onUnload() {
    this.unbindKeys();
  },
  beforeDestroy() {
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('resize', this.initLayout);
    }
    this.unbindKeys();
  },
  methods: {
    shortTitle(item) {
      const raw = (item && (item.title || item.id)) || '乐谱';
      const name = String(raw).split('/').pop() || raw;
      return name.length > 22 ? `${name.slice(0, 20)}…` : name;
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
      if (this.listenersBound) return;
      if (typeof window !== 'undefined') {
        window.addEventListener('keydown', this.onKeyDown);
        window.addEventListener('keyup', this.onKeyDown);
      }
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.key) {
        this.appKeyHandler = (evt) => this.onKeyDown(evt);
        plus.key.addEventListener('keydown', this.appKeyHandler);
        plus.key.addEventListener('keyup', this.appKeyHandler);
      }
      // #endif
      this.listenersBound = true;
    },
    unbindKeys() {
      if (!this.listenersBound) return;
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', this.onKeyDown);
        window.removeEventListener('keyup', this.onKeyDown);
      }
      // #ifdef APP-PLUS
      if (typeof plus !== 'undefined' && plus.key && this.appKeyHandler) {
        plus.key.removeEventListener('keydown', this.appKeyHandler);
        plus.key.removeEventListener('keyup', this.appKeyHandler);
      }
      // #endif
      this.listenersBound = false;
    },
    initLayout() {
      // #ifdef H5
      if (typeof window !== 'undefined') {
        this.screenWidth = window.innerWidth || this.screenWidth;
        this.screenHeight = window.innerHeight || this.screenHeight;
        return;
      }
      // #endif
      try {
        const info = uni.getSystemInfoSync();
        this.screenWidth = info && info.windowWidth ? info.windowWidth : this.screenWidth;
        this.screenHeight = info && info.windowHeight ? info.windowHeight : this.screenHeight;
      } catch (e) {
        // ignore
      }
    },
    startClock() {
      this.now = Date.now();
      if (this.clockTimer) clearInterval(this.clockTimer);
      this.clockTimer = setInterval(() => {
        this.now = Date.now();
      }, 30000);
    },
    async loadData() {
      const syncedImages = getLocalSyncedImages();
      if (syncedImages && syncedImages.length) {
        const refreshed = await refreshMetronomeSettings(syncedImages);
        this.baseImages = refreshed;
        replaceLocalSyncedImages(refreshed);
        if (!this.orderIds.length) {
          this.orderIds = refreshed.map((x) => x.id);
        }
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
        content: '是否同步所有乐谱图片到本地？',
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
        uni.showToast({ title: `同步完成，共${images.length}张`, icon: 'success', duration: 1500 });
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
      const cols = this.cols;
      const rows = Math.max(1, this.rows);
      const row = Math.floor(this.focusedIndex / cols);
      const col = this.focusedIndex % cols;

      if (key === 'up' && row === 0 && !this.syncBtnFocused) {
        this.syncBtnFocused = true;
        return;
      }
      if (this.syncBtnFocused) {
        if (key === 'down') this.syncBtnFocused = false;
        return;
      }
      if (!total) return;

      let nextRow = row;
      let nextCol = col;
      if (key === 'left') nextCol = Math.max(0, col - 1);
      if (key === 'right') nextCol = Math.min(cols - 1, col + 1);
      if (key === 'up') nextRow = Math.max(0, row - 1);
      if (key === 'down') nextRow = Math.min(rows - 1, row + 1);
      let next = nextRow * cols + nextCol;
      if (next >= total) next = total - 1;
      this.focusedIndex = Math.max(0, next);
    },
    openFocused() {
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
      this.unbindKeys();
      uni.setStorageSync('sheet_flat_list', JSON.stringify(this.displayImages));
      uni.navigateTo({
        url: `/pages/score-preview/index?index=${this.focusedIndex}`
      });
    },
    onKeyDown(evt) {
      const key = resolveKey(evt);
      console.log('[onKeyDown] 按键事件触发:', {
        key,
        repeat: evt && evt.repeat,
        modalVisible: this.modalVisible,
        focusedIndex: this.focusedIndex,
        syncBtnFocused: this.syncBtnFocused
      });
      
      if (this.modalVisible) return;
      if (evt && evt.repeat) return;
      if (!key) return;
      const now = Date.now();
      const evtType = (evt && evt.type) || 'native';
      if (key === this.lastRemoteKey && now - this.lastRemoteAt < 140) {
        console.log('[onKeyDown] 防抖过滤: 相同按键间隔过短');
        return;
      }
      if (evtType === this.lastRemoteType && now - this.lastRemoteAt < 60) {
        console.log('[onKeyDown] 防抖过滤: 相同事件类型间隔过短');
        return;
      }
      this.lastRemoteKey = key;
      this.lastRemoteAt = now;
      this.lastRemoteType = evtType;
      if (key === 'enter') {
        evt.preventDefault && evt.preventDefault();
        console.log('[onKeyDown] Enter键按下，判断状态:', {
          syncBtnFocused: this.syncBtnFocused,
          focusedIndex: this.focusedIndex,
          willTrigger: this.syncBtnFocused ? 'showSyncConfirm' : 'openFocused'
        });
        if (this.syncBtnFocused) {
          this.showSyncConfirm();
        } else {
          this.openFocused();
        }
        return;
      }
      if (key === 'left' || key === 'right' || key === 'up' || key === 'down') {
        this.moveFocus(key);
      }
      evt.preventDefault && evt.preventDefault();
    }
  }
};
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
  min-height: 100vh;
  height: 100vh;
  padding: 0;
  position: relative;
  overflow: hidden;
  color: var(--sn-ink);
  font-family: "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
  display: flex;
  flex-direction: column;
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
  padding: 18px 40px 4px;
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
  gap: 14px;
  padding-top: 4px;
}
.top-time {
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
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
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
  align-items: center;
  justify-content: center;
  padding: 4px 56px 0;
  box-sizing: border-box;
}
.gallery-grid {
  display: grid;
  justify-content: center;
  align-content: center;
  column-gap: 20px;
  row-gap: 16px;
  margin: 0 auto;
}
.frame-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  box-sizing: border-box;
}
.frame {
  width: 100%;
  border-radius: 4px;
  padding: 7px;
  box-sizing: border-box;
  background: #1a1f27;
  border: 2px solid rgba(232, 235, 232, 0.12);
  box-shadow: 0 12px 28px rgba(0, 0, 0, 0.32);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.frame-card.is-selected .frame {
  border-color: var(--sn-gold);
  box-shadow:
    0 0 0 3px var(--sn-gold-soft),
    0 16px 36px rgba(0, 0, 0, 0.4);
  transform: translateY(-4px);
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
  font-size: 15px;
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
  margin-top: 3px;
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
  align-items: center;
  justify-content: space-between;
  padding: 10px 40px 28px;
}
.hint,
.page-indicator {
  font-size: 15px;
  color: var(--sn-muted);
  letter-spacing: 0.4px;
}
.qr-dock {
  position: absolute;
  right: 28px;
  bottom: 28px;
  z-index: 5;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  transform: scale(0.55);
  transform-origin: right bottom;
  opacity: 0.85;
}
.qr {
  width: 96px;
  height: 96px;
  background: #fff;
  border-radius: 6px;
}
.qr-hint {
  font-size: 14px;
  color: var(--sn-muted);
}
@media screen and (max-width: 1280px) {
  .brand { font-size: 40px; }
  .frame-title { font-size: 17px; }
  .top-bar { padding: 22px 28px 6px; }
  .gallery-track { padding: 18px 36px 8px; gap: 20px; }
}
</style>
