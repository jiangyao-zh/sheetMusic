<script>
import { blockAndroidTvDescendantFocus, disableAndroidTvFocusHighlight } from '@/src/utils/tvFocus';

export default {
  onLaunch() {
    // #ifdef APP-PLUS
    if (typeof plus !== "undefined" && plus.screen && plus.screen.lockOrientation) {
      try {
        plus.screen.lockOrientation("landscape-primary");
      } catch (e) {
        // ignore orientation lock failures on unsupported devices
      }
    }
    disableAndroidTvFocusHighlight();
    blockAndroidTvDescendantFocus();
    // #endif
  },
  onShow() {
    // #ifdef APP-PLUS
    if (typeof plus !== "undefined" && plus.screen && plus.screen.lockOrientation) {
      try {
        plus.screen.lockOrientation("landscape-primary");
      } catch (e) {
        // ignore orientation lock failures on unsupported devices
      }
    }
    disableAndroidTvFocusHighlight();
    blockAndroidTvDescendantFocus();
    uni.$emit('tv:foreground');
    // #endif
  },
  onHide() {}
};
</script>

<style>
page {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: #12151a;
  color: #e8ebe8;
  font-family: "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
}

scroll-view,
view,
.uni-scroll-view,
.uni-scroll-view-content {
  outline: none !important;
  -webkit-tap-highlight-color: transparent;
}
scroll-view:focus,
view:focus,
.uni-scroll-view:focus,
.uni-scroll-view-content:focus {
  outline: none !important;
  border-color: transparent !important;
  box-shadow: none !important;
}
</style>
