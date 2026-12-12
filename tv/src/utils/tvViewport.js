/**
 * 电视可见区域。Android WebView 的 100vh 常常高于实际画面，
 * 大屏还有过扫描，四周要留出安全边。
 */
export function readTvViewport(fallback) {
  const fb = fallback || { width: 1920, height: 1080 };
  let width = fb.width || 1920;
  let height = fb.height || 1080;
  let fromWindow = null;

  if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerHeight > 0) {
    fromWindow = { width: window.innerWidth, height: window.innerHeight };
    width = fromWindow.width;
    height = fromWindow.height;
  }

  try {
    if (typeof uni !== 'undefined' && uni.getSystemInfoSync) {
      const info = uni.getSystemInfoSync();
      const w = Number(info && (info.windowWidth || info.screenWidth)) || 0;
      const h = Number(info && (info.windowHeight || info.screenHeight)) || 0;
      if (w > 0 && h > 0) {
        width = fromWindow ? Math.min(fromWindow.width, w) : w;
        height = fromWindow ? Math.min(fromWindow.height, h) : h;
      }
    }
  } catch (e) {
    // 读不到系统尺寸时沿用窗口或默认值
  }

  const safeX = Math.round(Math.max(56, Math.min(160, width * 0.055)));
  const safeY = Math.round(Math.max(40, Math.min(120, height * 0.05)));
  return { width, height, safeX, safeY };
}
