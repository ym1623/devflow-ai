import { api } from '../api.js';
import { toast } from '../ui.js';
import { esc, icon } from '../util.js';

const W = 1080;
const H = 1920;
const SRC_W = 720;
const SRC_H = 960;

let liveState = null;

function ensureState(ctx) {
  if (liveState) return liveState;
  const boot = ctx.state.boot;
  const edge = boot.voices.find((voice) => voice.engine === 'edge') || boot.voices[0];
  liveState = {
    avatarId: boot.avatars.find((avatar) => avatar.kind === 'builtin')?.id || boot.avatars[0]?.id || '',
    voiceId: edge?.id || '',
    template: 'impact',
    mode: 'canvas',
    text: '大家好，这里是口播工场。现在你看到的画面，是在本机浏览器里实时渲染的数字人。它会跟着声音张嘴、眨眼、点头，不需要云端，也不用等渲染队列。',
    speed: 1,
    playing: false,
    recording: false,
  };
  return liveState;
}

function loadImage(src) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function roundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

class AvatarStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.offscreen = document.createElement('canvas');
    this.offscreen.width = SRC_W;
    this.offscreen.height = SRC_H;
    this.off = this.offscreen.getContext('2d');
    this.base = null;
    this.brow = null;
    this.photo = null;
    this.photoTextureCanvas = null;
    this.background = null;
    this.avatar = null;
    this.playing = false;
    this.energy = { open: 0, round: 0.5, wide: 0.5, emphasis: 0 };
    this.smoothed = { open: 0, round: 0.5, wide: 0.5 };
    this.eyebrow = 0;
    this.blinkAt = 0;
    this.blinkStart = -1;
    this.subtitles = [];
    this.startedAt = 0;
    this.duration = 0;
    this.raf = null;
    this.lastOpen = 0;
    this.calibration = { x: 0.5, y: 0.37, w: 0.075 };
    this.gl = null;
  }

  initGL() {
    if (this.gl) return;
    const glCanvas = document.createElement('canvas');
    glCanvas.width = W;
    glCanvas.height = H;
    this.glCanvas = glCanvas;
    const gl = glCanvas.getContext('webgl', { premultipliedAlpha: false });
    if (!gl) return;
    this.gl = gl;
    const vertex = `
      attribute vec2 a_pos;
      uniform float u_open;
      uniform float u_mx;
      uniform float u_my;
      uniform float u_mw;
      uniform float u_aspect;
      varying vec2 v_uv;
      void main() {
        vec2 uv = a_pos;
        float dx = (uv.x - u_mx) / max(0.03, u_mw);
        float dy = (uv.y - u_my) / max(0.03, u_mw * u_aspect);
        float weight = exp(-(dx * dx + dy * dy) * 2.4);
        float below = smoothstep(-0.1, 0.3, uv.y - u_my);
        float above = smoothstep(0.1, -0.02, uv.y - u_my);
        uv.y += u_open * 0.05 * weight * below;
        uv.y -= u_open * 0.014 * weight * above;
        v_uv = uv;
        gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0);
      }`;
    const fragment = `
      precision mediump float;
      uniform sampler2D u_tex;
      varying vec2 v_uv;
      void main() {
        vec2 uv = clamp(v_uv, 0.0, 1.0);
        gl_FragColor = texture2D(u_tex, uv);
      }`;
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    gl.useProgram(program);
    this.program = program;
    this.uniforms = {
      open: gl.getUniformLocation(program, 'u_open'),
      mx: gl.getUniformLocation(program, 'u_mx'),
      my: gl.getUniformLocation(program, 'u_my'),
      mw: gl.getUniformLocation(program, 'u_mw'),
      aspect: gl.getUniformLocation(program, 'u_aspect'),
      tex: gl.getUniformLocation(program, 'u_tex'),
    };
    const cols = 36;
    const rows = 48;
    const positions = [];
    const indices = [];
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        positions.push(col / cols, row / rows);
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const a = row * (cols + 1) + col;
        const b = a + 1;
        const c = a + cols + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
    const location = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
    this.indexCount = indices.length;
  }

  uploadPhotoTexture() {
    if (!this.photo || !this.gl) return;
    const prep = document.createElement('canvas');
    prep.width = W;
    prep.height = H;
    const pctx = prep.getContext('2d');
    const scale = Math.max(W / this.photo.width, H / this.photo.height);
    const dw = this.photo.width * scale;
    const dh = this.photo.height * scale;
    pctx.drawImage(this.photo, (W - dw) / 2, (H - dh) / 2, dw, dh);
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, prep);
    this.texture = texture;
  }

  async setAvatar(avatar, template) {
    this.avatar = avatar;
    this.background = await loadImage(`/media/backgrounds/bg-${template}.png`);
    if (avatar.kind === 'builtin') {
      this.base = await loadImage(`/media/avatars/rig/${avatar.id}-base.png`);
      this.brow = await loadImage(`/media/avatars/rig/${avatar.id}-brow.png`);
      this.photo = null;
    } else {
      this.photo = await loadImage(avatar.image);
      this.base = null;
      this.brow = null;
      try {
        const saved = localStorage.getItem(`vs_mouth_${avatar.id}`);
        if (saved) this.calibration = JSON.parse(saved);
      } catch {
        /* ignore */
      }
      this.initGL();
      this.uploadPhotoTexture();
    }
    this.draw(0);
  }

  setSubtitles(text, duration) {
    const pieces = [];
    let buffer = '';
    for (const char of text.replace(/\s+/g, ' ')) {
      buffer += char;
      if (/[，。！？、；：,.!?;:]/.test(char) && buffer.trim().length >= 6) {
        pieces.push(buffer.trim());
        buffer = '';
      }
    }
    if (buffer.trim()) pieces.push(buffer.trim());
    const totalChars = pieces.reduce((sum, piece) => sum + piece.length, 0) || 1;
    let cursor = 0;
    this.subtitles = pieces.map((piece) => {
      const start = (cursor / totalChars) * duration;
      cursor += piece.length;
      return { start, end: (cursor / totalChars) * duration, text: piece };
    });
    this.duration = duration;
  }

  setEnergy(open, round, wide, emphasis) {
    this.energy = { open, round, wide, emphasis };
  }

  play(audioStart) {
    this.playing = true;
    this.startedAt = audioStart;
  }

  stop() {
    this.playing = false;
    this.energy = { open: 0, round: 0.5, wide: 0.5, emphasis: 0 };
    this.draw(performance.now() / 1000);
  }

  currentSubtitle(time) {
    return this.subtitles.find((item) => time >= item.start && time < item.end) || null;
  }

  draw(time) {
    const ctx = this.ctx;
    const bg = this.background;
    ctx.clearRect(0, 0, W, H);
    if (bg) {
      const scale = Math.max(W / bg.width, H / bg.height);
      ctx.drawImage(bg, (W - bg.width * scale) / 2, (H - bg.height * scale) / 2, bg.width * scale, bg.height * scale);
    } else {
      ctx.fillStyle = '#0b0b0d';
      ctx.fillRect(0, 0, W, H);
    }

    if (this.avatar?.kind === 'builtin' && this.base) {
      this.drawBuiltin(time);
    } else if (this.photo) {
      this.drawPhoto(time);
    }

    const subtitle = this.playing ? this.currentSubtitle(time) : null;
    if (subtitle) {
      this.drawSubtitle(subtitle.text);
    }
  }

  drawBuiltin(time) {
    const off = this.off;
    off.clearRect(0, 0, SRC_W, SRC_H);
    off.drawImage(this.base, 0, 0, SRC_W, SRC_H);

    const skin = this.sampleSkin();
    const cx = SRC_W / 2;
    const mouthY = Math.round(SRC_H * 0.468);
    const open = this.smoothed.open;
    const round = this.smoothed.round;
    const wide = this.smoothed.wide;

    off.fillStyle = `rgb(${skin[0]},${skin[1]},${skin[2]})`;
    off.beginPath();
    off.ellipse(cx, mouthY, SRC_W * 0.1, SRC_H * 0.046, 0, 0, Math.PI * 2);
    off.fill();

    if (open < 0.14) {
      off.strokeStyle = '#b05c58';
      off.lineWidth = 6;
      off.beginPath();
      off.arc(cx, mouthY, SRC_W * 0.05, 0.26, Math.PI - 0.26);
      off.stroke();
    } else {
      const mouthW = SRC_W * (0.066 + 0.009 * wide) * (1 - 0.15 * round);
      const mouthH = SRC_H * (0.006 + 0.032 * open);
      off.fillStyle = '#4a1f24';
      off.strokeStyle = '#9e4a4e';
      off.lineWidth = 4;
      off.beginPath();
      off.ellipse(cx, mouthY, mouthW, mouthH, 0, 0, Math.PI * 2);
      off.fill();
      off.stroke();
      if (open > 0.5) {
        off.fillStyle = '#f4efe6';
        off.beginPath();
        off.ellipse(cx, mouthY - mouthH * 0.45, mouthW * 0.55, Math.max(2, mouthH * 0.18), 0, 0, Math.PI * 2);
        off.fill();
      }
      if (open > 0.72) {
        off.fillStyle = '#b46464';
        off.beginPath();
        off.ellipse(cx, mouthY + mouthH * 0.42, mouthW * 0.4, mouthH * 0.2, 0, 0, Math.PI * 2);
        off.fill();
      }
    }

    if (this.brow) {
      off.drawImage(this.brow, 0, -this.eyebrow, SRC_W, SRC_H);
    }

    const blinkPhase = time % 4.1;
    if (blinkPhase < 0.11) {
      off.fillStyle = `rgb(${skin[0]},${skin[1]},${skin[2]})`;
      for (const sign of [-1, 1]) {
        const ex = cx + sign * SRC_W * 0.0806;
        off.beginPath();
        off.ellipse(ex, SRC_H * 0.381, SRC_W * 0.033, SRC_H * 0.024, 0, 0, Math.PI * 2);
        off.fill();
        off.strokeStyle = '#46302a';
        off.lineWidth = 3;
        off.beginPath();
        off.arc(ex, SRC_H * 0.381, SRC_W * 0.026, 0.2, Math.PI - 0.2);
        off.stroke();
      }
    }

    const ctx = this.ctx;
    const width = Math.round(W * 0.56);
    const height = Math.round((width / SRC_W) * SRC_H);
    const x = (W - width) / 2;
    const y = Math.round(H * 0.26) + Math.round(Math.sin(time * 0.9) * 6);
    ctx.save();
    ctx.translate(x + width / 2, y + height * 0.62);
    ctx.rotate((0.8 * Math.sin(time * 0.55) + 0.3 * Math.sin(time * 1.7)) * Math.PI / 180);
    ctx.translate(-width / 2, -height * 0.62);
    ctx.scale(1 + 0.004 * this.energy.emphasis, 1 + 0.004 * this.energy.emphasis);
    ctx.drawImage(this.offscreen, 0, 0, width, height);
    ctx.restore();
  }

  sampleSkin() {
    try {
      const data = this.off.getImageData(Math.round(SRC_W * 0.375), Math.round(SRC_H * 0.455), 1, 1).data;
      if (data[3] > 20 && data[0] + data[1] + data[2] > 200) return [data[0], data[1], data[2]];
    } catch {
      /* ignore */
    }
    return [242, 208, 184];
  }

  drawPhoto(time) {
    const ctx = this.ctx;
    const open = this.smoothed.open;
    if (this.gl && this.texture) {
      const gl = this.gl;
      gl.viewport(0, 0, W, H);
      gl.useProgram(this.program);
      gl.uniform1f(this.uniforms.open, open);
      gl.uniform1f(this.uniforms.mx, this.calibration.x);
      gl.uniform1f(this.uniforms.my, this.calibration.y);
      gl.uniform1f(this.uniforms.mw, this.calibration.w);
      gl.uniform1f(this.uniforms.aspect, H / W);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.uniform1i(this.uniforms.tex, 0);
      gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
      ctx.save();
      ctx.translate(W / 2, H * 0.4);
      ctx.rotate((0.35 * Math.sin(time * 0.5) + 0.15 * Math.sin(time * 1.3)) * Math.PI / 180);
      ctx.translate(-W / 2, -H * 0.4);
      ctx.drawImage(this.glCanvas, 0, 0, W, H);
      ctx.restore();
    } else if (this.photo) {
      const scale = Math.max(W / this.photo.width, H / this.photo.height);
      const dw = this.photo.width * scale;
      const dh = this.photo.height * scale;
      ctx.drawImage(this.photo, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }

    const mx = this.calibration.x * W;
    const my = this.calibration.y * H;
    const mw = this.calibration.w * W;
    if (open > 0.08) {
      const height = mw * (0.08 + open * 0.55);
      ctx.save();
      const gradient = ctx.createRadialGradient(mx, my, 0, mx, my, mw);
      gradient.addColorStop(0, `rgba(34,14,14,${0.92 * Math.min(1, open * 2.5)})`);
      gradient.addColorStop(0.7, `rgba(48,20,20,${0.75 * Math.min(1, open * 2.5)})`);
      gradient.addColorStop(1, 'rgba(48,20,20,0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.ellipse(mx, my, mw, height, 0, 0, Math.PI * 2);
      ctx.fill();
      if (open > 0.45) {
        ctx.fillStyle = `rgba(242,235,226,${Math.min(0.9, open)})`;
        ctx.beginPath();
        ctx.ellipse(mx, my - height * 0.35, mw * 0.5, Math.max(2, height * 0.14), 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  drawSubtitle(text) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = '700 54px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxWidth = W * 0.86;
    const words = text.split('');
    const lines = [];
    let line = '';
    for (const char of words) {
      if (ctx.measureText(line + char).width > maxWidth) {
        lines.push(line);
        line = char;
      } else {
        line += char;
      }
    }
    if (line) lines.push(line);
    const lineHeight = 74;
    const boxHeight = lines.length * lineHeight + 36;
    const boxY = H - 330 - boxHeight / 2;
    ctx.fillStyle = 'rgba(8,8,10,0.55)';
    roundedRect(ctx, W * 0.07, boxY - boxHeight / 2, W * 0.86, boxHeight, 18);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 10;
    lines.forEach((item, index) => {
      ctx.fillText(item, W / 2, boxY - ((lines.length - 1) * lineHeight) / 2 + index * lineHeight);
    });
    ctx.restore();
  }
}

async function createStudio(ctx) {
  const state = ensureState(ctx);
  const boot = ctx.state.boot;
  const avatars = boot.avatars;
  const voices = boot.voices;
  const templates = boot.meta.templates;
  let destroy = () => {};

  const html = `<div>    <div class="page-head">
      <div class="page-head__text">
        <div class="eyebrow">实时演播室</div>
        <h1>本地实时渲染，开口即出画</h1>
        <p>画面在浏览器里逐帧渲染（Canvas 2D），配音一到就开口，不上传素材、不走云端。</p>
      </div>
      <div class="page-actions">
        <span class="badge badge--accent">${icon('bolt', 'icon--sm')} 本地实时</span>
      </div>
    </div>
    <div class="live-layout">
      <div class="live-stage">
        <div class="live-screen">
          <canvas id="live-canvas" width="${W}" height="${H}"></canvas>
          <div class="live-status" id="live-status">待机</div>
        </div>
        <div class="live-controls">
          <button class="btn btn--primary" data-action="perform">${icon('play', 'icon--sm')} 开始演播</button>
          <button class="btn btn--ghost" data-action="stop">${icon('pause', 'icon--sm')} 停止</button>
          <button class="btn btn--ghost" data-action="record">${icon('circle', 'icon--sm')} 录制并下载</button>          <span class="tiny faint" id="live-fps">-- fps</span>
        </div>
      </div>
      <div class="live-panel">
        <div class="panel">
          <div class="panel__head"><div class="h3">数字人</div><span class="tiny faint">${avatars.length} 个</span></div>
          <div class="panel__body">
            <div class="live-avatars">
              ${avatars.map((avatar) => `<button class="live-avatar ${avatar.id === state.avatarId ? 'is-active' : ''}" data-live-avatar="${avatar.id}">
                <img src="${esc(avatar.image)}" alt="" />
                <span>${esc(avatar.name)}</span>
              </button>`).join('')}
            </div>
          </div>
        </div>
        <div class="panel">
          <div class="panel__head"><div class="h3">演播设置</div></div>
          <div class="panel__body" style="display:flex;flex-direction:column;gap:14px">
            <div class="inline-fields">
              <div class="field"><label class="field__label">音色</label>
                <select class="select" id="live-voice">${voices.map((voice) => `<option value="${voice.id}" ${voice.id === state.voiceId ? 'selected' : ''}>${esc(voice.name)}</option>`).join('')}</select>
              </div>
              <div class="field"><label class="field__label">画面模板</label>
                <select class="select" id="live-template">${templates.map((template) => `<option value="${template.id}" ${template.id === state.template ? 'selected' : ''}>${esc(template.name)}</option>`).join('')}</select>
              </div>
            </div>
            <div class="field">
              <label class="field__label">渲染方式</label>
              <div class="segmented" id="live-mode">
                <button type="button" data-mode="canvas" class="${state.mode === 'canvas' ? 'is-active' : ''}">内置 2D（Canvas）</button>
                <button type="button" data-mode="wav2lip" class="${state.mode === 'wav2lip' ? 'is-active' : ''}">Wav2Lip 实时（照片）</button>
              </div>
              <div class="tiny faint" id="live-mode-hint">${state.mode === 'wav2lip' ? '选择上传的真人照片，本地流式推理 25fps，嘴部由 Wav2Lip 生成。' : '内置形象在浏览器 Canvas 里实时渲染，60fps。'}</div>
            </div>
            <div class="field">
              <label class="field__label">口播文案 <span>建议 60-200 字</span></label>
              <textarea class="textarea" id="live-text" style="min-height:150px">${esc(state.text)}</textarea>
            </div>
            <div class="field">
              <label class="field__label">语速 <span id="live-speed-label">${Number(state.speed).toFixed(2)}x</span></label>
              <input type="range" class="range" id="live-speed" min="0.8" max="1.2" step="0.05" value="${state.speed}" />
            </div>
            <div class="tiny faint">点击「开始演播」后，本机合成配音并在浏览器实时渲染；录制会生成 WebM 文件。</div>
          </div>
        </div>
      </div>
    </div>
  </div>`;

  return {
    html,
    destroy: () => destroy(),
    mount(root) {
      const canvas = root.querySelector('#live-canvas');
      const stage = new AvatarStage(canvas);
      const status = root.querySelector('#live-status');
      const fpsLabel = root.querySelector('#live-fps');
      let audioCtx = null;
      let source = null;
      let analyser = null;
      let gain = null;
      let audioBuffer = null;
      let startedAt = 0;
      let raf = null;
      let frames = 0;
      let lastFpsAt = performance.now();
      let recorder = null;
      let chunks = [];
      let dest = null;
      let streamState = { img: null, active: false, duration: 0 };
      let streamStartedAt = 0;
      let streamId = '';

      const setStatus = (text, live = false) => {
        status.textContent = text;
        status.classList.toggle('is-live', live);
      };

      const resize = () => {
        const ratio = canvas.width / canvas.height;
        const width = canvas.clientWidth;
        canvas.style.height = `${width / ratio}px`;
      };
      resize();
      window.addEventListener('resize', resize);

      const selectedAvatar = () => avatars.find((avatar) => avatar.id === state.avatarId) || avatars[0];
      const refreshStage = async () => {
        await stage.setAvatar(selectedAvatar(), state.template);
        const { width, height } = canvas;
        const target = canvas.getContext('2d');
        target.clearRect(0, 0, width, height);
        stage.draw(0);
      };
      void refreshStage();

      const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });

      const beginRecording = () => {
        const canvasStream = canvas.captureStream(30);
        const audioTrack = dest.stream.getAudioTracks()[0];
        if (audioTrack) canvasStream.addTrack(audioTrack);
        chunks = [];
        const mp4Type = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
        const mimeType = MediaRecorder.isTypeSupported(mp4Type)
          ? mp4Type
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
            ? 'video/webm;codecs=vp9,opus'
            : 'video/webm';
        recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 8_000_000 });
        recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
          const url = URL.createObjectURL(blob);
          const extension = mimeType.includes('mp4') ? 'mp4' : 'webm';
          const link = document.createElement('a');
          link.href = url;
          link.download = `voicestage-live-${Date.now()}.${extension}`;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          setStatus(`录制完成（${extension.toUpperCase()}）`);
        };
        recorder.start();
      };

      const stopStreaming = () => {
        streamState.active = false;
        streamStartedAt = 0;
        try { if (streamState.img) streamState.img.src = ''; } catch { /* ignore */ }
        try { source?.stop(); } catch { /* ignore */ }
        if (recorder && recorder.state === 'recording') {
          try { recorder.stop(); } catch { /* ignore */ }
        }
      };

      const startStreaming = async (record) => {
        const avatar = selectedAvatar();
        if (avatar.kind !== 'upload') {
          toast('Wav2Lip 实时请先选择上传的真人照片', 'error');
          return;
        }
        if (streamState.active) return;
        const text = root.querySelector('#live-text').value.trim();
        if (!text) {
          toast('先写一段口播文案', 'error');
          return;
        }
        setStatus('合成配音…', true);
        await ensureAudio();
        try {
          const tts = await api.tts({ text, voiceId: state.voiceId, speed: state.speed });
          const audioBlob = await (await fetch(tts.url)).blob();
          const audioDataUrl = await blobToDataUrl(audioBlob);
          const imageBlob = await (await fetch(avatar.image)).blob();
          const imageDataUrl = await blobToDataUrl(imageBlob);
          setStatus('启动本地实时口型…', true);
          const session = await api.realtimeSession({ image: imageDataUrl, audio: audioDataUrl });
          const buffer = await audioCtx.decodeAudioData(await audioBlob.arrayBuffer());
          stage.setSubtitles(text, session.duration);
          stage.playing = false;
          streamState = { img: new Image(), active: true, duration: session.duration };
          streamId = session.id;
          let started = false;
          streamState.img.onload = () => {
            if (started || !streamState.active) return;
            started = true;
            source = audioCtx.createBufferSource();
            source.buffer = buffer;
            source.connect(gain);
            streamStartedAt = audioCtx.currentTime + 0.12;
            source.start(streamStartedAt);
            if (record) beginRecording();
            setStatus(record ? '录制中' : '实时演播中', true);
            source.onended = () => {
              if (recorder && recorder.state === 'recording') setTimeout(() => recorder.stop(), 400);
            };
          };
          streamState.img.src = api.realtimeStreamUrl(session.id);
          setTimeout(() => {
            if (!started && streamState.active) {
              stopStreaming();
              setStatus('实时流启动超时');
            }
          }, 45000);
        } catch (error) {
          setStatus('待机');
          toast(error.message, 'error');
        }
      };

      root.querySelectorAll('[data-live-avatar]').forEach((button) => {
        button.addEventListener('click', async () => {
          state.avatarId = button.dataset.liveAvatar;
          root.querySelectorAll('[data-live-avatar]').forEach((item) => item.classList.toggle('is-active', item === button));
          await refreshStage();
          if (selectedAvatar().kind === 'upload') {
            toast('照片实时模式下，建议在画面上点击嘴部位置完成标定', 'info');
          }
        });
      });

      root.querySelector('#live-voice')?.addEventListener('change', (event) => {
        state.voiceId = event.target.value;
      });
      root.querySelector('#live-template')?.addEventListener('change', async (event) => {
        state.template = event.target.value;
        await refreshStage();
      });
      root.querySelectorAll('[data-mode]').forEach((button) => {
        button.addEventListener('click', () => {
          state.mode = button.dataset.mode;
          root.querySelectorAll('[data-mode]').forEach((item) => item.classList.toggle('is-active', item === button));
          const hint = root.querySelector('#live-mode-hint');
          if (hint) {
            hint.textContent = state.mode === 'wav2lip'
              ? '选择上传的真人照片，本地流式推理 25fps，嘴部由 Wav2Lip 生成。'
              : '内置形象在浏览器 Canvas 里实时渲染，60fps。';
          }
          if (state.mode === 'wav2lip' && selectedAvatar().kind !== 'upload') {
            toast('Wav2Lip 实时需要先选择上传的真人照片', 'info');
          }
        });
      });
      root.querySelector('#live-text')?.addEventListener('input', (event) => {
        state.text = event.target.value;
      });
      root.querySelector('#live-speed')?.addEventListener('input', (event) => {
        state.speed = Number(event.target.value);
        root.querySelector('#live-speed-label').textContent = `${state.speed.toFixed(2)}x`;
      });

      canvas.addEventListener('click', (event) => {
        const avatar = selectedAvatar();
        if (state.mode === 'wav2lip') return;
        if (avatar.kind !== 'upload') return;
        const rect = canvas.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        stage.calibration = { x, y, w: 0.075 };
        try {
          localStorage.setItem(`vs_mouth_${avatar.id}`, JSON.stringify(stage.calibration));
        } catch {
          /* ignore */
        }
        stage.setAvatar(avatar, state.template).then(() => stage.draw(0));
        toast('已标定嘴部位置', 'success');
      });

      const ensureAudio = async () => {
        if (!audioCtx) {
          audioCtx = new (window.AudioContext || window.webkitAudioContext)();
          gain = audioCtx.createGain();
          gain.connect(audioCtx.destination);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.35;
          gain.connect(analyser);
          dest = audioCtx.createMediaStreamDestination();
          gain.connect(dest);
        }
        if (audioCtx.state === 'suspended') await audioCtx.resume();
      };

      const drawStreamFrame = (elapsed) => {
        const img = streamState.img;
        if (!img || !img.naturalWidth) return;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const scale = Math.max(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, (canvas.width - dw) / 2, (canvas.height - dh) / 2, dw, dh);
        const subtitle = stage.subtitles.find((item) => elapsed >= item.start && elapsed < item.end);
        if (subtitle) stage.drawSubtitle(subtitle.text);
      };

      const tick = () => {
        const now = audioCtx ? audioCtx.currentTime : performance.now() / 1000;
        if (streamState.active) {
          const elapsed = streamStartedAt ? Math.max(0, now - streamStartedAt) : 0;
          drawStreamFrame(elapsed);
          if (streamStartedAt && elapsed > streamState.duration + 0.8) {
            streamState.active = false;
            try { streamState.img.src = ''; } catch { /* ignore */ }
            if (recorder && recorder.state === 'recording') recorder.stop();
            setStatus('已完成');
          }
        } else {
          const time = startedAt ? Math.max(0, now - startedAt) : 0;
          if (analyser && stage.playing) {
            const data = new Uint8Array(analyser.frequencyBinCount);
            analyser.getByteFrequencyData(data);
            const binHz = audioCtx.sampleRate / analyser.fftSize;
            const band = (from, to) => {
              let sum = 0;
              let count = 0;
              for (let index = Math.floor(from / binHz); index < Math.min(data.length, Math.floor(to / binHz)); index++) {
                sum += data[index];
                count += 1;
              }
              return count ? sum / count / 255 : 0;
            };
            const low = band(60, 500);
            const mid = band(500, 1600);
            const high = band(1600, 4200);
            const open = clamp(low * 1.25, 0, 0.92);
            const round = mid / (low + mid + 0.001);
            const wide = high / (mid + high + 0.001);
            const delta = Math.max(0, low - stage.lastOpen);
            stage.lastOpen = low;
            stage.smoothed.open = stage.smoothed.open * 0.55 + open * 0.45;
            stage.smoothed.round = stage.smoothed.round * 0.8 + round * 0.2;
            stage.smoothed.wide = stage.smoothed.wide * 0.8 + wide * 0.2;
            stage.eyebrow = stage.eyebrow * 0.8 + Math.min(4, delta * 40) * 0.2;
            stage.energy.emphasis = Math.min(1, delta * 6);
            if (stage.playing && time > stage.duration + 0.6) {
              stage.stop();
              setStatus('已完成');
              if (recorder && recorder.state === 'recording') recorder.stop();
            }
          } else {
            stage.smoothed.open *= 0.9;
            stage.eyebrow *= 0.9;
          }
          stage.draw(stage.playing ? time : performance.now() / 1000);
        }
        frames += 1;
        if (performance.now() - lastFpsAt > 800) {
          fpsLabel.textContent = `${Math.round((frames * 1000) / (performance.now() - lastFpsAt))} fps`;
          frames = 0;
          lastFpsAt = performance.now();
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      destroy = () => {
        cancelAnimationFrame(raf);
        try { source?.stop(); } catch { /* ignore */ }
        try { audioCtx?.close(); } catch { /* ignore */ }
        window.removeEventListener('resize', resize);
      };

      root.querySelector('[data-action="perform"]')?.addEventListener('click', async () => {
        if (state.mode === 'wav2lip') {
          await startStreaming(false);
          return;
        }
        const text = root.querySelector('#live-text').value.trim();
        if (!text) {
          toast('先写一段口播文案', 'error');
          return;
        }
        if (stage.playing) return;
        setStatus('合成配音…', true);
        await ensureAudio();
        try {
          const result = await api.tts({ text, voiceId: state.voiceId, speed: state.speed });
          const response = await fetch(result.url);
          const arrayBuffer = await response.arrayBuffer();
          audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
          stage.setSubtitles(text, result.duration || audioBuffer.duration);
          source = audioCtx.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(gain);
          startedAt = audioCtx.currentTime + 0.15;
          source.start(startedAt);
          stage.play(startedAt);
          setStatus('正在演播', true);
        } catch (error) {
          setStatus('待机');
          toast(error.message, 'error');
        }
      });

      root.querySelector('[data-action="stop"]')?.addEventListener('click', () => {
        if (streamState.active) {
          stopStreaming();
          setStatus('已停止');
          return;
        }
        try { source?.stop(); } catch { /* ignore */ }
        stage.stop();
        setStatus('已停止');
      });

      root.querySelector('[data-action="record"]')?.addEventListener('click', async () => {
        if (state.mode === 'wav2lip') {
          if (recorder && recorder.state === 'recording') {
            recorder.stop();
          } else {
            await startStreaming(true);
          }
          return;
        }
        if (recorder && recorder.state === 'recording') {
          recorder.stop();
          return;
        }
        const text = root.querySelector('#live-text').value.trim();
        if (!text) {
          toast('先写一段口播文案', 'error');
          return;
        }
        await ensureAudio();
        setStatus('准备录制…', true);
        try {
          const result = await api.tts({ text, voiceId: state.voiceId, speed: state.speed });
          const buffer = await (await fetch(result.url)).arrayBuffer();
          audioBuffer = await audioCtx.decodeAudioData(buffer);
          stage.setSubtitles(text, result.duration || audioBuffer.duration);

          const stream = canvas.captureStream(30);
          const audioTrack = dest.stream.getAudioTracks()[0];
          if (audioTrack) stream.addTrack(audioTrack);
          chunks = [];
          const mp4Type = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
          const mimeType = MediaRecorder.isTypeSupported(mp4Type)
            ? mp4Type
            : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
              ? 'video/webm;codecs=vp9,opus'
              : 'video/webm';
          recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
          recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
          recorder.onstop = () => {
            const blob = new Blob(chunks, { type: mimeType.split(';')[0] });
            const url = URL.createObjectURL(blob);
            const extension = mimeType.includes('mp4') ? 'mp4' : 'webm';
            const link = document.createElement('a');
            link.href = url;
            link.download = `voicestage-live-${Date.now()}.${extension}`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 4000);
            setStatus(`录制完成（${extension.toUpperCase()}）`);
          };
          source = audioCtx.createBufferSource();
          source.buffer = audioBuffer;
          source.connect(gain);
          startedAt = audioCtx.currentTime + 0.2;
          source.start(startedAt);
          stage.play(startedAt);
          recorder.start();
          setStatus('录制中', true);
          source.onended = () => {
            if (recorder && recorder.state === 'recording') recorder.stop();
          };
        } catch (error) {
          setStatus('待机');
          toast(error.message, 'error');
        }
      });
    },
  };
}

export async function liveView(ctx) {
  return createStudio(ctx);
}
