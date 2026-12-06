import { loadReplay } from "./player.js?v=4";

const stages = {
  "stage-1": swissRounds(["24 Nov", "24 Nov", "25 Nov", "26 Nov", "27 Nov"]),
  "stage-2": swissRounds(["28 Nov", "28 Nov", "29 Nov", "30 Nov", "1 Dec"]),
  "stage-3": swissRounds(["2 Dec", "3 Dec", "4 Dec", "5 Dec", "6 Dec"]),
  playoffs: [
    { key: "quarterfinals", label: "Quarterfinals", date: "10–11 Dec" },
    { key: "semifinals", label: "Semifinals", date: "12 Dec" },
    { key: "finals", label: "Finals day", date: "13 Dec" }
  ]
};

const swiss = { url: "matches.json" };
const playoffs = { url: "data/playoffs.json" };
const stageButtons = [...document.querySelectorAll("[data-stage]")];
const stageWarning = document.querySelector("#stage-warning");
const roundSelect = document.querySelector("#round");
const roundDate = document.querySelector("#round-date");
const broadcasts = document.querySelector("#broadcasts");
const broadcastList = document.querySelector("#broadcast-list");
const matchList = document.querySelector("#match-list");
const matchStatus = document.querySelector("#match-status");
const screen = document.querySelector("#screen");
const playing = document.querySelector("#playing");
const playingTitle = document.querySelector("#playing-title");
const playingRound = document.querySelector("#playing-round");
let stage = "stage-1";
let activeVideo;
let pendingStage;

function swissRounds(dates) {
  const days = [...new Set(dates)];
  return dates.map((date, index) => ({
    key: index,
    label: "Round " + (index + 1),
    date,
    day: days.indexOf(date) + 1
  }));
}

function currentSource() {
  return stage === "playoffs" ? playoffs : swiss;
}

async function loadReplays(source) {
  if (source.loading || (source === swiss && source.data)) return;
  source.loading = true;
  source.failed = false;
  showMatches();
  try {
    const response = await fetch(source.url, { cache: "no-cache" });
    if (!response.ok) throw new Error("Unable to load replays");
    source.data = await response.json();
  } catch {
    source.failed = true;
  } finally {
    source.loading = false;
    if (source === currentSource()) showMatches();
  }
}

function changeStage(nextStage) {
  stage = nextStage;
  for (const button of stageButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.stage === stage));
  }
  roundSelect.replaceChildren(...stages[stage].map(({ label }, index) => new Option(label, index)));
  showMatches();
  loadReplays(currentSource());
}

function setStatus(message) {
  matchStatus.textContent = message;
  matchStatus.hidden = !message;
}

function showMatches() {
  const round = stages[stage][roundSelect.selectedIndex];
  roundDate.textContent = round.date;
  matchList.replaceChildren();
  broadcastList.replaceChildren();
  broadcasts.hidden = true;

  const source = currentSource();
  if (!source.data) {
    setStatus(source.failed ? "Couldn’t load the match list. Reload the page to try again." : "Loading matches…");
    return;
  }

  const isPlayoffs = stage === "playoffs";
  const matches = isPlayoffs ? source.data[round.key] : source.data[stage][round.key];
  const streams = isPlayoffs ? source.data.broadcasts?.[round.key] : source.data.broadcasts?.[stage]?.[round.day];
  const stageLabel = stageButtons.find(tab => tab.dataset.stage === stage).textContent;
  if (streams?.length) {
    broadcasts.hidden = false;
    broadcastList.replaceChildren(...streams.map(stream => makeBroadcastButton(stream, stageLabel)));
  }
  setStatus(matches.length ? "" : "Replays will appear here after PGL uploads them.");
  matchList.replaceChildren(...matches.map(match => makeMatchRow(match, round, streams ?? [], stageLabel)));
}

function broadcastLabel({ day, feed }) {
  return feed ? "Day " + day + " · Stream " + feed : "Day " + day;
}

function makeBroadcastButton(stream, stageLabel) {
  const button = document.createElement("button");
  const label = broadcastLabel(stream);
  const context = stageLabel + " · " + label;
  const selection = { key: stream.video, video: stream.video, label: context, context: "Full broadcast" };
  button.type = "button";
  button.textContent = label;
  if (selection.key === activeVideo) button.setAttribute("aria-current", "true");
  button.addEventListener("click", () => playReplay(button, selection));
  return button;
}

function makeMatchRow([home, away, video, broadcast], round, streams, stageLabel) {
  const item = document.createElement("li");
  const matchup = document.createElement("span");
  const versus = document.createElement("span");
  versus.className = "versus";
  versus.textContent = " vs ";
  matchup.append(home, versus, away);

  if (!/^[\w-]{11}$/.test(video)) {
    const pending = document.createElement("div");
    const status = document.createElement("small");
    pending.className = "match-pending";
    status.textContent = "Replay pending";
    pending.append(matchup, status);
    item.append(pending);
    return item;
  }

  const button = document.createElement("button");
  const icon = document.createElement("span");
  const triangle = document.createElement("span");
  icon.className = "match-icon";
  icon.setAttribute("aria-hidden", "true");
  triangle.className = "play-icon";
  icon.append(triangle);
  button.type = "button";
  button.append(icon, matchup);
  const stream = streams.find(entry => entry.video === broadcast?.[0]);
  const context = stream ? broadcastLabel(stream) : round.label;
  const selection = {
    key: video,
    video: stream ? stream.video : video,
    start: stream ? broadcast[1] : 0,
    label: matchup.textContent,
    context: [stageLabel, context, round.date].join(" · ")
  };
  if (video === activeVideo) button.setAttribute("aria-current", "true");
  button.addEventListener("click", () => playReplay(button, selection));
  item.append(button);
  return item;
}

function playReplay(button, { key, video, start, label, context }) {
  if (matchMedia("(max-width: 800px)").matches) {
    screen.scrollIntoView({ block: "start" });
  }

  if (key !== activeVideo) {
    loadReplay(video, label, start);
    activeVideo = key;

    matchList.querySelector("[aria-current]")?.removeAttribute("aria-current");
    broadcastList.querySelector("[aria-current]")?.removeAttribute("aria-current");
    button.setAttribute("aria-current", "true");
    playingTitle.textContent = label;
    playingRound.textContent = context;
    playing.hidden = false;
  }
}

function clearStageWarning() {
  if (!pendingStage) return;
  pendingStage.removeAttribute("data-spoiler-warning");
  pendingStage = undefined;
  stageWarning.textContent = "";
}

for (const button of stageButtons) {
  button.addEventListener("click", event => {
    if (button.dataset.stage === stage) {
      clearStageWarning();
      return;
    }

    const tap = event.pointerType === "touch" || event.pointerType === "pen" ||
      (event.detail > 0 && matchMedia("(hover: none)").matches);
    if (tap && pendingStage !== button) {
      clearStageWarning();
      pendingStage = button;
      button.setAttribute("data-spoiler-warning", "");
      stageWarning.textContent = "Spoilers. Tap " + button.textContent + " again to show its matches.";
      return;
    }
    clearStageWarning();
    changeStage(button.dataset.stage);
  });
}
document.addEventListener("pointerdown", event => {
  if (pendingStage && !pendingStage.contains(event.target)) clearStageWarning();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") clearStageWarning();
});
roundSelect.addEventListener("change", showMatches);
changeStage(stage);
