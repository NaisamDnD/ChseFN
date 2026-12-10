import { appendDuoNames, createPoller, el, setStatus, svgUse } from '/site.js';

const form = document.getElementById('register-form');
const teamNameInput = document.getElementById('team-name');
const player1Input = document.getElementById('player1');
const player2Input = document.getElementById('player2');
const discord1Input = document.getElementById('discord1');
const discord2Input = document.getElementById('discord2');
const submitBtn = document.getElementById('submit-btn');
const submitBtnLabel = document.getElementById('submit-btn-label');
const registerStatus = document.getElementById('register-status');
const teamList = document.getElementById('team-list');
const teamCountText = document.getElementById('team-count-text');
const teamCounter = document.getElementById('team-counter');
const slotsLeftDisplay = document.getElementById('slots-left-display');
const slotsProgressFill = document.getElementById('slots-progress-fill');
const rosterSummary = document.getElementById('roster-summary');
const fullNotice = document.getElementById('full-notice');
const modeLabel = document.getElementById('mode-label');

const discordInviteUrl = form.dataset.discordUrl;
const eventName = form.dataset.eventName;

let isFull = false;
let isSubmitting = false;

const PLATFORM_LABELS = {
  epic: 'Epic',
  psn: 'PlayStation',
  xbl: 'Xbox',
};

function createEpicSlot(key, input, container) {
  return {
    key,
    input,
    container,
    checkboxId: `${key}-confirm`,
    state: {
      status: 'idle',
      checkedValue: '',
      canonicalName: '',
      platform: '',
      confirmed: false,
      requestSeq: 0,
    },
  };
}

const epicSlots = {
  player1: createEpicSlot('player1', player1Input, document.getElementById('player1-lookup')),
  player2: createEpicSlot('player2', player2Input, document.getElementById('player2-lookup')),
};

function areBothPlayersConfirmed() {
  return (
    epicSlots.player1.state.status === 'found' &&
    epicSlots.player1.state.confirmed &&
    epicSlots.player2.state.status === 'found' &&
    epicSlots.player2.state.confirmed
  );
}

function updateSubmitState() {
  submitBtn.disabled = isFull || isSubmitting || !areBothPlayersConfirmed();
}

function renderEpicSlot(slot, errorDetail = '') {
  const { container, state, checkboxId } = slot;
  container.replaceChildren();

  if (state.status === 'idle') return;

  if (state.status === 'checking') {
    const card = el('div', 'epic-card is-checking');
    const spinner = el('span', 'epic-spinner');
    spinner.setAttribute('aria-hidden', 'true');
    card.append(spinner, el('p', 'epic-card-msg', 'Checking Epic account…'));
    container.appendChild(card);
    return;
  }

  if (state.status === 'found') {
    const card = el('div', 'epic-card is-found');
    const msg = el('p', 'epic-card-msg');
    const nameEl = el('b', '', state.canonicalName);
    nameEl.setAttribute('dir', 'auto');
    const platformLabel = PLATFORM_LABELS[state.platform] || 'Epic';
    msg.append('Found: ', nameEl, ` (${platformLabel}) — Is this you?`);
    card.appendChild(msg);

    const label = el('label', 'epic-confirm-label');
    label.setAttribute('for', checkboxId);
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = checkboxId;
    checkbox.className = 'epic-confirm-input';
    checkbox.required = true;
    checkbox.checked = state.confirmed;
    checkbox.disabled = isFull;
    checkbox.addEventListener('change', () => {
      state.confirmed = checkbox.checked;
      updateSubmitState();
    });
    label.append(checkbox, el('span', '', "Yes, that's me"));
    card.appendChild(label);
    container.appendChild(card);
    return;
  }

  if (state.status === 'not_found') {
    const card = el('div', 'epic-card is-not-found');
    card.appendChild(
      el(
        'p',
        'epic-card-msg',
        errorDetail || `No Epic account called "${state.checkedValue}". Check the spelling.`
      )
    );
    container.appendChild(card);
    return;
  }

  if (state.status === 'error') {
    const card = el('div', 'epic-card is-error');
    card.appendChild(el('p', 'epic-card-msg', "Couldn't check right now, try again"));
    const retryBtn = el('button', 'fn-btn fn-btn-ghost fn-btn-sm epic-retry-btn');
    retryBtn.type = 'button';
    retryBtn.disabled = isFull;
    retryBtn.appendChild(el('span', '', 'Retry'));
    retryBtn.addEventListener('click', () => {
      const current = slot.input.value.trim();
      if (current) lookupEpic(slot, current);
    });
    card.appendChild(retryBtn);
    container.appendChild(card);
  }
}

function resetEpicState(slot) {
  slot.state.requestSeq += 1;
  slot.state.status = 'idle';
  slot.state.checkedValue = '';
  slot.state.canonicalName = '';
  slot.state.platform = '';
  slot.state.confirmed = false;
  renderEpicSlot(slot);
  updateSubmitState();
}

async function lookupEpic(slot, rawName) {
  const typed = String(rawName ?? '').trim();
  if (!typed) {
    resetEpicState(slot);
    return;
  }

  const seq = slot.state.requestSeq + 1;
  slot.state.requestSeq = seq;
  slot.state.checkedValue = typed;
  slot.state.canonicalName = '';
  slot.state.platform = '';
  slot.state.confirmed = false;

  const minLen = slot.input.minLength;
  const maxLen = slot.input.maxLength;
  if (typed.length < minLen || typed.length > maxLen) {
    slot.state.status = 'not_found';
    renderEpicSlot(slot, `Epic name must be between ${minLen} and ${maxLen} characters.`);
    updateSubmitState();
    return;
  }

  slot.state.status = 'checking';
  renderEpicSlot(slot);
  updateSubmitState();

  try {
    const res = await fetch(`/api/epic-lookup?name=${encodeURIComponent(typed)}`, {
      cache: 'no-store',
    });
    if (slot.state.requestSeq !== seq) return;

    const data = await res.json().catch(() => ({}));
    if (slot.state.requestSeq !== seq) return;

    if (res.status === 400) {
      slot.state.status = 'not_found';
      renderEpicSlot(slot, data.error || `No Epic account called "${typed}". Check the spelling.`);
      updateSubmitState();
      return;
    }

    if (!res.ok) {
      slot.state.status = 'error';
      renderEpicSlot(slot);
      updateSubmitState();
      return;
    }

    if (data.found) {
      const canonical = typeof data.name === 'string' && data.name ? data.name : typed;
      if (slot.input.value !== canonical) {
        slot.input.value = canonical;
      }
      slot.state.status = 'found';
      slot.state.checkedValue = canonical;
      slot.state.canonicalName = canonical;
      slot.state.platform = data.platform || 'epic';
      slot.state.confirmed = false;
      renderEpicSlot(slot);
      updateSubmitState();
      return;
    }

    slot.state.status = 'not_found';
    renderEpicSlot(slot);
    updateSubmitState();
  } catch {
    if (slot.state.requestSeq !== seq) return;
    slot.state.status = 'error';
    renderEpicSlot(slot);
    updateSubmitState();
  }
}

for (const slot of Object.values(epicSlots)) {
  slot.input.addEventListener('input', () => {
    resetEpicState(slot);
  });

  slot.input.addEventListener('blur', () => {
    if (isFull) return;
    const val = slot.input.value.trim();
    if (!val) {
      resetEpicState(slot);
      return;
    }
    if (val === slot.state.checkedValue && slot.state.status !== 'idle') {
      return;
    }
    lookupEpic(slot, val);
  });

  slot.input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const val = slot.input.value.trim();
    if (val && (slot.state.status === 'idle' || val !== slot.state.checkedValue)) {
      e.preventDefault();
      lookupEpic(slot, val);
    }
  });
}

function createJoinDiscordButton() {
  const link = document.createElement('a');
  link.className = 'fn-btn fn-btn-blue fn-btn-sm';
  link.href = discordInviteUrl;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.append(svgUse('ico-discord'), el('span', '', 'Join Discord'));
  return link;
}

function showRegisterStatus(text, kind = '', { showDiscordJoin = false } = {}) {
  setStatus(registerStatus, text, kind);
  if (text && showDiscordJoin) {
    const actions = el('div', 'status-actions');
    actions.appendChild(createJoinDiscordButton());
    registerStatus.appendChild(actions);
  }
}

function setFormDisabled(disabled) {
  teamNameInput.disabled = disabled;
  player1Input.disabled = disabled;
  player2Input.disabled = disabled;
  discord1Input.disabled = disabled;
  discord2Input.disabled = disabled;
  form.querySelectorAll('.epic-confirm-input, .epic-retry-btn').forEach((ctrl) => {
    ctrl.disabled = disabled;
  });
  updateSubmitState();
}

function renderTeams(state) {
  const { rules } = state;
  const maxTeams = rules.maxTeams;
  const teams = state.teams ?? [];
  const slotsLeft = Math.max(0, maxTeams - teams.length);
  const fillPct = Math.min(100, Math.round((teams.length / maxTeams) * 100));

  modeLabel.textContent = `${eventName}: ${rules.mode}. Enter each player’s in-game display name — we check both against Epic Games so replay results match automatically.`;
  teamCountText.textContent = `${teams.length}/${maxTeams} registered`;
  slotsLeftDisplay.textContent =
    slotsLeft === 0
      ? `All ${maxTeams} slots filled`
      : `${slotsLeft} of ${maxTeams} slots left`;
  slotsProgressFill.style.width = `${fillPct}%`;
  rosterSummary.textContent = `${teams.length} registered, ${slotsLeft} open in this custom lobby`;

  isFull = teams.length >= maxTeams;
  fullNotice.hidden = !isFull;
  setFormDisabled(isFull);
  submitBtnLabel.textContent = isFull ? 'Tournament Full' : 'Register Team';

  teamList.replaceChildren();
  teams.forEach((team, idx) => {
    const slot = el('div', 'roster-slot');
    const left = el('div', 'roster-slot-left');
    left.appendChild(el('span', 'roster-num', idx + 1));

    const info = el('div', 'roster-info');
    const nameDiv = el('div', 'team-name', team.name);
    nameDiv.setAttribute('dir', 'auto');
    info.appendChild(nameDiv);
    info.appendChild(appendDuoNames(el('div', 'team-players'), [team.player1, team.player2]));

    left.appendChild(info);
    slot.appendChild(left);
    teamList.appendChild(slot);
  });

  for (let slotNum = teams.length + 1; slotNum <= maxTeams; slotNum += 1) {
    const slot = el('div', 'roster-slot is-open-slot');
    const left = el('div', 'roster-slot-left');
    left.appendChild(el('span', 'roster-num', slotNum));
    left.appendChild(el('span', 'slot-open-label', `OPEN SLOT · #${slotNum}`));
    slot.appendChild(left);
    slot.appendChild(el('span', 'roster-open-tag', 'Available'));
    teamList.appendChild(slot);
  }
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (isFull || isSubmitting) return;

  const pendingLookups = [];
  for (const slot of Object.values(epicSlots)) {
    const val = slot.input.value.trim();
    if (val && (slot.state.status === 'idle' || val !== slot.state.checkedValue)) {
      pendingLookups.push(lookupEpic(slot, val));
    }
  }
  if (pendingLookups.length > 0) {
    await Promise.all(pendingLookups);
  }
  if (!areBothPlayersConfirmed()) {
    updateSubmitState();
    return;
  }

  showRegisterStatus('');
  isSubmitting = true;
  updateSubmitState();

  const payload = {
    teamName: teamNameInput.value.trim(),
    player1: player1Input.value.trim(),
    player2: player2Input.value.trim(),
    discord1: discord1Input.value.trim(),
    discord2: discord2Input.value.trim(),
  };

  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showRegisterStatus(data.error || `Registration failed (${res.status})`, 'err', {
        showDiscordJoin: data.code === 'DISCORD_NOT_FOUND',
      });
      return;
    }
    form.reset();
    resetEpicState(epicSlots.player1);
    resetEpicState(epicSlots.player2);
    showRegisterStatus(`Registered "${data.team.name}" successfully.`, 'ok');
    await poller.refresh();
  } catch {
    showRegisterStatus('Network error while registering. Please try again.', 'err');
  } finally {
    isSubmitting = false;
    updateSubmitState();
  }
});

updateSubmitState();

const poller = createPoller({
  onData: renderTeams,
  onStatus: (connected) => {
    teamCounter.dataset.state = connected ? 'live' : 'reconnecting';
  },
});
