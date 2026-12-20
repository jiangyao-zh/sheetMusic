<template>
  <view v-if="visible" class="settings-cover" @click.self="$emit('close')">
    <view class="panel">
      <view class="settings-head">
        <text class="panel-title">播放设置</text>
        <text class="close" @click="$emit('close')">返回</text>
      </view>
      <view v-for="(row, i) in rows" :key="row.id" class="row"
        :class="{ active: activeIndex === i }" @click="$emit('action', i, 0)">
        <text class="label">{{ row.label }}</text>
        <view class="choice">
          <text v-if="row.adjust" class="arrow" @click.stop="$emit('action', i, -1)">‹</text>
          <text class="value">{{ row.value }}</text>
          <text v-if="row.adjust" class="arrow" @click.stop="$emit('action', i, 1)">›</text>
        </view>
      </view>
      <text class="help">上下选择 · 左右调整 · 确定执行</text>
    </view>
  </view>
</template>

<script>
export default {
  props: {
    visible: { type: Boolean, default: false },
    activeIndex: { type: Number, default: 0 },
    rows: { type: Array, default: () => [] },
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
  min-width: 450px;
  max-width: 82vw;
  box-sizing: border-box;
  padding: 2.5vh;
  border-radius: 1.8vh;
  background: #191f26;
  color: #f4f6f4;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
}
.settings-head, .row, .choice { display: flex; justify-content: space-between; align-items: center; }
.settings-head { margin-bottom: 2vh; }
.panel-title { font-weight: 700; font-size: 3.1vh; }
.close, .row, .arrow { cursor: pointer; }
.close, .help { color: #b1bcc4; font-size: 1.8vh; }
.row {
  box-sizing: border-box;
  min-height: 7.1vh;
  margin-bottom: 0.7vh;
  padding: 0 1.45vh;
  border: 2px solid transparent;
  border-radius: 0.8vh;
  background: #12171d;
}
.row.active { border-color: #f2b73e; background: #3a3020; color: #ffcf6f; }
.label { flex: none; padding-right: 2vh; font-size: 2.2vh; }
.choice { justify-content: flex-end; min-width: 0; }
.value { font-size: 2.25vh; font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.arrow { flex: none; padding: 0 1.2vh; font-size: 3.9vh; line-height: 1.4; color: #c9d4d9; }
.row.active .arrow { color: #ffcf6f; }
.arrow:first-child { padding-left: 0; }
.arrow:last-child { padding-right: 0; }
.help { display: block; text-align: center; padding-top: 1.1vh; }
</style>
