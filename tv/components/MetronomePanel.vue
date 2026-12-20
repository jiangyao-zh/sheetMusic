<template>
  <view v-if="visible" class="settings-cover" @click.self="$emit('close')">
    <view class="panel">
      <view class="settings-head">
        <text class="panel-title">播放设置</text>
        <text class="close" @click="$emit('close')">返回</text>
      </view>
      <scroll-view class="settings-options" scroll-y :style="{ height: listHeight }"
        :scroll-into-view="selectedRowId">
        <view v-for="row in rows" :key="row.id" :id="rowId(row)" class="settings-option"
          :class="{ 'is-selected': row.selected }" :aria-current="row.selected ? 'true' : null"
          @click="$emit('action', row.id, 0)">
          <text class="label">{{ row.label }}</text>
          <view class="choice">
            <text v-if="row.adjust" class="arrow" @click.stop="$emit('action', row.id, -1)">‹</text>
            <text class="value">{{ row.value }}</text>
            <text v-if="row.adjust" class="arrow" @click.stop="$emit('action', row.id, 1)">›</text>
          </view>
        </view>
      </scroll-view>
      <text class="help">上下选择 · 左右调整 · 确定执行</text>
    </view>
  </view>
</template>

<script>
export default {
  props: {
    visible: { type: Boolean, default: false },
    rows: { type: Array, default: () => [] },
  },
  computed: {
    selectedRowId() {
      const row = this.rows.find(item => item.selected);
      return row ? this.rowId(row) : '';
    },
    listHeight() {
      return Math.min(68, this.rows.length * 7.8) + 'vh';
    },
  },
  methods: {
    rowId(row) { return 'play-setting-' + row.id; },
  },
};
</script>

<style scoped>
.settings-cover {
  position: fixed;
  left: 0; top: 0; right: 0; bottom: 0;
  z-index: 999;
  display: flex;
  justify-content: center;
  align-items: center;
  background: rgba(5, 10, 14, 0.5);
}
.panel {
  width: 65vh;
  min-width: min(450px, 90vw);
  max-width: 82vw;
  box-sizing: border-box;
  padding: 2.5vh;
  border-radius: 1.8vh;
  background: #191f26;
  color: #f4f6f4;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
}
.settings-head, .settings-option, .choice { display: flex; justify-content: space-between; align-items: center; }
.settings-head { margin-bottom: 2vh; }
.panel-title { font-weight: 700; font-size: 3.1vh; }
.close, .settings-option, .arrow { cursor: pointer; }
.close, .help { color: #b1bcc4; font-size: 1.8vh; }
.settings-option {
  box-sizing: border-box;
  min-height: 7.1vh;
  margin-bottom: 0.7vh;
  padding: 0 1.45vh;
  border: 2px solid transparent;
  border-radius: 0.8vh;
  background: #12171d;
}
.settings-option.is-selected {
  border-color: #ffd98c;
  background: #efba57;
  color: #242014;
}
.settings-option.is-selected .label, .settings-option.is-selected .value,
.settings-option.is-selected .arrow { color: #242014; font-weight: 700; }
.label { flex: none; padding-right: 2vh; font-size: 2.2vh; }
.choice { justify-content: flex-end; min-width: 0; }
.value { font-size: 2.25vh; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arrow { flex: none; padding: 0 1.2vh; font-size: 3.9vh; line-height: 1.4; color: #c9d4d9; }
.arrow:first-child { padding-left: 0; }
.arrow:last-child { padding-right: 0; }
.help { display: block; text-align: center; padding-top: 1.1vh; }
</style>
