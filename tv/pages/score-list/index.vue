<template>
  <view class="page">
    <view class="bg-layer"></view>
    <view class="spot-layer"></view>

    <view class="header">
      <view class="status-row">
        <text class="status-left">{{ statusTime }} · {{ chineseDate }}</text>
        <text class="status-right">在线 · {{ displayImages.length }} 张</text>
      </view>
      <view class="title-row">
        <view class="brand-wrap">
          <text class="brand">TempoScore</text>
          <text class="brand-sub">舞台夜练</text>
        </view>
        <view class="sync-btn" :class="{ 'sync-btn-focused': syncBtnFocused }">
          <text class="sync-text">{{ syncStatusText }}</text>
        </view>
      </view>
      <text v-if="syncProgress" class="sync-progress">{{ syncProgress }}</text>
    </view>

    <view v-if="displayImages.length === 0" class="empty">
      <text class="empty-title">舞台还空着</text>
      <text class="empty-desc">请把乐谱图片放到 static/scores，或点击同步拉取后台曲库。</text>
    </view>

    <scroll-view
      v-else
      class="list"
      scroll-y
      :scroll-into-view="focusAnchorId"
      :show-scrollbar="false"
      :focusable="false"
    >
      <view class="grid" :style="{ gridTemplateColumns: `repeat(${cols}, ${itemSize}px)` }">
        <view
          v-for="(item, index) in displayImages"
          :key="item.id"
          :id="`score-card-${index}`"
          class="card"
          :class="{ 'is-selected': index === focusedIndex && !syncBtnFocused }"
          :style="{ width: itemSize + 'px' }"
        >
          <view class="thumb-frame" :style="{ width: (itemSize - 16) + 'px', height: (itemSize - 16) + 'px' }">
            <image class="thumb" :src="item.src" mode="aspectFit" />
            <text class="index-tag">{{ index + 1 }}</text>
          </view>
          <text class="card-title">{{ shortTitle(item) }}</text>
          <text class="card-meta">{{ item.bpm || 80 }} BPM · {{ (item.beatsPerBar || 4) }}/{{ (item.beatDenominator || 4) }}</text>
        </view>
      </view>
    </scroll-view>

    <view class="manage-block">
      <text class="manage-label">扫码管理</text>
      <image class="qr" :src="qrCodeUrl" mode="aspectFit" />
      <text class="qr-hint">手机继续浏览</text>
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
      cols: 5,
      now: Date.now(),
      clockTimer: null,
      screenWidth: 1920,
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
    itemSize() {
      // Stage Night：略放大卡片，便于远距离阅读曲名与 BPM
      const raw = Math.floor((this.screenWidth - 380) / this.cols);
      return Math.max(110, Math.min(200, raw));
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
      return name.length > 18 ? `${name.slice(0, 16)}…` : name;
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
        return;
      }
      // #endif
      try {
        const info = uni.getSystemInfoSync();
        this.screenWidth = info && info.windowWidth ? info.windowWidth : this.screenWidth;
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
      if (!total) return;
      const cols = this.cols;
      const rows = Math.ceil(total / cols);
      const row = Math.floor(this.focusedIndex / cols);
      const col = this.focusedIndex % cols;

      console.log('[moveFocus] 移动焦点前:', {
        key,
        syncBtnFocused: this.syncBtnFocused,
        focusedIndex: this.focusedIndex,
        currentItem: this.displayImages[this.focusedIndex]
      });

      // 向上键：如果在第一行，选中同步按钮
      if (key === 'up' && row === 0) {
        this.syncBtnFocused = true;
        console.log('[moveFocus] 选中同步按钮');
        return;
      }
      // 向下键：如果同步按钮被选中，取消选中并回到列表
      if (key === 'down' && this.syncBtnFocused) {
        this.syncBtnFocused = false;
        console.log('[moveFocus] 取消同步按钮，回到列表 index=', this.focusedIndex);
        return;
      }
      // 同步按钮被选中时，左右键无效
      if (this.syncBtnFocused) {
        console.log('[moveFocus] 同步按钮选中中，忽略左右键');
        return;
      }

      let nextRow = row;
      let nextCol = col;
      if (key === 'left') nextCol = Math.max(0, col - 1);
      if (key === 'right') nextCol = Math.min(cols - 1, col + 1);
      if (key === 'up') nextRow = Math.max(0, row - 1);
      if (key === 'down') nextRow = Math.min(rows - 1, row + 1);
      let next = nextRow * cols + nextCol;
      if (next >= total) next = total - 1;
      this.focusedIndex = next;

      console.log('[moveFocus] 移动焦点后:', {
        focusedIndex: this.focusedIndex,
        nextItem: this.displayImages[this.focusedIndex]
      });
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
  --sn-bg-elevated: #1a1f27;
  --sn-teal: #2f6f6a;
  --sn-teal-soft: rgba(47, 111, 106, 0.35);
  --sn-gold: #c9a227;
  --sn-gold-soft: rgba(201, 162, 39, 0.28);
  --sn-ink: #e8ebe8;
  --sn-muted: #8b949e;
  --sn-line: rgba(232, 235, 232, 0.08);
  min-height: 100vh;
  padding: 18px 22px;
  position: relative;
  overflow: hidden;
  color: var(--sn-ink);
  font-family: "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
}
.bg-layer {
  position: absolute;
  inset: 0;
  z-index: 0;
  background:
    radial-gradient(ellipse 80% 55% at 18% -10%, rgba(47, 111, 106, 0.28), transparent 55%),
    radial-gradient(ellipse 60% 40% at 92% 8%, rgba(201, 162, 39, 0.08), transparent 50%),
    linear-gradient(165deg, #161a21 0%, var(--sn-bg) 42%, #0e1115 100%);
}
.spot-layer {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background:
    linear-gradient(180deg, transparent 0%, rgba(18, 21, 26, 0.35) 100%),
    repeating-linear-gradient(
      0deg,
      transparent,
      transparent 3px,
      rgba(255, 255, 255, 0.012) 3px,
      rgba(255, 255, 255, 0.012) 4px
    );
  opacity: 0.7;
  animation: spot-breathe 8s ease-in-out infinite;
}
@keyframes spot-breathe {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 0.85; }
}
.header,
.list,
.manage-block,
.empty {
  position: relative;
  z-index: 2;
}
.header {
  margin-bottom: 14px;
  padding: 2px 4px 0;
}
.status-row {
  display: flex;
  justify-content: space-between;
  margin-bottom: 10px;
}
.status-left,
.status-right {
  color: var(--sn-muted);
  font-size: 11px;
  letter-spacing: 0.6px;
  font-weight: 500;
}
.title-row {
  display: flex;
  align-items: flex-end;
  gap: 16px;
}
.brand-wrap {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.brand {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: var(--sn-ink);
  line-height: 1.1;
  font-family: "Georgia", "Songti SC", "Noto Serif SC", serif;
}
.brand-sub {
  font-size: 12px;
  color: var(--sn-teal);
  letter-spacing: 3px;
  font-weight: 600;
  text-transform: uppercase;
}
.sync-btn {
  margin-left: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 18px;
  background: var(--sn-teal-soft);
  border: 1px solid rgba(47, 111, 106, 0.55);
  border-radius: 6px;
  cursor: pointer;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.25s ease, background 0.25s ease, transform 0.25s ease;
}
.sync-btn-focused {
  background: var(--sn-gold-soft) !important;
  border-color: var(--sn-gold) !important;
  transform: translateY(-1px);
}
.sync-text {
  font-size: 13px;
  color: var(--sn-ink);
  font-weight: 600;
  letter-spacing: 1px;
}
.sync-progress {
  display: block;
  font-size: 11px;
  color: var(--sn-teal);
  margin-top: 8px;
  letter-spacing: 0.4px;
  font-weight: 500;
}
.empty {
  margin-top: 48px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-width: 420px;
}
.empty-title {
  font-size: 22px;
  color: var(--sn-ink);
  font-family: "Georgia", "Songti SC", serif;
}
.empty-desc {
  font-size: 13px;
  color: var(--sn-muted);
  line-height: 1.5;
}
.list {
  height: calc(100vh - 150px);
  width: calc(100% - 300px);
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
  -webkit-tap-highlight-color: transparent;
}
.list:focus,
.list:focus-visible,
.list:active {
  border: none !important;
  outline: none !important;
  box-shadow: none !important;
}
.grid {
  display: grid;
  gap: 14px 12px;
  justify-content: start;
  align-content: start;
  padding-bottom: 24px;
}
.card {
  border: 1px solid transparent;
  border-radius: 4px;
  padding: 8px 6px 10px;
  background: transparent;
  position: relative;
  box-sizing: border-box;
  outline: none;
  transition: border-color 0.2s ease, background 0.2s ease, transform 0.2s ease;
}
.card.is-selected {
  border-color: var(--sn-gold);
  background: rgba(201, 162, 39, 0.06);
  transform: translateY(-2px);
}
.card:not(.is-selected) {
  border-color: transparent !important;
}
.card:focus,
.card:active,
.card:focus-visible {
  outline: none !important;
  box-shadow: none !important;
}
.thumb-frame {
  position: relative;
  margin: 0 auto 8px;
  border-radius: 3px;
  overflow: hidden;
  background: var(--sn-bg-elevated);
  border: 1px solid var(--sn-line);
}
.thumb {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
  background: #0c0e12;
}
.index-tag {
  position: absolute;
  right: 6px;
  bottom: 6px;
  min-width: 18px;
  padding: 2px 5px;
  border-radius: 2px;
  background: rgba(18, 21, 26, 0.82);
  color: var(--sn-ink);
  font-size: 10px;
  line-height: 1.2;
  text-align: center;
  letter-spacing: 0.3px;
}
.card-title {
  display: block;
  font-size: 12px;
  color: var(--sn-ink);
  margin-bottom: 3px;
  padding: 0 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
  font-weight: 600;
}
.card-meta {
  display: block;
  font-size: 10px;
  color: var(--sn-muted);
  padding: 0 2px;
  letter-spacing: 0.3px;
}
.card.is-selected .card-meta {
  color: var(--sn-gold);
}
.manage-block {
  position: fixed;
  right: 36px;
  bottom: 24px;
  z-index: 99;
  width: 240px;
  border: 1px solid rgba(47, 111, 106, 0.45);
  border-radius: 8px;
  padding: 14px;
  background: rgba(26, 31, 39, 0.92);
  transform: scale(0.28);
  transform-origin: right bottom;
  display: flex;
  flex-direction: column;
  align-items: center;
}
.manage-label {
  display: block;
  font-size: 20px;
  color: var(--sn-ink);
  margin-bottom: 8px;
  text-align: center;
  letter-spacing: 1px;
}
.qr {
  width: 211.2px;
  height: 211.2px;
  background: #fff;
  border-radius: 6px;
}
.qr-hint {
  display: block;
  color: var(--sn-muted);
  font-size: 16px;
  margin-top: 8px;
  text-align: center;
}
</style>
