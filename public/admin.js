import { appendDuoNames, createPoller, el, setStatus } from '/site.js';

const STORAGE_KEY = 'kaani_admin_password';

const sidebar = document.getElementById('admin-sidebar');
const menuToggle = document.getElementById('menu-toggle');
const sidebarClose = document.getElementById('sidebar-close');
if (menuToggle && sidebar) {
  const toggleNav = (open) => {
    sidebar.classList.toggle('is-open', open);
    menuToggle.setAttribute('aria-expanded', String(open));
  };
  menuToggle.addEventListener('click', () => toggleNav(!sidebar.classList.contains('is-open')));
  if (sidebarClose) sidebarClose.addEventListener('click', () => toggleNav(false));
  sidebar.querySelectorAll('a').forEach((a) => a.addEventListener('click', () => toggleNav(false)));
}

const authCard = document.getElementById('auth-card');
const adminKpis = document.getElementById('admin-kpis');
const gameStrip = document.getElementById('game-strip');
const importCard = document.getElementById('import-card');
const teamsCard = document.getElementById('teams-card');
const logoutBtn = document.getElementById('logout-btn');
const authForm = document.getElementById('auth-form');
const passwordInput = document.getElementById('admin-password');
const authStatus = document.getElementById('auth-status');

const kpiTeams = document.getElementById('kpi-teams');
const kpiGames = document.getElementById('kpi-games');
const kpiRows = document.getElementById('kpi-rows');
const kpiOpen = document.getElementById('kpi-open');

const gameSelect = document.getElementById('game-select');
const fnprFileInput = document.getElementById('fnpr-file');
const manualBtn = document.getElementById('manual-btn');
const loadSavedBtn = document.getElementById('load-saved-btn');
const importMeta = document.getElementById('import-meta');
const placementWarning = document.getElementById('placement-warning');
const previewSection = document.getElementById('preview-section');
const previewBody = document.getElementById('preview-body');
const missingBox = document.getElementById('missing-box');
const missingTitle = document.getElementById('missing-title');
const missingList = document.getElementById('missing-list');
const saveGameBtn = document.getElementById('save-game-btn');
const addRowBtn = document.getElementById('add-row-btn');
const gameStatus = document.getElementById('game-status');

const teamsHeading = document.getElementById('teams-heading');
const teamsBody = document.getElementById('teams-body');
const teamsStatus = document.getElementById('teams-status');

const placementMin = Number(importCard.dataset.placementMin);
const placementMax = Number(importCard.dataset.placementMax);

let isAuthenticated = false;
let registeredTeams = [];
let savedResults = [];
let totalGames = 0;
let maxTeams = 0;
let previewRows = [];

function renderPublicOverview(data) {
  if (!data) return;
  const { rules } = data;
  document.getElementById('public-teams-count').textContent = `${data.teamCount} / ${rules.maxTeams}`;
  document.getElementById('public-mode').textContent = rules.mode;
  document.getElementById('public-games').textContent = String(rules.games);
  document.getElementById('public-ppk').textContent =
    `${rules.pointsPerKill} pt / kill · max ${rules.pointsPerKill * rules.maxScoredKillsPerGame}/game`;

  const pubBody = document.getElementById('public-standings-body');
  pubBody.replaceChildren();
  const top = (data.leaderboard || []).slice(0, 6);
  if (!top.length) {
    const tr = document.createElement('tr');
    const td = el('td', 'empty-state', 'No teams registered yet. Open slots will appear here as teams join.');
    td.colSpan = 6;
    tr.appendChild(td);
    pubBody.appendChild(tr);
    return;
  }

  for (const row of top) {
    const tr = document.createElement('tr');
    tr.appendChild(el('td', '', row.rank));
    const nameTd = el('td', 'team-name', row.name);
    nameTd.setAttribute('dir', 'auto');
    tr.appendChild(nameTd);
    tr.appendChild(appendDuoNames(document.createElement('td'), row.players || []));
    tr.appendChild(el('td', 'num', row.wins));
    tr.appendChild(el('td', 'num', row.kills));
    tr.appendChild(el('td', 'num', row.points));
    pubBody.appendChild(tr);
  }
}

function getPassword() {
  return sessionStorage.getItem(STORAGE_KEY) || '';
}

function setAuthenticated(authenticated) {
  isAuthenticated = authenticated;
  authCard.hidden = authenticated;
  adminKpis.hidden = !authenticated;
  gameStrip.hidden = !authenticated;
  importCard.hidden = !authenticated;
  teamsCard.hidden = !authenticated;
  logoutBtn.hidden = !authenticated;
}

function handleAuthLoss() {
  sessionStorage.removeItem(STORAGE_KEY);
  setAuthenticated(false);
  setStatus(authStatus, 'Session expired or password changed.', 'err');
}

async function api(url, options = {}) {
  const headers = {
    Authorization: `Bearer ${getPassword()}`,
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function updateLoadSavedButton() {
  const game = Number(gameSelect.value);
  const count = savedResults.filter((r) => r.game === game).length;
  loadSavedBtn.hidden = count === 0;
  loadSavedBtn.replaceChildren(el('span', '', `Load Saved (${count})`));
  renderGameStrip();
}

function renderKpis() {
  const gamesSaved = new Set(savedResults.map((r) => r.game)).size;
  const openSlots = Math.max(0, maxTeams - registeredTeams.length);
  kpiTeams.replaceChildren(
    document.createTextNode(String(registeredTeams.length)),
    el('small', '', `/ ${maxTeams}`)
  );
  kpiGames.replaceChildren(
    document.createTextNode(String(gamesSaved)),
    el('small', '', `/ ${totalGames}`)
  );
  kpiRows.textContent = String(savedResults.length);
  kpiOpen.textContent = String(openSlots);
}

function renderGameStrip() {
  const current = Number(gameSelect.value || '1');
  gameStrip.replaceChildren();
  for (let g = 1; g <= totalGames; g += 1) {
    const count = savedResults.filter((r) => r.game === g).length;
    const tile = el(
      'button',
      `game-tile${count > 0 ? ' is-saved' : ''}${g === current ? ' is-selected' : ''}`
    );
    tile.type = 'button';
    tile.setAttribute('aria-pressed', String(g === current));
    tile.appendChild(el('span', 'game-tile-name', `Game ${g}`));
    tile.appendChild(
      el('span', 'game-tile-count', count > 0 ? `${count} saved` : 'Pending')
    );
    tile.addEventListener('click', () => {
      gameSelect.value = String(g);
      updateLoadSavedButton();
    });
    gameStrip.appendChild(tile);
  }
}

function renderGameSelector() {
  const prev = gameSelect.value || '1';
  gameSelect.replaceChildren();
  for (let g = 1; g <= totalGames; g += 1) {
    const savedCount = savedResults.filter((r) => r.game === g).length;
    const label = savedCount > 0 ? `Game ${g} (${savedCount} saved)` : `Game ${g}`;
    const opt = el('option', '', label);
    opt.value = String(g);
    gameSelect.appendChild(opt);
  }
  gameSelect.value = Number(prev) >= 1 && Number(prev) <= totalGames ? prev : '1';
  updateLoadSavedButton();
}

function updatePlacementWarning() {
  const hasMissingPlacement = previewRows.some(
    (row) => row.placement === '' || row.placement === null || row.placement === undefined
  );
  placementWarning.hidden = !hasMissingPlacement;
}

function renderMissingTeams() {
  const selectedIds = new Set(
    previewRows.map((r) => r.teamId).filter((id) => Number.isInteger(id))
  );
  const missing = registeredTeams.filter((t) => !selectedIds.has(t.id));

  missingList.replaceChildren();
  if (!missing.length) {
    missingBox.hidden = true;
    return;
  }

  missingBox.hidden = false;
  missingTitle.textContent = `Registered teams missing from preview (${missing.length})`;
  for (const team of missing) {
    const chip = el('span', 'missing-chip');
    const label = el('span', '', `${team.name} (${team.player1} & ${team.player2})`);
    label.setAttribute('dir', 'auto');
    chip.appendChild(label);
    const addBtn = el('button', '', '+ Add');
    addBtn.type = 'button';
    addBtn.setAttribute('aria-label', `Add ${team.name} to preview`);
    addBtn.addEventListener('click', () => {
      previewRows.push({
        teamId: team.id,
        placement: '',
        kills: '',
        playersText: 'Added manually',
        reason: null,
      });
      renderPreview();
    });
    chip.appendChild(addBtn);
    missingList.appendChild(chip);
  }
}

function renderPreview() {
  previewSection.hidden = previewRows.length === 0;
  previewBody.replaceChildren();

  previewRows.forEach((row, index) => {
    const tr = document.createElement('tr');
    if (row.teamId === null) tr.className = 'row-unmatched';

    const playersTd = document.createElement('td');
    const pText = el('div', '', row.playersText);
    pText.setAttribute('dir', 'auto');
    playersTd.appendChild(pText);
    if (row.teamId === null && row.reason) {
      playersTd.appendChild(el('div', 'match-reason', row.reason));
    }
    tr.appendChild(playersTd);

    const teamTd = document.createElement('td');
    const select = el('select', 'cell-input');
    select.setAttribute('aria-label', `Registered team for row ${index + 1}`);
    const skipOpt = el('option', '', 'Skip / Unmatched');
    skipOpt.value = '';
    select.appendChild(skipOpt);

    for (const team of registeredTeams) {
      const opt = el('option', '', `${team.name} (${team.player1} & ${team.player2})`);
      opt.value = String(team.id);
      select.appendChild(opt);
    }
    select.value = row.teamId !== null ? String(row.teamId) : '';
    select.addEventListener('change', () => {
      row.teamId = select.value ? Number(select.value) : null;
      tr.className = row.teamId === null ? 'row-unmatched' : '';
      renderMissingTeams();
    });
    teamTd.appendChild(select);
    tr.appendChild(teamTd);

    const placeTd = el('td', 'num');
    const placeInput = el('input', 'cell-input cell-num');
    placeInput.type = 'number';
    placeInput.min = String(placementMin);
    placeInput.max = String(placementMax);
    placeInput.step = '1';
    placeInput.placeholder = '-';
    placeInput.setAttribute('aria-label', `Placement for row ${index + 1}`);
    placeInput.value = row.placement === null || row.placement === undefined ? '' : String(row.placement);
    placeInput.addEventListener('input', () => {
      row.placement = placeInput.value.trim();
      updatePlacementWarning();
    });
    placeTd.appendChild(placeInput);
    tr.appendChild(placeTd);

    const killsTd = el('td', 'num');
    const killsInput = el('input', 'cell-input cell-num');
    killsInput.type = 'number';
    killsInput.min = '0';
    killsInput.step = '1';
    killsInput.placeholder = '0';
    killsInput.setAttribute('aria-label', `Kills for row ${index + 1}`);
    killsInput.value = row.kills === null || row.kills === undefined ? '' : String(row.kills);
    killsInput.addEventListener('input', () => {
      row.kills = killsInput.value.trim();
    });
    killsTd.appendChild(killsInput);
    tr.appendChild(killsTd);

    const actionTd = el('td', 'num');
    const removeBtn = el('button', 'fn-btn fn-btn-danger fn-btn-sm');
    removeBtn.type = 'button';
    removeBtn.appendChild(el('span', '', 'Remove'));
    removeBtn.addEventListener('click', () => {
      previewRows.splice(index, 1);
      renderPreview();
    });
    actionTd.appendChild(removeBtn);
    tr.appendChild(actionTd);

    previewBody.appendChild(tr);
  });

  updatePlacementWarning();
  renderMissingTeams();
}

function renderTeamsTable() {
  teamsHeading.textContent = `Registered Teams (${registeredTeams.length}/${maxTeams})`;
  teamsBody.replaceChildren();

  if (!registeredTeams.length) {
    const tr = document.createElement('tr');
    const td = el('td', 'empty-state', 'No teams registered yet.');
    td.colSpan = 5;
    tr.appendChild(td);
    teamsBody.appendChild(tr);
    return;
  }

  registeredTeams.forEach((team, idx) => {
    const tr = document.createElement('tr');
    tr.appendChild(el('td', '', idx + 1));

    const nameTd = el('td', 'team-name', team.name);
    nameTd.setAttribute('dir', 'auto');
    tr.appendChild(nameTd);

    tr.appendChild(appendDuoNames(document.createElement('td'), [team.player1, team.player2]));
    tr.appendChild(appendDuoNames(document.createElement('td'), [team.discord1, team.discord2]));

    const actionTd = el('td', 'num');
    const delBtn = el('button', 'fn-btn fn-btn-danger fn-btn-sm');
    delBtn.type = 'button';
    delBtn.appendChild(el('span', '', 'Delete'));
    delBtn.addEventListener('click', async () => {
      if (!confirm(`Delete team "${team.name}", remove their Discord participant roles, and delete all of its recorded game results?`)) {
        return;
      }
      setStatus(teamsStatus, '');
      try {
        const qs = new URLSearchParams({ id: String(team.id) });
        await api(`/api/admin/teams?${qs}`, { method: 'DELETE' });
        previewRows = previewRows.map((r) =>
          r.teamId === team.id ? { ...r, teamId: null, reason: 'Team was deleted' } : r
        );
        setStatus(teamsStatus, `Deleted team "${team.name}".`, 'ok');
        await poller.refresh();
        if (previewRows.length) renderPreview();
      } catch (err) {
        if (err.status === 401) return handleAuthLoss();
        setStatus(teamsStatus, err.message, 'err');
      }
    });
    actionTd.appendChild(delBtn);
    tr.appendChild(actionTd);

    teamsBody.appendChild(tr);
  });
}

function applyAdminData(data) {
  registeredTeams = data.teams;
  savedResults = data.results;
  totalGames = data.rules.games;
  maxTeams = data.rules.maxTeams;
  renderKpis();
  renderGameSelector();
  renderTeamsTable();
}

async function refreshAdminData() {
  const data = await api('/api/admin/teams');
  applyAdminData(data);
}

async function signInWithPassword(password) {
  sessionStorage.setItem(STORAGE_KEY, password);
  try {
    await refreshAdminData();
    setAuthenticated(true);
    setStatus(authStatus, '');
  } catch (err) {
    sessionStorage.removeItem(STORAGE_KEY);
    setAuthenticated(false);
    setStatus(authStatus, err.status === 401 ? 'Incorrect password.' : err.message, 'err');
  }
}

authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  await signInWithPassword(passwordInput.value);
  passwordInput.value = '';
});

logoutBtn.addEventListener('click', () => {
  sessionStorage.removeItem(STORAGE_KEY);
  previewRows = [];
  renderPreview();
  setAuthenticated(false);
  setStatus(gameStatus, '');
  setStatus(teamsStatus, '');
  poller.refresh();
});

gameSelect.addEventListener('change', () => {
  updateLoadSavedButton();
});

fnprFileInput.addEventListener('change', () => {
  const file = fnprFileInput.files?.[0];
  if (!file) return;
  setStatus(gameStatus, 'Reading and matching FNPR file…');

  const reader = new FileReader();
  reader.onerror = () => {
    setStatus(gameStatus, 'Could not read the selected file.', 'err');
  };
  reader.onload = async () => {
    try {
      const data = await api('/api/admin/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html: String(reader.result || '') }),
      });

      const metaParts = [];
      if (data.mode) metaParts.push(`Mode: ${data.mode}`);
      if (data.sessionId) metaParts.push(`SessionID: ${data.sessionId}`);
      metaParts.push(`${data.rows.length} human team row(s) found`);
      importMeta.textContent = metaParts.join(' · ');
      importMeta.hidden = false;

      previewRows = data.rows.map((row) => ({
        teamId: row.teamId,
        placement: row.placement === null ? '' : row.placement,
        kills: row.kills,
        playersText: row.players
          .filter((p) => !p.bot)
          .map((p) => `(${p.kills}) ${p.name}`)
          .join(', '),
        reason: row.reason,
      }));

      renderPreview();
      setStatus(
        gameStatus,
        `Loaded ${file.name}. Review matches below and click "Save Game".`,
        'ok'
      );
    } catch (err) {
      if (err.status === 401) return handleAuthLoss();
      setStatus(gameStatus, err.message, 'err');
    } finally {
      fnprFileInput.value = '';
    }
  };
  reader.readAsText(file);
});

manualBtn.addEventListener('click', () => {
  setStatus(gameStatus, '');
  importMeta.hidden = true;
  if (!registeredTeams.length) {
    setStatus(gameStatus, 'No teams are registered yet.', 'err');
    return;
  }
  previewRows = registeredTeams.map((team) => ({
    teamId: team.id,
    placement: '',
    kills: '',
    playersText: 'Manual entry',
    reason: null,
  }));
  renderPreview();
});

loadSavedBtn.addEventListener('click', () => {
  setStatus(gameStatus, '');
  importMeta.hidden = true;
  const game = Number(gameSelect.value);
  const rows = savedResults.filter((r) => r.game === game);
  previewRows = rows.map((r) => ({
    teamId: r.teamId,
    placement: r.placement,
    kills: r.kills,
    playersText: `Saved Game ${game}`,
    reason: null,
  }));
  renderPreview();
});

addRowBtn.addEventListener('click', () => {
  previewRows.push({
    teamId: null,
    placement: '',
    kills: '',
    playersText: 'Manual entry',
    reason: 'Select a registered team',
  });
  renderPreview();
});

saveGameBtn.addEventListener('click', async () => {
  setStatus(gameStatus, '');
  const game = Number(gameSelect.value);
  const results = [];

  for (let i = 0; i < previewRows.length; i += 1) {
    const row = previewRows[i];
    if (row.teamId === null) continue;

    const placement = Number(row.placement);
    const kills = Number(row.kills);
    if (
      row.placement === '' ||
      !Number.isInteger(placement) ||
      placement < placementMin ||
      placement > placementMax
    ) {
      setStatus(
        gameStatus,
        `Row ${i + 1}: enter a valid placement (${placementMin}–${placementMax}).`,
        'err'
      );
      return;
    }
    if (row.kills === '' || !Number.isInteger(kills) || kills < 0) {
      setStatus(gameStatus, `Row ${i + 1}: enter valid kills (0 or more).`, 'err');
      return;
    }
    results.push({ teamId: row.teamId, placement, kills });
  }

  if (!results.length) {
    setStatus(gameStatus, 'Assign at least one registered team before saving.', 'err');
    return;
  }

  saveGameBtn.disabled = true;
  try {
    const data = await api(`/api/admin/games/${game}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ results }),
    });
    setStatus(
      gameStatus,
      `Saved ${data.saved} team result(s) for Game ${data.game}. Leaderboard updated live.`,
      'ok'
    );
    await poller.refresh();
  } catch (err) {
    if (err.status === 401) return handleAuthLoss();
    setStatus(gameStatus, err.message, 'err');
  } finally {
    saveGameBtn.disabled = false;
  }
});

const poller = createPoller({
  fetcher: async () => {
    if (isAuthenticated) {
      return { kind: 'admin', data: await api('/api/admin/teams') };
    }
    const res = await fetch('/api/leaderboard', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Request failed (${res.status})`);
    return { kind: 'public', data: await res.json() };
  },
  onData: (result) => {
    if (result.kind === 'admin') {
      if (isAuthenticated) applyAdminData(result.data);
    } else {
      renderPublicOverview(result.data);
    }
  },
  onError: (err) => {
    if (isAuthenticated && err && err.status === 401) {
      handleAuthLoss();
    }
  },
});

if (getPassword()) {
  signInWithPassword(getPassword());
}
