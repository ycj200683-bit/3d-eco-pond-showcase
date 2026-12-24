/**
 * 纯 Web Audio API 程序化自然声景与交互音效引擎（零外部音频文件）
 * - 三叠瀑布柔和立体流水声（双段带通滤波粉红噪声 + 缓慢起伏 LFO）
 * - 微风竹叶沙沙声
 * - 江南细雨天气雨声（随天气状态实时淡入淡出）
 * - 静谧夜景柔和蟋蟀虫鸣
 * - 交互瞬态音效：点击水面投喂「咚」水滴声、锦鲤吃食水花声、选中热点/锦鲤古风清音
 */

export class NatureAudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = false;
    this.mood = "afternoon";
    this.weather = "clear";
    this.exhibition = "pond";
    this.pumpFlow = 1.0;

    this.masterGain = null;
    this.waterfallGain = null;
    this.windGain = null;
    this.rainGain = null;
    this.cricketTimer = null;
  }

  _ensureContext() {
    if (this.ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // 主音量总线
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;
    this.masterGain.connect(ctx.destination);

    // 生成 4 秒无缝循环粉红噪声缓冲区
    const len = ctx.sampleRate * 4;
    const pinkBuf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = pinkBuf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    }

    // 1. 三叠瀑布流水声（低中频涌流 + 中高频水花）
    const wfSrc = ctx.createBufferSource();
    wfSrc.buffer = pinkBuf;
    wfSrc.loop = true;

    const wfLP = ctx.createBiquadFilter();
    wfLP.type = "lowpass";
    wfLP.frequency.value = 1150;
    wfLP.Q.value = 0.7;

    const wfBP = ctx.createBiquadFilter();
    wfBP.type = "bandpass";
    wfBP.frequency.value = 520;
    wfBP.Q.value = 0.6;

    this.waterfallGain = ctx.createGain();
    this.waterfallGain.gain.value = 0.34;

    // 缓慢水流脉冲调制，使瀑布声更自然不呆板
    const wfLfo = ctx.createOscillator();
    wfLfo.frequency.value = 0.18;
    const wfLfoGain = ctx.createGain();
    wfLfoGain.gain.value = 120;
    wfLfo.connect(wfLfoGain);
    wfLfoGain.connect(wfBP.frequency);
    wfLfo.start();

    wfSrc.connect(wfLP);
    wfLP.connect(wfBP);
    wfBP.connect(this.waterfallGain);
    this.waterfallGain.connect(this.masterGain);
    wfSrc.start();

    // 2. 微风拂过竹叶荷塘的柔和气声
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuf;
    windSrc.loop = true;

    const windBP = ctx.createBiquadFilter();
    windBP.type = "bandpass";
    windBP.frequency.value = 1480;
    windBP.Q.value = 2.4;

    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.06;

    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.11;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 0.035;
    windLfo.connect(windLfoGain);
    windLfoGain.connect(this.windGain.gain);
    windLfo.start();

    windSrc.connect(windBP);
    windBP.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    // 3. 江南细雨沙沙雨声（默认静音，切至 rain 天气自动淡入）
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = pinkBuf;
    rainSrc.loop = true;

    const rainHP = ctx.createBiquadFilter();
    rainHP.type = "highpass";
    rainHP.frequency.value = 1800;

    const rainLP = ctx.createBiquadFilter();
    rainLP.type = "lowpass";
    rainLP.frequency.value = 5400;

    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0.0001;

    rainSrc.connect(rainHP);
    rainHP.connect(rainLP);
    rainLP.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    rainSrc.start();

    this._scheduleCricketLoop();
    return true;
  }

  _scheduleCricketLoop() {
    if (this.cricketTimer) clearInterval(this.cricketTimer);
    this.cricketTimer = setInterval(() => {
      if (!this.enabled || !this.ctx || this.exhibition !== "pond") return;
      if (this.mood !== "night" && this.mood !== "dusk") return;
      if (this.mood === "dusk" && Math.random() > 0.35) return;
      this._playCricketChirp(this.mood === "night" ? 0.028 : 0.014);
    }, 2200);
  }

  _playCricketChirp(vol) {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const baseFreq = 4050 + Math.random() * 450;
    for (let k = 0; k < 3; k++) {
      const t0 = now + k * 0.085;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(baseFreq, t0);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.04, t0 + 0.05);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.068);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t0);
      osc.stop(t0 + 0.075);
    }
  }

  setEnabled(on) {
    this.enabled = on;
    if (on) {
      if (!this._ensureContext()) return false;
      if (this.ctx.state === "suspended") {
        this.ctx.resume();
      }
      this._syncMix();
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.72, this.ctx.currentTime, 0.25);
    } else if (this.ctx && this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.18);
    }
    return this.enabled;
  }

  updateContext({ mood, weather, exhibition, pumpFlow }) {
    if (mood) this.mood = mood;
    if (weather) this.weather = weather;
    if (exhibition) this.exhibition = exhibition;
    if (typeof pumpFlow === "number") this.pumpFlow = pumpFlow;
    this._syncMix();
  }

  _syncMix() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const isPond = this.exhibition === "pond";
    const wfTarget = isPond ? (0.015 + 0.35 * Math.min(1.5, this.pumpFlow)) : 0.02;
    const windTarget = isPond ? (this.weather === "mist" ? 0.09 : 0.065) : 0.02;
    const rainTarget = this.weather === "rain" ? (isPond ? 0.26 : 0.10) : 0.0001;

    this.waterfallGain.gain.setTargetAtTime(wfTarget, now, 0.35);
    this.windGain.gain.setTargetAtTime(windTarget, now, 0.35);
    this.rainGain.gain.setTargetAtTime(rainTarget, now, 0.40);
  }

  /** 点击机械设备 / 门扇 / 开关时的干脆触感反馈音 */
  playSwitchClick(on = true) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(on ? 420 : 320, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 640 : 210, now + 0.055);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.11, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.07);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  /** 点击水面/撒鱼食的清脆液滴「咚」声 */
  playPlop() {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    const f0 = 360 + Math.random() * 110;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 2.15, now + 0.085);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.16, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** 锦鲤游来吞食鱼食时的轻柔水花声 */
  playKoiSplash() {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(240 + Math.random() * 90, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.06);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.10);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** 点击热点或锦鲤图鉴时的东方五声清韵提示音 */
  playChime(step = 0) {
    if (!this.enabled || !this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const pentatonic = [523.25, 587.33, 659.25, 783.99, 880.0];
    const freq = pentatonic[Math.abs(step) % pentatonic.length];
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.45);
  }
}
