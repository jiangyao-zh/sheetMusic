<template>
  <view class="page">
    <view class="bg-layer"></view>
    <view class="spot-layer"></view>

    <view class="shell">
      <view class="sidebar">
        <view class="brand-wrap">
          <text class="brand">TempoScore</text>
          <text class="brand-sub">Stage Night Practice</text>
          <text class="brand-sub-cn">舞台夜练</text>
        </view>

        <view class="nav-list">
          <view
            v-for="item in navItems"
            :key="item.id"
            class="nav-item"
            :class="{ active: item.id === 'sheets' }"
          >
            <text class="nav-icon">{{ item.icon }}</text>
            <text class="nav-label">{{ item.label }}</text>
          </view>
        </view>

        <view class="sidebar-foot">
          <text class="sync-label">SYNC</text>
          <view class="sync-btn" :class="{ 'sync-btn-focused': syncBtnFocused }">
            <text class="sync-text">{{ syncStatusText }}</text>
          </view>
          <text v-if="syncProgress" class="sync-progress">{{ syncProgress }}</text>
          <view class="qr-mini">
            <image class="qr" :src="qrCodeUrl" mode="aspectFit" />
            <text class="qr-hint">扫码管理</text>
          </view>
        </view>
      </view>

      <view class="main">
        <view class="main-top">
          <view class="main-heading">
            <text class="main-title">全部乐谱</text>
            <text class="main-count">{{ displayImages.length }} 份</text>
          </view>
          <view class="main-tools">
            <text class="tool-chip active">LIST</text>
            <text class="tool-meta">{{ statusTime }}</text>
          </view>
        </view>

        <view v-if="displayImages.length === 0" class="empty">
          <text class="empty-title">舞台还空着</text>
          <text class="empty-desc">请把乐谱放到 static/scores，或按同步拉取后台曲库。</text>
        </view>

        <scroll-view
          v-else
          class="list"
          scroll-y
          :scroll-into-view="focusAnchorId"
          :show-scrollbar="false"
          :focusable="false"
        >
          <view class="grid" :style="{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }">
            <view
              v-for="(item, index) in displayImages"
              :key="item.id"
              :id="`score-card-${index}`"
              class="card"
              :class="{ 'is-selected': index === focusedIndex && !syncBtnFocused }"
            >
              <view class="thumb-frame" :style="{ height: cardThumbHeight + 'px' }">
                <image class="thumb" :src="item.src" mode="aspectFill" />
              </view>
              <view class="card-body">
                <text class="card-title">{{ shortTitle(item) }}</text>
                <text class="card-composer">{{ composerLine(item) }}</text>
                <text class="card-meta">{{ metaLine(item) }}</text>
              </view>
            </view>
          </view>
        </scroll-view>

        <view class="main-foot">
          <text class="hint">方向键浏览 · 确认打开</text>
          <text class="page-indicator">{{ pageIndicator }}</text>
        </view>
      </view>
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
      cols: 4,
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
      modalVisible: false,
      navItems: [
        { id: 'sheets', label: '乐谱库', icon: '♪' },
        { id: 'favorites', label: '收藏', icon: '★' },
        { id: 'recent', label: '最近', icon: '◷' },
        { id: 'collections', label: '合集', icon: '▤' },
        { id: 'settings', label: '设置', icon: '⚙' }
      ]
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
    // 主区可用宽度（侧栏约 280 + 边距）后按 4 列横卡计算
    cardWidth() {
      const main = Math.max(640, this.screenWidth - 320);
      return Math.floor((main - 48) / this.cols);
    },
    cardThumbHeight() {
      return Math.max(120, Math.round(this.cardWidth * 0.58));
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
      return '同步曲库';
    },
    pageIndicator() {
      const total = this.displayImages.length;
      if (!total) return '0 / 0';
      const page = Math.floor(this.focusedIndex / this.cols) + 1;
      const pages = Math.max(1, Math.ceil(total / this.cols));
      return `${page} / ${pages}`;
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
      return name.length > 28 ? `${name.slice(0, 26)}…` : name;
    },
    composerLine(item) {
      if (item && item.composer) return item.composer;
      const bpm = (item && item.bpm) || 80;
      return `${bpm} BPM`;
    },
    metaLine(item) {
      const beats = (item && item.beatsPerBar) || 4;
      const den = (item && item.beatDenominator) || 4;
      const type = (item && item.type) === 'upload' ? '云端' : '本地';
      return `${beats}/${den} · ${type}`;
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
      if (!total && key !== 'left') return;
      const cols = this.cols;
      const rows = Math.max(1, Math.ceil(total / cols));
      const row = Math.floor(this.focusedIndex / cols);
      const col = this.focusedIndex % cols;

      // 侧栏同步：从首列左移进入；右移回到网格
      if (key === 'left' && (col === 0 || !total) && !this.syncBtnFocused) {
        this.syncBtnFocused = true;
        return;
      }
      if (this.syncBtnFocused) {
        if (key === 'right' || key === 'down') {
          this.syncBtnFocused = false;
        }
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
  --sn-bg-elevated: #1a1f27;
  --sn-teal: #2f6f6a;
  --sn-teal-soft: rgba(47, 111, 106, 0.45);
  --sn-gold: #c9a227;
  --sn-gold-glow: rgba(201, 162, 39, 0.45);
  --sn-ink: #f2f4f2;
  --sn-muted: #8b949e;
  --sn-line: rgba(232, 235, 232, 0.1);
  --sidebar-w: 280px;
  min-height: 100vh;
  height: 100vh;
  padding: 0;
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
    radial-gradient(ellipse 55% 48% at 52% -6%, rgba(47, 111, 106, 0.32), transparent 58%),
    linear-gradient(165deg, #171b22 0%, var(--sn-bg) 42%, #0d1014 100%);
}
.spot-layer {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
  background: repeating-linear-gradient(
    0deg,
    transparent,
    transparent 3px,
    rgba(255, 255, 255, 0.012) 3px,
    rgba(255, 255, 255, 0.012) 4px
  );
  animation: spot-breathe 8s ease-in-out infinite;
}
@keyframes spot-breathe {
  0%, 100% { opacity: 0.5; }
  50% { opacity: 0.85; }
}
.shell {
  position: relative;
  z-index: 2;
  display: flex;
  height: 100vh;
  width: 100%;
}
.sidebar {
  flex: 0 0 var(--sidebar-w);
  width: var(--sidebar-w);
  height: 100%;
  padding: 36px 24px 28px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--sn-line);
  background: rgba(12, 14, 18, 0.35);
}
.brand-wrap {
  margin-bottom: 36px;
}
.brand {
  display: block;
  font-size: 42px;
  font-weight: 700;
  letter-spacing: 0.4px;
  line-height: 1.05;
  color: #fff;
  font-family: "Segoe UI", "PingFang SC", sans-serif;
}
.brand-sub {
  display: block;
  margin-top: 10px;
  font-size: 15px;
  color: var(--sn-teal);
  letter-spacing: 1.2px;
  font-weight: 600;
}
.brand-sub-cn {
  display: block;
  margin-top: 4px;
  font-size: 13px;
  color: var(--sn-muted);
  letter-spacing: 2px;
}
.nav-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex: 1 1 auto;
  min-height: 0;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 16px;
  border-radius: 10px;
  color: var(--sn-muted);
}
.nav-item.active {
  background: var(--sn-teal-soft);
  color: #fff;
}
.nav-icon {
  font-size: 18px;
  width: 22px;
  text-align: center;
}
.nav-label {
  font-size: 20px;
  font-weight: 600;
  letter-spacing: 0.3px;
}
.sidebar-foot {
  margin-top: auto;
  padding-top: 18px;
}
.sync-label {
  display: block;
  font-size: 12px;
  letter-spacing: 2.5px;
  color: var(--sn-muted);
  font-weight: 600;
  margin-bottom: 10px;
}
.sync-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 16px 18px;
  background: var(--sn-teal);
  border: 2px solid transparent;
  border-radius: 10px;
  box-sizing: border-box;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.2s ease;
}
.sync-btn-focused {
  border-color: var(--sn-gold) !important;
  box-shadow: 0 0 0 3px var(--sn-gold-glow);
  transform: translateY(-1px);
}
.sync-text {
  font-size: 18px;
  color: #fff;
  font-weight: 700;
  letter-spacing: 1px;
}
.sync-progress {
  display: block;
  margin-top: 10px;
  font-size: 13px;
  color: var(--sn-teal);
}
.qr-mini {
  margin-top: 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.qr {
  width: 72px;
  height: 72px;
  background: #fff;
  border-radius: 6px;
}
.qr-hint {
  font-size: 12px;
  color: var(--sn-muted);
}
.main {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 32px 36px 20px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
}
.main-top {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  margin-bottom: 22px;
  flex-shrink: 0;
}
.main-heading {
  display: flex;
  align-items: baseline;
  gap: 14px;
}
.main-title {
  font-size: 34px;
  font-weight: 700;
  color: #fff;
  letter-spacing: 0.2px;
}
.main-count {
  font-size: 18px;
  color: var(--sn-muted);
  font-weight: 500;
}
.main-tools {
  display: flex;
  align-items: center;
  gap: 18px;
}
.tool-chip {
  font-size: 15px;
  letter-spacing: 1.5px;
  color: var(--sn-muted);
  font-weight: 700;
  padding-bottom: 4px;
  border-bottom: 2px solid transparent;
}
.tool-chip.active {
  color: var(--sn-teal);
  border-bottom-color: var(--sn-teal);
}
.tool-meta {
  font-size: 15px;
  color: var(--sn-muted);
}
.empty {
  margin-top: 64px;
  max-width: 520px;
}
.empty-title {
  display: block;
  font-size: 32px;
  color: #fff;
  margin-bottom: 10px;
}
.empty-desc {
  display: block;
  font-size: 18px;
  color: var(--sn-muted);
  line-height: 1.5;
}
.list {
  flex: 1 1 auto;
  min-height: 0;
  height: auto;
  width: 100%;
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
  gap: 22px 20px;
  align-content: start;
  padding-bottom: 12px;
}
.card {
  border: 3px solid transparent;
  border-radius: 12px;
  padding: 8px;
  background: transparent;
  box-sizing: border-box;
  outline: none;
  transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
}
.card.is-selected {
  border-color: var(--sn-gold);
  box-shadow: 0 0 0 4px var(--sn-gold-glow);
  transform: translateY(-2px);
}
.card:focus,
.card:active,
.card:focus-visible {
  outline: none !important;
}
.thumb-frame {
  width: 100%;
  border-radius: 8px;
  overflow: hidden;
  background: #0c0e12;
  border: 1px solid var(--sn-line);
}
.thumb {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
}
.card-body {
  padding: 12px 4px 6px;
}
.card-title {
  display: block;
  font-size: 22px;
  font-weight: 700;
  color: #fff;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-composer {
  display: block;
  margin-top: 6px;
  font-size: 16px;
  color: rgba(242, 244, 242, 0.78);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.card-meta {
  display: block;
  margin-top: 4px;
  font-size: 14px;
  color: var(--sn-muted);
  letter-spacing: 0.3px;
}
.card.is-selected .card-composer,
.card.is-selected .card-meta {
  color: rgba(201, 162, 39, 0.92);
}
.main-foot {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 14px;
}
.hint {
  font-size: 15px;
  color: var(--sn-muted);
  letter-spacing: 0.4px;
}
.page-indicator {
  font-size: 15px;
  color: var(--sn-muted);
  font-variant-numeric: tabular-nums;
}
@media screen and (max-width: 1280px) {
  .page { --sidebar-w: 240px; }
  .brand { font-size: 34px; }
  .main-title { font-size: 28px; }
  .card-title { font-size: 18px; }
  .nav-label { font-size: 17px; }
  .main { padding: 24px 24px 16px; }
  .sidebar { padding: 28px 18px 22px; }
}
</style>
