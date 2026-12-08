// Small synthesized sounds, so there are no audio files to load.
window.Sound = (() => {
  let ctx = null;
  let volume = Number(localStorage.getItem('as-volume') ?? 60);
  let muted = localStorage.getItem('as-muted') === '1';

  // [frequency, start, length] in Hz and seconds
  const TUNES = {
    join: [[520, 0, 0.09], [700, 0.08, 0.1]],
    leave: [[420, 0, 0.1], [300, 0.09, 0.12]],
    correct: [[660, 0, 0.1], [880, 0.09, 0.1], [1180, 0.18, 0.16]],
    turn: [[440, 0, 0.1], [660, 0.1, 0.16]],
    tick: [[1000, 0, 0.04]],
    good: [[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.2]],
    bad: [[392, 0, 0.16], [311, 0.15, 0.26]],
    win: [[523, 0, 0.14], [659, 0.13, 0.14], [784, 0.26, 0.14], [1047, 0.39, 0.4]],
  };

  function play(name) {
    if (muted || !volume) return;
    try {
      ctx = ctx || new AudioContext();
      if (ctx.state === 'suspended') ctx.resume();
      TUNES[name].forEach(([freq, start, length]) => {
        const at = ctx.currentTime + start;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.25 * (volume / 100), at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
        osc.connect(gain).connect(ctx.destination);
        osc.start(at);
        osc.stop(at + length);
      });
    } catch { /* no audio on this device */ }
  }

  return {
    play,
    get muted() { return muted; },
    set muted(v) { muted = v; localStorage.setItem('as-muted', v ? '1' : '0'); },
    get volume() { return volume; },
    set volume(v) { volume = v; localStorage.setItem('as-volume', v); },
  };
})();
