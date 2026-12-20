export default {
  methods: {
    listen(active, old, owner) {
      // #ifdef APP-PLUS
      // Android WebView 会把方向键用于原生焦点导航，必须在视图层阻止默认行为。
      this.detach();
      if (!active) return;
      this.remoteRecover = () => {
        if (document.visibilityState !== 'hidden') owner.callMethod('recoverRemoteKeys', 'webview-focus');
      };
      window.addEventListener('focus', this.remoteRecover);
      document.addEventListener('visibilitychange', this.remoteRecover);
      this.remoteCapture = event => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'NumpadEnter'].includes(event.key)
            && ![13, 19, 20, 21, 22, 23, 37, 38, 39, 40, 66, 96, 160].includes(event.keyCode)) return;
        event.preventDefault();
        event.stopPropagation();
        owner.callMethod('onKeyDown', { key: event.key, code: event.code, keyCode: event.keyCode, repeat: event.repeat });
      };
      window.addEventListener('keydown', this.remoteCapture, true);
      // #endif
    },
    detach() {
      if (this.remoteCapture) window.removeEventListener('keydown', this.remoteCapture, true);
      if (this.remoteRecover) {
        window.removeEventListener('focus', this.remoteRecover);
        document.removeEventListener('visibilitychange', this.remoteRecover);
      }
    },
  },
  beforeDestroy() {
    this.detach();
  },
};
