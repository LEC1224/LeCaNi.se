const viewer = document.querySelector("#viewer");
const screen = document.querySelector("#screen");
const playback = document.querySelector("#playback");
const playPause = document.querySelector("#play-pause");
const rewind = document.querySelector("#rewind");
const forward = document.querySelector("#forward");
const sound = document.querySelector("#sound");
const fullscreen = document.querySelector("#fullscreen");
const status = document.querySelector("#playback-status");
const nativeControls = document.querySelector("#native-controls");
const openYouTube = document.querySelector("#open-youtube");
let apiPromise;
let current;

export function loadReplay(video, label, start = 0) {
  disposePlayer();
  const frame = makeFrame(video, label, { simple: true, start });
  const replay = { video, label, start };
  current = replay;
  playback.hidden = false;
  playPause.disabled = sound.disabled = rewind.disabled = forward.disabled = true;
  playPause.textContent = "Play";
  sound.textContent = "Mute";
  setStatus("Loading playback controls…");
  screen.replaceChildren(frame);

  replay.timeout = window.setTimeout(() => showControlsUnavailable(replay), 12000);
  getYouTubeAPI().then(YT => {
    if (replay !== current) return;
    replay.player = new YT.Player(frame, {
      events: {
        onReady: () => playerReady(replay),
        onError: () => playbackError(replay),
        onStateChange: () => {
          if (replay === current && replay.ready) updateControls(replay.player);
        }
      }
    });
  }).catch(() => showControlsUnavailable(replay));
}

function makeFrame(video, label, { simple, start = 0 }) {
  const frame = document.createElement("iframe");
  const bounds = screen.getBoundingClientRect();
  const visibleHeight = Math.min(innerHeight, bounds.bottom) - Math.max(0, bounds.top);
  const params = new URLSearchParams({
    autoplay: visibleHeight >= bounds.height / 2 ? "1" : "0",
    playsinline: "1",
    rel: "0",
    controls: simple ? "0" : "1"
  });
  if (simple) {
    params.set("enablejsapi", "1");
    params.set("origin", location.origin);
  }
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
  playPause.disabled = sound.disabled = false;
  setStatus("");
  updateControls(replay.player);
  replay.interval = window.setInterval(() => updateControls(replay.player), 500);
}

function playbackError(replay) {
  if (replay !== current) return;
  window.clearTimeout(replay.timeout);
  window.clearInterval(replay.interval);
  replay.ready = false;
  playPause.disabled = sound.disabled = rewind.disabled = forward.disabled = true;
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
}

function isPlaying(player) {
  const state = player.getPlayerState();
  return state === window.YT.PlayerState.PLAYING || state === window.YT.PlayerState.BUFFERING;
}

function updateControls(player) {
  playPause.textContent = isPlaying(player) ? "Pause" : "Play";
  sound.textContent = player.isMuted() ? "Unmute" : "Mute";
  rewind.disabled = forward.disabled = !(player.getDuration() > 0);
}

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

rewind.addEventListener("click", () => jump(-30));
forward.addEventListener("click", () => jump(30));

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
  fullscreen.textContent = document.fullscreenElement === viewer ? "Exit full screen" : "Full screen";
});

nativeControls.addEventListener("click", () => {
  const { video, label, player, start } = current;
  const resume = player?.getCurrentTime?.() || start;
  disposePlayer();
  screen.replaceChildren(makeFrame(video, label, { simple: false, start: resume }));
  playback.hidden = true;
});
