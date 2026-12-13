<!--
 * @Author: jiangyao
 * @Date: 2026-03-14 10:07:23
 * @LastEditors: jiangyao
 * @LastEditTime: 2026-04-02 22:06:04
 * @FilePath: /sheetMusic/tv/components/MetronomePanel.vue
 * @Description: Stage Night 节拍器设置面板
 *
 * Copyright (c) 2026 by JY, All Rights Reserved.
-->
<template>
  <view v-if="visible" class="panel">
    <text class="panel-eyebrow">METRONOME</text>
    <text class="panel-title">设置</text>
    <view class="row" :class="{ active: activeIndex === 0 }">
      <text class="label">BPM</text>
      <text class="value">{{ bpm }}</text>
    </view>
    <view class="row" :class="{ active: activeIndex === 1 }">
      <text class="label">拍号分子</text>
      <text class="value">{{ beatsPerBar }}</text>
    </view>
    <view class="row" :class="{ active: activeIndex === 2 }">
      <text class="label">拍号分母</text>
      <text class="value">{{ beatDenominator }}</text>
    </view>
    <view class="row" :class="{ active: activeIndex === 3 }">
      <text class="label">节拍器</text>
      <text class="value action">{{ enabled ? "停止" : "启动" }}</text>
    </view>
    <view class="row" :class="{ active: activeIndex === 4 }">
      <text class="label">伴奏</text>
      <text class="value">{{ accompanimentLabel }}</text>
    </view>
  </view>
</template>

<script>
export default {
  emits: ["toggle", "bpmDown", "bpmUp", "beatDown", "beatUp", "beatDenDown", "beatDenUp", "accPrev", "accNext", "accToggle", "close"],
  props: {
    visible: { type: Boolean, default: false },
    activeIndex: { type: Number, default: 0 },
    bpm: { type: Number, default: 80 },
    beatsPerBar: { type: Number, default: 4 },
    beatDenominator: { type: Number, default: 4 },
    enabled: { type: Boolean, default: false },
    accompanimentLabel: { type: String, default: "无" }
  }
};
</script>

<style scoped>
.panel {
  --sn-bg: #1a1f27;
  --sn-teal: #2f6f6a;
  --sn-gold: #c9a227;
  --sn-ink: #e8ebe8;
  --sn-muted: #8b949e;
  position: fixed;
  left: 50%;
  top: 50%;
  width: 560px;
  max-width: calc(100vw - 112px);
  max-height: calc(100vh - 96px);
  overflow: auto;
  border-radius: 10px;
  background: rgba(26, 31, 39, 0.96);
  border: 1px solid rgba(47, 111, 106, 0.45);
  padding: 28px 28px 22px;
  z-index: 999;
  transform: translate(-50%, -50%);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.45);
}

.panel-eyebrow {
  display: block;
  font-size: 11px;
  letter-spacing: 2.5px;
  color: var(--sn-muted);
  font-weight: 600;
  margin-bottom: 4px;
}

.panel-title {
  display: block;
  font-size: 32px;
  font-weight: 700;
  margin-bottom: 18px;
  color: var(--sn-ink);
}

.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  border-radius: 6px;
  padding: 16px 18px;
  background: rgba(18, 21, 26, 0.55);
  border: 1px solid transparent;
}

.row.active {
  border-color: var(--sn-gold);
  background: rgba(201, 162, 39, 0.12);
}

.label {
  font-size: 22px;
  color: var(--sn-muted);
}

.value {
  font-size: 24px;
  font-weight: 700;
  color: var(--sn-ink);
  font-variant-numeric: tabular-nums;
}

.value.action {
  color: var(--sn-teal);
}

.row.active .value.action {
  color: var(--sn-gold);
}
</style>
