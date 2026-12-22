import { loadScore } from '@/src/utils/scoreCache';
import { recordingCalibration } from '@/src/data/scoreRecordings';
import {
  eventAt, interpolate, practicePulse, practiceTempoMap, recordingMap,
  restGroupWindow, restProgress, screenAt, tempoMap,
} from '@/src/utils/scoreTiming';

export function now() {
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
      countInBeat: 0,
      preparing: false,
      trackSeconds: 0,
      followVisual: null,
      waitProgress: '',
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
    following() { return this.countInBeat > 0 || this.followStatus === 'playing' || this.followStatus === 'starting'; },
    playLabel() {
      if (!this.entry) return '正在排版';
      if (this.countInBeat) return '取消预备';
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
      if (this.waitProgress) return this.waitProgress;
      const { bar, rest, pass } = this.entry;
      const repeat = pass > 1 ? ` · 第 ${pass} 遍` : '';
      return `第 ${bar} / ${this.barCount} 小节${repeat}${rest ? ' · 休止' : ''}`;
    },
  },
  methods: {
    async prepareScore() {
      this.cancelCountIn();
      const request = this.scoreRequest = (this.scoreRequest || 0) + 1;
      this.digital = false;
      this.digitalScore = null;
      this.resetVisual();
      this.scoreError = '';
      this.events = [];
      this.position = 0;
      this.followStatus = 'idle';
      this.selecting = false;
      this.followMode = this.currentAccompaniment ? 'audio' : 'click';
      this.trackSeconds = 0;
      this.trackDuration = 0;
      const work = this.currentWork;
      if (!work) return;
      this.scoreLoading = true;
      try {
        const score = await loadScore(work.id, work.pages);
        if (request !== this.scoreRequest) return;
        if (score) {
          this.digitalScore = Object.freeze({ ...score, initialPage: this.pageIndex - work.first });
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
        this.updateTempoMaps();
      }
      try { uni.setStorageSync('tv_prefer_digital', value ? '1' : '0'); } catch (e) { /* 仅本次生效 */ }
    },
    onScoreReady({ id, version, events, bars }) {
      if (!this.digitalScore || id !== this.digitalScore.id || version !== this.digitalScore.version) return;
      if (!events || !events.length) return this.onScoreFailure({ id, version, message: '没有可跟随的音符' });
      this.events = Object.freeze(events);
      this.barCount = bars;
      this.updateTempoMaps();
      this.resetPosition();
    },
    onScoreFailure({ id, version, message }) {
      if (!this.digitalScore || id !== this.digitalScore.id || version !== this.digitalScore.version) return;
      if (this.digital) {
        this.stopFollow();
        uni.showToast({ title: '电子谱加载失败，已显示原版', icon: 'none' });
      }
      this.scoreError = message || '电子谱加载失败';
      this.digital = false;
      this.digitalScore = null;
      this.events = [];
    },
    resetPosition() {
      if (!this.events.length) return;
      this.cancelCountIn();
      const page = this.pageIndex - this.currentWork.first;
      const index = this.events.findIndex(event => event.page === page);
      this.position = Math.max(0, index);
      this.beatPosition = this.entry.start;
      this.followStatus = 'idle';
      this.preparing = false;
      this.resetVisual();
    },
    setFollowMode(mode) {
      if (!this.digital || this.followMode === mode || (mode === 'audio' && !this.currentAccompaniment)) return;
      this.pauseFollow();
      this.stopAccompaniment();
      this.followMode = mode;
      if (this.entry) this.updateTempoMaps();
      this.resetVisual();
      this.preparing = false;
      this.audioResume = false;
    },
    toggleFollow() {
      if (this.following) return this.pauseFollow();
      if (!this.entry) return;
      this.selecting = false;
      if (this.followStatus === 'ended') this.selectEvent(0);
      if (this.followStatus === 'paused' || (this.followStatus === 'idle' && this.beatPosition === 0)) {
        this.startCountIn();
        return;
      }
      this.startFollowClock();
    },
    startFollowClock() {
      if (this.usingTrack) this.startTrack();
      else this.startClicks();
    },
    startCountIn() {
      if (!this.audioMode) this.initAudio();
      const map = this.usingTrack && this.calibration;
      // The calibrated recordings include their own clicks before the first note.
      // Cue the recording while our three beats play so the two cues never stack.
      if (map && this.audioCtx && !this.audioResume && this.beatPosition === 0 && map[0][1] > 0) {
        try { this.audioCtx.seek(map[0][1]); } catch (e) { /* retry once the audio starts */ }
      }
      let interval = 60000 / this.bpm;
      if (map) {
        const beat = 4 / this.beatDenominator;
        const startBeat = Math.min(this.beatPosition, map[map.length - 1][0] - beat);
        interval = (interpolate(map, startBeat + beat) - interpolate(map, startBeat)) * 1000;
      }
      const start = now();
      let remaining = 3;
      const advance = () => {
        this.countInBeat = remaining;
        if (remaining === 0) {
          this.countInTimer = null;
          this.startFollowClock();
          return;
        }
        this.playCountInTone();
        remaining--;
        const next = start + (3 - remaining) * interval;
        this.countInTimer = setTimeout(advance, Math.max(0, next - now()));
      };
      advance();
    },
    cancelCountIn() {
      if (this.countInTimer != null) clearTimeout(this.countInTimer);
      this.countInTimer = null;
      this.countInBeat = 0;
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
      this.resetVisual();
    },
    pauseFollow() {
      if (this.countInBeat) return this.cancelCountIn();
      if (!this.following) return;
      this.followStatus = 'paused';
      const sample = this.followVisual;
      if (sample?.map) {
        const time = this.usingTrack ? Number(this.audioCtx?.currentTime) : (now() - this.anchorTime) / 1000;
        const elapsed = Number.isFinite(time) && !this.seekingTrack ? time : sample.time;
        this.beatPosition = interpolate(sample.map, elapsed, true);
        this.showEvent(eventAt(this.events, this.beatPosition));
        this.publishVisual(sample.map, elapsed, false, sample.waiting, true);
      }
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
      this.resetVisual();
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
      if (!this.usingTrack) index = restGroupWindow(this.events, index)?.first ?? index;
      this.showEvent(index);
      this.beatPosition = this.entry.start;
      this.followStatus = 'idle';
      this.currentBeat = 0;
      this.resetVisual();
      if (play) this.toggleFollow();
    },
    selectNote(index) {
      if (this.digital && !this.panelVisible) this.selectEvent(index, !this.selecting);
    },
    shiftSelection(key) {
      if (!this.entry) return;
      if (key === 'left' || key === 'right') {
        const group = !this.usingTrack && restGroupWindow(this.events, this.position);
        const start = group ? group.first : this.position;
        const end = group ? group.last : this.position;
        this.selectEvent(key === 'left' ? start - 1 : end + 1);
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
    resetVisual() {
      this.visualEpoch = (this.visualEpoch || 0) + 1;
      this.followVisual = { active: false, index: this.position, epoch: this.visualEpoch };
      this.waitProgress = '';
    },
    publishVisual(map, time, active, waiting = false, force = false) {
      const stamp = now();
      const last = this.followVisual;
      if (!force && last?.active === active && last.index === this.position && stamp - this.visualSentAt < 55) return;
      if (active && last?.active && (time < last.time - 0.1 || time - last.time > 0.5)) {
        this.visualEpoch = (this.visualEpoch || 0) + 1;
      }
      this.visualSentAt = stamp;
      this.followVisual = { map, time, active, waiting, track: this.usingTrack, index: this.position, epoch: this.visualEpoch || 0 };
      if (waiting) {
        this.waitProgress = '伴奏预备 · ' + Math.ceil(map[0][1] - time) + ' 秒';
      } else if (this.usingTrack && this.entry?.rest) {
        const group = restGroupWindow(this.events, this.position);
        const remaining = Math.max(0, interpolate(map, group?.end ?? this.entry.end) - time);
        const label = group ? '休止 ' + this.entry.restGroup[1] + ' 小节' : '休止';
        this.waitProgress = label + ' · 伴奏剩余 ' + remaining.toFixed(1) + ' 秒';
      } else if (this.entry?.restGroup) {
        this.waitProgress = '休止 · 第 ' + this.currentBeat + '/' + this.beatsPerBar + ' 拍';
      } else {
        const rest = this.entry && restProgress(this.entry, this.beatPosition, this.beatDenominator);
        this.waitProgress = rest ? '休止 · 第 ' + rest.beat + '/' + rest.beats + ' 拍' : '';
      }
    },
    startClicks() {
      if (!this.audioMode) this.initAudio();
      this.enabled = true;
      this.followStatus = 'playing';
      const { segment, beat } = practicePulse(this.practicePoints, this.beatPosition, this.bpm);
      // Starting on a subdivision should not sound an extra downbeat there.
      this.lastPulseSegment = segment;
      this.lastPulse = Math.ceil(beat - 1e-7) - 1;
      this.currentBeat = Math.floor(beat + 1e-7) % this.beatsPerBar + 1;
      this.anchorTime = now() - interpolate(this.practicePoints, this.beatPosition) * 1000;
      this.tickClicks();
      if (this.following) this.followTimer = setInterval(this.tickClicks, 18);
    },
    tickClicks() {
      if (!this.digital || !this.enabled || !this.following) return;
      const elapsed = (now() - this.anchorTime) / 1000;
      const end = this.practicePoints[this.practicePoints.length - 1][1];
      if (elapsed >= end) return this.finishFollow();
      this.beatPosition = interpolate(this.practicePoints, elapsed, true);
      const index = eventAt(this.events, this.beatPosition);
      if (index !== this.position) this.showEvent(index);
      const pulse = practicePulse(this.practicePoints, this.beatPosition, this.bpm);
      const beat = Math.floor(pulse.beat + 1e-7);
      const newBeat = beat !== this.lastPulse || this.lastPulseSegment !== pulse.segment;
      if (newBeat) {
        this.lastPulse = beat;
        this.lastPulseSegment = pulse.segment;
        this.currentBeat = beat % this.beatsPerBar + 1;
        this.playClick();
      }
      this.publishVisual(this.practicePoints, elapsed, true, false, newBeat);
    },
    updateTempoMaps() {
      const pages = this.currentWork.pages;
      this.tempoPoints = tempoMap(this.events, pages);
      this.practicePoints = practiceTempoMap(this.events, pages);
    },
    retimeFollow() {
      if (!this.digital || !this.entry || this.usingTrack) return;
      this.updateTempoMaps();
      if (this.countInBeat) return;
      if (this.following) {
        this.anchorTime = now() - interpolate(this.practicePoints, this.beatPosition) * 1000;
        this.resetVisual();
        this.tickClicks();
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
      const calibration = this.calibration;
      const cached = this.trackMap;
      if (!cached || cached.duration !== duration || cached.tempo !== this.tempoPoints || cached.calibration !== calibration) {
        this.trackMap = { duration, tempo: this.tempoPoints, calibration, map: recordingMap(this.tempoPoints, calibration, duration) };
      }
      const map = this.trackMap.map;
      if (!map) return;
      if (this.seekingTrack) {
        if (Math.abs(this.audioCtx.currentTime - this.seekTarget) > 0.25 && now() - this.seekStarted < 1500) return;
        this.seekingTrack = false;
      }
      if (this.pendingTrackBeat !== null) {
        const beat = this.pendingTrackBeat;
        this.pendingTrackBeat = null;
        const to = interpolate(map, beat);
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
      this.publishVisual(map, seconds, true, this.preparing);
    },
  },
};
