const viewer = document.querySelector("#viewer");
const screen = document.querySelector("#screen");
const playback = document.querySelector("#playback");
const playPause = document.querySelector("#play-pause");
const jumps = [...document.querySelectorAll("[data-jump]")];
const timelineToggle = document.querySelector("#timeline-toggle");
const timeline = document.querySelector("#timeline");
const seek = document.querySelector("#seek");
const playbackTime = document.querySelector("#playback-time");
const quality = document.querySelector("#quality");
const sound = document.querySelector("#sound");
const volumeDown = document.querySelector("#volume-down");
const volumeUp = document.querySelector("#volume-up");
const captions = document.querySelector("#captions");
const fullscreen = document.querySelector("#fullscreen");
const revealControls = document.querySelector("#reveal-controls");
const status = document.querySelector("#playback-status");
const nativeControls = document.querySelector("#native-controls");
const openYouTube = document.querySelector("#open-youtube");
let apiPromise;
let current;
let scrubbing = false;
let controlsHideTimer;

export function loadReplay(video, label, start = 0, {
  simple = true, autoplay = true, volume, muted, captionsEnabled = false
} = {}) {
  disposePlayer();
  const frame = makeFrame(video, label, { simple, start, autoplay, captionsEnabled });
  const replay = { video, label, start, volume, muted, captionsEnabled };
  current = replay;
  playback.hidden = false;
  quality.value = simple ? "auto" : "youtube";
  setControlsDisabled();
  setTimeline(false);
  setPlayIcon(false);
  sound.setAttribute("aria-pressed", "false");
  sound.setAttribute("aria-label", "Mute");
  captions.setAttribute("aria-pressed", String(captionsEnabled));
  setStatus("Loading playback controls…");
  screen.replaceChildren(frame);

  replay.timeout = window.setTimeout(() => showControlsUnavailable(replay), 12000);
  getYouTubeAPI().then(YT => {
    if (replay !== current) return;
    replay.player = new YT.Player(frame, {
      events: {
        onReady: () => playerReady(replay),
        onApiChange: () => initializeCaptions(replay),
        onError: () => playbackError(replay),
        onStateChange: () => {
          if (replay !== current || !replay.ready) return;
          updateControls(replay.player);
          if (isPlaying(replay.player)) scheduleControlsHide();
          else showPlaybackControls();
        }
      }
    });
  }).catch(() => showControlsUnavailable(replay));
}

function makeFrame(video, label, { simple, start = 0, autoplay = true, captionsEnabled = false }) {
  const frame = document.createElement("iframe");
  const bounds = screen.getBoundingClientRect();
  const visibleHeight = Math.min(innerHeight, bounds.bottom) - Math.max(0, bounds.top);
  const params = new URLSearchParams({
    autoplay: autoplay && visibleHeight >= bounds.height / 2 ? "1" : "0",
    playsinline: "1",
    rel: "0",
    controls: simple ? "0" : "1",
    cc_lang_pref: "en",
    enablejsapi: "1",
    origin: location.origin
  });
  if (captionsEnabled) params.set("cc_load_policy", "1");
  if (start > 0) params.set("start", Math.floor(start));
  frame.src = "https://www.youtube-nocookie.com/embed/" + video + "?" + params;
  frame.title = label + " replay";
  frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  frame.allowFullscreen = true;
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  return frame;
}

function getYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;

  apiPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("YouTube player API unavailable"));
    };
    const timeout = window.setTimeout(fail, 12000);
    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      resolve(window.YT);
    };
    script.src = "https://www.youtube.com/iframe_api";
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => {
    apiPromise = undefined;
    throw error;
  });
  return apiPromise;
}

function disposePlayer() {
  const replay = current;
  current = undefined;
  if (!replay) return;
  window.clearTimeout(replay.timeout);
  window.clearInterval(replay.interval);
  replay.player?.destroy();
}

function playerReady(replay) {
  if (replay !== current) return;
  window.clearTimeout(replay.timeout);
  replay.ready = true;
  playPause.disabled = sound.disabled = quality.disabled = false;
  if (Number.isFinite(replay.volume)) replay.player.setVolume(replay.volume);
  if (replay.muted) replay.player.mute();
  if (replay.muted === false) replay.player.unMute();
  initializeCaptions(replay);
  setStatus("");
  updateControls(replay.player);
  scheduleControlsHide();
  replay.interval = window.setInterval(() => updateControls(replay.player), 500);
}

function playbackError(replay) {
  if (replay !== current) return;
  window.clearTimeout(replay.timeout);
  window.clearInterval(replay.interval);
  replay.ready = false;
  setControlsDisabled();
  setTimeline(false);
  setStatus("YouTube couldn’t play this replay.");
  openYouTube.href = "https://www.youtube.com/watch?v=" + replay.video + "&t=" + replay.start;
  openYouTube.hidden = false;
}

function showControlsUnavailable(replay) {
  if (replay !== current || replay.ready) return;
  window.clearTimeout(replay.timeout);
  setStatus("Playback controls couldn’t load. YouTube’s controls show the timeline.");
  nativeControls.hidden = false;
}

function setStatus(message) {
  status.textContent = message;
  status.hidden = !message;
  nativeControls.hidden = openYouTube.hidden = true;
  if (message) showPlaybackControls();
}

function isPlaying(player) {
  const state = player.getPlayerState();
  return state === window.YT.PlayerState.PLAYING || state === window.YT.PlayerState.BUFFERING;
}

function updateControls(player) {
  setPlayIcon(isPlaying(player));
  const muted = player.isMuted();
  const volume = player.getVolume();
  sound.setAttribute("aria-label", muted ? "Unmute" : "Mute");
  sound.setAttribute("aria-pressed", String(muted));
  volumeDown.disabled = volume <= 0;
  volumeUp.disabled = volume >= 100 && !muted;
  const duration = Math.floor(player.getDuration()) || 0;
  timelineToggle.disabled = duration === 0;
  for (const button of jumps) button.disabled = duration === 0;
  if (!timeline.hidden && !scrubbing) {
    seek.max = String(duration);
    seek.value = String(Math.floor(player.getCurrentTime()) || 0);
    updatePlaybackTime();
  }
}

function setControlsDisabled() {
  for (const control of [playPause, sound, volumeDown, volumeUp, captions, quality, timelineToggle, ...jumps]) {
    control.disabled = true;
  }
}

function setPlayIcon(playing) {
  playPause.classList.toggle("is-playing", playing);
  playPause.setAttribute("aria-label", playing ? "Pause" : "Play");
}

function setTimeline(visible) {
  timeline.hidden = !visible;
  timelineToggle.setAttribute("aria-expanded", String(visible));
  timelineToggle.textContent = visible ? "Hide timeline" : "Show timeline";
  scrubbing = false;
}

function formatTime(seconds) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = String(seconds % 60).padStart(2, "0");
  return hours ? hours + ":" + String(minutes).padStart(2, "0") + ":" + remainder : minutes + ":" + remainder;
}

function updatePlaybackTime() {
  const text = formatTime(Number(seek.value)) + " / " + formatTime(Number(seek.max));
  playbackTime.textContent = text;
  seek.setAttribute("aria-valuetext", text);
}

timelineToggle.addEventListener("click", () => {
  setTimeline(timeline.hidden);
  updateControls(current.player);
});
seek.addEventListener("input", () => {
  scrubbing = true;
  updatePlaybackTime();
});
seek.addEventListener("change", () => {
  if (current?.ready && !timeline.hidden) current.player.seekTo(Number(seek.value), true);
  scrubbing = false;
  scheduleControlsHide();
});
seek.addEventListener("blur", () => { scrubbing = false; });
seek.addEventListener("pointercancel", () => { scrubbing = false; });

playPause.addEventListener("click", () => {
  const player = current.player;
  if (isPlaying(player)) player.pauseVideo();
  else player.playVideo();
});

sound.addEventListener("click", () => {
  const player = current.player;
  if (player.isMuted()) player.unMute();
  else player.mute();
});

function jump(seconds) {
  const player = current.player;
  const target = Math.max(0, Math.min(player.getDuration(), player.getCurrentTime() + seconds));
  player.seekTo(target, true);
}

for (const button of jumps) button.addEventListener("click", () => jump(Number(button.dataset.jump)));

function adjustVolume(step) {
  const player = current.player;
  player.setVolume(Math.max(0, Math.min(100, player.getVolume() + step)));
  if (step > 0 && player.isMuted()) player.unMute();
  updateControls(player);
}

volumeDown.addEventListener("click", () => adjustVolume(-10));
volumeUp.addEventListener("click", () => adjustVolume(10));

function initializeCaptions(replay) {
  if (replay !== current || !replay.ready) return;
  captions.disabled = !replay.player.getOptions?.("captions")?.includes("track");
  if (captions.disabled || replay.captionsInitialized) return;
  replay.captionsInitialized = true;
  setCaptions(replay, replay.captionsEnabled);
}

function setCaptions(replay, enabled) {
  const player = replay.player;
  const track = player.getOption("captions", "track");
  if (track?.languageCode) replay.captionTrack = track;
  player.setOption("captions", "track", enabled ? replay.captionTrack ?? { languageCode: "en" } : {});
  replay.captionsEnabled = enabled;
  captions.setAttribute("aria-pressed", String(enabled));
}

captions.addEventListener("click", () => setCaptions(current, !current.captionsEnabled));

quality.addEventListener("change", () => {
  const { video, label, player, start, captionsEnabled } = current;
  const position = player.getDuration() > 0 ? player.getCurrentTime() : start;
  loadReplay(video, label, position, {
    simple: quality.value === "auto",
    autoplay: isPlaying(player),
    volume: player.getVolume(),
    muted: player.isMuted(),
    captionsEnabled
  });
});

function canHideControls() {
  return document.fullscreenElement === viewer && current?.ready && isPlaying(current.player) &&
    status.hidden && !scrubbing && !playback.querySelector(":focus-visible") &&
    !playback.matches(":active");
}

function scheduleControlsHide() {
  window.clearTimeout(controlsHideTimer);
  if (document.fullscreenElement !== viewer || viewer.classList.contains("controls-hidden")) return;
  // Touch focus can arrive while a button is still :active. Check once idle.
  controlsHideTimer = window.setTimeout(() => {
    if (canHideControls()) viewer.classList.add("controls-hidden");
  }, 2500);
}

function showPlaybackControls() {
  viewer.classList.remove("controls-hidden");
  scheduleControlsHide();
}

screen.addEventListener("pointermove", event => {
  if (event.pointerType !== "touch" && viewer.classList.contains("controls-hidden")) showPlaybackControls();
});
// Wait for the tap to finish before bringing buttons under the pointer.
screen.addEventListener("click", showPlaybackControls);
for (const event of ["focus", "click"]) {
  revealControls.addEventListener(event, () => {
    showPlaybackControls();
    playPause.focus();
  });
}
for (const event of ["pointermove", "pointerdown", "pointerup", "pointercancel", "focusin", "focusout"]) {
  playback.addEventListener(event, scheduleControlsHide);
}
document.addEventListener("keydown", () => {
  if (document.fullscreenElement === viewer) showPlaybackControls();
});

fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement === viewer) await document.exitFullscreen();
    else await viewer.requestFullscreen();
  } catch {
    if (status.hidden) setStatus("Full screen couldn’t open.");
  }
});
document.addEventListener("fullscreenchange", () => {
  fullscreen.setAttribute("aria-label", document.fullscreenElement === viewer ? "Exit full screen" : "Full screen");
  showPlaybackControls();
});

nativeControls.addEventListener("click", () => {
  const { video, label, player, start } = current;
  const resume = player?.getCurrentTime?.() || start;
  disposePlayer();
  screen.replaceChildren(makeFrame(video, label, { simple: false, start: resume }));
  playback.hidden = true;
});
