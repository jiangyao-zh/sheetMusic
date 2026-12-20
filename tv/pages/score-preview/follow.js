import { loadScore } from '@/src/utils/scoreCache';
import { recordingCalibration } from '@/src/data/scoreRecordings';
import { eventAt, interpolate, recordingMap, screenAt, tempoMap } from '@/src/utils/scoreTiming';

function now() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}

function clock(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
}

export default {
  data() {
    return {
      digital: false,
      preferDigital: false,
      digitalScore: null,
      scoreLoading: false,
      scoreError: '',
      events: [],
      barCount: 0,
      position: 0,
      selecting: false,
      followMode: 'click',
      followStatus: 'idle',
      preparing: false,
      trackSeconds: 0,
      trackDuration: 0,
    };
  },
  computed: {
    currentWork() {
      const page = this.images[this.pageIndex];
      if (!page) return null;
      const first = this.pageIndex - Number(page.workPageIndex || 0);
      return {
        id: page.workId || page.id,
        first,
        pages: this.images.slice(first, first + Number(page.workPageCount || 1)),
      };
    },
    entry() { return this.events[this.position] || null; },
    usingTrack() { return this.followMode === 'audio'; },
    following() { return this.followStatus === 'playing' || this.followStatus === 'starting'; },
    playLabel() {
      if (!this.entry) return '正在排版';
      if (this.following) return '暂停';
      if (this.followStatus === 'paused') return '继续';
      if (this.followStatus === 'ended') return '重播';
      return '播放';
    },
    followSource() {
      return this.usingTrack ? this.accompanimentLabel : '节拍器';
    },
    calibration() {
      return this.digitalScore && recordingCalibration(this.digitalScore.version, this.currentAccompaniment);
    },
    estimatedTrack() { return this.usingTrack && this.currentAccompaniment && !this.calibration; },
    trackTimeLabel() {
      if (!this.trackDuration || this.audioStatus === 'idle') return '';
      return ` · ${clock(this.trackSeconds)} / ${clock(this.trackDuration)}`;
    },
    screenLabel() {
      if (!this.entry || !this.digitalScore) return '';
      const lines = this.digitalScore.pages[this.entry.page].cuts.length - 1;
      const screen = screenAt(this.entry.line, lines);
      return lines <= 5 ? '' : ` · ${screen + 1}/${Math.ceil(lines / 5)} 屏`;
    },
    positionLabel() {
      if (!this.entry) return '正在排版…';
      if (this.preparing) return '伴奏预备';
      const { bar, rest, pass } = this.entry;
      const repeat = pass > 1 ? ` · 第 ${pass} 遍` : '';
      return `第 ${bar} / ${this.barCount} 小节${repeat}${rest ? ' · 休止' : ''}`;
    },
  },
  methods: {
    async prepareScore() {
      const request = this.scoreRequest = (this.scoreRequest || 0) + 1;
      this.digital = false;
      this.digitalScore = null;
      this.scoreError = '';
      this.events = [];
      this.position = 0;
      this.followStatus = 'idle';
      this.selecting = false;
      this.followMode = 'click';
      this.trackSeconds = 0;
      this.trackDuration = 0;
      const work = this.currentWork;
      if (!work) return;
      this.scoreLoading = true;
      try {
        const score = await loadScore(work.id, work.pages);
        if (request !== this.scoreRequest) return;
        if (score) {
          this.digitalScore = Object.freeze(score);
          if (this.preferDigital) this.setDigital(true);
        }
      } catch (error) {
        if (request === this.scoreRequest) this.scoreError = error.message || '电子谱加载失败';
      } finally {
        if (request === this.scoreRequest) this.scoreLoading = false;
      }
    },
    setDigital(value) {
      if (value === this.digital) return;
      if (value && !this.digitalScore) {
        if (this.scoreError) this.prepareScore();
        return;
      }
      this.stopFollow();
      this.stopMetronome();
      this.stopAccompaniment();
      this.preferDigital = value;
      this.digital = value;
      if (value && this.entry) {
        // A quick check of the photo should not move the selected starting note.
        if (this.entry.page !== this.pageIndex - this.currentWork.first) this.resetPosition();
        else this.beatPosition = this.entry.start;
        this.tempoPoints = tempoMap(this.events, this.currentWork.pages);
      }
      try { uni.setStorageSync('tv_prefer_digital', value ? '1' : '0'); } catch (e) { /* 仅本次生效 */ }
    },
    onScoreReady({ id, events, bars }) {
      if (!this.digital || !this.digitalScore || id !== this.digitalScore.id) return;
      if (!events || !events.length) return this.onScoreFailure({ id, message: '没有可跟随的音符' });
      this.events = Object.freeze(events);
      this.barCount = bars;
      this.tempoPoints = tempoMap(this.events, this.currentWork.pages);
      this.resetPosition();
    },
    onScoreFailure({ id, message }) {
      if (!this.digital || !this.digitalScore || this.digitalScore.id !== id) return;
      this.stopFollow();
      this.scoreError = message || '电子谱加载失败';
      this.digital = false;
      this.digitalScore = null;
      this.events = [];
      uni.showToast({ title: '电子谱加载失败，已显示原版', icon: 'none' });
    },
    resetPosition() {
      if (!this.events.length) return;
      const page = this.pageIndex - this.currentWork.first;
      const index = this.events.findIndex(event => event.page === page);
      this.position = Math.max(0, index);
      this.beatPosition = this.entry.start;
      this.followStatus = 'idle';
      this.preparing = false;
    },
    setFollowMode(mode) {
      if (!this.digital || this.followMode === mode || (mode === 'audio' && !this.currentAccompaniment)) return;
      this.pauseFollow();
      this.stopAccompaniment();
      this.followMode = mode;
      this.preparing = false;
      this.audioResume = false;
    },
    toggleFollow() {
      if (this.following) return this.pauseFollow();
      if (!this.entry) return;
      this.selecting = false;
      if (this.followStatus === 'ended') this.selectEvent(0);
      if (this.usingTrack) this.startTrack();
      else this.startClicks();
    },
    restartFollow() {
      this.stopFollow();
      this.selectEvent(0);
      this.toggleFollow();
    },
    stopFollow() {
      this.pauseFollow();
      this.audioResume = false;
      this.preparing = false;
      this.selecting = false;
      this.followStatus = 'idle';
      this.currentBeat = 0;
    },
    pauseFollow() {
      if (!this.following) return;
      this.followStatus = 'paused';
      this.clearFollowClock();
      if (this.usingTrack) {
        this.audioResume = this.audioStatus === 'playing';
        if (this.audioCtx) this.audioCtx.pause();
      } else {
        this.enabled = false;
      }
    },
    finishFollow() {
      this.clearFollowClock();
      this.followStatus = 'ended';
      this.audioResume = false;
      this.preparing = false;
      this.currentBeat = 0;
      this.enabled = false;
    },
    clearFollowClock() {
      if (this.followTimer) clearInterval(this.followTimer);
      this.followTimer = null;
      this.pendingTrackBeat = null;
      this.seekingTrack = false;
    },
    showEvent(index) {
      const event = this.events[index];
      if (!event) return;
      const page = this.currentWork.first + event.page;
      if (this.pageIndex !== page) {
        this.flushMetronomePersist();
        this.pageIndex = page;
        this.imageLoadError = false;
        this.loadCurrentBpm();
      }
      this.position = index;
    },
    selectEvent(index, play = false) {
      if (!this.events[index]) return;
      this.pauseFollow();
      this.audioResume = false;
      this.preparing = false;
      this.showEvent(index);
      this.beatPosition = this.entry.start;
      this.followStatus = 'idle';
      this.currentBeat = 0;
      if (play) this.toggleFollow();
    },
    selectNote(index) {
      if (this.digital && !this.panelVisible) this.selectEvent(index, !this.selecting);
    },
    shiftSelection(key) {
      if (!this.entry) return;
      if (key === 'left' || key === 'right') {
        this.selectEvent(this.position + (key === 'left' ? -1 : 1));
        return;
      }
      const step = key === 'up' ? -1 : 1;
      let i = this.position;
      const sameLine = (a, b) => a && b && a.line === b.line && a.page === b.page;
      while (sameLine(this.events[i], this.entry)) i += step;
      if (!this.events[i]) return;
      while (sameLine(this.events[i - 1], this.events[i])) i--;
      this.selectEvent(i);
    },
    turnScreen(delta) {
      if (!this.entry) return false;
      const { page, line } = this.entry;
      const count = this.digitalScore.pages[page].cuts.length - 1;
      const screen = screenAt(line, count) + delta;
      if (screen < 0 || screen >= Math.ceil(count / 5)) return false;
      const index = this.events.findIndex(event =>
        event.page === page && screenAt(event.line, count) === screen);
      if (index >= 0) this.selectEvent(index, this.following);
      return true;
    },
    startClicks() {
      if (!this.audioMode) this.initAudio();
      this.enabled = true;
      this.followStatus = 'playing';
      const beat = (this.beatPosition - this.pageStartBeat()) * this.beatDenominator / 4;
      // Starting on a subdivision should not sound an extra downbeat there.
      this.lastPulsePage = this.entry.page;
      this.lastPulse = Math.ceil(beat - 1e-7) - 1;
      this.currentBeat = Math.floor(beat + 1e-7) % this.beatsPerBar + 1;
      this.anchorTime = now() - interpolate(this.tempoPoints, this.beatPosition) * 1000;
      this.tickClicks();
      if (this.following) this.followTimer = setInterval(this.tickClicks, 18);
    },
    tickClicks() {
      if (!this.digital || !this.enabled || !this.following) return;
      const elapsed = (now() - this.anchorTime) / 1000;
      const end = this.tempoPoints[this.tempoPoints.length - 1][1];
      if (elapsed >= end) return this.finishFollow();
      this.beatPosition = interpolate(this.tempoPoints, elapsed, true);
      const index = eventAt(this.events, this.beatPosition);
      if (index !== this.position) this.showEvent(index);
      const beat = Math.floor((this.beatPosition - this.pageStartBeat()) * this.beatDenominator / 4 + 1e-7);
      if (beat !== this.lastPulse || this.lastPulsePage !== this.entry.page) {
        this.lastPulse = beat;
        this.lastPulsePage = this.entry.page;
        this.currentBeat = beat % this.beatsPerBar + 1;
        this.playClick();
      }
    },
    pageStartBeat() {
      for (let i = this.tempoPoints.length - 1; i >= 0; i--) {
        if (this.tempoPoints[i][0] <= this.entry.start) return this.tempoPoints[i][0];
      }
      return 0;
    },
    retimeFollow() {
      if (!this.digital || !this.entry || this.usingTrack) return;
      this.tempoPoints = tempoMap(this.events, this.currentWork.pages);
      if (this.following) {
        this.anchorTime = now() - interpolate(this.tempoPoints, this.beatPosition) * 1000;
      }
    },
    startTrack() {
      if (!this.audioCtx) {
        uni.showToast({ title: '伴奏不可用，请选择节拍器', icon: 'none' });
        return;
      }
      this.followStatus = 'starting';
      this.trackStarted = now();
      this.pendingTrackBeat = this.audioResume ? null : this.beatPosition;
      this.audioResume = false;
      this.followTimer = setInterval(this.tickTrack, 30);
      this.audioCtx.play();
    },
    tickTrack() {
      if (!this.audioCtx || !this.usingTrack || !this.following) return;
      if (this.followStatus === 'starting' && now() - this.trackStarted > 12000) {
        this.stopFollow();
        this.stopAccompaniment();
        uni.showToast({ title: '伴奏尚未就绪，请重试', icon: 'none' });
        return;
      }
      if (this.audioStatus !== 'playing') return;
      const duration = Number(this.audioCtx.duration);
      const map = recordingMap(this.tempoPoints, this.calibration, duration);
      if (!map) return;
      if (this.seekingTrack) {
        if (Math.abs(this.audioCtx.currentTime - this.seekTarget) > 0.25 && now() - this.seekStarted < 1500) return;
        this.seekingTrack = false;
      }
      if (this.pendingTrackBeat !== null) {
        const beat = this.pendingTrackBeat;
        this.pendingTrackBeat = null;
        const to = beat === 0 ? 0 : interpolate(map, beat);
        if (Math.abs(this.audioCtx.currentTime - to) > 0.09) {
          this.seekingTrack = true;
          this.seekTarget = to;
          this.seekStarted = now();
          this.audioCtx.seek(to);
          return;
        }
      }
      const seconds = Number(this.audioCtx.currentTime);
      if (!Number.isFinite(seconds)) return;
      this.followStatus = 'playing';
      this.trackSeconds = Math.floor(seconds);
      this.trackDuration = Number.isFinite(duration) ? Math.floor(duration) : 0;
      this.preparing = seconds < map[0][1];
      this.beatPosition = interpolate(map, seconds, true);
      const index = eventAt(this.events, this.beatPosition);
      if (index !== this.position) this.showEvent(index);
    },
  },
};
