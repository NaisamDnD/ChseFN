import { appendDuoNames, createPoller, el, svgUse } from '/site.js';

const expanded = new Set();
let latestState = null;

const badge = document.getElementById('live-badge');
const liveText = document.getElementById('live-text');
const boardBody = document.getElementById('board-body');
const statTeams = document.getElementById('stat-teams');
const statGames = document.getElementById('stat-games');
const statUpdated = document.getElementById('stat-updated');
const modeLabel = document.getElementById('mode-label');
const scoringSummary = document.getElementById('scoring-summary');
const scoringList = document.getElementById('scoring-list');
const heroSlotSummary = document.getElementById('hero-slot-summary');
const ctaSlotNote = document.getElementById('cta-slot-note');

function setLive(connected) {
  badge.dataset.state = connected ? 'live' : 'reconnecting';
  liveText.textContent = connected ? 'Live' : 'Reconnecting';
}

function ordinal(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

function formatScoring(rules) {
  const bands = rules.placementPoints
    .map((b) => (b.from === b.to ? `#${b.from}: ${b.points}` : `#${b.from}–${b.to}: ${b.points}`))
    .join(' · ');
  return `Scoring: ${rules.pointsPerKill} pt/elim (max ${rules.maxScoredKillsPerGame} elims per game) · Placement (${bands})`;
}

function itemIcon(src) {
  const img = document.createElement('img');
  img.className = 'item-icon-sm';
  img.src = src;
  img.width = 20;
  img.height = 20;
  img.loading = 'lazy';
  img.decoding = 'async';
  img.alt = '';
  return img;
}

function renderScoringList(rules) {
  scoringList.replaceChildren();

  const killItem = el('div', 'points-item points-kill-row');
  const killDt = el('dt', 'points-place');
  killDt.appendChild(itemIcon('/img/fortnite/items/assault-rifle.webp'));
  killDt.appendChild(el('span', '', `Each Elimination (max ${rules.maxScoredKillsPerGame}/game)`));
  killItem.appendChild(killDt);
  killItem.appendChild(el('dd', 'points-amount', `+${rules.pointsPerKill} PTS`));
  scoringList.appendChild(killItem);

  for (const band of rules.placementPoints) {
    const isFirst = band.from === 1 && band.to === 1;
    const item = el('div', isFirst ? 'points-item is-victory' : 'points-item');
    const label =
      band.from === band.to
        ? `${ordinal(band.from)} Place`
        : `${ordinal(band.from)}–${ordinal(band.to)} Place`;
    const dt = el('dt', 'points-place');
    if (isFirst) dt.appendChild(itemIcon('/img/fortnite/items/victory-crown.webp'));
    dt.appendChild(el('span', '', label));
    item.appendChild(dt);
    item.appendChild(el('dd', 'points-amount', `${band.points} PTS`));
    scoringList.appendChild(item);
  }
}

function render(state) {
  latestState = state;
  const { rules } = state;
  const maxTeams = rules.maxTeams;
  const teamCount = state.teamCount;
  const openSlots = Math.max(0, maxTeams - teamCount);
  const slotPhrase =
    openSlots === 0
      ? `All ${maxTeams} slots filled`
      : `${openSlots} of ${maxTeams} slots open`;

  modeLabel.textContent = `${rules.mode}. Select any team to inspect per-game placements and eliminations.`;
  heroSlotSummary.textContent = `${slotPhrase} · ${heroSlotSummary.dataset.region}`;
  ctaSlotNote.textContent = `${slotPhrase} · ${ctaSlotNote.dataset.eventDate}`;
  statTeams.textContent = `${teamCount}/${maxTeams}`;
  statGames.textContent = String(rules.games);
  statUpdated.textContent = state.updatedAt
    ? new Date(state.updatedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Waiting';
  scoringSummary.textContent = formatScoring(rules);
  renderScoringList(rules);

  boardBody.replaceChildren();
  const rows = state.leaderboard || [];

  for (const row of rows) {
    const isOpen = expanded.has(row.teamId);
    const tr = el('tr', row.rank <= 3 ? `team-row is-rank-${row.rank}` : 'team-row');
    const toggle = () => {
      if (expanded.has(row.teamId)) expanded.delete(row.teamId);
      else expanded.add(row.teamId);
      render(latestState);
    };
    tr.addEventListener('click', toggle);

    const rankClass = row.rank <= 3 ? `col-rank rank-${row.rank}` : 'col-rank';
    const rankTd = el('td', rankClass);
    const plate = el('span', 'rank-plate');
    if (row.rank === 1) plate.appendChild(svgUse('ico-crown'));
    plate.appendChild(el('span', '', row.rank));
    rankTd.appendChild(plate);
    tr.appendChild(rankTd);

    const teamTd = document.createElement('td');
    const nameDiv = el('div', 'team-name', row.name);
    nameDiv.setAttribute('dir', 'auto');
    teamTd.appendChild(nameDiv);
    if (row.players?.length) {
      teamTd.appendChild(appendDuoNames(el('div', 'team-players'), row.players));
    }
    tr.appendChild(teamTd);

    tr.appendChild(el('td', 'col-num hide-sm', row.wins));
    tr.appendChild(el('td', 'col-num', row.kills));
    tr.appendChild(el('td', 'col-num points-val', row.points));

    const btnTd = el('td', 'col-num');
    const btn = el('button', 'expand-btn');
    btn.type = 'button';
    btn.appendChild(el('span', '', `${row.games.length} ${isOpen ? '▲' : '▼'}`));
    btn.setAttribute('aria-expanded', String(isOpen));
    btn.setAttribute('aria-label', `Toggle game breakdown for ${row.name}`);
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggle();
    });
    btnTd.appendChild(btn);
    tr.appendChild(btnTd);
    boardBody.appendChild(tr);

    if (isOpen) {
      const detailTr = el('tr', 'breakdown-row');
      const detailTd = document.createElement('td');
      detailTd.colSpan = 6;

      if (!row.games.length) {
        detailTd.appendChild(el('div', 'team-players', 'No games recorded yet.'));
      } else {
        const grid = el('div', 'game-pills');
        for (const g of row.games) {
          const pill = el('div', 'game-pill');
          pill.appendChild(el('div', 'game-pill-title', `Game ${g.game}`));
          const body = el('div', 'game-pill-body');
          body.appendChild(el('span', '', `#${g.placement} · ${g.kills} kills`));
          body.appendChild(el('strong', 'game-pill-pts', `${g.points} pts`));
          pill.appendChild(body);
          grid.appendChild(pill);
        }
        detailTd.appendChild(grid);
      }

      detailTr.appendChild(detailTd);
      boardBody.appendChild(detailTr);
    }
  }

  for (let slot = rows.length + 1; slot <= maxTeams; slot += 1) {
    const tr = el('tr', 'slot-open-row');
    const rankTd = el('td', 'col-rank');
    const plate = el('span', 'rank-plate');
    plate.appendChild(el('span', '', slot));
    rankTd.appendChild(plate);
    tr.appendChild(rankTd);

    const labelTd = document.createElement('td');
    const openWrap = el('span', 'slot-open-label');
    openWrap.appendChild(el('span', '', 'OPEN SLOT'));
    openWrap.appendChild(el('span', 'slot-open-tag', `Slot #${slot}`));
    labelTd.appendChild(openWrap);
    tr.appendChild(labelTd);

    tr.appendChild(el('td', 'col-num hide-sm', '–'));
    tr.appendChild(el('td', 'col-num', '–'));
    tr.appendChild(el('td', 'col-num', '–'));
    const actionTd = el('td', 'col-num');
    const link = el('a', 'slot-claim-link', 'Claim');
    link.href = '/register.html';
    actionTd.appendChild(link);
    tr.appendChild(actionTd);
    boardBody.appendChild(tr);
  }
}

createPoller({
  onData: render,
  onStatus: setLive,
});
