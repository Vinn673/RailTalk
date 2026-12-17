import '../shared/base.css';
import './style.css';
import QRCode from 'qrcode';
import { microphoneMessage, openMicrophone } from '../shared/microphone.js';
import { demoScenarios, findDemoReply } from '../services/mock-data.js';
import { fetchReplyAudio, hasTtsEndpoint } from '../services/tts.js';
import { connectSpeechSocket, hasAsrEndpoint } from '../services/websocket.js';
import { IDLE_TIMEOUT_SECONDS, kioskOptions } from './config.js';
import { createCheckout } from './checkout.js';

const byId = (id) => document.getElementById(id);
const status = byId('voice-status-text');
const heading = byId('voice-heading');
const copy = byId('voice-copy');
const transcript = byId('transcript');
const transcriptText = byId('transcript-text');
const transcriptHint = byId('transcript-hint');
const level = byId('voice-level');
const meter = byId('kiosk-meter');
const action = byId('voice-action');
const actionText = byId('voice-action-text');
const fallback = byId('demo-without-mic');
const errorBox = byId('voice-error');
const steps = [...document.querySelectorAll('[data-step]')];
const resultContent = byId('result-content');
const resultPanel = byId('result-heading').closest('section');
const editor = byId('transcript-editor');
const input = byId('transcript-input');
const transcriptLabel = byId('transcript-label');
const callOptions = byId('call-options');
const endCall = byId('end-call');
const reply = byId('reply');
const replyText = byId('reply-text');
const replyAudio = byId('reply-audio');
const audioStatus = byId('reply-audio-status');
const playReply = byId('play-reply');
const paymentFailureToggle = byId('toggle-payment-failure');

const states = {
  ready: ['Siap', 'Mau ke mana hari ini?', 'Tanya rute transit, pesan tiket KA Bandara, atau lakukan keduanya dalam satu panggilan.', 'Mulai panggilan'],
  opening: ['Siap', 'Membuka mikrofon', 'Izinkan akses mikrofon di browser untuk mulai.', 'Membuka mikrofon…'],
  listening: ['Mendengarkan', 'Silakan bicara', 'Bicara dengan tempo normal dan jelas (maks. 20 detik), lalu tekan Selesai bicara.', 'Selesai bicara'],
  finalizing: ['Memproses', 'Menyelesaikan transkrip', 'Tunggu transkrip final dari server.', 'Menyelesaikan transkrip…'],
  review: ['Konfirmasi', 'Sudah benar?', 'Periksa transkrip sebelum melanjutkan.', 'Konfirmasi & lanjut'],
  editing: ['Konfirmasi', 'Koreksi ucapanmu', 'Ubah kata yang belum sesuai, lalu konfirmasi.', 'Konfirmasi & lanjut'],
  processing: ['Memproses', 'Menyiapkan jawaban', 'Transkripsi selesai. RailTalk sedang mencari jawaban.', 'Menyiapkan jawaban…'],
  result: ['Selesai', '', 'Periksa jawaban atau lanjutkan dengan pertanyaan berikutnya.', 'Tanya lagi'],
};

let phase = 'ready';
let failPayment = kioskOptions.failPayment;
let idleTimer;
let microphone;
let transcriptTimer;
let resultTimer;
let shownWords = 0;
let microphoneAttempt = 0;
let audioRequest;
let audioUrl;
let asrSocket;
let asrMode = 'simulated';
let asrTimer;
let pendingQueryId;
let nextQueryId = 0;
const finalTranscripts = new Map();
const firstPartial = byId('first-partial-latency');
const finalization = byId('finalization-latency');
const rtf = byId('system-rtf');

const checkout = createCheckout({
  renderTicket,
  resetSession,
  updateStep,
  failPayment: () => failPayment,
});

// Hapus riwayat yang ditinggalkan versi kiosk sebelumnya.
try {
  localStorage.removeItem('railtalk-tickets-v1');
} catch {
  // Browser dapat memblokir penyimpanan lokal.
}

function updateStep(active) {
  for (const step of steps) {
    const number = Number(step.dataset.step);
    step.hidden = kioskOptions.mode === 'uji' && number > 1;
    if (number === active) step.setAttribute('aria-current', 'step');
    else step.removeAttribute('aria-current');
  }
}

function armIdleTimer() {
  window.clearTimeout(idleTimer);
  if (kioskOptions.idleEnabled) idleTimer = window.setTimeout(resetSession, IDLE_TIMEOUT_SECONDS * 1000);
}

function resetSession() {
  resetDemo();
  action.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

audioStatus.hidden = !hasTtsEndpoint;
document.querySelector('.system-details').open = kioskOptions.debug;
paymentFailureToggle.hidden = kioskOptions.mode === 'uji';
paymentFailureToggle.setAttribute('aria-pressed', String(failPayment));
paymentFailureToggle.addEventListener('click', () => {
  failPayment = !failPayment;
  paymentFailureToggle.setAttribute('aria-pressed', String(failPayment));
});

function stopReplyAudio() {
  audioRequest?.abort();
  audioRequest = undefined;
  replyAudio.pause();
  replyAudio.removeAttribute('src');
  replyAudio.load();
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = undefined;
  playReply.hidden = true;
  audioStatus.textContent = '';
}

async function playReplyAudio(text) {
  if (!hasTtsEndpoint) return;
  audioRequest?.abort();
  const request = new AbortController();
  audioRequest = request;
  playReply.hidden = true;

  try {
    if (!audioUrl) {
      audioStatus.textContent = 'Menyiapkan balasan suara…';
      const audio = await fetchReplyAudio(text, request.signal);
      if (request.signal.aborted) return;
      audioUrl = URL.createObjectURL(audio);
      replyAudio.src = audioUrl;
    }
    await replyAudio.play();
    if (!request.signal.aborted) audioStatus.textContent = 'Membacakan jawaban…';
  } catch (error) {
    if (request.signal.aborted) return;
    if (error.name !== 'NotAllowedError') stopReplyAudio();
    audioStatus.textContent = error.name === 'NotAllowedError'
      ? 'Browser meminta klik untuk memutar suara.'
      : 'Balasan suara belum bisa diputar.';
    playReply.hidden = false;
  }
}

function setPhase(next) {
  phase = next;
  document.body.dataset.phase = next;
  const [label, title, description, buttonText] = states[next];
  if (status.textContent !== label) status.textContent = label;
  heading.textContent = title;
  heading.hidden = !title;
  copy.textContent = description;
  actionText.textContent = buttonText;
  resultPanel.hidden = next !== 'result';
  byId('mic-icon').toggleAttribute('hidden', !['ready', 'result'].includes(next));
  action.disabled = ['opening', 'finalizing', 'processing'].includes(next)
    || (next === 'review' && !transcriptText.textContent.trim());
  level.hidden = !(next === 'listening' && microphone);
  transcript.hidden = ['ready', 'opening'].includes(next);
  transcriptText.hidden = next === 'editing';
  transcriptLabel.hidden = next === 'editing';
  const transcriptKind = ['listening', 'finalizing'].includes(next) ? 'Transkrip parsial' : 'Transkrip suara';
  transcriptLabel.textContent = transcriptKind + { simulated: ' · Simulasi', mock: ' · Mock', live: '' }[asrMode];
  transcriptHint.hidden = next !== 'review' || !/\bbesan\b[^.!?]*\btiket\b/i.test(transcriptText.textContent);
  editor.hidden = next !== 'editing';
  callOptions.hidden = next !== 'review';
  endCall.hidden = next === 'ready';
  updateStep(['review', 'editing', 'processing', 'result'].includes(next) ? 1 : 0);
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function labelled(label, value, element = 'strong') {
  const group = node('div');
  group.append(node('span', label, 'field-label'), node(element, value));
  return group;
}

function renderTicket(data, mode = 'result') {
  const ticket = node('article', null, `ticket ticket--${data.type}`);
  const main = node('div', null, 'ticket-main');
  const route = node('div', null, 'ticket-route');
  const arrow = node('span', '→', 'ticket-arrow');
  arrow.setAttribute('aria-hidden', 'true');
  route.append(labelled('Dari', data.from), arrow, labelled('Ke', data.to));
  main.append(node('p', data.kind, 'ticket-kind'), route);
  const stub = node('div', null, 'ticket-stub');

  if (data.type === 'route') {
    const steps = node('ol', null, 'route-steps');
    steps.setAttribute('role', 'list');
    for (const [stop, instruction] of data.stops) {
      const step = node('li');
      step.append(node('strong', stop), node('span', instruction));
      steps.append(step);
    }
    main.append(steps);
    stub.append(labelled('Perjalanan', data.detail));
    if (data.fare) stub.append(labelled('Tarif simulasi', data.fare));
  } else {
    const details = node('div', null, 'ticket-details');
    details.append(labelled('Berangkat', data.departure), labelled('Pesanan', data.detail), labelled('Total simulasi', data.total));
    main.append(details);
    if (mode === 'summary') {
      stub.append(node('strong', 'Simulasi'));
      ticket.append(main, stub);
      return ticket;
    }
    const figure = node('figure', null, 'ticket-qr');
    const canvas = node('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'QR checkout simulasi RailTalk');
    figure.append(canvas, node('figcaption', 'QR simulasi'));
    stub.append(figure);
    const checkoutButton = node('button', 'Saya sudah bayar', 'button button--primary');
    checkoutButton.type = 'button';
    checkoutButton.addEventListener('click', () => {
      stopReplyAudio();
      checkout.startPayment(data);
    });
    const checkoutBar = node('div', null, 'ticket-checkout');
    checkoutBar.append(checkoutButton);
    void QRCode.toCanvas(canvas, `RailTalk - SIMULASI - ${data.from} - ${data.to} - ${data.departure}`, {
      width: 112,
      margin: 2,
    }).then(() => main.append(checkoutBar))
      .catch(() => figure.replaceChildren(node('figcaption', 'QR simulasi tidak tersedia.')));
  }

  ticket.append(main, stub);
  return ticket;
}

function closeMicrophone() {
  microphone?.close();
  microphone = undefined;
  meter.value = 0;
}

function showError(text) {
  errorBox.textContent = text;
  errorBox.hidden = !text;
}

function startDemo() {
  asrMode = 'simulated';
  shownWords = 0;
  const words = demoScenarios.route.text.split(' ');
  transcriptText.textContent = 'Menunggu transkrip simulasi…';
  setPhase('listening');
  action.focus();
  transcriptTimer = window.setInterval(() => {
    shownWords = Math.min(words.length, shownWords + 3);
    transcriptText.textContent = words.slice(0, shownWords).join(' ') + (shownWords < words.length ? '…' : '');
    if (shownWords === words.length) window.clearInterval(transcriptTimer);
  }, 480);
}

function renderResponse(response) {
  const ticket = response.results?.find((item) => item.type === 'ticket');
  if (ticket && kioskOptions.mode === 'uji') {
    setPhase('result');
    checkout.confirmForTest(ticket, response.results.filter((item) => item.type === 'route'));
    return;
  }
  resultContent.replaceChildren(...(response.results ?? []).map((item) => renderTicket(item)));
  replyText.textContent = response.answer ?? 'Jawaban server kosong.';
  reply.hidden = false;
  setPhase('result');
  action.focus();
  void playReplyAudio(replyText.textContent);
}

function closeAsrSocket() {
  window.clearTimeout(asrTimer);
  pendingQueryId = undefined;
  const socket = asrSocket;
  asrSocket = undefined;
  socket?.close();
}

function failAsr(message) {
  resetDemo();
  showError(message);
  fallback.hidden = false;
  fallback.focus();
}

function watchAsr(message) {
  window.clearTimeout(asrTimer);
  asrTimer = window.setTimeout(() => failAsr(message), 30000);
}

function updateAsrTranscript(message) {
  if (firstPartial.textContent === '-' && Number.isFinite(message.first_partial_latency_s)) {
    firstPartial.textContent = `${message.first_partial_latency_s.toFixed(3)} s`;
  }
  if (message.type === 'final') {
    if (message.text?.trim()) finalTranscripts.set(message.utterance_id, message.text.trim());
    if (Number.isFinite(message.finalization_latency_s)) {
      finalization.textContent = `${message.finalization_latency_s.toFixed(3)} s`;
    }
    if (Number.isFinite(message.rtf)) rtf.textContent = message.rtf.toFixed(3);
  }
  const partial = message.type === 'partial' ? message.text : '';
  const text = [...finalTranscripts.values(), partial].filter(Boolean).join(' ');
  if (text) transcriptText.textContent = text;
}

function handleAsrMessage(message) {
  if (['listening', 'finalizing'].includes(phase)) {
    if (message.type === 'partial' || message.type === 'final') {
      updateAsrTranscript(message);
    } else if (message.type === 'stopped' && phase === 'finalizing') {
      window.clearTimeout(asrTimer);
      transcriptText.textContent = [...finalTranscripts.values()].join(' ');
      setPhase('review');
      if (!transcriptText.textContent) showError('Belum ada ucapan yang dikenali. Ucapkan ulang atau pilih Edit teks.');
      (action.disabled ? byId('edit-transcript') : action).focus();
    } else if (message.type === 'error') {
      failAsr(message.message ?? 'Transkripsi gagal. Coba lagi.');
    }
    return;
  }

  if (phase !== 'processing' || pendingQueryId === undefined || message.query_id !== pendingQueryId) return;
  if (message.type === 'response') {
    closeAsrSocket();
    renderResponse(message);
  } else if (message.type === 'nlu_error' || message.type === 'error') {
    window.clearTimeout(asrTimer);
    pendingQueryId = undefined;
    showError(message.message ?? 'Server tidak bisa memproses pertanyaan.');
    setPhase('review');
    action.focus();
  }
}

function openAsrSession(attempt) {
  return new Promise((resolve, reject) => {
    let started = false;
    const current = () => attempt === microphoneAttempt && asrSocket === socket;
    const fail = (error) => {
      window.clearTimeout(timeout);
      if (!started) reject(error);
      else if (current()) failAsr(error.message);
    };
    const socket = connectSpeechSocket({
      decodeMessage: (data) => JSON.parse(data),
      onClose: () => fail(new Error('Koneksi WebSocket ASR terputus.')),
      onError: () => fail(new Error('Koneksi WebSocket ASR bermasalah.')),
      onMessage: (message) => {
        if (!current()) return;
        if (message.type === 'ready') {
          if (message.sample_rate !== 16000 || message.format !== 'pcm_s16le' || message.channels !== 1) {
            fail(new Error('Format audio WebSocket ASR tidak didukung.'));
            return;
          }
          asrMode = message.mock ? 'mock' : 'live';
          socket.send(JSON.stringify({ type: 'start', partial_every_s: 1 }));
        } else if (message.type === 'started') {
          started = true;
          window.clearTimeout(timeout);
          resolve();
        } else if (started) handleAsrMessage(message);
      },
    });
    const timeout = window.setTimeout(() => reject(new Error('Koneksi WebSocket ASR timeout.')), 5000);
    asrSocket = socket;
  });
}

async function startWithMic() {
  const attempt = ++microphoneAttempt;
  showError('');
  fallback.hidden = true;
  setPhase('opening');

  try {
    if (hasAsrEndpoint) await openAsrSession(attempt);
    if (attempt !== microphoneAttempt) return;
    const opened = await openMicrophone(
      (value) => { meter.value = value; },
      () => {
        if (phase !== 'listening') return;
        if (asrSocket) {
          failAsr('Mikrofon terputus. Sambungkan kembali lalu coba lagi.');
          return;
        }
        closeMicrophone();
        level.hidden = true;
        showError('Mikrofon terputus. Sesi ini tetap bisa diselesaikan sebagai simulasi.');
      },
      hasAsrEndpoint ? (payload) => {
        if (attempt === microphoneAttempt && phase === 'listening') asrSocket?.send(payload);
      } : undefined,
    );
    if (attempt !== microphoneAttempt) {
      opened.close();
      return;
    }
    microphone = opened;
    if (!hasAsrEndpoint) {
      startDemo();
      return;
    }
    transcriptText.textContent = 'Menunggu transkrip dari server…';
    setPhase('listening');
    action.focus();
  } catch (error) {
    if (attempt !== microphoneAttempt) return;
    failAsr(hasAsrEndpoint && error.message?.includes('WebSocket')
      ? error.message
      : microphoneMessage(error));
  }
}

function finishSpeech() {
  closeMicrophone();
  window.clearInterval(transcriptTimer);
  showError('');
  if (asrSocket) {
    setPhase('finalizing');
    if (asrSocket.send(JSON.stringify({ type: 'stop' }))) watchAsr('Transkrip belum diterima. Coba lagi.');
    else failAsr('Koneksi WebSocket ASR terputus.');
    return;
  }
  transcriptText.textContent = demoScenarios.route.text;
  setPhase('review');
  action.focus();
}

function confirmTranscript() {
  const question = (phase === 'editing' ? input.value : transcriptText.textContent).trim();
  if (!question) return;
  showError('');
  transcriptText.textContent = question;
  setPhase('processing');
  if (asrSocket) {
    pendingQueryId = ++nextQueryId;
    if (asrSocket.send(JSON.stringify({ type: 'query', query_id: pendingQueryId, text: question }))) {
      watchAsr('Jawaban server belum diterima. Coba lagi.');
    } else failAsr('Koneksi WebSocket ASR terputus.');
    return;
  }
  resultTimer = window.setTimeout(() => {
    const response = findDemoReply(question);
    const ticket = response.results.find((item) => item.type === 'ticket');
    if (ticket && kioskOptions.mode === 'uji') {
      setPhase('result');
      checkout.confirmForTest(ticket, response.results.filter((item) => item.type === 'route'));
      return;
    }
    resultContent.replaceChildren(...response.results.map((item) => renderTicket(item)));
    replyText.textContent = response.answer;
    reply.hidden = false;
    setPhase('result');
    action.focus();
    void playReplyAudio(response.answer);
  }, 450);
}

function resetDemo() {
  microphoneAttempt++;
  window.clearInterval(transcriptTimer);
  window.clearTimeout(resultTimer);
  closeMicrophone();
  closeAsrSocket();
  finalTranscripts.clear();
  firstPartial.textContent = '-';
  finalization.textContent = '-';
  rtf.textContent = '-';
  asrMode = 'simulated';
  stopReplyAudio();
  checkout.clear();
  reply.hidden = true;
  replyText.textContent = '';
  shownWords = 0;
  input.value = '';
  fallback.hidden = true;
  transcriptText.textContent = '';
  showError('');
  resultContent.replaceChildren();
  setPhase('ready');
  armIdleTimer();
}

action.addEventListener('click', () => {
  if (phase === 'ready') void startWithMic();
  else if (phase === 'listening') finishSpeech();
  else if (phase === 'review' || phase === 'editing') confirmTranscript();
  else if (phase === 'result') {
    resetDemo();
    void startWithMic();
  }
});

byId('edit-transcript').addEventListener('click', () => {
  input.value = transcriptText.textContent;
  setPhase('editing');
  action.disabled = !input.value.trim();
  input.focus();
});
input.addEventListener('input', () => { action.disabled = !input.value.trim(); });
byId('retry-voice').addEventListener('click', () => {
  resetDemo();
  void startWithMic();
});
endCall.addEventListener('click', resetSession);
playReply.addEventListener('click', () => { void playReplyAudio(replyText.textContent); });
replyAudio.addEventListener('ended', () => { audioStatus.textContent = ''; });

fallback.addEventListener('click', () => {
  showError('');
  fallback.hidden = true;
  startDemo();
});

document.querySelector('.station-brand').addEventListener('click', (event) => {
  event.preventDefault();
  resetSession();
});
for (const event of ['pointerdown', 'pointermove', 'keydown', 'input', 'wheel']) {
  document.addEventListener(event, armIdleTimer, { passive: true });
}
window.addEventListener('pagehide', () => {
  resetDemo();
  window.clearTimeout(idleTimer);
});
window.addEventListener('pageshow', armIdleTimer);
byId('utterance-examples').replaceChildren(
  ...Object.values(demoScenarios).map(({ text }) => node('li', `“${text}”`)),
);
setPhase('ready');
armIdleTimer();
