"use strict";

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
const roundSelect = document.querySelector("#round");
const roundDate = document.querySelector("#round-date");
const matchList = document.querySelector("#match-list");
const matchStatus = document.querySelector("#match-status");
const screen = document.querySelector("#screen");
const playing = document.querySelector("#playing");
const playingTitle = document.querySelector("#playing-title");
const playingRound = document.querySelector("#playing-round");
let stage = "stage-1";
let activeVideo;

function swissRounds(dates) {
  return dates.map((date, index) => ({ key: index, label: "Round " + (index + 1), date }));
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

  const source = currentSource();
  if (!source.data) {
    setStatus(source.failed ? "Couldn’t load the match list. Reload the page to try again." : "Loading matches…");
    return;
  }

  const matches = stage === "playoffs" ? source.data[round.key] : source.data[stage][round.key];
  setStatus(matches.length ? "" : "Replays will appear here after PGL uploads them.");
  matchList.replaceChildren(...matches.map(match => makeMatchRow(match, round)));
}

function makeMatchRow([home, away, video], round) {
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
  if (video === activeVideo) button.setAttribute("aria-current", "true");
  button.addEventListener("click", () => playReplay(button, video, matchup.textContent, round));
  item.append(button);
  return item;
}

function playReplay(button, video, label, round) {
  if (video !== activeVideo) {
    const player = document.createElement("iframe");
    player.src = "https://www.youtube-nocookie.com/embed/" + video + "?autoplay=1&playsinline=1&rel=0";
    player.title = label + " replay";
    player.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
    player.allowFullscreen = true;
    player.referrerPolicy = "strict-origin-when-cross-origin";
    screen.replaceChildren(player);
    activeVideo = video;

    matchList.querySelector("[aria-current]")?.removeAttribute("aria-current");
    button.setAttribute("aria-current", "true");
    const stageLabel = stageButtons.find(tab => tab.dataset.stage === stage).textContent;
    playingTitle.textContent = label;
    playingRound.textContent = [stageLabel, round.label, round.date].join(" · ");
    playing.hidden = false;
  }

  if (matchMedia("(max-width: 800px)").matches) {
    screen.scrollIntoView({ block: "start" });
  }
}

for (const button of stageButtons) {
  button.addEventListener("click", () => {
    if (button.dataset.stage !== stage) changeStage(button.dataset.stage);
  });
}
roundSelect.addEventListener("change", showMatches);
changeStage(stage);
