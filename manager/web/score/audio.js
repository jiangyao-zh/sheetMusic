const violin = {
    G3: 55, A3: 57, C4: 60, E4: 64, G4: 67, A4: 69, C5: 72,
    E5: 76, G5: 79, A5: 81, C6: 84, E6: 88, G6: 91, A6: 93,
};

function sampleFor(midi) {
    return Object.keys(violin).reduce((best, name) =>
        Math.abs(violin[name] - midi) < Math.abs(violin[best] - midi) ? name : best);
}

async function loadSample(context, name) {
    const response = await fetch(`assets/violin-${name}.wav`);
    if (!response.ok) throw new Error(`无法载入 ${name} 小提琴采样`);
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    // Crossfade the loop seam for long ties at slow practice speeds.
    const samples = buffer.getChannelData(0);
    const fade = Math.round(buffer.sampleRate * 0.08);
    const loopStart = Math.round(buffer.sampleRate * 0.8);
    for (let i = 0; i < fade; i++) {
        const mix = i / fade;
        const end = samples.length - fade + i;
        samples[end] = samples[end] * (1 - mix) + samples[loopStart - fade + i] * mix;
    }
    return buffer;
}

export class ViolinPlayer {
    constructor(update, error) {
        this.update = update;
        this.error = error;
        this.samples = new Map();
        this.voices = new Set();
        this.position = 0;
        this.playing = false;
        this.pending = false;
        this.operation = 0;
    }

    get time() {
        if (!this.playing) return this.position;
        return Math.min(this.track.duration, this.position + Math.max(0, this.context.currentTime - this.origin));
    }

    async play(track, from) {
        this.clear();
        const ticket = this.operation;
        this.track = track;
        this.position = from >= track.duration ? 0 : from;
        this.pending = true;
        this.update(this.position);
        try {
            this.context ??= new AudioContext();
            await this.context.resume();
            if (ticket !== this.operation) return;
            const needed = new Set();
            for (const sound of track.sounds) {
                needed.add(sampleFor(sound.midi));
                if (sound.trill) needed.add(sampleFor(sound.upper));
            }
            await Promise.all([...needed].map(async name => {
                if (!this.samples.has(name)) this.samples.set(name, loadSample(this.context, name));
                this.samples.set(name, await this.samples.get(name));
            }));
            if (ticket !== this.operation) return;
            this.pending = false;
            this.playing = true;
            this.origin = this.context.currentTime + 0.035;
            this.next = 0;
            this.schedule();
            this.timer = setInterval(() => this.schedule(), 120);
            this.tick();
        } catch (error) {
            if (ticket !== this.operation) return;
            this.samples.clear();
            this.pause();
            this.error(error);
        }
    }

    clear() {
        this.operation++;
        this.playing = false;
        this.pending = false;
        clearInterval(this.timer);
        cancelAnimationFrame(this.frame);
        for (const source of this.voices) source.stop();
        this.voices.clear();
    }

    pause(position = this.time) {
        this.clear();
        this.position = position;
        this.update(position);
    }

    tick() {
        if (this.time >= this.track.duration) {
            this.pause(this.track.duration);
            return;
        }
        this.update(this.time);
        this.frame = requestAnimationFrame(() => this.tick());
    }

    schedule() {
        const now = this.time;
        const sounds = this.track.sounds;
        while (this.next < sounds.length && sounds[this.next].start < now + 1.5) {
            const sound = sounds[this.next++];
            if (sound.end <= now) continue;
            const duration = sound.end - sound.start;
            const count = sound.trill ? Math.max(2, Math.round(duration * 10)) : sound.strokes;
            const step = duration / count;
            for (let k = 0; k < count; k++) {
                const midi = sound.trill && k % 2 ? sound.upper : sound.midi;
                const start = sound.start + step * k;
                const end = start + step * (sound.detached ? 0.60 : 1);
                if (end > now) this.attack(midi, Math.max(now, start), end, sound.volume, Math.max(0, now - start));
            }
        }
    }

    attack(midi, start, end, volume, elapsed) {
        const name = sampleFor(midi);
        const source = this.context.createBufferSource();
        source.buffer = this.samples.get(name);
        const rate = 2 ** ((midi - violin[name]) / 12);
        source.playbackRate.value = rate;
        source.loop = true;
        source.loopStart = 0.8;
        source.loopEnd = source.buffer.duration;
        const at = this.origin + start - this.position;
        const duration = end - start;
        const gain = this.context.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(volume, at + Math.min(duration * 0.2, 0.012));
        gain.gain.setValueAtTime(volume, at + duration - Math.min(duration * 0.3, 0.035));
        gain.gain.linearRampToValueAtTime(0, at + duration);
        source.connect(gain).connect(this.context.destination);
        this.voices.add(source);
        source.onended = () => {
            this.voices.delete(source);
            source.disconnect();
            gain.disconnect();
        };
        source.start(at, Math.min(elapsed * rate, 1.5));
        source.stop(at + duration);
    }
}
